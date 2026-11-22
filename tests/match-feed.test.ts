import { beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "crypto";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { NextRequest } from "next/server";
import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { guardianEntrant, isEntrantRefusal } from "../src/lib/competition-entrants";
import { getDb } from "../src/lib/db";
import { translator } from "../src/lib/i18n";
import { addManaged } from "../src/lib/managed-people";
import { matchCalendarInfo, matchEvent, matchIcs } from "../src/lib/match-calendar";
import { MATCH_FEED_DAYS, matchFeed, matchFeedStatus, userForMatchFeed } from "../src/lib/match-feed";
import { myMatches, type MyMatch } from "../src/lib/my-matches";
import { saveProfile } from "../src/lib/player-profiles";
import { eraseCustomer, exportCustomerData } from "../src/lib/privacy";
import { FEED_DAYS } from "../src/lib/staff-calendar";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { createTournament, enter, enterAs, makeDraw, tournamentDetail, type TournamentInput } from "../src/lib/tournaments";
import * as account from "../src/app/api/my/matches/feed/route";
import { GET as feedGet } from "../src/app/api/match-calendar/[token]/route";

/**
 * An account's own calendar feed of *Your matches* (lib/match-feed.ts): an address made on the account page, kept as the
 * staff calendar's is (found by its hash, a sealed copy to show it again, lapsing after a year), stopped by the account,
 * serving the account's dated matches with the same events as each match's calendar file, and nothing to anybody else.
 */

vi.setConfig({ testTimeout: 60_000 });

let n = 0;
let mum: User;
let rival: User;
let matchId: number;
const day = addDays(todayISO(), 4);

async function adult(name: string, locale: string | null = null): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `mf${n}@feed.test`, phone: `01375${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone, locale = ? WHERE id = ?").run(locale, made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

const cookieOf = async (u: User) => `${SESSION_COOKIE}=${(await createSession(u.id)).token}`;
const asAccount = async (u: User | null, method: "GET" | "POST" | "DELETE" = "GET") => {
  const req = new NextRequest("http://localhost/api/my/matches/feed", { method, headers: u ? { cookie: await cookieOf(u) } : {} });
  const res = await account[method](req);
  return { status: res.status, headers: res.headers, body: (await res.json()) as { url: string | null; on: boolean; madeAt: string | null; expiresAt: string | null; lapsed: boolean } };
};
const tokenOf = (url: string) => /\/api\/match-calendar\/([A-Za-z0-9_-]+)\.ics$/.exec(url)![1];
const fetchFeed = (token: string) => feedGet(new NextRequest(`http://localhost/api/match-calendar/${token}.ics`), { params: Promise.resolve({ token: `${token}.ics` }) });
/** The feed's text with folded lines joined again. */
const read = async (token: string) => (await (await fetchFeed(token)).text()).replace(/\r\n /g, "");
const events = (ics: string) => ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) ?? [];

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Feed Arena", area: "PJ", address: "x", phone: "0391110004" });
  if (!v.ok) throw new Error("venue");
  const courts: number[] = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId: v.venue.id, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
  const t = await createTournament(
    { venueId: v.venue.id, name: "Junior Cup", sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 0, maxEntries: 8, startsOn: day, endsOn: day, startHour: 9, endHour: 21, courtIds: courts } as TournamentInput,
    ownerId
  );
  if (!t.ok) throw new Error(t.error);
  mum = await adult("Puan Rahmah");
  const kid = await addManaged(mum.id, { displayName: "Aina Lee", relationship: "parent", authority: true }, mum.name);
  if (!kid.ok) throw new Error(kid.error);
  const entrant = await guardianEntrant(mum, kid.person.id);
  if (isEntrantRefusal(entrant)) throw new Error(entrant.error);
  expect(await enterAs(entrant, t.value.id)).toMatchObject({ ok: true });
  rival = await adult("Rival Grown", "ms");
  expect(await enter(rival, t.value.id)).toMatchObject({ ok: true });
  expect(await makeDraw(t.value.id, () => 0.3)).toMatchObject({ ok: true });
  matchId = (await tournamentDetail(t.value.id))!.matches.find((x) => x.a !== null && x.b !== null)!.id;
});

describe("making and showing an account's calendar address", () => {
  it("is for a signed-in account only", async () => {
    for (const method of ["GET", "POST", "DELETE"] as const) expect((await asAccount(null, method)).status).toBe(401);
  });

  it("is made on asking, found by its hash, kept readable nowhere, shown again from its sealed copy, for a year as the staff calendar's", async () => {
    expect((await asAccount(mum)).body).toEqual({ url: null, on: false, madeAt: null, expiresAt: null, lapsed: false });
    const made = await asAccount(mum, "POST");
    expect(made.status).toBe(200);
    expect(made.headers.get("cache-control")).toBe("private, no-store");
    expect(made.body).toMatchObject({ on: true, lapsed: false });
    expect(made.body.url).toMatch(/^https:\/\/book\.example\.my\/api\/match-calendar\/[A-Za-z0-9_-]{32}\.ics$/);
    const token = tokenOf(made.body.url!);
    expect(MATCH_FEED_DAYS).toBe(FEED_DAYS);
    const days = (Date.parse(made.body.expiresAt!) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(MATCH_FEED_DAYS - 1);
    expect(days).toBeLessThanOrEqual(MATCH_FEED_DAYS);

    const row = (await getDb().prepare("SELECT * FROM match_calendar_feeds WHERE user_id = ?").get(mum.id)) as Record<string, unknown>;
    expect(row.token_hash).toBe(crypto.createHash("sha256").update(token).digest("hex"));
    expect(row.sealed).toMatch(/^v1:/);
    expect(JSON.stringify(row)).not.toContain(token);

    // Shown again, and asked for again: the same address, its expiry not moved.
    expect((await asAccount(mum)).body).toEqual(made.body);
    expect((await asAccount(mum, "POST")).body).toEqual(made.body);
    expect(await userForMatchFeed(token)).toBe(mum.id);
  });
});

describe("the feed", () => {
  it("serves the account's dated matches, the child's name to the guardian, privately, with the per-match file's event", async () => {
    const token = tokenOf((await asAccount(mum)).body.url!);
    const res = await fetchFeed(token);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const ics = await read(token);
    expect(ics).toContain("X-WR-CALNAME:Your matches · MySenam");
    const mine = events(ics);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toContain(`UID:tournament-${matchId}@mysenam`);
    expect(mine[0]).toContain("SUMMARY:Junior Cup: v Rival Grown (for Aina Lee)");
    expect(mine[0]).toContain(`URL:https://book.example.my/tournaments/`);
    expect(mine[0]).toContain("TRIGGER:-PT1H");
    // The very event the match's own calendar file has.
    const m = (await myMatches(mum.id)).find((x) => x.key === `tournament-${matchId}`)!;
    const file = matchIcs(matchCalendarInfo(translator("en"), m, "https://book.example.my")!)!.replace(/\r\n /g, "");
    expect(events(file)).toEqual(mine);
  });

  it("names the child shortened, as the public sees them, in the other side's feed, in that account's language", async () => {
    const theirs = await read(tokenOf((await asAccount(rival, "POST")).body.url!));
    expect(theirs).toContain("X-WR-CALNAME:Perlawanan anda · MySenam");
    expect(theirs).toContain("SUMMARY:Junior Cup: lwn Aina L.");
    expect(theirs).not.toContain("Aina Lee");
    expect(theirs).not.toContain("Rahmah");
  });

  it("is one account's alone: another account's address serves only that account's matches", async () => {
    const nobody = await adult("Nobody Plays");
    const theirs = tokenOf((await asAccount(nobody, "POST")).body.url!);
    expect(await userForMatchFeed(theirs)).toBe(nobody.id);
    const ics = await read(theirs);
    expect(events(ics)).toEqual([]);
    expect(ics).not.toContain("Aina");
    expect(ics).not.toContain("Junior Cup");
    expect(tokenOf((await asAccount(mum)).body.url!)).not.toBe(theirs);
  });

  it("puts a match with a day and no time yet as the whole day, and leaves out one with no day", () => {
    const t = translator("en");
    const base: MyMatch = {
      key: "ladder-7", kind: "ladder", event: "Club Ladder", venueName: "Feed Arena", timeZone: "Asia/Kuala_Lumpur", forName: null, asPartner: false,
      opponent: "Ladder Top", date: "2026-12-05", startMin: null, minutes: null, court: null, action: { kind: "play" }, link: "/ladders/1#challenge-7",
    };
    const allDay = matchEvent(matchCalendarInfo(t, base, "https://x.test")!).join("\n");
    expect(allDay).toContain("DTSTART;VALUE=DATE:20261205");
    expect(allDay).toContain("DTEND;VALUE=DATE:20261206");
    expect(allDay).not.toContain("VALARM");
    expect(matchCalendarInfo(t, { ...base, date: null }, "https://x.test")).toBeNull();
  });
});

describe("an address that stops working", () => {
  it("answers an unknown or malformed token with a bare 404, kept by nothing in between", async () => {
    for (const token of [crypto.randomBytes(24).toString("base64url"), "short", "../../etc"]) {
      const res = await fetchFeed(token);
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(await res.json()).toEqual({ error: "Not found." });
    }
  });

  it("is stopped by the account, and a new one can be made", async () => {
    const old = tokenOf((await asAccount(mum)).body.url!);
    const stopped = await asAccount(mum, "DELETE");
    expect(stopped.body).toEqual({ url: null, on: false, madeAt: null, expiresAt: null, lapsed: false });
    expect((await fetchFeed(old)).status).toBe(404);
    const fresh = tokenOf((await asAccount(mum, "POST")).body.url!);
    expect(fresh).not.toBe(old);
    expect((await fetchFeed(fresh)).status).toBe(200);
    expect((await fetchFeed(old)).status).toBe(404);
  });

  it("lapses at its expiry, answering nothing, until the account makes a new one", async () => {
    const old = tokenOf((await asAccount(mum)).body.url!);
    await getDb().prepare("UPDATE match_calendar_feeds SET expires_at = now() - interval '1 minute' WHERE user_id = ?").run(mum.id);
    expect((await fetchFeed(old)).status).toBe(404);
    expect(await matchFeedStatus(mum.id)).toMatchObject({ on: true, lapsed: true });
    expect((await asAccount(mum)).body).toMatchObject({ url: null, on: true, lapsed: true });
    const fresh = tokenOf((await asAccount(mum, "POST")).body.url!);
    expect(fresh).not.toBe(old);
    expect((await fetchFeed(fresh)).status).toBe(200);
    expect((await fetchFeed(old)).status).toBe(404);
  });

  it("still works, but is not shown, where its copy cannot be unsealed; asking makes a new one", async () => {
    const old = tokenOf((await asAccount(mum)).body.url!);
    await getDb().prepare("UPDATE match_calendar_feeds SET sealed = 'v1:c2VhbGVkIHVuZGVyIGFub3RoZXIga2V5IGVudGlyZWx5' WHERE user_id = ?").run(mum.id);
    expect((await asAccount(mum)).body).toMatchObject({ url: null, on: true, lapsed: false });
    expect((await fetchFeed(old)).status).toBe(200);
    const fresh = tokenOf((await asAccount(mum, "POST")).body.url!);
    expect(fresh).not.toBe(old);
    expect((await fetchFeed(old)).status).toBe(404);
  });

  it("is listed, never the address, in the account's data export, and goes when the account is erased", async () => {
    const leaving = await adult("Leaving Soon");
    const url = (await asAccount(leaving, "POST")).body.url!;
    const token = tokenOf(url);
    const dump = await exportCustomerData(leaving.id);
    expect(dump!.matchCalendarFeed).toMatchObject({ on: true, lapsed: false });
    expect(JSON.stringify(dump)).not.toContain(token);
    expect((await exportCustomerData(rival.id))!.matchCalendarFeed).toMatchObject({ on: true });
    const quiet = await adult("Never Subscribed");
    expect((await exportCustomerData(quiet.id))!.matchCalendarFeed).toBeNull();

    expect(await eraseCustomer(leaving.id)).toMatchObject({ ok: true });
    expect(await getDb().prepare("SELECT 1 FROM match_calendar_feeds WHERE user_id = ?").get(leaving.id)).toBeUndefined();
    expect((await fetchFeed(token)).status).toBe(404);
  });
});

describe("the feed's own text", () => {
  it("is a calendar even with nothing in it", async () => {
    const empty = await adult("Empty Feed");
    const ics = await matchFeed(empty.id);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT30M");
  });
});

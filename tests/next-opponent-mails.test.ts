import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { reportResult } from "../src/lib/match-reports";
import { createTournament, enter, makeDraw, recordResult, tournamentDetail, type TournamentInput } from "../src/lib/tournaments";
import { createLeague, join, reportResult as reportLeague, startSeason } from "../src/lib/leagues";
import { playToday } from "./helpers/match-day";

/**
 * Who you play next in a knockout (docs/features/tournaments.md#who-you-play-next): when both sides of a later match are known,
 * each is told the opponent, the day, time and court, once; the draw's own email covers the first matches, and the
 * knockout filled after the groups is told too. An email about one match links to it on the page (`#match-<id>`), as a
 * league's report to confirm does.
 */

let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
let dayOffset = 3;

async function adult(name: string, locale?: "ms"): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `nko${n}@mails.test`, phone: `01372${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (locale) await getDb().prepare("UPDATE users SET locale = ? WHERE id = ?").run(locale, made.user.id);
  return made.user;
}

async function tournament(over: Partial<TournamentInput> = {}) {
  const day = addDays(todayISO(), dayOffset++);
  const made = await createTournament(
    {
      venueId,
      name: `Knock Cup ${dayOffset}`,
      sport: "badminton",
      format: "knockout",
      teamSize: 1,
      level: null,
      entryFee: 0,
      maxEntries: 16,
      startsOn: day,
      endsOn: day,
      startHour: 8,
      endHour: 22,
      courtIds: courts,
      ...over,
    } as TournamentInput,
    ownerId
  );
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

const mail = async (to: string, after = 0) =>
  (await getDb().prepare("SELECT id, subject, body, locale FROM messages WHERE kind = 'programme' AND recipient = ? AND id > ? ORDER BY id").all(to, after)) as {
    id: number;
    subject: string;
    body: string;
    locale: string;
  }[];
const lastId = async () => ((await getDb().prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages").get()) as { id: number }).id;
const next = (body: string) => /Your next match in/.test(body);

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Dewan Kalah Mati", area: "Cheras", address: "x", phone: "0391110001" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
});

describe("the email naming your next knockout opponent", () => {
  it("goes to both sides of a match once both are known, with the day, time and court, once only, and links to the match", async () => {
    const t = await tournament();
    const people = [await adult("Aina Lim"), await adult("Badrul Hisham", "ms"), await adult("Chong Wei"), await adult("Devi Rajan")];
    const entries = [];
    for (const p of people) {
      const e = await enter(p, t.id);
      if (!e.ok) throw new Error(e.error);
      entries.push(e.value.id);
    }
    const drawing = await lastId();
    expect(await makeDraw(t.id, () => 0.3)).toMatchObject({ ok: true });
    // The draw's email names each first opponent; nobody gets a "next match" for the semi-finals as well.
    for (const p of people) {
      const got = await mail(p.email, drawing);
      expect(got.some((m) => m.subject.startsWith("The draw is made") || m.locale === "ms")).toBe(true);
      expect(got.filter((m) => next(m.body))).toHaveLength(0);
    }
    const d = (await tournamentDetail(t.id))!;
    const semis = d.matches.filter((m) => m.stage === "knockout" && m.round === 1);
    const final = d.matches.find((m) => m.stage === "knockout" && m.round === 2)!;
    expect(semis).toHaveLength(2);

    // One semi decided: the final has one side only, and nobody is told yet.
    const one = await lastId();
    expect(await recordResult(semis[0].id, { winner: semis[0].a, score: "21-15, 21-18" })).toMatchObject({ ok: true });
    for (const p of people) expect((await mail(p.email, one)).filter((m) => next(m.body))).toHaveLength(0);

    // The other decided: both finalists are told who, when and where, each in their language, with a link to the final.
    const two = await lastId();
    const second = await recordResult(semis[1].id, { winner: semis[1].b, score: "10-21, 12-21" });
    if (!second.ok) throw new Error(second.error);
    const after = (await tournamentDetail(t.id))!.matches.find((m) => m.id === final.id)!;
    const finalists = [after.a!, after.b!];
    const byEntry = new Map(entries.map((id, i) => [id, people[i]]));
    for (const id of finalists) {
      const who = byEntry.get(id)!;
      const told = (await mail(who.email, two)).filter((m) => (who.email === people[1].email ? m.subject.startsWith("Perlawanan seterusnya") : m.subject.startsWith("Your next match")));
      expect(told).toHaveLength(1);
      const other = byEntry.get(finalists.find((f) => f !== id)!)!;
      expect(told[0].body).toContain(other.name);
      expect(told[0].body).toContain(after.courtName!);
      expect(told[0].body).toContain(`/tournaments/${t.id}`);
      expect(told[0].body).toContain(`#match-${final.id}`);
    }
    // The semi-finals' losers are told nothing of the kind.
    for (const [id, p] of byEntry) if (!finalists.includes(id)) expect((await mail(p.email, two)).filter((m) => next(m.body) || m.subject.startsWith("Perlawanan seterusnya"))).toHaveLength(0);

    // Recorded once: a correction of a semi's score (same winner) tells nobody again.
    const again = await lastId();
    expect(await recordResult(semis[1].id, { winner: semis[1].b, score: "11-21, 12-21" })).toMatchObject({ ok: true });
    for (const p of people) expect((await mail(p.email, again)).filter((m) => next(m.body) || m.subject.startsWith("Perlawanan seterusnya"))).toHaveLength(0);
    const rows = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM tournament_opponent_notices WHERE match_id = ?").get(final.id)) as { n: number };
    expect(rows.n).toBe(1);
  });

  it("tells the knockout's first matches once the groups fill it, which the draw could not name", async () => {
    const t = await tournament({ format: "groups", groupSize: 3, advance: 1, maxEntries: 6 } as Partial<TournamentInput>);
    const people = [];
    for (let i = 0; i < 6; i++) people.push(await adult(`Group Player ${i}`));
    for (const p of people) expect(await enter(p, t.id)).toMatchObject({ ok: true });
    expect(await makeDraw(t.id, () => 0.4)).toMatchObject({ ok: true });
    const start = await lastId();
    let d = (await tournamentDetail(t.id))!;
    for (const m of d.matches.filter((x) => x.stage === "group")) expect(await recordResult(m.id, { winner: m.a, score: "21-15, 21-18" })).toMatchObject({ ok: true });
    d = (await tournamentDetail(t.id))!;
    const ko = d.matches.find((m) => m.stage === "knockout" && m.a !== null && m.b !== null)!;
    expect(ko).toBeDefined();
    const names = new Map(d.entries.map((e) => [e.id, e.name]));
    for (const side of [ko.a!, ko.b!]) {
      const who = people.find((p) => p.name === names.get(side))!;
      const told = (await mail(who.email, start)).filter((m) => next(m.body));
      expect(told).toHaveLength(1);
      expect(told[0].body).toContain(names.get(side === ko.a ? ko.b! : ko.a!)!);
      expect(told[0].body).toContain(`#match-${ko.id}`);
    }
  });

  it("asks the other side to confirm a reported result with a link to that match", async () => {
    const t = await tournament({ resultsBy: "players" } as Partial<TournamentInput>);
    const a = await adult("Reporter One");
    const b = await adult("Answerer Two");
    const ea = await enter(a, t.id);
    const eb = await enter(b, t.id);
    if (!ea.ok || !eb.ok) throw new Error("enter");
    expect(await makeDraw(t.id, () => 0.3)).toMatchObject({ ok: true });
    await playToday(t.id);
    const m = (await tournamentDetail(t.id))!.matches.find((x) => x.a !== null && x.b !== null)!;
    const before = await lastId();
    expect(await reportResult(a.id, m.id, { winner: ea.value.id, score: "21-15, 21-18" })).toMatchObject({ ok: true });
    const ask = (await mail(b.email, before)).filter((x) => x.subject.startsWith("Confirm your result"));
    expect(ask).toHaveLength(1);
    expect(ask[0].body).toContain(`/tournaments/${t.id}`);
    expect(ask[0].body).toContain(`#match-${m.id}`);
  });
});

describe("a box league's report to confirm", () => {
  it("links to the match on the league's page", async () => {
    const today = todayISO();
    const made = await createLeague({ venueId, name: "Link League", sport: "badminton", teamSize: 1, level: null, fee: 0, startsOn: addDays(today, 1) }, ownerId);
    if (!made.ok) throw new Error(made.error);
    const a = await adult("League Alpha");
    const b = await adult("League Bravo");
    const ja = await join(a, made.value.id);
    const jb = await join(b, made.value.id);
    if (!ja.ok || !jb.ok) throw new Error("join");
    expect(await join(await adult("League Charlie"), made.value.id)).toMatchObject({ ok: true });
    const started = await startSeason(made.value.id, { startsOn: today }, today);
    if (!started.ok) throw new Error(started.error);
    const match = started.value.matches.find((m) => [m.a, m.b].includes(ja.value.id) && [m.a, m.b].includes(jb.value.id))!;
    const before = await lastId();
    expect(await reportLeague(a.id, match.id, { winner: ja.value.id, score: "21-15, 21-18" })).toMatchObject({ ok: true });
    const told = await mail(b.email, before);
    expect(told).toHaveLength(1);
    expect(told[0].body).toContain(`/leagues/${made.value.id}`);
    expect(told[0].body).toContain(`#match-${match.id}`);
  });
});

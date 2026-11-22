import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { saveProfile } from "../src/lib/player-profiles";
import { createBooking, createCourt, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import * as list from "../src/app/api/opponents/route";
import * as one from "../src/app/api/opponents/[id]/route";
import * as mine from "../src/app/api/opponents/mine/route";
import * as request from "../src/app/api/opponents/requests/[id]/route";
import * as blocks from "../src/app/api/players/blocks/route";
import * as thread from "../src/app/api/messages/[kind]/[id]/route";

/** The routes for finding an opponent (docs/architecture/http-api.md): who may call them, and what each answers. */

let n = 0;
let pitch: number;
let slot = 0;

async function player(adult: boolean | null = true): Promise<User & { cookie: string }> {
  n++;
  const made = await registerUser({ name: `Captain ${n} Tan`, email: `oppr${n}@route.my`, phone: `01360${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (adult !== null) await saveProfile(made.user.id, { adult });
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function booking(who: User) {
  slot++;
  const b = await createBooking({ courtId: pitch, date: addDays(todayISO(), 2 + (slot % 10)), hours: [8 + Math.floor(slot / 10)], name: who.name, phone: who.phone, userId: who.id });
  if (!b.ok) throw new Error(b.error);
  return b.booking;
}

const req = (url: string, method: string, cookie: string | null, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": `10.8.${n % 250}.${slot % 250}`, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

beforeAll(async () => {
  const v = (await listVenues()).find((x) => x.courts.length > 0)!;
  const made = await createCourt({ venueId: v.id, name: "Futsal pitch", sport: "futsal", offPeakRate: 70, peakRate: 70 });
  if (!made.ok) throw new Error(made.error);
  pitch = made.court.id;
});

describe("the opponents routes", () => {
  it("list, find, ask, accept and withdraw, each for whom it is", async () => {
    const booker = await player();
    const b = await booking(booker);
    // Signed out: 401 everywhere.
    expect((await list.GET(req("/api/opponents", "GET", null))).status).toBe(401);
    expect((await list.POST(req("/api/opponents", "POST", null, {}))).status).toBe(401);
    expect((await mine.GET(req("/api/opponents/mine", "GET", null))).status).toBe(401);

    const made = await list.POST(req("/api/opponents", "POST", booker.cookie, { bookingCode: b.code, teamName: "Harimau FC", level: "beginner", money: "free", note: "Friendly" }));
    expect(made.status).toBe(201);
    const { listing } = await made.json();
    expect(listing).toMatchObject({ teamName: "Harimau FC", money: "free", status: "open", bookingCode: b.code });
    const again = await list.POST(req("/api/opponents", "POST", booker.cookie, { bookingCode: b.code, teamName: "Harimau FC", money: "free" }));
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "OPP_LISTED" });
    const contact = await list.POST(req("/api/opponents", "POST", booker.cookie, { bookingCode: (await booking(booker)).code, teamName: "Harimau FC", money: "free", note: "text me at 012 345 6789" }));
    expect(contact.status).toBe(400);
    expect(await contact.json()).toMatchObject({ code: "OPP_NOTE_CONTACT" });

    // A minor, or somebody who has not said, is refused the list and the shared link.
    const minor = await player(false);
    const unsaid = await player(null);
    for (const who of [minor, unsaid]) {
      const r = await list.GET(req("/api/opponents", "GET", who.cookie));
      expect(r.status).toBe(403);
      expect(await r.json()).toMatchObject({ code: "OPP_ADULT" });
      expect((await one.GET(req(`/api/opponents/${listing.id}`, "GET", who.cookie), params(listing.id))).status).toBe(403);
      expect((await one.POST(req(`/api/opponents/${listing.id}`, "POST", who.cookie, { teamName: "Kids FC" }), params(listing.id))).status).toBe(403);
    }
    // Signed out, the shared link asks them to sign in.
    expect((await one.GET(req(`/api/opponents/${listing.id}`, "GET", null), params(listing.id))).status).toBe(401);

    const captain = await player();
    const found = await list.GET(req(`/api/opponents?sport=futsal&date=${b.date}`, "GET", captain.cookie));
    expect(found.status).toBe(200);
    expect((await found.json()).listings.map((l: { id: number }) => l.id)).toContain(listing.id);
    expect((await list.GET(req("/api/opponents?sport=nonsense", "GET", captain.cookie))).status).toBe(400);
    expect((await list.GET(req("/api/opponents?date=tomorrow", "GET", captain.cookie))).status).toBe(400);
    const shared = await one.GET(req(`/api/opponents/${listing.id}`, "GET", captain.cookie), params(listing.id));
    expect(shared.status).toBe(200);
    expect((await shared.json()).listing).toMatchObject({ id: listing.id, teamName: "Harimau FC" });
    expect((await one.GET(req("/api/opponents/999999", "GET", captain.cookie), params(999999))).status).toBe(404);

    const ask = await one.POST(req(`/api/opponents/${listing.id}`, "POST", captain.cookie, { teamName: "Singa United" }), params(listing.id));
    expect(ask.status).toBe(201);
    const { request: r } = await ask.json();
    expect(r).toMatchObject({ status: "requested", teamName: "Singa United", opponent: null });

    // Only the booker answers; the booker's own view has the request.
    expect((await request.POST(req(`/api/opponents/requests/${r.id}`, "POST", captain.cookie, { action: "accept" }), params(r.id))).status).toBe(404);
    expect((await request.POST(req(`/api/opponents/requests/${r.id}`, "POST", booker.cookie, { action: "maybe" }), params(r.id))).status).toBe(400);
    const view = await mine.GET(req(`/api/opponents/mine?booking=${b.code}`, "GET", booker.cookie));
    expect((await view.json()).listing.requests).toEqual([expect.objectContaining({ id: r.id, teamName: "Singa United", status: "requested", captain: null })]);
    const accepted = await request.POST(req(`/api/opponents/requests/${r.id}`, "POST", booker.cookie, { action: "accept" }), params(r.id));
    expect(accepted.status).toBe(200);
    expect((await accepted.json()).listing).toMatchObject({ status: "matched" });
    const theirs = await (await mine.GET(req("/api/opponents/mine", "GET", captain.cookie))).json();
    expect(theirs.requests[0]).toMatchObject({ id: r.id, status: "accepted", opponent: { teamName: "Harimau FC", captain: expect.stringMatching(/^Captain \d+\.$/) } });

    // Their conversation is theirs alone: anybody else gets the same 404 as for nothing at all.
    const outsider = await player();
    const kp = (id: number) => ({ params: Promise.resolve({ kind: "opponent-match", id: String(id) }) });
    expect((await thread.GET(req(`/api/messages/opponent-match/${r.id}`, "GET", outsider.cookie), kp(r.id))).status).toBe(404);
    expect((await thread.GET(req(`/api/messages/opponent-match/${r.id}`, "GET", captain.cookie), kp(r.id))).status).not.toBe(404);

    // The opposing captain withdraws; the booker stops looking.
    expect((await request.POST(req(`/api/opponents/requests/${r.id}`, "POST", captain.cookie, { action: "withdraw" }), params(r.id))).status).toBe(200);
    expect((await one.DELETE(req(`/api/opponents/${listing.id}`, "DELETE", captain.cookie), params(listing.id))).status).toBe(404);
    expect((await one.DELETE(req(`/api/opponents/${listing.id}`, "DELETE", booker.cookie), params(listing.id))).status).toBe(200);
    expect((await (await mine.GET(req(`/api/opponents/mine?booking=${b.code}`, "GET", booker.cookie))).json()).listing).toMatchObject({ status: "withdrawn" });
  });

  it("a captain the booker blocked neither sees nor asks", async () => {
    const booker = await player();
    const b = await booking(booker);
    const { listing } = await (await list.POST(req("/api/opponents", "POST", booker.cookie, { bookingCode: b.code, teamName: "Harimau FC", money: "free" }))).json();
    const pest = await player();
    const { request: r } = await (await one.POST(req(`/api/opponents/${listing.id}`, "POST", pest.cookie, { teamName: "Pest FC" }), params(listing.id))).json();
    expect(r.status).toBe("requested");
    expect((await blocks.POST(req("/api/players/blocks", "POST", booker.cookie, { userId: pest.id }))).status).toBe(200);
    expect((await (await list.GET(req("/api/opponents", "GET", pest.cookie))).json()).listings.map((l: { id: number }) => l.id)).not.toContain(listing.id);
    expect((await one.GET(req(`/api/opponents/${listing.id}`, "GET", pest.cookie), params(listing.id))).status).toBe(404);
    const refused = await one.POST(req(`/api/opponents/${listing.id}`, "POST", pest.cookie, { teamName: "Pest FC" }), params(listing.id));
    expect(refused.status).toBe(404);
    expect(await refused.json()).toMatchObject({ code: "OPP_NOT_FOUND" });
  });
});

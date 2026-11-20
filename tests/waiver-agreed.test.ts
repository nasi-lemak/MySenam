import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { phoneNumber } from "../src/lib/phone-check";
import { createVenue } from "../src/lib/store";
import { setWaiver, signWaiver } from "../src/lib/waivers";

/**
 * Whether a form need ask for a venue's waiver again (GET /api/venues/[id]/waiver
 * `agreed`): told only to a signed-in account with a proved number, of itself
 * and of people it manages; a stranger, an unproved number or somebody else's
 * child is always asked.
 */

const WORDS = "I take part at my own risk and follow the venue's safety rules and staff instructions at all times.";
let venueId: number;
let n = 0;

async function account(proved: boolean) {
  const phone = `01234${String(5000 + ++n)}`;
  const made = await registerUser({ name: `Waiver ${n}`, email: `waiver${n}@example.my`, phone, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (proved) await getDb().prepare("UPDATE users SET verified_phone = ?, phone_verified_at = datetime('now') WHERE id = ?").run(phoneNumber(phone), made.user.id);
  return { id: made.user.id, name: made.user.name, phone, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

const ask = async (query = "", cookie?: string) => {
  const { GET } = await import("../src/app/api/venues/[id]/waiver/route");
  const res = await GET(new NextRequest(`http://localhost/api/venues/${venueId}/waiver${query}`, { headers: cookie ? { cookie } : {} }), {
    params: Promise.resolve({ id: String(venueId) }),
  });
  return (await res.json()) as { waiver: { text: string } | null; agreed: boolean };
};

beforeAll(async () => {
  const v = await createVenue({ name: "Waiver Hall", area: "Ipoh", address: "1 Jalan Waiver", phone: "0512345678" });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  const set = await setWaiver(venueId, WORDS);
  if (!set.ok) throw new Error(set.error);
});

describe("whether the waiver need be asked again", () => {
  it("says so to a signed-in account that agreed, by its proved number, and never to a stranger", async () => {
    const agreed = await account(true);
    expect((await ask("", agreed.cookie)).agreed).toBe(false);
    await signWaiver(venueId, { phone: agreed.phone, name: agreed.name });
    expect(await ask("", agreed.cookie)).toMatchObject({ waiver: { text: WORDS }, agreed: true });
    // Nobody signed in, whatever number agreed: asked.
    expect((await ask()).agreed).toBe(false);
  });

  it("asks an account whose number is not proved, even where that number agreed", async () => {
    const unproved = await account(false);
    await signWaiver(venueId, { phone: unproved.phone, name: unproved.name });
    expect((await ask("", unproved.cookie)).agreed).toBe(false);
  });

  it("answers for the people an account manages, each their own, and never for another adult's", async () => {
    const parent = await account(true);
    await signWaiver(venueId, { phone: parent.phone, name: parent.name });
    const kid = await addManaged(parent.id, { displayName: "Aisyah", relationship: "parent", authority: true }, parent.name);
    if (!kid.ok) throw new Error("child");
    // The parent agreed for themselves, not for the child.
    expect((await ask(`?self=0&people=${kid.person.id}`, parent.cookie)).agreed).toBe(false);
    await signWaiver(venueId, { phone: parent.phone, name: parent.name, participant: { id: kid.person.id, name: "Aisyah" } });
    expect((await ask(`?self=0&people=${kid.person.id}`, parent.cookie)).agreed).toBe(true);
    expect((await ask(`?self=1&people=${kid.person.id}`, parent.cookie)).agreed).toBe(true);
    // Another adult naming that child learns nothing.
    const stranger = await account(true);
    await signWaiver(venueId, { phone: stranger.phone, name: stranger.name });
    expect((await ask(`?self=0&people=${kid.person.id}`, stranger.cookie)).agreed).toBe(false);
  });

  it("asks everybody again when the venue changes its words", async () => {
    const regular = await account(true);
    await signWaiver(venueId, { phone: regular.phone, name: regular.name });
    expect((await ask("", regular.cookie)).agreed).toBe(true);
    await setWaiver(venueId, `${WORDS} Children under 12 are supervised by an adult.`);
    expect((await ask("", regular.cookie)).agreed).toBe(false);
  });

  it("says agreed, with no waiver, where the venue has none", async () => {
    await setWaiver(venueId, "");
    expect(await ask()).toEqual({ waiver: null, agreed: true });
  });
});

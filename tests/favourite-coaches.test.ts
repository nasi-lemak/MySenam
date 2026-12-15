import { beforeAll, describe, expect, it } from "vitest";
process.env.MYSENAM_DB = ":memory:";
import { NextRequest } from "next/server";
import { registerUser } from "../src/lib/auth";
import { saveCoach, retireCoach } from "../src/lib/coaching";
import { createVenue } from "../src/lib/store";
import { getDb } from "../src/lib/db";
import { setCoachChoice } from "../src/lib/lesson-coaches";
import { favouriteCoaches, favouriteCoachesExport, saveFavouriteCoach, removeFavouriteCoach } from "../src/lib/favourite-coaches";
import { GET } from "../src/app/api/my/favourite-coaches/route";
import { PUT, DELETE } from "../src/app/api/my/favourite-coaches/[coachId]/route";

let owner: number, other: number, venue: number, coach: number;
async function account(n: number) {
  const made = await registerUser({ name: "Coach Fan " + n, email: "coachfan" + n + "@example.my", phone: "017445000" + n, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user.id;
}
beforeAll(async () => {
  owner = await account(1);
  other = await account(2);
  const v = await createVenue({ name: "Favourite Coach Hall", area: "Ipoh", address: "1 Main Road", phone: "0512340000" });
  if (!v.ok) throw new Error(v.error);
  venue = v.venue.id;
  const c = await saveCoach(venue, { name: "Ana", sports: ["badminton"], rate: 80, hours: [{ weekday: 1, from: 540, until: 1080 }] });
  if (!c.ok) throw new Error(c.error);
  coach = c.coach.id;
});
describe("private favourite instructors", () => {
  it("saves idempotently and isolates accounts", async () => {
    expect(await saveFavouriteCoach(owner, coach)).toEqual({ ok: true });
    expect(await saveFavouriteCoach(owner, coach)).toEqual({ ok: true });
    expect((await favouriteCoaches(owner)).map((b) => b.id)).toEqual([coach]);
    expect(await favouriteCoaches(other)).toEqual([]);
    await removeFavouriteCoach(other, coach);
    expect(await favouriteCoaches(owner)).toHaveLength(1);
  });
  it("does not reveal a hidden coach and restores it when listed again", async () => {
    await getDb().prepare("UPDATE venues SET access = 'private' WHERE id = ?").run(venue);
    try {
      expect(await favouriteCoaches(owner)).toEqual([{ id: coach, coach: null }]);
      expect(await saveFavouriteCoach(other, coach)).toMatchObject({ ok: false, status: 404 });
    } finally { await getDb().prepare("UPDATE venues SET access = 'public' WHERE id = ?").run(venue); }
    expect((await favouriteCoaches(owner))[0].coach?.id).toBe(coach);
  });
  it("does not offer named booking when the venue assigns coaches", async () => {
    expect((await setCoachChoice(venue, "venue")).ok).toBe(true);
    try {
      expect(await favouriteCoaches(owner)).toEqual([{ id: coach, coach: null }]);
      expect(await saveFavouriteCoach(other, coach)).toMatchObject({ ok: false, status: 404 });
    } finally { await setCoachChoice(venue, "customer"); }
  });
  it("exports the saved reference and deletes it with the account", async () => {
    expect(await favouriteCoachesExport(owner)).toEqual([expect.objectContaining({ coach_id: coach })]);
    expect(await saveFavouriteCoach(other, coach)).toEqual({ ok: true });
    await getDb().prepare("DELETE FROM users WHERE id = ?").run(other);
    expect(await favouriteCoachesExport(other)).toEqual([]);
  });
  it("keeps a retired coach removable without revealing its details", async () => {
    expect(await retireCoach(coach, venue)).toBe(true);
    expect(await favouriteCoaches(owner)).toEqual([{ id: coach, coach: null }]);
    await removeFavouriteCoach(owner, coach);
    expect(await favouriteCoaches(owner)).toEqual([]);
  });
  it("requires authentication for reading and changing favourites", async () => {
    const url = "http://localhost/api/my/favourite-coaches";
    const ctx = { params: Promise.resolve({ coachId: "1" }) };
    expect((await GET(new NextRequest(url))).status).toBe(401);
    expect((await PUT(new NextRequest(url + "/1", { method: "PUT" }), ctx)).status).toBe(401);
    expect((await DELETE(new NextRequest(url + "/1", { method: "DELETE" }), ctx)).status).toBe(401);
  });
});

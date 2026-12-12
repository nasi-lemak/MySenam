import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { GET as listRoute } from "../src/app/api/my/favourites/route";
import { DELETE as removeRoute, PUT as addRoute } from "../src/app/api/my/favourites/[venueId]/route";
import { addAccess, setAccessSettings } from "../src/lib/access";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { addFavourite, favouriteIds, favouriteVenues, favouritesExport, MAX_FAVOURITES, removeFavourite } from "../src/lib/favourites";
import { exportCustomerData } from "../src/lib/privacy";
import { createResources } from "../src/lib/resources";
import { createVenue } from "../src/lib/store";

/**
 * Favourite venues (lib/favourites.ts, `/api/my/favourites`, docs/features/discovery.md#favourite-venues): saved by hand
 * by a signed-in account, one row however often, taken off however often; listed only while the account may see the
 * venue (a private one only while it is on its list; never a draft, one off the marketplace, closing or closed); never
 * another account's; signed out refused.
 */

let n = 0;
async function account() {
  const made = await registerUser({ name: `Fan ${++n}`, email: `fan${n}@example.my`, phone: `01733${String(10000 + n)}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { id: made.user.id, phone: made.user.phone, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
async function venue(name: string) {
  const v = await createVenue({ name, area: "Ipoh", address: `1 ${name}`, phone: "0512340000", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  const made = await createResources({ venueId: v.venue.id, sport: "badminton", count: 1, offPeakRate: 20, peakRate: 20 });
  if (!made.ok) throw new Error(made.error);
  return v.venue.id;
}
const request = (url: string, method: string, cookie?: string) =>
  new NextRequest(`http://localhost${url}`, { method, headers: cookie ? { cookie, origin: "http://localhost" } : { origin: "http://localhost" } });
const params = (venueId: number | string) => ({ params: Promise.resolve({ venueId: String(venueId) }) });

let hall: number;
let pitch: number;
let condo: number;
let club: number;
let fan: Awaited<ReturnType<typeof account>>;
let other: Awaited<ReturnType<typeof account>>;

beforeAll(async () => {
  hall = await venue("Fav Hall");
  pitch = await venue("Fav Pitch");
  condo = await venue("Fav Condo");
  club = await venue("Fav Club");
  await setAccessSettings(condo, { access: "private" });
  await setAccessSettings(club, { access: "members", listed: false });
  fan = await account();
  other = await account();
});

describe("saving a favourite venue", () => {
  it("is once however often it is saved, and off however often it is taken off", async () => {
    expect(await addFavourite(fan.id, hall)).toEqual({ ok: true });
    expect(await addFavourite(fan.id, hall)).toEqual({ ok: true });
    const rows = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM favourite_venues WHERE user_id = ? AND venue_id = ?").get(fan.id, hall)) as { n: number };
    expect(rows.n).toBe(1);
    expect(await favouriteIds(fan.id)).toEqual([hall]);
    await removeFavourite(fan.id, hall);
    await removeFavourite(fan.id, hall);
    expect(await favouriteIds(fan.id)).toEqual([]);
  });

  it("is kept one row by the table itself, whatever writes to it", async () => {
    await addFavourite(fan.id, pitch);
    await expect(getDb().prepare("INSERT INTO favourite_venues (user_id, venue_id) VALUES (?, ?)").run(fan.id, pitch)).rejects.toThrow();
    await removeFavourite(fan.id, pitch);
  });

  it("is refused for a venue the account may not see, and for one that is not there", async () => {
    // Private, and the account not on its list.
    expect(await addFavourite(fan.id, condo)).toMatchObject({ ok: false, status: 404 });
    expect(await addFavourite(fan.id, 999_999)).toMatchObject({ ok: false, status: 404 });
    const draft = await venue("Fav Draft");
    await getDb().prepare("UPDATE venues SET published_at = NULL WHERE id = ?").run(draft);
    expect(await addFavourite(fan.id, draft)).toMatchObject({ ok: false, status: 404 });
    // A members-only venue can be found and opened by anybody, so it can be saved.
    expect(await addFavourite(fan.id, club)).toEqual({ ok: true });
    await removeFavourite(fan.id, club);
  });

  it("lists the latest saved first, and only the account's own", async () => {
    await addFavourite(fan.id, hall);
    await getDb().prepare("UPDATE favourite_venues SET created_at = now() - interval '1 day' WHERE user_id = ? AND venue_id = ?").run(fan.id, hall);
    await addFavourite(fan.id, pitch);
    await addFavourite(other.id, club);
    expect(await favouriteIds(fan.id)).toEqual([pitch, hall]);
    expect(await favouriteIds(other.id)).toEqual([club]);
    expect((await favouriteVenues(fan.id)).map((v) => v.name)).toEqual(["Fav Pitch", "Fav Hall"]);
    expect((await favouriteVenues(fan.id, { limit: 1 })).map((v) => v.id)).toEqual([pitch]);
    // On a storefront, only its venues.
    expect(await favouriteIds(fan.id, { venueIds: [hall] })).toEqual([hall]);
    expect(await favouriteIds(fan.id, { venueIds: [] })).toEqual([]);
  });

  it("leaves out a venue once it is off the marketplace, closing or closed, and shows it again when it is back", async () => {
    const db = getDb();
    for (const [set, clear] of [
      ["suspended_at = now()", "suspended_at = NULL"],
      ["closed_at = '2099-01-01'", "closed_at = NULL"],
      ["closed_marked_at = now()", "closed_marked_at = NULL"],
    ]) {
      await db.prepare(`UPDATE venues SET ${set} WHERE id = ?`).run(hall);
      expect(await favouriteIds(fan.id)).toEqual([pitch]);
      expect(await addFavourite(fan.id, hall)).toMatchObject({ ok: false, status: 404 });
      await db.prepare(`UPDATE venues SET ${clear} WHERE id = ?`).run(hall);
      expect(await favouriteIds(fan.id)).toEqual([pitch, hall]);
    }
  });

  it("lists a private venue only while the account is on its list: one saved earlier is not shown after it leaves", async () => {
    const resident = await account();
    await addAccess(condo, [{ phone: resident.phone, name: "Resident" }], null);
    await getDb().prepare("UPDATE venue_access_list SET user_id = ? WHERE venue_id = ?").run(resident.id, condo);
    expect(await addFavourite(resident.id, condo)).toEqual({ ok: true });
    expect(await favouriteIds(resident.id)).toEqual([condo]);
    // Off the list (an entry that has ended): the row is kept, the venue is not shown and cannot be saved again.
    await getDb().prepare("UPDATE venue_access_list SET expires_on = '2000-01-01' WHERE venue_id = ?").run(condo);
    expect(await favouriteIds(resident.id)).toEqual([]);
    expect(await favouriteVenues(resident.id)).toEqual([]);
    expect(await addFavourite(resident.id, condo)).toMatchObject({ ok: false, status: 404 });
    // Back on it: there again.
    await getDb().prepare("UPDATE venue_access_list SET expires_on = NULL WHERE venue_id = ?").run(condo);
    expect(await favouriteIds(resident.id)).toEqual([condo]);
  });

  it("keeps at most a hundred per account", async () => {
    const collector = await account();
    const db = getDb();
    // A hundred other live venues, saved.
    await db
      .prepare(
        `INSERT INTO venues (name, area, address, phone, open_min, close_min, published_at)
         SELECT 'Fav Filler ' || g, 'Ipoh', 'x', '0512340000', 420, 1380, datetime('now') FROM generate_series(1, ?::int) g`
      )
      .run(MAX_FAVOURITES);
    await db
      .prepare("INSERT INTO favourite_venues (user_id, venue_id) SELECT ?, id FROM venues WHERE name LIKE 'Fav Filler %'")
      .run(collector.id);
    expect(await addFavourite(collector.id, hall)).toMatchObject({ ok: false, status: 409 });
    // One already kept is still saved again without complaint.
    const kept = ((await db.prepare("SELECT venue_id FROM favourite_venues WHERE user_id = ? LIMIT 1").get(collector.id)) as { venue_id: number }).venue_id;
    expect(await addFavourite(collector.id, kept)).toEqual({ ok: true });
  });

  it("is in the account's own data download, and goes with the account", async () => {
    expect((await favouritesExport(fan.id)).map((f) => f.venue).sort()).toEqual(["Fav Hall", "Fav Pitch"]);
    const exported = await exportCustomerData(fan.id);
    expect((exported!.favouriteVenues as { venue: string }[]).map((f) => f.venue).sort()).toEqual(["Fav Hall", "Fav Pitch"]);
    const gone = await account();
    await addFavourite(gone.id, hall);
    await getDb().prepare("DELETE FROM users WHERE id = ?").run(gone.id);
    const left = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM favourite_venues WHERE user_id = ?").get(gone.id)) as { n: number };
    expect(left.n).toBe(0);
  });
});

describe("the favourites routes", () => {
  it("refuse anybody signed out, to read, save or take off", async () => {
    expect((await listRoute(request("/api/my/favourites", "GET"))).status).toBe(401);
    expect((await addRoute(request(`/api/my/favourites/${hall}`, "PUT"), params(hall))).status).toBe(401);
    expect((await removeRoute(request(`/api/my/favourites/${hall}`, "DELETE"), params(hall))).status).toBe(401);
  });

  it("save and take off for the account signed in, the same however often, and list only its own", async () => {
    const me = await account();
    for (let i = 0; i < 2; i++) {
      const res = await addRoute(request(`/api/my/favourites/${pitch}`, "PUT", me.cookie), params(pitch));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ saved: true });
    }
    const list = await listRoute(request("/api/my/favourites", "GET", me.cookie));
    expect(list.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await list.json()).toEqual({ ids: [pitch] });
    // Somebody else's are not in it.
    expect(await (await listRoute(request("/api/my/favourites", "GET", other.cookie))).json()).toEqual({ ids: [club] });
    const detail = (await (await listRoute(request("/api/my/favourites?detail=1", "GET", me.cookie))).json()) as {
      venues: { id: number; name: string; area: string; courts: unknown[] }[];
    };
    expect(detail.venues.map((v) => [v.id, v.name, v.area, v.courts.length])).toEqual([[pitch, "Fav Pitch", "Ipoh", 1]]);
    for (let i = 0; i < 2; i++) {
      const res = await removeRoute(request(`/api/my/favourites/${pitch}`, "DELETE", me.cookie), params(pitch));
      expect(await res.json()).toEqual({ saved: false });
    }
    expect(await (await listRoute(request("/api/my/favourites", "GET", me.cookie))).json()).toEqual({ ids: [] });
  });

  it("answer 404 for a venue the account may not see, or an id that is not one", async () => {
    expect((await addRoute(request(`/api/my/favourites/${condo}`, "PUT", other.cookie), params(condo))).status).toBe(404);
    expect((await addRoute(request("/api/my/favourites/abc", "PUT", other.cookie), params("abc"))).status).toBe(404);
    expect((await removeRoute(request("/api/my/favourites/-1", "DELETE", other.cookie), params("-1"))).status).toBe(404);
  });
});

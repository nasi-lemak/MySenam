import { describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, authenticateAdmin, createAdmin, createAdminSession, ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { createVenue, listVenues } from "../src/lib/store";
import { createResources } from "../src/lib/resources";
import { venueActivity, venueBookingUrl, venueQrSvg } from "../src/lib/venue-link";
import { GET as qr } from "../src/app/api/venues/[id]/qr/route";
import { GET as link } from "../src/app/api/admin/booking-link/route";

/** A venue's booking link and its QR code, for the counter and the WhatsApp group. */

await ensureBootstrapAdmin();
const owner = (await authenticateAdmin("admin@mysenam.my", "mysenam-admin"))!;
const ownerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(owner.id)).token}`;
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

describe("the booking link", () => {
  it("is the venue's page, as a QR code anybody can scan", async () => {
    const venue = (await listVenues())[0];
    expect(await venueBookingUrl(venue.id)).toBe(`https://book.example.my/venue/${venue.id}`);
    const res = await qr(new NextRequest(`http://localhost/api/venues/${venue.id}/qr`), params(venue.id));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(await res.text()).toContain("<svg");
  });

  it("keeps a draft's code to its own staff", async () => {
    const made = await createVenue({ name: "Draft Hall", area: "PJ", address: "x", phone: "0300000000" });
    if (!made.ok) throw new Error("venue");
    await getDb().prepare("UPDATE venues SET published_at = NULL WHERE id = ?").run(made.venue.id);
    expect((await qr(new NextRequest(`http://localhost/api/venues/${made.venue.id}/qr`), params(made.venue.id))).status).toBe(404);
    const staffed = await qr(
      new NextRequest(`http://localhost/api/venues/${made.venue.id}/qr`, { headers: { cookie: ownerCookie } }),
      params(made.venue.id)
    );
    expect(staffed.status).toBe(200);
  });

  it("is given to a venue's own staff only", async () => {
    const [a, b] = await listVenues();
    const desk = await createAdmin({ name: "Desk", email: "link-desk@venue.my", password: "desk-password-1", venueId: a.id });
    if (!desk.ok) throw new Error(desk.error);
    const cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
    const mine = await link(new NextRequest(`http://localhost/api/admin/booking-link?venueId=${a.id}`, { headers: { cookie } }));
    // The venue's own link says so (lib/booking-source.ts), and carries a tag the venue gives, checked.
    expect(await mine.json()).toMatchObject({ url: `https://book.example.my/venue/${a.id}?via=venue_link`, tag: null });
    const tagged = await link(new NextRequest(`http://localhost/api/admin/booking-link?venueId=${a.id}&tag=Poster-June`, { headers: { cookie } }));
    expect(await tagged.json()).toMatchObject({ url: `https://book.example.my/venue/${a.id}?via=venue_link&c=poster-june`, tag: "poster-june" });
    expect((await link(new NextRequest(`http://localhost/api/admin/booking-link?venueId=${b.id}`, { headers: { cookie } }))).status).toBe(403);
  });

  it("is given for each of the venue's activities, the QR code and poster too, never for one it does not offer", async () => {
    const made = await createVenue({ name: "Two Sports Hall", area: "PJ", address: "x", phone: "0300000001" });
    if (!made.ok) throw new Error("venue");
    const id = made.venue.id;
    for (const sport of ["badminton", "futsal"]) await createResources({ venueId: id, sport, count: 1, offPeakRate: 20, peakRate: 20 });
    const res = await link(new NextRequest(`http://localhost/api/admin/booking-link?venueId=${id}&tag=league`, { headers: { cookie: ownerCookie } }));
    expect((await res.json()).activities).toEqual([
      { sport: "badminton", url: `https://book.example.my/venue/${id}?sport=badminton&via=venue_link&c=league` },
      { sport: "futsal", url: `https://book.example.my/venue/${id}?sport=futsal&via=venue_link&c=league` },
    ]);
    expect(await venueActivity(id, "futsal")).toBe("futsal");
    expect(await venueActivity(id, "swimming")).toBeNull();
    // The QR code for one activity is that activity's link; one the venue does not offer is the whole venue's.
    const qrFor = async (sport: string) => (await qr(new NextRequest(`http://localhost/api/venues/${id}/qr?sport=${sport}`), params(id))).text();
    expect(await qrFor("futsal")).not.toBe(await qrFor("badminton"));
    expect(await qrFor("swimming")).toBe(await (await qr(new NextRequest(`http://localhost/api/venues/${id}/qr`), params(id))).text());
    expect(await qrFor("futsal")).toBe(await venueQrSvg(id, null, "futsal"));
  });
});

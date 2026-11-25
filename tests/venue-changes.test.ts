import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { listActivity } from "../src/lib/activity";
import { createVenue, getVenue } from "../src/lib/store";
import { staffTranslator } from "../src/lib/staff-i18n";
import { retellVenueChange } from "../src/lib/venue-changes";
import * as venueRoute from "../src/app/api/admin/venues/[id]/route";

/**
 * A save of a venue's details in the staff activity log (round 11's follow-ups, found by *First day BE*): only the
 * fields whose value changed, by the names staff know them by and in the reader's staff language, never every field the
 * form sent by its code name; a save that changed nothing writes no entry.
 */

let venue: number;
let cookie: string;
let n = 0;

const patch = (body: unknown) =>
  venueRoute.PATCH(
    new NextRequest(`http://localhost/api/admin/venues/${venue}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.71.${++n % 250}.1`, cookie },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: String(venue) }) }
  );

const settingsEntries = async () => (await listActivity([venue])).filter((a) => a.action === "settings.changed");

beforeAll(async () => {
  const v = await createVenue({ name: "Log Courts", area: "Ampang", address: "2 Jalan Log", phone: "03-4251 7788" });
  if (!v.ok) throw new Error("venue");
  venue = v.venue.id;
  const admin = await createAdmin({ name: "Lina Manager", email: "lina@log.test", password: "a long enough password", venueId: venue, role: "manager" });
  if (!admin.ok) throw new Error(admin.error);
  cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(admin.admin.id)).token}`;
});

describe("a save of the venue's details, in the activity log", () => {
  it("lists only what changed, by name, though the form sent every field", async () => {
    const v = (await getVenue(venue))!;
    const res = await patch({ name: v.name, area: v.area, address: v.address, phone: v.phone, cancelCutoffHours: v.cancelCutoffHours, openMin: 0, closeMin: 24 * 60, weekHours: null, phoneWhatsapp: false, emergencyPhone: null, emergencyInfo: null });
    expect(res.status).toBe(200);
    const [entry] = await settingsEntries();
    expect(entry.detail).toBe("Venue details: opening time, closing time");
  });

  it("is read in the reader's staff language; an older entry of code names is shown as it was", () => {
    expect(retellVenueChange("Venue details: opening time, closing time", staffTranslator("ms", "MySenam"))).toBe("Butiran pusat: waktu buka, waktu tutup");
    expect(retellVenueChange("Venue details: opening time, closing time", staffTranslator("zh", "MySenam"))).toBe("场馆资料：开门时间、关门时间");
    expect(retellVenueChange("Venue details: name, openMin, closeMin", staffTranslator("ms", "MySenam"))).toBe("Venue details: name, openMin, closeMin");
    expect(retellVenueChange("Cleared a test booking", staffTranslator("ms", "MySenam"))).toBe("Cleared a test booking");
  });

  it("writes nothing for a save that changed nothing, and names a changed cutoff and number", async () => {
    const before = (await settingsEntries()).length;
    const v = (await getVenue(venue))!;
    expect((await patch({ name: v.name, openMin: v.openMin })).status).toBe(200);
    expect((await settingsEntries()).length).toBe(before);
    expect((await patch({ cancelCutoffHours: 6, phone: "03-7877 2211" })).status).toBe(200);
    expect((await settingsEntries())[0].detail).toBe("Venue details: phone number, cancellation cutoff");
  });
});

import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_GEOCODER = "off";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { stateOfAddress } from "../src/lib/holiday-calendar";
import { fillHolidays } from "../src/lib/peak";
import { venueSetup } from "../src/lib/setup";
import { createVenue } from "../src/lib/store";
import * as peakRoute from "../src/app/api/admin/peak-rules/route";

/**
 * B318 (the journey walk of 19 December 2026): nothing in setting up a venue said to fill in the public holidays, which
 * are priced like the weekend once listed, and the holidays' *Fill in* started on "every state" (national holidays only)
 * whatever the venue's address said. The setup checklist has an optional holidays step, done once holidays to come are
 * listed, and both start on the state the address names (docs/features/pricing.md#public-holidays).
 */

describe("the state an address names", () => {
  it("takes the state field first, as written, KL and Penang too", () => {
    expect(stateOfAddress("Selangor", "1 Jalan Ampang, Kuala Lumpur")).toBe("Selangor");
    expect(stateOfAddress("KL")).toBe("W.P. Kuala Lumpur");
    expect(stateOfAddress("Penang")).toBe("Pulau Pinang");
    expect(stateOfAddress("Malacca")).toBe("Melaka");
    expect(stateOfAddress("Negeri Sembilan")).toBe("Negeri Sembilan");
  });

  it("else the last state the address or area names, never a town", () => {
    // A street named after a state is not the venue's state: the address ends with its own.
    expect(stateOfAddress(null, "12 Jalan Perak, 50450 Kuala Lumpur")).toBe("W.P. Kuala Lumpur");
    expect(stateOfAddress("", "3 Jalan SS2/24, 47300 Petaling Jaya, Selangor", "Petaling Jaya")).toBe("Selangor");
    expect(stateOfAddress(null, "Lot 5, Jalan Tun Razak", "Johor Bahru")).toBe("Johor");
    // A town alone names no state: the choice is left to staff.
    expect(stateOfAddress(null, "8 Jalan Cheras", "Cheras")).toBeNull();
    expect(stateOfAddress(undefined)).toBeNull();
    // Part of a word is not a name.
    expect(stateOfAddress(null, "Jalan Perakman 4")).toBeNull();
  });
});

describe("the setup checklist's holidays step", () => {
  let venueId: number;
  let cookie: string;

  beforeAll(async () => {
    const made = await createVenue({ name: "Holiday Hall", area: "Shah Alam", address: "9 Jalan Kebun, 40460 Shah Alam, Selangor", phone: "0355512345" });
    if (!made.ok) throw new Error(made.error);
    venueId = made.venue.id;
    const admin = await createAdmin({ name: "Hana Manager", email: "hana@holidays.test", password: "a long enough password", venueId, role: "manager" });
    if (!admin.ok) throw new Error(admin.error);
    cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(admin.admin.id)).token}`;
  });

  it("is optional, names the state from the address, and is done once holidays to come are listed", async () => {
    const before = await venueSetup(venueId);
    expect(before.holidayState).toBe("Selangor");
    expect(before.steps.find((s) => s.id === "holidays")).toEqual({ id: "holidays", required: false, done: false });
    const filled = await fillHolidays(venueId, before.holidayState);
    expect(filled.ok && filled.added).toBeGreaterThan(0);
    expect((await venueSetup(venueId)).steps.find((s) => s.id === "holidays")?.done).toBe(true);
  });

  it("gives the holidays editor the state to start on", async () => {
    const res = await peakRoute.GET(new NextRequest(`http://localhost/api/admin/peak-rules?venueId=${venueId}`, { headers: { cookie } }));
    expect(res.status).toBe(200);
    expect((await res.json()).state).toBe("Selangor");
  });
});

import { describe, expect, it } from "vitest";
import { rankHostBookings } from "../src/lib/host-bookings";

const b = (code: string, overrides = {}) => ({
  code, date: "2027-01-05", startHour: 12, venueTimeZone: "Asia/Kuala_Lumpur",
  status: "confirmed", classId: null, sport: "badminton" as const, ...overrides,
});
const now = new Date("2027-01-05T00:00:00Z");
describe("host booking presentation order", () => {
  it("ranks real instants, not local wall clock across zones, without mutating input", () => {
    const rows = [b("KL", { startHour: 12 }), b("TOKYO", { startHour: 12, venueTimeZone: "Asia/Tokyo" }), b("EARLIER", { startHour: 9 })];
    expect(rankHostBookings(rows, ["KL","TOKYO","EARLIER"], [], "", now).map(x => x.code)).toEqual(["EARLIER","TOKYO","KL"]);
    expect(rows.map(x => x.code)).toEqual(["KL","TOKYO","EARLIER"]);
  });
  it("never offers a refused, started, cancelled, class or already-hosted booking", () => {
    const rows = [b("OK"), b("REFUSED"), b("PAST", { startHour: 7 }), b("CANCELLED", { status: "cancelled" }), b("CLASS", { classId: 1 }), b("HOSTED")];
    expect(rankHostBookings(rows, ["OK","PAST","CANCELLED","CLASS","HOSTED"], ["HOSTED"], "", now).map(x => x.code)).toEqual(["OK"]);
  });
});

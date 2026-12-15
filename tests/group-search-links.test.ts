import { describe, expect, it } from "vitest";
import { groupSearchPath, replacementSearchPath } from "../src/app/search/search-address";

describe("public search links", () => {
  it("retains search choices without forwarding a precise location or host intent", () => {
    const path = groupSearchPath({
      sport: "badminton", date: "2027-02-17", fromHour: 17, toHour: 22, minutes: 90,
      area: "Petaling Jaya", near: { lat: 3.1, lng: 101.6, km: 10, where: "Home" },
      has: ["parking"], sort: "nearest", people: 4, way: "times", host: true,
    });
    const url = new URL(path, "https://example.test");
    expect(url.pathname).toBe("/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      sport: "badminton", date: "2027-02-17", from: "17", to: "22", minutes: "90",
      area: "Petaling Jaya", has: "parking", people: "4", way: "times",
    });
  });

  it("uses a valid late-night search window and omits booking credentials", () => {
    const booking = { sport: "badminton", date: "2027-02-17", startHour: 23, endHour: 24.25, players: 4, code: "SECRET", phone: "12345678" };
    const url = new URL(replacementSearchPath(booking, "Petaling Jaya"), "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      sport: "badminton", date: "2027-02-17", from: "22", to: "23", minutes: "75",
      area: "Petaling Jaya", people: "4", way: "times",
    });
    expect(url.pathname).toBe("/search");
  });
});

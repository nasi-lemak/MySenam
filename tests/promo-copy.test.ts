import { describe, expect, it } from "vitest";

import { promoCopyForm } from "../src/lib/promo-math";
import type { PromoCode } from "../src/lib/types";

/**
 * *Duplicate* on a promo code (brief 9a): a new code's form filled from another's terms for staff to check and create,
 * never its uses or a date already past, and under a new name (the code itself is never edited).
 */

const original: PromoCode = {
  id: 7,
  code: "RAYA20",
  venueId: 3,
  venueName: "Club",
  sport: "badminton",
  description: "20% off for Raya",
  kind: "percent",
  value: 20,
  minHours: 2,
  validFrom: "2026-11-01",
  validTo: "2026-11-30",
  maxUses: 100,
  maxPerCustomer: 1,
  used: 87,
  status: "void",
  combinable: true,
  days: [1, 2, 3, 4, 5],
  fromMin: 22 * 60,
  untilMin: 25 * 60,
  firstTime: true,
  branches: [
    { id: 4, name: "South" },
    { id: 5, name: "East" },
  ],
};

describe("a code duplicated", () => {
  it("copies its terms and conditions", () => {
    const form = promoCopyForm(original, "2026-12-11", ["RAYA20"], [4, 5]);
    expect(form).toMatchObject({
      description: "20% off for Raya",
      kind: "percent",
      value: "20",
      sport: "badminton",
      minHours: "2",
      maxUses: "100",
      maxPerCustomer: "1",
      combinable: true,
      days: [1, 2, 3, 4, 5],
      fromTime: "22:00",
      // An end past midnight, as the form takes it (an end before the start runs into the next morning).
      untilTime: "01:00",
      firstTime: true,
      branchIds: [4, 5],
    });
  });

  it("never copies its uses or a date already past, and gives it a new name", () => {
    const form = promoCopyForm(original, "2026-12-11", ["RAYA20", "RAYA20-2"], [4, 5]);
    // No count of uses in the form at all: a new code starts at none.
    expect(Object.keys(form)).not.toContain("used");
    // It ran out: it starts today, and its end is for staff to choose.
    expect(form.validFrom).toBe("2026-12-11");
    expect(form.validTo).toBe("");
    // The first free name.
    expect(form.code).toBe("RAYA20-3");
  });

  it("keeps dates still to come, and starts today at the earliest", () => {
    expect(promoCopyForm({ ...original, validFrom: "2027-01-01", validTo: "2027-01-31" }, "2026-12-11", [], [])).toMatchObject({ validFrom: "2027-01-01", validTo: "2027-01-31" });
    expect(promoCopyForm({ ...original, validFrom: "2026-12-01", validTo: "2027-01-31" }, "2026-12-11", [], [])).toMatchObject({ validFrom: "2026-12-11", validTo: "2027-01-31" });
  });

  it("names a copy of a copy from the original's name, within twenty characters", () => {
    expect(promoCopyForm({ ...original, code: "RAYA20-2" }, "2026-12-11", ["RAYA20", "RAYA20-2"], []).code).toBe("RAYA20-3");
    const long = promoCopyForm({ ...original, code: "ABCDEFGHIJKLMNOPQRST" }, "2026-12-11", [], []).code;
    expect(long).toBe("ABCDEFGHIJKLMNOPQR-2");
    expect(long.length).toBeLessThanOrEqual(20);
  });

  it("offers only branches this member of staff may still choose, and copes with a code of no limits", () => {
    const form = promoCopyForm({ ...original, maxUses: null, maxPerCustomer: null, days: null, fromMin: null, untilMin: null, branches: [] , firstTime: false, combinable: false }, "2026-12-11", [], [4]);
    expect(form).toMatchObject({ maxUses: "", maxPerCustomer: "", days: [], fromTime: "", untilTime: "", branchIds: [], firstTime: false, combinable: false });
    expect(promoCopyForm(original, "2026-12-11", [], [4]).branchIds).toEqual([4]);
  });
});

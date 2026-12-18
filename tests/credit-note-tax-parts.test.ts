import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { ensureBootstrapAdmin } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { creditReceipt, issueReceipt } from "../src/lib/documents";
import { createVenue } from "../src/lib/store";
import { setVenueTax, taxIncluded } from "../src/lib/tax";

/**
 * M35: a receipt credited a part at a time (a pass's entries, places taken off a booking) gives back exactly the tax
 * it carried. Each part rounding its own tax gave an RM100 receipt at 6% (tax RM5.66) RM5.70 back in ten parts.
 */

let venueId: number;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const made = await createVenue({ name: "Credit Tax Hall", area: "PJ", address: "1 Jalan Ujian", phone: "0312340000" });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  await setVenueTax(venueId, { registered: true, rate: 6, regNo: "W10-TEST-0001" });
});

const net = async (id: number) =>
  (await getDb()
    .prepare(
      `SELECT SUM(CASE WHEN kind = 'receipt' THEN tax_amount ELSE -tax_amount END)::float AS tax,
              SUM(CASE WHEN kind = 'receipt' THEN total ELSE -total END)::float AS total
         FROM receipts WHERE id = ? OR credits_id = ?`
    )
    .get(id, id)) as { tax: number; total: number };

describe("credit notes for part of a receipt", () => {
  it("give back the receipt's tax to the sen when it is credited in full, a part at a time", async () => {
    const r = (await issueReceipt({ source: "m35:ten", venueId, name: "A", lines: [{ description: "10-entry pass", amount: 100 }], paidVia: "Cash", taxable: true }))!;
    expect(r.tax?.amount).toBe(5.66);
    for (let i = 0; i < 10; i++) {
      const cn = await creditReceipt("m35:ten", "receipt.why.cancelled", 1, { key: `entry:${i}`, amount: 10 });
      expect(cn?.total).toBe(10);
      // Each part's tax is the tax on what is credited so far, less what earlier parts took: never more than a sen off its own.
      expect(Math.abs((cn?.tax?.amount ?? 0) - taxIncluded(10, 6))).toBeLessThanOrEqual(0.01);
    }
    const after = await net(r.id);
    expect(after.total).toBe(0);
    expect(Math.round(after.tax * 100)).toBe(0);
  });

  it("credited in part, the tax given back is the tax on the part credited", async () => {
    const r = (await issueReceipt({ source: "m35:part", venueId, name: "B", lines: [{ description: "Court hire", amount: 63.6 }], paidVia: "Cash", taxable: true }))!;
    const parts = [21.2, 21.2];
    for (const [i, amount] of parts.entries()) await creditReceipt("m35:part", "receipt.why.cancelled", 1, { key: `place:${i}`, amount });
    const after = await net(r.id);
    expect(after.total).toBeCloseTo(21.2, 2);
    // The sale left (RM21.20) carries the receipt's tax less the tax on RM42.40 credited.
    expect(after.tax).toBeCloseTo(r.tax!.amount - taxIncluded(42.4, 6), 2);
  });
});

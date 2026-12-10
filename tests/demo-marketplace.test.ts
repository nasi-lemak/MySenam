import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_MARKETPLACE = "on";

import { seedDemoData } from "../src/lib/demo";
import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { listVenues } from "../src/lib/store";

/**
 * FAM-06: on a marketplace, stored credit belongs to the venue that sold it, so the demo customer's credit is bought
 * at the flagship's counter. Before, it was refused there (no venue named) and the demo said it was made anyway.
 */

let adminId: number;
beforeAll(async () => {
  await ensureBootstrapAdmin();
  adminId = (await listAdmins())[0].id;
});

describe("the demo on a marketplace", () => {
  it("makes the demo customer's credit at a venue, and reports nothing as made that was not", async () => {
    const result = await seedDemoData({ adminId });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.failed).toEqual([]);
    expect(result.extras).toContain(`a customer holding RM80 of credit`);
    const arena = (await listVenues())[0];
    const credit = (await getDb()
      .prepare("SELECT w.amount, w.venue_id FROM wallet_entries w JOIN users u ON u.id = w.user_id WHERE u.email = 'aiman@example.com'")
      .all()) as { amount: number; venue_id: number | null }[];
    expect(credit.map((c) => [Number(c.amount), c.venue_id])).toEqual([[80, arena.id]]);
  }, 120_000);
});

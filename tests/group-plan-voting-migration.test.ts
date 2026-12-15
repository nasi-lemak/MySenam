import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { runStep } from "../src/lib/db-steps";

/**
 * Migration 0495 (group plans' voting mode, ADR 0112) on an install with plans and ballots already cast: every plan is
 * casual, as it always was, and every ballot stays as it was, counted once and belonging to no account; running it again
 * changes nothing; a verified ballot is one per account.
 */

const DIR = path.join(__dirname, "..", "db", "migrations");
const FILES = fs.readdirSync(DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
const MIGRATION = "0495_group_plan_voting.sql";

async function run(db: PGlite, files: string[]): Promise<void> {
  for (const f of files) {
    const version = f.replace(/\.sql$/, "");
    await db.transaction(async (tx) => {
      await tx.exec(fs.readFileSync(path.join(DIR, f), "utf8"));
      await runStep(version, { query: async (sql, params) => ({ rows: (await tx.query(sql, params)).rows as Record<string, unknown>[] }) });
    });
  }
}

describe("migration 0495 on plans voted on before voting modes", () => {
  it("makes every existing plan casual and keeps every ballot as cast", async () => {
    const db = new PGlite({ extensions: { citext } });
    await run(db, FILES.filter((f) => f < "0495"));
    const owner = (await db.query<{ id: number }>("INSERT INTO users (name, email, phone, password_hash) VALUES ('Old', 'old@plan.my', '0123000000', 'x') RETURNING id")).rows[0].id;
    const plan = "d".repeat(36);
    await db.query("INSERT INTO group_plans (id, owner_id, choices, dates, expires_at) VALUES ($1, $2, '{}', '[\"2027-01-01\",\"2027-01-02\"]', now() + interval '3 days')", [plan, owner]);
    await db.query("INSERT INTO group_plan_votes (plan_id, voter_key, option_index) VALUES ($1, 'k1', 0), ($1, 'k2', 1), ($1, 'k3', 1)", [plan]);

    await run(db, [MIGRATION]);
    await run(db, [MIGRATION]);

    expect((await db.query("SELECT voting FROM group_plans WHERE id = $1", [plan])).rows).toEqual([{ voting: "casual" }]);
    expect((await db.query("SELECT voter_key, option_index, user_id FROM group_plan_votes ORDER BY voter_key")).rows).toEqual([
      { voter_key: "k1", option_index: 0, user_id: null },
      { voter_key: "k2", option_index: 1, user_id: null },
      { voter_key: "k3", option_index: 1, user_id: null },
    ]);
    await expect(db.query("UPDATE group_plans SET voting = 'anyone' WHERE id = $1", [plan])).rejects.toThrow();
    const voter = (await db.query<{ id: number }>("INSERT INTO users (name, email, phone, password_hash) VALUES ('Voter', 'voter@plan.my', '0123000001', 'x') RETURNING id")).rows[0].id;
    await db.query("INSERT INTO group_plan_votes (plan_id, voter_key, option_index, user_id) VALUES ($1, 'a1', 0, $2)", [plan, voter]);
    await expect(db.query("INSERT INTO group_plan_votes (plan_id, voter_key, option_index, user_id) VALUES ($1, 'a2', 1, $2)", [plan, voter])).rejects.toThrow();
    // Closing the voter's account takes their ballot with it; the browsers' stay.
    await db.query("DELETE FROM users WHERE id = $1", [voter]);
    expect((await db.query("SELECT voter_key FROM group_plan_votes ORDER BY voter_key")).rows).toEqual([{ voter_key: "k1" }, { voter_key: "k2" }, { voter_key: "k3" }]);
    await db.close();
  }, 300_000);
});

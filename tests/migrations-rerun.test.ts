import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { runStep } from "../src/lib/db-steps";

const DIR = path.join(__dirname, "..", "db", "migrations");
const FILES = fs.readdirSync(DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
async function apply(db: PGlite, f: string) {
  const version = f.replace(/\.sql$/, "");
  await db.transaction(async (tx) => {
    await tx.exec(fs.readFileSync(path.join(DIR, f), "utf8"));
    await runStep(version, { query: async (sql, params) => ({ rows: (await tx.query(sql, params)).rows as Record<string, unknown>[] }) });
  });
}
/**
 * The migration runner records each file by name, but a migration from 0324 on must also be safe to apply again
 * (docs/architecture/database.md): IF NOT EXISTS, a constraint or trigger dropped before it is re-added, a singleton row
 * inserted ON CONFLICT DO NOTHING. Every file is applied to a fresh database, then each from 0324 a second time.
 */
describe("migrations from 0324 on", () => {
  it("apply again on a migrated database without error", async () => {
    const db = new PGlite({ extensions: { citext } });
    for (const f of FILES) await apply(db, f);
    const failed: string[] = [];
    for (const f of FILES.filter((f) => f >= "0324")) {
      try { await apply(db, f); } catch (e) { failed.push(`${f}: ${(e as Error).message}`); }
    }
    expect(failed).toEqual([]);
  }, 300_000);
});

import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { runStep } from "../src/lib/db-steps";
import { staffingDuring } from "../src/lib/types";

/**
 * Migration 0365 (staffed times to the minute; docs/features/venue-operations.md, "Resources nobody is standing next
 * to") on venues with whole-hour staffed hours: each is carried over exactly, times 60 (always, never, a daytime window,
 * one past midnight, one across midnight), so every booking is judged as it was; the hour columns stay, obsolete, for a
 * release still serving while it migrates; running it again changes nothing and never brings stale hours back over
 * minutes set since; a half window or a time past 4 AM is refused from then on. Migration 0387 then drops the hour
 * columns, leaving every venue's minutes as they were.
 */

const DIR = path.join(__dirname, "..", "db", "migrations");
const FILES = fs.readdirSync(DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
const MIGRATION = "0365_staffed_minutes.sql";

async function run(db: PGlite, files: string[]): Promise<void> {
  for (const f of files) {
    const version = f.replace(/\.sql$/, "");
    await db.transaction(async (tx) => {
      await tx.exec(fs.readFileSync(path.join(DIR, f), "utf8"));
      await runStep(version, { query: async (sql, params) => ({ rows: (await tx.query(sql, params)).rows as Record<string, unknown>[] }) });
    });
  }
}

describe("migration 0365 on venues with staffed hours in whole hours", () => {
  it("carries every venue's hours over as the same minutes, and judges every booking as before", async () => {
    const db = new PGlite({ extensions: { citext } });
    await run(db, FILES.filter((f) => f < "0365"));
    const venue = async (name: string, from: number | null, to: number | null) =>
      (
        await db.query<{ id: number }>(
          "INSERT INTO venues (name, area, address, phone, time_zone, staffed_from, staffed_to) VALUES ($1, 'PJ', 'x', '031', 'Asia/Kuala_Lumpur', $2, $3) RETURNING id",
          [name, from, to]
        )
      ).rows[0].id;
    const hours: Record<number, [number | null, number | null]> = {};
    for (const [name, from, to] of [
      ["Always", null, null],
      ["Never", 0, 0],
      ["Daytime", 9, 18],
      ["Late", 8, 26],
      ["Overnight", 22, 6],
      ["Small hours", 0, 28],
    ] as const)
      hours[await venue(name, from, to)] = [from, to];

    await run(db, [MIGRATION]);

    const rows = (await db.query<{ id: number; staffed_from_min: number | null; staffed_to_min: number | null }>(
      "SELECT id, staffed_from_min, staffed_to_min FROM venues ORDER BY id"
    )).rows;
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      const [from, to] = hours[row.id];
      expect([row.staffed_from_min, row.staffed_to_min]).toEqual([from === null ? null : from * 60, to === null ? null : to * 60]);
      // Each booking on the quarter hour is judged as the hour-by-hour check did.
      const venueNow = { staffedFromMin: row.staffed_from_min, staffedToMin: row.staffed_to_min };
      for (let start = 0; start + 60 <= 1680; start += 15) {
        const unstaffedHour = (h: number) =>
          from === null || to === null ? false : from === to ? true : from < to ? h < from || h >= to : h < from && h >= to;
        const touched = [Math.floor(start / 60), Math.floor((start + 59) / 60)].map(unstaffedHour);
        const before = touched.every(Boolean) ? "unstaffed" : touched.some(Boolean) ? "partly" : "staffed";
        expect(staffingDuring(venueNow, start, start + 60)).toBe(before);
      }
    }
    const columns = (await db.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'venues' AND column_name LIKE 'staffed%'"
    )).rows.map((r) => r.column_name).sort();
    // The old hour columns are still there, as they were, for the release still serving.
    expect(columns).toEqual(["staffed_from", "staffed_from_min", "staffed_to", "staffed_to_min"]);
    const daytime = Number(Object.entries(hours).find(([, h]) => h[0] === 9)![0]);
    expect((await db.query("SELECT staffed_from, staffed_to FROM venues WHERE id = $1", [daytime])).rows[0]).toEqual({ staffed_from: 9, staffed_to: 18 });

    // Running it again changes nothing.
    const before = JSON.stringify((await db.query("SELECT * FROM venues ORDER BY id")).rows);
    await run(db, [MIGRATION]);
    expect(JSON.stringify((await db.query("SELECT * FROM venues ORDER BY id")).rows)).toBe(before);

    // Minutes set since (the hours left stale) are not overwritten by running it again.
    await db.query("UPDATE venues SET staffed_from_min = 545, staffed_to_min = 1075 WHERE id = $1", [daytime]);
    await run(db, [MIGRATION]);
    expect((await db.query("SELECT staffed_from_min, staffed_to_min FROM venues WHERE id = $1", [daytime])).rows[0]).toEqual({ staffed_from_min: 545, staffed_to_min: 1075 });

    // From now on: both ends or neither, within the business day.
    const id = rows[0].id;
    await expect(db.query("UPDATE venues SET staffed_from_min = 450, staffed_to_min = NULL WHERE id = $1", [id])).rejects.toThrow();
    await expect(db.query("UPDATE venues SET staffed_from_min = 450, staffed_to_min = 1681 WHERE id = $1", [id])).rejects.toThrow();
    await db.query("UPDATE venues SET staffed_from_min = 450, staffed_to_min = 1335 WHERE id = $1", [id]);

    // A later release drops the hour columns; the minutes stay as they were.
    const kept = JSON.stringify((await db.query("SELECT id, staffed_from_min, staffed_to_min FROM venues ORDER BY id")).rows);
    await run(db, FILES.filter((f) => f > MIGRATION));
    const left = (await db.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'venues' AND column_name LIKE 'staffed%'"
    )).rows.map((r) => r.column_name).sort();
    expect(left).toEqual(["staffed_from_min", "staffed_to_min"]);
    expect(JSON.stringify((await db.query("SELECT id, staffed_from_min, staffed_to_min FROM venues ORDER BY id")).rows)).toBe(kept);
    await db.close();
  });
});

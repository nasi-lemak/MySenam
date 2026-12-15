import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { runStep } from "../src/lib/db-steps";
import { ACCOUNT_BOOKING } from "../src/lib/store";

/**
 * Migration 0475 (ADR 0109; lib/store.ts `ACCOUNT_BOOKING`) on an install with counter bookings already made for children
 * on a guardian's number, and guest bookings on a number an account holds: it adds where a place's relationship and a
 * claim are kept and fills in neither, so nothing is put on an account because a number matches (D19: no booking is
 * reassigned from a phone match); every booking and place is otherwise as it was; running it again changes nothing.
 */

const DIR = path.join(__dirname, "..", "db", "migrations");
const FILES = fs.readdirSync(DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
const MIGRATION = "0475_booking_access_by_relationship.sql";

async function run(db: PGlite, files: string[]): Promise<void> {
  for (const f of files) {
    const version = f.replace(/\.sql$/, "");
    await db.transaction(async (tx) => {
      await tx.exec(fs.readFileSync(path.join(DIR, f), "utf8"));
      await runStep(version, { query: async (sql, params) => ({ rows: (await tx.query(sql, params)).rows as Record<string, unknown>[] }) });
    });
  }
}

describe("migration 0475 on bookings made before it", () => {
  it("keeps no relationship and no claim for any of them, and changes nothing else", async () => {
    const db = new PGlite({ extensions: { citext } });
    await run(db, FILES.filter((f) => f < "0475"));
    const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: number }>(`${sql} RETURNING id`, params)).rows[0].id;

    const venue = await id("INSERT INTO venues (name, area, address, phone, time_zone) VALUES ('Old Hall', 'PJ', 'x', '031', 'Asia/Kuala_Lumpur')");
    const court = await id("INSERT INTO courts (venue_id, name, sport, off_peak_rate, peak_rate) VALUES ($1, 'C1', 'badminton', 20, 20)", [venue]);
    const parent = await id(
      "INSERT INTO users (name, email, phone, password_hash, phone_verified_at, verified_phone) VALUES ('Parent', 'p@old.my', '0123400000', 'x', '2026-01-01 00:00:00', '60123400000')"
    );
    const kid = await id("INSERT INTO participants (display_name, origin, created_by_user_id) VALUES ('Bilal', 'account', $1)", [parent]);
    await id(
      "INSERT INTO participant_guardians (participant_id, user_id, relationship, authority_declared_at, provenance) VALUES ($1, $2, 'parent', now(), 'online')",
      [kid, parent]
    );
    const booking = (code: string) =>
      id(
        "INSERT INTO bookings (code, court_id, date, start_min, end_min, starts_at, ends_at, name, phone, total_price, status) VALUES ($1, $2, '2026-12-20', 540, 600, '2026-12-20T01:00:00Z', '2026-12-20T02:00:00Z', 'Parent', '0123400000', 20, 'confirmed')",
        [code, court]
      );
    const counter = await booking("MS-OLDKID");
    await id("INSERT INTO booking_participants (booking_id, takes_part_as, participant_id, name) VALUES ($1, 'participant', $2, 'Bilal')", [counter, kid]);
    const guest = await booking("MS-OLDGST");
    const bookingsBefore = JSON.stringify((await db.query("SELECT * FROM bookings ORDER BY id")).rows);
    const placesBefore = (await db.query("SELECT * FROM booking_participants ORDER BY id")).rows;

    await run(db, [MIGRATION]);

    const places = (await db.query<Record<string, unknown>>("SELECT * FROM booking_participants ORDER BY id")).rows;
    expect(places.map((r) => r.via_guardian_id)).toEqual([null]);
    expect(places.map(({ via_guardian_id: _via, ...rest }) => rest)).toEqual(placesBefore);
    const rows = (await db.query<Record<string, unknown>>("SELECT id, user_id, claimed_by_user_id, claimed_at FROM bookings ORDER BY id")).rows;
    expect(rows).toEqual([
      { id: counter, user_id: null, claimed_by_user_id: null, claimed_at: null },
      { id: guest, user_id: null, claimed_by_user_id: null, claimed_at: null },
    ]);
    const stripped = (await db.query<Record<string, unknown>>("SELECT * FROM bookings ORDER BY id")).rows.map(({ claimed_by_user_id: _c, claimed_at: _a, ...rest }) => rest);
    expect(JSON.stringify(stripped)).toBe(bookingsBefore);

    // Neither is the account's, though it holds and has checked the number both were booked on and is the child's guardian.
    const theirs = (await db.query(`SELECT b.id FROM bookings b WHERE ${ACCOUNT_BOOKING("b").replace(/\?/g, () => "$1")}`, [parent])).rows;
    expect(theirs).toEqual([]);

    // Running it again changes nothing.
    const after = JSON.stringify([(await db.query("SELECT * FROM bookings ORDER BY id")).rows, (await db.query("SELECT * FROM booking_participants ORDER BY id")).rows]);
    await run(db, [MIGRATION]);
    expect(JSON.stringify([(await db.query("SELECT * FROM bookings ORDER BY id")).rows, (await db.query("SELECT * FROM booking_participants ORDER BY id")).rows])).toBe(after);
    await db.close();
  });
});

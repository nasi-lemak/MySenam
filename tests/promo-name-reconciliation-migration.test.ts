import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import pg from "pg";
import { runStep } from "../src/lib/db-steps";

/**
 * Migrations 0413 and 0506 (B163, B223; the owner's decision D15 of 15 December 2026) on installs whose branch codes
 * already shared names: two codes of one name at a branch, three, a branch's own code and another branch's, a name that
 * was already unique, and a set-aside code that had been used at that branch. 0413 keeps each branch's name with the
 * code its customers were already given; 0506 records every code it set aside and how often it had been used there,
 * changes no code, branch, use or booking, and is safe to run again or after an attempt that failed part-way. It
 * replays the SQL itself: on PGlite always, and on a fresh database of the Postgres server `TEST_DATABASE_URL` names
 * where one is given.
 */

interface Replay {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** One migration's SQL (and its step), in one transaction. */
  migrate(sql: string, version: string): Promise<void>;
  close(): Promise<void>;
}

async function onPGlite(): Promise<Replay> {
  const db = new PGlite({ extensions: { citext } });
  return {
    query: async <T,>(sql: string, params?: unknown[]) => ({ rows: (await db.query(sql, params)).rows as T[] }),
    migrate: async (sql, version) => {
      await db.transaction(async (tx) => {
        await tx.exec(sql);
        await runStep(version, { query: async (q, params) => ({ rows: (await tx.query(q, params)).rows as Record<string, unknown>[] }) });
      });
    },
    close: () => db.close(),
  };
}

async function onPostgres(server: string): Promise<Replay> {
  const name = `promo0506_${process.pid}_${Date.now()}`;
  const admin = new pg.Client({ connectionString: server });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(server);
  url.pathname = `/${name}`;
  const db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  return {
    query: async <T,>(sql: string, params?: unknown[]) => ({ rows: (await db.query(sql, params)).rows as T[] }),
    migrate: async (sql, version) => {
      await db.query("BEGIN");
      try {
        await db.query(sql);
        await runStep(version, { query: async (q, params) => ({ rows: (await db.query(q, params)).rows as Record<string, unknown>[] }) });
        await db.query("COMMIT");
      } catch (err) {
        await db.query("ROLLBACK");
        throw err;
      }
    },
    close: async () => {
      await db.end();
      await admin.query(`DROP DATABASE IF EXISTS ${name}`);
      await admin.end();
    },
  };
}

const DIR = path.join(__dirname, "..", "db", "migrations");
const FILES = fs.readdirSync(DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
const SQL = (prefix: string) => fs.readFileSync(path.join(DIR, FILES.find((f) => f.startsWith(prefix))!), "utf8");

async function run(db: Replay, files: string[]): Promise<void> {
  for (const f of files) await db.migrate(fs.readFileSync(path.join(DIR, f), "utf8"), f.replace(/\.sql$/, ""));
}

/** An install before 0413 with every shape of shared name at East, and uses of a code East does not find. */
async function install(db: Replay) {
  const venue = async (name: string) =>
    (await db.query<{ id: number }>("INSERT INTO venues (name, area, address, phone, time_zone) VALUES ($1, 'PJ', 'x', '031', 'Asia/Kuala_Lumpur') RETURNING id", [name])).rows[0].id;
  const [north, south, east, west] = [await venue("North"), await venue("South"), await venue("East"), await venue("West")];
  const promo = async (venueId: number, code: string, maxUses: number | null = null) =>
    (
      await db.query<{ id: number }>(
        "INSERT INTO promo_codes (code, venue_id, description, kind, value, valid_from, valid_to, max_uses) VALUES ($1, $2, 'Raya', 'percent', 10, '2026-01-01', '2027-12-31', $3) RETURNING id",
        [code, venueId, maxUses]
      )
    ).rows[0].id;
  const branch = (promoId: number, venueId: number) => db.query("INSERT INTO promo_code_branches (promo_id, venue_id) VALUES ($1, $2)", [promoId, venueId]);
  // Two codes of one name at East.
  const northRaya = await promo(north, "RAYA10");
  const southRaya = await promo(south, "RAYA10", 10);
  // Three, one written in small letters.
  const northWeekend = await promo(north, "WEEKEND");
  const southWeekend = await promo(south, "weekend");
  const westWeekend = await promo(west, "WEEKEND");
  // East's own code, and South's of the same name naming East.
  const eastSale = await promo(east, "SALE5");
  const southSale = await promo(south, "SALE5");
  // A name nobody else uses at East.
  const northSolo = await promo(north, "SOLO8");
  for (const p of [northRaya, southRaya, northWeekend, southWeekend, westWeekend, southSale, northSolo]) await branch(p, east);

  // South's RAYA10 was used twice at East (before North's named East) and once at South: the bookings keep their discount.
  const court = async (venueId: number) =>
    (await db.query<{ id: number }>("INSERT INTO courts (venue_id, name, sport, off_peak_rate, peak_rate) VALUES ($1, 'C1', 'badminton', 20, 20) RETURNING id", [venueId])).rows[0].id;
  const [eastCourt, southCourt] = [await court(east), await court(south)];
  let k = 0;
  const used = async (courtId: number, promoId: number) => {
    const b = (
      await db.query<{ id: number }>(
        `INSERT INTO bookings (code, court_id, sport, date, start_min, end_min, starts_at, ends_at, name, phone, total_price, status, payment_status, paid_via)
         VALUES ($1, $2, 'badminton', '2026-11-01', $3, $4, $5, $6, 'Aina', '0123456789', 18, 'confirmed', 'paid', 'cash') RETURNING id`,
        [`MS-PROMO${++k}`, courtId, 540 + k * 60, 600 + k * 60, `2026-11-01T${String(1 + k).padStart(2, "0")}:00:00Z`, `2026-11-01T${String(2 + k).padStart(2, "0")}:00:00Z`]
      )
    ).rows[0].id;
    await db.query("INSERT INTO promo_uses (promo_id, booking_id, discount) VALUES ($1, $2, 2)", [promoId, b]);
  };
  await used(eastCourt, southRaya);
  await used(eastCourt, southRaya);
  await used(southCourt, southRaya);
  return { north, south, east, west, northRaya, southRaya, northWeekend, southWeekend, westWeekend, eastSale, southSale, northSolo };
}

/** Everything a customer's code, use or booking is: compared before and after, so that nothing of it changes. */
async function records(db: Replay): Promise<unknown> {
  return {
    codes: (await db.query("SELECT id, code, venue_id, status, used_count, max_uses FROM promo_codes ORDER BY id")).rows,
    branches: (await db.query("SELECT promo_id, venue_id FROM promo_code_branches ORDER BY promo_id, venue_id")).rows,
    uses: (await db.query("SELECT id, promo_id, booking_id, discount::float AS discount FROM promo_uses ORDER BY id")).rows,
    bookings: (await db.query("SELECT id, code, total_price::float AS total, status FROM bookings ORDER BY id")).rows,
  };
}

const recorded = async (db: Replay) =>
  (await db.query<{ venue_id: number; code: string; kept_promo_id: number; set_aside_promo_id: number; set_aside_uses: number }>(
    "SELECT venue_id, code, kept_promo_id, set_aside_promo_id, set_aside_uses FROM promo_name_reconciliations ORDER BY code, set_aside_promo_id"
  )).rows;
const owner = async (db: Replay, venueId: number, code: string) =>
  Number((await db.query<{ promo_id: number }>("SELECT promo_id FROM promo_venue_names WHERE venue_id = $1 AND code = $2", [venueId, code])).rows[0]?.promo_id);

const ENGINES: [string, () => Promise<Replay>][] = [["PGlite", onPGlite]];
if (process.env.TEST_DATABASE_URL) ENGINES.push(["Postgres", () => onPostgres(process.env.TEST_DATABASE_URL!)]);

describe.each(ENGINES)("migration 0506 on installs whose branch codes shared names (%s)", (_engine, open) => {
  it("records each code 0413 set aside, with its uses there, and changes no code, branch, use or booking", { timeout: 300_000 }, async () => {
    const db = await open();
    await run(db, FILES.filter((f) => f < "0413"));
    const s = await install(db);
    const before = await records(db);
    await run(db, FILES.filter((f) => f >= "0413"));

    // Each name at East stays with the code East's customers were already given: its own, else the oldest.
    expect(await owner(db, s.east, "RAYA10")).toBe(s.northRaya);
    expect(await owner(db, s.east, "WEEKEND")).toBe(s.northWeekend);
    expect(await owner(db, s.east, "SALE5")).toBe(s.eastSale);
    expect(await owner(db, s.east, "SOLO8")).toBe(s.northSolo);
    expect(await recorded(db)).toEqual([
      { venue_id: s.east, code: "RAYA10", kept_promo_id: s.northRaya, set_aside_promo_id: s.southRaya, set_aside_uses: 2 },
      { venue_id: s.east, code: "SALE5", kept_promo_id: s.eastSale, set_aside_promo_id: s.southSale, set_aside_uses: 0 },
      { venue_id: s.east, code: "WEEKEND", kept_promo_id: s.northWeekend, set_aside_promo_id: s.southWeekend, set_aside_uses: 0 },
      { venue_id: s.east, code: "WEEKEND", kept_promo_id: s.northWeekend, set_aside_promo_id: s.westWeekend, set_aside_uses: 0 },
    ]);
    // Nothing a customer holds or paid changed: every code, branch, use and booking as it was, South's three uses counted.
    expect(await records(db)).toEqual(before);
    expect((await db.query<{ used_count: number }>("SELECT used_count FROM promo_codes WHERE id = $1", [s.southRaya])).rows[0].used_count).toBe(3);

    // Run again (an upgrade repeated): nothing recorded twice, nothing changed.
    const at = (await db.query("SELECT venue_id, set_aside_promo_id, recorded_at FROM promo_name_reconciliations ORDER BY 1, 2")).rows;
    await db.migrate(SQL("0506"), "0506_promo_name_reconciliations");
    await db.migrate(SQL("0413"), "0413_promo_venue_names");
    await db.migrate(SQL("0506"), "0506_promo_name_reconciliations");
    expect((await db.query("SELECT venue_id, set_aside_promo_id, recorded_at FROM promo_name_reconciliations ORDER BY 1, 2")).rows).toEqual(at);
    expect(await records(db)).toEqual(before);

    // B223: taking East off the code that holds a name passes it to the one East now gives (the oldest still naming it).
    await db.query("DELETE FROM promo_code_branches WHERE promo_id = $1 AND venue_id = $2", [s.northRaya, s.east]);
    expect(await owner(db, s.east, "RAYA10")).toBe(s.southRaya);
    await db.query("DELETE FROM promo_code_branches WHERE promo_id = $1 AND venue_id = $2", [s.northWeekend, s.east]);
    expect(await owner(db, s.east, "WEEKEND")).toBe(s.southWeekend);
    // Taking East off a code that does not hold its name there changes nothing.
    await db.query("DELETE FROM promo_code_branches WHERE promo_id = $1 AND venue_id = $2", [s.southSale, s.east]);
    expect(await owner(db, s.east, "SALE5")).toBe(s.eastSale);
    // The last code naming East by a name: the name is free there.
    await db.query("DELETE FROM promo_code_branches WHERE promo_id = $1 AND venue_id = $2", [s.northSolo, s.east]);
    expect(await owner(db, s.east, "SOLO8")).toBeNaN();
    // And still no new overlap: another RAYA10 naming East is refused.
    const lone = (await db.query<{ id: number }>("INSERT INTO venues (name, area, address, phone, time_zone) VALUES ('Lone', 'PJ', 'x', '031', 'Asia/Kuala_Lumpur') RETURNING id")).rows[0].id;
    const loneRaya = (await db.query<{ id: number }>("INSERT INTO promo_codes (code, venue_id, description, kind, value, valid_from, valid_to) VALUES ('RAYA10', $1, 'x', 'percent', 5, '2026-01-01', '2027-12-31') RETURNING id", [lone])).rows[0].id;
    await expect(db.query("INSERT INTO promo_code_branches (promo_id, venue_id) VALUES ($1, $2)", [loneRaya, s.east])).rejects.toThrow();
    // What was recorded stays as the history of the upgrade.
    expect(await recorded(db)).toHaveLength(4);
    await db.close();
  });

  it("finishes after an upgrade that failed part-way, and mends a name a third code took after 0413 freed it (B223)", { timeout: 300_000 }, async () => {
    const db = await open();
    await run(db, FILES.filter((f) => f < "0413"));
    const s = await install(db);
    const before = await records(db);
    // 0413 fails part-way: nothing of it stays, and the next start applies it whole.
    await expect(db.migrate(`${SQL("0413")}\nSELECT 1 / 0;`, "0413_promo_venue_names")).rejects.toThrow();
    expect((await db.query("SELECT to_regclass('promo_venue_names') AS t")).rows).toEqual([{ t: null }]);
    await run(db, FILES.filter((f) => f >= "0413" && f < "0506"));

    // Under 0413's trigger: East taken off North's RAYA10 freed the name, though South's still names East, and a third
    // code then took it there.
    await db.query("DELETE FROM promo_code_branches WHERE promo_id = $1 AND venue_id = $2", [s.northRaya, s.east]);
    expect(await owner(db, s.east, "RAYA10")).toBeNaN();
    const lone = (await db.query<{ id: number }>("INSERT INTO venues (name, area, address, phone, time_zone) VALUES ('Lone', 'PJ', 'x', '031', 'Asia/Kuala_Lumpur') RETURNING id")).rows[0].id;
    const loneRaya = (await db.query<{ id: number }>("INSERT INTO promo_codes (code, venue_id, description, kind, value, valid_from, valid_to) VALUES ('RAYA10', $1, 'x', 'percent', 5, '2026-01-01', '2027-12-31') RETURNING id", [lone])).rows[0].id;
    await db.query("INSERT INTO promo_code_branches (promo_id, venue_id) VALUES ($1, $2)", [loneRaya, s.east]);
    expect(await owner(db, s.east, "RAYA10")).toBe(loneRaya);

    // 0506 fails part-way: nothing of it stays.
    await expect(db.migrate(`${SQL("0506")}\nSELECT 1 / 0;`, "0506_promo_name_reconciliations")).rejects.toThrow();
    expect((await db.query("SELECT to_regclass('promo_name_reconciliations') AS t")).rows).toEqual([{ t: null }]);
    expect(await owner(db, s.east, "RAYA10")).toBe(loneRaya);

    await run(db, FILES.filter((f) => f >= "0506"));
    // The name at East goes back to the code East gives (South's, the older), and the third code is the one set aside.
    expect(await owner(db, s.east, "RAYA10")).toBe(s.southRaya);
    expect((await recorded(db)).filter((r) => r.code === "RAYA10")).toEqual([
      { venue_id: s.east, code: "RAYA10", kept_promo_id: s.southRaya, set_aside_promo_id: loneRaya, set_aside_uses: 0 },
    ]);
    // Only the reservation was mended: the codes, the branch rows and every use are as they were (less the branch taken off).
    const after = (await records(db)) as { codes: { id: number }[]; branches: unknown[]; uses: unknown; bookings: unknown };
    const was = before as typeof after;
    expect(after.uses).toEqual(was.uses);
    expect(after.bookings).toEqual(was.bookings);
    expect(after.codes.filter((c) => c.id !== loneRaya)).toEqual(was.codes);
    await db.migrate(SQL("0506"), "0506_promo_name_reconciliations");
    expect(await recorded(db)).toHaveLength(4);
    await db.close();
  });
});

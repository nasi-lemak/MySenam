import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import pg from "pg";
import { runStep } from "../src/lib/db-steps";

/**
 * Migration 0413 (B163) on an install where two codes of one name already cover the same venue: two managers who raced
 * before the names were reserved could both succeed. The upgrade must not stop on it; each venue's name goes to the code
 * that venue already resolves it to (`getPromoCode`: its own code first, then the oldest), and from then on no new
 * overlap can be made. It replays the SQL itself: on PGlite always, and on a fresh database of the Postgres server
 * `TEST_DATABASE_URL` names where one is given.
 */

/** What the replay needs of a database, on PGlite or Postgres alike. */
interface Replay {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** One migration file and its step, in one transaction. */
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
  const name = `promo0413_${process.pid}_${Date.now()}`;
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

async function run(db: Replay, files: string[]): Promise<void> {
  for (const f of files) await db.migrate(fs.readFileSync(path.join(DIR, f), "utf8"), f.replace(/\.sql$/, ""));
}

const ENGINES: [string, () => Promise<Replay>][] = [["PGlite", onPGlite]];
if (process.env.TEST_DATABASE_URL) ENGINES.push(["Postgres", () => onPostgres(process.env.TEST_DATABASE_URL!)]);

describe.each(ENGINES)("migration 0413 on an install whose branch codes already overlap (%s)", (_engine, open) => {
  it("upgrades, keeps the code each venue already finds, and refuses a new overlap", { timeout: 300_000 }, async () => {
    const db = await open();
    await run(db, FILES.filter((f) => f < "0413"));
    const venue = async (name: string) =>
      (await db.query<{ id: number }>("INSERT INTO venues (name, area, address, phone, time_zone) VALUES ($1, 'PJ', 'x', '031', 'Asia/Kuala_Lumpur') RETURNING id", [name])).rows[0].id;
    const [north, south, east] = [await venue("North"), await venue("South"), await venue("East")];
    const promo = async (venueId: number, code: string) =>
      (
        await db.query<{ id: number }>(
          "INSERT INTO promo_codes (code, venue_id, description, kind, value, valid_from, valid_to) VALUES ($1, $2, 'Raya', 'percent', 10, '2026-01-01', '2027-12-31') RETURNING id",
          [code, venueId]
        )
      ).rows[0].id;
    // North's RAYA10 and South's RAYA10 both cover East (the race B163 describes); East has its own SALE5, which South's covers too.
    const northRaya = await promo(north, "RAYA10");
    const southRaya = await promo(south, "RAYA10");
    const eastSale = await promo(east, "SALE5");
    const southSale = await promo(south, "SALE5");
    for (const [promoId, venueId] of [[northRaya, east], [southRaya, east], [southSale, east]])
      await db.query("INSERT INTO promo_code_branches (promo_id, venue_id) VALUES ($1, $2)", [promoId, venueId]);

    await run(db, FILES.filter((f) => f.startsWith("0413")));

    const owner = async (venueId: number, code: string) =>
      Number((await db.query<{ promo_id: number }>("SELECT promo_id FROM promo_venue_names WHERE venue_id = $1 AND code = $2", [venueId, code])).rows[0]?.promo_id);
    // At East: the oldest of the branch codes (as `getPromoCode` orders them), and East's own code over a branch's.
    expect(await owner(east, "RAYA10")).toBe(northRaya);
    expect(await owner(east, "SALE5")).toBe(eastSale);
    expect(await owner(north, "RAYA10")).toBe(northRaya);
    expect(await owner(south, "RAYA10")).toBe(southRaya);
    expect(await owner(south, "SALE5")).toBe(southSale);
    // From now on the name is reserved: another code covering East by that name is refused.
    const westRaya = await promo(await venue("West"), "RAYA10");
    await expect(db.query("INSERT INTO promo_code_branches (promo_id, venue_id) VALUES ($1, $2)", [westRaya, east])).rejects.toThrow();
    await db.close();
  });
});

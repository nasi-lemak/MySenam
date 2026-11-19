// A database in memory, as every test file has; never the development database on disk (data/pglite).
process.env.MYSENAM_DB = ":memory:";

import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The four made-up starter venues are for development, the tests, demos and staging, never a real production install, where
 * they would be public, bookable and look like real businesses (found when the first production install showed them).
 */

const saved = { NODE_ENV: process.env.NODE_ENV, SYNTH: process.env.MYSENAM_SYNTHETIC_DATA, STARTER: process.env.MYSENAM_STARTER_VENUES };

afterEach(() => {
  const put = (k: string, v: string | undefined) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
  put("NODE_ENV", saved.NODE_ENV);
  put("MYSENAM_SYNTHETIC_DATA", saved.SYNTH);
  put("MYSENAM_STARTER_VENUES", saved.STARTER);
  vi.resetModules();
});

describe("whether a fresh install gets the starter venues", () => {
  it("development, the tests, demos and staging do; a real production install does not; the setting says yes or no whatever the rest", async () => {
    const { starterVenuesWanted } = await import("../src/lib/db");
    expect(starterVenuesWanted({ NODE_ENV: "development" })).toBe(true);
    expect(starterVenuesWanted({ NODE_ENV: "test" })).toBe(true);
    expect(starterVenuesWanted({})).toBe(true);
    expect(starterVenuesWanted({ NODE_ENV: "production" })).toBe(false);
    expect(starterVenuesWanted({ NODE_ENV: "production", MYSENAM_SYNTHETIC_DATA: "on" })).toBe(true);
    expect(starterVenuesWanted({ NODE_ENV: "production", MYSENAM_SYNTHETIC_DATA: " ON " })).toBe(true);
    expect(starterVenuesWanted({ NODE_ENV: "production", MYSENAM_SYNTHETIC_DATA: "yes" })).toBe(false);
    expect(starterVenuesWanted({ NODE_ENV: "production", MYSENAM_STARTER_VENUES: "on" })).toBe(true);
    expect(starterVenuesWanted({ NODE_ENV: "development", MYSENAM_STARTER_VENUES: "off" })).toBe(false);
    expect(starterVenuesWanted({ NODE_ENV: "production", MYSENAM_SYNTHETIC_DATA: "on", MYSENAM_STARTER_VENUES: "off" })).toBe(false);
  });

  async function venuesOnAFreshDatabase(env: Record<string, string | undefined>): Promise<string[]> {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    // The database lives on globalThis, one per process (lib/db.ts): a fresh one for each case, the last one closed. On
    // PGlite that is a new database in memory; on Postgres (tests/setup-db.ts) the file's own, still empty of venues.
    const g = globalThis as { __mysenamDb?: unknown };
    if (g.__mysenamDb) await (await import("../src/lib/db")).getDb().close();
    delete g.__mysenamDb;
    vi.resetModules();
    const { getDb } = await import("../src/lib/db");
    const rows = (await getDb().prepare("SELECT name FROM venues ORDER BY name").all()) as { name: string }[];
    return rows.map((r) => r.name);
  }

  it("a fresh production database starts with no venue at all", async () => {
    expect(await venuesOnAFreshDatabase({ NODE_ENV: "production", MYSENAM_SYNTHETIC_DATA: undefined, MYSENAM_STARTER_VENUES: undefined })).toEqual([]);
  });

  it("a fresh staging database (synthetic data) gets the four, as before", async () => {
    const names = await venuesOnAFreshDatabase({ NODE_ENV: "production", MYSENAM_SYNTHETIC_DATA: "on", MYSENAM_STARTER_VENUES: undefined });
    expect(names).toHaveLength(4);
    expect(names).toContain("Bangsar Racquet Club");
  });
});

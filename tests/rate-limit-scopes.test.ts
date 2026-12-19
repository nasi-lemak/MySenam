import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { beforeEach, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { rateLimit, resetRateLimits } from "../src/lib/rate-limit";

/**
 * Booking creation's limit of 20 an hour per address is its own: the other actions that take or hold a place each
 * count in a bucket of their own (a scope), so a league night on a venue's Wi-Fi, every result reported and confirmed
 * from one address, does not stop the next player there booking (commercial-readiness audit, PJ3;
 * docs/architecture/security.md). Only the uses the security document names share booking creation's bucket.
 */

const from = (ip: string) => new NextRequest("http://localhost/api/x", { method: "POST", headers: { "x-forwarded-for": ip } });

beforeEach(async () => { await resetRateLimits(); });

describe("the booking limit's scopes", () => {
  it("a scope's 20 uses leave booking creation's 20 untouched, and each is refused past its own", async () => {
    for (let i = 0; i < 20; i++) expect(await rateLimit(from("10.20.0.1"), "booking", "league-result")).toBeNull();
    expect((await rateLimit(from("10.20.0.1"), "booking", "league-result"))?.status).toBe(429);
    for (let i = 0; i < 20; i++) expect(await rateLimit(from("10.20.0.1"), "booking")).toBeNull();
    expect((await rateLimit(from("10.20.0.1"), "booking"))?.status).toBe(429);
    expect(await rateLimit(from("10.20.0.1"), "booking", "game-join")).toBeNull();
  });

  it("is used unscoped only by booking creation and the two checks the security document says count in it", () => {
    const root = path.join(__dirname, "..", "src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(name)) files.push(p);
      }
    };
    walk(root);
    const unscoped = files.filter((f) => /rateLimit\(\s*\w+\s*,\s*"booking"\s*\)/.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(root, f).split(path.sep).join("/")).sort();
    expect(unscoped).toEqual(["app/api/classes/promo/route.ts", "app/api/me/counter-promo/route.ts", "lib/booking-limit.ts"]);
  });
});

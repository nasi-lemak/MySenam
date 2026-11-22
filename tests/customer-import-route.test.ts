import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { managerOnly, staffMay } from "../src/lib/roles";
import { createVenue } from "../src/lib/store";
import { POST } from "../src/app/api/admin/import/route";

/**
 * `POST /api/admin/import` (docs/architecture/http-api.md; lib/customer-import.ts): a manager's, at their own venue. A preview
 * writes nothing; an import writes all of it (201) or, with a problem row, none of it (409); front desk and another venue's
 * staff are refused.
 */

let venueId: number;
let otherVenue: number;
const cookies: Record<string, string> = {};

beforeAll(async () => {
  const v = await createVenue({ name: "Route Hall", area: "KL", address: "1", phone: "0311112222" });
  const o = await createVenue({ name: "Other Hall", area: "KL", address: "2", phone: "0311113333" });
  if (!v.ok || !o.ok) throw new Error("venue");
  venueId = v.venue.id;
  otherVenue = o.venue.id;
  for (const [who, venue, role] of [
    ["manager", venueId, "manager"],
    ["desk", venueId, "desk"],
    ["elsewhere", otherVenue, "manager"],
  ] as const) {
    const made = await createAdmin({ name: `Staff ${who}`, email: `${who}@route.my`, password: "staff-password-1", venueId: venue, role });
    if (!made.ok) throw new Error(made.error);
    cookies[who] = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(made.admin.id)).token}`;
  }
});

const post = (who: string, body: unknown) =>
  POST(new NextRequest("http://localhost/api/admin/import", { method: "POST", headers: { cookie: cookies[who] ?? "" }, body: JSON.stringify(body) }));
const brought = async () => Number(((await getDb().prepare("SELECT COUNT(*) AS n FROM venue_customers").get()) as { n: number }).n);

describe("POST /api/admin/import", () => {
  it("is a manager's alone: the route is on the managers' list and the desk is not offered it", () => {
    expect(managerOnly("POST", "/api/admin/import")).toBe(true);
    expect(staffMay("desk").customerImport).toBe(false);
    expect(staffMay("manager").customerImport).toBe(true);
  });

  it("previews for a manager and writes nothing; imports with 201; refuses an import with a problem row with 409, writing none", async () => {
    const text = "0123334444, Aisyah\n0123335555, Ben";
    const preview = await post("manager", { venueId, kind: "customers", text });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ kind: "customers", committed: false, counts: { create: 2, skip: 0, error: 0 } });
    expect(await brought()).toBe(0);

    const refused = await post("manager", { venueId, kind: "customers", text: `${text}\n12, Nobody`, commit: true });
    expect(refused.status).toBe(409);
    expect((await refused.json()).rows[2]).toMatchObject({ line: 3, status: "error" });
    expect(await brought()).toBe(0);

    const done = await post("manager", { venueId, kind: "customers", text, commit: true });
    expect(done.status).toBe(201);
    expect(await done.json()).toMatchObject({ committed: true, counts: { create: 2 } });
    expect(await brought()).toBe(2);
  });

  it("refuses front desk, another venue's manager, nobody signed in, and what is not an import", async () => {
    const text = "0123336666, Chen";
    const desk = await post("desk", { venueId, kind: "customers", text, commit: true });
    expect(desk.status).toBe(403);
    expect((await desk.json()).code).toBe("MANAGER_ONLY");
    expect((await post("elsewhere", { venueId, kind: "customers", text, commit: true })).status).toBe(403);
    expect((await post("nobody", { venueId, kind: "customers", text })).status).toBe(401);
    expect((await post("manager", { venueId, kind: "everything", text })).status).toBe(400);
    expect((await post("manager", { venueId, kind: "customers", text: "   " })).status).toBe(400);
    expect(await brought()).toBe(2);
  });
});

import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { createVenue } from "../src/lib/store";
import { GET as attentionGet } from "../src/app/api/admin/attention/route";

/**
 * B314 (the journey walk of 19 December 2026): the platform owner's *Today* said nothing needed them while a venue waited to go
 * live. The attention data *Today* is told from carries how many wait, for the owner alone; a venue's manager is told nothing
 * of other businesses' applications.
 */
let ownerCookie: string;
let managerCookie: string;
const waiting = async (cookie: string) =>
  ((await (await attentionGet(new NextRequest("http://localhost/api/admin/attention", { headers: { cookie } }))).json()) as { applicationsWaiting: number | null })
    .applicationsWaiting;
const apply = (status: string) =>
  getDb()
    .prepare(
      "INSERT INTO venue_applications (business_name, area, address, venue_phone, contact_name, email, password_hash, status) VALUES (?, 'Ampang', '1 Jalan Satu', '0342220000', 'Rina', ?, 'x', ?)"
    )
    .run(`Arena ${status}`, `${status}@arena.test`, status);

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const v = await createVenue({ name: "Arena Own", area: "PJ", address: "1", phone: "0388880000" });
  if (!v.ok) throw new Error("venue");
  const m = await createAdmin({ name: "Mina", email: "apps-m@arena.test", password: "a long enough password", venueId: v.venue.id, role: "manager" });
  if (!m.ok) throw new Error("admin");
  managerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(m.admin.id)).token}`;
  const owner = (await listAdmins()).find((x) => x.venueId === null)!;
  ownerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(owner.id)).token}`;
});

describe("venues waiting to go live, in the attention data", () => {
  it("counts those waiting for the owner's decision, not those decided, for the owner alone", async () => {
    expect(await waiting(ownerCookie)).toBe(0);
    await apply("pending");
    await apply("approved");
    await apply("rejected");
    expect(await waiting(ownerCookie)).toBe(1);
    expect(await waiting(managerCookie)).toBeNull();
  });
});

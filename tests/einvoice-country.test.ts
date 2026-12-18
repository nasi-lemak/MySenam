import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.sg";
process.env.MYSENAM_COUNTRY = "SG";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { runEInvoicing } from "../src/lib/myinvois";
import { createVenue } from "../src/lib/store";
import { GET, POST } from "../src/app/api/admin/einvoicing/route";

/**
 * MyInvois is LHDN's, for Malaysia. On another country's install the screens hide it, and so does the server: its route
 * answers nothing to a manager and its scheduler step sends nothing, so SGD documents can never reach LHDN.
 */

let venueId: number;
let cookie: string;

beforeAll(async () => {
  const made = await createVenue({ name: "Singapore Hall", area: "Tampines", address: "1 Test Road", phone: "61234567" });
  if (!made.ok) throw new Error(made.error);
  venueId = made.venue.id;
  const m = await createAdmin({ name: "SG manager", email: "sg-manager@example.sg", password: "a long enough password", venueId, role: "manager" });
  if (!m.ok) throw new Error(m.error);
  cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(m.admin.id)).token}`;
});

afterAll(() => {
  delete process.env.MYSENAM_COUNTRY;
});

describe("e-invoicing on an install outside Malaysia", () => {
  it("is refused to a manager, to read or to switch on", async () => {
    const read = await GET(new NextRequest(`http://localhost/api/admin/einvoicing?venueId=${venueId}`, { headers: { cookie } }));
    expect(read.status).toBe(404);
    const save = await POST(new NextRequest("http://localhost/api/admin/einvoicing", {
      method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ venueId, action: "save", enabled: true }),
    }));
    expect(save.status).toBe(404);
  });

  it("sends nothing from the scheduler, and does not even look for venues to send for", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const prepare = vi.spyOn(getDb(), "prepare");
    await runEInvoicing(new Date());
    expect(prepare.mock.calls.some(([sql]) => String(sql).includes("einvoice_settings"))).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    prepare.mockRestore();
    vi.unstubAllGlobals();
  });
});

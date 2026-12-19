import { beforeAll, beforeEach, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { createSession, getSessionUser, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { POLICIES, resetRateLimits } from "../src/lib/rate-limit";
import { createBooking, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { accountNameRefusal } from "../src/lib/account-name";

/** Changing the account's name from the account page (`PATCH /api/my/name`, lib/account-name.ts). */

let n = 0;
let courtId: number;

async function account(): Promise<{ user: User; cookie: string }> {
  n++;
  const made = await registerUser({ name: `Nurul ${n}`, email: `rename${n}@example.my`, phone: `01250${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { user: made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}

async function patch(body: unknown, cookie?: string) {
  const route = await import("../src/app/api/my/name/route");
  return route.PATCH(
    new NextRequest("http://localhost/api/my/name", {
      method: "PATCH",
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );
}

const nameOf = async (id: number) => ((await getDb().prepare("SELECT name FROM users WHERE id = ?").get(id)) as { name: string }).name;

beforeAll(async () => {
  courtId = (await listVenues())[0].courts[0].id;
});
beforeEach(() => resetRateLimits());

describe("changing the account's name", () => {
  it("is refused signed out, and changes nobody's name", async () => {
    const { user } = await account();
    const res = await patch({ name: "Somebody Else" });
    expect(res.status).toBe(401);
    expect(await nameOf(user.id)).toBe(user.name);
  });

  it("refuses a name too short, too long, or holding hidden characters, and keeps the old one", async () => {
    const { user, cookie } = await account();
    for (const name of ["", " a ", "x".repeat(101), "Nurul\nAdmin", "Nurul\u202Enimda", 42]) {
      const res = await patch({ name }, cookie);
      expect(res.status, JSON.stringify(name)).toBe(400);
    }
    expect(await (await patch({ name: "Nurul\tA" }, cookie)).json()).toMatchObject({ code: "NAME_CHARACTERS" });
    expect(await (await patch({ name: "x".repeat(101) }, cookie)).json()).toMatchObject({ code: "NAME_TOO_LONG" });
    expect((await patch("not json", cookie)).status).toBe(400);
    expect(await nameOf(user.id)).toBe(user.name);
  });

  it("saves the trimmed name on the signed-in account only, and leaves bookings with the name they were made with", async () => {
    const { user, cookie } = await account();
    const other = await account();
    const made = await createBooking({ courtId, date: addDays(todayISO(), 3), hours: [9], name: user.name, phone: user.phone, userId: user.id });
    if (!made.ok) throw new Error("booking");

    const res = await patch({ name: "  Nurul Aisyah binti Ahmad  " }, cookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "Nurul Aisyah binti Ahmad" });
    expect(await nameOf(user.id)).toBe("Nurul Aisyah binti Ahmad");
    // The session reads the new name: the account page and the header greet it.
    expect((await getSessionUser(new NextRequest("http://localhost/", { headers: { cookie } })))?.name).toBe("Nurul Aisyah binti Ahmad");
    // Nobody else's account, and the booking keeps the name it was booked with.
    expect(await nameOf(other.user.id)).toBe(other.user.name);
    expect(((await getDb().prepare("SELECT name FROM bookings WHERE id = ?").get(made.booking.id)) as { name: string }).name).toBe(user.name);
    // Two characters, a hundred, and names in other scripts are names.
    for (const name of ["Li", "x".repeat(100), "இளங்கோ", "李明"]) expect((await patch({ name }, cookie)).status, name).toBe(200);
  });

  it("is held to a few changes an hour for each account", async () => {
    const { cookie } = await account();
    for (let i = 0; i < POLICIES.accountName.limit; i++) expect((await patch({ name: `Name ${i}` }, cookie)).status).toBe(200);
    expect((await patch({ name: "One more" }, cookie)).status).toBe(429);
    // Another account is not held by it.
    expect((await patch({ name: "Fresh Name" }, (await account()).cookie)).status).toBe(200);
  });

  it("checks names by the rules every customer name is held to, and no control characters", () => {
    expect(accountNameRefusal("Ab")).toBeNull();
    expect(accountNameRefusal("A")).toMatchObject({ ok: false });
    expect(accountNameRefusal("Ab\u0007")).toMatchObject({ code: "NAME_CHARACTERS" });
    expect(accountNameRefusal("Ab\u2028c")).toMatchObject({ code: "NAME_CHARACTERS" });
  });
});

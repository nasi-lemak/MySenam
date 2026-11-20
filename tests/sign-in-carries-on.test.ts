import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

const sent: { to: string; text: string }[] = [];
// Emails to account holders are queued (lib/outbox.ts, emailPlain); each one queued is also noted here.
vi.mock("../src/lib/outbox", async (original) => {
  const real = await original<typeof import("../src/lib/outbox")>();
  return {
    ...real,
    emailPlain: async (input: Parameters<typeof real.emailPlain>[0]) => {
      const queued = await real.emailPlain(input);
      sent.push({ to: input.to, text: input.text });
      return queued;
    },
  };
});

import { NextRequest } from "next/server";
import { registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { requestReset, settleResetRequests } from "../src/lib/password-reset";
import { resetRateLimits } from "../src/lib/rate-limit";
import { POST as forgot } from "../src/app/api/auth/forgot/route";
import { POST as login } from "../src/app/api/auth/login/route";
import { POST as reset } from "../src/app/api/auth/reset/route";

/**
 * Where a forgotten password and signing in end (customer friction): the
 * emailed reset link carries the page the customer was going to, only ever one
 * on this site; and signing in, on any device, puts the site in the account's
 * own saved language.
 */

function req(path: string, body: unknown, cookie?: string) {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

/** The last reset link emailed to this address. */
function linkFor(email: string): URL {
  const mail = [...sent].reverse().find((m) => m.to === email);
  if (!mail) throw new Error(`nothing emailed to ${email}`);
  return new URL(/(https?:\/\/\S+\/reset-password\?\S+)/.exec(mail.text)![1]);
}

/** A fresh account each time, so each test's links are its own (three an hour, one a minute). */
let n = 0;
async function account(locale: string | null = null) {
  const email = `carry${++n}@example.my`;
  const made = await registerUser({ name: "Siti Aminah", email, phone: `01230004${String(n).padStart(2, "0")}`, password: "old-password-1" });
  if (!made.ok) throw new Error(made.error);
  if (locale) await getDb().prepare("UPDATE users SET locale = ? WHERE id = ?").run(locale, made.user.id);
  return { email, id: made.user.id };
}

beforeAll(() => {
  process.env.MYSENAM_URL = "https://book.example.my";
});
beforeEach(() => {
  sent.length = 0;
  resetRateLimits();
});

describe("a forgotten password's link", () => {
  it("carries the page the customer was going to, and the reset ends there", async () => {
    const { email } = await account();
    await requestReset("user", email, "en", "/venue/4?date=2030-05-01");
    await settleResetRequests();
    const link = linkFor(email);
    expect(link.searchParams.get("token")).toBeTruthy();
    expect(link.searchParams.get("next")).toBe("/venue/4?date=2030-05-01");
  });

  it("carries it asked for through the form too", async () => {
    const { email } = await account();
    expect((await forgot(req("/api/auth/forgot", { email, next: "/games" }))).status).toBe(200);
    await settleResetRequests();
    expect(linkFor(email).searchParams.get("next")).toBe("/games");
  });

  it("never carries another site, and carries nothing when there is nowhere to go", async () => {
    for (const next of ["//evil.example/x", "/%5Cevil.example", "https://evil.example", undefined]) {
      const { email } = await account();
      await requestReset("user", email, "en", next);
      await settleResetRequests();
      expect(linkFor(email).searchParams.has("next"), String(next)).toBe(false);
    }
  });
});

describe("signing in", () => {
  it("puts the site in the account's saved language on this device, whatever it was in", async () => {
    const { email } = await account("ms");
    const res = await login(req("/api/auth/login", { email, password: "old-password-1" }, "ms_lang=en"));
    expect(res.status).toBe(200);
    expect(res.cookies.get("ms_lang")?.value).toBe("ms");
    expect(res.cookies.get("ms_lang")?.path).toBe("/");
  });

  it("leaves the language alone for an account with none saved", async () => {
    const { email } = await account();
    const res = await login(req("/api/auth/login", { email, password: "old-password-1" }));
    expect(res.status).toBe(200);
    expect(res.cookies.get("ms_lang")).toBeUndefined();
  });

  it("by setting a new password, does the same", async () => {
    const { email } = await account("zh");
    await requestReset("user", email, "zh");
    await settleResetRequests();
    const token = linkFor(email).searchParams.get("token")!;
    const res = await reset(req("/api/auth/reset", { token, password: "a new password 2" }));
    expect(res.status).toBe(200);
    expect(res.cookies.get("ms_lang")?.value).toBe("zh");
  });
});

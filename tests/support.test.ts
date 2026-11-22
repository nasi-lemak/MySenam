import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { SESSION_COOKIE, createSession, registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { eraseCustomer, exportCustomerData, pruneOldData, retentionDue } from "../src/lib/privacy";
import { resetRateLimits } from "../src/lib/rate-limit";
import { createBooking, listVenues } from "../src/lib/store";
import { listSupportCases, supportCaseById } from "../src/lib/support";
import { addDays, todayISO } from "../src/lib/time";
import type { OutboxMessage } from "../src/lib/outbox";
import { emailTransport } from "../src/lib/transports";
import { POST as report } from "../src/app/api/support/route";
import { POST as contact } from "../src/app/api/admin/support/contact/route";
import { GET as queue, POST as act } from "../src/app/api/admin/support/route";

/**
 * Support cases (the team's decisions of 23 November 2026; lib/support.ts): a customer's *Report a problem*, signed in or
 * not, and *Contact MySenam* from a venue's staff, each emailed "we got your message" through the outbox; the platform
 * owner's queue, replies emailed through the outbox with the support mailbox to answer to, notes, close and reopen;
 * deleted two years after closing, cleared by an account's erasure, and in its data export.
 */

let venueId: number;
let otherVenueId: number;
let bookingCode: string;
let ownerCookie: string;
let deskCookie: string;
let deskEmail: string;
let otherDeskCookie: string;

function post(path: string, body: unknown, opts: { cookie?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": opts.ip ?? "203.0.113.10" };
  if (opts.cookie) headers.cookie = opts.cookie;
  return new NextRequest(`http://localhost${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}
const get = (path: string, cookie?: string) => new NextRequest(`http://localhost${path}`, { headers: cookie ? { cookie } : {} });

const good = (over: Record<string, unknown> = {}) => ({
  topic: "payment",
  bookingCode: "",
  message: "I was charged twice for one booking last night.",
  email: "aina.support@example.my",
  ...over,
});

const mails = async (kind: string) =>
  (await getDb().prepare("SELECT recipient, subject, body, locale, status FROM messages WHERE kind = ? ORDER BY id").all(kind)) as {
    recipient: string;
    subject: string;
    body: string;
    locale: string;
    status: string;
  }[];

beforeAll(async () => {
  await ensureBootstrapAdmin();
  const owner = (await listAdmins()).find((a) => a.venueId === null && a.businessId === null)!;
  ownerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(owner.id)).token}`;
  const venues = await listVenues();
  venueId = venues[0].id;
  otherVenueId = venues[1].id;
  const desk = await createAdmin({ name: "Farah Desk", email: "farah.desk@example.my", password: "desk-password-123", venueId, role: "desk" });
  if (!desk.ok) throw new Error(desk.error);
  deskEmail = desk.admin.email;
  deskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(desk.admin.id)).token}`;
  const other = await createAdmin({ name: "Other Desk", email: "other.desk@example.my", password: "desk-password-123", venueId: otherVenueId });
  if (!other.ok) throw new Error(other.error);
  otherDeskCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(other.admin.id)).token}`;
  const court = (await getDb().prepare("SELECT id FROM courts WHERE venue_id = ? ORDER BY id LIMIT 1").get(venueId)) as { id: number };
  const b = await createBooking({ courtId: court.id, date: addDays(todayISO(), 3), hours: [9], name: "Aina", phone: "0123334455", email: "aina@example.my" });
  if (!b.ok) throw new Error(JSON.stringify(b));
  bookingCode = b.booking.code;
});

beforeEach(async () => {
  await resetRateLimits();
});

describe("a customer reporting a problem", () => {
  it("makes an open case, linked to the booking its code names, and emails that it arrived without repeating the message", async () => {
    const res = await report(post("/api/support", good({ topic: "booking", bookingCode: bookingCode.toLowerCase(), locale: "ms" })));
    expect(res.status).toBe(201);
    const { ref } = (await res.json()) as { ref: string };
    expect(ref).toMatch(/^S-\d+$/);
    const made = (await supportCaseById(Number(ref.slice(2))))!;
    expect(made).toMatchObject({ topic: "booking", status: "open", bookingCode, email: "aina.support@example.my", signedIn: false, fromStaff: null, locale: "ms" });
    expect(made.booking).toMatchObject({ code: bookingCode, venueId });
    // The venue it concerns is the booking's.
    expect(made.venue?.id).toBe(venueId);
    const [mail] = await mails("support_received");
    expect(mail.recipient).toBe("aina.support@example.my");
    expect(mail.locale).toBe("ms");
    expect(mail.subject).toContain(ref);
    expect(mail.body).toContain(ref);
    expect(mail.body).not.toContain("charged twice");
  });

  it("keeps a code no booking has as given, and links nothing", async () => {
    const res = await report(post("/api/support", good({ bookingCode: "MS-NOSUCH" })));
    const { ref } = (await res.json()) as { ref: string };
    const made = (await supportCaseById(Number(ref.slice(2))))!;
    expect(made.bookingCode).toBe("MS-NOSUCH");
    expect(made.booking).toBeNull();
    expect(made.venue).toBeNull();
  });

  it("knows a signed-in customer's account", async () => {
    const made = await registerUser({ name: "Signed Sam", email: "sam.signed@example.my", phone: "0145556677", password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    const cookie = `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}`;
    const res = await report(post("/api/support", good({ topic: "account", email: "sam.signed@example.my" }), { cookie }));
    const { ref } = (await res.json()) as { ref: string };
    const c = (await supportCaseById(Number(ref.slice(2))))!;
    expect(c.signedIn).toBe(true);
    const row = (await getDb().prepare("SELECT user_id FROM support_cases WHERE id = ?").get(c.id)) as { user_id: number };
    expect(row.user_id).toBe(made.user.id);
  });

  it("refuses what is not a case, saying why", async () => {
    let n = 0;
    const codeOf = async (body: Record<string, unknown>) =>
      ((await (await report(post("/api/support", good({ email: `refused${n++}@example.my`, ...body })))).json()) as { code: string }).code;
    expect(await codeOf({ topic: "refund-me" })).toBe("SUPPORT_TOPIC");
    expect(await codeOf({ message: "help" })).toBe("SUPPORT_MESSAGE");
    expect(await codeOf({ message: "x".repeat(2001) })).toBe("SUPPORT_LONG");
    expect(await codeOf({ bookingCode: "not a code!" })).toBe("SUPPORT_CODE");
    expect(await codeOf({ email: "nobody" })).toBe("SUPPORT_EMAIL");
  });

  it("answers a script that fills the hidden field as if it went, and keeps nothing", async () => {
    const before = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM support_cases").get()) as { n: number };
    const res = await report(post("/api/support", good({ website: "http://spam.example" })));
    expect(res.status).toBe(201);
    const after = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM support_cases").get()) as { n: number };
    expect(after.n).toBe(before.n);
  });

  it("is limited per address", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++)
      statuses.push((await report(post("/api/support", good({ email: `person${i}@example.my` }), { ip: "198.51.100.7" }))).status);
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses[5]).toBe(429);
  });

  it("is limited per email address, from anywhere", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await report(post("/api/support", good({ email: "Target@Example.my" }), { ip: `192.0.2.${i + 1}` }))).status);
    expect(statuses).toEqual([201, 201, 201, 429]);
  });
});

describe("a venue's staff contacting the platform", () => {
  it("makes a case marked as from that venue and member of staff, answered to the account's address", async () => {
    const res = await contact(post("/api/admin/support/contact", { topic: "app", message: "The day list will not load on the counter tablet." }, { cookie: deskCookie }));
    expect(res.status).toBe(201);
    const { ref } = (await res.json()) as { ref: string };
    const c = (await supportCaseById(Number(ref.slice(2))))!;
    expect(c).toMatchObject({ fromStaff: "Farah Desk", email: deskEmail, topic: "app", status: "open", signedIn: false });
    expect(c.venue?.id).toBe(venueId);
    expect((await mails("support_received")).some((m) => m.recipient === deskEmail)).toBe(true);
  });

  it("refuses another venue, the platform owner and anybody not signed in", async () => {
    const body = { venueId, topic: "app", message: "The day list will not load on the counter tablet." };
    expect((await contact(post("/api/admin/support/contact", body, { cookie: otherDeskCookie }))).status).toBe(403);
    expect((await contact(post("/api/admin/support/contact", body, { cookie: ownerCookie }))).status).toBe(403);
    expect((await contact(post("/api/admin/support/contact", body))).status).toBe(401);
  });
});

describe("the platform owner's queue", () => {
  it("is the owner's alone", async () => {
    expect((await queue(get("/api/admin/support?status=open", deskCookie))).status).toBe(403);
    expect((await act(post("/api/admin/support", { id: 1, action: "status", status: "closed" }, { cookie: deskCookie }))).status).toBe(403);
    expect((await queue(get("/api/admin/support?status=open"))).status).toBe(401);
    const res = await queue(get("/api/admin/support?status=open", ownerCookie));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { cases: { status: string }[]; counts: Record<string, number> };
    expect(data.cases.length).toBeGreaterThan(0);
    expect(data.cases.every((c) => c.status === "open")).toBe(true);
    expect(data.counts.open).toBe(data.cases.length);
  });

  it("emails a reply through the outbox, in the case's language, answered to the support mailbox, and waits for the person", async () => {
    process.env.MYSENAM_SUPPORT_EMAIL = "support@example.my";
    try {
      const res = await report(post("/api/support", good({ email: "reply.me@example.my", locale: "zh" })));
      const id = Number(((await res.json()) as { ref: string }).ref.slice(2));
      const answered = await act(post("/api/admin/support", { id, action: "reply", text: "We have refunded the second charge." }, { cookie: ownerCookie }));
      expect(answered.status).toBe(200);
      expect(((await answered.json()) as { case: { status: string } }).case.status).toBe("waiting");
      const reply = (await mails("support_reply")).find((m) => m.recipient === "reply.me@example.my")!;
      expect(reply.body).toContain("We have refunded the second charge.");
      expect(reply.locale).toBe("zh");
      expect(reply.subject).toContain(`S-${id}`);
      const c = (await supportCaseById(id))!;
      expect(c.entries).toMatchObject([{ kind: "reply", body: "We have refunded the second charge.", author: "Platform Owner" }]);

      // The email itself answers to the support mailbox.
      const seen: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: unknown, init?: RequestInit) => {
          seen.push(String(init?.body));
          return new Response(JSON.stringify({ MessageId: "x" }), { status: 200, headers: { "content-type": "application/json" } });
        })
      );
      const ses = { kind: "ses" as const, region: "ap-southeast-1", accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secret", from: "MySenam <hello@example.my>" };
      await emailTransport(ses).send(outboxMessage({ kind: "support_reply" }));
      await emailTransport(ses).send(outboxMessage({ kind: "booking_confirmed" }));
      const mime = (i: number) => Buffer.from(JSON.parse(seen[i]).Content.Raw.Data, "base64").toString("utf8");
      expect(mime(0)).toMatch(/^Reply-To: support@example\.my\r?$/m);
      expect(mime(1)).not.toMatch(/^Reply-To:/m);
    } finally {
      delete process.env.MYSENAM_SUPPORT_EMAIL;
    }
  });

  it("without a support mailbox, tells the person to use the form again rather than to reply", async () => {
    const res = await report(post("/api/support", good({ email: "no.mailbox@example.my", locale: "en" })));
    const id = Number(((await res.json()) as { ref: string }).ref.slice(2));
    await act(post("/api/admin/support", { id, action: "reply", text: "Could you tell us the time of the payment?" }, { cookie: ownerCookie }));
    const reply = (await mails("support_reply")).find((m) => m.recipient === "no.mailbox@example.my")!;
    expect(reply.body).toContain("use the form");
    expect(reply.body).toContain("/support");
    const received = (await mails("support_received")).find((m) => m.recipient === "no.mailbox@example.my")!;
    expect(received.body).toContain("use the form again");
  });

  it("keeps internal notes unsent, closes, reopens, and closes with a reply", async () => {
    const res = await report(post("/api/support", good({ email: "notes@example.my" })));
    const id = Number(((await res.json()) as { ref: string }).ref.slice(2));
    const repliesBefore = (await mails("support_reply")).length;
    expect((await act(post("/api/admin/support", { id, action: "note", text: "Checked Billplz: one charge only." }, { cookie: ownerCookie }))).status).toBe(200);
    expect((await mails("support_reply")).length).toBe(repliesBefore);
    expect((await supportCaseById(id))!.entries).toMatchObject([{ kind: "note", body: "Checked Billplz: one charge only." }]);

    await act(post("/api/admin/support", { id, action: "status", status: "closed" }, { cookie: ownerCookie }));
    let c = (await supportCaseById(id))!;
    expect(c.status).toBe("closed");
    expect(c.closedAt).not.toBeNull();
    expect((await listSupportCases("closed")).some((x) => x.id === id)).toBe(true);

    await act(post("/api/admin/support", { id, action: "status", status: "open" }, { cookie: ownerCookie }));
    c = (await supportCaseById(id))!;
    expect(c.status).toBe("open");
    expect(c.closedAt).toBeNull();

    await act(post("/api/admin/support", { id, action: "reply", text: "Only one charge went through.", close: true }, { cookie: ownerCookie }));
    expect((await supportCaseById(id))!.status).toBe("closed");

    expect((await act(post("/api/admin/support", { id, action: "status", status: "lost" }, { cookie: ownerCookie }))).status).toBe(400);
    expect((await act(post("/api/admin/support", { id: 999999, action: "note", text: "x" }, { cookie: ownerCookie }))).status).toBe(404);
    expect((await act(post("/api/admin/support", { id, action: "reply", text: "" }, { cookie: ownerCookie }))).status).toBe(400);
  });
});

describe("what is kept, and for how long", () => {
  it("deletes a case two years after it was closed, with its replies and notes, and never one still open", async () => {
    const res = await report(post("/api/support", good({ email: "old.case@example.my" })));
    const id = Number(((await res.json()) as { ref: string }).ref.slice(2));
    await act(post("/api/admin/support", { id, action: "note", text: "An old note." }, { cookie: ownerCookie }));
    const open = Number(((await (await report(post("/api/support", good({ email: "old.open@example.my" })))).json()) as { ref: string }).ref.slice(2));
    await getDb().prepare("UPDATE support_cases SET status = 'closed', closed_at = now() - interval '731 days' WHERE id = ?").run(id);
    await getDb().prepare("UPDATE support_cases SET created_at = now() - interval '900 days' WHERE id = ?").run(open);
    const line = (await retentionDue()).find((l) => l.what.startsWith("Support cases"))!;
    expect(line).toMatchObject({ days: 730, action: "deleted" });
    expect(line.affected).toBe(1);
    await pruneOldData();
    expect(await supportCaseById(id)).toBeNull();
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM support_case_entries WHERE case_id = ?").get(id)) as { n: number }).n).toBe(0);
    expect(await supportCaseById(open)).not.toBeNull();
  });

  it("puts an account's cases, replies and notes in its export, and its erasure clears them", async () => {
    const made = await registerUser({ name: "Erase Ezra", email: "ezra.erase@example.my", phone: "0167778899", password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    const cookie = `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}`;
    const signed = Number(((await (await report(post("/api/support", good({ email: "ezra.other@example.my", message: "My account shows a wrong name." }), { cookie }))).json()) as { ref: string }).ref.slice(2));
    const byAddress = Number(((await (await report(post("/api/support", good({ email: "EZRA.erase@example.my", message: "Second message from the same person." })))).json()) as { ref: string }).ref.slice(2));
    await act(post("/api/admin/support", { id: signed, action: "reply", text: "Changed it for you, Ezra." }, { cookie: ownerCookie }));

    const exported = (await exportCustomerData(made.user.id))!;
    expect(exported.supportCases).toHaveLength(2);
    expect(JSON.stringify(exported.supportCases)).toContain("My account shows a wrong name.");
    expect(JSON.stringify(exported.supportCases)).toContain("Changed it for you, Ezra.");
    // A staff member's case from a different address is nobody's export.
    expect(JSON.stringify(exported.supportCases)).not.toContain("counter tablet");

    const erased = await eraseCustomer(made.user.id);
    expect(erased.ok).toBe(true);
    for (const id of [signed, byAddress]) {
      const c = (await supportCaseById(id))!;
      expect(c).toMatchObject({ erased: true, email: null, status: "closed", message: "(removed)", entries: [] });
    }
    const left = (await getDb().prepare("SELECT message, email FROM support_cases WHERE message ILIKE '%wrong name%' OR email ILIKE '%ezra%'").all()) as unknown[];
    expect(left).toEqual([]);
    // Nobody to reply to.
    expect((await act(post("/api/admin/support", { id: signed, action: "reply", text: "Hello?" }, { cookie: ownerCookie }))).status).toBe(409);
    // A venue staff member's case is the venue's dealing, not the customer's: untouched.
    expect((await listSupportCases("open")).some((c) => c.fromStaff === "Farah Desk" && c.message.includes("counter tablet"))).toBe(true);
  });
});

afterEach(() => vi.unstubAllGlobals());

function outboxMessage(over: Partial<OutboxMessage>): OutboxMessage {
  return {
    id: 1,
    bookingId: null,
    venueId: null,
    kind: "support_reply",
    channel: "email",
    recipient: "aina@example.com",
    locale: "en",
    subject: "About your message (S-1)",
    body: "Hello",
    params: null,
    status: "queued",
    dedupeKey: null,
    attempts: 0,
    lastError: null,
    createdAt: "",
    nextAttemptAt: "",
    sentAt: null,
    free: false,
    calendar: null,
    deliveredAt: null,
    readAt: null,
    deliveryError: null,
    ...over,
  };
}

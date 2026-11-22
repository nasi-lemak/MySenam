import { getDb, withTransaction } from "./db";
import { isLocale, offeredLocales, type Locale } from "./i18n";
import { baseUrl, enqueue } from "./outbox";
import {
  MAX_SUPPORT_MESSAGE,
  MAX_SUPPORT_REPLY,
  MIN_SUPPORT_MESSAGE,
  SUPPORT_STATUSES,
  SUPPORT_TOPICS,
  supportEmail,
  supportRef,
  type SupportStatus,
  type SupportTopic,
} from "./support-shared";

export { SUPPORT_STATUSES, SUPPORT_TOPICS, supportEmail, supportRef, type SupportStatus, type SupportTopic };

/**
 * Support cases: somebody telling the platform's operator about a problem (the team's decisions of 23 November 2026;
 * docs/operations/pilot-daily-operations.md#support-cases).
 *
 * Most questions about a booking are the venue's, so My Booking and the confirmation send a customer to the venue first
 * (components/BookingHelp.tsx). What is left comes here: a customer's *Report a problem* form, signed in or not, or a
 * venue's staff with *Contact MySenam* in the dashboard. Either makes a case; the person is emailed that it arrived.
 * Only the platform owner reads cases, answers them (each reply emailed through the outbox, with the support mailbox
 * as its reply-to address where one is set), keeps internal notes, and closes or reopens them. What the person writes
 * back reaches that mailbox, not the app: the operator reopens the case by hand.
 *
 * Kept two years after closing, then deleted (lib/privacy.ts); an account's erasure clears what its cases say; each is in
 * the account's data export.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface SupportEntry {
  id: number;
  kind: "reply" | "note";
  body: string;
  author: string | null;
  createdAt: string;
}

export interface SupportCase {
  id: number;
  ref: string;
  topic: SupportTopic;
  /** The code as given, and the booking it names where one has it (for the owner's link to it). */
  bookingCode: string | null;
  booking: { id: number; code: string; date: string; venueId: number; venueName: string } | null;
  message: string;
  /** Where replies go; null once an erasure cleared it. */
  email: string | null;
  locale: Locale | null;
  /** Sent by a signed-in customer. */
  signedIn: boolean;
  /** The venue it concerns: the staff member's, or the named booking's. */
  venue: { id: number; name: string } | null;
  /** The member of staff who sent it from the dashboard, by the name they had then. */
  fromStaff: string | null;
  status: SupportStatus;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  erased: boolean;
  entries: SupportEntry[];
}

interface Row {
  id: number;
  topic: SupportTopic;
  booking_code: string | null;
  booking_id: number | null;
  b_code: string | null;
  b_date: string | null;
  b_venue_id: number | null;
  b_venue_name: string | null;
  message: string;
  email: string | null;
  locale: string | null;
  user_id: number | null;
  venue_id: number | null;
  venue_name: string | null;
  from_staff_name: string | null;
  status: SupportStatus;
  created_at: unknown;
  updated_at: unknown;
  closed_at: unknown;
  erased_at: unknown;
}

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));

const SELECT = `SELECT s.*, v.name AS venue_name, b.code AS b_code, b.date AS b_date, c.venue_id AS b_venue_id, bv.name AS b_venue_name
  FROM support_cases s
  LEFT JOIN venues v ON v.id = s.venue_id
  LEFT JOIN bookings b ON b.id = s.booking_id
  LEFT JOIN courts c ON c.id = b.court_id
  LEFT JOIN venues bv ON bv.id = c.venue_id`;

function toCase(r: Row, entries: SupportEntry[]): SupportCase {
  return {
    id: r.id,
    ref: supportRef(r.id),
    topic: r.topic,
    bookingCode: r.booking_code,
    booking:
      r.booking_id !== null && r.b_code !== null
        ? { id: r.booking_id, code: r.b_code, date: r.b_date ?? "", venueId: Number(r.b_venue_id), venueName: r.b_venue_name ?? "" }
        : null,
    message: r.message,
    email: r.email,
    locale: isLocale(r.locale) ? r.locale : null,
    signedIn: r.user_id !== null,
    venue: r.venue_id !== null ? { id: r.venue_id, name: r.venue_name ?? "" } : null,
    fromStaff: r.from_staff_name,
    status: r.status,
    createdAt: iso(r.created_at) ?? "",
    updatedAt: iso(r.updated_at) ?? "",
    closedAt: iso(r.closed_at),
    erased: r.erased_at !== null && r.erased_at !== undefined,
    entries,
  };
}

async function entriesOf(ids: number[]): Promise<Map<number, SupportEntry[]>> {
  const out = new Map<number, SupportEntry[]>();
  if (ids.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT id, case_id, kind, body, author_name, created_at FROM support_case_entries
        WHERE case_id IN (${ids.map(() => "?").join(",")}) ORDER BY id`
    )
    .all(...ids)) as { id: number; case_id: number; kind: "reply" | "note"; body: string; author_name: string | null; created_at: unknown }[];
  for (const r of rows)
    out.set(r.case_id, [...(out.get(r.case_id) ?? []), { id: r.id, kind: r.kind, body: r.body, author: r.author_name, createdAt: iso(r.created_at) ?? "" }]);
  return out;
}

export async function supportCaseById(id: number): Promise<SupportCase | null> {
  const row = (await getDb().prepare(`${SELECT} WHERE s.id = ?`).get(id)) as Row | undefined;
  if (!row) return null;
  return toCase(row, (await entriesOf([id])).get(id) ?? []);
}

/** The most cases one status shows at once, newest first. */
export const SUPPORT_PAGE = 100;

/** The cases in one status, for the platform owner: open and waiting oldest first (who has waited longest), closed newest first. */
export async function listSupportCases(status: SupportStatus): Promise<SupportCase[]> {
  const order = status === "closed" ? "s.closed_at DESC, s.id DESC" : "s.id ASC";
  const rows = (await getDb().prepare(`${SELECT} WHERE s.status = ? ORDER BY ${order} LIMIT ${SUPPORT_PAGE}`).all(status)) as Row[];
  const entries = await entriesOf(rows.map((r) => r.id));
  return rows.map((r) => toCase(r, entries.get(r.id) ?? []));
}

/** How many cases are in each status: the queue's tabs. */
export async function supportCounts(): Promise<Record<SupportStatus, number>> {
  const rows = (await getDb().prepare("SELECT status, COUNT(*)::int AS n FROM support_cases GROUP BY status").all()) as { status: SupportStatus; n: number }[];
  const counts = { open: 0, waiting: 0, closed: 0 };
  for (const r of rows) counts[r.status] = Number(r.n);
  return counts;
}

export type SupportResult = { ok: true; case: SupportCase } | { ok: false; error: string; code: string };

const refuse = (error: string, code: string): SupportResult => ({ ok: false, error, code });

/** A booking code as typed, tidied: `ms-abc123` → `MS-ABC123`. Null for none; undefined for something that is not one. */
function readCode(v: unknown): string | null | undefined {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string") return undefined;
  const code = v.trim().toUpperCase();
  if (code === "") return null;
  return /^[A-Z0-9][A-Z0-9-]{2,23}$/.test(code) ? code : undefined;
}

/** Who sent it from the dashboard, and for which of their venues. */
export interface StaffSender {
  adminId: number;
  name: string;
  email: string;
  venueId: number;
}

/**
 * A new case, from the customer's form (`staff` absent; `userId` when signed in) or from a venue's staff (`staff`, whose
 * account's address is where replies go). The caller has applied the rate limits and the bot checks. The person is emailed
 * that it arrived, in `locale`; the message itself is not repeated in that email, so the form cannot be used to send
 * somebody else words of one's own.
 */
export async function createSupportCase(
  input: Record<string, unknown>,
  from: { userId?: number | null; locale?: unknown; staff?: StaffSender }
): Promise<SupportResult> {
  const topic = input.topic as SupportTopic;
  if (!SUPPORT_TOPICS.includes(topic)) return refuse("Say what it is about.", "SUPPORT_TOPIC");
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (message.length < MIN_SUPPORT_MESSAGE) return refuse("Tell us a little more about the problem.", "SUPPORT_MESSAGE");
  if (message.length > MAX_SUPPORT_MESSAGE) return refuse(`Keep the message to ${MAX_SUPPORT_MESSAGE} characters.`, "SUPPORT_LONG");
  const code = readCode(input.bookingCode);
  if (code === undefined) return refuse("That does not look like a booking code. Leave it blank if you do not have one.", "SUPPORT_CODE");
  const email = from.staff ? from.staff.email.trim() : typeof input.email === "string" ? input.email.trim().slice(0, 200) : "";
  if (!EMAIL.test(email)) return refuse("Give an email address we can reply to.", "SUPPORT_EMAIL");
  const offered = offeredLocales();
  const asked = typeof from.locale === "string" ? from.locale : null;
  const locale: Locale = isLocale(asked) && offered.includes(asked) ? asked : (offered[0] ?? "en");

  const db = getDb();
  const booking = code
    ? ((await db.prepare("SELECT b.id, c.venue_id FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.code = ?").get(code)) as
        | { id: number; venue_id: number }
        | undefined)
    : undefined;
  const venueId = from.staff?.venueId ?? booking?.venue_id ?? null;
  const row = (await db
    .prepare(
      `INSERT INTO support_cases (topic, booking_code, booking_id, message, email, locale, user_id, venue_id, from_admin_id, from_staff_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
    )
    .get(
      topic,
      code,
      booking?.id ?? null,
      message,
      email,
      locale,
      from.staff ? null : (from.userId ?? null),
      venueId,
      from.staff?.adminId ?? null,
      from.staff?.name ?? null
    )) as { id: number };
  await enqueue({
    venueId: null,
    kind: "support_received",
    channel: "email",
    recipient: email,
    locale,
    subject: "msg.supportReceivedSubject",
    body: supportEmail() ? "msg.supportReceived" : "msg.supportReceivedForm",
    vars: { ref: supportRef(row.id), link: `${baseUrl()}/support` },
    dedupeKey: `support:${row.id}:received`,
  });
  return { ok: true, case: (await supportCaseById(row.id))! };
}

type Done = { ok: true; case: SupportCase } | { ok: false; error: string; code: string; status: number };

function readBody(v: unknown): string | null {
  const text = typeof v === "string" ? v.trim() : "";
  return text.length > 0 && text.length <= MAX_SUPPORT_REPLY ? text : null;
}

/**
 * The operator's answer, emailed to the person through the outbox in the language the case was made in, and kept on the
 * case. The case then waits for the person (`waiting`), or is closed with it (`close`).
 */
export async function replyToSupportCase(id: number, author: { id: number; name: string }, text: unknown, close = false): Promise<Done> {
  const body = readBody(text);
  if (!body) return { ok: false, error: `Write the reply (up to ${MAX_SUPPORT_REPLY} characters).`, code: "SUPPORT_REPLY", status: 400 };
  const found = await supportCaseById(id);
  if (!found) return { ok: false, error: "Case not found.", code: "SUPPORT_NOT_FOUND", status: 404 };
  if (!found.email) return { ok: false, error: "This case has no address to reply to: its account was erased.", code: "SUPPORT_ERASED", status: 409 };
  await withTransaction(async () => {
    const db = getDb();
    const entry = (await db
      .prepare("INSERT INTO support_case_entries (case_id, kind, body, admin_id, author_name) VALUES (?, 'reply', ?, ?, ?) RETURNING id")
      .get(id, body, author.id, author.name)) as { id: number };
    await db
      .prepare(
        `UPDATE support_cases SET status = ?, closed_at = ${close ? "COALESCE(closed_at, now())" : "NULL"}, updated_at = now() WHERE id = ?`
      )
      .run(close ? "closed" : "waiting", id);
    await enqueue({
      venueId: null,
      kind: "support_reply",
      channel: "email",
      recipient: found.email!,
      locale: found.locale ?? offeredLocales()[0] ?? "en",
      subject: "msg.supportReplySubject",
      body: supportEmail() ? "msg.supportReply" : "msg.supportReplyForm",
      vars: { ref: found.ref, reply: body, link: `${baseUrl()}/support` },
      dedupeKey: `support:${id}:reply:${entry.id}`,
    });
  });
  return { ok: true, case: (await supportCaseById(id))! };
}

/** An internal note: for the operators only, never sent. */
export async function noteOnSupportCase(id: number, author: { id: number; name: string }, text: unknown): Promise<Done> {
  const body = readBody(text);
  if (!body) return { ok: false, error: `Write the note (up to ${MAX_SUPPORT_REPLY} characters).`, code: "SUPPORT_NOTE", status: 400 };
  const db = getDb();
  const exists = await db.prepare("SELECT 1 FROM support_cases WHERE id = ?").get(id);
  if (!exists) return { ok: false, error: "Case not found.", code: "SUPPORT_NOT_FOUND", status: 404 };
  await db.prepare("INSERT INTO support_case_entries (case_id, kind, body, admin_id, author_name) VALUES (?, 'note', ?, ?, ?)").run(id, body, author.id, author.name);
  await db.prepare("UPDATE support_cases SET updated_at = now() WHERE id = ?").run(id);
  return { ok: true, case: (await supportCaseById(id))! };
}

/** Close a case, or reopen one (`open`), or mark it waiting for the person. Nobody is emailed. */
export async function setSupportStatus(id: number, status: unknown): Promise<Done> {
  if (!SUPPORT_STATUSES.includes(status as SupportStatus)) return { ok: false, error: "Unknown status.", code: "SUPPORT_STATUS", status: 400 };
  const closing = status === "closed";
  const done = await getDb()
    .prepare(
      `UPDATE support_cases SET status = ?, closed_at = ${closing ? "COALESCE(closed_at, now())" : "NULL"}, updated_at = now() WHERE id = ?`
    )
    .run(status, id);
  if (done.changes === 0) return { ok: false, error: "Case not found.", code: "SUPPORT_NOT_FOUND", status: 404 };
  return { ok: true, case: (await supportCaseById(id))! };
}

/** An account's own cases (made signed in, or from its address), for its data export: what it wrote and what it was answered. */
export async function supportCasesExport(userId: number, email: string): Promise<unknown[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT id FROM support_cases WHERE from_admin_id IS NULL AND from_staff_name IS NULL AND (user_id = ? OR lower(email) = lower(?)) ORDER BY id`
    )
    .all(userId, email)) as { id: number }[];
  const out: unknown[] = [];
  for (const { id } of rows) {
    const c = (await supportCaseById(id))!;
    out.push({
      ref: c.ref,
      topic: c.topic,
      bookingCode: c.bookingCode,
      message: c.message,
      email: c.email,
      status: c.status,
      createdAt: c.createdAt,
      closedAt: c.closedAt,
      entries: c.entries.map((e) => ({ kind: e.kind, body: e.body, createdAt: e.createdAt })),
    });
  }
  return out;
}

/**
 * An account's erasure (lib/privacy.ts `eraseCustomer`): its cases stop saying anything about it. The message, the address,
 * the booking code and every reply and note go; that a case existed, its topic, venue and dates stay until it is deleted
 * two years after closing. An open case is closed: there is nobody left to answer.
 */
export async function forgetSupportCasesOfUser(userId: number, email: string): Promise<void> {
  const db = getDb();
  const where = "from_admin_id IS NULL AND from_staff_name IS NULL AND (user_id = ? OR lower(email) = lower(?))";
  await db.prepare(`DELETE FROM support_case_entries WHERE case_id IN (SELECT id FROM support_cases WHERE ${where})`).run(userId, email);
  await db
    .prepare(
      `UPDATE support_cases SET message = '(removed)', email = NULL, booking_code = NULL, booking_id = NULL, user_id = NULL,
              status = 'closed', closed_at = COALESCE(closed_at, now()), erased_at = now(), updated_at = now()
        WHERE ${where}`
    )
    .run(userId, email);
}

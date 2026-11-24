import { getDb, withTransaction } from "./db";
import { refuse } from "./entitlements";
import { mayOpen, sessionInfo, type SessionInfo, type SessionRef, type Viewer } from "./attendance";
import { isLocale, translator, type Locale } from "./i18n";
import { minuteOfDay } from "./interval";
import { enqueue, hourRange } from "./outbox";
import { shortDate } from "./region";
import { localDateOf, slotStartsAt } from "./time";
import type { Refusal } from "./types";

/**
 * A message to everyone booked on one session (the team's decision of 23 November 2026, the owner having delegated it;
 * docs/features/programmes.md#a-message-to-everyone-booked-on-a-session; migration 0379).
 *
 * - **Who sends.** The venue's own staff (a manager or the front desk) from the class's roster or the lesson's row, and the
 *   session's own coach from their private link (lib/attendance.ts `mayOpen`: a class they are the instructor of, a lesson of
 *   theirs). Never another coach, another venue's staff, or the platform's owners (the route refuses them).
 * - **What.** Plain text up to `MESSAGE_MAX` characters, sent as written, inside a fixed wrapper in each recipient's language:
 *   "A message from {venue} about {class} on {date}: …", and the venue's number for replies. No attachments.
 * - **To whom.** Everyone booked on it: each confirmed enrolment's or lesson booking's email, and for a child's place each
 *   other guardian who asked for copies of the child's session reminders, at the address their account proved
 *   (lib/family-bookings.ts `reminderCopiesFor`, the choice the app already tells guardians by). One email per address,
 *   whatever number of places it holds. A booking with no email (and no such guardian) is **not reached**: counted, and listed
 *   with its name and number for staff to phone. Never anybody not booked on it.
 * - **Not marketing.** It is a service message about a session somebody booked, so no marketing consent is asked (lib/marketing.ts
 *   is not involved); for that reason it may only be sent from the session's own roster, from `OPENS_DAYS_BEFORE` days before the
 *   session starts until `CLOSES_DAYS_AFTER` day after it ends, at most `PER_SESSION` times per session (counted under the
 *   session's row lock), and never to a session called off.
 * - **By email only**, through the outbox (kind `session_message`), held to the day's limit per recipient like any programme
 *   email. No WhatsApp: it would need a template Meta has approved, and the text is free.
 * - **Who sees what.** Staff see every message sent (who, when, the text, how many it reached) and who was not reached, with their
 *   name and number; the coach sees the same messages and the counts, never an address or a number of a recipient.
 */

export const MESSAGE_MAX = 500;
export const PER_SESSION = 3;
export const OPENS_DAYS_BEFORE = 7;
export const CLOSES_DAYS_AFTER = 1;

const DAY_MS = 86_400_000;

export type WindowState = "early" | "open" | "closed" | "cancelled";

/** Somebody booked on the session that no email reaches, for staff to phone. */
export interface NotReached {
  bookingId: number;
  name: string;
  /** The people the booking is for, where it names somebody else (a child). */
  forName: string | null;
  phone: string;
}

export interface SentMessage {
  id: number;
  /** When, on the venue's clock: "YYYY-MM-DD HH:MM". */
  sentAt: string;
  by: string;
  byKind: "staff" | "coach";
  text: string;
  /** How many email addresses it went to. */
  reached: number;
  /** How many bookings it could not reach (no email). */
  notReached: number;
  /** Staff only: those bookings, to phone. */
  notReachedPeople?: NotReached[];
}

export interface SessionMessages {
  session: { kind: SessionInfo["kind"]; id: number; title: string; where: string; date: string; startMin: number; endMin: number };
  state: WindowState;
  /** The window, on the venue's clock: "YYYY-MM-DD HH:MM". */
  opensAt: string;
  closesAt: string;
  max: number;
  limit: number;
  left: number;
  /** Who a message sent now would reach: email addresses, and bookings without one. */
  reach: { addresses: number; notReached: number };
  /** Staff only: the bookings without an email now. */
  notReachedPeople?: NotReached[];
  sent: SentMessage[];
}

/** "2026-11-28 17:00" on the venue's clock. */
function localStamp(at: Date, zone: string): string {
  const date = localDateOf(at.toISOString(), zone);
  const m = minuteOfDay(at, date, zone);
  return `${date} ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** When a message about this session may be sent: from 7 days before it starts until a day after it ends. */
export function sendWindow(info: Pick<SessionInfo, "date" | "startMin" | "endMin" | "zone" | "cancelled">, now = new Date()): { opens: Date; closes: Date; state: WindowState } {
  const opens = new Date(slotStartsAt(info.date, info.startMin / 60, info.zone).getTime() - OPENS_DAYS_BEFORE * DAY_MS);
  const closes = new Date(slotStartsAt(info.date, info.endMin / 60, info.zone).getTime() + CLOSES_DAYS_AFTER * DAY_MS);
  const state: WindowState = info.cancelled ? "cancelled" : now < opens ? "early" : now > closes ? "closed" : "open";
  return { opens, closes, state };
}

/** Whatever the person typed, as plain text: line breaks kept, other control characters refused, trimmed; or why not. */
export function readText(v: unknown): string | Refusal {
  if (typeof v !== "string") return refuse("SMSG_TEXT", { max: MESSAGE_MAX });
  const text = v.replace(/\r\n?/g, "\n").trim();
  if (text.length < 1 || text.length > MESSAGE_MAX || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(text)) return refuse("SMSG_TEXT", { max: MESSAGE_MAX });
  return text;
}

interface Place {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  locale: string | null;
  participant_name: string | null;
}

/** The confirmed places on the session: each enrolment of a class, or the lesson's own booking. Demonstration bookings are left out. */
async function placesOf(ref: SessionRef): Promise<Place[]> {
  return (await getDb()
    .prepare(
      `SELECT id, name, phone, email, locale, participant_name FROM bookings
        WHERE ${ref.kind === "class" ? "class_id = ?" : "id = ? AND coach_id IS NOT NULL AND class_id IS NULL"} AND status = 'confirmed' AND demo = 0
        ORDER BY id`
    )
    .all(ref.id)) as Place[];
}

interface Recipient {
  email: string;
  name: string;
  locale: Locale;
  bookingId: number;
  /** The people on the bookings they are told of, other than themself (a child's name). */
  names: string[];
}

/** One recipient per address, and the bookings no address reaches. */
async function recipientsOf(ref: SessionRef): Promise<{ places: number; recipients: Recipient[]; notReached: NotReached[] }> {
  const { reminderCopiesFor } = await import("./family-bookings");
  const places = await placesOf(ref);
  const byEmail = new Map<string, Recipient>();
  const notReached: NotReached[] = [];
  const add = (email: string, r: Omit<Recipient, "email" | "names">, names: string[]) => {
    const key = email.trim().toLowerCase();
    const known = byEmail.get(key);
    if (known) {
      for (const n of names) if (!known.names.includes(n)) known.names.push(n);
      return;
    }
    byEmail.set(key, { email: email.trim(), ...r, names: [...names] });
  };
  for (const p of places) {
    const forNames = p.participant_name ? p.participant_name.split(", ").filter(Boolean) : [];
    let reached = false;
    if (p.email?.trim()) {
      add(p.email, { name: p.name, locale: p.locale && isLocale(p.locale) ? p.locale : "en", bookingId: p.id }, forNames);
      reached = true;
    }
    for (const g of await reminderCopiesFor(p.id)) {
      add(g.email, { name: g.name, locale: g.locale, bookingId: p.id }, g.names);
      reached = true;
    }
    if (!reached) notReached.push({ bookingId: p.id, name: p.name, forName: p.participant_name ?? null, phone: p.phone });
  }
  return { places: places.length, recipients: [...byEmail.values()], notReached };
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

/** What one recipient is sent: the venue's fixed wrapper in their language around the text as written. */
function wrapped(info: SessionInfo, venue: { name: string; phone: string }, r: Recipient, text: string) {
  const t = translator(r.locale);
  const what = info.kind === "class" ? info.title : t("smsg.msg.lesson", { coach: info.title });
  const date = shortDate(info.date, r.locale, true);
  const when = t("msg.when", { date, ...hourRange(info.startMin / 60, info.endMin / 60, r.locale) });
  const phone = venue.phone.trim();
  return {
    name: firstName(r.name),
    venue: venue.name,
    what,
    date,
    when,
    text,
    reply: phone ? t("smsg.msg.reply", { venue: venue.name, phone }) : t("smsg.msg.replyNoPhone", { venue: venue.name }),
    why: r.names.length > 0 ? t("smsg.msg.whyFor", { names: r.names.join(", ") }) : t("smsg.msg.whyOwn"),
  };
}

interface Row {
  id: number;
  sender_kind: "staff" | "coach";
  sender_name: string;
  body: string;
  reached: number;
  not_reached: string;
  sent_at: Date | string;
}

const ids = (json: string): number[] => {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
};

async function bookingsNamed(bookingIds: number[]): Promise<Map<number, NotReached>> {
  if (bookingIds.length === 0) return new Map();
  const rows = (await getDb()
    .prepare(`SELECT id, name, phone, participant_name FROM bookings WHERE id IN (${bookingIds.map(() => "?").join(",")})`)
    .all(...bookingIds)) as { id: number; name: string; phone: string; participant_name: string | null }[];
  return new Map(rows.map((r) => [r.id, { bookingId: r.id, name: r.name, forName: r.participant_name ?? null, phone: r.phone }]));
}

async function sentOn(ref: SessionRef, zone: string, staff: boolean): Promise<SentMessage[]> {
  const rows = (await getDb()
    .prepare("SELECT id, sender_kind, sender_name, body, reached, not_reached, sent_at FROM session_messages WHERE kind = ? AND session_id = ? ORDER BY id")
    .all(ref.kind, ref.id)) as Row[];
  const named = staff ? await bookingsNamed([...new Set(rows.flatMap((r) => ids(r.not_reached)))]) : new Map<number, NotReached>();
  return rows.map((r) => {
    const missed = ids(r.not_reached);
    return {
      id: r.id,
      sentAt: localStamp(new Date(r.sent_at as string), zone),
      by: r.sender_name,
      byKind: r.sender_kind,
      text: r.body,
      reached: r.reached,
      notReached: missed.length,
      ...(staff ? { notReachedPeople: missed.map((id) => named.get(id)).filter((p): p is NotReached => !!p) } : {}),
    };
  });
}

/** The session this viewer may message, or not found: a coach asking about a session not theirs is told it is not found. */
async function sessionFor(viewer: Viewer, ref: SessionRef): Promise<SessionInfo | Refusal> {
  const info = await sessionInfo(ref);
  if (!info || !mayOpen(viewer, info)) return refuse("SMSG_NOT_FOUND");
  return info;
}

/** The messages sent about a session, the window, how many are left and whom one would reach, as this viewer may see them. */
export async function sessionMessagesFor(viewer: Viewer, ref: SessionRef, now = new Date()): Promise<SessionMessages | Refusal> {
  const info = await sessionFor(viewer, ref);
  if ("ok" in info) return info;
  const staff = viewer.kind === "staff";
  const window = sendWindow(info, now);
  const sent = await sentOn(ref, info.zone, staff);
  const reach = info.cancelled ? { places: 0, recipients: [], notReached: [] } : await recipientsOf(ref);
  return {
    session: { kind: info.kind, id: info.id, title: info.title, where: info.where, date: info.date, startMin: info.startMin, endMin: info.endMin },
    state: window.state,
    opensAt: localStamp(window.opens, info.zone),
    closesAt: localStamp(window.closes, info.zone),
    max: MESSAGE_MAX,
    limit: PER_SESSION,
    left: Math.max(0, PER_SESSION - sent.length),
    reach: { addresses: reach.recipients.length, notReached: reach.notReached.length },
    ...(staff ? { notReachedPeople: reach.notReached } : {}),
    sent,
  };
}

export type Sent = { ok: true; message: SentMessage; info: SessionInfo };

/**
 * Send a message about one session to everyone booked on it. The session's row is held while the window, the limit and the
 * places are read and the message and its emails are written, so two sends at once cannot make a fourth, and an enrolment at the
 * same moment is either told or not booked yet. The emails are written to the outbox in the same transaction.
 */
export async function sendSessionMessage(viewer: Viewer, ref: SessionRef, input: { text: unknown }, now = new Date()): Promise<Sent | Refusal> {
  const text = readText(input.text);
  if (typeof text !== "string") return text;
  return withTransaction(async () => {
    const db = getDb();
    await db.prepare(ref.kind === "class" ? "SELECT id FROM classes WHERE id = ? FOR UPDATE" : "SELECT id FROM bookings WHERE id = ? FOR UPDATE").get(ref.id);
    const info = await sessionFor(viewer, ref);
    if ("ok" in info) return info;
    const window = sendWindow(info, now);
    if (window.state === "cancelled") return refuse("SMSG_CANCELLED");
    if (window.state === "early") return refuse("SMSG_EARLY", { from: localStamp(window.opens, info.zone) });
    if (window.state === "closed") return refuse("SMSG_CLOSED", { until: localStamp(window.closes, info.zone) });
    const { n } = (await db.prepare("SELECT COUNT(*)::int AS n FROM session_messages WHERE kind = ? AND session_id = ?").get(ref.kind, ref.id)) as { n: number };
    if (n >= PER_SESSION) return refuse("SMSG_LIMIT", { limit: PER_SESSION });
    const { places, recipients, notReached } = await recipientsOf(ref);
    if (places === 0) return refuse("SMSG_NOBODY");
    const { getVenue } = await import("./store");
    const venue = await getVenue(info.venueId);
    if (!venue) return refuse("SMSG_NOT_FOUND");
    const row = (await db
      .prepare(
        `INSERT INTO session_messages (venue_id, kind, session_id, sender_kind, sender_admin_id, sender_coach_id, sender_name, body, reached, not_reached)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, sender_kind, sender_name, body, reached, not_reached, sent_at`
      )
      .get(
        info.venueId,
        ref.kind,
        ref.id,
        viewer.kind,
        viewer.kind === "staff" ? viewer.id : null,
        viewer.kind === "coach" ? viewer.coachId : null,
        viewer.name,
        text,
        recipients.length,
        JSON.stringify(notReached.map((p) => p.bookingId))
      )) as Row;
    for (const r of recipients)
      await enqueue({
        bookingId: r.bookingId,
        venueId: info.venueId,
        kind: "session_message",
        channel: "email",
        recipient: r.email,
        locale: r.locale,
        subject: "smsg.msg.subject",
        body: "smsg.msg.body",
        // One message, one address: written again (a retry), nothing is sent twice.
        dedupeKey: `sessmsg:${row.id}:${r.email.toLowerCase()}`,
        vars: wrapped(info, venue, r, text),
      });
    const staff = viewer.kind === "staff";
    return {
      ok: true as const,
      info,
      message: {
        id: row.id,
        sentAt: localStamp(new Date(row.sent_at as string), info.zone),
        by: row.sender_name,
        byKind: row.sender_kind,
        text: row.body,
        reached: row.reached,
        notReached: notReached.length,
        ...(staff ? { notReachedPeople: notReached } : {}),
      },
    };
  });
}

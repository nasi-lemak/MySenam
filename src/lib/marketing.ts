import crypto from "crypto";
import { getDb, withTransaction } from "./db";
import { isLocale, translator, type Locale } from "./i18n";
import { enqueue } from "./outbox";
import { siteName } from "./site";
import { venueBaseUrl } from "./storefront";
import { getVenue, venueHours } from "./store";
import { sportsOf } from "./court-activities";
import { addDays, todayISO } from "./time";
import { REGULAR_VISITS, REGULAR_WINDOW_DAYS, segmentKey, type Segment } from "./marketing-segments";
import { linkIn } from "./link-locale";

/**
 * News and offers from a venue, by email, to people who asked for them.
 *
 * - **Asked, never assumed.** A box under the booking form, unticked, shown
 *   once an email address is given, in the customer's language, naming the
 *   venue. Ticking it is recorded with the words it said and when; nothing
 *   else signs anybody up, and staff cannot sign anybody up for them.
 * - **Stopping is one click** from any of these emails (no account needed),
 *   or from the account page, and is kept as a record that it was asked.
 *   Booking confirmations, reminders and receipts are not marketing and keep
 *   coming.
 * - **A venue sends** to those who agreed to hear from it, and only it: a
 *   subject and some words, with the footer added that says why they get it
 *   and how to stop. At most a few a month, and never by WhatsApp (each one
 *   costs, and Singapore's Do Not Call rules apply to messages to phones).
 * - **To some of them, by what they did here** (`Segment`): those not back
 *   for 30, 60 or 90 days, members whose membership ends soon, or regulars of
 *   an activity. Always narrowed from those who agreed, never wider; worked
 *   out from the venue's own bookings and memberships when asked and when
 *   sent, and kept nowhere: nobody is labelled, and nothing records who was
 *   in a segment beyond the copies sent.
 */

export const MAX_CAMPAIGNS_PER_30_DAYS = 4;
export const MAX_SUBJECT = 100;
export const MAX_BODY = 3000;

const emailKey = (email: string) => email.trim().toLowerCase();

export interface Consent {
  id: number;
  venueId: number;
  venueName: string;
  email: string;
  consentedAt: string;
  withdrawnAt: string | null;
}

/** The box's words, in the customer's language, as they will be kept. */
export function optInWording(locale: Locale, venueName: string): string {
  return translator(locale)("mkt.optIn", { venue: venueName });
}

/**
 * Somebody ticked the box: agreed (again, if they had stopped). `confirmed`
 * when the address is the signed-in account's own; otherwise, and always for
 * an address that had unsubscribed, nothing is sent to it until it says yes
 * itself, from the one email asking.
 */
export async function recordConsent(input: {
  venueId: number;
  email: string;
  name?: string | null;
  userId?: number | null;
  locale: Locale;
  source: "booking" | "account";
  confirmed: boolean;
}): Promise<void> {
  const email = input.email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
  const venue = await getVenue(input.venueId);
  if (!venue) return;
  const row = (await getDb()
    .prepare(
      `INSERT INTO marketing_consents (venue_id, email, email_key, name, user_id, locale, source, wording, token, confirmed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? THEN datetime('now') END)
       ON CONFLICT (venue_id, email_key) DO UPDATE SET email = excluded.email, name = COALESCE(excluded.name, marketing_consents.name),
         user_id = COALESCE(excluded.user_id, marketing_consents.user_id), locale = excluded.locale, source = excluded.source,
         wording = excluded.wording, consented_at = datetime('now'), withdrawn_at = NULL,
         confirmed_at = CASE WHEN excluded.confirmed_at IS NOT NULL THEN excluded.confirmed_at
                             WHEN marketing_consents.withdrawn_at IS NOT NULL THEN NULL
                             ELSE marketing_consents.confirmed_at END
       RETURNING token, confirmed_at`
    )
    .get(
      input.venueId,
      email,
      emailKey(email),
      input.name?.trim() || null,
      input.userId ?? null,
      input.locale,
      input.source,
      optInWording(input.locale, venue.name),
      crypto.randomBytes(18).toString("base64url"),
      input.confirmed
    )) as { token: string; confirmed_at: string | null };
  if (row.confirmed_at !== null) return;
  // Asked once a day at most, however many times the box is ticked for it.
  await enqueue({
    venueId: venue.id,
    kind: "marketing_confirm",
    channel: "email",
    recipient: email,
    locale: input.locale,
    subject: "msg.mktConfirmSubject",
    body: "msg.mktConfirm",
    dedupeKey: `mkt-confirm:${row.token}:${new Date().toISOString().slice(0, 10)}`,
    vars: { venue: venue.name, link: linkIn(`${await venueBaseUrl(venue.id)}/unsubscribe/${row.token}`, input.locale), site: siteName() },
  });
}

/** The address saying yes itself, from the email that asked. */
export async function confirmConsent(token: string): Promise<boolean> {
  const row = await getDb()
    .prepare("UPDATE marketing_consents SET confirmed_at = COALESCE(confirmed_at, datetime('now')) WHERE token = ? AND withdrawn_at IS NULL RETURNING id")
    .get(token);
  return !!row;
}

/** Who an unsubscribe link is for, to ask before stopping. */
export async function consentByToken(
  token: string
): Promise<{ venueName: string; email: string; withdrawn: boolean; confirmed: boolean } | null> {
  const row = (await getDb()
    .prepare("SELECT c.email, c.withdrawn_at, c.confirmed_at, v.name AS venue FROM marketing_consents c JOIN venues v ON v.id = c.venue_id WHERE c.token = ?")
    .get(token)) as { email: string; withdrawn_at: string | null; confirmed_at: string | null; venue: string } | undefined;
  return row
    ? { venueName: row.venue, email: row.email, withdrawn: row.withdrawn_at !== null, confirmed: row.confirmed_at !== null }
    : null;
}

export async function unsubscribe(token: string): Promise<boolean> {
  const row = await getDb()
    .prepare("UPDATE marketing_consents SET withdrawn_at = COALESCE(withdrawn_at, datetime('now')) WHERE token = ? RETURNING id")
    .get(token);
  return !!row;
}

/** An account's agreements: made from it, or to its email address. */
export async function consentsFor(userId: number, email: string): Promise<Consent[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT c.id, c.venue_id, v.name AS venue, c.email, c.consented_at, c.withdrawn_at
         FROM marketing_consents c JOIN venues v ON v.id = c.venue_id
        WHERE c.user_id = ? OR c.email_key = ? ORDER BY v.name`
    )
    .all(userId, emailKey(email))) as { id: number; venue_id: number; venue: string; email: string; consented_at: string; withdrawn_at: string | null }[];
  return rows.map((r) => ({ id: r.id, venueId: r.venue_id, venueName: r.venue, email: r.email, consentedAt: r.consented_at, withdrawnAt: r.withdrawn_at }));
}

export async function withdrawFor(userId: number, email: string, consentId: number): Promise<boolean> {
  const row = await getDb()
    .prepare(
      `UPDATE marketing_consents SET withdrawn_at = COALESCE(withdrawn_at, datetime('now'))
        WHERE id = ? AND (user_id = ? OR email_key = ?) RETURNING id`
    )
    .get(consentId, userId, emailKey(email));
  return !!row;
}

// ------------------------------------------------------------ the venue's side

export interface Campaign {
  id: number;
  subject: string;
  body: string;
  recipients: number;
  sentAt: string;
  sentBy: string | null;
  /** Who it went to (`segmentKey`): "all" for everybody who agreed. */
  segment: string;
}

// ------------------------------------------------------------ segments

export { EXPIRING_DAYS, LAPSED_DAYS, REGULAR_VISITS, REGULAR_WINDOW_DAYS, readSegment, segmentKey, type Segment } from "./marketing-segments";

/** The same person as consent `c`: by its account, or by the address it was given for (a booking's email too). */
function samePerson(alias: string, withEmail: boolean): string {
  return `(${withEmail ? `lower(${alias}.email) = c.email_key OR ` : ""}(${alias}.user_id IS NOT NULL AND (${alias}.user_id = c.user_id
          OR ${alias}.user_id IN (SELECT u.id FROM users u WHERE lower(u.email) = c.email_key))))`;
}

/**
 * The number the consenting person's account has verified now, by its key (B173), where no other account holds the
 * same key verified: the account the consent was given with, or the one its address belongs to. Read once per consent,
 * not per booking (it names only `c`). A number not verified, or verified but not the account's number now, is nobody's.
 */
const VERIFIED_KEY = `(SELECT phone_key(u.verified_phone) FROM users u
    WHERE lower(u.email) = c.email_key AND (c.user_id IS NULL OR c.user_id = u.id)
      AND u.verified_phone IS NOT NULL AND u.phone_verified_at IS NOT NULL
      AND phone_key(u.phone) = phone_key(u.verified_phone) AND phone_key(u.verified_phone) <> ''
      AND NOT EXISTS (SELECT 1 FROM users other
        WHERE other.id <> u.id AND other.verified_phone IS NOT NULL AND phone_key(other.verified_phone) = phone_key(u.verified_phone))
    LIMIT 1)`;

/**
 * A booking of the person of consent `c`: theirs by account or address (`samePerson`), or a booking with neither an
 * account nor an address, made under the number their account has verified now (`VERIFIED_KEY`; a booking at the
 * counter by phone alone). A booking under another account or address stays that one's; consent stays the address's.
 */
const BOOKING_PERSON = `(${samePerson("b", true)} OR (
  b.user_id IS NULL AND NULLIF(trim(b.email), '') IS NULL AND b.phone_key = ${VERIFIED_KEY}))`;

/** A visit by the person of consent `c` here: a confirmed booking at the venue, not a no-show. */
const VISIT = `SELECT 1 FROM bookings b JOIN courts ct ON ct.id = b.court_id
                WHERE ct.venue_id = c.venue_id AND b.status = 'confirmed' AND b.no_show = 0 AND ${BOOKING_PERSON}`;

/** The condition a segment adds to the consents, with its parameters; `today` is the venue's own date. */
function segmentClause(s: Segment, today: string): { sql: string; params: (string | number)[] } {
  switch (s.kind) {
    case "all":
      return { sql: "", params: [] };
    case "lapsed": {
      const since = addDays(today, -s.days);
      // Came before, and nothing from `since` on: neither a visit since nor a booking ahead.
      return { sql: ` AND EXISTS (${VISIT} AND b.date < ?) AND NOT EXISTS (${VISIT} AND b.date >= ?)`, params: [since, since] };
    }
    case "expiring":
      return {
        sql: ` AND EXISTS (SELECT 1 FROM memberships m WHERE m.venue_id = c.venue_id AND m.status = 'active' AND m.expires_on >= ? AND m.expires_on <= ?
                 AND ${samePerson("m", false)}
                 AND NOT EXISTS (SELECT 1 FROM membership_subscriptions s WHERE s.membership_id = m.id AND s.status = 'active')
                 AND NOT EXISTS (SELECT 1 FROM memberships n WHERE n.venue_id = m.venue_id AND n.status = 'active' AND n.user_id = m.user_id
                                   AND n.holder_kind = m.holder_kind AND COALESCE(n.holder_participant_id, 0) = COALESCE(m.holder_participant_id, 0)
                                   AND n.expires_on > m.expires_on))`,
        params: [today, addDays(today, s.days)],
      };
    case "regulars":
      return {
        sql: ` AND (SELECT COUNT(*) FROM bookings b JOIN courts ct ON ct.id = b.court_id
                     WHERE ct.venue_id = c.venue_id AND b.status = 'confirmed' AND b.no_show = 0 AND ${BOOKING_PERSON}
                       AND COALESCE(b.sport, ct.sport) = ? AND b.date >= ? AND b.date < ?) >= ${REGULAR_VISITS}`,
        params: [s.sport, addDays(today, -REGULAR_WINDOW_DAYS), today],
      };
  }
}

/** Those who agreed to hear from the venue, have confirmed and not stopped, in the segment: each address once. */
async function recipients(venueId: number, s: Segment): Promise<{ email: string; locale: string | null; token: string }[]> {
  const today = todayISO((await venueHours(venueId)).zone);
  const clause = segmentClause(s, today);
  return (await getDb()
    .prepare(
      `SELECT c.email, c.locale, c.token FROM marketing_consents c
        WHERE c.venue_id = ? AND c.withdrawn_at IS NULL AND c.confirmed_at IS NOT NULL${clause.sql} ORDER BY c.id`
    )
    .all(venueId, ...clause.params)) as { email: string; locale: string | null; token: string }[];
}

/** How many a campaign to this segment would go to now: a count only, never who. */
export async function segmentCount(venueId: number, s: Segment): Promise<number> {
  return (await recipients(venueId, s)).length;
}

/** The activities a venue's regulars can be found for: those its resources offer. */
export async function segmentActivities(venueId: number): Promise<string[]> {
  const venue = await getVenue(venueId);
  return venue ? sportsOf(venue.courts) : [];
}

/** Whether a segment can be asked of this venue: an activity it offers, for regulars. */
async function segmentRefusal(venueId: number, s: Segment): Promise<string | null> {
  if (s.kind === "regulars" && !(await segmentActivities(venueId)).includes(s.sport)) return "This venue does not offer that activity.";
  return null;
}

export interface Audience {
  /** Who would get one now. */
  subscribed: number;
  /** Ticked for an address that has not confirmed it yet: sent nothing. */
  waiting: number;
  /** Who stopped. */
  withdrawn: number;
  campaigns: Campaign[];
  /** How many more may go in the 30 days to now. */
  left: number;
}

export async function audience(venueId: number): Promise<Audience> {
  const db = getDb();
  const counts = (await db
    .prepare(
      `SELECT COUNT(*) FILTER (WHERE withdrawn_at IS NULL AND confirmed_at IS NOT NULL) AS on_,
              COUNT(*) FILTER (WHERE withdrawn_at IS NULL AND confirmed_at IS NULL) AS waiting,
              COUNT(*) FILTER (WHERE withdrawn_at IS NOT NULL) AS off
         FROM marketing_consents WHERE venue_id = ?`
    )
    .get(venueId)) as { on_: number | string; waiting: number | string; off: number | string };
  const campaigns = (await db
    .prepare(
      `SELECT m.*, a.name AS sent_by FROM marketing_campaigns m LEFT JOIN admins a ON a.id = m.admin_id
        WHERE m.venue_id = ? ORDER BY m.id DESC LIMIT 20`
    )
    .all(venueId)) as { id: number; subject: string; body: string; recipients: number; sent_at: string; sent_by: string | null; segment: string | null }[];
  return {
    subscribed: Number(counts.on_),
    waiting: Number(counts.waiting),
    withdrawn: Number(counts.off),
    campaigns: campaigns.map((c) => ({
      id: c.id,
      subject: c.subject,
      body: c.body,
      recipients: Number(c.recipients),
      sentAt: c.sent_at,
      sentBy: c.sent_by,
      segment: c.segment ?? "all",
    })),
    left: Math.max(0, MAX_CAMPAIGNS_PER_30_DAYS - (await recentCampaigns(venueId))),
  };
}

async function recentCampaigns(venueId: number): Promise<number> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().replace("T", " ").slice(0, 19);
  const r = (await getDb()
    .prepare("SELECT COUNT(*) AS n FROM marketing_campaigns WHERE venue_id = ? AND sent_at >= ?")
    .get(venueId, since)) as { n: number | string };
  return Number(r.n);
}

function readCampaign(input: { subject: unknown; body: unknown }): { subject: string; body: string } | string {
  const subject = typeof input.subject === "string" ? input.subject.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (subject.length < 3 || subject.length > MAX_SUBJECT) return `Give it a subject, up to ${MAX_SUBJECT} characters.`;
  if (body.length < 10 || body.length > MAX_BODY) return `Write something to say, up to ${MAX_BODY} characters.`;
  return { subject, body };
}

async function sendOne(
  venueId: number,
  venueName: string,
  to: { email: string; locale: Locale; token: string | null },
  c: { subject: string; body: string },
  dedupeKey: string | undefined
): Promise<void> {
  const base = await venueBaseUrl(venueId);
  await enqueue({
    venueId,
    kind: "campaign",
    channel: "email",
    recipient: to.email,
    locale: to.locale,
    subject: "msg.campaignSubject",
    body: to.token ? "msg.campaign" : "msg.campaignTest",
    dedupeKey,
    vars: {
      venue: venueName,
      subject: c.subject,
      body: c.body,
      link: to.token ? `${base}/unsubscribe/${to.token}` : `${base}/unsubscribe`,
      site: siteName(),
    },
  });
}

type Sent = { ok: true; recipients: number; campaign: Campaign | null } | { ok: false; error: string };

/** One copy to the person writing it, marked as a test, to see it as customers will. */
export async function testCampaign(venueId: number, toEmail: string, input: { subject: unknown; body: unknown }): Promise<Sent> {
  const c = readCampaign(input);
  if (typeof c === "string") return { ok: false, error: c };
  const venue = await getVenue(venueId);
  if (!venue) return { ok: false, error: "Venue not found." };
  await sendOne(venueId, venue.name, { email: toEmail, locale: "en", token: null }, { ...c, subject: `[Test] ${c.subject}` }, undefined);
  return { ok: true, recipients: 1, campaign: null };
}

/**
 * To everybody who agreed to hear from this venue and has not stopped, or to those of them in a segment, each in their
 * own language's footer. Under the venue's lock, so two sends at once count against the limit one after the other, and
 * the same words are not sent twice within a day (a second press, two managers at once).
 */
export async function sendCampaign(
  venueId: number,
  adminId: number | null,
  input: { subject: unknown; body: unknown },
  segment: Segment = { kind: "all" }
): Promise<Sent> {
  const c = readCampaign(input);
  if (typeof c === "string") return { ok: false, error: c };
  const venue = await getVenue(venueId);
  if (!venue) return { ok: false, error: "Venue not found." };
  const refused = await segmentRefusal(venueId, segment);
  if (refused) return { ok: false, error: refused };
  // The words written to the outbox in the same transaction as the campaign: all of them, or none and no campaign.
  return withTransaction(async (): Promise<Sent> => {
    const db = getDb();
    await db.prepare("SELECT id FROM venues WHERE id = ? FOR UPDATE").get(venueId);
    if ((await recentCampaigns(venueId)) >= MAX_CAMPAIGNS_PER_30_DAYS)
      return { ok: false, error: `At most ${MAX_CAMPAIGNS_PER_30_DAYS} in 30 days, so people keep wanting them.` };
    const since = new Date(Date.now() - 86_400_000).toISOString().replace("T", " ").slice(0, 19);
    const again = await db
      .prepare("SELECT 1 FROM marketing_campaigns WHERE venue_id = ? AND subject = ? AND body = ? AND sent_at >= ? LIMIT 1")
      .get(venueId, c.subject, c.body, since);
    if (again) return { ok: false, error: "These words were sent already today." };
    const people = await recipients(venueId, segment);
    if (people.length === 0)
      return { ok: false, error: segment.kind === "all" ? "Nobody has agreed to hear from this venue yet." : "Nobody who agreed to hear from this venue is in that group." };
    // Sent now by the same clock the day's and the 30 days' checks above count from, not the database server's.
    const sentAt = new Date().toISOString().replace("T", " ").slice(0, 19);
    const row = (await db
      .prepare("INSERT INTO marketing_campaigns (venue_id, subject, body, admin_id, recipients, segment, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .get(venueId, c.subject, c.body, adminId, people.length, segmentKey(segment), sentAt)) as { id: number };
    for (const p of people)
      await sendOne(venueId, venue.name, { email: p.email, locale: p.locale && isLocale(p.locale) ? p.locale : "en", token: p.token }, c, `campaign:${row.id}:${p.token}`);
    return { ok: true, recipients: people.length, campaign: (await audience(venueId)).campaigns.find((x) => x.id === row.id) ?? null };
  });
}

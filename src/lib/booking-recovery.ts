import QRCode from "qrcode";
import { logAction } from "./activity";
import type { Admin } from "./admin-auth";
import { bookingLinkPath, checkBookingLink } from "./booking-access";
import { getDb } from "./db";
import { isLocale, type Locale } from "./i18n";
import { enqueue } from "./outbox";
import { phoneNumber } from "./phone-check";
import { findBooking, findBookingByCode, getCourt } from "./store";
import { venueBaseUrl } from "./storefront";
import type { Booking } from "./types";

/**
 * Getting back into a booking made without an account, without weakening what its code and phone allow (S38, the owner's
 * decision D14 of 15 December 2026; ADR 0109; docs/features/booking.md#getting-a-bookings-link-again).
 *
 * The code and phone only find a booking. These ways give its signed link (lib/booking-access.ts), or put it on an
 * account, to somebody who has lost it:
 *
 * - **By email, to the address on the booking only** (`sendLinkAgain`): never an address typed in. The same answer whether
 *   or not the code and phone match one; at most one in 15 minutes and `LINKS_AGAIN_PER_DAY` a day per booking, past
 *   which nothing more is sent and the answer is still the same; the route also counts each address asking.
 * - **At the counter** (`reissueAtDesk`): staff who have checked the person in front of them show the link as a QR code to
 *   scan, or email it to the address on the booking, and say what they checked. The staff activity log keeps who, which
 *   booking, how and why.
 * - **By the account's checked number** (`claimByCheckedPhone`): a signed-in account whose phone number was checked
 *   (lib/phone-check.ts: a code sent to it, or a message from it), and is the booking's, asks for it by its code. Never for a
 *   booking naming a child, nor one already another account's.
 * - **By the booking's own signed link** (`claimByLink`, S71): a signed-in account that holds the link (the device it was
 *   booked or opened on keeps it, lib/device-bookings.ts) asks for it with that link, which already lets its holder see and
 *   change it whole (S38). The same exclusions as by a number.
 *
 * A guardian reaches a child's counter booking through the relationship it was booked through (lib/store.ts
 * `HELD_THROUGH_RELATIONSHIP`), not here.
 */

/** Emails of a booking's link one booking may be sent in a day, by its customer asking. */
export const LINKS_AGAIN_PER_DAY = 3;
/** Minutes in which asking again sends nothing more. */
export const LINK_AGAIN_EVERY_MINUTES = 15;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const hasEmail = (b: Booking): b is Booking & { email: string } => typeof b.email === "string" && EMAIL.test(b.email);

async function localeOf(bookingId: number): Promise<Locale> {
  const row = (await getDb().prepare("SELECT locale FROM bookings WHERE id = ?").get(bookingId)) as { locale: string | null } | undefined;
  return row?.locale && isLocale(row.locale) ? row.locale : "en";
}

/** The booking's own link, on the venue's address (its storefront's, where it has one). */
async function linkFor(booking: Booking, venueId: number, now: number): Promise<string> {
  return `${await venueBaseUrl(venueId)}${bookingLinkPath(booking.code, booking.date, now)}`;
}

async function mailLink(booking: Booking & { email: string }, venueId: number, dedupeKey: string, locale: Locale, now: number): Promise<void> {
  await enqueue({
    bookingId: booking.id,
    venueId,
    // Security mail: its body is never shown to staff, and its link is forgotten once it went or was given up (lib/outbox.ts).
    kind: "account_email",
    channel: "email",
    recipient: booking.email,
    locale,
    subject: "mine.recoverySubject",
    body: "mine.recoveryBody",
    vars: { link: await linkFor(booking, venueId, now) },
    dedupeKey,
    expiresMinutes: 29,
  });
}

/**
 * A customer asking for their booking's link again, by its code and phone: sent to the address on the booking, if it has
 * one and is under its allowance; nothing otherwise. Says nothing either way, so the caller answers the same.
 */
export async function sendLinkAgain(code: string, phone: string, locale: Locale, now = Date.now()): Promise<void> {
  const booking = await findBooking(code, phone);
  if (!booking || !hasEmail(booking)) return;
  const court = await getCourt(booking.courtId);
  if (!court) return;
  const sent = (await getDb()
    .prepare("SELECT COUNT(*)::int AS n FROM messages WHERE booking_id = ? AND dedupe_key LIKE 'booking-recovery:%' AND created_at > datetime('now', '-24 hours')")
    .get(booking.id)) as { n: number };
  if (Number(sent.n) >= LINKS_AGAIN_PER_DAY) return;
  await mailLink(booking, court.venueId, `booking-recovery:${booking.id}:${Math.floor(now / (LINK_AGAIN_EVERY_MINUTES * 60_000))}`, locale, now);
}

export type DeskRefusal = { ok: false; code: "LINK_REASON_NEEDED" | "LINK_REASON_ID" | "LINK_NO_EMAIL"; error: string; status: number };
export type DeskReissue = { ok: true; how: "show"; url: string; qr: string } | { ok: true; how: "email" };

/** What staff checked, as they say it: a few words, with no identity number written down (AGENTS.md: none is collected). */
export function readDeskReason(v: unknown): string | DeskRefusal {
  const reason = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (reason.length < 5 || reason.length > 200)
    return { ok: false, code: "LINK_REASON_NEEDED", error: "Say in a few words how you checked it is them (5 to 200 characters).", status: 400 };
  if (/\d(?:[\s-]?\d){5,}/.test(reason))
    return { ok: false, code: "LINK_REASON_ID", error: "Leave identity numbers out: say what you checked, not the number.", status: 400 };
  return reason;
}

/**
 * The counter giving a booking's link again, to the person in front of it once staff have checked it is them: shown as a
 * QR code to scan (and the link, to read out or copy), or emailed to the address on the booking, never to one typed in.
 * Logged with who, which booking, how and what they checked.
 */
export async function reissueAtDesk(
  admin: Pick<Admin, "name"> & { id: number; role?: unknown },
  booking: Booking,
  venueId: number,
  input: { how: "show" | "email"; reason: unknown },
  now = Date.now()
): Promise<DeskReissue | DeskRefusal> {
  const reason = readDeskReason(input.reason);
  if (typeof reason !== "string") return reason;
  if (input.how === "email") {
    if (!hasEmail(booking)) return { ok: false, code: "LINK_NO_EMAIL", error: "This booking has no email address to send it to. Show the QR code instead.", status: 409 };
    // One a minute, whatever is pressed twice.
    await mailLink(booking, venueId, `booking-link-desk:${booking.id}:${Math.floor(now / 60_000)}`, await localeOf(booking.id), now);
    await logAction(admin, { venueId, action: "booking.link_reissued", bookingCode: booking.code, detail: `Emailed to the address on the booking. Checked: ${reason}` });
    return { ok: true, how: "email" };
  }
  const url = await linkFor(booking, venueId, now);
  const qr = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  await logAction(admin, { venueId, action: "booking.link_reissued", bookingCode: booking.code, detail: `Shown at the counter as a QR code. Checked: ${reason}` });
  return { ok: true, how: "show", url, qr };
}

/** The account's phone number, as `phone_key` keeps it, where the account has checked it and not changed it since; else null. */
async function checkedNumber(userId: number): Promise<string | null> {
  const row = (await getDb().prepare("SELECT phone, verified_phone, phone_verified_at FROM users WHERE id = ?").get(userId)) as
    | { phone: string | null; verified_phone: string | null; phone_verified_at: string | null }
    | undefined;
  if (!row?.phone || !row.phone_verified_at || !row.verified_phone || phoneNumber(row.phone) !== row.verified_phone) return null;
  return row.phone;
}

export type ClaimResult = { ok: true; booking: Booking } | { ok: false; code: "BOOKING_CLAIM_UNCHECKED" | "BOOKING_CLAIM_REFUSED"; error: string; status: number };

const REFUSED: ClaimResult = {
  ok: false,
  code: "BOOKING_CLAIM_REFUSED",
  error: "This booking can't be added to your account. Open its link, or ask the venue.",
  status: 404,
};

/**
 * A signed-in account asking for a booking made without an account, by its code: put on the account (`claimed_by_user_id`)
 * where the number the account has checked is the booking's, nobody else's account has it (made with one, under its proved
 * address, or claimed), and it names no participant (a child's name is their guardians' only). With it, the rest of its
 * weekly series on the same number. One answer for every booking it cannot have, so a code is never told to exist.
 */
export async function claimByCheckedPhone(userId: number, code: unknown): Promise<ClaimResult> {
  const phone = await checkedNumber(userId);
  if (!phone)
    return { ok: false, code: "BOOKING_CLAIM_UNCHECKED", error: "Check your phone number on your account first; then the booking can be added to it.", status: 409 };
  if (typeof code !== "string" || code.trim() === "" || code.length > 40) return REFUSED;
  const booking = await findBookingByCode(code);
  if (!booking) return REFUSED;
  return claimOnNumber(userId, booking, phone);
}

/**
 * The same, proved by the booking's own signed link rather than a checked number (S71): the link its holder already sees
 * and changes it whole by (lib/booking-access.ts, S38), still working, for this booking and no other. Taken only from the
 * request's body, never logged. With it, the rest of its weekly series on the booking's own number, as the link already
 * manages them (lib/booking-management.ts `mayManageSeries`). The same exclusions, and the same one answer for every
 * booking it cannot have, a link that is not the booking's (forged, run out, another booking's) among them.
 */
export async function claimByLink(userId: number, code: unknown, token: unknown): Promise<ClaimResult> {
  if (typeof code !== "string" || code.trim() === "" || code.length > 40) return REFUSED;
  if (typeof token !== "string" || token === "" || token.length > 100) return REFUSED;
  const booking = await findBookingByCode(code);
  if (!booking || checkBookingLink(booking.code, token) !== "ok") return REFUSED;
  return claimOnNumber(userId, booking, booking.phone);
}

/**
 * Put a booking, and the rest of its weekly series on `phone`, on the account where it may be: no account of its own,
 * nobody else's claim, its number `phone`, nobody named on it (a child's name is their guardians' only), and not under
 * another account's proved address.
 */
async function claimOnNumber(userId: number, booking: Booking, phone: string): Promise<ClaimResult> {
  const db = getDb();
  const CLAIMABLE = `b.user_id IS NULL AND (b.claimed_by_user_id IS NULL OR b.claimed_by_user_id = ?)
    AND phone_key(b.phone) = phone_key(?) AND length(phone_key(b.phone)) >= 7
    AND NOT EXISTS (SELECT 1 FROM booking_participants bp WHERE bp.booking_id = b.id AND bp.takes_part_as = 'participant')
    AND NOT EXISTS (SELECT 1 FROM users o WHERE o.id <> ? AND b.email IS NOT NULL AND o.email_confirmed_at IS NOT NULL AND lower(o.email) = lower(b.email))`;
  const done = await db
    .prepare(`UPDATE bookings b SET claimed_by_user_id = ?, claimed_at = COALESCE(b.claimed_at, now()) WHERE b.id = ? AND ${CLAIMABLE}`)
    .run(userId, booking.id, userId, phone, userId);
  if (done.changes === 0) return REFUSED;
  if (booking.seriesCode)
    await db
      .prepare(`UPDATE bookings b SET claimed_by_user_id = ?, claimed_at = COALESCE(b.claimed_at, now()) WHERE UPPER(b.series_code) = UPPER(?) AND ${CLAIMABLE}`)
      .run(userId, booking.seriesCode, userId, phone, userId);
  return { ok: true, booking };
}

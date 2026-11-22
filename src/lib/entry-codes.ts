import crypto from "crypto";
import QRCode from "qrcode";
import { BRAND } from "./brand-colours";
import { getDb } from "./db";
import { seal, unseal } from "./secrets";
import { todayISO } from "./time";

/**
 * A customer account's personal entry code (ADR 0090; docs/features/venue-operations.md#doors-and-turnstiles): one random
 * token per account, shown as a QR code on the account page and My Booking, that a venue's own door, turnstile or gate reads
 * and sends to MySenam (`POST /api/v1/entry/check`, lib/entry-devices.ts) to ask whether the person may come in now.
 *
 * It names nobody and opens nothing by itself: the door asks, and MySenam answers by the rules the self check-in and the door
 * code use. It is kept as the calendar feed's address is (lib/match-feed.ts): found by its token's SHA-256, with a copy sealed
 * with the install's secret so the account can show it again; a database copy or backup cannot open it. *Make a new code*
 * replaces it, and the old one stops at once; erasing the account deletes it. It does not lapse by itself: a member uses it
 * every day.
 *
 * Offered to an account that holds a membership or pass at a venue with a door (a live key made *For a door or turnstile*),
 * or has a booking there today. Never to the account of somebody an adult acts for (a child's own login): a child is let in
 * at the desk (no child pass in this version).
 */

/** What the token looks like: `mse_` and 32 characters, so a door's scanner and MySenam tell it from a booking's QR. */
const TOKEN = /^mse_[A-Za-z0-9_-]{32}$/;
const codeHash = (token: string) => crypto.createHash("sha256").update(token, "utf8").digest("hex");
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

export const isEntryCode = (raw: string): boolean => TOKEN.test(raw);

export interface EntryCodeStatus {
  /** Whether the account is offered a code: somewhere it can use it, and not a child's own login. */
  offered: boolean;
  /** The venues whose doors take it for this account now, by name. */
  venues: string[];
  /** Whether the account has a code, and since when. */
  on: boolean;
  madeAt: string | null;
}

/**
 * Where this account's entry code can be used: the venues with a live door key (scope `entry`) where it holds an active
 * membership or pass (in that venue's business), or has a confirmed booking today. None for the account of somebody an adult
 * acts for.
 */
export async function entryCodeVenues(userId: number): Promise<string[]> {
  const db = getDb();
  const child = await db
    .prepare(
      `SELECT 1 FROM participants p JOIN participant_guardians g ON g.participant_id = p.id
        WHERE p.linked_user_id = ? AND g.revoked_at IS NULL AND g.archived_at IS NULL LIMIT 1`
    )
    .get(userId);
  if (child) return [];
  const today = todayISO();
  const rows = (await db
    .prepare(
      `WITH me AS (SELECT id, verified_phone FROM users WHERE id = ?),
            doors AS (SELECT DISTINCT v.id, v.name, COALESCE(v.business_id, -v.id) AS business
                        FROM venue_api_keys k JOIN venues v ON v.id = k.venue_id
                       WHERE k.scope = 'entry' AND k.revoked_at IS NULL AND v.suspended_at IS NULL)
       SELECT d.name FROM doors d, me
        WHERE EXISTS (SELECT 1 FROM memberships m JOIN venues mv ON mv.id = m.venue_id
                       WHERE COALESCE(mv.business_id, -mv.id) = d.business AND m.status = 'active' AND m.expires_on >= ? AND m.holder_kind = 'customer'
                         AND (m.user_id = me.id OR (me.verified_phone IS NOT NULL AND phone_key(m.holder_phone) = phone_key(me.verified_phone))))
           OR EXISTS (SELECT 1 FROM passes p JOIN venues pv ON pv.id = p.venue_id
                       WHERE COALESCE(pv.business_id, -pv.id) = d.business AND p.status = 'active' AND p.expires_on >= ?
                         AND (p.user_id = me.id OR (me.verified_phone IS NOT NULL AND phone_key(p.holder_phone) = phone_key(me.verified_phone))))
           OR EXISTS (SELECT 1 FROM bookings b JOIN courts c ON c.id = b.court_id
                       WHERE c.venue_id = d.id AND b.user_id = me.id AND b.status = 'confirmed' AND b.date = ?)
        ORDER BY d.name`
    )
    .all(userId, today, today, today)) as { name: string }[];
  return rows.map((r) => r.name);
}

async function codeRow(userId: number): Promise<{ token_hash: string; sealed: string | null; made_at: unknown } | undefined> {
  return (await getDb().prepare("SELECT token_hash, sealed, made_at FROM entry_codes WHERE user_id = ?").get(userId)) as
    | { token_hash: string; sealed: string | null; made_at: unknown }
    | undefined;
}

export async function entryCodeStatus(userId: number): Promise<EntryCodeStatus> {
  const venues = await entryCodeVenues(userId);
  const row = await codeRow(userId);
  return { offered: venues.length > 0, venues, on: !!row, madeAt: iso(row?.made_at) };
}

/** The account's code, to show again: null when it has none or its copy cannot be unsealed. */
export async function entryCodeToken(userId: number): Promise<string | null> {
  const row = await codeRow(userId);
  if (!row?.sealed) return null;
  const token = unseal(row.sealed);
  return token && codeHash(token) === row.token_hash ? token : null;
}

/** A new code for the account: the one it had, if any, stops at once. */
export async function makeEntryCode(userId: number): Promise<string> {
  const token = `mse_${crypto.randomBytes(24).toString("base64url")}`;
  await getDb()
    .prepare(
      `INSERT INTO entry_codes (user_id, token_hash, sealed, made_at) VALUES (?, ?, ?, now())
       ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, sealed = EXCLUDED.sealed, made_at = EXCLUDED.made_at`
    )
    .run(userId, codeHash(token), seal(token));
  return token;
}

/** The account's code to show, or a new one where it has none it can show. */
export async function showOrMakeEntryCode(userId: number): Promise<string> {
  return (await entryCodeToken(userId)) ?? makeEntryCode(userId);
}

/** Stop the account's code (erasure): doors refuse it from now. Whether there was one. */
export async function stopEntryCode(userId: number): Promise<boolean> {
  return (await getDb().prepare("DELETE FROM entry_codes WHERE user_id = ?").run(userId)).changes > 0;
}

/** The account a code belongs to, by one indexed lookup of its hash; null for anything else (a stopped or replaced code). */
export async function userForEntryCode(raw: string): Promise<number | null> {
  if (!TOKEN.test(raw)) return null;
  const row = (await getDb().prepare("SELECT user_id FROM entry_codes WHERE token_hash = ?").get(codeHash(raw))) as { user_id: number } | undefined;
  return row?.user_id ?? null;
}

/** The code as a QR code (SVG) for the account's own screen: the token itself, nothing else, so it is never in an address. */
export async function entryCodeQr(token: string): Promise<string> {
  return QRCode.toString(token, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: BRAND.ink, light: BRAND.white } });
}

/** For the account's data export: that it has a code and since when; never the code. */
export async function entryCodeExport(userId: number): Promise<{ madeAt: string | null } | null> {
  const row = await codeRow(userId);
  return row ? { madeAt: iso(row.made_at) } : null;
}

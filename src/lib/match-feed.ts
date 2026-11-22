import crypto from "crypto";
import { fold, icsText } from "./booking-links";
import { getDb } from "./db";
import { isLocale, offeredLocales, translator, type Locale } from "./i18n";
import { matchCalendarInfo, matchEvent } from "./match-calendar";
import { myMatches } from "./my-matches";
import { baseUrl } from "./outbox";
import { seal, unseal } from "./secrets";
import { siteName } from "./site";
import { FEED_DAYS } from "./staff-calendar";

/**
 * A customer account's own calendar feed of *Your matches* (docs/features/tournaments.md#your-matches): one address
 * that Google Calendar, Outlook or a phone subscribes to, refreshed by the calendar app itself, listing the account's
 * matches that have a day, with the same event as each match's calendar file (lib/match-calendar.ts).
 *
 * A calendar app cannot sign in, so the address carries a long random token, and is kept as the staff calendar's is
 * (lib/staff-calendar.ts): found by the token's hash, with a copy sealed with the install's secret so the account can
 * copy it again, lapsing `MATCH_FEED_DAYS` after it was made (not renewed by showing it). One address per account;
 * the account stops it, and may make another. It shows exactly what *Your matches* shows that account, a child's name
 * included for the guardian, so it is reached by its token alone and the token belongs to that one account.
 */

/** How long an address works before the account has to make a new one: the staff calendar's year. */
export const MATCH_FEED_DAYS = FEED_DAYS;

const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
const feedHash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

/** Whether the account has an address, since when and until when. */
export interface MatchFeedStatus {
  on: boolean;
  madeAt: string | null;
  expiresAt: string | null;
  /** Made, but past its expiry: it answers nothing until the account makes a new one. */
  lapsed: boolean;
}

interface FeedRow {
  token_hash: string;
  sealed: string | null;
  made_at: unknown;
  expires_at: unknown;
  lapsed: boolean | null;
}

async function feedRow(userId: number): Promise<FeedRow | undefined> {
  return (await getDb()
    .prepare("SELECT token_hash, sealed, made_at, expires_at, expires_at <= now() AS lapsed FROM match_calendar_feeds WHERE user_id = ?")
    .get(userId)) as FeedRow | undefined;
}

const statusOf = (row: FeedRow | undefined): MatchFeedStatus =>
  row ? { on: true, madeAt: iso(row.made_at), expiresAt: iso(row.expires_at), lapsed: row.lapsed === true } : { on: false, madeAt: null, expiresAt: null, lapsed: false };

export async function matchFeedStatus(userId: number): Promise<MatchFeedStatus> {
  return statusOf(await feedRow(userId));
}

/** The live address's token, to show the account again: null when there is none, it lapsed, or its copy cannot be unsealed. */
export async function matchFeedToken(userId: number): Promise<string | null> {
  const row = await feedRow(userId);
  if (!row || !row.sealed || row.lapsed === true) return null;
  const token = unseal(row.sealed);
  return token && feedHash(token) === row.token_hash ? token : null;
}

/** A fresh address for the account; the one it had, if any, stops working. */
export async function makeMatchFeed(userId: number): Promise<{ token: string; status: MatchFeedStatus }> {
  const token = crypto.randomBytes(24).toString("base64url");
  await getDb()
    .prepare(
      `INSERT INTO match_calendar_feeds (user_id, token_hash, sealed, made_at, expires_at)
       VALUES (?, ?, ?, now(), now() + interval '${MATCH_FEED_DAYS} days')
       ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, sealed = EXCLUDED.sealed,
              made_at = EXCLUDED.made_at, expires_at = EXCLUDED.expires_at`
    )
    .run(userId, feedHash(token), seal(token));
  return { token, status: await matchFeedStatus(userId) };
}

/** The account's live address to copy, or a new one where it has none it can be shown (none, lapsed, or not unsealable). */
export async function showOrMakeMatchFeed(userId: number): Promise<{ token: string; status: MatchFeedStatus }> {
  const token = await matchFeedToken(userId);
  return token ? { token, status: await matchFeedStatus(userId) } : makeMatchFeed(userId);
}

/** Stop the account's address: calendars subscribed to it get nothing more. Whether there was one. */
export async function stopMatchFeed(userId: number): Promise<boolean> {
  return (await getDb().prepare("DELETE FROM match_calendar_feeds WHERE user_id = ?").run(userId)).changes > 0;
}

/** The address to subscribe to, on the install's own address. */
export function matchFeedUrl(token: string): string {
  return `${baseUrl()}/api/match-calendar/${token}.ics`;
}

/** The account a token is the live address of, or null: an unknown, stopped or lapsed token finds nobody. */
export async function userForMatchFeed(token: string): Promise<number | null> {
  if (!TOKEN.test(token)) return null;
  const row = (await getDb()
    .prepare("SELECT user_id FROM match_calendar_feeds WHERE token_hash = ? AND expires_at > now()")
    .get(feedHash(token))) as { user_id: number } | undefined;
  return row?.user_id ?? null;
}

/** The language the account last used the site in, else the install's first. */
async function localeOf(userId: number): Promise<Locale> {
  const row = (await getDb().prepare("SELECT locale FROM users WHERE id = ?").get(userId)) as { locale: string | null } | undefined;
  return isLocale(row?.locale) ? row.locale : (offeredLocales()[0] ?? "en");
}

/**
 * The account's feed, now: each of its matches in *Your matches* (lib/my-matches.ts) that has a day, at its time where
 * known, else for the day; a match leaves it once it is settled, as it leaves the list. In the account's language.
 */
export async function matchFeed(userId: number): Promise<string> {
  const t = translator(await localeOf(userId));
  const origin = baseUrl();
  const events = (await myMatches(userId)).flatMap((m) => {
    const info = matchCalendarInfo(t, m, origin);
    return info ? matchEvent(info) : [];
  });
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsText(siteName())}//Your matches//EN`,
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(t("ym.feed.calName"))}`,
    // Calendar apps that honour it look again every half hour, as the staff calendar's do.
    "REFRESH-INTERVAL;VALUE=DURATION:PT30M",
    "X-PUBLISHED-TTL:PT30M",
    ...events,
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** For the account's data export: that an address exists, since and until when; never the address. */
export async function matchFeedExport(userId: number): Promise<MatchFeedStatus | null> {
  const status = await matchFeedStatus(userId);
  return status.on ? status : null;
}

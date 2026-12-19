import { NextRequest, NextResponse } from "next/server";
import { getDb } from "./db";

/**
 * Fixed-window rate limiting: what stops a single host brute-forcing
 * passwords or booking codes, or filling a venue with junk bookings.
 *
 * Kept in process memory by default, which is right for one instance. Behind
 * several, each would keep its own counters and the limits would multiply, so
 * `MYSENAM_RATE_LIMITS=shared` keeps them in Postgres instead (`rate_limits`),
 * one atomic upsert per limited request, the same policies either way.
 */

export interface Policy {
  /** Requests allowed per window. */
  limit: number;
  windowMs: number;
}

const MINUTE = 60_000;

/**
 * A limit an operator may raise for a place where many customers share one address (a venue's own Wi-Fi, a mobile carrier): read
 * once, when the server starts. A value that is not a whole number from 1 to 1000 is not read.
 */
function configuredLimit(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isInteger(n) && n >= 1 && n <= 1000 ? n : fallback;
}

export const POLICIES = {
  /** Password endpoints: slow guessing without locking out a shared office IP. */
  login: { limit: 10, windowMs: 10 * MINUTE },
  /**
   * Wrong passwords for one account, from any address: guessing spread across
   * many addresses. Far more than a person mistyping makes; a right password
   * is never counted. Somebody can hold an account at this for its window by
   * failing on purpose, which is the price of stopping the guessing.
   */
  loginFailures: { limit: 20, windowMs: 30 * MINUTE },
  /** Sign-up requests per client address (MYSENAM_SIGNUPS_PER_ADDRESS_PER_HOUR, default 5): people sharing one network count together. */
  register: { limit: configuredLimit("MYSENAM_SIGNUPS_PER_ADDRESS_PER_HOUR", 5), windowMs: 60 * MINUTE },
  /**
   * Asking for password-reset links, per address, whichever accounts are asked about: the sign-in limit counts each
   * pair of address and email apart, so on its own it lets one place ask for a link for every account it can name.
   * Far more than people who forgot make from one office; each account is held to its own three an hour besides.
   */
  forgot: { limit: configuredLimit("MYSENAM_RESETS_PER_ADDRESS_PER_HOUR", 30), windowMs: 60 * MINUTE },
  /** Each photo is drawn three times over; plenty for a venue, too few to keep a server busy. */
  photoUpload: { limit: 30, windowMs: 60 * MINUTE },
  /** Sending or trying a code to check a phone number: a person needs a few, a script many. */
  phoneCode: { limit: 10, windowMs: 10 * MINUTE },
  /** Changing the account's name (`PATCH /api/my/name`), per account: a person corrects theirs a few times, never dozens of times an hour. */
  accountName: { limit: 10, windowMs: 60 * MINUTE },
  /** Booking codes are short, so lookup/cancel are guessable without this. */
  bookingLookup: { limit: 20, windowMs: 10 * MINUTE },
  /**
   * Asking for a booking's link by email again (`/api/bookings/recover`, lib/booking-recovery.ts), per address, on top of
   * the lookup's: each sends mail, so fewer than a lookup. Each booking is held to its own allowance besides, silently.
   */
  bookingRecovery: { limit: 6, windowMs: 60 * MINUTE },
  /**
   * The booker's split read (who has paid each share), asked by every unpaid booking on the account page and My
   * Booking as they open, so apart from lookups. Its answer is the same for a wrong code or number as for a booking
   * not split, so it tells a guesser nothing a lookup would not, unless both are right and the booking is split.
   */
  splitShares: { limit: 60, windowMs: 10 * MINUTE },
  /** An official's results link: a referee enters a match every few minutes; the secret is too long to guess. */
  official: { limit: 120, windowMs: 10 * MINUTE },
  /** Stops a script filling a venue's day with junk bookings. */
  booking: { limit: 20, windowMs: 60 * MINUTE },
  /**
   * A group plan's organiser (lib/group-plans.ts), per account and per kind of change (making plans; closing, a court,
   * the booking, a restart, the pay link, following each counted apart): a few a day, not a script. Turning something
   * off (following, the pay link) is never counted, so a person can always withdraw.
   */
  planCreate: { limit: 10, windowMs: 60 * MINUTE },
  // Recruitment request limits follow the account across proposals and venues.
  recruitmentRequest: { limit: 4, windowMs: 60 * MINUTE },
  recruitmentAddress: { limit: 20, windowMs: 60 * MINUTE },
  recruitmentRead: { limit: 60, windowMs: 10 * MINUTE },
  recruitmentCheckout: { limit: 10, windowMs: 10 * MINUTE },
  recruitmentApprove: { limit: 20, windowMs: 10 * MINUTE },
  /** Votes on a group plan, per address: a group's friends on one network, not a script stuffing a poll. */
  planVote: { limit: 30, windowMs: 10 * MINUTE },
  /** Saving a Make It Happen request or agreeing to count it in venues' demand (lib/play-intents.ts), per account; removing one or withdrawing is never counted. */
  playIntent: { limit: 10, windowMs: 60 * MINUTE },
  /** A manager reading one day's empty hours (lib/court-fill.ts), per staff account: each read scans the venue's booking board. */
  courtFillRead: { limit: 30, windowMs: 10 * MINUTE },
  /** A manager approving a Fill My Empty Courts code, per staff account: each makes a promotion. */
  courtFillApprove: { limit: 10, windowMs: 60 * MINUTE },
  /**
   * Fill My Empty Courts' demand band, per venue whoever reads it (ADR 0113): watching one bucket again and again is how
   * a single person's leaving would be timed, so a venue reads at most this many bands a day; past it the hours are
   * still shown, the band is not.
   */
  courtFillDemand: { limit: 40, windowMs: 24 * 60 * MINUTE },
  /** A manager changing the venue's Fill My Empty Courts limits, per staff account. */
  courtFillSettings: { limit: 20, windowMs: 60 * MINUTE },
  /**
   * The venue's own staff booking at their venue, per staff account rather than per address (lib/booking-limit.ts, B139):
   * a busy counter's walk-ins, the walk-in sheet's tries and refusals, and a desk login shared through a shift, five a
   * minute held for an hour; not a script. A setting for the owner to confirm.
   */
  staffBooking: { limit: 300, windowMs: 60 * MINUTE },
  /** All the staff of one venue together, from anywhere: several busy desks at once, a ceiling no counter meets. A setting for the owner to confirm. */
  venueBooking: { limit: 1000, windowMs: 60 * MINUTE },
  /** Private hire enquiries from venue pages: a person sends one or two. */
  enquiry: { limit: 5, windowMs: 60 * MINUTE },
  /** Reporting a problem to the platform's operator (lib/support.ts), per address: a person sends one or two. */
  supportCase: { limit: 5, windowMs: 60 * MINUTE },
  /** The same, per email address given, from anywhere: each case emails that address, so it is no way to flood somebody's inbox. */
  supportCaseEmail: { limit: 3, windowMs: 60 * MINUTE },
  /**
   * A door code plus a booking code is the door, so this is tighter than an
   * ordinary lookup: enough for a customer who reopens the page a few times,
   * not enough to walk the code space.
   */
  accessCode: { limit: 10, windowMs: 10 * MINUTE },
  /**
   * Opening a payment page checks a code and a phone number like a lookup, and
   * makes a bill at the gateway, which limits us in turn.
   */
  payment: { limit: 10, windowMs: 10 * MINUTE },
  /**
   * Looking an address up on the map, as somebody fills in where their venue
   * is. Every lookup is a request to OpenStreetMap's server, which allows us
   * one a second in all.
   */
  geocode: { limit: 20, windowMs: 10 * MINUTE },
  /** Typing a private game's short code (ADR 0080): a person types one or two; anything more is somebody guessing. */
  gameCode: { limit: 10, windowMs: 15 * MINUTE },
  /** A resident putting guests on a venue's list: a few a day, not a list import. */
  guestInvite: { limit: 20, windowMs: 60 * MINUTE },
  /** Accepting a guest's emailed invitation: a person tries once or twice; the secret is too long to guess anyway. */
  guestAccept: { limit: 20, windowMs: 10 * MINUTE },
  /** Accepting an emailed invitation to a game or a group: the same, for players. */
  playerAccept: { limit: 20, windowMs: 10 * MINUTE },
  /** Inviting, blocking and reporting other players: a few an hour for a person, not a mailing list. */
  social: { limit: 30, windowMs: 60 * MINUTE },
  /** Reading messages from people one plays with: a page polling every fifteen seconds, in a few tabs (lib/messages.ts). */
  messageRead: { limit: 240, windowMs: 10 * MINUTE },
  /** Writing, reporting and blocking in messages, per address; a person's own limits are kept in the database (LIMITS in lib/messages.ts). */
  messageWrite: { limit: 60, windowMs: 60 * MINUTE },
  /** A browser reporting its errors: a broken page sends a few, a script flooding the log many. */
  clientError: { limit: 20, windowMs: 10 * MINUTE },
  /**
   * The venue sales pages counting a view, a click or a fit result (lib/venue-sales-counts.ts), per address and in this
   * process's memory only, whatever MYSENAM_RATE_LIMITS says, so no address is ever written down for it: a person reading
   * the pages sends a few a minute, a script inflating the totals many.
   */
  salesCount: { limit: 120, windowMs: 10 * MINUTE },
  /** Pricing a booking before it is made: a person changing the length a few times a minute, not a scrape of every price. */
  quote: { limit: 120, windowMs: 10 * MINUTE },
  /** A venue's own systems on the public API, per key: plenty for a front-desk screen polling, not a scrape. */
  api: { limit: 120, windowMs: MINUTE },
  /** A venue's door, turnstile or gate on the entry endpoints, per key (ADR 0090): ten a second, a busy gym's doors at opening, not a walk through codes. */
  apiEntry: { limit: 600, windowMs: MINUTE },
  /** Staff looking a customer's account up by email or number, per staff account (lib/customer-lookup.ts): a counter's worth an hour, not a walk through the numbers. */
  staffLookup: { limit: 30, windowMs: 60 * MINUTE },
  /** The same, per address, so fresh staff accounts from one place do not each get the allowance. */
  staffLookupAddress: { limit: 120, windowMs: 60 * MINUTE },
  /** The counter form's lookup of the venue's own customers by number as it is typed (lib/counter-lookup.ts), per staff account: a busy evening's walk-ins, not a walk through the numbers. */
  counterLookup: { limit: 240, windowMs: 60 * MINUTE },
  /** A customer asking for a counter code for a first-time offer (lib/counter-promo.ts), per account: a few a visit, not a script cycling codes. Cancelling is never counted. */
  counterPromoIssue: { limit: 30, windowMs: 60 * MINUTE },
  /** Staff looking a customer's counter code up (lib/counter-promo.ts), per staff account, right or wrong: a busy evening's first-timers. */
  counterPromoLookup: { limit: 120, windowMs: 60 * MINUTE },
  /**
   * Wrong counter codes (six digits no permission at the venue holds), per staff account: a few mistypes, then locked out
   * for the window. Only wrong codes count: each lookup is counted before it is made and given back once it finds a code
   * (`forgiveFor`), so lookups sent at once cannot pass the five together (S63). ADR 0110.
   */
  counterPromoFailures: { limit: 5, windowMs: 15 * MINUTE },
  /** The same, all the venue's staff together, so several accounts do not each get the allowance. */
  counterPromoVenueFailures: { limit: 20, windowMs: 15 * MINUTE },
  /** A manager bringing customers across (lib/customer-import.ts), per staff account: each preview runs the whole import, so a list fixed and previewed again, not a script. */
  staffImport: { limit: 60, windowMs: 60 * MINUTE },
  /** An AI assistant on the MCP server without a key, per address: a conversation's worth of searches, not a scrape (a key counts as `api`). */
  mcp: { limit: 60, windowMs: MINUTE },
  /** An AI assistant's connector registering itself (lib/mcp/oauth.ts), per address: one per connector added, not a flood of rows. A provider's servers register for all their users from few addresses, hence not fewer. */
  oauthRegister: { limit: 30, windowMs: 60 * MINUTE },
  /** Exchanging a sign-in code or a refresh token, per address: each connection refreshes about once an hour, all of a provider's from few addresses; the tokens are too long to guess. */
  oauthToken: { limit: 600, windowMs: 10 * MINUTE },
} satisfies Record<string, Policy>;

export type PolicyName = keyof typeof POLICIES;

interface Window {
  count: number;
  resetAt: number;
}

const windows = new Map<string, Window>();
const MAX_TRACKED = 10_000;

/** Drop windows that have expired; called when the map grows. */
function sweep(now: number): void {
  for (const [key, win] of windows) {
    if (win.resetAt <= now) windows.delete(key);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Seconds until the window resets. */
  retryAfter: number;
}

export function checkRateLimit(key: string, policy: Policy): RateLimitResult {
  const now = Date.now();
  if (windows.size > MAX_TRACKED) sweep(now);

  const existing = windows.get(key);
  if (!existing || existing.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + policy.windowMs });
    return { allowed: true, remaining: policy.limit - 1, retryAfter: 0 };
  }

  existing.count++;
  const retryAfter = Math.ceil((existing.resetAt - now) / 1000);
  if (existing.count > policy.limit) {
    return { allowed: false, remaining: 0, retryAfter };
  }
  return { allowed: true, remaining: policy.limit - existing.count, retryAfter };
}

/** Test helper — clears all counters, in memory and shared. */
export async function resetRateLimits(): Promise<void> {
  windows.clear();
  if (sharedLimits()) await getDb().prepare("DELETE FROM rate_limits").run();
}

/** Counters kept in Postgres, for an app running as more than one instance. */
export function sharedLimits(): boolean {
  return process.env.MYSENAM_RATE_LIMITS === "shared";
}

/**
 * The same window as `checkRateLimit`, counted in Postgres so every instance
 * sees one count: a window that has passed starts again at 1.
 */
export async function checkSharedRateLimit(key: string, policy: Policy, now = Date.now()): Promise<RateLimitResult> {
  const row = (await getDb()
    .prepare(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= ? THEN excluded.reset_at ELSE rate_limits.reset_at END
       RETURNING count, reset_at`
    )
    .get(key, now + policy.windowMs, now, now)) as { count: number; reset_at: number | string };
  const count = Number(row.count);
  const retryAfter = Math.max(0, Math.ceil((Number(row.reset_at) - now) / 1000));
  if (count > policy.limit) return { allowed: false, remaining: 0, retryAfter };
  return { allowed: true, remaining: policy.limit - count, retryAfter: count === 1 ? 0 : retryAfter };
}

/** Shared windows that have passed: nothing to keep. */
export async function pruneRateLimits(now = Date.now()): Promise<void> {
  await getDb().prepare("DELETE FROM rate_limits WHERE reset_at <= ?").run(now);
}

/**
 * Best-effort client identity. x-forwarded-for is only trustworthy behind a
 * proxy that sets it; a direct-to-internet deploy should not rely on it alone.
 */
function clientKey(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return addressBucket(forwarded.split(",")[0].trim());
  return addressBucket(req.headers.get("x-real-ip") ?? "unknown");
}

/** Where a request came from, as a limit counts it (a v6 address as its /64): for what is kept against an address in the database. */
export function clientAddress(req: NextRequest): string {
  return clientKey(req);
}

/**
 * The address a limit counts against. An IPv6 user is handed a whole /64 (or
 * more) and can walk through it at will, so a v6 address counts as its /64;
 * an IPv4 one, and a v4 address written the v6 way, as itself.
 */
export function addressBucket(ip: string): string {
  const bare = ip.replace(/^\[|\](:\d+)?$/g, "").split("%")[0].toLowerCase();
  if (!bare.includes(":")) return bare;
  const mapped = bare.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  const [head, tail] = bare.split("::");
  const left = head ? head.split(":") : [];
  const right = tail !== undefined && tail !== "" ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return bare;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * A count kept against one thing (an account), from anywhere, that only
 * failures add to: `refusedFor` says whether it is used up, `failedFor`
 * adds one.
 */
export async function refusedFor(name: PolicyName, subject: string, now = Date.now()): Promise<NextResponse | null> {
  const policy = POLICIES[name];
  const key = `${name}:${subject.trim().toLowerCase()}`;
  let count = 0;
  let resetAt = 0;
  if (sharedLimits()) {
    const row = (await getDb().prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").get(key)) as
      | { count: number; reset_at: number | string }
      | undefined;
    if (row) [count, resetAt] = [Number(row.count), Number(row.reset_at)];
  } else {
    const win = windows.get(key);
    if (win) [count, resetAt] = [win.count, win.resetAt];
  }
  if (resetAt <= now || count < policy.limit) return null;
  return NextResponse.json(
    { error: "Too many attempts. Please wait a moment and try again." },
    { status: 429, headers: { "Retry-After": String(Math.ceil((resetAt - now) / 1000)) } }
  );
}

/** Counts one use against one subject (an account) from anywhere, and returns the 429 to hand back once it is over its allowance. */
export async function rateLimitSubject(name: PolicyName, subject: string): Promise<NextResponse | null> {
  const policy = POLICIES[name];
  const key = `${name}:${subject.trim().toLowerCase()}`;
  const result = sharedLimits() ? await checkSharedRateLimit(key, policy) : checkRateLimit(key, policy);
  if (result.allowed) return null;
  return NextResponse.json(
    { error: "Too many attempts. Please wait a moment and try again." },
    { status: 429, headers: { "Retry-After": String(result.retryAfter) } }
  );
}

export async function failedFor(name: PolicyName, subject: string): Promise<void> {
  const key = `${name}:${subject.trim().toLowerCase()}`;
  if (sharedLimits()) await checkSharedRateLimit(key, POLICIES[name]);
  else checkRateLimit(key, POLICIES[name]);
}

/**
 * Gives back one use counted by `rateLimitSubject`, for a count that only failures should keep: a route counts each
 * attempt before it is made, so that requests sent at once are each counted before any is answered and no burst passes
 * the allowance (S63), and gives the use back once the attempt turned out not to be a failure. Never below nothing.
 */
export async function forgiveFor(name: PolicyName, subject: string): Promise<void> {
  const key = `${name}:${subject.trim().toLowerCase()}`;
  if (sharedLimits()) {
    await getDb().prepare("UPDATE rate_limits SET count = GREATEST(count - 1, 0) WHERE key = ? AND reset_at > ?").run(key, Date.now());
    return;
  }
  const win = windows.get(key);
  if (win && win.resetAt > Date.now() && win.count > 0) win.count--;
}

/**
 * Returns a 429 to hand straight back, or null to continue:
 *   const limited = await rateLimit(req, "login");
 *   if (limited) return limited;
 *
 * `scope` further narrows the bucket (e.g. the email being tried), so one
 * noisy client cannot exhaust another's allowance.
 */
export async function rateLimit(
  req: NextRequest,
  name: PolicyName,
  scope?: string
): Promise<NextResponse | null> {
  const policy = POLICIES[name];
  const key = `${name}:${clientKey(req)}${scope ? `:${scope.toLowerCase()}` : ""}`;
  const result = sharedLimits() ? await checkSharedRateLimit(key, policy) : checkRateLimit(key, policy);
  if (result.allowed) return null;

  return NextResponse.json(
    { error: "Too many attempts. Please wait a moment and try again." },
    { status: 429, headers: { "Retry-After": String(result.retryAfter) } }
  );
}

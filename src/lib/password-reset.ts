import crypto from "crypto";
import { getDb } from "./db";
import { ensureBootstrapAdmin } from "./admin-auth";
import { hashPassword, sessionKey, verifyPassword } from "./auth";
import { keyedHash } from "./secrets";
import { baseUrl, drainOutbox, emailPlain } from "./outbox";
import { siteName } from "./site";
import { errorText, isLocale, translator, type ErrorCode, type Locale } from "./i18n";
import { linkIn } from "./link-locale";
import { safePath } from "./safe-path";
import { staffReaderLocale } from "./staff-locales";

/**
 * Forgotten passwords, for customers and for venue staff.
 *
 * Without this, every forgotten password is a message to whoever runs the
 * site. "Forgot password?" emails a link that sets a new one: it works once,
 * for 30 minutes, and only a keyed hash of it is stored, so a copy of the
 * database cannot be used to take an account over. Setting a new password
 * signs the account out everywhere else — whoever had it no longer does.
 *
 * Asking never says whether an address has an account, so the form cannot be
 * used to find out who is a customer, nor does how long it takes to answer:
 * the request is queued and worked through afterwards. An account may ask
 * three times an hour.
 *
 * Signed in, a password can be changed by giving the current one (or set,
 * for an account made with Google that has none); the account's other
 * sessions end.
 */

export type AccountKind = "user" | "admin";

export const RESET_MINUTES = 30;
export const RESETS_PER_HOUR = 3;
/** Seconds after a link was made before another is made for the same account: repeated clicks are one email (ADR 0073). */
export const AUTH_MAIL_COOLDOWN_SECONDS = 60;
export const MIN_PASSWORD = 8;

const TABLES: Record<AccountKind, { accounts: string; sessions: string; sessionColumn: string }> = {
  user: { accounts: "users", sessions: "sessions", sessionColumn: "user_id" },
  admin: { accounts: "admins", sessions: "admin_sessions", sessionColumn: "admin_id" },
};

const hashOf = (token: string) => keyedHash("password-reset", token);

/**
 * Email a link to set a new password, if the address has an account. Always
 * "ok", and the reply waits only on writing the request down: the same work
 * whether or not an account holds the address. Finding the account, making
 * the link and queuing its email happen after the reply
 * (`processResetRequests`), so how long it takes does not say either.
 */
export async function requestReset(kind: AccountKind, email: string, locale: Locale = "en", next?: string): Promise<{ ok: true }> {
  // As signing in does: on a fresh install the first owner exists from the start.
  if (kind === "admin") await ensureBootstrapAdmin();
  // A customer's page to go on to once the password is set: only ever a page on this site; staff go to the dashboard.
  const onTo = kind === "user" ? safePath(next, "") || null : null;
  await getDb()
    .prepare("INSERT INTO password_reset_requests (kind, email, locale, next) VALUES (?, ?, ?, ?)")
    .run(kind, email.trim().slice(0, 320), kind === "admin" ? "en" : locale, onTo);
  workThroughSoon();
  return { ok: true };
}

/** The requests this process is working through, one run after another. */
let working: Promise<void> = Promise.resolve();

/**
 * Work through the queued requests once the reply has gone, and send what
 * they queue. Started on a later turn of the event loop, so none of it runs
 * before the reply; whatever this misses, the scheduler picks up
 * (lib/notify.ts, tickOutbox).
 */
function workThroughSoon(): void {
  working = working
    .then(() => new Promise<void>((resolve) => setImmediate(resolve)))
    .then(() => processResetRequests())
    .then(() => drainOutbox())
    .then(
      () => undefined,
      () => undefined
    );
}

/** Wait for the requests this process has started working through. */
export async function settleResetRequests(): Promise<void> {
  await working;
}

/**
 * Work through queued requests: each is taken once (two servers at once take
 * different ones) and, where an account holds the address, a link is made and
 * its email queued, at most RESETS_PER_HOUR an hour. A request older than a
 * link's life is dropped unsent. Answers how many links were made.
 */
export async function processResetRequests(limit = 25): Promise<number> {
  const db = getDb();
  const taken = (await db
    .prepare(
      `DELETE FROM password_reset_requests WHERE id IN (
         SELECT id FROM password_reset_requests ORDER BY id LIMIT ? FOR UPDATE SKIP LOCKED)
       RETURNING id, kind, email, locale, next, created_at >= datetime('now', '-${RESET_MINUTES} minutes') AS fresh`
    )
    .all(limit)) as { id: number; kind: AccountKind; email: string; locale: string; next: string | null; fresh: boolean }[];
  let made = 0;
  for (const r of taken.sort((a, b) => a.id - b.id))
    if (r.fresh && (await sendResetLink(r.kind, r.email, isLocale(r.locale) ? r.locale : "en", r.next))) made++;
  return made;
}

/**
 * The work only a request for an account's address does: a link made and its email queued, unless the account asked a moment ago
 * or a link for it is still waiting to be sent.
 *
 * Asking is answered the same whatever happens here, so none of this says anything to the asker (docs/architecture/authentication.md):
 *  - **Three links an hour** (RESETS_PER_HOUR); a link lives 30 minutes, so at most three are open at once.
 *  - **A cooldown** (`AUTH_MAIL_COOLDOWN_SECONDS`) after a link was made, so repeated clicks make one email, not ten.
 *  - **A link whose email has not gone yet** (the provider is down, or it waits its turn) is reused: no second link, no second
 *    email; that one is sent as soon as it can be, while it is valid.
 * The check, the token and its email are one transaction under a lock on the account, so requests that arrive together make one.
 * The email is security mail (`auth_email`): held to its own allowance, not the day's limit for ordinary mail (ADR 0073); if that
 * allowance is used up it is written off with the reason, the owners are told, and the link it would have carried is void.
 */
async function sendResetLink(kind: AccountKind, email: string, locale: Locale, next: string | null = null): Promise<boolean> {
  const db = getDb();
  const t = TABLES[kind];
  const account = (await db.prepare(`SELECT id, name, email${kind === "admin" ? ", locale" : ""} FROM ${t.accounts} WHERE email = ?`).get(email.trim())) as
    | { id: number; name: string; email: string; locale?: string | null }
    | undefined;
  if (!account) return false;
  await db.prepare("DELETE FROM password_resets WHERE created_at < datetime('now', '-1 day')").run();
  return db.transaction(async (): Promise<boolean> => {
    await db.prepare("SELECT pg_advisory_xact_lock(hashtext(?))").get(`auth-mail:reset:${kind}:${account.id}`);
    const { n } = (await db
      .prepare("SELECT COUNT(*)::int AS n FROM password_resets WHERE kind = ? AND account_id = ? AND created_at > datetime('now', '-1 hour')")
      .get(kind, account.id)) as { n: number };
    if (n >= RESETS_PER_HOUR) return false;
    const open = (await db
      .prepare(
        `SELECT (r.created_at > datetime('now', '-${AUTH_MAIL_COOLDOWN_SECONDS} seconds')) AS cooling, COALESCE(m.status IN ('queued', 'failed'), false) AS waiting
           FROM password_resets r LEFT JOIN messages m ON m.id = r.message_id
          WHERE r.kind = ? AND r.account_id = ? AND r.used_at IS NULL AND r.expires_at > datetime('now')`
      )
      .all(kind, account.id)) as { cooling: boolean; waiting: boolean }[];
    if (open.some((r) => r.cooling || r.waiting)) return false;
    const token = crypto.randomBytes(24).toString("base64url");
    const made = (await db
      .prepare(
        `INSERT INTO password_resets (kind, account_id, token_hash, expires_at) VALUES (?, ?, ?, datetime('now', '+${RESET_MINUTES} minutes')) RETURNING id`
      )
      .get(kind, account.id, hashOf(token))) as { id: number };
    // A customer's is in the language they asked in; staff's in their own (else the install's first staff language),
    // whatever the browser that asked was reading. The link opens in the same (lib/link-locale.ts).
    const writeIn = kind === "admin" ? staffReaderLocale(account.locale) : locale;
    const tr = translator(writeIn);
    // A customer's page to go on to, checked again here and by the page (lib/safe-path.ts).
    const onTo = kind === "user" ? safePath(next, "") : "";
    const link = linkIn(`${baseUrl()}/reset-password?kind=${kind}&token=${token}${onTo ? `&next=${encodeURIComponent(onTo)}` : ""}`, writeIn);
    // Queued, so a mail server that is down delays the link rather than losing
    // it; not sent once the link has run out, and never sent again to another
    // address.
    const queued = await emailPlain({
      to: account.email,
      subject: tr("reset.emailSubject", { site: siteName() }),
      text: tr("reset.emailBody", { name: account.name.split(/\s+/)[0], link, minutes: RESET_MINUTES }),
      kind: "auth_email",
      expiresMinutes: RESET_MINUTES,
      locale: writeIn,
    });
    // Written off for the allowance: nobody has this link, so it is void and cannot be used from anywhere.
    if (queued.status === "abandoned") {
      await db.prepare("UPDATE password_resets SET used_at = datetime('now') WHERE id = ?").run(made.id);
      return false;
    }
    await db.prepare("UPDATE password_resets SET message_id = ? WHERE id = ?").run(queued.id, made.id);
    return true;
  })();
}

type Refusal = { ok: false; error: string; code: ErrorCode; vars?: Record<string, number> };
export type ResetResult = { ok: true; accountId: number } | Refusal;

const ENGLISH = translator("en");

function refuse(code: ErrorCode, vars?: Record<string, number>): Refusal {
  return { ok: false, error: errorText(ENGLISH, code, vars), code, ...(vars ? { vars } : {}) };
}

function weak(password: string): Refusal | null {
  if (password.length < MIN_PASSWORD || password.length > 200) return refuse("PASSWORD_WEAK", { n: MIN_PASSWORD });
  return null;
}

/** Set a new password with an emailed link, and sign the account out everywhere. */
export async function resetPassword(kind: AccountKind, token: string, password: string): Promise<ResetResult> {
  const bad = weak(password);
  if (bad) return bad;
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return refuse("RESET_INVALID");
  const db = getDb();
  const t = TABLES[kind];
  return db.transaction(async (): Promise<ResetResult> => {
    const claimed = (await db
      .prepare(
        `UPDATE password_resets SET used_at = datetime('now')
          WHERE kind = ? AND token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')
          RETURNING account_id`
      )
      .get(kind, hashOf(token))) as { account_id: number } | undefined;
    if (!claimed) return refuse("RESET_INVALID");
    const set = await db.prepare(`UPDATE ${t.accounts} SET password_hash = ? WHERE id = ?`).run(hashPassword(password), claimed.account_id);
    // The account was erased or removed since the link was sent: there is nobody to sign in, and no session to make.
    if (set.changes === 0) return refuse("RESET_INVALID");
    // The link went to the account's address, so whoever set this password holds it (lib/oauth.ts keeps it).
    if (kind === "user")
      await db.prepare("UPDATE users SET email_confirmed_at = COALESCE(email_confirmed_at, datetime('now')) WHERE id = ?").run(claimed.account_id);
    await db.prepare(`DELETE FROM ${t.sessions} WHERE ${t.sessionColumn} = ?`).run(claimed.account_id);
    if (kind === "admin") await endAssistants(claimed.account_id, "the password was reset");
    // Any other links still out for this account are void now too.
    await db
      .prepare("UPDATE password_resets SET used_at = datetime('now') WHERE kind = ? AND account_id = ? AND used_at IS NULL")
      .run(kind, claimed.account_id);
    return { ok: true, accountId: claimed.account_id };
  })();
}

/**
 * Change the password while signed in. The current one is needed, except by
 * an account that has none (made with Google). Every other session ends; the
 * one making the change stays signed in.
 */
export async function changePassword(
  kind: AccountKind,
  accountId: number,
  current: string,
  next: string,
  keepToken: string | null
): Promise<{ ok: true } | Refusal | { ok: false; error: string }> {
  const bad = weak(next);
  if (bad) return bad;
  const db = getDb();
  const t = TABLES[kind];
  const row = (await db.prepare(`SELECT password_hash FROM ${t.accounts} WHERE id = ?`).get(accountId)) as { password_hash: string } | undefined;
  if (!row) return { ok: false, error: "Not found." };
  if (row.password_hash !== "" && !verifyPassword(current, row.password_hash))
    return refuse("PASSWORD_WRONG");
  await db.prepare(`UPDATE ${t.accounts} SET password_hash = ? WHERE id = ?`).run(hashPassword(next), accountId);
  await db.prepare(`DELETE FROM ${t.sessions} WHERE ${t.sessionColumn} = ? AND token <> ?`).run(accountId, keepToken ? sessionKey(keepToken) : "");
  // A link emailed before the change must not set another password after it.
  await db.prepare("UPDATE password_resets SET used_at = datetime('now') WHERE kind = ? AND account_id = ? AND used_at IS NULL").run(kind, accountId);
  if (kind === "admin") await endAssistants(accountId, "the password was changed");
  return { ok: true };
}

/** AI assistants signed in as a staff account end with its other sessions (lib/mcp/oauth.ts). */
async function endAssistants(adminId: number, reason: string): Promise<void> {
  await getDb().prepare("UPDATE oauth_grants SET revoked_at = datetime('now'), revoked_reason = ? WHERE admin_id = ? AND revoked_at IS NULL").run(reason, adminId);
}

/** Whether the account has a password at all (one made with Google may not). */
export async function hasPassword(kind: AccountKind, accountId: number): Promise<boolean> {
  const row = (await getDb().prepare(`SELECT password_hash FROM ${TABLES[kind].accounts} WHERE id = ?`).get(accountId)) as
    | { password_hash: string }
    | undefined;
  return !!row && row.password_hash !== "";
}

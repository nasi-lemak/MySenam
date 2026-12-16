import crypto from "crypto";
import { getDb } from "./db";
import { baseUrl } from "./outbox";
import { customerNext, type SignInError } from "./safe-path";

/**
 * Signing in with Google, for customers.
 *
 * The OpenID Connect authorisation-code flow, with PKCE, a `state` to tie
 * the answer to the browser that asked, and a `nonce` to tie the ID token to
 * this request. The ID token comes straight from Google's token endpoint over
 * TLS, which is what lets its claims be trusted without checking its
 * signature against Google's keys (OpenID Connect Core, 3.1.3.7); its issuer,
 * audience, expiry and nonce are still checked.
 *
 * An account is found by Google's own id for the person, which never
 * changes. The first time, an existing account with the same email is joined
 * to it — only if Google says it has verified that email, or anybody could
 * make a Google account with somebody else's address and walk into theirs.
 * An address Google has not verified is refused whether or not an account
 * has it, in the same words, so the answer says nothing about accounts
 * (docs/architecture/security.md, no enumeration).
 * Joining an account clears its password and signs it out everywhere, since
 * that password may have been set by whoever registered the address, not its
 * owner — unless the address was proved first (`email_confirmed_at`: made by
 * the link emailed to it, or its password set by a reset link), in which case
 * the password is its owner's and stays.
 * Otherwise a new account is made, with no password and no phone number yet:
 * the number is asked for, and checked, before anything that needs it. Made
 * at the same moment by another route, the address's account is joined
 * instead.
 *
 * GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET turn it on; the address to give
 * Google as the redirect is `<MYSENAM_URL>/api/auth/google/callback`.
 */

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

export const OAUTH_COOKIE = "ms_oauth";
export const OAUTH_COOKIE_MINUTES = 10;

export function googleConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function googleRedirectUri(): string {
  return `${baseUrl()}/api/auth/google/callback`;
}

/**
 * Google sends people back to the one address registered with it, so the
 * button is offered only there — not on a venue's own storefront domain,
 * where the sign-in would land on another site's cookie.
 */
export function googleOfferedAt(host: string | null): boolean {
  if (!googleConfig() || !host) return false;
  try {
    return new URL(baseUrl()).host === host;
  } catch {
    return false;
  }
}

/** Only a path on this site: never somewhere else (lib/safe-path.ts, the one check every page uses). */
export function safeNext(next: string | null | undefined): string {
  return customerNext(next);
}

const b64url = (buf: Buffer) => buf.toString("base64url");

export interface PendingSignIn {
  state: string;
  verifier: string;
  nonce: string;
  next: string;
}

/** Where to send the browser, and what to remember until it comes back. */
export function startGoogle(next: string | null): { url: string; pending: PendingSignIn } | null {
  const config = googleConfig();
  if (!config) return null;
  const pending: PendingSignIn = {
    state: b64url(crypto.randomBytes(24)),
    verifier: b64url(crypto.randomBytes(48)),
    nonce: b64url(crypto.randomBytes(24)),
    next: safeNext(next),
  };
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: b64url(crypto.createHash("sha256").update(pending.verifier).digest()),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.toString(), pending };
}

export function encodePending(p: PendingSignIn): string {
  return Buffer.from(JSON.stringify(p)).toString("base64url");
}

export function decodePending(raw: string | undefined): PendingSignIn | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<PendingSignIn>;
    if (typeof p.state !== "string" || typeof p.verifier !== "string" || typeof p.nonce !== "string") return null;
    return { state: p.state, verifier: p.verifier, nonce: p.nonce, next: safeNext(p.next) };
  } catch {
    return null;
  }
}

/** Refused: in words, and as the code the sign-in page shows it by (`?error=`, lib/safe-path.ts). */
export type SignInResult = { ok: true; userId: number; created: boolean } | { ok: false; error: string; code: SignInError };

/** Google has sent the browser back with a code: turn it into an account. */
export async function finishGoogle(
  query: { code: string | null; state: string | null; error: string | null },
  pending: PendingSignIn | null
): Promise<SignInResult> {
  const config = googleConfig();
  if (!config) return { ok: false, error: "Signing in with Google is not set up here.", code: "unavailable" };
  if (query.error) return { ok: false, error: "Google sign-in was cancelled.", code: "cancelled" };
  if (!pending || !query.state || query.state.length !== pending.state.length ||
      !crypto.timingSafeEqual(Buffer.from(query.state), Buffer.from(pending.state)))
    return { ok: false, error: "That sign-in did not start here, or took too long. Try again.", code: "expired" };
  if (!query.code) return { ok: false, error: "Google sent no answer. Try again.", code: "google" };

  let tokens: { id_token?: string };
  try {
    const res = await fetch(TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: query.code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: googleRedirectUri(),
        grant_type: "authorization_code",
        code_verifier: pending.verifier,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ok: false, error: "Google did not accept the sign-in. Try again.", code: "google" };
    tokens = (await res.json()) as { id_token?: string };
  } catch {
    return { ok: false, error: "Google could not be reached. Try again.", code: "google" };
  }
  const claims = readIdToken(tokens.id_token);
  if (!claims) return { ok: false, error: "Google's answer could not be read. Try again.", code: "google" };
  if (!ISSUERS.includes(claims.iss) || claims.aud !== config.clientId || claims.exp * 1000 < Date.now() || claims.nonce !== pending.nonce)
    return { ok: false, error: "Google's answer was not for this sign-in. Try again.", code: "google" };
  if (!claims.email) return { ok: false, error: "Google did not share an email address.", code: "noemail" };
  return signInWithIdentity({
    provider: "google",
    subject: claims.sub,
    email: claims.email,
    emailVerified: claims.email_verified === true || claims.email_verified === "true",
    name: claims.name,
  });
}

interface IdClaims {
  iss: string;
  aud: string;
  sub: string;
  exp: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
}

function readIdToken(token: string | undefined): IdClaims | null {
  const payload = token?.split(".")[1];
  if (!payload) return null;
  try {
    const c = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<IdClaims>;
    if (typeof c.iss !== "string" || typeof c.aud !== "string" || typeof c.sub !== "string" || typeof c.exp !== "number") return null;
    return c as IdClaims;
  } catch {
    return null;
  }
}

/** The account for this person at this provider: found, joined by a verified email, or made. */
export async function signInWithIdentity(who: {
  provider: "google" | "apple";
  subject: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}): Promise<SignInResult> {
  const db = getDb();
  const known = (await db
    .prepare("SELECT user_id FROM user_identities WHERE provider = ? AND subject = ?")
    .get(who.provider, who.subject)) as { user_id: number } | undefined;
  if (known) return { ok: true, userId: known.user_id, created: false };

  // Not verified by Google: refused whether an account has the address or not, in the same words.
  if (!who.emailVerified)
    return { ok: false, error: "Google has not confirmed this email address. Sign up or sign in with your email address instead.", code: "unverified" };
  const email = who.email.trim();
  const name = (who.name?.trim() || email.split("@")[0]).slice(0, 100);
  // No password, so none can match; no phone yet, so one is asked for before booking. Losing a race for
  // the address to a sign-up link or another Google sign-in makes nothing, and that account is joined.
  const made = (await db
    .prepare(
      `INSERT INTO users (name, email, phone, password_hash, email_confirmed_at) VALUES (?, ?, '', '', datetime('now'))
       ON CONFLICT (email) DO NOTHING RETURNING id`
    )
    .get(name, email)) as { id: number } | undefined;
  let userId: number;
  let created = false;
  if (made) {
    userId = made.id;
    created = true;
  } else {
    const existing = (await db.prepare("SELECT id, password_hash, email_confirmed_at FROM users WHERE email = ?").get(email)) as {
      id: number;
      password_hash: string;
      email_confirmed_at: string | null;
    };
    userId = existing.id;
    // Unless the address was proved before, nothing showed that whoever set this account's password owns it;
    // Google just has. So somebody who signed up with it first, to be let in later, is shut out: the password
    // goes, and every session with it. The owner signs in with Google, or sets a password by the reset email.
    if (existing.password_hash && !existing.email_confirmed_at) {
      await db.prepare("UPDATE users SET password_hash = '' WHERE id = ?").run(userId);
      await db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
    }
    await db.prepare("UPDATE users SET email_confirmed_at = COALESCE(email_confirmed_at, datetime('now')) WHERE id = ?").run(userId);
  }
  await db
    .prepare("INSERT INTO user_identities (provider, subject, user_id, email) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
    .run(who.provider, who.subject, userId, email);
  return { ok: true, userId, created };
}

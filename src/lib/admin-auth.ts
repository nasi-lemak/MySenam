import crypto from "crypto";
import { AsyncLocalStorage } from "async_hooks";
import { hasTwoFactor, twoFactorRequired } from "./two-factor";
import { NextRequest, NextResponse } from "next/server";
import { getDb, withTransaction } from "./db";
import { hashPassword, sessionExpiry, sessionKey, verifyPassword } from "./auth";
import { deskRefusal, type StaffRole } from "./roles";
import { chosenStaffLocale, type StaffLocale } from "./staff-locales";

export const ADMIN_SESSION_COOKIE = "ms_admin";
const SESSION_DAYS = 7;

/**
 * Somebody who signs in to the dashboard, and what they may manage:
 *
 *   - branch staff: one branch, or several branches of one business, with a role at each (`heldBranches`, ADR 0092);
 *   - a business manager: every branch of one business (businessId);
 *   - the platform owner: everything (neither).
 *
 * What a request may do is read from this record as it is narrowed for the request: a session of an account that holds
 * several branches works at the one it chose (`atBranch`), so `venueIds` is that branch alone and `role` the role held
 * there. Every check of reach (`canAccessVenue`, `denyVenue`) and role (`requireAdmin`'s `MANAGER_ONLY`, `roleAt`) reads
 * those two, never a role of the account as a whole.
 */
export interface Admin {
  id: number;
  name: string;
  email: string;
  /**
   * Branch staff: the branch this request works at (the one the session chose), or, for the account itself, its home
   * branch (`admins.venue_id`). Null for business managers and platform owners.
   */
  venueId: number | null;
  /** The business a manager runs, every branch of it. */
  businessId: number | null;
  businessName: string | null;
  /** The venues this admin may manage; null for the platform owner, who may manage all. */
  venueIds: number[] | null;
  /**
   * Branch staff: their role at `venueId`, a manager or front desk (lib/roles.ts). For an account holding several
   * branches read as a whole (no branch chosen), the lowest of its roles, so it is never more than it holds anywhere.
   * Everybody else manages.
   */
  role: StaffRole;
  /**
   * A branch account's branches, each with its role there (`admin_branches`): what it holds, for choosing one and for
   * two-factor (its highest role). Never what it reaches, which is `venueIds`. Null for business managers and owners.
   */
  heldBranches: HeldBranch[] | null;
  /**
   * The language they chose for the dashboard and for what MySenam sends them
   * (a password reset, a two-factor notice); null for none chosen, when
   * messages go in the install's first staff language (lib/staff-locales.ts
   * `staffReaderLocale`).
   */
  locale: StaffLocale | null;
}

/** A branch an account works at and its role there. */
export interface HeldBranch {
  venueId: number;
  role: StaffRole;
}

interface AdminRow {
  id: number;
  name: string;
  email: string;
  venue_id: number | null;
  business_id: number | null;
  business_name: string | null;
  password_hash: string;
  role?: StaffRole;
  locale?: string | null;
}

/** Columns every admin read takes, with the business's name. */
const ADMIN_COLUMNS = `a.id, a.name, a.email, a.venue_id, a.business_id, b.name AS business_name, a.role, a.locale`;
const ADMIN_FROM = `admins a LEFT JOIN businesses b ON b.id = a.business_id`;

/** Rows to admins, with the venues each may manage and the branches each holds, in two more queries at most. */
async function toAdmins(rows: AdminRow[]): Promise<Admin[]> {
  const db = getDb();
  const businesses = [...new Set(rows.map((r) => r.business_id).filter((id): id is number => id !== null))];
  const branches = new Map<number, number[]>();
  if (businesses.length > 0) {
    const venues = (await db
      .prepare(`SELECT id, business_id FROM venues WHERE business_id IN (${businesses.map(() => "?").join(",")}) ORDER BY id`)
      .all(...businesses)) as { id: number; business_id: number }[];
    for (const v of venues) branches.set(v.business_id, [...(branches.get(v.business_id) ?? []), v.id]);
  }
  // A branch account's branches: its home first. Only its home, or a branch of the same business as its home, counts,
  // whatever the table holds (migration 0383 refuses anything else as well).
  const staff = rows.filter((r) => r.venue_id !== null && r.business_id === null).map((r) => r.id);
  const held = new Map<number, HeldBranch[]>();
  if (staff.length > 0) {
    const found = (await db
      .prepare(
        `SELECT ab.admin_id, ab.venue_id, ab.role FROM admin_branches ab
           JOIN admins a ON a.id = ab.admin_id
           JOIN venues v ON v.id = ab.venue_id
           JOIN venues h ON h.id = a.venue_id
          WHERE ab.admin_id IN (${staff.map(() => "?").join(",")}) AND a.business_id IS NULL
            AND (ab.venue_id = a.venue_id OR (v.business_id IS NOT NULL AND v.business_id = h.business_id))
          ORDER BY ab.admin_id, ab.venue_id <> a.venue_id, ab.venue_id`
      )
      .all(...staff)) as { admin_id: number; venue_id: number; role: string }[];
    for (const b of found)
      held.set(b.admin_id, [...(held.get(b.admin_id) ?? []), { venueId: b.venue_id, role: b.role === "desk" ? "desk" : "manager" }]);
  }
  return rows.map((r) => {
    const own = r.venue_id !== null && r.business_id === null ? (held.get(r.id) ?? []) : null;
    return {
      id: r.id,
      name: r.name,
      email: r.email,
      venueId: r.venue_id,
      businessId: r.business_id,
      businessName: r.business_name,
      venueIds: r.business_id !== null ? (branches.get(r.business_id) ?? []) : own !== null ? own.map((b) => b.venueId) : null,
      // A branch account holding nothing (it cannot: the home branch's row is kept with it) reaches nothing, as front desk.
      role: own === null ? "manager" : own.length > 0 && own.every((b) => b.role === "manager") ? "manager" : "desk",
      heldBranches: own,
      locale: chosenStaffLocale(r.locale),
    };
  });
}

async function toAdmin(r: AdminRow): Promise<Admin> {
  return (await toAdmins([r]))[0];
}

/** The password this project ships with: refused in production (`adminPasswordProblem`). */
export const DEFAULT_ADMIN_PASSWORD = "mysenam-admin";
/** Shorter than this, an owner's password is refused in production. */
export const MIN_OWNER_PASSWORD = 12;

const production = () => process.env.NODE_ENV === "production";

/** What is wrong with ADMIN_PASSWORD for a production install, or null. */
export function adminPasswordProblem(password = process.env.ADMIN_PASSWORD): string | null {
  if (!password) return "ADMIN_PASSWORD is not set.";
  if (password === DEFAULT_ADMIN_PASSWORD) return "ADMIN_PASSWORD is still the published default.";
  if (password.length < MIN_OWNER_PASSWORD) return `ADMIN_PASSWORD is shorter than ${MIN_OWNER_PASSWORD} characters.`;
  return null;
}

/**
 * Create the first platform owner if none exists, so a fresh install is
 * reachable. Credentials come from ADMIN_EMAIL / ADMIN_PASSWORD.
 *
 * An owner, not any account: on a marketplace a business can sign itself up
 * before the owner has ever signed in, and its manager must not count as the
 * install already having somebody in charge.
 *
 * In production no owner is made with the published default password, or
 * none: the install stays locked until ADMIN_PASSWORD is set, rather than
 * open to anybody who has read this project.
 */
export async function ensureBootstrapAdmin(): Promise<void> {
  const db = getDb();
  const existing = (await db
    .prepare("SELECT COUNT(*) AS n FROM admins WHERE venue_id IS NULL AND business_id IS NULL")
    .get()) as { n: number };
  if (existing.n > 0) return;
  if (production()) {
    const problem = adminPasswordProblem();
    if (problem) {
      console.error(`[mysenam] No owner account was made: ${problem} Set it and restart.`);
      return;
    }
  }

  await db.prepare(
    "INSERT INTO admins (name, email, password_hash, venue_id) VALUES (?, ?, ?, NULL)"
  ).run(
    "Platform Owner",
    process.env.ADMIN_EMAIL || "admin@mysenam.my",
    hashPassword(process.env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD)
  );
}

/**
 * An owner still on the published default, on an install now given a proper
 * ADMIN_PASSWORD: the password becomes that one. How an install made before
 * the default was refused gets its owner back (set it, restart). Production
 * only; returns how many accounts changed.
 */
export async function replaceDefaultOwnerPasswords(): Promise<number> {
  if (!production() || adminPasswordProblem()) return 0;
  const db = getDb();
  const owners = (await db
    .prepare("SELECT id, password_hash FROM admins WHERE venue_id IS NULL AND business_id IS NULL")
    .all()) as { id: number; password_hash: string }[];
  let changed = 0;
  for (const o of owners) {
    if (!verifyPassword(DEFAULT_ADMIN_PASSWORD, o.password_hash)) continue;
    await db.prepare("UPDATE admins SET password_hash = ? WHERE id = ?").run(hashPassword(process.env.ADMIN_PASSWORD!), o.id);
    await db.prepare("DELETE FROM admin_sessions WHERE admin_id = ?").run(o.id);
    changed++;
  }
  return changed;
}

export async function authenticateAdmin(email: string, password: string): Promise<Admin | null> {
  await ensureBootstrapAdmin();
  const row = await getDb()
    .prepare(`SELECT ${ADMIN_COLUMNS}, a.password_hash FROM ${ADMIN_FROM} WHERE a.email = ?`)
    .get(email.trim()) as AdminRow | undefined;
  // Hashed whether or not a staff account has the address, as a customer's sign-in is (lib/auth.ts, verifyPassword).
  if (!verifyPassword(password, row?.password_hash ?? "") || !row) return null;
  // The published default opens nothing in production, whoever still has it.
  if (production() && password === DEFAULT_ADMIN_PASSWORD) return null;
  return await toAdmin(row);
}

export async function getAdminById(id: number): Promise<Admin | null> {
  const row = (await getDb().prepare(`SELECT ${ADMIN_COLUMNS} FROM ${ADMIN_FROM} WHERE a.id = ?`).get(id)) as AdminRow | undefined;
  return row ? await toAdmin(row) : null;
}

export async function createAdminSession(adminId: number): Promise<{ token: string; expiresAt: Date }> {
  const db = getDb();
  await db.prepare("DELETE FROM admin_sessions WHERE expires_at < datetime('now')").run();
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000);
  await db.prepare("INSERT INTO admin_sessions (token, admin_id, expires_at) VALUES (?, ?, ?)").run(
    sessionKey(token),
    adminId,
    sessionExpiry(expiresAt)
  );
  await markSeen(adminId);
  return { token, expiresAt };
}

export async function destroyAdminSession(token: string): Promise<void> {
  await getDb().prepare("DELETE FROM admin_sessions WHERE token = ?").run(sessionKey(token));
}

/**
 * The member of staff a session is, as they are now: an account holding several branches works at the branch the
 * session chose (`chooseBranch`), read against its branches as they are at this request, so a branch taken away from
 * the account is out of reach at the next request. Not chosen yet (or the chosen branch is no longer theirs), it is the
 * account read as a whole, which `requireAdmin` turns away from everything but signing in and choosing.
 */
export async function getAdminByToken(token: string): Promise<Admin | null> {
  const row = await getDb()
    .prepare(`
      SELECT ${ADMIN_COLUMNS}, s.branch_venue_id FROM admin_sessions s
      JOIN ${ADMIN_FROM} ON a.id = s.admin_id
      WHERE s.token = ? AND s.expires_at >= datetime('now')
    `)
    .get(sessionKey(token)) as (AdminRow & { branch_venue_id: number | null }) | undefined;
  if (!row) return null;
  const admin = await toAdmin(row);
  if (row.branch_venue_id === null || (admin.heldBranches?.length ?? 0) < 2) return admin;
  return atBranch(admin, row.branch_venue_id) ?? admin;
}

/**
 * The role this member of staff holds at a venue, or null where they do not reach it. The one answer to "what may they
 * do there": a branch account's role at that branch (ADR 0092), a manager for a business manager at their business's
 * branches and for the platform owner anywhere; a record narrowed to one branch (`atBranch`) reaches that branch only.
 */
export function roleAt(admin: Admin, venueId: number): StaffRole | null {
  if (!canAccessVenue(admin, venueId)) return null;
  if (admin.heldBranches === null) return admin.role;
  return admin.heldBranches.find((b) => b.venueId === venueId)?.role ?? null;
}

/**
 * This member of staff working at one venue only, with the role they hold there: what a session that chose a branch
 * acts as, and an AI assistant connected to one venue (lib/mcp/oauth.ts). Null where they do not reach it. The platform
 * owner narrowed so acts as a manager of that venue, not as the owner of every one.
 */
export function atBranch(admin: Admin, venueId: number): Admin | null {
  const role = roleAt(admin, venueId);
  if (role === null) return null;
  return { ...admin, venueId: admin.businessId === null ? venueId : admin.venueId, venueIds: [venueId], role };
}

/** An account holding several branches whose session has not chosen one: it may only sign in, out, and choose. */
export function needsBranchChoice(admin: Admin): boolean {
  return (admin.heldBranches?.length ?? 0) > 1 && (admin.venueIds?.length ?? 0) > 1;
}

/**
 * Choose the branch a session works at, from the account's branches as they are now; null where it is not one of them.
 * Kept for the session (`admin_sessions.branch_venue_id`) and read again on every request.
 */
export async function chooseBranch(token: string, venueId: number): Promise<Admin | null> {
  const signedIn = await getAdminByToken(token);
  const account = signedIn ? await getAdminById(signedIn.id) : null;
  if (!account?.heldBranches?.some((b) => b.venueId === venueId)) return null;
  await getDb().prepare("UPDATE admin_sessions SET branch_venue_id = ? WHERE token = ?").run(venueId, sessionKey(token));
  return await getAdminByToken(token);
}

/**
 * A member of staff acting through an AI assistant they signed in from
 * (lib/mcp/oauth.ts, ADR 0030): while the MCP server runs one of the
 * dashboard's own route handlers for them (lib/mcp/config-tools.ts), that
 * handler's `requireAdmin` finds them here, as their staff record is now,
 * narrowed to the one venue they allowed and named as acting through the
 * assistant, so the route's own checks, refusals and log entries apply
 * unchanged. Set only by the MCP server after it has checked the token; the
 * request it hands the route carries no cookie.
 */
const delegated = new AsyncLocalStorage<Admin>();

/** Run `work` with `admin` as the signed-in member of staff, for the route handlers it calls. */
export function asDelegate<T>(admin: Admin, work: () => Promise<T>): Promise<T> {
  return delegated.run(admin, work);
}

export async function getSessionAdmin(req: NextRequest): Promise<Admin | null> {
  const acting = delegated.getStore();
  if (acting) return acting;
  const token = req.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  if (!token) return null;
  const admin = await getAdminByToken(token);
  if (admin) await markSeen(admin.id);
  return admin;
}

/**
 * Note that somebody is still using their account — at most once a day, so
 * it is not a write on every request. A draft nobody comes back to is
 * cleared away by it (lib/drafts.ts).
 */
async function markSeen(adminId: number): Promise<void> {
  await getDb()
    .prepare(
      `UPDATE admins SET last_seen_at = datetime('now')
        WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < datetime('now', '-1 day'))`
    )
    .run(adminId);
}

/** Where the install requires two-factor authentication (MYSENAM_STAFF_2FA), whether this account still has to set it up. */
async function twoFactorPending(admin: Admin): Promise<boolean> {
  return twoFactorRequired(admin) && !(await hasTwoFactor(admin.id));
}

const TWO_FACTOR_FIRST = { error: "Set up two-factor authentication for this account first.", code: "TWO_FACTOR_REQUIRED" } as const;
const BRANCH_FIRST = { error: "Choose which branch you are working at first.", code: "BRANCH_REQUIRED" } as const;

/**
 * The staff member a request acts as outside the admin routes: the counter
 * booking or enrolling somebody, staff-only rooms and prices, a preview of a
 * venue not yet open. The same gate as `requireAdmin`: an account the install
 * requires two-factor authentication of acts as staff only once it has set it up;
 * until then it is nobody's staff here, as if signed out.
 */
export async function getActingStaff(req: NextRequest): Promise<Admin | null> {
  const admin = await getSessionAdmin(req);
  return admin && !(await twoFactorPending(admin)) ? admin : null;
}

/** `getActingStaff` for a page, from its session token. */
export async function getActingStaffByToken(token: string): Promise<Admin | null> {
  const admin = await getAdminByToken(token);
  return admin && !(await twoFactorPending(admin)) ? admin : null;
}

/**
 * Where a request asks for something only staff may do and is signed in as
 * staff held back by two-factor authentication: the refusal that says so, rather
 * than the one a customer would get. Null otherwise.
 */
export async function twoFactorRefusal(req: NextRequest): Promise<NextResponse | null> {
  const admin = await getSessionAdmin(req);
  return admin && (await twoFactorPending(admin)) ? NextResponse.json(TWO_FACTOR_FIRST, { status: 403 }) : null;
}

/**
 * Resolve the signed-in admin, or a 401 response to return directly:
 *   const admin = requireAdmin(req);
 *   if (admin instanceof NextResponse) return admin;
 */
export async function requireAdmin(req: NextRequest): Promise<Admin | NextResponse> {
  const admin = await getSessionAdmin(req);
  if (!admin) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  // Where the install requires two-factor authentication, an account without it may
  // only set it up (the routes under /api/admin/auth) until it has.
  const own = req.nextUrl.pathname.startsWith("/api/admin/auth/");
  if (!own && (await twoFactorPending(admin))) return NextResponse.json(TWO_FACTOR_FIRST, { status: 403 });
  // An account holding several branches works at the one its session chose, with the role it holds there (ADR 0092);
  // until it has chosen, it may only choose (POST /api/admin/auth/branch).
  if (!own && needsBranchChoice(admin)) return NextResponse.json(BRANCH_FIRST, { status: 409 });
  // Front desk is turned away from what only a manager does, here, for every route: the role at the branch worked at.
  return deskRefusal(admin.role, req.method, req.nextUrl.pathname) ?? admin;
}

export function isOwner(admin: Pick<Admin, "venueId" | "businessId">): boolean {
  return admin.venueId === null && admin.businessId === null;
}

/** Runs a business: every branch of it, and its staff. */
export function isManager(admin: Pick<Admin, "businessId">): boolean {
  return admin.businessId !== null;
}

export function canAccessVenue(admin: Admin, venueId: number): boolean {
  return isOwner(admin) || (admin.venueIds ?? []).includes(venueId);
}

/** 403 response when this admin may not touch `venueId`, else null. */
export function denyVenue(admin: Admin, venueId: number): NextResponse | null {
  if (canAccessVenue(admin, venueId)) return null;
  return NextResponse.json({ error: "You do not manage that venue." }, { status: 403 });
}

/**
 * For a booking found by its code or its id: 404, the same answer as for one
 * that does not exist, when it is another venue's, so a code or id sent at
 * one venue never confirms a booking at another; else null.
 */
export function denyBookingVenue(admin: Admin, venueId: number): NextResponse | null {
  if (canAccessVenue(admin, venueId)) return null;
  return NextResponse.json({ error: "Booking not found." }, { status: 404 });
}

export function requireOwner(admin: Admin): NextResponse | null {
  if (isOwner(admin)) return null;
  return NextResponse.json({ error: "Only the platform owner can do that." }, { status: 403 });
}

export type CreateAdminResult = { ok: true; admin: Admin } | { ok: false; error: string };

export async function createAdmin(input: {
  name: string;
  email: string;
  password: string;
  /** Branch staff at this venue. */
  venueId: number | null;
  /** A manager of this whole business. Neither: another platform owner. */
  businessId?: number | null;
  /** Branch staff only: a manager (the default), or front desk. */
  role?: StaffRole;
  /** Their language, where whoever makes the account knows it: one of the staff languages; anything else is none chosen. */
  locale?: unknown;
}): Promise<CreateAdminResult> {
  return withTransaction(async () => {
    const db = getDb();
    const clash = await db.prepare("SELECT id FROM admins WHERE email = ?").get(input.email.trim());
    if (clash) return { ok: false, error: "An admin with this email already exists." };

    const info = await db
      .prepare("INSERT INTO admins (name, email, password_hash, venue_id, business_id, role, locale) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(
        input.name.trim(),
        input.email.trim(),
        hashPassword(input.password),
        input.venueId,
        input.venueId === null ? (input.businessId ?? null) : null,
        input.venueId !== null && input.role === "desk" ? "desk" : "manager",
        chosenStaffLocale(input.locale)
      );
    const row = await db
      .prepare(`SELECT ${ADMIN_COLUMNS} FROM ${ADMIN_FROM} WHERE a.id = ?`)
      .get(info.lastInsertRowid) as AdminRow;
    return { ok: true, admin: await toAdmin(row) };
  });
}

/**
 * Make a member of branch staff a manager or front desk at one of their branches (their home branch where none is
 * named): the home branch's role is `admins.role` (its row follows it, migration 0383), another branch's is its row.
 */
export async function setStaffRole(adminId: number, role: StaffRole, venueId: number | null = null): Promise<void> {
  const db = getDb();
  const home = (await db.prepare("SELECT venue_id FROM admins WHERE id = ? AND venue_id IS NOT NULL").get(adminId)) as { venue_id: number } | undefined;
  if (!home) return;
  if (venueId === null || venueId === home.venue_id) await db.prepare("UPDATE admins SET role = ? WHERE id = ?").run(role, adminId);
  else await db.prepare("UPDATE admin_branches SET role = ? WHERE admin_id = ? AND venue_id = ?").run(role, adminId, venueId);
}

/**
 * A member of staff's own language, which they choose with the dashboard's
 * language switch: one of the staff languages this install offers, or null
 * (or "") for none chosen. Refused for anything else.
 */
export async function setAdminLocale(adminId: number, raw: unknown): Promise<{ ok: true; locale: StaffLocale | null } | { ok: false; error: string }> {
  const locale = chosenStaffLocale(raw);
  if (locale === null && raw !== null && raw !== "") return { ok: false, error: "The dashboard is not offered in that language." };
  await getDb().prepare("UPDATE admins SET locale = ? WHERE id = ?").run(locale, adminId);
  return { ok: true, locale };
}

/** Platform owners first, then business managers, then branch staff. */
export async function listAdmins(): Promise<Admin[]> {
  const rows = await getDb()
    .prepare(
      `SELECT ${ADMIN_COLUMNS} FROM ${ADMIN_FROM}
        ORDER BY a.business_id IS NOT NULL OR a.venue_id IS NOT NULL, a.venue_id IS NOT NULL, a.id`
    )
    .all() as AdminRow[];
  return await toAdmins(rows);
}

/** The accounts that work at this admin's venues: what a business manager sees and manages. */
export async function listAdminsFor(admin: Admin): Promise<Admin[]> {
  if (isOwner(admin)) return await listAdmins();
  const venues = admin.venueIds ?? [];
  // Branch staff who hold any of these venues, at whichever of their branches it is.
  return (await listAdmins()).filter(
    (a) =>
      (admin.businessId !== null && a.businessId === admin.businessId) ||
      (a.heldBranches ?? []).some((b) => venues.includes(b.venueId))
  );
}

export async function deleteAdmin(id: number): Promise<{ ok: boolean; error?: string }> {
  return withTransaction(async () => {
    const db = getDb();
    const row = await db.prepare("SELECT venue_id, business_id FROM admins WHERE id = ?").get(id) as
      | { venue_id: number | null; business_id: number | null }
      | undefined;
    if (!row) return { ok: false, error: "Admin not found." };
    if (row.venue_id === null && row.business_id === null) {
      const owners = await db
        .prepare("SELECT COUNT(*) AS n FROM admins WHERE venue_id IS NULL AND business_id IS NULL")
        .get() as { n: number };
      if (owners.n <= 1) return { ok: false, error: "Cannot remove the last platform owner." };
    }
    if (row.business_id !== null) {
      const managers = await db
        .prepare("SELECT COUNT(*) AS n FROM admins WHERE business_id = ?")
        .get(row.business_id) as { n: number };
      if (managers.n <= 1) return { ok: false, error: "A business needs at least one manager." };
    }
    await db.prepare("DELETE FROM admins WHERE id = ?").run(id);
    return { ok: true };
  });
}

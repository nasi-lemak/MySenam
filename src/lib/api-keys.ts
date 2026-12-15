import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "./db";
import type { Admin } from "./admin-auth";
import { OWNER_CURRENT, mayHoldCredentialAt, type Ownership } from "./credential-owners";
import { rateLimit } from "./rate-limit";
import { roundMoney } from "./region";
import type { Booking } from "./types";

/**
 * Keys for the public API (`/api/v1`), each for one venue: its booking
 * screen, its own website, its accounting or door system.
 *
 * A key is shown once, when a manager makes it, and only its SHA-256 is
 * kept, so a copy of the database gives nobody the key. `read` keys see the
 * venue, its availability and its bookings (customers' names and numbers
 * included, as its staff see them); `write` keys can also book and cancel.
 * A key is revoked at once and for good.
 *
 * A key is a person's or the venue's (lib/credential-owners.ts, ADR 0064): a person's works only while its owner is still a manager of the
 * venue, checked on every request, so removing or demoting them ends it at once; the venue's keeps working when whoever made it leaves.
 * While its venue (or its whole business) is suspended, a key may read but not write: nothing new is sold through it.
 *
 * **A gateway's own keys** (ADR 0106, migration 0463, lib/venue-gateways.ts): a venue's gateway holds one key for each capability it
 * needs, never more: reading occupancy for the courts approved for it (`occupancy` with its courts), reporting its health
 * (`health`, which reads nothing) and authorising entry at its one door (`entry` bound to that door). Each is hashed, rotated
 * and revoked on its own; decommissioning the gateway revokes them all. A gateway's occupancy key reaches only the routes that
 * can keep to its courts (`apiCaller`'s `courtScoped`), and with none of its courts left it reads nothing, never the venue. The
 * venue-wide occupancy and entry keys made before keep working and are listed as broad (`broad`), for a manager to replace.
 */

export const MAX_KEYS = 10;
/**
 * What a key may do: see availability and the venue only; also what occupies each court and when, with no personal data at all
 * (`occupancy`: a lights controller's; its bookings are courts, times and states, never who); also read bookings; also book and
 * cancel. `entry` stands apart: a key for a venue's own door, turnstile or gate, which can call the entry endpoints
 * (`/api/v1/entry/*`, lib/entry-devices.ts) and nothing else, and no other key can call them (ADR 0090).
 */
export type ApiScope = "availability" | "occupancy" | "read" | "write" | "entry" | "health";
/** The ladder of the reading and writing scopes; an entry key and a gateway's health key are on no rung of it. */
const RANK: Record<ApiScope, number> = { availability: 0, occupancy: 1, read: 2, write: 3, entry: -1, health: -1 };
/** The letter a key's secret carries after `ms_`, so a key says what it is for. */
const LETTER: Record<ApiScope, string> = { availability: "a", occupancy: "o", read: "r", write: "w", entry: "e", health: "h" };
/** Whether a key of this scope sees customers' names, numbers and emails (an occupancy key never does). */
export const seesPersonalData = (scope: ApiScope): boolean => RANK[scope] >= RANK.read;

export interface ApiKey {
  id: number;
  name: string;
  prefix: string;
  scope: ApiScope;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  /** Whose it is: a person's stops when they stop managing the venue; the venue's does not. */
  ownership: Ownership;
  /** The person who owns it (a person's key), by name; null for the venue's, or an owner whose account is gone. */
  ownerName: string | null;
  ownerId: number | null;
  /** Who made it, by name, where that is still known. */
  madeBy: string | null;
  /** Why it stopped, where the system stopped it (its owner left); null for one revoked by hand or still working. */
  revokedReason: string | null;
  /** A person's key whose owner no longer has the authority for it: it does not work, whether or not it was marked. */
  ownerLost: boolean;
  /** Rotated: the key it replaced, by its first characters, still works until `oldKeyUntil` (UTC); both null otherwise. */
  oldPrefix: string | null;
  oldKeyUntil: string | null;
  /** A test key (a write key only): what it books is a test booking, never messaged and left out of the venue's figures (migration 0380). */
  test: boolean;
  /** An entry key bound to one door (migration 0460): the court or resource it answers for, whatever a request names; null answers venue-wide. */
  entryCourtId: number | null;
  /** The gateway it is one of the credentials of (migration 0463); null for a key of the venue's own. */
  gatewayId: number | null;
  /** A gateway's occupancy key: the courts it reads, and no other; empty for every other key. */
  courtIds: number[];
  /**
   * Reaches more than one device needs (ADR 0106): an occupancy key not a gateway's (it reads every court), or an entry key for
   * any door. It keeps working; the screens say to replace it with a gateway's own keys.
   */
  broad: boolean;
}

const hash = (key: string) => crypto.createHash("sha256").update(key, "utf8").digest("hex");

interface Row {
  id: number;
  venue_id: number;
  name: string;
  prefix: string;
  scope: ApiScope;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  ownership?: Ownership;
  owner_admin_id?: number | null;
  owner_name?: string | null;
  made_by?: string | null;
  revoked_reason?: string | null;
  owner_lost?: boolean;
  old_prefix?: string | null;
  old_until_live?: string | null;
  test?: boolean;
  entry_court_id?: number | null;
  gateway_id?: number | null;
}

const toKey = (r: Row, courts: number[] = []): ApiKey => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  scope: r.scope,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
  ownership: r.ownership ?? "venue",
  ownerName: r.owner_name ?? null,
  ownerId: r.owner_admin_id ?? null,
  madeBy: r.made_by ?? null,
  revokedReason: r.revoked_reason ?? null,
  ownerLost: r.owner_lost === true,
  oldPrefix: r.old_until_live ? (r.old_prefix ?? null) : null,
  oldKeyUntil: r.old_until_live ?? null,
  test: r.test === true,
  entryCourtId: r.entry_court_id ?? null,
  gatewayId: r.gateway_id ?? null,
  courtIds: courts,
  broad: (r.gateway_id ?? null) === null && (r.scope === "occupancy" || (r.scope === "entry" && (r.entry_court_id ?? null) === null)),
});

/** The courts each of a venue's gateway occupancy keys reads (migration 0463). */
async function keyCourts(venueId: number): Promise<Map<number, number[]>> {
  const rows = (await getDb()
    .prepare("SELECT kc.key_id, kc.court_id FROM venue_api_key_courts kc JOIN venue_api_keys k ON k.id = kc.key_id WHERE k.venue_id = ? ORDER BY kc.court_id")
    .all(venueId)) as { key_id: number; court_id: number }[];
  const out = new Map<number, number[]>();
  for (const r of rows) out.set(r.key_id, [...(out.get(r.key_id) ?? []), r.court_id]);
  return out;
}

/** A new secret for a key of this scope: the key itself (shown once), the first characters it is listed by, and the hash kept. */
export function mintKey(scope: ApiScope): { key: string; prefix: string; hash: string } {
  const key = `ms_${LETTER[scope]}_${crypto.randomBytes(24).toString("base64url")}`;
  return { key, prefix: key.slice(0, 10), hash: hash(key) };
}

/** The columns a key is listed with: who owns it, who made it, and whether its owner still has the authority. */
const LISTED = `k.*, o.name AS owner_name, m.name AS made_by, (k.ownership = 'person' AND NOT ${OWNER_CURRENT("k")}) AS owner_lost,
  CASE WHEN k.old_key_hash IS NOT NULL AND k.old_key_until > datetime('now') THEN k.old_key_until END AS old_until_live`;
const LISTED_FROM = "venue_api_keys k LEFT JOIN admins o ON o.id = k.owner_admin_id LEFT JOIN admins m ON m.id = k.admin_id";

export async function listApiKeys(venueId: number): Promise<ApiKey[]> {
  const rows = (await getDb()
    .prepare(`SELECT ${LISTED} FROM ${LISTED_FROM} WHERE k.venue_id = ? ORDER BY k.revoked_at IS NOT NULL, k.id DESC`)
    .all(venueId)) as Row[];
  const courts = await keyCourts(venueId);
  return rows.map((r) => toKey(r, courts.get(r.id) ?? []));
}

/** A new key: the whole of it returned this once. */
export async function createApiKey(
  venueId: number,
  input: { name: unknown; scope: unknown; ownership?: unknown; test?: unknown; door?: unknown },
  adminId: number | null
): Promise<{ ok: true; key: string; record: ApiKey } | { ok: false; error: string }> {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 60) : "";
  if (name.length < 2) return { ok: false, error: "Name the key after what will use it." };
  // A health key is only ever one of a gateway's credentials (lib/venue-gateways.ts), made with the gateway.
  if (input.scope === "health") return { ok: false, error: "A key that reports a gateway's health is made with the gateway, under Gateways." };
  const scope: ApiScope =
    input.scope === "write"
      ? "write"
      : input.scope === "availability"
        ? "availability"
        : input.scope === "entry"
          ? "entry"
          : input.scope === "occupancy"
            ? "occupancy"
            : "read";
  // A test key is for trying an integration at a live venue: only a key that books has anything to make a test of.
  const test = input.test === true;
  if (test && scope !== "write") return { ok: false, error: "Only a read and write key can be a test key: it is what it books that is a test." };
  // A door's key may be bound to that one door: it then lets nobody in anywhere else, whatever a request names (migration 0460).
  let door: number | null = null;
  if (input.door !== undefined && input.door !== null && input.door !== "") {
    if (scope !== "entry") return { ok: false, error: "Only a key for a door or turnstile can be bound to a door." };
    const id = typeof input.door === "number" ? input.door : typeof input.door === "string" && /^\d{1,9}$/.test(input.door) ? Number(input.door) : NaN;
    const court = Number.isInteger(id) && id > 0 ? ((await getDb().prepare("SELECT id FROM courts WHERE id = ? AND venue_id = ?").get(id, venueId)) as { id: number } | undefined) : undefined;
    if (!court) return { ok: false, error: "That door is not one of this venue's courts or resources." };
    door = court.id;
  }
  // A gateway's keys are counted with its gateways (lib/venue-gateways.ts), not here.
  const live = (await getDb().prepare("SELECT COUNT(*) AS n FROM venue_api_keys WHERE venue_id = ? AND revoked_at IS NULL AND gateway_id IS NULL").get(venueId)) as {
    n: number | string;
  };
  if (Number(live.n) >= MAX_KEYS) return { ok: false, error: `${MAX_KEYS} keys at most. Revoke one first.` };
  const { key, prefix, hash: keyHash } = mintKey(scope);
  // A person's unless the manager says it is the venue's: a key nobody said anything about stops with the person who made it.
  const ownership: Ownership = input.ownership === "venue" || adminId === null ? "venue" : "person";
  const row = (await getDb()
    .prepare(
      "INSERT INTO venue_api_keys (venue_id, name, prefix, key_hash, scope, admin_id, ownership, owner_admin_id, test, entry_court_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id"
    )
    .get(venueId, name, prefix, keyHash, scope, adminId, ownership, ownership === "person" ? adminId : null, test, door)) as { id: number };
  const listed = (await listApiKeys(venueId)).find((k) => k.id === row.id)!;
  return { ok: true, key, record: listed };
}

export async function revokeApiKey(id: number, venueId: number): Promise<boolean> {
  const done = await getDb()
    .prepare("UPDATE venue_api_keys SET revoked_at = datetime('now') WHERE id = ? AND venue_id = ? AND revoked_at IS NULL")
    .run(id, venueId);
  return done.changes === 1;
}

export type OwnerChange = { ok: true; detail: string } | { ok: false; error: string; status: number };

/**
 * Hand a key to the venue (it then outlives any person) or to a person who manages the venue now (`to` an admin's id): by a manager of the
 * venue, who is on the record. A key whose owner no longer has the authority for it is not handed on: its secret was theirs, so it is
 * rotated (a new key), not revived.
 */
export async function reassignApiKey(id: number, venueId: number, to: "venue" | number, by: Admin): Promise<OwnerChange> {
  const db = getDb();
  const key = (await db.prepare(`SELECT ${LISTED} FROM ${LISTED_FROM} WHERE k.id = ? AND k.venue_id = ?`).get(id, venueId)) as Row | undefined;
  if (!key || key.revoked_at) return { ok: false, error: "Key not found.", status: 404 };
  if (key.gateway_id) return { ok: false, error: "A gateway's key is the venue's, as the gateway is: it is not handed to a person.", status: 409 };
  if (key.owner_lost)
    return { ok: false, error: "That key's owner no longer manages this venue, so it stays stopped. Make a new key (rotate it) instead.", status: 409 };
  if (to !== "venue" && !(await mayHoldCredentialAt(to, venueId))) return { ok: false, error: "That person does not manage this venue.", status: 409 };
  const target = to === "venue" ? null : to;
  const done = await db
    .prepare("UPDATE venue_api_keys SET ownership = ?, owner_admin_id = ? WHERE id = ? AND venue_id = ? AND revoked_at IS NULL")
    .run(target === null ? "venue" : "person", target, id, venueId);
  if (done.changes !== 1) return { ok: false, error: "Key not found.", status: 404 };
  const who = target === null ? null : (((await db.prepare("SELECT name FROM admins WHERE id = ?").get(target)) as { name: string } | undefined)?.name ?? null);
  const was = key.ownership === "venue" ? "the venue" : (key.owner_name ?? "its owner");
  return { ok: true, detail: `API key ${key.name} handed from ${was} to ${who ?? "the venue"} by ${by.name}` };
}

/** How long the key or signing secret a rotation replaced keeps working, so a device holding it can be changed over (decision of 22 November 2026). */
export const ROTATION_OVERLAP_HOURS = 24;

/**
 * Give a key a new secret, keeping its name, reach, id and history: the remedy for a key that may have been seen by somebody who should
 * no longer have it, and the routine change of a device's key. The new key is shown this once.
 *
 * The old key keeps working for ROTATION_OVERLAP_HOURS (only its hash is kept, as for any key), so a door or lights controller holding
 * it does not stop before it is changed over; after that it stops by itself. `stopOldNow` ends it at once instead (a leaked key), as does
 * `stopOldApiKey` later. A key whose owner no longer has the authority for it never gets an overlap: its secret was theirs, so the old
 * one stops at once whatever is asked. Only one old key is kept: rotating again within the overlap ends the first one.
 *
 * The key is the venue's if it was, else belongs to whoever rotates it.
 */
export async function rotateApiKey(
  id: number,
  venueId: number,
  by: Admin,
  opts: { stopOldNow?: boolean } = {}
): Promise<{ ok: true; key: string; record: ApiKey; detail: string; oldUntil: string | null } | { ok: false; error: string; status: number }> {
  const db = getDb();
  const old = (await db.prepare(`SELECT ${LISTED} FROM ${LISTED_FROM} WHERE k.id = ? AND k.venue_id = ? AND k.revoked_at IS NULL`).get(id, venueId)) as Row | undefined;
  if (!old) return { ok: false, error: "Key not found.", status: 404 };
  const { key, prefix, hash: keyHash } = mintKey(old.scope);
  const overlap = !opts.stopOldNow && !old.owner_lost;
  const row = (await db
    .prepare(
      `UPDATE venue_api_keys k SET key_hash = ?, prefix = ?, owner_admin_id = ?, revoked_reason = NULL,
              old_key_hash = CASE WHEN ? THEN k.key_hash END, old_prefix = CASE WHEN ? THEN k.prefix END,
              old_key_until = CASE WHEN ? THEN datetime('now', '+${ROTATION_OVERLAP_HOURS} hours') END
        WHERE k.id = ? AND k.venue_id = ? AND k.revoked_at IS NULL RETURNING k.old_key_until`
    )
    .get(keyHash, prefix, old.ownership === "person" ? by.id : null, overlap, overlap, overlap, id, venueId)) as { old_key_until: string | null } | undefined;
  if (!row) return { ok: false, error: "Key not found.", status: 404 };
  const record = (await listApiKeys(venueId)).find((k) => k.id === id)!;
  const oldUntil = row.old_key_until;
  return {
    ok: true,
    key,
    record,
    oldUntil,
    detail: oldUntil
      ? `API key ${old.name} rotated by ${by.name}: a new key was made; the old one (${old.prefix}…) keeps working until ${oldUntil} UTC`
      : `API key ${old.name} rotated by ${by.name}: a new key was made and the old one (${old.prefix}…) stopped at once`,
  };
}

/** "Stop the old one now": the key a rotation replaced stops at once, before its overlap ends. Nothing to stop is `null`. */
export async function stopOldApiKey(id: number, venueId: number, by: Admin): Promise<{ detail: string } | null> {
  const row = (await getDb()
    .prepare(
      `UPDATE venue_api_keys SET old_key_hash = NULL, old_prefix = NULL, old_key_until = NULL
        WHERE id = ? AND venue_id = ? AND revoked_at IS NULL AND old_key_hash IS NOT NULL AND old_key_until > datetime('now')
        RETURNING name`
    )
    .get(id, venueId)) as { name: string } | undefined;
  return row ? { detail: `API key ${row.name}: the key it replaced was stopped now by ${by.name}` } : null;
}

export interface ApiCaller {
  keyId: number;
  venueId: number;
  scope: ApiScope;
  /** Its venue or business is suspended: reads only. */
  suspended?: boolean;
  /** A test key: what it books is a test booking, and it touches no real one (migration 0380). */
  test?: boolean;
  /** An entry key bound to one door (migration 0460): it answers for that court or resource only. */
  entryCourtId?: number | null;
  /** A gateway's key (migration 0463): the gateway's id; null for the venue's own keys. */
  gatewayId?: number | null;
  /** A gateway's occupancy key: the only courts it reads (possibly none); null for a key that reads the venue's every court. */
  courtIds?: number[] | null;
}

/**
 * Who is calling, from `Authorization: Bearer <key>`, or the response to send
 * back: 401 without a good key, 403 for a read key asked to write (and for an
 * availability key asked what occupies the courts, or an occupancy key asked
 * for customers), 403 for an
 * entry key asked anything but entry and for any other key asked entry, 429
 * when it is calling too often (an entry key on its own, larger budget: a door
 * at a busy gym asks often).
 */
export async function apiCaller(req: NextRequest, need: ApiScope = "read", opts: { courtScoped?: boolean } = {}): Promise<ApiCaller | NextResponse> {
  const header = req.headers.get("authorization") ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!/^ms_[aorweh]_[A-Za-z0-9_-]{20,64}$/.test(key))
    return NextResponse.json({ error: "Give an API key: Authorization: Bearer <key>." }, { status: 401 });
  // Who it belongs to, and the venue and business it is for, are read with the key on every request: a person's key whose owner no longer
  // manages the venue is no key at all, the moment that changed (ADR 0064), and a suspended venue's or business's keys may not write.
  const row = (await getDb()
    .prepare(
      `SELECT k.id, k.venue_id, k.scope, k.last_used_at, k.test, k.entry_court_id, k.gateway_id, (v.suspended_at IS NOT NULL OR b.suspended_at IS NOT NULL) AS suspended
         FROM venue_api_keys k JOIN venues v ON v.id = k.venue_id LEFT JOIN businesses b ON b.id = v.business_id
        WHERE (k.key_hash = ? OR (k.old_key_hash = ? AND k.old_key_until > datetime('now'))) AND k.revoked_at IS NULL AND ${OWNER_CURRENT("k")}`
    )
    .get(hash(key), hash(key))) as
    | { id: number; venue_id: number; scope: ApiScope; last_used_at: string | null; test: boolean; entry_court_id: number | null; gateway_id: number | null; suspended: boolean }
    | undefined;
  if (!row) return NextResponse.json({ error: "That API key is not valid, or was revoked." }, { status: 401 });
  if (row.suspended && need === "write")
    return NextResponse.json({ error: "This venue is suspended, so nothing new can be booked through its keys. Reading still works." }, { status: 403 });
  // An entry key reads no booking, venue or customer, and no other key lets anybody in (ADR 0090).
  if (row.scope === "entry" && need !== "entry")
    return NextResponse.json({ error: "This key is for a door or turnstile: it can only call the entry endpoints." }, { status: 403 });
  if (need === "entry" && row.scope !== "entry")
    return NextResponse.json({ error: "Only a key made For a door or turnstile can call the entry endpoints." }, { status: 403 });
  // A gateway's health key reports its health and reads nothing; a health report comes from a health key, or from the venue-wide
  // occupancy key a gateway was registered with before gateways had keys of their own (ADR 0106).
  if (row.scope === "health" && need !== "health")
    return NextResponse.json({ error: "This key only reports its gateway's health: it reads nothing." }, { status: 403 });
  if (need === "health" && row.scope !== "health" && (row.scope !== "occupancy" || row.gateway_id !== null))
    return NextResponse.json({ error: "Only a gateway's health key, or a registered occupancy key, reports a gateway's health." }, { status: 403 });
  // A gateway's occupancy key reads its own courts, so only where a route keeps to them.
  if (row.gateway_id !== null && row.scope === "occupancy" && need !== "health" && !opts.courtScoped)
    return NextResponse.json({ error: "This gateway's key reads what occupies its own courts: the venue, bookings, occupancy and the change feed." }, { status: 403 });
  if (need !== "health" && RANK[row.scope] < RANK[need])
    return NextResponse.json(
      {
        error:
          row.scope === "availability"
            ? "This key can only see availability and the venue."
            : row.scope === "occupancy"
              ? "This key sees what occupies the courts and when, never who: it cannot read customers or bookings by their code."
              : "This key can only read.",
      },
      { status: 403 }
    );
  const limited = await rateLimit(req, row.scope === "entry" ? "apiEntry" : "api", `key${row.id}`);
  if (limited) return limited;
  // Written at most once a minute, so a busy integration does not write on every call.
  if (!row.last_used_at || Date.parse(`${row.last_used_at.replace(" ", "T")}Z`) < Date.now() - 60_000)
    await getDb().prepare("UPDATE venue_api_keys SET last_used_at = datetime('now') WHERE id = ?").run(row.id);
  const courtIds =
    row.gateway_id !== null && row.scope === "occupancy"
      ? ((await getDb().prepare("SELECT court_id FROM venue_api_key_courts WHERE key_id = ? ORDER BY court_id").all(row.id)) as { court_id: number }[]).map((c) => c.court_id)
      : null;
  return {
    keyId: row.id,
    venueId: row.venue_id,
    scope: row.scope,
    suspended: row.suspended === true,
    test: row.test === true,
    entryCourtId: row.entry_court_id ?? null,
    gatewayId: row.gateway_id ?? null,
    courtIds,
  };
}

/** One person taking a place on a booking, as the API gives it. */
export type ApiParticipant = { participantId: number | null; name: string | null; customer: boolean };

/**
 * Who takes part in a booking, as the API gives it (lib/participant-bookings.ts):
 * each participant by id and name, and the customer where they take a place
 * alongside them. Empty for a booking its customer takes alone, as every
 * booking before participants was.
 */
export async function apiParticipants(bookingId: number): Promise<ApiParticipant[]> {
  return (await apiParticipantsOf([bookingId])).get(bookingId) ?? [];
}

/** The same for many bookings in one query (a page of `GET /bookings`, a sweep of webhooks): each booking's id to its people. */
export async function apiParticipantsOf(bookingIds: number[]): Promise<Map<number, ApiParticipant[]>> {
  const out = new Map<number, ApiParticipant[]>();
  if (bookingIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(`SELECT booking_id, takes_part_as, participant_id, name FROM booking_participants WHERE booking_id IN (${bookingIds.map(() => "?").join(",")}) ORDER BY id`)
    .all(...bookingIds)) as { booking_id: number; takes_part_as: "customer" | "participant"; participant_id: number | null; name: string | null }[];
  const byBooking = new Map<number, typeof rows>();
  for (const r of rows) byBooking.set(r.booking_id, [...(byBooking.get(r.booking_id) ?? []), r]);
  for (const id of bookingIds) {
    const mine = byBooking.get(id) ?? [];
    out.set(id, mine.some((r) => r.takes_part_as === "participant") ? mine.map((r) => ({ participantId: r.participant_id, name: r.name, customer: r.takes_part_as === "customer" })) : []);
  }
  return out;
}

/** A stored UTC timestamp ('YYYY-MM-DD HH:MM:SS') as ISO 8601; null for none or one that cannot be read. */
function isoOfStamp(stamp: string | null | undefined): string | null {
  if (!stamp) return null;
  const at = Date.parse(stamp.includes("T") ? stamp : `${stamp.replace(" ", "T")}Z`);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/**
 * A booking as the API and webhooks give it (lib/public-api.ts `apiBookingsOf` adds its court and who takes part). Fields are only ever
 * added, never renamed or removed, so a receiver written against an older shape keeps working.
 */
export function apiBooking(b: Booking & { courtName?: string; sport?: string }): Record<string, unknown> {
  return {
    code: b.code,
    status: b.status,
    paymentStatus: b.paymentStatus,
    date: b.date,
    // Minutes of the business day (past 1440 is after midnight), the moments
    // themselves, and the same in hours for older readers.
    startMin: b.startMin,
    endMin: b.endMin,
    startsAt: b.startsAt ?? null,
    endsAt: b.endsAt ?? null,
    startHour: b.startHour,
    endHour: b.endHour,
    courtId: b.courtId,
    ...(b.courtName ? { courtName: b.courtName } : {}),
    ...(b.sport ? { sport: b.sport } : {}),
    name: b.name,
    phone: b.phone,
    email: b.email,
    totalPrice: b.totalPrice,
    paidByOthers: roundMoney((b.sharesPaid ?? 0) - (b.depositPaid ?? 0)),
    depositPaid: roundMoney(b.depositPaid ?? 0),
    coachId: b.coachId ?? null,
    noShow: b.noShow,
    // When somebody arrived for it, by any channel (the desk, the QR link, a door: lib/entry-devices.ts), as an instant; null until then
    // (added 2026-11-23). `noShow` is staff's mark after the slot; an arrival clears it.
    arrivedAt: isoOfStamp(b.checkedInAt),
    createdAt: b.createdAt,
    // Places it takes (or players, on a court priced per player); 1 for a court booked whole.
    players: b.players ?? 1,
    // Held, not yet firm: a booking made online at a venue that asks for payment to hold it, let go at this moment if it is still
    // unpaid (it then reads, and is sent, as cancelled). Null for a firm booking: paid, made at the counter or through a key, or
    // at a venue that takes bookings on trust (lib/holds.ts).
    holdUntil: b.status === "confirmed" && b.paymentStatus === "unpaid" ? isoOfStamp(b.holdUntil) : null,
    // A test booking, made while the venue was not yet live: it holds its court, but it is not the venue's trade (lib/test-bookings.ts).
    test: b.test === true,
    // Sold by the game: how many games; and a lane given on arrival, its lane still provisional until check-in (lib/lanes.ts).
    ...(b.games ? { games: b.games } : {}),
    ...(b.laneOnArrival ? { laneOnArrival: true, laneProvisional: !b.checkedInAt } : {}),
  };
}

/**
 * A booking with nothing personal in it, as an occupancy key reads it and as the change log keeps it (lib/api-changes.ts): which court,
 * when, in what state, how many places, whether it is a test, held, arrived or marked a no-show. Never a name, number, email, code,
 * price or who takes part: `ref` (`booking-<id>`) tells one booking's events apart without naming it.
 */
export function apiBookingReduced(full: Record<string, unknown>, id: number): Record<string, unknown> {
  const keep = ["status", "paymentStatus", "date", "startMin", "endMin", "startsAt", "endsAt", "courtId", "courtName", "sport", "players", "games", "holdUntil", "test", "arrivedAt", "noShow"];
  const out: Record<string, unknown> = { ref: `booking-${id}` };
  for (const k of keep) if (k in full) out[k] = full[k];
  return out;
}

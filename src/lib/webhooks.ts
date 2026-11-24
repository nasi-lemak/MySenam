import crypto from "crypto";
import dns from "dns";
import https from "https";
import net from "net";
import { getDb } from "./db";
import type { Admin } from "./admin-auth";
import { apiBookingReduced } from "./api-keys";
import { purgeChanges, recordChange } from "./api-changes";
import { OWNER_CURRENT, mayHoldCredentialAt, type Ownership } from "./credential-owners";
import { occupanciesIn, type Occupancy } from "./occupancy";
import { tellVenueStaffEach } from "./owner-alerts";
import { apiBookingsOf } from "./public-api";
import { seal, unseal } from "./secrets";
import { siteName } from "./site";
import { findBookingsByIds } from "./store";
import { addDays } from "./time";

/**
 * Telling a venue's own systems when its bookings change, by HTTPS POST.
 *
 * - **What is sent:** `booking.created`, `booking.cancelled`, `booking.paid`
 *   and `booking.changed` (moved to another date, time or court), each with
 *   the booking as the API gives it. Found by a sweep that compares each
 *   booking with what was last sent (`webhook_seen`), so a change is caught
 *   however it was made: online, at the desk, by a payment arriving.
 * - **For devices** (migration 0380; the team's decision of 23 November 2026), to the addresses that asked (`device_events`; every
 *   address added since, none added before unless a manager turns it on): `booking.arrived` (somebody checked in, by any channel)
 *   and `booking.no_show` (staff marked it), and `occupancy.created`, `occupancy.changed` and `occupancy.cancelled` for what else
 *   holds a court (classes, blocks, outages, a competition's held time: lib/occupancy.ts, found by comparing the claims with
 *   `occupancy_seen`). Every event also goes to the change log (lib/api-changes.ts) with the same `id`, for `GET /api/v1/changes`;
 *   each carries `test`, true for an event about a test booking.
 * - **The booking as the API gives it:** the same shape, made by the same function (lib/public-api.ts `apiBookingsOf`): the exact
 *   moments (`startsAt`, `endsAt`), places, games, who takes part, whether it is only held for payment (`holdUntil`) or a test.
 * - **Signed:** `MySenam-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of
 *   "<t>.<body>">` with the endpoint's secret, shown once when it is added.
 *   A receiver checks it, and that `t` is recent, before trusting the body.
 *   For a day after the secret is rotated a second `v1=` follows, made with
 *   the old secret, so a receiver not yet changed over still finds one it can
 *   check (`signatures`); a manager can stop the old one sooner.
 * - **Retried** with growing waits (1, 2, 4… minutes, at most six hours) up
 *   to eight times; an endpoint failing for a day is turned off and the
 *   venue's staff told. Each event has an `id` to recognise a repeat by.
 * - **Given up on, not lost:** a delivery that used its eight attempts is listed with the address (its last status and error, when it
 *   was last tried, how many times) until retention removes it, and a manager can send it again (`redeliverFailed`): the same
 *   payload and so the same event `id`, which a receiver can use to ignore a repeat. Sending again says it was sent, never that
 *   the receiver did anything with it.
 * - **Only to the public internet:** an address must be HTTPS and must not
 *   resolve to a private, loopback or link-local address. The check is the
 *   lookup the connection itself uses (`pinnedLookup`), so a name that
 *   answers differently a moment later (DNS rebinding) cannot slip past it.
 * - **Whose it is:** a person's address stops, and nothing more is sent to it, when its owner no longer manages the venue; the venue's
 *   own address does not depend on whoever added it (lib/credential-owners.ts, ADR 0064). Checked when an event is queued and again
 *   when it is sent, so one queued before the person left is not delivered after.
 */

export const WEBHOOK_EVENTS = [
  "booking.created",
  "booking.cancelled",
  "booking.paid",
  "booking.changed",
  "booking.arrived",
  "booking.no_show",
  "occupancy.created",
  "occupancy.changed",
  "occupancy.cancelled",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number] | "ping";
/** Sent only to addresses that asked for them (`device_events`): an address added before them hears of bookings as it always did. */
export const DEVICE_EVENTS: readonly WebhookEvent[] = ["booking.arrived", "booking.no_show", "occupancy.created", "occupancy.changed", "occupancy.cancelled"];
export const MAX_ENDPOINTS = 5;
export const MAX_ATTEMPTS = 8;
/** The most failed deliveries listed for one address, and the most sent again by one request. */
export const FAILED_LISTED = 20;
export const REDELIVER_AT_MOST = 50;

/** A delivery that used up its attempts without being delivered: what staff see, never the payload (it names the customer). */
export interface FailedDelivery {
  id: number;
  event: string;
  /** The event's own id, the same on every attempt and every redelivery. */
  eventId: string | null;
  attempts: number;
  lastStatus: number | null;
  lastError: string | null;
  lastAttemptAt: string | null;
  createdAt: string;
  redeliveries: number;
  redeliveredAt: string | null;
}

export interface Endpoint {
  id: number;
  url: string;
  active: boolean;
  createdAt: string;
  failingSince: string | null;
  /** How many deliveries to this address used up their attempts and are still held (the newest are in `failed`). */
  failedCount: number;
  failed: FailedDelivery[];
  /** Whose it is: a person's stops when they stop managing the venue; the venue's does not. */
  ownership: Ownership;
  ownerId: number | null;
  ownerName: string | null;
  madeBy: string | null;
  /** Why the system turned it off where it did (its owner left); null otherwise. */
  stoppedReason: string | null;
  /** A person's address whose owner no longer has the authority for it: nothing is sent to it. */
  ownerLost: boolean;
  /** Rotated: messages also carry a signature with the old secret until then (UTC); null otherwise. */
  oldSecretUntil: string | null;
  /** It is sent arrivals, no-shows and court occupancy as well as bookings (DEVICE_EVENTS). */
  deviceEvents: boolean;
  recent: { event: string; status: number | null; deliveredAt: string | null; attempts: number; error: string | null; at: string }[];
}

/** An address a webhook may go to, written down; whether it resolves somewhere public is checked when sent. */
function readUrl(raw: unknown): URL | string {
  if (typeof raw !== "string") return "Give the address to send to.";
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return "That is not a web address.";
  }
  if (url.protocol !== "https:") return "The address must start with https://.";
  if (url.username || url.password) return "Leave the user name and password out of the address.";
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local") || isPrivate(host))
    return "The address must be on the public internet.";
  return url;
}

/** Private, loopback, link-local, carrier-grade NAT and other addresses nothing public lives at. */
export function isPrivate(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, "");
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224 ||
      // Protocol assignments, documentation and benchmarking ranges: never a real receiver.
      (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return true;
    if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb")) return true;
    // Site-local (deprecated, still routed by some), documentation, and multicast.
    if (/^fe[c-f]/.test(v) || v.startsWith("2001:db8:") || v.startsWith("ff")) return true;
    // An IPv4 address carried inside IPv6, dotted or in hex (::ffff:7f00:1), mapped, compatible or
    // through NAT64 (64:ff9b::): judged as the IPv4 address it is.
    const dotted = v.match(/^(?:::ffff:|::|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return isPrivate(dotted[1]);
    const hex = v.match(/^(?:::ffff:|::|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
      return isPrivate(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return false;
  }
  return false;
}

export async function addEndpoint(
  venueId: number,
  rawUrl: unknown,
  who: { adminId: number | null; ownership?: unknown; deviceEvents?: unknown } = { adminId: null }
): Promise<{ ok: true; secret: string; endpoint: Endpoint } | { ok: false; error: string }> {
  const url = readUrl(rawUrl);
  if (typeof url === "string") return { ok: false, error: url };
  const db = getDb();
  const count = (await db.prepare("SELECT COUNT(*) AS n FROM webhook_endpoints WHERE venue_id = ?").get(venueId)) as { n: number | string };
  if (Number(count.n) >= MAX_ENDPOINTS) return { ok: false, error: `${MAX_ENDPOINTS} addresses at most. Remove one first.` };
  const secret = `whsec_${crypto.randomBytes(24).toString("base64url")}`;
  // A person's unless the manager says it is the venue's: an address nobody said anything about stops with the person who added it.
  const ownership: Ownership = who.ownership === "venue" || who.adminId === null ? "venue" : "person";
  const row = (await db
    .prepare("INSERT INTO webhook_endpoints (venue_id, url, secret, admin_id, ownership, owner_admin_id, device_events) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
    // A new address hears of everything, devices' events included, unless the manager says bookings only.
    .get(venueId, url.toString(), seal(secret), who.adminId, ownership, ownership === "person" ? who.adminId : null, who.deviceEvents !== false)) as { id: number };
  return { ok: true, secret, endpoint: (await listEndpoints(venueId)).find((e) => e.id === row.id)! };
}

/** Whether an address is sent arrivals, no-shows and court occupancy as well as bookings (DEVICE_EVENTS). */
export async function setEndpointDeviceEvents(id: number, venueId: number, on: boolean): Promise<boolean> {
  const done = await getDb().prepare("UPDATE webhook_endpoints SET device_events = ? WHERE id = ? AND venue_id = ?").run(on, id, venueId);
  return done.changes === 1;
}

export async function removeEndpoint(id: number, venueId: number): Promise<boolean> {
  const done = await getDb().prepare("DELETE FROM webhook_endpoints WHERE id = ? AND venue_id = ?").run(id, venueId);
  return done.changes === 1;
}

/**
 * Back on after it was turned off for failing. Not for a person's address whose owner no longer manages the venue: its secret was theirs,
 * so it is replaced (rotated), not revived.
 */
export async function resumeEndpoint(id: number, venueId: number): Promise<boolean> {
  const done = await getDb()
    .prepare(`UPDATE webhook_endpoints e SET active = 1, failing_since = NULL, stopped_reason = NULL WHERE e.id = ? AND e.venue_id = ? AND ${OWNER_CURRENT("e")}`)
    .run(id, venueId);
  return done.changes === 1;
}

export type EndpointChange = { ok: true; detail: string; secret?: string } | { ok: false; error: string; status: number };

/** Hand an address to the venue or to a person who manages it now, by a manager (on the record). Not one whose owner has lost the authority. */
export async function reassignEndpoint(id: number, venueId: number, to: "venue" | number, by: Admin): Promise<EndpointChange> {
  const db = getDb();
  const e = (await db
    .prepare(
      `SELECT e.url, e.ownership, o.name AS owner_name, (e.ownership = 'person' AND NOT ${OWNER_CURRENT("e")}) AS owner_lost
         FROM webhook_endpoints e LEFT JOIN admins o ON o.id = e.owner_admin_id WHERE e.id = ? AND e.venue_id = ?`
    )
    .get(id, venueId)) as { url: string; ownership: Ownership; owner_name: string | null; owner_lost: boolean } | undefined;
  if (!e) return { ok: false, error: "Address not found.", status: 404 };
  if (e.owner_lost)
    return { ok: false, error: "That address's owner no longer manages this venue, so it stays stopped. Add it again, or rotate it, instead.", status: 409 };
  if (to !== "venue" && !(await mayHoldCredentialAt(to, venueId))) return { ok: false, error: "That person does not manage this venue.", status: 409 };
  const target = to === "venue" ? null : to;
  await db.prepare("UPDATE webhook_endpoints SET ownership = ?, owner_admin_id = ? WHERE id = ? AND venue_id = ?").run(target === null ? "venue" : "person", target, id, venueId);
  const who = target === null ? null : (((await db.prepare("SELECT name FROM admins WHERE id = ?").get(target)) as { name: string } | undefined)?.name ?? null);
  return { ok: true, detail: `Webhook ${e.url} handed from ${e.ownership === "venue" ? "the venue" : (e.owner_name ?? "its owner")} to ${who ?? "the venue"} by ${by.name}` };
}

/** How long a rotated signing secret still signs (a second signature), so a receiver can be changed over (decision of 22 November 2026). */
export const SECRET_OVERLAP_HOURS = 24;

/**
 * A new signing secret for an address (shown this once): the remedy for a secret somebody who should no longer have it may have seen, and
 * the routine change of a receiver's secret. For SECRET_OVERLAP_HOURS each message also carries a signature made with the old secret, so a
 * receiver still checking with it keeps accepting messages until it is changed over; `stopOldNow` (or `stopOldSecret` later) ends that at
 * once. An address that had stopped because its owner left gets no overlap: the old secret was theirs. The address is the venue's if it
 * was, else belongs to whoever rotates it; where it had stopped because its owner left it is on again.
 */
export async function rotateEndpointSecret(id: number, venueId: number, by: Admin, opts: { stopOldNow?: boolean } = {}): Promise<EndpointChange> {
  const db = getDb();
  const e = (await db
    .prepare(`SELECT e.url, e.ownership, e.stopped_reason, (e.ownership = 'person' AND NOT ${OWNER_CURRENT("e")}) AS owner_lost FROM webhook_endpoints e WHERE e.id = ? AND e.venue_id = ?`)
    .get(id, venueId)) as { url: string; ownership: Ownership; stopped_reason: string | null; owner_lost: boolean } | undefined;
  if (!e) return { ok: false, error: "Address not found.", status: 404 };
  const overlap = !opts.stopOldNow && e.owner_lost !== true && e.stopped_reason === null;
  const secret = `whsec_${crypto.randomBytes(24).toString("base64url")}`;
  const row = (await db
    .prepare(
      `UPDATE webhook_endpoints e SET secret = ?, owner_admin_id = ?, active = 1, failing_since = NULL, stopped_reason = NULL,
              old_secret = CASE WHEN ? THEN e.secret END, old_secret_until = CASE WHEN ? THEN datetime('now', '+${SECRET_OVERLAP_HOURS} hours') END
        WHERE e.id = ? AND e.venue_id = ? RETURNING e.old_secret_until`
    )
    .get(seal(secret), e.ownership === "person" ? by.id : null, overlap, overlap, id, venueId)) as { old_secret_until: string | null } | undefined;
  if (!row) return { ok: false, error: "Address not found.", status: 404 };
  return {
    ok: true,
    secret,
    detail: row.old_secret_until
      ? `Webhook ${e.url} rotated by ${by.name}: a new signing secret was made; messages also carry a signature with the old one until ${row.old_secret_until} UTC`
      : `Webhook ${e.url} rotated by ${by.name}: a new signing secret was made, the old one stopped at once`,
  };
}

/** "Stop the old one now": messages stop carrying a signature with the secret a rotation replaced. Nothing to stop is `null`. */
export async function stopOldSecret(id: number, venueId: number, by: Admin): Promise<{ detail: string } | null> {
  const row = (await getDb()
    .prepare(
      `UPDATE webhook_endpoints SET old_secret = NULL, old_secret_until = NULL
        WHERE id = ? AND venue_id = ? AND old_secret IS NOT NULL AND old_secret_until > datetime('now') RETURNING url`
    )
    .get(id, venueId)) as { url: string } | undefined;
  return row ? { detail: `Webhook ${row.url}: the signing secret it replaced was stopped now by ${by.name}` } : null;
}

export async function listEndpoints(venueId: number): Promise<Endpoint[]> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT e.id, e.url, e.active, e.created_at, e.failing_since, e.ownership, e.owner_admin_id, e.stopped_reason, e.device_events, o.name AS owner_name, m.name AS made_by,
              (e.ownership = 'person' AND NOT ${OWNER_CURRENT("e")}) AS owner_lost,
              CASE WHEN e.old_secret IS NOT NULL AND e.old_secret_until > datetime('now') THEN e.old_secret_until END AS old_until
         FROM webhook_endpoints e LEFT JOIN admins o ON o.id = e.owner_admin_id LEFT JOIN admins m ON m.id = e.admin_id
        WHERE e.venue_id = ? ORDER BY e.id`
    )
    .all(venueId)) as {
    id: number;
    url: string;
    active: number;
    created_at: string;
    failing_since: string | null;
    ownership: Ownership;
    owner_admin_id: number | null;
    stopped_reason: string | null;
    device_events: boolean;
    owner_name: string | null;
    made_by: string | null;
    owner_lost: boolean;
    old_until: string | null;
  }[];
  const out: Endpoint[] = [];
  for (const r of rows) {
    const recent = (await db
      .prepare(
        "SELECT event, last_status, delivered_at, attempts, last_error, created_at FROM webhook_deliveries WHERE endpoint_id = ? ORDER BY id DESC LIMIT 10"
      )
      .all(r.id)) as { event: string; last_status: number | null; delivered_at: string | null; attempts: number; last_error: string | null; created_at: string }[];
    const failedCount = (await db.prepare(`SELECT COUNT(*) AS n FROM webhook_deliveries WHERE endpoint_id = ? AND ${FAILED}`).get(r.id, MAX_ATTEMPTS)) as { n: number | string };
    const failed = (await db
      .prepare(
        `SELECT id, event, payload::json ->> 'id' AS event_id, attempts, last_status, last_error, last_attempt_at, created_at, redeliveries, redelivered_at
           FROM webhook_deliveries WHERE endpoint_id = ? AND ${FAILED} ORDER BY id DESC LIMIT ?`
      )
      .all(r.id, MAX_ATTEMPTS, FAILED_LISTED)) as {
      id: number;
      event: string;
      event_id: string | null;
      attempts: number;
      last_status: number | null;
      last_error: string | null;
      last_attempt_at: string | null;
      created_at: string;
      redeliveries: number;
      redelivered_at: string | null;
    }[];
    out.push({
      id: r.id,
      url: r.url,
      active: r.active === 1,
      createdAt: r.created_at,
      failingSince: r.failing_since,
      failedCount: Number(failedCount.n),
      failed: failed.map((d) => ({
        id: d.id,
        event: d.event,
        eventId: d.event_id,
        attempts: d.attempts,
        lastStatus: d.last_status,
        lastError: d.last_error,
        lastAttemptAt: d.last_attempt_at,
        createdAt: d.created_at,
        redeliveries: d.redeliveries,
        redeliveredAt: d.redelivered_at,
      })),
      ownership: r.ownership,
      ownerId: r.owner_admin_id,
      ownerName: r.owner_name,
      madeBy: r.made_by,
      stoppedReason: r.stopped_reason,
      ownerLost: r.owner_lost === true,
      oldSecretUntil: r.old_until,
      deviceEvents: r.device_events === true,
      recent: recent.map((d) => ({ event: d.event, status: d.last_status, deliveredAt: d.delivered_at, attempts: d.attempts, error: d.last_error, at: d.created_at })),
    });
  }
  return out;
}

/** A delivery that used its attempts (bind MAX_ATTEMPTS first) and was never delivered. */
const FAILED = "delivered_at IS NULL AND attempts >= ?";

/**
 * Send failed deliveries again, by a manager's hand: all the same payload (the event keeps its id), attempts counted from
 * nothing, due now. One address at a time (`endpointId`), or one delivery (`deliveryId`). Only this venue's: a delivery is found
 * through its address's venue, never by its id alone. One statement does the claiming, so pressing it twice, or two managers at
 * once, sends it again once: the second finds it already waiting (`requeued` 0). An address turned off is refused first (its
 * deliveries would not be sent): turn it back on, which is a decision of its own. `NOT_FOUND`: no such delivery or address at
 * the venue (another venue's is the same answer). At most REDELIVER_AT_MOST, oldest first, to a request.
 */
export async function redeliverFailed(
  venueId: number,
  target: { deliveryId: number } | { endpointId: number },
  now = new Date()
): Promise<{ ok: true; requeued: number } | { ok: false; reason: "NOT_FOUND" | "ENDPOINT_OFF" }> {
  const db = getDb();
  const byDelivery = "deliveryId" in target;
  const row = (await db
    .prepare(
      byDelivery
        ? "SELECT e.id, e.active FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id WHERE d.id = ? AND e.venue_id = ?"
        : "SELECT e.id, e.active FROM webhook_endpoints e WHERE e.id = ? AND e.venue_id = ?"
    )
    .get(byDelivery ? target.deliveryId : target.endpointId, venueId)) as { id: number; active: number } | undefined;
  if (!row) return { ok: false, reason: "NOT_FOUND" };
  if (row.active !== 1) return { ok: false, reason: "ENDPOINT_OFF" };
  const stamp = now.toISOString().replace("T", " ").slice(0, 19);
  const done = (await db
    .prepare(
      // The failed test is on the row being changed itself, so that of two requests at once the second, finding the row already
      // changed when it gets to it, changes nothing.
      `UPDATE webhook_deliveries SET attempts = 0, next_at = ?, redeliveries = redeliveries + 1, redelivered_at = ?
        WHERE ${FAILED} AND id IN (SELECT d.id FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id
                                    WHERE e.venue_id = ? AND e.active = 1 AND ${byDelivery ? "d.id = ?" : "d.endpoint_id = ?"} ORDER BY d.id LIMIT ?)
        RETURNING id`
    )
    .all(stamp, stamp, MAX_ATTEMPTS, venueId, byDelivery ? target.deliveryId : target.endpointId, REDELIVER_AT_MOST)) as { id: number }[];
  return { ok: true, requeued: done.length };
}

/**
 * Queue one event for the venue's addresses: every address for a booking's four events and a ping, only those that asked for the
 * devices' events (DEVICE_EVENTS). Each is sent the same `id` and `created` as the change log keeps (lib/api-changes.ts).
 */
async function queue(
  venueId: number,
  event: WebhookEvent,
  data: Record<string, unknown>,
  opts: { onlyEndpoint?: number; eventId?: string; created?: string; test?: boolean } = {}
): Promise<number> {
  const db = getDb();
  const only = opts.onlyEndpoint;
  const devices = DEVICE_EVENTS.includes(event) ? " AND e.device_events" : "";
  const endpoints = (await db
    .prepare(`SELECT e.id FROM webhook_endpoints e WHERE e.venue_id = ? AND e.active = 1 AND ${OWNER_CURRENT("e")}${devices}${only ? " AND e.id = ?" : ""}`)
    .all(...(only ? [venueId, only] : [venueId]))) as { id: number }[];
  const id = opts.eventId ?? `evt_${crypto.randomBytes(12).toString("hex")}`;
  const created = opts.created ?? new Date().toISOString();
  for (const e of endpoints) {
    // `test` comes after `data`'s siblings, added 2026-11-23: true for an event about a test booking (one a test key made, or made before going live).
    const payload = JSON.stringify({ id, type: event, created, test: opts.test === true, data });
    await db.prepare("INSERT INTO webhook_deliveries (endpoint_id, event, payload) VALUES (?, ?, ?)").run(e.id, event, payload);
  }
  return endpoints.length;
}

/** An event found by a sweep: into the change log, then to the addresses, with the one id. */
async function emit(
  venueId: number,
  event: Exclude<WebhookEvent, "ping">,
  data: Record<string, unknown>,
  reduced: Record<string, unknown>,
  opts: { bookingId?: number; test?: boolean } = {}
): Promise<number> {
  const logged = await recordChange({ venueId, type: event, reduced, bookingId: opts.bookingId ?? null, test: opts.test === true });
  return queue(venueId, event, data, { eventId: logged.eventId, created: logged.created, test: opts.test });
}

/** A test message to one address, to see the receiver works. */
export async function pingEndpoint(id: number, venueId: number): Promise<boolean> {
  return (await queue(venueId, "ping", { message: `A test from ${siteName()}.` }, { onlyEndpoint: id })) > 0;
}

interface SeenRow {
  id: number;
  status: string;
  payment_status: string;
  date: string;
  start_min: number;
  end_min: number;
  court_id: number;
  created_at: string;
  arrived: boolean;
  no_show: number;
  seen: string | null;
}

// `a` (arrived) and `n` (marked a no-show) were added on 2026-11-23: a state written before them has neither, and is not taken to say
// that the booking had not arrived (which would tell of every arrival already made).
const stateOf = (r: SeenRow) =>
  JSON.stringify({ s: r.status, p: r.payment_status, d: r.date, m: [r.start_min, r.end_min], c: r.court_id, a: r.arrived === true ? 1 : 0, n: r.no_show === 1 ? 1 : 0 });

/**
 * Compare each booking at venues with webhooks, or with a key that reads them (read, write or occupancy, for the change log), from
 * yesterday to four months ahead, with what was last sent, and queue an event for what changed; then what else occupies their courts
 * (`sweepOccupancy`). A booking never seen and made more than two days ago (from before the webhook was added) is noted without an
 * event.
 */
export async function sweepWebhookEvents(now = new Date()): Promise<number> {
  const db = getDb();
  const venues = (await db
    .prepare(
      `SELECT e.venue_id FROM webhook_endpoints e WHERE e.active = 1 AND ${OWNER_CURRENT("e")}
       UNION SELECT k.venue_id FROM venue_api_keys k WHERE k.revoked_at IS NULL AND k.scope IN ('occupancy', 'read', 'write') AND ${OWNER_CURRENT("k")}`
    )
    .all()) as { venue_id: number }[];
  if (venues.length === 0) return 0;
  const today = now.toISOString().slice(0, 10);
  const recent = new Date(now.getTime() - 2 * 86_400_000).toISOString().replace("T", " ").slice(0, 19);
  let queued = 0;
  for (const { venue_id } of venues) {
    const rows = (await db
      .prepare(
        `SELECT b.id, b.status, b.payment_status, b.date, b.start_min, b.end_min, b.court_id, b.created_at, b.no_show,
                ci.checked_in_at IS NOT NULL AS arrived, w.state AS seen
           FROM bookings b JOIN courts c ON c.id = b.court_id LEFT JOIN webhook_seen w ON w.booking_id = b.id
           LEFT JOIN check_ins ci ON ci.booking_id = b.id
          WHERE c.venue_id = ? AND b.demo = 0 AND b.date BETWEEN ? AND ?`
      )
      .all(venue_id, addDays(today, -1), addDays(today, 120))) as SeenRow[];
    const changed: { r: SeenRow; state: string; events: Exclude<WebhookEvent, "ping">[] }[] = [];
    for (const r of rows) {
      const state = stateOf(r);
      if (r.seen === state) continue;
      const events: Exclude<WebhookEvent, "ping">[] = [];
      if (r.seen === null) {
        if (r.created_at >= recent && r.status === "confirmed") events.push("booking.created");
        // Booked and checked in between two sweeps (a walk-in at the desk): told of both.
        if (events.length > 0 && r.arrived === true) events.push("booking.arrived");
      } else {
        const was = JSON.parse(r.seen) as { s: string; p: string; d: string; m?: number[]; c: number; a?: number; n?: number };
        if (was.s !== r.status && r.status === "cancelled") events.push("booking.cancelled");
        else if (was.p !== r.payment_status && r.payment_status === "paid") events.push("booking.paid");
        else if (was.d !== r.date || was.m?.[0] !== r.start_min || was.m?.[1] !== r.end_min || was.c !== r.court_id) events.push("booking.changed");
        // Somebody arrived (by any channel), or staff marked it a no-show: told once each, after what else changed.
        if (was.a === 0 && r.arrived === true && r.status === "confirmed") events.push("booking.arrived");
        if (was.n === 0 && r.no_show === 1 && r.status === "confirmed") events.push("booking.no_show");
      }
      changed.push({ r, state, events });
    }
    // The bookings to tell of, as the API gives them, read together: one set of queries for the venue's whole sweep.
    const sending = changed.filter((c) => c.events.length > 0).map((c) => c.r.id);
    const found = await findBookingsByIds(sending);
    const byCode = new Map((await apiBookingsOf(venue_id, found)).map((b) => [b.code, b]));
    const byId = new Map(found.map((b) => [b.id, byCode.get(b.code)]));
    for (const { r, state, events } of changed) {
      const booking = events.length > 0 ? byId.get(r.id) : undefined;
      if (booking)
        for (const event of events)
          queued += await emit(venue_id, event, { booking }, { booking: apiBookingReduced(booking, r.id) }, { bookingId: r.id, test: booking.test === true });
      await db
        .prepare("INSERT INTO webhook_seen (booking_id, state) VALUES (?, ?) ON CONFLICT (booking_id) DO UPDATE SET state = excluded.state")
        .run(r.id, state);
    }
    queued += await sweepOccupancy(venue_id, now);
  }
  return queued;
}

/**
 * What else occupies the venue's courts from yesterday to four months ahead (lib/occupancy.ts), compared with what was last told
 * (`occupancy_seen`): `occupancy.created` for one new since the last sweep, `occupancy.changed` for one whose court, time, buffers or
 * places moved, `occupancy.cancelled` for one that no longer holds the court (cancelled, removed, lapsed), sent as it last was. One
 * never seen whose first claim was made more than two days ago is noted without an event, as a booking is. A block revised by
 * staff is written again, so it arrives as cancelled and created.
 */
export async function sweepOccupancy(venueId: number, now = new Date()): Promise<number> {
  const db = getDb();
  const today = now.toISOString().slice(0, 10);
  const from = new Date(`${addDays(today, -1)}T00:00:00Z`);
  const to = new Date(`${addDays(today, 121)}T00:00:00Z`);
  const recent = now.getTime() - 2 * 86_400_000;
  const live = (await occupanciesIn(venueId, { from, to })).items;
  const seen = (await db.prepare("SELECT kind, source_id, state, data, starts_at, ends_at FROM occupancy_seen WHERE venue_id = ?").all(venueId)) as {
    kind: string;
    source_id: number;
    state: string;
    data: string;
    starts_at: string | Date;
    ends_at: string | Date | null;
  }[];
  const seenBy = new Map(seen.map((s) => [`${s.kind}:${s.source_id}`, s]));
  const note = (o: (typeof live)[number]) =>
    db
      .prepare(
        `INSERT INTO occupancy_seen (kind, source_id, venue_id, state, data, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?::timestamptz, ?::timestamptz)
         ON CONFLICT (kind, source_id) DO UPDATE SET state = excluded.state, data = excluded.data, starts_at = excluded.starts_at, ends_at = excluded.ends_at, venue_id = excluded.venue_id`
      )
      .run(o.key.kind, o.key.sourceId, venueId, o.state, JSON.stringify(o.item), new Date(o.startsMs).toISOString(), o.endsMs === null ? null : new Date(o.endsMs).toISOString());
  let queued = 0;
  const tell = (event: "occupancy.created" | "occupancy.changed" | "occupancy.cancelled", occupancy: Occupancy) =>
    emit(venueId, event, { occupancy }, { occupancy });
  const present = new Set<string>();
  for (const o of live) {
    const key = `${o.key.kind}:${o.key.sourceId}`;
    present.add(key);
    const was = seenBy.get(key);
    if (was?.state === o.state) continue;
    if (!was) {
      if (o.madeAt >= recent) queued += await tell("occupancy.created", o.item);
    } else queued += await tell("occupancy.changed", o.item);
    await note(o);
  }
  for (const s of seen) {
    if (present.has(`${s.kind}:${s.source_id}`)) continue;
    // Moved past the window's end: nothing to judge by until it comes into it.
    if (new Date(s.starts_at).getTime() >= to.getTime()) continue;
    const ends = s.ends_at === null ? null : new Date(s.ends_at).getTime();
    // Over before the window: let it go quietly. Otherwise it no longer holds the court: cancelled, as it last was.
    if (ends === null || ends >= from.getTime()) queued += await tell("occupancy.cancelled", { ...(JSON.parse(s.data) as Occupancy), status: "cancelled" });
    await db.prepare("DELETE FROM occupancy_seen WHERE kind = ? AND source_id = ?").run(s.kind, s.source_id);
  }
  return queued;
}

export function signature(secret: string, body: string, at: number): string {
  return signatures([secret], body, at);
}

/**
 * The signature header with one `v1=` per secret, the current one first: `t=<at>,v1=<new>,v1=<old>` while a rotated secret is still in
 * its overlap, as Stripe signs during a secret's roll. A receiver accepts the message when any `v1` matches its own secret.
 */
export function signatures(secrets: string[], body: string, at: number): string {
  return [`t=${at}`, ...secrets.map((secret) => `v1=${crypto.createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`)].join(",");
}

const NOT_PUBLIC = "The address does not lead to the public internet.";

/**
 * Where a webhook's host is, for the connection itself: every address the
 * name resolves to must be public, and the connection is made to one of
 * exactly those. Checking with one lookup and connecting after another would
 * let a name that changes in between reach the server's own network.
 */
export function pinnedLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void
): void {
  dns.promises
    .lookup(hostname, { all: true })
    .then((all) => {
      const found = options.family === 4 || options.family === 6 ? all.filter((a) => a.family === options.family) : all;
      if (found.length === 0 || all.some((a) => isPrivate(a.address))) return callback(Object.assign(new Error(NOT_PUBLIC), { code: "ENOTPUBLIC" }), []);
      if (options.all) callback(null, found);
      else callback(null, found[0].address, found[0].family);
    })
    .catch((err: NodeJS.ErrnoException) => callback(err, []));
}

/** How a delivery goes out: one HTTPS POST, its status. A seam for the tests. */
export const transport = {
  post(url: URL, headers: Record<string, string>, body: string, timeoutMs = 10_000): Promise<number> {
    // An address written as a number is not looked up: it is judged as it is.
    if (net.isIP(url.hostname.replace(/^\[|\]$/g, "")) && isPrivate(url.hostname)) return Promise.reject(new Error(NOT_PUBLIC));
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: url.hostname.replace(/^\[|\]$/g, ""),
          port: url.port || 443,
          path: `${url.pathname}${url.search}`,
          method: "POST",
          headers: { ...headers, "Content-Length": Buffer.byteLength(body) },
          lookup: pinnedLookup as never,
          signal: AbortSignal.timeout(timeoutMs),
        },
        (res) => {
          // Redirects are not followed: the status is the answer.
          res.resume();
          resolve(res.statusCode ?? 0);
        }
      );
      req.on("error", reject);
      req.end(body);
    });
  },
};

/** Send what is due; retry what failed, later. */
export async function deliverWebhooks(now = new Date()): Promise<{ sent: number; failed: number }> {
  const db = getDb();
  const stamp = now.toISOString().replace("T", " ").slice(0, 19);
  const due = (await db
    .prepare(
      `SELECT d.id, d.payload, d.attempts, e.id AS endpoint_id, e.venue_id, e.url, e.secret, e.failing_since,
              CASE WHEN e.old_secret_until > ? THEN e.old_secret END AS old_secret
         FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id
        WHERE d.delivered_at IS NULL AND d.attempts < ? AND d.next_at <= ? AND e.active = 1 AND ${OWNER_CURRENT("e")}
        ORDER BY d.id LIMIT 100`
    )
    .all(stamp, MAX_ATTEMPTS, stamp)) as {
    id: number;
    payload: string;
    attempts: number;
    endpoint_id: number;
    venue_id: number;
    url: string;
    secret: string;
    failing_since: string | null;
    old_secret: string | null;
  }[];
  let sent = 0;
  let failed = 0;
  // Each one is claimed before it goes, by moving when it is next due past
  // the send's own time limit: another instance delivering at the same moment
  // finds it taken, and one that dies mid-send leaves it to be tried again.
  const claim = db.prepare(
    "UPDATE webhook_deliveries SET next_at = ? WHERE id = ? AND delivered_at IS NULL AND next_at <= ? RETURNING id"
  );
  const held = new Date(now.getTime() + 2 * 60_000).toISOString().replace("T", " ").slice(0, 19);
  for (const d of due) {
    if (!(await claim.get(held, d.id, stamp))) continue;
    let status: number | null = null;
    let error: string | null = null;
    const secret = unseal(d.secret);
    // During a rotation's overlap, a second signature with the old secret (one that cannot be read is left out, never fatal).
    const old = d.old_secret ? unseal(d.old_secret) : null;
    try {
      if (!secret) throw new Error("The signing secret cannot be read on this install. Add the address again.");
      const at = Math.floor(now.getTime() / 1000);
      status = await transport.post(
        new URL(d.url),
        { "Content-Type": "application/json", "User-Agent": `${siteName()}-Webhooks/1`, "MySenam-Signature": signatures(old ? [secret, old] : [secret], d.payload, at) },
        d.payload
      );
      if (status < 200 || status >= 300) error = `Answered ${status}`;
    } catch (err) {
      error = err instanceof Error ? err.message.slice(0, 300) : "Could not be reached";
    }
    if (!error) {
      await db
        .prepare("UPDATE webhook_deliveries SET delivered_at = ?, attempts = attempts + 1, last_status = ?, last_error = NULL, last_attempt_at = ? WHERE id = ?")
        .run(stamp, status, stamp, d.id);
      await db.prepare("UPDATE webhook_endpoints SET failing_since = NULL WHERE id = ?").run(d.endpoint_id);
      sent++;
      continue;
    }
    failed++;
    const wait = Math.min(2 ** d.attempts, 360) * 60_000;
    await db
      .prepare("UPDATE webhook_deliveries SET attempts = attempts + 1, last_status = ?, last_error = ?, last_attempt_at = ?, next_at = ? WHERE id = ?")
      .run(status, error, stamp, new Date(now.getTime() + wait).toISOString().replace("T", " ").slice(0, 19), d.id);
    if (!d.failing_since) {
      await db.prepare("UPDATE webhook_endpoints SET failing_since = ? WHERE id = ?").run(stamp, d.endpoint_id);
    } else if (Date.parse(`${d.failing_since.replace(" ", "T")}Z`) < now.getTime() - 86_400_000) {
      const off = await db.prepare("UPDATE webhook_endpoints SET active = 0 WHERE id = ? AND active = 1").run(d.endpoint_id);
      if (off.changes === 1)
        await tellVenueStaffEach(d.venue_id, (t) => ({
          subject: t("r9d.hook.s"),
          body: t("r9d.hook.b", { url: d.url, error, place: `${t("sh.tab.venuesStaff")} → ${t("int.title")}` }),
        }));
    }
  }
  return { sent, failed };
}

export async function runWebhooks(now = new Date()): Promise<void> {
  await sweepWebhookEvents(now);
  await deliverWebhooks(now);
  // The change log keeps a week (lib/api-changes.ts).
  await purgeChanges(now);
}

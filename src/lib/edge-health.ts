import { getDb } from "./db";

export const EDGE_STATES = ["checked", "override", "fault", "not_checked"] as const;
export type EdgeState = typeof EDGE_STATES[number];
export type EdgeReport = {
  version: string;
  mode: "dry_run" | "apply";
  pollSeconds: number;
  snapshot: "ok" | "unavailable";
  circuits: { id: string; state: EdgeState }[];
};
export type EdgeGateway = {
  keyId: number;
  name: string;
  /** Reported with a venue-wide occupancy key rather than a gateway's own health key (ADR 0106): it works, and should be replaced. */
  broad: boolean;
  status: "disabled" | "waiting" | "stale" | "degraded" | "reporting";
  lastSeenMs: number | null;
  report: EdgeReport | null;
};
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(v, k));
export function parseEdgeReport(raw: unknown): EdgeReport | null {
  if (!obj(raw) || !exact(raw, ["version", "mode", "pollSeconds", "snapshot", "circuits"])) return null;
  if (typeof raw.version !== "string" || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(raw.version)) return null;
  if (raw.mode !== "dry_run" && raw.mode !== "apply") return null;
  if (typeof raw.pollSeconds !== "number" || !Number.isInteger(raw.pollSeconds) || raw.pollSeconds < 15 || raw.pollSeconds > 300) return null;
  if (raw.snapshot !== "ok" && raw.snapshot !== "unavailable") return null;
  if (!Array.isArray(raw.circuits) || raw.circuits.length < 1 || raw.circuits.length > 64) return null;
  const seen = new Set<string>();
  const circuits: EdgeReport["circuits"] = [];
  for (const c of raw.circuits) {
    if (!obj(c) || !exact(c, ["id", "state"]) || typeof c.id !== "string" || !/^[a-z][a-z0-9_-]{0,47}$/.test(c.id) || seen.has(c.id)) return null;
    if (typeof c.state !== "string" || !(EDGE_STATES as readonly string[]).includes(c.state)) return null;
    if (raw.snapshot === "unavailable" && c.state !== "not_checked") return null;
    seen.add(c.id);
    circuits.push({ id: c.id, state: c.state as EdgeState });
  }
  return { version: raw.version, mode: raw.mode, pollSeconds: raw.pollSeconds, snapshot: raw.snapshot, circuits };
}
export function edgeStatus(enabled: boolean, last: number | null, report: EdgeReport | null, now = Date.now()): EdgeGateway["status"] {
  if (!enabled) return "disabled";
  if (last === null || !report) return "waiting";
  if (now - last > Math.max(120, report.pollSeconds * 3 + 60) * 1000) return "stale";
  if (report.snapshot !== "ok" || report.circuits.some(c => c.state === "fault" || c.state === "not_checked")) return "degraded";
  return "reporting";
}
/**
 * A key that may report: a gateway's own health key (ADR 0106, registered when the gateway is made: lib/venue-gateways.ts), or a
 * venue-owned occupancy key registered by hand, as every gateway was before it had keys of its own.
 */
const eligible = "k.scope IN ('occupancy', 'health') AND k.ownership = 'venue' AND k.revoked_at IS NULL";
/** Register a venue-wide occupancy key as a gateway's (the older way; a gateway made under Gateways has its own health key). */
export async function registerEdgeGateway(venueId: number, keyId: number): Promise<boolean> {
  const result = await getDb().prepare(
    `INSERT INTO edge_gateways (key_id)
      SELECT k.id FROM venue_api_keys k WHERE k.id = ? AND k.venue_id = ? AND ${eligible} AND k.scope = 'occupancy' AND k.gateway_id IS NULL
      ON CONFLICT (key_id) DO NOTHING`
  ).run(keyId, venueId);
  return result.changes === 1;
}
export async function removeEdgeGateway(venueId: number, keyId: number): Promise<boolean> {
  return (await getDb().prepare(
    "DELETE FROM edge_gateways WHERE key_id IN (SELECT id FROM venue_api_keys WHERE id = ? AND venue_id = ?)"
  ).run(keyId, venueId)).changes === 1;
}
export async function edgeGateways(venueId: number, now = Date.now()): Promise<EdgeGateway[]> {
  const rows = await getDb().prepare(
    `SELECT k.id, COALESCE(g.name, k.name) AS name, k.scope, e.last_seen_ms, e.report,
      (${eligible} AND v.suspended_at IS NULL AND b.suspended_at IS NULL) AS enabled
      FROM edge_gateways e JOIN venue_api_keys k ON k.id = e.key_id
      JOIN venues v ON v.id = k.venue_id LEFT JOIN businesses b ON b.id = v.business_id
      LEFT JOIN venue_gateways g ON g.id = k.gateway_id
      WHERE k.venue_id = ? ORDER BY k.id DESC`
  ).all(venueId) as { id: number; name: string; scope: string; last_seen_ms: number | null; report: unknown; enabled: boolean }[];
  return rows.map(r => {
    const report = parseEdgeReport(typeof r.report === "string" ? JSON.parse(r.report) : r.report);
    const last = r.last_seen_ms === null ? null : Number(r.last_seen_ms);
    return { keyId: r.id, name: r.name, broad: r.scope === "occupancy", lastSeenMs: last, report, status: edgeStatus(r.enabled, last, report, now) };
  });
}
/** No client timestamp, venue ID, secret, or arbitrary diagnostic text is accepted.
 * One row per explicitly registered key. Database receipt time and atomic throttling.
 */
export async function receiveEdgeReport(venueId: number, keyId: number, report: EdgeReport): Promise<"accepted" | "limited" | "missing"> {
  const result = await getDb().prepare(
    `UPDATE edge_gateways e SET report = ?::jsonb, last_seen_ms = (extract(epoch FROM clock_timestamp()) * 1000)::bigint
     FROM venue_api_keys k JOIN venues v ON v.id = k.venue_id LEFT JOIN businesses b ON b.id = v.business_id
     WHERE e.key_id = k.id AND k.id = ? AND k.venue_id = ? AND ${eligible}
       AND v.suspended_at IS NULL AND b.suspended_at IS NULL
       AND (e.last_seen_ms IS NULL OR e.last_seen_ms <= (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 10000)`
  ).run(JSON.stringify(report), keyId, venueId);
  if (result.changes === 1) return "accepted";
  const row = await getDb().prepare(
    `SELECT e.key_id FROM edge_gateways e JOIN venue_api_keys k ON k.id = e.key_id
     JOIN venues v ON v.id = k.venue_id LEFT JOIN businesses b ON b.id = v.business_id
     WHERE k.id = ? AND k.venue_id = ? AND ${eligible} AND v.suspended_at IS NULL AND b.suspended_at IS NULL`
  ).get(keyId, venueId);
  return row ? "limited" : "missing";
}

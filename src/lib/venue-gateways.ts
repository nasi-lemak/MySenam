import { getDb, withTransaction } from "./db";
import { listApiKeys, mintKey, type ApiKey } from "./api-keys";

/**
 * A venue's gateways and their own credentials (ADR 0106; docs/integrations/external-api.md#gateway-credentials; migration
 * 0463). A gateway is a box at the venue (the edge package, or an integrator's controller) that calls MySenam outbound and
 * accepts nothing inbound. Instead of one venue-wide key for everything it does, it holds one key per capability it needs, each
 * for the courts or door approved for it:
 *
 * - `occupancy`: reads what occupies its courts (`GET /venue`, `/bookings`, `/occupancy` and `/changes`, each kept to those
 *   courts; never a name, number or email, as any occupancy key);
 * - `health`: reports its latest cycle (`POST /api/v1/edge/heartbeat`) and reads nothing;
 * - `entry`: asks who may come in at its one door (`/api/v1/entry/*`), bound to it as a door's key may be (migration 0460).
 *
 * Every key is the venue's own (it outlives whoever set the gateway up), kept as its hash, rotated and revoked on its own with
 * the API keys' own actions; decommissioning the gateway revokes all of its keys at once and removes its health report. Made,
 * added to and decommissioned by a manager, logged as an integration change. MySenam sends a gateway no command and opens no
 * connection to it.
 */

export const MAX_GATEWAYS = 20;
export const GATEWAY_CAPABILITIES = ["occupancy", "health", "entry"] as const;
export type GatewayCapability = (typeof GATEWAY_CAPABILITIES)[number];

export interface Gateway {
  id: number;
  name: string;
  createdAt: string;
  decommissionedAt: string | null;
  decommissionedBy: string | null;
  /** Its keys, live and revoked, newest first (the API keys' own records: prefix, last used, rotation). */
  credentials: ApiKey[];
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

export async function listGateways(venueId: number): Promise<Gateway[]> {
  const rows = (await getDb()
    .prepare("SELECT id, name, created_at, decommissioned_at, decommissioned_by FROM venue_gateways WHERE venue_id = ? ORDER BY decommissioned_at IS NOT NULL, id DESC")
    .all(venueId)) as { id: number; name: string; created_at: unknown; decommissioned_at: unknown; decommissioned_by: string | null }[];
  const keys = (await listApiKeys(venueId)).filter((k) => k.gatewayId !== null);
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    createdAt: iso(g.created_at),
    decommissionedAt: g.decommissioned_at ? iso(g.decommissioned_at) : null,
    decommissionedBy: g.decommissioned_by,
    credentials: keys.filter((k) => k.gatewayId === g.id),
  }));
}

/** What a gateway may do, as asked: occupancy for some of the venue's courts, health, entry at one door. */
export interface CapabilityInput {
  occupancy?: { courts: unknown } | null;
  health?: boolean;
  entry?: { door: unknown } | null;
}

type Checked = { capability: GatewayCapability; courts: number[]; door: number | null };

const ids = (raw: unknown): number[] | null =>
  Array.isArray(raw) && raw.every((x) => Number.isInteger(x) && (x as number) > 0) ? [...new Set(raw as number[])] : null;

/** The capabilities asked, each checked against the venue's own courts. */
async function check(venueId: number, input: CapabilityInput): Promise<Checked[] | { error: string }> {
  const out: Checked[] = [];
  const venueCourts = new Set(
    ((await getDb().prepare("SELECT id FROM courts WHERE venue_id = ?").all(venueId)) as { id: number }[]).map((c) => c.id)
  );
  if (input.occupancy) {
    const courts = ids(input.occupancy.courts);
    if (!courts || courts.length === 0) return { error: "Choose the courts this gateway reads." };
    if (courts.some((c) => !venueCourts.has(c))) return { error: "A court chosen is not one of this venue's." };
    out.push({ capability: "occupancy", courts: courts.sort((a, b) => a - b), door: null });
  }
  if (input.health === true) out.push({ capability: "health", courts: [], door: null });
  if (input.entry) {
    const door = Number.isInteger(input.entry.door) ? (input.entry.door as number) : NaN;
    if (!venueCourts.has(door)) return { error: "Choose the door (court or resource) this gateway lets people in at." };
    out.push({ capability: "entry", courts: [], door });
  }
  if (out.length === 0) return { error: "Choose at least one thing the gateway does: read occupancy, report its health or let people in." };
  return out;
}

/** One key for one capability, inside the caller's transaction. */
async function insertKey(venueId: number, gateway: { id: number; name: string }, c: Checked, adminId: number | null): Promise<{ capability: GatewayCapability; key: string; keyId: number }> {
  const db = getDb();
  const { key, prefix, hash } = mintKey(c.capability);
  const label = { occupancy: "occupancy", health: "health", entry: "entry" }[c.capability];
  const row = (await db
    .prepare(
      `INSERT INTO venue_api_keys (venue_id, name, prefix, key_hash, scope, admin_id, ownership, owner_admin_id, test, entry_court_id, gateway_id)
       VALUES (?, ?, ?, ?, ?, ?, 'venue', NULL, false, ?, ?) RETURNING id`
    )
    .get(venueId, `${gateway.name}: ${label}`.slice(0, 60), prefix, hash, c.capability, adminId, c.door, gateway.id)) as { id: number };
  for (const court of c.courts) await db.prepare("INSERT INTO venue_api_key_courts (key_id, court_id) VALUES (?, ?)").run(row.id, court);
  // Its health is shown from the start: waiting until the gateway's first report.
  if (c.capability === "health") await db.prepare("INSERT INTO edge_gateways (key_id) VALUES (?) ON CONFLICT (key_id) DO NOTHING").run(row.id);
  return { capability: c.capability, key, keyId: row.id };
}

const describe = (c: Checked) =>
  c.capability === "occupancy" ? `occupancy of courts ${c.courts.join(", ")}` : c.capability === "entry" ? `entry at door ${c.door}` : "health reports";

export type GatewayResult =
  | { ok: true; gateway: Gateway; secrets: { capability: GatewayCapability; key: string }[]; detail: string }
  | { ok: false; error: string; status: number };

/** A new gateway with a key for each capability asked: the keys returned this once. */
export async function createGateway(venueId: number, input: { name: unknown } & CapabilityInput, admin: { id: number | null; name: string }): Promise<GatewayResult> {
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  if (name.length < 2) return { ok: false, error: "Name the gateway after where it is (Hall A cabinet).", status: 400 };
  const checked = await check(venueId, input);
  if ("error" in checked) return { ok: false, error: checked.error, status: 400 };
  const made = await withTransaction(async () => {
    const db = getDb();
    // Counted under the venue's row, so two made at once never pass the limit together.
    await db.prepare("SELECT id FROM venues WHERE id = ? FOR UPDATE").get(venueId);
    const live = (await db.prepare("SELECT COUNT(*)::int AS n FROM venue_gateways WHERE venue_id = ? AND decommissioned_at IS NULL").get(venueId)) as { n: number };
    if (Number(live.n) >= MAX_GATEWAYS) return null;
    const g = (await db.prepare("INSERT INTO venue_gateways (venue_id, name, admin_id) VALUES (?, ?, ?) RETURNING id").get(venueId, name, admin.id)) as { id: number };
    const secrets = [];
    for (const c of checked) secrets.push(await insertKey(venueId, { id: g.id, name }, c, admin.id));
    return { id: g.id, secrets };
  });
  if (!made) return { ok: false, error: `${MAX_GATEWAYS} gateways at most. Decommission one first.`, status: 409 };
  const gateway = (await listGateways(venueId)).find((g) => g.id === made.id)!;
  return {
    ok: true,
    gateway,
    secrets: made.secrets.map(({ capability, key }) => ({ capability, key })),
    detail: `Gateway made: ${name} (${checked.map(describe).join("; ")}), by ${admin.name}`,
  };
}

/** A key for a capability the gateway has no live key for (one was revoked, or it takes on a new job): returned this once. */
export async function addGatewayCredential(
  venueId: number,
  gatewayId: number,
  input: CapabilityInput,
  admin: { id: number | null; name: string }
): Promise<GatewayResult> {
  const checked = await check(venueId, input);
  if ("error" in checked) return { ok: false, error: checked.error, status: 400 };
  if (checked.length !== 1) return { ok: false, error: "Add one key at a time.", status: 400 };
  const c = checked[0];
  const done = await withTransaction(async () => {
    const db = getDb();
    const g = (await db.prepare("SELECT id, name FROM venue_gateways WHERE id = ? AND venue_id = ? AND decommissioned_at IS NULL FOR UPDATE").get(gatewayId, venueId)) as
      | { id: number; name: string }
      | undefined;
    if (!g) return "missing" as const;
    const has = await db.prepare("SELECT 1 FROM venue_api_keys WHERE gateway_id = ? AND scope = ? AND revoked_at IS NULL").get(g.id, c.capability);
    if (has) return "has" as const;
    return { name: g.name, secret: await insertKey(venueId, g, c, admin.id) };
  });
  if (done === "missing") return { ok: false, error: "Gateway not found, or decommissioned.", status: 404 };
  if (done === "has") return { ok: false, error: "The gateway has a working key for that already: rotate it, or revoke it first.", status: 409 };
  const gateway = (await listGateways(venueId)).find((g) => g.id === gatewayId)!;
  return { ok: true, gateway, secrets: [{ capability: done.secret.capability, key: done.secret.key }], detail: `Gateway ${done.name}: key added for ${describe(c)}, by ${admin.name}` };
}

/**
 * Decommission a gateway: every key it holds stops at once (an old key a rotation replaced included), its health report goes,
 * and it stays listed as decommissioned, by whom and when. Its keys are not deleted, so the door events and the activity log
 * keep naming them. Asked again, nothing more happens.
 */
export async function decommissionGateway(venueId: number, gatewayId: number, admin: { id: number | null; name: string }): Promise<{ ok: true; detail: string; revoked: number } | { ok: false; error: string; status: number }> {
  return withTransaction(async () => {
    const db = getDb();
    const g = (await db.prepare("SELECT id, name, decommissioned_at FROM venue_gateways WHERE id = ? AND venue_id = ? FOR UPDATE").get(gatewayId, venueId)) as
      | { id: number; name: string; decommissioned_at: unknown }
      | undefined;
    if (!g) return { ok: false as const, error: "Gateway not found.", status: 404 };
    if (g.decommissioned_at) return { ok: true as const, detail: `Gateway ${g.name} was already decommissioned`, revoked: 0 };
    const revoked = await db
      .prepare(
        `UPDATE venue_api_keys SET revoked_at = datetime('now'), old_key_hash = NULL, old_prefix = NULL, old_key_until = NULL
          WHERE gateway_id = ? AND venue_id = ? AND revoked_at IS NULL`
      )
      .run(g.id, venueId);
    await db.prepare("DELETE FROM edge_gateways WHERE key_id IN (SELECT id FROM venue_api_keys WHERE gateway_id = ?)").run(g.id);
    await db.prepare("UPDATE venue_gateways SET decommissioned_at = now(), decommissioned_by = ? WHERE id = ?").run(admin.name.slice(0, 120), g.id);
    return { ok: true as const, detail: `Gateway decommissioned: ${g.name}, ${revoked.changes} key(s) revoked, by ${admin.name}`, revoked: revoked.changes };
  });
}

# ADR 0106: A gateway has credentials of its own, one capability each, scoped to what it was approved for

- **Status:** current, decided 2026-12-15 (the owner's decision D12 in the
  [PR integration review](../../audits/pr-integration-2026-12-15.md)); built in migration
  0463. The server contract a gateway follows is in
  [gateway credentials](../../integrations/external-api.md#gateway-credentials). Extends the
  venue's API keys ([ADR 0064](0064-credentials-follow-their-owners-two-factor-by-default-and-counted-attempts.md)) and the door's key
  ([ADR 0090](0090-a-venues-door-asks-mysenam-who-may-enter.md)); no parallel credential
  system.
- **Context:** a venue-side gateway (MySenam Edge, or a venue's own controller) used a
  venue-wide occupancy key: one copied key read every court's occupancy and reported
  health; revoking it stopped everything the venue had given it; and nothing said which
  gateway a key was on.

## Decision

- **A gateway is a record** (`venue_gateways`: name, who made it, when; decommissioned by
  whom and when) holding **one key per capability**: *occupancy* (reads what occupies the
  courts chosen for it, `venue_api_key_courts`, and no other court), *health* (scope
  `health`: only `POST /api/v1/edge/heartbeat`, reads nothing) and *entry* (the door
  endpoints for its one door, `entry_court_id`). At most one working key per capability.
- **Keys are API keys:** SHA-256 hashed, shown once, prefix listed, last use recorded,
  rotated with the usual 24-hour overlap and revoked one at a time, each logged
  (`integration.changed`). They are the venue's, never a person's, are not reassigned and
  do not count against the venue's ten keys; at most 20 gateways a venue.
- **Scope is enforced by the server:** a gateway's occupancy key is accepted only by the
  routes that keep to its courts (`/venue`, `/bookings`, `/occupancy`, `/changes`, each
  filtered), never by `/availability`, MCP or the heartbeat; a health key by the heartbeat
  only; one with no courts left reads nothing, never the whole venue.
- **Decommissioning** revokes every key the gateway holds (a rotated key's old one
  included) and removes its health record; the record stays, so logs and door events keep
  their names.
- **Backward compatible:** the venue's own venue-wide occupancy keys and any-door entry
  keys keep working and are flagged *broad* on the integrations screen, the gateways list
  and the health list, with a nudge to replace them. A registered venue-wide occupancy key
  still reports health.
- **Outbound only:** a gateway calls MySenam; MySenam opens no port and sends no command.

## Consequences

- Managers onboard and decommission gateways under *Venues & staff → API and webhooks*
  (manager-only, `MANAGER_ONLY`).
- Nothing forces the replacement of broad keys (B193).
- MySenam Edge uses a gateway's keys one per job: `MYSENAM_IOT_KEY` (occupancy) for its
  reads, `MYSENAM_HEALTH_KEY` (health) for its heartbeat, required when its configuration
  says `credentials: "gateway"`, and `MYSENAM_ENTRY_KEY` in its separate door client; a
  single venue-wide occupancy key still works for reads and health
  ([Edge's keys](../../../edge/README.md#mysenam-keys); what it cannot check is B236).

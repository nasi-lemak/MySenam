/**
 * Whether the game settings built but not active are in use (docs/features/matchmaking.md#hosting-and-joining): constants
 * in code, with no environment variable, request or venue setting that turns them on. Kept apart from the libraries that
 * use them (which read the database) so staff screens can read them too: a setting not in use is not shown to venue staff
 * (B321), and what a venue saved before is kept as it is.
 *
 * Activation requires integrated settlement, expiry, terms, UI and notification review
 * (docs/audits/commercial-readiness-2026-12-18.md#activation-blockers).
 */
export const GAME_SHARE_DEADLINES_READY = false;
/** Nothing reads a venue's withdrawal cutoff to change a refund yet. */
export const GAME_WITHDRAWAL_CUTOFF_ACTIVE = false;

/** Explicit, account-keyed, device-only discovery shortcut. No dates, coordinates, participants or tokens. */
export interface SavedDiscovery { sport: string; area: string }
export function readSavedDiscovery(value: unknown): SavedDiscovery | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.sport !== "string" || !/^[a-z0-9_-]{1,40}$/.test(v.sport) || v.sport === "all") return null;
  if (typeof v.area !== "string" || v.area.length > 80) return null;
  return { sport: v.sport, area: v.area.trim() };
}
export function discoveryStorageKey(userId: number): string {
  return "mysenam.saved-discovery.v1." + userId;
}

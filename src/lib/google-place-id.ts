/** Only an opaque Google Place ID may cross the discovery/persistence boundary.
 * This validates shape, not ownership or existence at Google.
 */
export function readGooglePlaceId(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,1024}$/.test(value) ? value : null;
}

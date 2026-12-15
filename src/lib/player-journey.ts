/** Only public discovery choices travel between discovery modes. Never forward the current URL wholesale:
 * booking proofs, person IDs, payment links, host intent and mode-specific filters belong to their own routes. */
export type JourneyDestination = "/search" | "/classes" | "/games";
export type JourneyChoice = {
  sport?: string | null;
  date?: string | null;
  near?: { lat: number; lng: number; km: number; where?: string | null } | null;
  area?: string | null;
};

export function journeyHref(destination: JourneyDestination, choice: JourneyChoice): string {
  const q = new URLSearchParams();
  if (choice.sport && /^[a-z0-9_-]{1,40}$/.test(choice.sport)) q.set("sport", choice.sport);
  if (choice.date && /^\d{4}-\d{2}-\d{2}$/.test(choice.date)) q.set("date", choice.date);
  const near = choice.near;
  if (near && Number.isFinite(near.lat) && Math.abs(near.lat) <= 90 && Number.isFinite(near.lng) && Math.abs(near.lng) <= 180) {
    // Match the game-list sharing rule: a device position is approximate, a named place is rounded to three decimals.
    const precision = near.where ? 3 : 2;
    q.set("near", near.lat.toFixed(precision) + "," + near.lng.toFixed(precision));
    q.set("km", String([5, 10, 25, 50].includes(near.km) ? near.km : 10));
    if (near.where) q.set("where", near.where.slice(0, 80));
  } else if (choice.area && destination !== "/games") {
    q.set("area", choice.area.slice(0, 80));
  }
  return q.size ? destination + "?" + q.toString() : destination;
}

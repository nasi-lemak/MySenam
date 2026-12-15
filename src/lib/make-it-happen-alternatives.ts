import { getDb } from "./db";
import { distanceBand } from "./matchmaking";
import { courtFitsBudget, type PlayIntent } from "./play-intent";
import { courtHref, intentClasses, intentCourts, intentGames, SHOWN, type Window } from "./make-it-happen";
import type { SearchResult } from "./store";

/**
 * When Make It Happen finds nothing for a request as asked (docs/features/matchmaking.md#when-nothing-matches): a few
 * alternatives, at most four, read from the same searches as the request (court search's availability and its prices,
 * mandatory fees and lights included; open games; classes; sessions proposed between two players), each saying the one
 * thing it changes. Nothing is changed without saying so: an alternative keeps the activity, the date, the length and the
 * party, and keeps the time, the area and the budget unless the change it names is that one; none is invented or held.
 *
 * Ranked by how far each is from the request, by published points (`COST`), then by kind, start, price and venue, so
 * the order never wobbles; one of each kind and change at most.
 */

/** Two hours either side: how far a time is moved, at most. */
export const SHIFT_MINUTES = 120;
/** How far a nearby area's venues are looked for, from the requested area's venues' centre. */
export const NEARBY_KM = 15;

/**
 * Points for how far an alternative is from the request: the fewer the better. Each half hour moved is one; another area
 * is one, and one for every 2 km from the requested area's centre; a court over budget is one, and one for every 10% over
 * the most each would pay; playing with a compatible player is two (the session needs their yes); a class is one more than
 * a court or game at the same time (it is a class, not a game).
 */
export const COST = { halfHour: 1, area: 1, perTwoKm: 1, budget: 1, perTenPercent: 1, withPlayer: 2, classInstead: 1 } as const;

export type ChangeCode = "LATER" | "EARLIER" | "AREA" | "BUDGET" | "WITH_PLAYER";

export interface Change {
  code: ChangeCode;
  vars: Record<string, string | number>;
}

export type AlternativeKind = "court" | "game" | "class" | "player";

export interface Alternative {
  kind: AlternativeKind;
  /** What is different from the request, said; everything not named here is as asked. */
  changes: Change[];
  venue: string;
  /** The court's, the class's or the game's court name. */
  place: string;
  area: string;
  date: string;
  /** Minutes of the day. */
  startMin: number;
  minutes: number;
  people: number;
  /** A court's total for the party; a game's share, a class's price and a proposed session's half, each. */
  price: number;
  priceIs: "total" | "each";
  /** Where it is done, with every detail carried: the venue's booking page, the game, the class. */
  href?: string;
  /** A session proposed with a compatible player, done on this page by the proposal button. */
  propose?: { intentId: string; userId: number; name: string };
  cost: number;
}

const KIND_ORDER: Record<AlternativeKind, number> = { court: 0, game: 1, class: 2, player: 3 };

/** Minutes outside the window a start is, as a change, or null inside it. */
function shiftOf(startMin: number, intent: PlayIntent): Change | null {
  if (startMin < intent.fromHour * 60) return { code: "EARLIER", vars: { minutes: intent.fromHour * 60 - startMin } };
  if (startMin > intent.toHour * 60) return { code: "LATER", vars: { minutes: startMin - intent.toHour * 60 } };
  return null;
}

const shiftCost = (c: Change) => Math.ceil(Number(c.vars.minutes) / 30) * COST.halfHour;

/** The window two hours either side of the request's, within the day. */
function widened(intent: PlayIntent): Window {
  return { fromHour: Math.max(0, intent.fromHour - SHIFT_MINUTES / 60), toHour: Math.min(23, intent.toHour + SHIFT_MINUTES / 60) };
}

function courtAlternative(c: SearchResult, intent: PlayIntent, changes: Change[], cost: number): Alternative {
  return {
    kind: "court", changes, venue: c.venue.name, place: c.court.name, area: c.venue.area, date: intent.date, startMin: c.startMin,
    minutes: intent.minutes, people: intent.people, price: c.totalPrice, priceIs: "total", href: courtHref(c, intent), cost,
  };
}

/** The centre of the area's venues with a point, for looking a little further. */
async function areaCentre(area: string): Promise<{ lat: number; lng: number } | null> {
  const row = (await getDb().prepare("SELECT AVG(lat)::float AS lat, AVG(lng)::float AS lng FROM venues WHERE lower(area) = lower(?) AND lat IS NOT NULL AND lng IS NOT NULL")
    .get(area)) as { lat: number | null; lng: number | null } | undefined;
  return row && row.lat !== null && row.lng !== null ? { lat: Number(row.lat), lng: Number(row.lng) } : null;
}

/** The alternatives for a request that found nothing as asked, best first, at most four. */
export async function alternativesFor(intent: PlayIntent, userId: number | null, venueIds?: number[]): Promise<Alternative[]> {
  const out: Alternative[] = [];
  const wide = widened(intent);
  const centre = await areaCentre(intent.area);
  const [shifted, asked, nearby, games, classes] = await Promise.all([
    // The nearest free time before and after, at any court in the area, within budget.
    intentCourts(intent, { venueIds, fromHour: wide.fromHour, toHour: wide.toHour }),
    // The request's own time, over budget: said by how much.
    intent.maxShare === null ? Promise.resolve([]) : intentCourts(intent, { venueIds, fromHour: intent.fromHour, toHour: intent.toHour }),
    // The request's own time in an area nearby.
    centre ? intentCourts({ ...intent }, { venueIds, area: undefined, near: { ...centre, km: NEARBY_KM }, sort: "nearest", fromHour: intent.fromHour, toHour: intent.toHour }) : Promise.resolve([]),
    // Public games and classes a little earlier or later.
    intentGames(intent, userId, venueIds, wide),
    intentClasses(intent, venueIds, wide),
  ]);

  for (const c of shifted) {
    if (!courtFitsBudget(c.totalPrice, intent) || c.venue.area.toLowerCase() !== intent.area.toLowerCase()) continue;
    const shift = shiftOf(c.startMin, intent);
    if (shift) out.push(courtAlternative(c, intent, [shift], shiftCost(shift)));
  }
  for (const c of asked) {
    if (courtFitsBudget(c.totalPrice, intent) || intent.maxShare === null || shiftOf(c.startMin, intent)) continue;
    const each = Math.round((c.totalPrice / intent.people) * 100) / 100;
    const over = Math.round((each - intent.maxShare) * 100) / 100;
    const tenths = intent.maxShare > 0 ? Math.ceil((over / intent.maxShare) * 10) : 10;
    out.push(courtAlternative(c, intent, [{ code: "BUDGET", vars: { more: over, each } }], COST.budget + tenths * COST.perTenPercent));
  }
  for (const c of nearby) {
    if (!courtFitsBudget(c.totalPrice, intent) || c.venue.area.toLowerCase() === intent.area.toLowerCase() || shiftOf(c.startMin, intent)) continue;
    const km = c.distanceKm ?? NEARBY_KM;
    out.push(courtAlternative(c, intent, [{ code: "AREA", vars: { area: c.venue.area, from: intent.area, km: distanceBand(km) } }],
      COST.area + Math.ceil(km / 2) * COST.perTwoKm));
  }
  for (const g of games) {
    const startMin = Math.round(g.startHour * 60);
    const shift = shiftOf(startMin, intent);
    if (!shift) continue;
    out.push({ kind: "game", changes: [shift], venue: g.venueName, place: g.courtName, area: intent.area, date: g.date, startMin,
      minutes: Math.round((g.endHour - g.startHour) * 60), people: intent.people, price: g.courtPaid ? 0 : g.share, priceIs: "each",
      href: `/games?game=${g.id}`, cost: shiftCost(shift) });
  }
  for (const c of classes) {
    const startMin = Math.round(c.startHour * 60);
    const shift = shiftOf(startMin, intent);
    if (!shift) continue;
    out.push({ kind: "class", changes: [shift], venue: c.venueName, place: c.name, area: intent.area, date: c.date, startMin,
      minutes: Math.round((c.endHour - c.startHour) * 60), people: intent.people, price: c.price, priceIs: "each",
      href: `/classes?class=${c.id}`, cost: shiftCost(shift) + COST.classInstead });
  }
  // A compatible player, for a request the person saved as it is and let compatible players propose sessions on.
  if (userId !== null && intent.people === 1) {
    const saved = (await getDb().prepare(`
      SELECT id FROM play_intents WHERE user_id = ? AND proposals_opted_at IS NOT NULL AND expires_at > now() AND sport = ? AND area = ? AND play_date = ?
         AND from_hour = ? AND to_hour = ? AND minutes = ? AND people = 1 AND max_share IS NOT DISTINCT FROM ?::numeric ORDER BY created_at, id LIMIT 1
    `).get(userId, intent.sport, intent.area, intent.date, intent.fromHour, intent.toHour, intent.minutes, intent.maxShare)) as { id: string } | undefined;
    if (saved) {
      const found = await (await import("./session-proposals")).sessionCandidates(userId, saved.id, { venueIds, limit: 1 });
      const first = found.ok ? found.players[0] : undefined;
      if (first) out.push({
        kind: "player", changes: [{ code: "WITH_PLAYER", vars: { name: first.name, share: first.session.share } }],
        venue: first.session.venue, place: first.session.court, area: intent.area, date: intent.date, startMin: first.session.startMin,
        minutes: first.session.minutes, people: 2, price: first.session.share, priceIs: "each",
        propose: { intentId: saved.id, userId: first.userId, name: first.name }, cost: COST.withPlayer,
      });
    }
  }

  out.sort((a, b) => a.cost - b.cost || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.startMin - b.startMin || a.price - b.price || a.venue.localeCompare(b.venue));
  // One of each kind and change: the nearest earlier court, the nearest later, one nearby area, and so on.
  const seen = new Set<string>();
  return out.filter((a) => {
    const key = `${a.kind}|${a.changes.map((c) => c.code).join(",")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, SHOWN);
}

import { activity, activityKeys } from "./activity-registry";
import { DEFAULT_MAX_PLAYERS, MAX_PLAYERS, MAX_SPLIT_PARTS, type Court, type Sport } from "./types";
import { peakLightsOn } from "./pricing";
import { changeOn } from "./week-hours";

/**
 * What a court can be booked for (ADR 0011): one or more activities, each at
 * its own rates where it has them. Browser-safe.
 */

/**
 * A court as offered for one of its activities: that activity, at its own
 * rates where it has them. Everything that depends on what is played (the
 * booking rules, peak hours, prices, passes) reads the court through this.
 */
export function courtFor(court: Court, sport: Sport = court.sport): Court {
  const own = court.activities.find((a) => a.sport === sport);
  if (sport === court.sport && (own?.offPeakRate ?? null) === null) return court;
  return {
    ...court,
    sport,
    offPeakRate: own?.offPeakRate ?? court.offPeakRate,
    peakRate: own?.peakRate ?? court.peakRate,
    // Rates set from a later date, for this activity: its own then (or now, if
    // it was added since and has its own), else the court's then.
    ...(court.rateChanges
      ? {
          rateChanges: court.rateChanges.map((c) => {
            const then = c.activities.find((a) => a.sport === sport) ?? own;
            return then && then.offPeakRate !== null && then.peakRate !== null ? { ...c, offPeakRate: then.offPeakRate, peakRate: then.peakRate } : c;
          }),
        }
      : {}),
  };
}

/**
 * A court at the rates in force on `date` (ADR 0027): rates set from that
 * date or an earlier one replace its current rates, its other activities'
 * own rates with them, and its own peak hours and lights fee where a set
 * carries them (`peakLightsOn`). The date booked decides; a booking already made keeps
 * the price it was sold at, whatever is set later.
 */
export function courtOn(court: Court, date: string): Court {
  const then = changeOn(court.rateChanges, date);
  if (!then) return court;
  return {
    ...court,
    offPeakRate: then.offPeakRate,
    peakRate: then.peakRate,
    memberOffPeakRate: then.memberOffPeakRate,
    memberPeakRate: then.memberPeakRate,
    // Its own peak hours and lights then, where a set from then or before carries them (migration 0399).
    ...peakLightsOn(court, date),
    activities: court.activities.map((a) => {
      const set = then.activities.find((x) => x.sport === a.sport);
      return set && a.sport !== court.sport ? { ...a, offPeakRate: set.offPeakRate, peakRate: set.peakRate } : a;
    }),
  };
}

/** Can this court be booked for this activity? */
export function courtOffers(court: Pick<Court, "sport" | "activities">, sport: Sport): boolean {
  return court.sport === sport || court.activities.some((a) => a.sport === sport);
}

/** Every activity a court offers, the main one first. */
export function courtSports(court: Pick<Court, "sport" | "activities">): Sport[] {
  return [court.sport, ...court.activities.map((a) => a.sport).filter((s) => s !== court.sport)];
}

/** Each court once for every activity it offers, as offered for it: what a venue sells. */
export function offeredCourts(courts: Court[]): Court[] {
  return courts.flatMap((c) => courtSports(c).map((s) => courtFor(c, s)));
}

/** The activities offered across these courts, in the catalogue's order (others after). */
/**
 * Whether launch and tide windows can apply to these resources: one offers water hire (the catalogue's `water`
 * category: kayaks, canoes, paddle boards, boats). Nothing else in the code ties a window to an activity, so the
 * staff screen offers the windows only here, or where a rule already exists.
 */
export function offersWaterHire(courts: Pick<Court, "sport" | "activities">[]): boolean {
  return courts.some((c) => courtSports(c).some((s) => activity(s).category === "water"));
}

export function sportsOf(courts: Pick<Court, "sport" | "activities">[]): Sport[] {
  const here = new Set(courts.flatMap(courtSports));
  const known = activityKeys();
  return [...known.filter((s) => here.has(s)), ...[...here].filter((s) => !known.includes(s)).sort()];
}

/**
 * How many one booking can be for: on a shared facility (a gym floor, a fleet
 * of kayaks) one place per person or per item hired, up to its places; on a
 * court priced per player, how many play; anywhere else one booking, whoever
 * plays.
 */
export function placesPerBooking(court: Pick<Court, "capacity" | "perPlayer" | "maxPlayers">): number {
  const most = court.maxPlayers ?? DEFAULT_MAX_PLAYERS;
  if (court.capacity > 1) return Math.min(most, court.capacity);
  return court.perPlayer ? most : 1;
}

/**
 * The most a venue may let one booking take here: every place of a resource
 * with places (a fleet of 20 kayaks may go to one group), or MAX_PLAYERS on a
 * court priced per player. Unset, it is DEFAULT_MAX_PLAYERS (or the places,
 * if fewer).
 */
export function mostPerBookingAllowed(capacity: number): number {
  return capacity > 1 ? capacity : MAX_PLAYERS;
}

/**
 * Items listed with kinds of the same thing under one heading (lib/resources.ts
 * `setCourtHeading`): those sharing a heading (whatever its capitals) together,
 * where the first of them comes; the rest each on their own, in their order.
 */
export function groupByHeading<T>(items: T[], headingOf: (item: T) => string | null | undefined): { heading: string | null; items: T[] }[] {
  const groups: { heading: string | null; items: T[] }[] = [];
  const byKey = new Map<string, { heading: string | null; items: T[] }>();
  for (const item of items) {
    const heading = headingOf(item)?.trim() || null;
    if (heading === null) {
      groups.push({ heading: null, items: [item] });
      continue;
    }
    const group = byKey.get(heading.toLowerCase());
    if (group) group.items.push(item);
    else {
      const made = { heading, items: [item] };
      byKey.set(heading.toLowerCase(), made);
      groups.push(made);
    }
  }
  return groups;
}

/**
 * What a resource's booking rules ask of a customer before they may book it
 * (lib/sign-offs.ts): a recorded certification, a staff sign-off, or nothing.
 * Shown beside it in search and on the venue's grid; the booking itself is
 * where it is enforced.
 */
export type KindNeeds = "signOff" | "certification" | null;

export function needsOf(policy: { signOff?: boolean; certification?: boolean }): KindNeeds {
  return policy.certification ? "certification" : policy.signOff ? "signOff" : null;
}

/** A day's rows as shown: grouped by heading, `heading` on the first of each group, `under` on all of one. */
export function headedRows<R extends { court: Pick<Court, "heading"> }>(rows: R[]): (R & { heading: string | null; under: boolean })[] {
  return groupByHeading(rows, (r) => r.court.heading).flatMap((g) =>
    g.items.map((r, i) => ({ ...r, heading: i === 0 ? g.heading : null, under: g.heading !== null }))
  );
}

/** Players an open game looks for, at most, unless its activity or the court lets one booking take more. */
export const OPEN_GAME_SPOTS = 10;

/**
 * The most players the catalogue may give any activity's game, the host
 * included (`gamePlayers`): a bound on the data, so an activity's number
 * never makes a game or a split bigger than this. A venue that lets one
 * booking take more (`placesPerBooking`) is its own rule, bounded by MAX_PLAYERS.
 */
export const MOST_GAME_PLAYERS = 30;

/** How many play one game of this activity at most, the host included, as the catalogue gives it (never above MOST_GAME_PLAYERS); null where it says nothing. */
export function gamePlayersOf(sport: Sport | null | undefined): number | null {
  if (!sport) return null;
  const players = activity(sport).gamePlayers;
  return typeof players === "number" && Number.isInteger(players) && players > 1 ? Math.min(players, MOST_GAME_PLAYERS) : null;
}

/**
 * The most players an open game on a booking here can look for: ten, or as
 * many more as the activity's game takes (`gamePlayers`: futsal 14, football
 * 22) or the venue lets one booking take, less the host, who plays too.
 */
export function mostSpots(court: Pick<Court, "capacity" | "perPlayer" | "maxPlayers">, sport?: Sport | null): number {
  return Math.max(OPEN_GAME_SPOTS, (gamePlayersOf(sport) ?? 0) - 1, placesPerBooking(court) - 1);
}

/**
 * The most players an open game on one booking can look for (B114, decided by the owner on 11 December 2026). On a
 * resource with places (a gym floor, pool lanes, a fleet of kayaks), every player needs a place of their own, so a game
 * looks only for the places the booking already holds beyond the host's own: each player who joins takes one of those
 * places, paid for with the booking, and the resource's places are never overrun. With no place beyond the host's (0),
 * no game opens there. On a court priced per player (B151, decided by the owner on 11 December 2026), a game has at most
 * the players the booking was priced for, the host included, so it looks for the rest of them (`placesHeld` is then the
 * players booked): nobody joining is charged or priced on the booking, and a booking for the host alone opens none.
 * A court booked whole, `mostSpots`.
 */
export function gameSpotsOn(court: Pick<Court, "capacity" | "perPlayer" | "maxPlayers">, sport: Sport | null | undefined, placesHeld: number): number {
  const most = mostSpots(court, sport);
  if (court.capacity <= 1 && !court.perPlayer) return most;
  const held = Number.isFinite(placesHeld) ? Math.floor(placesHeld) : 1;
  return Math.min(most, Math.max(0, held - 1));
}

/** The most ways a booking for this activity can be split, the booker included: ten, or as many as its game takes (`gamePlayers`). */
export function mostSplitParts(sport?: Sport | null): number {
  return Math.max(MAX_SPLIT_PARTS, gamePlayersOf(sport) ?? 0);
}

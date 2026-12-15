import { findGames, type OpenGame } from "./games";
import { recommendGames } from "./matchmaking";
import { countSearchCourts, listClasses, listVenuePage, SEARCH_COURT_LIMIT, searchAvailability, type SearchInput, type SearchResult } from "./store";
import { courtFitsBudget, intentCourtSearch, type PlayIntent } from "./play-intent";
import { withSource } from "./booking-source";
import { releaseExpiredHolds } from "./holds";
import { isPastSlot } from "./time";
import type { Alternative } from "./make-it-happen-alternatives";

/** The most of each kind shown: a taste, with the full search one link away. */
export const SHOWN = 4;

/** A start window in hours (inclusive), as the request gives one or an alternative widens it. */
export interface Window { fromHour: number; toHour: number }

/** Open games for the request's activity, area and date, in `window`, read as the request's games are (below). */
export async function intentGames(intent: PlayIntent, userId: number | null, venueIds: number[] | undefined, window: Window): Promise<OpenGame[]> {
  const { sport, area, date, minutes, people, maxShare } = intent;
  const reach = { sport, area, venueIds };
  const asked = { ...intent, ...window };
  const games = userId !== null
    ? (await recommendGames(userId, { sport, venueIds, intent: asked, limit: 12 })).games
    : await findGames({ ...reach, date, fromHour: window.fromHour, toHour: window.toHour, minMinutes: minutes, minPlaces: people, maxPrice: maxShare ?? undefined, limit: 30 });
  return games.filter(g => g.visibility === "public" && g.status === "open" && g.date === date &&
    g.startHour >= window.fromHour && g.startHour <= window.toHour && Math.round((g.endHour - g.startHour) * 60) >= minutes &&
    g.spots - g.joined - g.held >= people && (maxShare === null || (g.courtPaid ? 0 : g.share) <= maxShare) &&
    (userId !== null || (g.who === "anyone" && !g.adultsOnly)));
}

export const gameView = (g: OpenGame) => ({
  id: g.id, venue: g.venueName, court: g.courtName, start: g.startHour, end: g.endHour,
  places: g.spots - g.joined - g.held, share: g.courtPaid ? 0 : g.share, autoAccept: g.autoAccept,
  href: `/games?game=${g.id}`,
});

/** Court search's timed public starts an ordinary booking can take (no sign-off, not sold by the game or by lane). */
export async function intentCourts(intent: PlayIntent, search: Partial<SearchInput>): Promise<SearchResult[]> {
  const { sport, area, date, minutes, people } = intent;
  await releaseExpiredHolds();
  const found = await searchAvailability({ sport, area, date, minutes, places: people, sort: "cheapest", limit: 100, ...search });
  return found.filter(c => c.venue.access === "public" && !c.games && !c.laneOnArrival && !c.needs);
}

/** The venue's own booking page with the court, date, time, length and places filled in: nothing to type again. */
export function courtHref(c: Pick<SearchResult, "venue" | "court" | "startMin">, intent: PlayIntent): string {
  return withSource(`/venue/${c.venue.id}?` + new URLSearchParams({ sport: intent.sport, date: intent.date, court: String(c.court.id),
    start: String(c.startMin), minutes: String(intent.minutes), ...(intent.people > 1 ? { places: String(intent.people) } : {}) }), "marketplace");
}

/** That day's scheduled classes of the activity in the area with places for the party within budget, starting in `window`. */
export async function intentClasses(intent: PlayIntent, venueIds: number[] | undefined, window: Window) {
  const { sport, area, date, people, maxShare } = intent;
  const classes = await listClasses({ openOnly: true, venueIds, sport, from: date, to: date });
  return classes.filter(c => c.venueArea === area && c.startHour >= window.fromHour && c.startHour <= window.toHour &&
    !isPastSlot(c.date, c.startHour) && c.capacity - c.enrolled >= people && (maxShare === null || c.price <= maxShare));
}

/**
 * Make It Happen (docs/features/matchmaking.md#make-it-happen): one explicit request read through the searches that
 * already exist — open games (a signed-in player's through the suggestion rules, `recommendGames`; a guest's through
 * `findGames`), classes (`listClasses`), court times (`searchAvailability`) and venues (`listVenuePage`). Read-only:
 * nothing is held, booked or charged, and the join, enrol and booking routes decide eligibility, price and
 * availability again. When nothing at all is found, a few alternatives from the same searches, each saying what it
 * changes (lib/make-it-happen-alternatives.ts).
 */
export async function makeItHappen(intent: PlayIntent, userId: number | null, venueIds?: number[]) {
  const { sport, area, fromHour, toHour, minutes, people } = intent;
  const reach = { sport, area, venueIds };
  const window = { fromHour, toHour };
  const [count, places] = await Promise.all([countSearchCourts(reach), listVenuePage({ ...reach, pageSize: SHOWN })]);
  const tooBroad = count > SEARCH_COURT_LIMIT;
  const [games, courts, classes] = await Promise.all([
    intentGames(intent, userId, venueIds, window),
    tooBroad ? Promise.resolve([]) : intentCourts(intent, { venueIds, fromHour, toHour }),
    // One day of one activity's classes at venues in public lists, narrowed to the area and window below.
    intentClasses(intent, venueIds, window),
  ]);
  const shownCourts = courts.filter(c => courtFitsBudget(c.totalPrice, intent)).slice(0, SHOWN);
  const nothing = games.length === 0 && classes.length === 0 && shownCourts.length === 0 && !tooBroad;
  const alternatives: Alternative[] = nothing ? await (await import("./make-it-happen-alternatives")).alternativesFor(intent, userId, venueIds) : [];
  return {
    games: games.slice(0, SHOWN).map(gameView),
    // A class's own rules (who, ages, level) are its enrolment's to check, as on the classes page.
    classes: classes.slice(0, SHOWN).map(c => ({
      id: c.id, name: c.name, venue: c.venueName, start: c.startHour, end: c.endHour, price: c.price,
      places: c.capacity - c.enrolled, href: `/classes?class=${c.id}`,
    })),
    courts: shownCourts.map(c => ({
      venue: c.venue.name, court: c.court.name, start: c.startHour, end: c.endHour, total: c.totalPrice, href: courtHref(c, { ...intent, minutes, people }),
    })),
    venues: places.venues.filter(v => v.access === "public").map(v => ({ id: v.id, name: v.name })),
    tooBroad,
    /** Nothing at all for the request as asked: the page says so in one sentence, then the alternatives. */
    nothing,
    alternatives,
    courtSearch: intentCourtSearch(intent),
    hostSearch: intentCourtSearch(intent, true),
  };
}

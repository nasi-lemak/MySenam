import { findGames } from "./games";
import { recommendGames } from "./matchmaking";
import { countSearchCourts, listClasses, listVenuePage, SEARCH_COURT_LIMIT, searchAvailability } from "./store";
import { courtFitsBudget, intentCourtSearch, type PlayIntent } from "./play-intent";
import { withSource } from "./booking-source";
import { releaseExpiredHolds } from "./holds";
import { isPastSlot } from "./time";

/** The most of each kind shown: a taste, with the full search one link away. */
const SHOWN = 4;

/**
 * Make It Happen (docs/features/matchmaking.md#make-it-happen): one explicit request read through the searches that
 * already exist — open games (a signed-in player's through the suggestion rules, `recommendGames`; a guest's through
 * `findGames`), classes (`listClasses`), court times (`searchAvailability`) and venues (`listVenuePage`). Read-only:
 * nothing is held, booked or charged, and the join, enrol and booking routes decide eligibility, price and
 * availability again.
 */
export async function makeItHappen(intent: PlayIntent, userId: number | null, venueIds?: number[]) {
  const { sport, area, date, fromHour, toHour, minutes, people, maxShare } = intent;
  const reach = { sport, area, venueIds };
  const [count, places] = await Promise.all([countSearchCourts(reach), listVenuePage({ ...reach, pageSize: SHOWN })]);
  const [games, courts, classes] = await Promise.all([
    userId !== null
      ? recommendGames(userId, { sport, venueIds, intent, limit: 12 }).then(r => r.games)
      : findGames({ ...reach, date, fromHour, toHour, minMinutes: minutes, minPlaces: people, maxPrice: maxShare ?? undefined, limit: 30 }),
    count > SEARCH_COURT_LIMIT ? Promise.resolve([]) : (async () => {
      await releaseExpiredHolds();
      return searchAvailability({ ...reach, date, fromHour, toHour, minutes, places: people, sort: "cheapest", limit: 100 });
    })(),
    // One day of one activity's classes at venues in public lists, narrowed to the area and window below.
    listClasses({ openOnly: true, venueIds, sport, from: date, to: date }),
  ]);
  return {
    games: games.filter(g => g.visibility === "public" && g.status === "open" && g.date === date &&
      g.startHour >= fromHour && g.startHour <= toHour && Math.round((g.endHour - g.startHour) * 60) >= minutes &&
      g.spots - g.joined - g.held >= people && (maxShare === null || (g.courtPaid ? 0 : g.share) <= maxShare) &&
      (userId !== null || (g.who === "anyone" && !g.adultsOnly))).slice(0, SHOWN).map(g => ({
      id: g.id, venue: g.venueName, court: g.courtName, start: g.startHour, end: g.endHour,
      places: g.spots - g.joined - g.held, share: g.courtPaid ? 0 : g.share, autoAccept: g.autoAccept,
      href: `/games?game=${g.id}`,
    })),
    // A class's own rules (who, ages, level) are its enrolment's to check, as on the classes page.
    classes: classes.filter(c => c.venueArea === area && c.startHour >= fromHour && c.startHour <= toHour &&
      !isPastSlot(c.date, c.startHour) && c.capacity - c.enrolled >= people && (maxShare === null || c.price <= maxShare))
      .slice(0, SHOWN).map(c => ({
        id: c.id, name: c.name, venue: c.venueName, start: c.startHour, end: c.endHour, price: c.price,
        places: c.capacity - c.enrolled, href: `/classes?class=${c.id}`,
      })),
    courts: courts.filter(c => c.venue.access === "public" && !c.games && !c.laneOnArrival && !c.needs && courtFitsBudget(c.totalPrice, intent))
      .slice(0, SHOWN).map(c => ({
        venue: c.venue.name, court: c.court.name, start: c.startHour, end: c.endHour, total: c.totalPrice,
        href: withSource(`/venue/${c.venue.id}?` + new URLSearchParams({ sport, date, court: String(c.court.id),
          start: String(c.startMin), minutes: String(minutes), ...(people > 1 ? { places: String(people) } : {}) }), "marketplace"),
      })),
    venues: places.venues.filter(v => v.access === "public").map(v => ({ id: v.id, name: v.name })),
    tooBroad: count > SEARCH_COURT_LIMIT,
    courtSearch: intentCourtSearch(intent),
    hostSearch: intentCourtSearch(intent, true),
  };
}

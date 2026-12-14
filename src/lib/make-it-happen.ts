import { findGames } from "./games";
import { recommendGames } from "./matchmaking";
import { countSearchCourts, listVenuePage, SEARCH_COURT_LIMIT, searchAvailability } from "./store";
import { courtFitsBudget, intentCourtSearch, type PlayIntent } from "./play-intent";
import { withSource } from "./booking-source";
import { releaseExpiredHolds } from "./holds";

/** Read-only discovery. The existing join and booking routes decide eligibility, price and availability again. */
export async function makeItHappen(intent: PlayIntent, userId: number | null, venueIds?: number[]) {
  const { sport, area, date, fromHour, toHour, minutes, people, maxShare } = intent;
  const reach = { sport, area, venueIds };
  const [count, places] = await Promise.all([countSearchCourts(reach), listVenuePage({ ...reach, pageSize: 4 })]);
  const [games, courts] = await Promise.all([
    userId !== null
      ? recommendGames(userId, { sport, venueIds, intent, limit: 12 }).then(r => r.games)
      : findGames({ ...reach, date, fromHour, toHour, minMinutes: minutes, minPlaces: people, maxPrice: maxShare ?? undefined, limit: 30 }),
    count > SEARCH_COURT_LIMIT ? Promise.resolve([]) : (async () => {
      await releaseExpiredHolds();
      return searchAvailability({ ...reach, date, fromHour, toHour, minutes, places: people, sort: "cheapest", limit: 100 });
    })(),
  ]);
  return {
    games: games.filter(g => g.visibility === "public" && g.status === "open" && g.date === date &&
      g.startHour >= fromHour && g.startHour <= toHour && Math.round((g.endHour - g.startHour) * 60) >= minutes &&
      g.spots - g.joined - g.held >= people && (maxShare === null || (g.courtPaid ? 0 : g.share) <= maxShare) &&
      (userId !== null || (g.who === "anyone" && !g.adultsOnly))).slice(0, 4).map(g => ({
      id: g.id, venue: g.venueName, court: g.courtName, start: g.startHour, end: g.endHour,
      places: g.spots - g.joined - g.held, share: g.courtPaid ? 0 : g.share, autoAccept: g.autoAccept,
      href: `/games?game=${g.id}`,
    })),
    courts: courts.filter(c => c.venue.access === "public" && !c.games && !c.laneOnArrival && !c.needs && courtFitsBudget(c.totalPrice, intent))
      .slice(0, 4).map(c => ({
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

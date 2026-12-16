import { getDb } from "./db";
import { listRule } from "./listing";
import { isBlocked } from "./limits";
import { searchAvailability, listClasses, sportsOfferedAt } from "./store";
import { findGames, maySuggestOpenGame } from "./games";
import { fitsAgenda, type BusyInterval } from "./routine-fit";
import { addDays, todayISO } from "./time";
import { venueZoneOf } from "./zones";
import { wantsActivity, type PlayerPreferences } from "./player-preferences";
import { matchesStarterQuote, matchesStarterTime, selectStarterRows, starterDates, starterSports, STARTER_VENUES, STARTER_DAYS, type StarterOpportunity, type StarterResult } from "./starter-opportunities";

type VenueRow = { id: number; name: string; area: string; time_zone: string | null; lat: number | null; lng: number | null };
type User = { id: number; phone: string };

/** A small sample of publicly listed, unrestricted venues. A favourite is a
 * preference, not an access grant. No location, history or personal identity inferred. */
async function starterVenues(sport: string, favourites: number[], only: boolean, user: User): Promise<VenueRow[]> {
  if (only && !favourites.length) return [];
  const rows = await getDb().prepare(`SELECT v.id, v.name, v.area, v.time_zone, v.lat, v.lng FROM venues v
    WHERE ${listRule()} AND v.access = 'public'
      AND EXISTS (SELECT 1 FROM courts c JOIN court_activities ca ON ca.court_id = c.id WHERE c.venue_id = v.id AND ca.sport = ?)
      ${only ? "AND v.id = ANY(?::int[])" : ""}
    ORDER BY CASE WHEN v.id = ANY(?::int[]) THEN 0 ELSE 1 END, v.id LIMIT ${STARTER_VENUES}`)
    .all(sport, ...(only ? [favourites] : []), favourites) as VenueRow[];
  const allowed: VenueRow[] = [];
  for (const row of rows) if (!(await isBlocked(row.id, user.phone))) allowed.push(row);
  return allowed;
}

/** Same search, game and class catalogue as normal discovery, bounded to two
 * sports, six venues each, three court dates per sport and 24 class/game rows.
 * Never create bookings, holds, joins, messages or invitations. */
export async function readStarterOpportunities(user: User, p: PlayerPreferences, favourites: number[], busy: readonly BusyInterval[] | null): Promise<StarterResult> {
  const result = (status: StarterResult["status"], sports: string[], rows: StarterOpportunity[] = []): StarterResult => ({ status, sports, rows });
  if (!p.enabled) return result("setup", []);
  const favouriteSports = !p.sports.length && favourites.length ? await sportsOfferedAt(favourites.slice(0, STARTER_VENUES)) : [];
  const sports = starterSports(p, favouriteSports);
  if (!sports.length) return result(p.favouriteOnly ? "none" : "setup", []);
  if (!busy) return result("unavailable", sports);
  if (p.favouriteOnly && !favourites.length) return result("none", sports);
  const today = todayISO();
  const rows: StarterOpportunity[] = [];
  for (const sport of sports) {
    const venues = await starterVenues(sport, favourites, p.favouriteOnly, user);
    const ids = venues.map(v => v.id);
    if (!ids.length) continue;
    const byId = new Map(venues.map(v => [v.id, v]));
    const dates = starterDates(today, p.weekdays);
    if (wantsActivity(p, "court")) {
      for (const date of dates) {
        const found = await searchAvailability({ sport, venueIds: ids, date, minutes: p.minutes ?? 60, limit: 60,
          ...(p.startMin !== null ? { fromMin: Math.max(0, p.startMin - 60), toMin: p.startMin + 60 } : {}) });
        for (const o of found) {
          // Court totals only: don't confuse per-player, game or provisional lane pricing with a whole court.
          if (o.games || o.laneOnArrival || o.court.capacity > 1 || o.court.perPlayer ||
              o.endMin - o.startMin !== (p.minutes ?? 60) || !matchesStarterQuote(p, o.totalPrice) ||
              !matchesStarterTime(p, date, o.startMin, o.endMin) ||
              !fitsAgenda(date, o.startHour, o.endHour, o.venue.timeZone ?? undefined, busy)) continue;
          rows.push({ kind: "court", sport, venue: o.venue.name, area: o.venue.area, date, startMin: o.startMin, endMin: o.endMin,
            price: o.totalPrice, favourite: favourites.includes(o.venue.id),
            href: `/venue/${o.venue.id}?date=${date}&sport=${encodeURIComponent(sport)}&court=${o.court.id}&start=${o.startMin}&minutes=${o.endMin - o.startMin}` });
        }
      }
    }
    if (wantsActivity(p, "social")) {
      const games = await findGames({ sport, venueIds: ids, forUser: user.id, minPlaces: 1, limit: 24 });
      const possible = games.filter(g => !g.yours && !g.mine && !g.move &&
        matchesStarterTime(p, g.date, Math.round(g.startHour * 60), Math.round(g.endHour * 60)) &&
        fitsAgenda(g.date, g.startHour, g.endHour, g.timeZone, busy))
        .sort((a,b) => Number(favourites.includes(b.venueId)) - Number(favourites.includes(a.venueId))).slice(0, 3);
      for (const g of possible) {
        if (!(await maySuggestOpenGame(user, g))) continue;
        rows.push({ kind: "game", sport, venue: g.venueName, area: g.area, date: g.date,
          startMin: Math.round(g.startHour * 60), endMin: Math.round(g.endHour * 60), price: g.courtPaid ? 0 : g.share,
          favourite: favourites.includes(g.venueId), href: `/games?game=${g.id}`, ...(g.title ? { title: g.title } : {}) });
        break;
      }
    }
    if (wantsActivity(p, "learning")) {
      const classes = await listClasses({ sport, venueIds: ids, openOnly: true, from: today, to: addDays(today, STARTER_DAYS - 1), limit: 24 });
      for (const c of classes) {
        const v = byId.get(c.venueId);
        if (!v) continue;
        const zone = venueZoneOf(v);
        // Only unrestricted classes in this preview, never infer age or gender.
        if (c.status !== "scheduled" || Number(c.enrolled) >= Number(c.capacity) || c.who !== "anyone" ||
            c.ageMin != null || c.ageMax != null || (c.priorityEndsOn && c.priorityEndsOn >= todayISO(zone)) ||
            !matchesStarterTime(p, c.date, c.startMin, c.endMin) ||
            !fitsAgenda(c.date, c.startHour, c.endHour, zone, busy)) continue;
        rows.push({ kind: "class", sport, venue: c.venueName, area: c.venueArea, date: c.date,
          startMin: c.startMin, endMin: c.endMin, price: c.price, favourite: favourites.includes(c.venueId), href: `/classes?class=${c.id}`, title: c.name });
      }
    }
  }
  const selected = selectStarterRows(rows);
  return result(selected.length ? "matches" : "none", sports, selected);
}

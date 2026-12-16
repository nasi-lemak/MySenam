import { catalogue, isActivity } from "@/lib/activities";
import { findActivities } from "@/lib/activity-registry";
import { NextRequest, NextResponse } from "next/server";
import { countSearchCourts, listAreas, readNear, SEARCH_COURT_LIMIT, SEARCH_SORTS, searchAvailability, searchShape, type SearchSort } from "@/lib/store";
import { storefrontForRequest } from "@/lib/storefront";
import { releaseExpiredHolds } from "@/lib/holds";
import { readFacilityFilters } from "@/lib/facilities";
import { coversFor } from "@/lib/photos";
import { isValidDateString, todayISO } from "@/lib/time";
import { MAX_COURT_HOURS, Sport } from "@/lib/types";
import { DAY_MINUTES, isMinute, parseClock } from "@/lib/interval";
import { region } from "@/lib/region";
import { getSessionUser } from "@/lib/auth";
import { readTaking } from "@/lib/eligibility";
import { MAX_NAMED } from "@/lib/participant-bookings";
import { findAlternativeSlots, ALTERNATIVE_COURT_LIMIT } from "@/lib/alternative-slots";
import { isMarketplace } from "@/lib/mode";

export const dynamic = "force-dynamic";

/** The most people one search asks room for: as many as one booking may name. */
const MAX_SEARCH_PEOPLE = MAX_NAMED;

/** A time of day from the query: HH:MM, or hours (18, 18.5). Null when it does not read. */
function parseTime(value: string | null, fallback: number): number | null {
  if (value === null || value === "") return fallback;
  const minute = value.includes(":") ? parseClock(value) : Number.isFinite(Number(value)) ? Math.round(Number(value) * 60) : null;
  return isMinute(minute) ? minute : null;
}

export async function GET(req: NextRequest) {
  await releaseExpiredHolds();
  const params = req.nextUrl.searchParams;
  // Who is taking part (`taking=self,12`), for a signed-in account only: the
  // answer is then that account's, so no shared cache may keep it or hand it to
  // anybody else (lib/eligibility.ts). Without `taking` the results are the
  // public ones, as for anybody.
  const asked = params.get("taking");
  const alternatives = params.get("alternatives") === "1";
  const user = asked ? await getSessionUser(req) : null;
  const taking = user ? readTaking(asked, user.id) : null;
  const json = (body: unknown, init?: { status?: number }) =>
    asked !== null || alternatives
      ? NextResponse.json(body, { ...init, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } })
      : NextResponse.json(body, init);
  if (alternatives && asked !== null && !taking) return json({ error: "Please sign in again." }, { status: 401 });
  // `sport=futsal`, or words for it: `q=takraw` finds sepak takraw, `q=spin` cycling.
  let sport = params.get("sport");
  if (!sport && params.get("q")) {
    await catalogue();
    sport = findActivities(params.get("q")!.slice(0, 60))[0] ?? null;
    if (!sport) return json({ error: "Nothing by that name is booked here." }, { status: 404 });
  }
  const date = params.get("date") ?? todayISO();

  if (!sport || !(await isActivity(sport)))
    return json({ error: "A valid sport is required." }, { status: 400 });
  if (!isValidDateString(date))
    return json({ error: "Invalid date. Use YYYY-MM-DD." }, { status: 400 });

  // The earliest and latest start wanted: `from=18:00&to=21:30` (or hours, `from=18`).
  const fromMin = parseTime(params.get("from"), 0);
  const toMin = parseTime(params.get("to"), DAY_MINUTES);
  if (fromMin === null || toMin === null)
    return json({ error: "from and to are times of day: HH:MM, or hours." }, { status: 400 });
  if (fromMin > toMin)
    return json({ error: "'from' must not be after 'to'." }, { status: 400 });

  // How long: `minutes=75`, or `duration` in hours (1.5). Each court's own
  // policy says whether it takes that length; those that do not are left out.
  const minutesParam = params.get("minutes");
  const durationParam = params.get("duration");
  const minutes = minutesParam ? Number(minutesParam) : durationParam ? Math.round(Number(durationParam) * 60) : 60;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_COURT_HOURS * 60)
    return json({ error: `A booking is 1 minute to ${MAX_COURT_HOURS} hours long.` }, { status: 400 });
  const duration = minutes / 60;
  // How many people (`people=3`): on a resource with places, a time with that many left, priced for them all.
  const peopleParam = params.get("people");
  const people = peopleParam === null || peopleParam === "" ? 1 : Number(peopleParam);
  if (!Number.isInteger(people) || people < 1 || people > MAX_SEARCH_PEOPLE)
    return json({ error: `people is a whole number from 1 to ${MAX_SEARCH_PEOPLE}.` }, { status: 400 });
  // `walkIn=1`: only the places letting people in that day with no set time, and no times worked out.
  const walkInOnly = params.get("walkIn") === "1";

  // On a storefront, only its venues.
  const storefront = await storefrontForRequest(req);
  const venueIds = storefront?.venueIds;
  if (alternatives && (!isMarketplace() || storefront || walkInOnly)) return json({ error: "Not available." }, { status: 404 });
  // Near a point (`near=lat,lng&km=10`) is a where of its own, instead of an area.
  const near = readNear(params.get("near"), params.get("km")) ?? undefined;
  if (params.get("near") && !near)
    return json({ error: `That location is not in ${region().name}.` }, { status: 400 });
  const area = near ? undefined : params.get("area") || undefined;
  if (alternatives) {
    // Even an area-scoped request must meet this stricter budget. One explicit request, at most four sequential probes.
    if ((await countSearchCourts({ sport: sport as Sport, area, venueIds, near })) > ALTERNATIVE_COURT_LIMIT)
      return json({ alternatives: [], limited: true });
    const wanted = readFacilityFilters(params.get("has"));
    const slots = await findAlternativeSlots({ sport: sport as Sport, date, fromMin, toMin, minutes, area, venueIds, near,
      amenities: wanted.amenities, courtFilters: wanted.courts, ...(taking ? { taking } : {}), ...(people > 1 ? { places: people } : {}) }, todayISO(), searchAvailability);
    return json({ alternatives: slots, limited: false });
  }
  const areas = await listAreas(venueIds);

  // Across a whole marketplace, every free hour on every court in the
  // country is too much to work out for one page of results — and a court
  // three states away is no use to whoever is asking. Ask where first.
  if (!area && (await countSearchCourts({ sport: sport as Sport, venueIds, near })) > SEARCH_COURT_LIMIT)
    return json({ date, sport, duration, minutes, results: [], walkIns: [], counted: false, areas, needsArea: true });

  // Must have: `has=aircon,showers`.
  const wanted = readFacilityFilters(params.get("has"));
  // Whether it counts people, and where it lets people in with no set time that day (lib/store.ts `searchShape`).
  const { counted, walkIns, reached, mostPeople } = await searchShape({ sport: sport as Sport, date, area, venueIds, near, amenities: wanted.amenities, courtFilters: wanted.courts });

  // `sort=nearest` needs somewhere to be near; without it, soonest.
  const sortAsked = params.get("sort");
  const sort: SearchSort = SEARCH_SORTS.includes(sortAsked as SearchSort) && (sortAsked !== "nearest" || near) ? (sortAsked as SearchSort) : "soonest";

  const results = walkInOnly ? [] : await searchAvailability({
    sort,
    // Shown by venue in every order (DSC-15), each venue's times together: room for more than the first few.
    limit: 200,
    sport: sport as Sport,
    date,
    fromMin,
    toMin,
    minutes,
    area,
    venueIds,
    near,
    amenities: wanted.amenities,
    courtFilters: wanted.courts,
    ...(taking ? { taking } : {}),
    ...(people > 1 ? { places: people } : {}),
  });

  // A thumbnail for each venue found that has one.
  const covers = Object.fromEntries(await coversFor([...new Set([...results.map((r) => r.venue.id), ...walkIns.map((w) => w.venue.id)])]));
  // Nothing found: why, where it is not the time (DSC-16): nobody in that area or near that place offers the activity
  // at all (no must-haves asked, which would narrow it), or no booking of it anywhere here takes that many people.
  const why =
    results.length > 0 || walkIns.length > 0
      ? null
      : reached === 0 && (area || near) && wanted.amenities.length === 0 && wanted.courts.length === 0
        ? "noVenue"
        : reached > 0 && mostPeople !== null && people > mostPeople
          ? "party"
          : null;
  return json({ date, sport, duration, minutes, people, sort, results, walkIns, counted, areas, covers, needsArea: false, why, ...(why === "party" ? { most: mostPeople } : {}) });
}

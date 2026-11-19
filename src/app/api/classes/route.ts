import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { listClasses, readNear } from "@/lib/store";
import { mayShowVenue } from "@/lib/listing";
import { storefrontForRequest } from "@/lib/storefront";
import { addDays, isValidDateString, todayISO } from "@/lib/time";
import type { ClassSession, Sport } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * The classes page across a whole marketplace: what is coming up, not
 * everything ever put in a diary, and no one venue's timetable crowding out
 * the rest. A venue's own classes, asked for by venue, are all there.
 */
const WINDOW_DAYS = 14;
const PER_VENUE_PER_DAY = 6;
const MOST = 200;

/** At most `PER_VENUE_PER_DAY` of one venue's classes on one day, in order. */
function fair(classes: ClassSession[]): ClassSession[] {
  const perVenueDay = new Map<string, number>();
  return classes.filter((c) => {
    const key = `${c.venueId}:${c.date}`;
    const n = (perVenueDay.get(key) ?? 0) + 1;
    perVenueDay.set(key, n);
    return n <= PER_VENUE_PER_DAY;
  });
}

/** How many of `classes` each value of `key` has, as the page would list them (fairly), most first. */
function counted(classes: ClassSession[], key: (c: ClassSession) => string): { value: string; count: number }[] {
  const values = [...new Set(classes.map(key))];
  return values
    .map((value) => ({ value, count: fair(classes.filter((c) => key(c) === value)).length }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/**
 * Public: upcoming instructor-led classes, `?sport=&date=&area=` or
 * `?near=lat,lng&km=` (then `area` is not asked), or `from`/`to`. Beside them,
 * what there is to choose from (ADR 0082): `sports`, each with how many
 * classes it has where and when asked, and `areas`, each with how many of
 * that sport's, so a page offers only choices that lead to a class.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const venueParam = params.get("venueId");
  const sportParam = params.get("sport");
  const dateParam = params.get("date");
  const area = params.get("area")?.trim() || null;
  const near = readNear(params.get("near"), params.get("km"));
  const from = dateParam ?? params.get("from") ?? undefined;
  const to = dateParam ?? params.get("to") ?? undefined;

  if (venueParam && !Number.isInteger(Number(venueParam)))
    return NextResponse.json({ error: "Invalid venueId." }, { status: 400 });
  if (sportParam && !(await isActivity(sportParam)))
    return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  for (const [label, value] of [["date", dateParam], ["from", from], ["to", to]] as const) {
    if (value && !isValidDateString(value))
      return NextResponse.json({ error: `Invalid ${label} date.` }, { status: 400 });
  }

  const venueId = venueParam ? Number(venueParam) : undefined;
  // One venue's own page shows its classes to whoever may see the page; the
  // classes listing shows only venues customers may reach.
  const venueIds = (await storefrontForRequest(req))?.venueIds;
  if (venueId) {
    if (!(await mayShowVenue(venueId, req)).show) return NextResponse.json({ classes: [] });
    return NextResponse.json({ classes: await listClasses({ venueId, venueIds, sport: (sportParam as Sport) ?? undefined, from, to }) });
  }

  // Every class in the window once; each choice is counted with the others applied, not itself.
  const all = await listClasses({
    openOnly: true,
    venueIds,
    from,
    to: to ?? addDays(from ?? todayISO(), WINDOW_DAYS),
    near: near ?? undefined,
  });
  const inArea = (c: ClassSession) => near !== null || area === null || c.venueArea === area;
  const ofSport = (c: ClassSession) => !sportParam || c.sport === sportParam;
  const classes = fair(all.filter((c) => ofSport(c) && inArea(c))).slice(0, MOST);
  return NextResponse.json({
    classes,
    sports: counted(all.filter(inArea), (c) => c.sport).map(({ value, count }) => ({ sport: value, count })),
    areas: near ? [] : counted(all.filter(ofSport), (c) => c.venueArea).filter((a) => a.value).map(({ value, count }) => ({ area: value, count })),
  });
}

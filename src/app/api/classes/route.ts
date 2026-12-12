import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { getClass, listClasses, readNear } from "@/lib/store";
import { mayShowVenue } from "@/lib/listing";
import { storefrontForRequest } from "@/lib/storefront";
import { isMarketplace } from "@/lib/mode";
import { addDays, isValidDateString, todayISO } from "@/lib/time";
import type { ClassSession, Sport } from "@/lib/types";
import { CLASS_AGE_MAX, hasAgeRange, suitsAge, suitsLevel } from "@/lib/class-details-shared";
import { LEVELS, type Level } from "@/lib/games";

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
 * classes it has where and when asked, `areas`, each with how many of that
 * sport's, and `days`, each day's count for the other choices (ADR 0083), so a
 * page offers only choices that lead to a class. `?level=` (that level or all
 * levels) and `?age=` (suits that age: within its ages, or a class with none)
 * narrow it too; `levels` counts each level a class says, and `ageRanged`
 * whether any class has ages, so the page offers those choices only then.
 * `?class=` is one class, for a link to it (an email's), wherever it is in the diary.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const classParam = params.get("class");
  if (classParam !== null) {
    const id = Number(classParam);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid class." }, { status: 400 });
    const one = await getClass(id);
    const ahead = one && one.status === "scheduled" && one.date >= todayISO() && (await mayShowVenue(one.venueId, req)).show;
    return NextResponse.json({ classes: ahead ? [one] : [] });
  }
  const levelParam = params.get("level");
  const ageParam = params.get("age");
  if (levelParam && !LEVELS.includes(levelParam as Level)) return NextResponse.json({ error: "Unknown level." }, { status: 400 });
  const age = ageParam === null || ageParam === "" ? null : Number(ageParam);
  if (age !== null && (!Number.isInteger(age) || age < 0 || age > CLASS_AGE_MAX)) return NextResponse.json({ error: "Invalid age." }, { status: 400 });
  const venueParam = params.get("venueId");
  const sportParam = params.get("sport");
  const dateParam = params.get("date");
  const area = params.get("area")?.trim() || null;
  const near = readNear(params.get("near"), params.get("km"));
  const from = params.get("from") ?? undefined;
  const to = params.get("to") ?? undefined;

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
  const storefront = await storefrontForRequest(req);
  const venueIds = storefront?.venueIds;
  if (venueId) {
    if (!(await mayShowVenue(venueId, req)).show) return NextResponse.json({ classes: [] });
    return NextResponse.json({ classes: await listClasses({ venueId, venueIds, sport: (sportParam as Sport) ?? undefined, from, to }) });
  }

  // Every class in the window once (and the day asked, if beyond it); each choice is counted with the others applied, not itself.
  const windowFrom = from ?? todayISO();
  const windowTo = to ?? addDays(windowFrom, WINDOW_DAYS);
  const all = await listClasses({
    openOnly: true,
    venueIds,
    from: dateParam && dateParam < windowFrom ? dateParam : windowFrom,
    to: dateParam && dateParam > windowTo ? dateParam : windowTo,
    near: near ?? undefined,
  });
  // Near a place, each day's nearest first, then by the time (docs/features/discovery.md#near-somewhere).
  if (near) all.sort((a, b) => a.date.localeCompare(b.date) || (a.distanceKm ?? 0) - (b.distanceKm ?? 0) || a.startMin - b.startMin || a.id - b.id);
    const inArea = (c: ClassSession) => near !== null || area === null || c.venueArea === area;
  const ofSport = (c: ClassSession) => !sportParam || c.sport === sportParam;
  const onDay = (c: ClassSession) => (dateParam ? c.date === dateParam : c.date >= windowFrom && c.date <= windowTo);
  const ofLevel = (c: ClassSession) => !levelParam || suitsLevel(c, levelParam as Level);
  const ofAge = (c: ClassSession) => age === null || suitsAge(c, age);
  const suits = (c: ClassSession) => ofLevel(c) && ofAge(c);
  const classes = fair(all.filter((c) => ofSport(c) && inArea(c) && onDay(c) && suits(c))).slice(0, MOST);
  // Each level a class says, counted with the other choices (an all-levels class counts for every level).
  const forLevels = all.filter((c) => ofSport(c) && inArea(c) && onDay(c) && ofAge(c));
  const levels = LEVELS.filter((l) => forLevels.some((c) => c.level === l)).map((level) => ({
    level,
    count: fair(forLevels.filter((c) => suitsLevel(c, level))).length,
  }));
  return NextResponse.json({
    classes,
    sports: counted(all.filter((c) => inArea(c) && onDay(c) && suits(c)), (c) => c.sport).map(({ value, count }) => ({ sport: value, count })),
    areas: near ? [] : counted(all.filter((c) => ofSport(c) && onDay(c) && suits(c)), (c) => c.venueArea).filter((a) => a.value).map(({ value, count }) => ({ area: value, count })),
    days: Object.fromEntries(counted(all.filter((c) => ofSport(c) && inArea(c) && suits(c)), (c) => c.date).map(({ value, count }) => [value, count])),
    levels,
    ageRanged: all.some((c) => ofSport(c) && inArea(c) && onDay(c) && ofLevel(c) && hasAgeRange(c)),
    // On MySenam's own listing, not a venue's storefront: the page invites whoever runs classes to list theirs (ADR 0095).
    listYourClasses: isMarketplace() && !storefront,
  });
}

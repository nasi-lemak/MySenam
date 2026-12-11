import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { readNear } from "@/lib/store";
import { storefrontForRequest } from "@/lib/storefront";
import { isValidDateString } from "@/lib/time";
import { MOST_COACHES, publicCoaches, type PublicCoach } from "@/lib/coach-finder";

export const dynamic = "force-dynamic";

/** How many of `coaches` each value of `key` has, most first. */
function counted(coaches: PublicCoach[], keys: (c: PublicCoach) => string[]): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const c of coaches) for (const k of new Set(keys(c))) if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/**
 * Public: coaching across venues, for the *Classes and coaching* page (docs/features/programmes.md#finding-coaching):
 * the coaches venues show on their own pages, with only what those pages show (`lib/coach-finder.ts`).
 * `?sport=&area=&date=` or `?near=lat,lng&km=` (then `area` is not asked). Beside them, `sports` and `areas`, each
 * with how many coaches it has with the other choices applied, so the page offers only choices that lead somewhere.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const sport = params.get("sport") || null;
  const date = params.get("date") || null;
  const area = params.get("area")?.trim() || null;
  const near = readNear(params.get("near"), params.get("km"));
  if (sport && !(await isActivity(sport))) return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  if (date && !isValidDateString(date)) return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  const venueIds = (await storefrontForRequest(req))?.venueIds;
  const all = await publicCoaches({ venueIds, near: near ?? undefined, date: date ?? undefined });
  const ofSport = (c: PublicCoach) => !sport || c.sports.includes(sport);
  const inArea = (c: PublicCoach) => near !== null || area === null || c.venueArea === area;
  return NextResponse.json({
    coaches: all.filter((c) => ofSport(c) && inArea(c)).slice(0, MOST_COACHES),
    sports: counted(all.filter(inArea), (c) => c.sports).map(({ value, count }) => ({ sport: value, count })),
    areas: near ? [] : counted(all.filter(ofSport), (c) => [c.venueArea]).map(({ value, count }) => ({ area: value, count })),
  });
}

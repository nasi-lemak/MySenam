import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { readNear } from "@/lib/store";
import { storefrontForRequest } from "@/lib/storefront";
import { isValidDateString } from "@/lib/time";
import { findCoaches } from "@/lib/coach-finder";
import { isLessonFormat, isTeachingAgeGroup, isTeachingLanguage, isTeachingLevel } from "@/lib/coach-teaching-shared";

export const dynamic = "force-dynamic";

/**
 * Public: coaching across venues, for the *Classes and coaching* page (docs/features/programmes.md#finding-coaching):
 * the coaches venues show on their own pages, with only what those pages show (`lib/coach-finder.ts`).
 * `?sport=&area=&date=` or `?near=lat,lng&km=` (then `area` is not asked). Beside them, `sports` and `areas`, each
 * with how many coaches it has with the other choices applied, so the page offers only choices that lead somewhere.
 * A page at a time (`MOST_COACHES`): `total` says how many match, and `next` is the `from=` of the next page, or null
 * where none is left (B142). Every choice is applied, and everything counted, before the page is cut (B147).
 * What the venue says a coach teaches may be asked too (B142): `lang=` a language they teach in (`TEACHING_LANGUAGES`),
 * `level=` a level, `ages=` an age group (children, teens, adults) and `format=` a kind of lesson (private, semi_private,
 * group) they teach, each counted beside the others (`languages`, `levels`, `ageGroups`, `formats`); a coach with
 * nothing said for it is never found by it, and a level, ages and a kind of lesson asked together must all be said of
 * one activity.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const sport = params.get("sport") || null;
  const date = params.get("date") || null;
  const area = params.get("area")?.trim() || null;
  const near = readNear(params.get("near"), params.get("km"));
  const language = params.get("lang") || null;
  const level = params.get("level") || null;
  const ages = params.get("ages") || null;
  const format = params.get("format") || null;
  if (language !== null && !isTeachingLanguage(language)) return NextResponse.json({ error: "Unknown language." }, { status: 400 });
  if (level !== null && !isTeachingLevel(level)) return NextResponse.json({ error: "Unknown level." }, { status: 400 });
  if (ages !== null && !isTeachingAgeGroup(ages)) return NextResponse.json({ error: "Unknown age group." }, { status: 400 });
  if (format !== null && !isLessonFormat(format)) return NextResponse.json({ error: "Unknown kind of lesson." }, { status: 400 });
  if (sport && !(await isActivity(sport))) return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  if (date && !isValidDateString(date)) return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  const fromParam = params.get("from");
  const from = fromParam === null || fromParam === "" ? 0 : Number(fromParam);
  if (!Number.isSafeInteger(from) || from < 0) return NextResponse.json({ error: "from is a whole number, 0 or more." }, { status: 400 });
  const venueIds = (await storefrontForRequest(req))?.venueIds;
  const page = await findCoaches({ venueIds, near: near ?? undefined, date: date ?? undefined, sport, area, language, level, ages, format }, from);
  return NextResponse.json(page);
}

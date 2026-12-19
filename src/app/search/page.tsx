import { cookies } from "next/headers";
import { findActivities, isKnownActivity } from "@/lib/activity-registry";
import { catalogue } from "@/lib/activities";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { readNear, sportsOfferedAt } from "@/lib/store";
import { currentStorefront } from "@/lib/storefront";
import { isValidDateString } from "@/lib/time";
import { CLOSE_HOUR, OPEN_HOUR, type Sport } from "@/lib/types";
import { usualFor } from "@/lib/usual";
import SearchClient, { type SearchStart } from "./SearchClient";
import { readSearchExtras } from "./search-address";

export const dynamic = "force-dynamic";

/**
 * Find a time to book. What the search starts with can come in the address —
 * `?sport=badminton&date=2026-11-01&from=17&to=22&minutes=90&near=3.14,101.69&km=10&where=Bangsar&has=floodlit&sort=cheapest`
 * (or `&area=Bangsar` instead of near) — which is how the home page hands one
 * over, how a search is shared, and how Back or a refresh finds it again: the
 * form writes every choice into the address as it changes (search-address.ts).
 * `?q=takraw` is the activity by any word for it, as the search box finds it.
 * With no activity in the address, it starts where the front page does (decision D-2): a signed-in customer's usual
 * activity where it can be booked here, the only one there is, or none, and asks for one.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const hour = (v: string | undefined) => {
    const n = Number(v);
    return v !== undefined && Number.isInteger(n) && n >= OPEN_HOUR && n <= CLOSE_HOUR - 1 ? n : undefined;
  };
  const near = readNear(q.near, q.km);
  // Only the sports somebody here offers; on a storefront, its venues'.
  const venueIds = (await currentStorefront())?.venueIds;
  // What can be booked as a court, lane or place; what is only run as classes is found on the Classes page.
  const sports = await sportsOfferedAt(venueIds, { courtsOnly: true });
  const classes = (await sportsOfferedAt(venueIds)).filter((s) => !sports.includes(s));
  await catalogue();
  const named = !isKnownActivity(q.sport) && q.q ? findActivities(q.q.slice(0, 60)).find((k) => sports.includes(k)) : undefined;
  const asked = isKnownActivity(q.sport) ? (q.sport as Sport) : named;
  const start: SearchStart = {
    sport: asked ?? (await usualSport(venueIds, sports)),
    date: q.date && isValidDateString(q.date) ? q.date : undefined,
    fromHour: hour(q.from),
    toHour: hour(q.to),
    near: near ? { ...near, where: q.where?.slice(0, 80) || null } : null,
    ...readSearchExtras(q),
    // An activity in the address is a search handed over: it opens on its results (B305).
    handed: asked !== undefined,
  };
  // Nobody signed in: the page asks nothing of an account (no request that could only be refused).
  const signedOut = !(await cookies()).get(SESSION_COOKIE)?.value;
  return <SearchClient start={start} sports={sports} classes={classes} signedOut={signedOut} />;
}

/** A signed-in customer's usual activity (lib/usual.ts), where it can be booked here; nobody else has one. */
async function usualSport(venueIds: number[] | undefined, sports: Sport[]): Promise<Sport | undefined> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return undefined;
  const user = await getUserByToken(token).catch(() => null);
  if (!user) return undefined;
  const usual = (await usualFor(user.id, { venueIds, limit: 1 }).catch(() => []))[0]?.sport;
  return usual && sports.includes(usual) ? usual : undefined;
}

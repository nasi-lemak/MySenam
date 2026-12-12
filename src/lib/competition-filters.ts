import { isKnownActivity } from "./activity-registry";
import type { EntryKind } from "./competition-templates";
import type { Level } from "./games";
import type { PublicLadderFilter } from "./ladders";
import type { PublicLeagueFilter } from "./leagues";
import type { PublicTeamLeagueFilter } from "./team-leagues";
import { isValidDateString } from "./time";
import type { PublicTournamentFilter } from "./tournaments";
import type { Sport } from "./types";
import { CATEGORIES, type Category } from "./who-shared";

/**
 * The filters of the four public competition lists as addresses and back (docs/features/tournaments.md#finding-competitions):
 * one reading of `?sport=&area=&from=…` for a list page and its `GET /api/…` alike, turned into the list function's own
 * filter, so every choice is applied in that function's query, before its limit, and never to a page already read. A value
 * not understood is left out, as if not given. Only filters a list's query honours are read for it. Client-safe.
 */

export type CompetitionList = "tournaments" | "leagues" | "team-leagues" | "ladders";

/** A page's `searchParams`, or a request's. */
export type ListQuery = Record<string, string | string[] | undefined> | URLSearchParams;

/** Each list's parameters, in the order an address writes them. The first four of a list (sport, area, dates) are its prominent ones. */
export const LIST_PARAMS: Record<CompetitionList, readonly string[]> = {
  tournaments: ["sport", "area", "from", "to", "entries", "format", "category", "level", "fee", "places"],
  leagues: ["sport", "area", "from", "to", "entries", "format", "level"],
  "team-leagues": ["sport", "area", "entries", "legs", "level", "members"],
  ladders: ["sport", "area", "venue", "audience", "who"],
};

/** The parameters behind *More filters*: everything but the sport, the area, the dates and a ladder's venue. */
export const MORE_PARAMS = ["entries", "format", "category", "level", "fee", "places", "legs", "members", "audience", "who"] as const;

/** `?format=` of a tournament: singles, doubles or teams, and the entry kind it means. */
export const TOURNAMENT_FORMATS: { param: string; kind: EntryKind }[] = [
  { param: "singles", kind: "player" },
  { param: "doubles", kind: "pair" },
  { param: "teams", kind: "team" },
];

/** The entry fees offered as *up to*: free, and three steps (any whole amount in an address is honoured). */
export const FEE_STEPS = [0, 20, 50, 100] as const;

/** The app's playing levels (lib/games.ts `LEVELS`), here so this module stays free of the database. */
export const LEVELS = ["beginner", "intermediate", "advanced", "competitive"] as const satisfies readonly Level[];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a value is one this list understands for this parameter. */
function valid(list: CompetitionList, param: string, v: string): boolean {
  switch (param) {
    case "sport":
      return isKnownActivity(v);
    case "area":
      return v.trim().length > 0 && v.length <= 120;
    case "from":
    case "to":
      return DATE.test(v) && isValidDateString(v);
    case "entries":
      return v === "open" || (list === "tournaments" && v === "soon");
    case "format":
      return list === "tournaments" ? TOURNAMENT_FORMATS.some((f) => f.param === v) : v === "singles" || v === "doubles";
    case "category":
      return (CATEGORIES as readonly string[]).includes(v);
    case "level":
      return (LEVELS as readonly string[]).includes(v);
    case "fee":
      return v === "free" || (/^\d{1,6}$/.test(v) && Number(v) > 0);
    case "places":
    case "members":
      return v === (param === "places" ? "left" : "no");
    case "legs":
      return v === "1" || v === "2";
    case "venue":
      return /^\d{1,9}$/.test(v) && Number(v) > 0;
    case "audience":
      return v === "adults" || v === "juniors";
    case "who":
      return v === "women" || v === "men";
    default:
      return false;
  }
}

/** The choices an address makes for a list: each parameter it understands, with its value as written. */
export function readListQuery(list: CompetitionList, q: ListQuery): Record<string, string> {
  const get = (k: string): string | undefined => {
    if (q instanceof URLSearchParams) return q.get(k) ?? undefined;
    const v = q[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const out: Record<string, string> = {};
  for (const k of LIST_PARAMS[list]) {
    const v = get(k);
    if (v !== undefined && valid(list, k, v)) out[k] = k === "area" ? v.trim() : v;
  }
  // A span of days that ends before it begins is no span: the end is dropped.
  if (out.from && out.to && out.to < out.from) delete out.to;
  return out;
}

/** How many filters other than the sport are in force (an empty list then offers to clear them). */
export const narrowedBy = (chosen: Record<string, string>): number => Object.keys(chosen).filter((k) => k !== "sport").length;

/** How many of the *More filters* are in force (the disclosure says so, and opens). */
export const moreOn = (chosen: Record<string, string>): number => MORE_PARAMS.filter((k) => chosen[k] !== undefined).length;

/** A list's address with these choices, the empty ones left out, in the list's own order. `over` changes some: undefined keeps, null takes off. */
export function listAddress(list: CompetitionList, chosen: Record<string, string>, over: Record<string, string | null | undefined> = {}): string {
  const q = new URLSearchParams();
  for (const k of LIST_PARAMS[list]) {
    const v = over[k] === undefined ? chosen[k] : over[k];
    if (v) q.set(k, v);
  }
  const s = q.toString();
  return s ? `/${list}?${s}` : `/${list}`;
}

const feeOf = (v: string | undefined) => (v === undefined ? undefined : v === "free" ? 0 : Number(v));

export function tournamentFilter(c: Record<string, string>): PublicTournamentFilter {
  return {
    sport: c.sport as Sport | undefined,
    area: c.area,
    from: c.from,
    to: c.to,
    entryKind: TOURNAMENT_FORMATS.find((f) => f.param === c.format)?.kind,
    open: c.entries === "open",
    closingSoon: c.entries === "soon",
    placesLeft: c.places === "left",
    category: c.category as Category | undefined,
    level: c.level as Level | undefined,
    maxFee: feeOf(c.fee),
  };
}

export function leagueFilter(c: Record<string, string>): PublicLeagueFilter {
  return {
    sport: c.sport as Sport | undefined,
    area: c.area,
    from: c.from,
    to: c.to,
    teamSize: c.format === "doubles" ? 2 : c.format === "singles" ? 1 : undefined,
    level: c.level as Level | undefined,
    forming: c.entries === "open",
  };
}

export function teamLeagueFilter(c: Record<string, string>): PublicTeamLeagueFilter {
  return {
    sport: c.sport,
    area: c.area,
    legs: c.legs === "2" ? 2 : c.legs === "1" ? 1 : undefined,
    level: c.level as Level | undefined,
    open: c.entries === "open",
    notMembersOnly: c.members === "no",
  };
}

export function ladderFilter(c: Record<string, string>): PublicLadderFilter {
  return {
    sport: c.sport as Sport | undefined,
    area: c.area,
    venueId: c.venue ? Number(c.venue) : undefined,
    audience: c.audience as "adults" | "juniors" | undefined,
    who: c.who as "women" | "men" | undefined,
  };
}

/**
 * The front page's four ways in (ADR 0096): what somebody wants to do, each a
 * search the site already has, asked with the fields that search understands.
 * Client-safe: the selector (src/app/HomeSearch.tsx) and the page both read it.
 *
 * Adding a way in is a row here and its words, never a new search: each mode
 * hands its choices to an existing page (court search, classes, games), which
 * reads them from its address.
 */
import { DAY_PARTS, type DayPart } from "@/lib/day-parts";

export const HOME_MODES = ["venue", "class", "game", "dropin"] as const;
export type HomeMode = (typeof HOME_MODES)[number];

export const HOME_LEVELS = ["beginner", "intermediate", "advanced", "competitive"] as const;
export type HomeLevel = (typeof HOME_LEVELS)[number];

/** A field a mode asks; only those its search understands. */
export type HomeField = "activity" | "where" | "date" | "time" | "length" | "level";

export interface HomeModeSpec {
  key: HomeMode;
  /** Its glyph and tile tone (components/Glyph.tsx). */
  glyph: string;
  tone: string;
  fields: readonly HomeField[];
  /** Whether "any day" is a choice; a court search is always for one day. */
  anyDay: boolean;
  /**
   * Whether "all activities" is a choice. Every way's is on the front page (decision D-2, ADR 0096 as amended on
   * 10 December 2026): a guest starts on all activities, and a court search or a drop-in handed over without one asks
   * for it on the search page.
   */
  anyActivity: boolean;
}

export const HOME_MODE_SPECS: Record<HomeMode, HomeModeSpec> = {
  venue: { key: "venue", glyph: "generic/court", tone: "aquatic", fields: ["activity", "where", "date", "time", "length"], anyDay: false, anyActivity: true },
  class: { key: "class", glyph: "category/studio", tone: "studio", fields: ["activity", "where", "date", "level"], anyDay: true, anyActivity: true },
  game: { key: "game", glyph: "feature/games", tone: "racket", fields: ["activity", "where", "date", "level"], anyDay: true, anyActivity: true },
  dropin: { key: "dropin", glyph: "business/gym-and-fitness", tone: "fitness", fields: ["activity", "where", "date"], anyDay: false, anyActivity: true },
};

/** Lengths offered under *More options*, in minutes; longer ones are on the search page. */
export const HOME_LENGTHS = [60, 90, 120, 150, 180] as const;

/** How the front page's address says "all activities" chosen by hand, over a signed-in customer's usual one. */
export const ALL_ACTIVITIES = "all";

/** The panel's own names in the front page's address, carried by the venue list's links (area, must-have, pages). */
export const HOME_PANEL_PARAMS = ["for", "sport", "date", "time", "level", "minutes"] as const;

/** Somewhere to search around: the phone's location or a place typed and looked up. */
export interface HomeNearChoice {
  lat: number;
  lng: number;
  km: number;
  where: string | null;
}

/** Everything the panel holds; kept as somebody switches modes, each mode using what it asks. */
export interface HomeChoice {
  mode: HomeMode;
  /** "" for any activity. */
  sport: string;
  /** "" for any day (today for a mode that has no "any day"). */
  date: string;
  time: DayPart;
  /** Minutes; null for the activity's usual length. */
  minutes: number | null;
  level: HomeLevel | "";
  near: HomeNearChoice | null;
}

const isMode = (v: string | null): v is HomeMode => v !== null && (HOME_MODES as readonly string[]).includes(v);
const isLevel = (v: string | null): v is HomeLevel => v !== null && (HOME_LEVELS as readonly string[]).includes(v);
const isDayPart = (v: string | null): v is DayPart => v !== null && Object.keys(DAY_PARTS).includes(v);

/**
 * The panel's choices from the front page's address (`?for=class&sport=yoga&date=…&time=evening&level=beginner&minutes=90`,
 * with `near=lat,lng&km=&where=` shared with the venue list): anything not understood is left out. `sport=all` is all
 * activities chosen by hand (`sport: ""`); no `sport` at all leaves the activity to the default.
 */
export function readHomeChoice(q: URLSearchParams, enabled: readonly HomeMode[]): Partial<HomeChoice> {
  const out: Partial<HomeChoice> = {};
  const mode = q.get("for");
  if (isMode(mode) && enabled.includes(mode)) out.mode = mode;
  const sport = q.get("sport");
  if (sport === ALL_ACTIVITIES) out.sport = "";
  else if (sport && /^[a-z0-9_-]{1,40}$/.test(sport)) out.sport = sport;
  const date = q.get("date");
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) out.date = date;
  const time = q.get("time");
  if (isDayPart(time)) out.time = time;
  const minutes = Number(q.get("minutes"));
  if ((HOME_LENGTHS as readonly number[]).includes(minutes)) out.minutes = minutes;
  const level = q.get("level");
  if (isLevel(level)) out.level = level;
  const near = /^(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(q.get("near") ?? "");
  if (near) {
    const km = Number(q.get("km"));
    out.near = { lat: Number(near[1]), lng: Number(near[2]), km: [5, 10, 25, 50].includes(km) ? km : 10, where: q.get("where")?.slice(0, 80) || null };
  }
  return out;
}

/**
 * The front page's own address for these choices, so a refresh, Back or a shared link finds them again. The activity
 * is written only where it differs from the page's default (`defaultSport`: a signed-in customer's usual one, else all
 * activities), as `sport=all` where all is chosen over a usual one: the server reads the same address to scope the page.
 */
export function homeQuery(c: HomeChoice, keep: URLSearchParams, defaultSport = ""): string {
  const q = new URLSearchParams(keep);
  for (const k of HOME_PANEL_PARAMS) q.delete(k);
  if (c.mode !== "venue") q.set("for", c.mode);
  if (c.sport !== defaultSport) q.set("sport", c.sport || ALL_ACTIVITIES);
  if (c.date) q.set("date", c.date);
  const fields = HOME_MODE_SPECS[c.mode].fields;
  if (fields.includes("time") && c.time !== "any") q.set("time", c.time);
  if (fields.includes("length") && c.minutes) q.set("minutes", String(c.minutes));
  if (fields.includes("level") && c.level) q.set("level", c.level);
  return q.toString();
}

/**
 * The panel's choices as the address has them, alone: what the venue list's own links (an area, a must-have, the next
 * page) carry, so choosing one keeps the activity, the way, the day, the time, the level and the length.
 */
export function panelParams(q: URLSearchParams, enabled: readonly HomeMode[]): URLSearchParams {
  const c = readHomeChoice(q, enabled);
  const out = new URLSearchParams();
  if (c.mode) out.set("for", c.mode);
  if (c.sport !== undefined) out.set("sport", c.sport || ALL_ACTIVITIES);
  if (c.date) out.set("date", c.date);
  if (c.time) out.set("time", c.time);
  if (c.level) out.set("level", c.level);
  if (c.minutes) out.set("minutes", String(c.minutes));
  return out;
}

/**
 * What the whole front page is about (decision D-2, option B): the activity in the address (`sport=all` for all), else
 * a signed-in customer's usual one where something here offers it, else all activities (""). The search panel, the
 * venue list with its prices and counts, the games, classes and places to drop in all follow it.
 */
export function homeScope(addressSport: string | null | undefined, offered: readonly string[], usual = ""): string {
  if (addressSport === ALL_ACTIVITIES) return "";
  if (addressSport && offered.includes(addressSport)) return addressSport;
  return usual && offered.includes(usual) ? usual : "";
}

/**
 * Where a mode's search goes, with the choices its page reads: court search (`/search`, a time or walking in),
 * the classes page or the games page. `today` fills a date for a mode that needs one.
 */
export function homeSearchHref(c: HomeChoice, today: string): string {
  const spec = HOME_MODE_SPECS[c.mode];
  const q = new URLSearchParams();
  if (c.sport) q.set("sport", c.sport);
  const date = c.date || (spec.anyDay ? "" : today);
  if (date) q.set("date", date);
  if (c.mode === "venue") {
    if (c.time !== "any") {
      q.set("from", String(DAY_PARTS[c.time][0]));
      q.set("to", String(DAY_PARTS[c.time][1]));
    }
    if (c.minutes) q.set("minutes", String(c.minutes));
  }
  if (spec.fields.includes("level") && c.level) q.set("level", c.level);
  if (c.mode === "dropin") q.set("way", "walkIn");
  if (c.near) {
    // The phone's own position to about a kilometre, as /games writes it, so an address passed on does not say exactly
    // where its sender stood; a place typed keeps its point.
    const places = c.near.where ? 5 : 2;
    q.set("near", `${c.near.lat.toFixed(places)},${c.near.lng.toFixed(places)}`);
    q.set("km", String(c.near.km));
    if (c.near.where) q.set("where", c.near.where);
  }
  const path = c.mode === "class" ? "/classes" : c.mode === "game" ? "/games" : "/search";
  const qs = q.toString();
  return qs ? `${path}?${qs}` : path;
}

/**
 * The activity a mode starts on. `sport` is somebody's choice ("" for all activities chosen), or undefined for none
 * yet: a choice stays where this mode offers it, else all activities; with no choice, a signed-in customer's usual
 * activity where this mode offers it, shown in the field (never silently), else all activities. Only a mode with no
 * "all" falls back to its first activity.
 */
export function sportForMode(sport: string | undefined, offered: readonly string[], anyAllowed: boolean, usual = ""): string {
  if (sport && offered.includes(sport)) return sport;
  if (sport === undefined && usual && offered.includes(usual)) return usual;
  if (anyAllowed) return "";
  return offered[0] ?? "";
}

/** The modes offered, and each one's activities, as the page works them out from what venues have. */
export interface HomeModeOffer {
  mode: HomeMode;
  /** The activities this mode can search, most popular first. */
  sports: string[];
}

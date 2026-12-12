/**
 * The choices on /games as an address and back (docs/features/matchmaking.md#finding-open-games): `?sport=&date=&level=
 * &who=&near=lat,lng&km=&where=&venue=&price=&places=`, so a list can be shared, reloaded, and stepped back and forward
 * through. What is not understood is left out; other parameters (`game`, `link`, `booking`) are kept as they are.
 * Client-safe; the API reads `venue`, `price` and `places` with the same `readNarrowing`.
 *
 * A place typed keeps its name and its point; the phone's own position is written to about a kilometre (two decimals),
 * so an address passed on does not say exactly where its sender stood.
 */
import type { NearChoice } from "@/components/NearPicker";
import type { Level } from "@/lib/rating-math";
import { readListStart } from "@/lib/list-start";
import type { Who } from "@/lib/who-shared";
import { playSportCookie } from "@/lib/play-sport-cookie";

/** The cookie that keeps the sport last chosen by hand on Play or Games (decision D2), defined once in lib/play-sport-cookie.ts. */
export { PLAY_SPORT_COOKIE } from "@/lib/play-sport-cookie";

export interface GameFilters {
  sport: string;
  date: string;
  level: Level | "";
  who: Who;
  near: NearChoice | null;
  /** One venue, by its number; null: any. */
  venue: number | null;
  /** The most joining may cost each player, in the country's currency; 0: free only; null: any price. */
  price: number | null;
  /** At least this many places free (not counting requests, places held or anybody waiting); null: any. */
  places: number | null;
}

export const NO_FILTERS: GameFilters = { sport: "", date: "", level: "", who: "anyone", near: null, venue: null, price: null, places: null };

/** The parameters this page owns: replaced as a whole whenever the choices change. */
const OWNED = ["sport", "date", "level", "who", "near", "km", "where", "venue", "price", "places"];

/** The prices offered under *More filters*, in the country's currency: 0 is *Free*. An address may name any other amount. */
export const PRICE_STEPS = [0, 10, 20, 30];
/** The places free offered under *More filters* (*At least 2*): enough for somebody joining with a friend, or a group. */
export const PLACES_STEPS = [1, 2, 3, 4];

/** The most places a search can ask to be free: as many as any game looks for. */
export const MOST_PLACES_ASKED = 50;

/**
 * The narrower choices kept under *More filters*, from an address or an API query: `venue` (a venue's number), `price`
 * (an amount, at most two decimals; 0 is free only) and `places` (1 to MOST_PLACES_ASKED). Each one not given is left
 * out; `bad` names the first one given and not understood, which the API refuses and the page leaves out.
 */
export function readNarrowing(q: URLSearchParams): { venue: number | null; price: number | null; places: number | null; bad: "venue" | "price" | "places" | null } {
  const out = { venue: null as number | null, price: null as number | null, places: null as number | null, bad: null as "venue" | "price" | "places" | null };
  const venue = q.get("venue");
  if (venue) {
    if (/^[1-9]\d{0,9}$/.test(venue)) out.venue = Number(venue);
    else out.bad ??= "venue";
  }
  const price = q.get("price");
  if (price) {
    if (/^\d{1,6}(\.\d{1,2})?$/.test(price)) out.price = Number(price);
    else out.bad ??= "price";
  }
  const places = q.get("places");
  if (places) {
    if (/^[1-9]\d?$/.test(places) && Number(places) <= MOST_PLACES_ASKED) out.places = Number(places);
    else out.bad ??= "places";
  }
  return out;
}

/** The narrower choices as API parameters (the same names as in the address). */
export function narrowingParams(f: Pick<GameFilters, "venue" | "price" | "places">, q: URLSearchParams): void {
  if (f.venue !== null) q.set("venue", String(f.venue));
  if (f.price !== null) q.set("price", String(f.price));
  if (f.places !== null) q.set("places", String(f.places));
}

/** How many of the choices under *More filters* are on, for its button (*More filters (2)*). */
export function moreFiltersOn(f: Pick<GameFilters, "level" | "who" | "venue" | "price" | "places">): number {
  return [f.level !== "", f.who !== "anyone", f.venue !== null, f.price !== null, f.places !== null].filter(Boolean).length;
}

/** The choices an address makes, `days` ahead at most (today included). `?sport=all` reads as the sport "all": all sports, chosen. */
export function readGameFilters(q: URLSearchParams, days: number): GameFilters {
  const start = readListStart(q, days);
  const who = q.get("who");
  const narrower = readNarrowing(q);
  return {
    sport: start.sport ?? "",
    date: start.date ?? "",
    level: start.level ?? "",
    who: who === "women" || who === "men" ? who : "anyone",
    near: start.near ?? null,
    venue: narrower.venue,
    price: narrower.price,
    places: narrower.places,
  };
}

/** The address for these choices, keeping every parameter the filters do not own (`game`, `link`, `booking`). */
export function gameFiltersSearch(f: GameFilters, current: URLSearchParams): string {
  const q = new URLSearchParams();
  for (const [k, v] of current) if (!OWNED.includes(k)) q.append(k, v);
  if (f.sport) q.set("sport", f.sport);
  if (f.date) q.set("date", f.date);
  if (f.level) q.set("level", f.level);
  if (f.who !== "anyone") q.set("who", f.who);
  if (f.near) {
    const places = f.near.where ? 3 : 2;
    q.set("near", `${f.near.lat.toFixed(places)},${f.near.lng.toFixed(places)}`);
    q.set("km", String(f.near.km));
    if (f.near.where) q.set("where", f.near.where);
  }
  narrowingParams(f, q);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Whether any choice narrows the list (an empty list then says nothing matches, not that there is nothing). */
export function narrowed(f: GameFilters): boolean {
  return Boolean(f.sport || f.date || f.level || f.who !== "anyone" || f.near || f.venue !== null || f.price !== null || f.places !== null);
}

/**
 * The sport chosen by hand ("" for all sports), remembered for the default on Play and Games (decision D2) by the one
 * cookie writer (`playSportCookie`: half a year, docs/architecture/privacy.md#the-play-sport-cookie).
 */
export function rememberSport(sport: string): void {
  try {
    document.cookie = playSportCookie(sport && sport !== "all" ? sport : null, { secure: window.location.protocol === "https:" });
  } catch {
    // No cookies, or not a sport's id: the choice simply is not remembered.
  }
}

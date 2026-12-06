/**
 * The choices on /games as an address and back (docs/features/matchmaking.md#finding-open-games): `?sport=&date=&level=
 * &who=&near=lat,lng&km=&where=`, so a list can be shared, reloaded, and stepped back and forward through. What is not
 * understood is left out; other parameters (`game`, `link`, `booking`) are kept as they are. Client-safe.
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
}

export const NO_FILTERS: GameFilters = { sport: "", date: "", level: "", who: "anyone", near: null };

/** The parameters this page owns: replaced as a whole whenever the choices change. */
const OWNED = ["sport", "date", "level", "who", "near", "km", "where"];

/** The choices an address makes, `days` ahead at most (today included). `?sport=all` reads as the sport "all": all sports, chosen. */
export function readGameFilters(q: URLSearchParams, days: number): GameFilters {
  const start = readListStart(q, days);
  const who = q.get("who");
  return {
    sport: start.sport ?? "",
    date: start.date ?? "",
    level: start.level ?? "",
    who: who === "women" || who === "men" ? who : "anyone",
    near: start.near ?? null,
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
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Whether any choice narrows the list (an empty list then says nothing matches, not that there is nothing). */
export function narrowed(f: GameFilters): boolean {
  return Boolean(f.sport || f.date || f.level || f.who !== "anyone" || f.near);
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

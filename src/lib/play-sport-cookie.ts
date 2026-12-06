import type { Sport } from "./types";

/**
 * The last sport somebody chose by hand on Play or Games, remembered in a
 * first-party preference cookie (docs/architecture/privacy.md#the-play-sport-cookie):
 * a sport's id, or "all" for all sports. It is a starting point the server
 * reads (lib/sport-preference.ts `playSportDefault`), after the address and
 * the person's own recent play; it never narrows what is offered.
 *
 * Browser-safe: data and pure functions, so a chip can write it.
 */

export const PLAY_SPORT_COOKIE = "ms_play_sport";
/** The cookie's value for "all sports", chosen by hand. */
export const PLAY_SPORT_ALL = "all";
/** How long the choice is remembered: half a year, renewed each time a sport is chosen. */
export const PLAY_SPORT_COOKIE_DAYS = 183;

/** The shape of an activity's id; anything else is not a sport and is never stored or read. */
const SPORT_SHAPE = /^[a-z0-9_-]{1,40}$/;

/**
 * What a cookie (or address) value says: "all", a sport's id as written, or
 * null for anything else. Whether the install offers the sport is checked
 * where the list is known (`playSportDefault`).
 */
export function readPlaySportCookie(raw: unknown): Sport | typeof PLAY_SPORT_ALL | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (v === PLAY_SPORT_ALL) return PLAY_SPORT_ALL;
  return SPORT_SHAPE.test(v) ? v : null;
}

/**
 * The cookie as `document.cookie` takes it, for a sport chosen by hand (null
 * for all sports): the whole site, first-party only, readable by the server;
 * `secure` on a page served over HTTPS. The one writer of this cookie (the
 * Play hub's chips and the /games list both use it).
 */
export function playSportCookie(sport: Sport | null, opts: { secure?: boolean } = {}): string {
  const value = sport === null ? PLAY_SPORT_ALL : readPlaySportCookie(sport);
  if (value === null) throw new Error("Not a sport id.");
  return `${PLAY_SPORT_COOKIE}=${value}; path=/; max-age=${PLAY_SPORT_COOKIE_DAYS * 24 * 60 * 60}; samesite=lax${opts.secure ? "; secure" : ""}`;
}

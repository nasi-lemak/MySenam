import type { PastCompetition, PastOutcome } from "./past-competitions";

/*
 * A player's own record from their past competitions (lib/past-competitions.ts), worked out in the browser from the list
 * the account page already has: pure, with no database, so the client imports it without the server's code.
 */

/** Won the event outright: first, not first of a box or of a group (the lime *Winner* on the list). */
export function isTitle(o: PastOutcome): boolean {
  return o.kind === "place" && o.place === 1 && o.box === undefined && o.group === undefined;
}

/** One sport's line of a player's own record. */
export interface SportRecord {
  sport: string;
  /** Competitions (events and seasons) taken part in; one called off by the organiser not counted. */
  competitions: number;
  won: number;
  drawn: number;
  lost: number;
  /** Events won outright (`isTitle`). */
  titles: number;
}

/**
 * The account's own record, sport by sport, added up from its past competitions (docs/features/tournaments.md#your-record):
 * pure, worked out from the list the account already sees, so nothing new is read or kept, and to its own account alone.
 * Only its own places count (`forName` null): one it entered for somebody it acts for is that person's, not the account's,
 * and is left out. A pair's place it partnered counts its own share, as the list does (ADR 0098). Not a rating and not a
 * ranking: no rule of a competition or of matching reads it (ADR 0031). Most competitions first, then by sport.
 */
export function recordBySport(list: PastCompetition[]): SportRecord[] {
  const out = new Map<string, SportRecord>();
  for (const c of list) {
    if (c.forName !== null || c.outcome.kind === "called_off") continue;
    const line = out.get(c.sport) ?? { sport: c.sport, competitions: 0, won: 0, drawn: 0, lost: 0, titles: 0 };
    line.competitions++;
    line.won += c.record?.won ?? 0;
    line.drawn += c.record?.drawn ?? 0;
    line.lost += c.record?.lost ?? 0;
    if (isTitle(c.outcome)) line.titles++;
    out.set(c.sport, line);
  }
  return [...out.values()].sort((a, b) => b.competitions - a.competitions || a.sport.localeCompare(b.sport));
}

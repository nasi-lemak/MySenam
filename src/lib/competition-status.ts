/**
 * One status per competition for a card or a list, worked out from what is stored (docs/features/tournaments.md#finding-competitions).
 *
 * Display only. Nothing here decides whether somebody may enter or join: `enterLocked` (tournaments), `enterTeam` (team leagues),
 * `joinAs` (box leagues) and the ladders' `join` check again, under their locks, in the venue's own time zone, and a list read a
 * minute ago is never a promise of a place (brief §43). Client-safe: no database, no server imports.
 *
 * Every date is counted from the day it is at the competition's venue (`venueToday`, its own time zone), the day entering is
 * decided on, so a card, the competition's page, its description for shared links and its share message say the same (B116).
 */
import { todayISO } from "./time";

/** Where a competition stands, as a person deciding whether to take part needs to know it. */
export type CompetitionState =
  /** Taking entries (players, teams). */
  | "open"
  /** Taking entries, and they close within `CLOSING_SOON_DAYS` (decision D1, 6 December 2026). */
  | "closing_soon"
  /** Every place is taken, and the type keeps no waiting list (team leagues). */
  | "full"
  /** Every place is taken; further entries go on the waiting list (tournaments). */
  | "waitlist"
  /** Entries are over and play has not begun. */
  | "closed"
  /** Being played. */
  | "in_progress"
  | "finished"
  /** Called off by the venue (a tournament). */
  | "cancelled"
  /** Stopped by the venue part-way (a league of teams closed early). */
  | "stopped";

/** What the status's date is: the last day for entries, the first day, the last day, the day it ended, or when the season began. */
export type DateRole = "closes" | "starts" | "ends" | "ended" | "started";

export interface CompetitionStatus {
  state: CompetitionState;
  /** The date that matters for this state (YYYY-MM-DD), or null where none does. */
  date: string | null;
  dateIs: DateRole | null;
}

/** The day it is at a competition's venue (YYYY-MM-DD), in the venue's own time zone: what every status here counts from. */
export function venueToday(c: { timeZone: string }): string {
  return todayISO(c.timeZone);
}

/** Whether a competition in this state takes entries now (onto the waiting list where it is full): the page offers entering then. */
export function takesEntries(s: CompetitionStatus): boolean {
  return s.state === "open" || s.state === "closing_soon" || s.state === "waitlist";
}

/** Decision D1 (6 December 2026): "entries close soon" means they close within three days, today counted as day 0. It changes no rule. */
export const CLOSING_SOON_DAYS = 3;

/** The most a public competition list returns, and the bound on a caller's `limit` (brief §43: no unbounded lists). */
export const LIST_MAX = 100;

/** A public list's `limit`: a whole number from 1 to `LIST_MAX`, `LIST_MAX` when not given or not a number. */
export function listLimit(limit?: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return LIST_MAX;
  return Math.min(LIST_MAX, Math.max(1, Math.floor(limit)));
}

/** YYYY-MM-DD plus whole days, in UTC so no clock change moves it. */
function plusDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const status = (state: CompetitionState, date: string | null = null, dateIs: DateRole | null = null): CompetitionStatus => ({ state, date: date ?? null, dateIs: date ? dateIs : null });

/** Entries are over: before the first day, the first day matters; from it, the last. */
const closedOn = (today: string, startsOn: string, endsOn: string) => (today < startsOn ? status("closed", startsOn, "starts") : status("closed", endsOn, "ends"));

/** Open, closing within D1's three days, or open with no closing day to speak of. */
const openUntil = (today: string, close: string) => status(plusDays(today, CLOSING_SOON_DAYS) >= close ? "closing_soon" : "open", close, "closes");

export interface TournamentStatusInput {
  status: "open" | "closed" | "drawn" | "finished" | "cancelled";
  startsOn: string;
  endsOn: string;
  entriesCloseOn: string | null;
  entered: number;
  maxEntries: number;
}

/**
 * A tournament: entries are taken while it is `open` up to its last day for entries, or, with none set, to the end of its first
 * day (as `closeDueEntries` and `enterLocked` close them, ADR 0059); full, an entry goes on the waiting list; once drawn it is in
 * progress from its first day. `today` is the day it is where the page is read.
 */
export function tournamentStatus(t: TournamentStatusInput, today: string): CompetitionStatus {
  if (t.status === "cancelled") return status("cancelled");
  if (t.status === "finished") return status("finished", t.endsOn, "ended");
  if (t.status === "drawn") return today >= t.startsOn ? status("in_progress", t.endsOn, "ends") : status("closed", t.startsOn, "starts");
  if (t.status === "closed") return closedOn(today, t.startsOn, t.endsOn);
  const close = t.entriesCloseOn ?? t.startsOn;
  if (today > close) return closedOn(today, t.startsOn, t.endsOn);
  if (t.entered >= t.maxEntries) return status("waitlist", close, "closes");
  return openUntil(today, close);
}

export interface TeamLeagueStatusInput {
  status: "forming" | "scheduled" | "finished" | "closed";
  startsOn: string;
  endsOn: string;
  entriesCloseOn: string | null;
  teams: number;
  maxTeams: number;
}

/**
 * A league of teams: it takes teams while `forming`, up to its last day for entries if it has one, and while it has room (it
 * keeps no waiting list); once the fixtures are made it is in progress from its first day. A league the venue closed early
 * is stopped.
 */
export function teamLeagueStatus(l: TeamLeagueStatusInput, today: string): CompetitionStatus {
  if (l.status === "closed") return status("stopped");
  if (l.status === "finished") return status("finished", l.endsOn, "ended");
  if (l.status === "scheduled") return today >= l.startsOn ? status("in_progress", l.endsOn, "ends") : status("closed", l.startsOn, "starts");
  if (l.entriesCloseOn && today > l.entriesCloseOn) return closedOn(today, l.startsOn, l.endsOn);
  if (l.teams >= l.maxTeams) return status("full", l.startsOn, "starts");
  return l.entriesCloseOn ? openUntil(today, l.entriesCloseOn) : status("open", l.startsOn, "starts");
}

export interface LeagueStatusInput {
  status: "running" | "closed";
  current: { startsOn: string; endsOn: string; status: "forming" | "running" | "finished" } | null;
}

/**
 * A box league takes players at any time while it runs, with no limit and no closing day: one joining while a season is played
 * goes into a box at the next (docs/features/tournaments.md#box-leagues). So it is open while its next season forms, and in
 * progress, still taking players for the next, while one is played.
 */
export function leagueStatus(l: LeagueStatusInput): CompetitionStatus {
  if (l.status === "closed") return status("finished");
  if (l.current?.status === "running") return status("in_progress", l.current.endsOn, "ends");
  if (l.current?.status === "forming") return status("open", l.current.startsOn, "starts");
  return status("open");
}

export interface LadderStatusInput {
  status: "open" | "closed";
  season: { startedOn: string } | null;
}

/** A ladder takes players at any time while it is open, with no limit and no closing day; its date is when the season began. */
export function ladderStatus(l: LadderStatusInput): CompetitionStatus {
  if (l.status === "closed") return status("finished");
  return status("open", l.season?.startedOn ?? null, "started");
}


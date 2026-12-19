import { createHash } from "node:crypto";
import { fold, icsText, toUtcStamp } from "./booking-links";
import { getDb } from "./db";
import { gameById } from "./games";

/**
 * A game's calendar entry, for its host and for a player who is in it (B303): the court, the venue, its address and
 * the game's time in the venue's zone. No booking code, share, price, host or other player.
 */
export interface GameCalendar {
  gameId: number;
  date: string;
  timeZone: string;
  startHour: number;
  endHour: number;
  courtName: string;
  venueName: string;
  venueAddress: string | null;
  /** How many changes of time the game has had: the entry's SEQUENCE, so one imported again replaces the old. */
  sequence: number;
}

/** The entry, or null: no such game, called off, or not the host's or an accepted player's (one answer for all). */
export async function gameCalendarFor(gameId: number, userId: number): Promise<GameCalendar | null> {
  const game = await gameById(gameId);
  if (!game || game.status === "cancelled") return null;
  const db = getDb();
  if (game.hostId !== userId) {
    const place = (await db.prepare("SELECT status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(gameId, userId)) as
      | { status: string }
      | undefined;
    if (place?.status !== "accepted") return null;
  }
  const venue = (await db.prepare("SELECT address FROM venues WHERE id = ?").get(game.venueId)) as { address: string | null } | undefined;
  const moves = (await db.prepare("SELECT COUNT(*)::int AS n FROM game_moves WHERE game_id = ? AND status = 'applied'").get(gameId)) as { n: number };
  return {
    gameId,
    date: game.date,
    timeZone: game.timeZone,
    startHour: game.startHour,
    endHour: game.endHour,
    courtName: game.courtName,
    venueName: game.venueName,
    venueAddress: venue?.address?.trim() || null,
    sequence: moves.n,
  };
}

const title = (c: GameCalendar) => `${c.courtName} @ ${c.venueName}`;
const safeText = (value: string) => icsText(value.replace(/\r(?!\n)/g, "\n"));

/** The game as a calendar file, its identity the game's own (one UID per game), as a group plan's is the plan's. */
export function gameIcs(c: GameCalendar, now = new Date()): string {
  const uid = createHash("sha256").update(`open-game-calendar:${c.gameId}`).digest("hex");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MySenam//Open game//EN", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", `UID:${uid}@mysenam`, `SEQUENCE:${c.sequence}`, "STATUS:CONFIRMED",
    `DTSTAMP:${now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`,
    `DTSTART:${toUtcStamp(c.date, c.startHour, c.timeZone)}`, `DTEND:${toUtcStamp(c.date, c.endHour, c.timeZone)}`,
    `SUMMARY:${safeText(title(c))}`,
    ...(c.venueAddress ? [`LOCATION:${safeText(c.venueAddress)}`] : []),
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

/** The same entry for Google Calendar's own form. */
export function gameGoogleCalendar(c: GameCalendar): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title(c),
    dates: `${toUtcStamp(c.date, c.startHour, c.timeZone)}/${toUtcStamp(c.date, c.endHour, c.timeZone)}`,
    ...(c.venueAddress ? { location: c.venueAddress } : {}),
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

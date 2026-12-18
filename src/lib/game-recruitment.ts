import { getDb, withTransaction } from "./db";
import { closeGame, gameById, pendingMove, type GameResult } from "./games";
import { isPastSlot } from "./time";

/** A one-time host decision. No reservation, payment or cancellation changes. */
export async function closeIfReady(hostId: number, gameId: number, players: unknown, paid: unknown): Promise<GameResult> {
  if (typeof players !== "number" || !Number.isSafeInteger(players) || players < 2 ||
      typeof paid !== "number" || !Number.isSafeInteger(paid) || paid < 0) {
    return { ok: false, status: 400, error: "Check the player and paid share minimums." };
  }
  return withTransaction(async (): Promise<GameResult> => {
    const db = getDb();
    const missing = { ok: false, status: 404, error: "That game is not open." } as const;
    const booking = await db.prepare(
      `SELECT b.id FROM bookings b JOIN open_games g ON g.booking_id = b.id
        WHERE g.id = ? AND g.host_id = ? AND g.status = 'open' AND b.status = 'confirmed'
        FOR UPDATE OF b`
    ).get(gameId, hostId) as { id: number } | undefined;
    if (!booking || !await db.prepare(
      "SELECT id FROM open_games WHERE id = ? AND booking_id = ? AND host_id = ? AND status = 'open' FOR UPDATE"
    ).get(gameId, booking.id, hostId)) return missing;

    const roster = await db.prepare(
      `SELECT paid_at FROM open_game_players
        WHERE game_id = ? AND status = 'accepted' AND move_id IS NULL
        ORDER BY id FOR UPDATE`
    ).all(gameId) as { paid_at: string | null }[];
    const game = await gameById(gameId);
    if (!game) return missing;
    if (isPastSlot(game.date, game.startHour, game.timeZone)) {
      return { ok: false, status: 409, error: "That game has started." };
    }
    if ((await pendingMove(gameId)) !== null || players > game.spots + 1 || paid > game.spots || (paid > 0 && game.share <= 0) ||
        game.joined > game.spots || roster.length + 1 < players || roster.filter(p => p.paid_at !== null).length < paid) {
      return { ok: false, status: 409, code: "GAME_NOT_READY", error: "Check the current players and paid shares. Recruitment is still open." };
    }
    return closeGame(hostId, gameId);
  });
}

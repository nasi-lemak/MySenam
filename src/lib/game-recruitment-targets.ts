import { getDb, withTransaction } from "./db";
import { isPastSlot } from "./time";

export type RecruitmentTargets = { minimumPlayers: number; minimumPaid: number };
type TargetResult = { ok: true; targets: RecruitmentTargets | null } | { ok: false; error: string; status: number };

export async function hostRecruitmentTargets(hostId: number, gameIds: number[]): Promise<Map<number, RecruitmentTargets>> {
  const out = new Map<number, RecruitmentTargets>();
  if (!gameIds.length) return out;
  const rows = await getDb().prepare(
    `SELECT id, recruitment_min_players, recruitment_min_paid FROM open_games
       WHERE host_id = ? AND id IN (${gameIds.map(() => "?").join(",")}) AND recruitment_min_players IS NOT NULL`
  ).all(hostId, ...gameIds) as { id: number; recruitment_min_players: number; recruitment_min_paid: number }[];
  for (const r of rows) out.set(Number(r.id), { minimumPlayers: Number(r.recruitment_min_players), minimumPaid: Number(r.recruitment_min_paid) });
  return out;
}

/** Saving is advisory, not a commitment or an automatic close rule. */
export async function setRecruitmentTargets(hostId: number, gameId: number, players: unknown, paid: unknown): Promise<TargetResult> {
  const clear = players === null && paid === null;
  if (!clear && (typeof players !== "number" || !Number.isSafeInteger(players) || players < 2 ||
      typeof paid !== "number" || !Number.isSafeInteger(paid) || paid < 0))
    return { ok: false, error: "Check the player and paid share minimums.", status: 400 };

  return withTransaction(async (): Promise<TargetResult> => {
    const db = getDb();
    const missing = { ok: false, error: "That game is not open.", status: 404 } as const;
    const booking = await db.prepare(
      `SELECT b.id FROM bookings b JOIN open_games g ON g.booking_id = b.id
         WHERE g.id = ? AND g.host_id = ? AND g.status = 'open' AND b.status = 'confirmed' FOR UPDATE OF b`
    ).get(gameId, hostId) as { id: number } | undefined;
    if (!booking || !(await db.prepare(
      "SELECT id FROM open_games WHERE id = ? AND host_id = ? AND booking_id = ? AND status = 'open' FOR UPDATE"
    ).get(gameId, hostId, booking.id))) return missing;

    const game = await (await import("./games")).gameById(gameId);
    if (!game) return missing;
    if (isPastSlot(game.date, game.startHour, game.timeZone))
      return { ok: false, error: "That game has started.", status: 409 };
    if (!clear && ((players as number) > game.spots + 1 || (paid as number) > game.spots || ((paid as number) > 0 && game.share <= 0)))
      return { ok: false, error: "Check the player and paid share minimums.", status: 400 };
    const targets = clear ? null : { minimumPlayers: players as number, minimumPaid: paid as number };
    await db.prepare("UPDATE open_games SET recruitment_min_players = ?, recruitment_min_paid = ? WHERE id = ?")
      .run(targets?.minimumPlayers ?? null, targets?.minimumPaid ?? null, gameId);
    return { ok: true, targets };
  });
}

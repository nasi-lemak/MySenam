import { getDb } from "./db";
import { addDays, isPastSlot, slotStartsAt, todayISO } from "./time";
import { askToJoin, gameById, invitePlayer, remindToAnswer, type GameResult } from "./games";

/**
 * Roll call for a group's games (ADR 0089; docs/features/matchmaking.md#roll-call-for-a-groups-games).
 *
 * A host ties a game, or a weekly game, to a community group they are in. Each member of the group (but the host) is
 * then invited to it by the ordinary invitation (lib/games.ts invitePlayer), and answers *I'm in* or *I'm out*. In
 * is taking up the host's invitation: a place if one is free, the waiting list if the game keeps one. Out is turning
 * it down, and stays an answer the host sees; until the game starts, somebody who said out may say in after all.
 *
 * Nothing new decides who may be invited: a group is agreed by both sides, which is already what lets its members
 * invite one another (ADR 0016), and every invitation is checked as any other (blocks, adults-only games, the game's
 * own rules). What differs is only the reach of one roll call, and how long its invitations stand: it goes once a
 * game, to a group of at most 60 who each agreed to be in it with the host, so neither the daily limit nor the
 * game's outstanding invitations hold it back; and its invitations stand until the game starts, since an invitation
 * holds no place and nobody waits on it.
 *
 * A one-off game's roll call goes when it is opened. A weekly game's dates are opened weeks ahead, so each one's goes
 * only once it is ROLL_CALL_DAYS away: after last week's game, not eight weeks at once. The scheduler sends those
 * that are due, once each (open_games.roll_call_at, claimed so two servers never both send one). Somebody who becomes a
 * member after a roll call went is invited to that game too, while it is still to come (rollCallsForNewMember).
 *
 * Once a roll call has gone, its host may remind those who have not answered, once a game (nudgeRollCall).
 */

/** How near a weekly game's date must be for its roll call to go. */
export const ROLL_CALL_DAYS = 6;

export const NOT_YOUR_GROUP = "That is not a group you are in.";

/** The group, if the host is a member of it and it is active: the only groups a roll call goes to. */
export async function groupForRollCall(hostId: number, groupId: unknown): Promise<{ id: number; name: string } | null> {
  if (!Number.isInteger(groupId)) return null;
  const row = (await getDb()
    .prepare(
      `SELECT g.id, g.name FROM community_groups g JOIN group_members m ON m.group_id = g.id
        WHERE g.id = ? AND g.status = 'active' AND m.user_id = ? AND m.status = 'member'`
    )
    .get(groupId, hostId)) as { id: number; name: string } | undefined;
  return row ?? null;
}

/**
 * The roll call of a game, for its host and those it invited: the group, whether anybody may ask to join it (a public
 * group), and when it went; null where it has none.
 */
export async function rollCallOf(
  gameId: number
): Promise<{ groupId: number; groupName: string; groupPublic: boolean; sentAt: string | null; nudgedAt: string | null } | null> {
  const row = (await getDb()
    .prepare(
      `SELECT g.roll_call_group_id AS group_id, cg.name, cg.privacy, g.roll_call_at, g.roll_call_nudged_at FROM open_games g
         JOIN community_groups cg ON cg.id = g.roll_call_group_id WHERE g.id = ?`
    )
    .get(gameId)) as { group_id: number; name: string; privacy: string; roll_call_at: string | null; roll_call_nudged_at: string | null } | undefined;
  return row
    ? { groupId: row.group_id, groupName: row.name, groupPublic: row.privacy === "public", sentAt: row.roll_call_at, nudgedAt: row.roll_call_nudged_at }
    : null;
}

export type NudgeResult = { ok: true; reminded: number; at: string } | { ok: false; error: string; status?: number; code?: string };

/**
 * The host reminding the members who have not answered a roll call, once a game: each whose roll-call invitation still
 * stands unanswered gets one email ("… is waiting for your answer: are you in?", in their language, with the game and
 * where to answer), through the outbox, keyed so a second server sends none. Only after the roll call has gone, while
 * the game is open and still to come; a second reminder is refused, and so is one with nobody left to answer. It is
 * the same invitation as before: nothing about who may answer, or how, changes.
 */
export async function nudgeRollCall(hostId: number, gameId: number): Promise<NudgeResult> {
  const db = getDb();
  const game = await gameById(gameId);
  if (!game || game.hostId !== hostId) return { ok: false, error: "Not found.", status: 404 };
  if (game.status !== "open") return { ok: false, error: "That game is not taking players." };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  const rc = await rollCallOf(gameId);
  if (!rc?.sentAt) return { ok: false, error: "The roll call has not gone yet.", code: "ROLL_CALL_NOT_SENT" };
  if (rc.nudgedAt) return { ok: false, error: NUDGED_ALREADY, code: "ROLL_CALL_NUDGED" };
  const waiting = (await db
    .prepare(
      `SELECT id, user_id FROM open_game_players
        WHERE game_id = ? AND status = 'invited' AND roll_call AND (expires_at IS NULL OR expires_at >= datetime('now')) ORDER BY id`
    )
    .all(gameId)) as { id: number; user_id: number }[];
  if (waiting.length === 0) return { ok: false, error: "Everybody has answered the roll call.", code: "ROLL_CALL_ALL_ANSWERED" };
  // Claimed first: two taps, or two servers, send one reminder.
  const claimed = (await db
    .prepare("UPDATE open_games SET roll_call_nudged_at = datetime('now') WHERE id = ? AND roll_call_nudged_at IS NULL RETURNING roll_call_nudged_at")
    .get(gameId)) as { roll_call_nudged_at: string } | undefined;
  if (!claimed) return { ok: false, error: NUDGED_ALREADY, code: "ROLL_CALL_NUDGED" };
  for (const p of waiting) await remindToAnswer(p.user_id, game, rc.groupName, `roll-call-nudge:${p.id}`);
  return { ok: true, reminded: waiting.length, at: claimed.roll_call_nudged_at };
}

const NUDGED_ALREADY = "You have reminded them already: a roll call is reminded once.";

/**
 * Send a game's roll call, once: each member of its group, but the host, invited. Claimed first, so a second call (or
 * a second server) sends nothing. Nothing is sent for a game that has started or is not open, nor where the host is no
 * longer in the group or it has closed. The number invited.
 */
export async function sendRollCall(gameId: number): Promise<number> {
  const db = getDb();
  const claimed = (await db
    .prepare(
      `UPDATE open_games SET roll_call_at = datetime('now')
        WHERE id = ? AND status = 'open' AND roll_call_group_id IS NOT NULL AND roll_call_at IS NULL
        RETURNING host_id, roll_call_group_id`
    )
    .get(gameId)) as { host_id: number; roll_call_group_id: number } | undefined;
  if (!claimed) return 0;
  const game = await gameById(gameId);
  if (!game || isPastSlot(game.date, game.startHour, game.timeZone)) return 0;
  if (!(await groupForRollCall(claimed.host_id, claimed.roll_call_group_id))) return 0;
  const members = (await db
    .prepare("SELECT user_id FROM group_members WHERE group_id = ? AND status = 'member' AND user_id <> ? ORDER BY id")
    .all(claimed.roll_call_group_id, claimed.host_id)) as { user_id: number }[];
  let invited = 0;
  for (const m of members) if ((await invitePlayer(claimed.host_id, gameId, m.user_id, { rollCall: true })).ok) invited++;
  return invited;
}

/** For the scheduler: every roll call now due, each sent once. The number of games whose roll call went. */
export async function sendDueRollCalls(): Promise<number> {
  const due = (await getDb()
    .prepare(
      `SELECT g.id FROM open_games g JOIN bookings b ON b.id = g.booking_id
        WHERE g.roll_call_group_id IS NOT NULL AND g.roll_call_at IS NULL AND g.status = 'open' AND b.date >= ? AND b.date <= ?
        ORDER BY b.date, b.start_min`
    )
    .all(todayISO(), addDays(todayISO(), ROLL_CALL_DAYS))) as { id: number }[];
  let sent = 0;
  for (const g of due) {
    const game = await gameById(g.id);
    if (!game || isPastSlot(game.date, game.startHour, game.timeZone)) continue;
    await sendRollCall(g.id);
    sent++;
  }
  return sent;
}

/**
 * Somebody who has just become a member of a group: invited to each of the group's games whose roll call has gone and
 * that have not started, as the roll call would have invited them had they been in it then. Anybody already in such a
 * game, asking, invited or out keeps that. Sent by the host, through the ordinary invitation and its checks, and only
 * while the host is still in the group. The number invited.
 */
export async function rollCallsForNewMember(groupId: number, userId: number): Promise<number> {
  const games = (await getDb()
    .prepare(
      `SELECT g.id, g.host_id FROM open_games g JOIN bookings b ON b.id = g.booking_id
        WHERE g.roll_call_group_id = ? AND g.roll_call_at IS NOT NULL AND g.status = 'open' AND g.host_id <> ? AND b.date >= ?
          AND NOT EXISTS (SELECT 1 FROM open_game_players p WHERE p.game_id = g.id AND p.user_id = ?)
        ORDER BY b.date, b.start_min`
    )
    .all(groupId, userId, addDays(todayISO(), -1), userId)) as { id: number; host_id: number }[];
  let invited = 0;
  for (const g of games) {
    const game = await gameById(g.id);
    if (!game || isPastSlot(game.date, game.startHour, game.timeZone)) continue;
    if (!(await groupForRollCall(g.host_id, groupId))) continue;
    if ((await invitePlayer(g.host_id, g.id, userId, { rollCall: true })).ok) invited++;
  }
  return invited;
}

/**
 * Somebody who said they are out of a roll call saying they are in after all, until the game starts: their
 * invitation from the host stands again and is taken up as any (a place if one is free, else the waiting list where
 * the game keeps one). Refused as it would be to anybody, it leaves them out, as they were.
 */
export async function backIn(user: { id: number; phone: string }, gameId: number, review: { termsVersion?: unknown } = {}): Promise<GameResult> {
  const db = getDb();
  const game = await gameById(gameId);
  if (!game || game.status !== "open") return { ok: false, error: "That game is not taking players.", status: 404 };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  const row = (await db
    .prepare(
      `SELECT p.id, p.status, p.roll_call, g.roll_call_group_id FROM open_game_players p JOIN open_games g ON g.id = p.game_id
        WHERE p.game_id = ? AND p.user_id = ?`
    )
    .get(gameId, user.id)) as { id: number; status: string; roll_call: boolean; roll_call_group_id: number | null } | undefined;
  const fromRollCall = row && row.status === "left" && row.roll_call === true && row.roll_call_group_id !== null;
  if (!fromRollCall || !(await groupForRollCall(user.id, row.roll_call_group_id))) return { ok: false, error: "You are not in that game.", status: 404 };
  const until = slotStartsAt(game.date, game.startHour, game.timeZone).toISOString().slice(0, 19).replace("T", " ");
  // An invitation holds no place; taking it up does, under the game's lock (askToJoin).
  const again = await db.prepare("UPDATE open_game_players SET status = 'invited', expires_at = ?, decided_at = NULL WHERE id = ? AND status = 'left'").run(until, row.id);
  if (again.changes === 0) return { ok: false, error: "You are not in that game.", status: 404 };
  const joined = await askToJoin(user, gameId, review);
  if (!joined.ok)
    await db.prepare("UPDATE open_game_players SET status = 'left', expires_at = NULL, decided_at = datetime('now') WHERE id = ? AND status = 'invited'").run(row.id);
  return joined;
}

import { getDb, withTransaction } from "./db";
import { newPlanToken, validPlanToken } from "./group-plans";
import { slotStartsAt } from "./time";
import type { PlayIntent, SavedPlayIntent } from "./play-intent";

interface Row {
  id: string; sport: string; area: string; play_date: string;
  from_hour: number; to_hour: number; minutes: number; people: number; max_share: number | string | null;
}
const view = (r: Row): SavedPlayIntent => ({ id: r.id, sport: r.sport, area: r.area, date: r.play_date,
  fromHour: r.from_hour, toHour: r.to_hour, minutes: r.minutes, people: r.people,
  maxShare: r.max_share === null ? null : Number(r.max_share) });

export async function myPlayIntents(userId: number): Promise<SavedPlayIntent[]> {
  const rows = await getDb().prepare("SELECT * FROM play_intents WHERE user_id = ? AND expires_at > now() ORDER BY play_date, from_hour, id LIMIT 10")
    .all(userId) as Row[];
  return rows.map(view);
}

/** Explicit opt-in. Repeated identical requests are idempotent; there is no booking or payment side effect. */
export async function savePlayIntent(userId: number, intent: PlayIntent): Promise<string | null> {
  const expires = slotStartsAt(intent.date, intent.toHour).toISOString();
  return withTransaction(async () => {
    const db = getDb();
    if (!await db.prepare("SELECT id FROM users WHERE id = ? FOR UPDATE").get(userId)) return null;
    await db.prepare("DELETE FROM play_intents WHERE user_id = ? AND expires_at <= now()").run(userId);
    if (new Date(expires).getTime() <= Date.now()) return null;
    const existing = await db.prepare(`
      SELECT id FROM play_intents WHERE user_id = ? AND sport = ? AND area = ? AND play_date = ?
        AND from_hour = ? AND to_hour = ? AND minutes = ? AND people = ? AND max_share IS NOT DISTINCT FROM ?::numeric
    `).get(userId, intent.sport, intent.area, intent.date, intent.fromHour, intent.toHour, intent.minutes, intent.people, intent.maxShare) as { id: string } | undefined;
    if (existing) return existing.id;
    const count = await db.prepare("SELECT COUNT(*)::int AS n FROM play_intents WHERE user_id = ?").get(userId) as { n: number };
    if (count.n >= 10) return null;
    const id = newPlanToken();
    await db.prepare(`
      INSERT INTO play_intents (id, user_id, sport, area, play_date, from_hour, to_hour, minutes, people, max_share, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, intent.sport, intent.area, intent.date, intent.fromHour, intent.toHour, intent.minutes, intent.people, intent.maxShare, expires);
    return id;
  });
}

/** Removing a request withdraws the sessions proposed on it still waiting or agreed, the other told where they had said yes (lib/session-proposals.ts). */
export async function removePlayIntent(userId: number, id: string): Promise<void> {
  if (!validPlanToken(id)) return;
  await withTransaction(async () => {
    await (await import("./session-proposals")).endProposalsOfIntent(userId, id);
    await getDb().prepare("DELETE FROM play_intents WHERE id = ? AND user_id = ?").run(id, userId);
  });
}

/** Requests past their latest start are deleted; so are proposals for sessions a month gone, and those past their time marked so. */
export async function prunePlayIntents(): Promise<void> {
  await (await import("./session-proposals")).pruneProposals();
  await getDb().prepare("DELETE FROM play_intents WHERE expires_at <= now()").run();
}

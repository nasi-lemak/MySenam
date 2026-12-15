import { getDb } from "./db";
import { defaultPreferences, parsePreferences, type PlayerPreferences } from "./player-preferences";

export async function playerPreferences(userId: number): Promise<PlayerPreferences> {
  const row = await getDb().prepare("SELECT preferences FROM player_preferences WHERE user_id = ?").get(userId) as { preferences: string } | undefined;
  if (!row) return defaultPreferences();
  try { return parsePreferences(JSON.parse(row.preferences)) ?? { ...defaultPreferences(), enabled: false }; }
  catch { return { ...defaultPreferences(), enabled: false }; }
}
export async function savePlayerPreferences(userId: number, p: PlayerPreferences): Promise<void> {
  await getDb().prepare("INSERT INTO player_preferences (user_id, preferences) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET preferences = excluded.preferences").run(userId, JSON.stringify(p));
}

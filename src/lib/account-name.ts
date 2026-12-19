import { getDb } from "./db";
import { nameRefusal } from "./contact-fields";
import { errorText, translator } from "./i18n";
import type { Refusal } from "./types";

/**
 * The name an account goes by, changed by its holder (`PATCH /api/my/name`): the one the account page greets, and that
 * games, teams, leagues and the venues' lists read from the account. What a booking, receipt or entry took when it was
 * made keeps the name given then: only the account's own changes.
 *
 * The same bounds as every name a customer gives (lib/contact-fields.ts: two to a hundred characters, trimmed), and no
 * control characters, line breaks or direction overrides, which would let a name break the lists it is drawn in or show
 * other words than it holds.
 */

const ENGLISH = translator("en");

// C0 and C1 controls (tabs, line breaks), the line and paragraph separators, and the direction embeddings, overrides and isolates.
const UNPRINTABLE = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;

/** Why this would not do as the account's name; else null. */
export function accountNameRefusal(name: unknown): Refusal | null {
  const refused = nameRefusal(name);
  if (refused) return refused;
  if (UNPRINTABLE.test(name as string)) return { ok: false, error: errorText(ENGLISH, "NAME_CHARACTERS"), code: "NAME_CHARACTERS" };
  return null;
}

/** Changes the account's name to `name`, trimmed; the refusal where it would not do. */
export async function changeAccountName(userId: number, name: unknown): Promise<Refusal | { ok: true; name: string }> {
  const refused = accountNameRefusal(name);
  if (refused) return refused;
  const kept = (name as string).trim();
  await getDb().prepare("UPDATE users SET name = ? WHERE id = ?").run(kept, userId);
  return { ok: true, name: kept };
}

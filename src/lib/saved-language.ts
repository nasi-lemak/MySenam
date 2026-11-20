import type { NextResponse } from "next/server";
import { getDb } from "./db";
import { isLocale, LOCALE_COOKIE, offeredLocales } from "./i18n";

/** As long as the language switch keeps a choice (components/Language.tsx): a year. */
const YEAR_SECONDS = 31_536_000;

/**
 * Signed in: the site in the account's own language (`users.locale`, kept as
 * the account uses the site; lib/auth.ts getSessionUser), on this device too.
 *
 * Without it a customer signing in on a new phone reads the site in whatever
 * the browser had, and their next request writes that over the language they
 * chose. The account's saved language wins at sign-in; switching afterwards
 * changes both, as before. Nothing is set for an account with none saved, or
 * one this install no longer offers. The cookie is the switch's own (not
 * httpOnly, Lax), so the switch and the server go on reading the same one.
 */
export async function applySavedLanguage(res: NextResponse, userId: number): Promise<void> {
  const row = (await getDb().prepare("SELECT locale FROM users WHERE id = ?").get(userId)) as { locale: string | null } | undefined;
  const saved = row?.locale;
  if (!isLocale(saved) || !offeredLocales().includes(saved)) return;
  res.cookies.set(LOCALE_COOKIE, saved, { path: "/", maxAge: YEAR_SECONDS, sameSite: "lax" });
}

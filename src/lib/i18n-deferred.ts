import type { Locale, Phrase } from "./i18n";
import { DICTIONARIES } from "./i18n";

/**
 * The Chinese and Tamil customer dictionaries, as the browser bundle holds
 * them: empty, filled when a page in one of those languages first needs it.
 *
 * Every page's JavaScript carried all four languages (about 1.6 MB of Chinese
 * and Tamil before compression, on every first visit in Malay or English too;
 * the mobile audit of 25 November 2026, docs/audits/). On the server, and in
 * the tests, `lib/i18n.ts` imports `./i18n-zh` and `./i18n-ta` as before; in
 * the browser bundle only, `next.config.ts` points those two imports at this
 * module instead, and `loadDictionary` fetches the real one as a chunk of its
 * own, cached like any other. The language provider waits for it before the
 * page in that language hydrates (components/Language.tsx), so what the
 * browser renders is what the server rendered.
 */

/** Stand-ins for `ZH` and `TA` (lib/i18n-zh.ts, lib/i18n-ta.ts), filled in place, so `DICTIONARIES` holds them already. */
export const ZH = {} as Record<Phrase, string>;
export const TA = {} as Record<Phrase, string>;
export const CUSTOMER_ERRORS_ZH: Record<string, string> = {};
export const CUSTOMER_ERRORS_TA: Record<string, string> = {};

/** A phrase every dictionary has: present once a language's dictionary is filled. */
const PROBE: Phrase = "meta.title";

/** Whether this language's phrases are here (English and Malay always are; Chinese and Tamil on the server always are). */
export function dictionaryLoaded(locale: Locale): boolean {
  return PROBE in (DICTIONARIES[locale] ?? DICTIONARIES.en);
}

/** Copies a language's phrases and refusals into the dictionaries this bundle reads. */
export function installDictionary(
  locale: Locale,
  phrases: Record<string, string>,
  refusals: Record<string, string>,
  into: { phrases: Record<string, string>; refusals: Record<string, string> } = {
    phrases: DICTIONARIES[locale],
    refusals: locale === "ta" ? CUSTOMER_ERRORS_TA : CUSTOMER_ERRORS_ZH,
  }
): void {
  Object.assign(into.phrases, phrases);
  Object.assign(into.refusals, refusals);
}

const pending = new Map<Locale, Promise<void>>();
const done = Promise.resolve();

/**
 * The language's dictionary, fetched once (the same promise every time, as
 * React's `use` needs). Tried twice; if it cannot be had, the page shows
 * English rather than the names of its phrases.
 */
export function loadDictionary(locale: Locale): Promise<void> {
  if (dictionaryLoaded(locale)) return done;
  const known = pending.get(locale);
  if (known) return known;
  const fetchOne = () =>
    locale === "ta"
      ? import("./i18n-ta").then((m) => installDictionary("ta", m.TA, m.CUSTOMER_ERRORS_TA))
      : import("./i18n-zh").then((m) => installDictionary("zh", m.ZH, m.CUSTOMER_ERRORS_ZH));
  const loading = fetchOne()
    .catch(fetchOne)
    .catch(() => installDictionary(locale, DICTIONARIES.en, {}));
  pending.set(locale, loading);
  return loading;
}

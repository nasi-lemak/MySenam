import type { Locale, Phrase } from "./i18n";
import { DICTIONARIES } from "./i18n";

/**
 * The Malay, Chinese and Tamil customer dictionaries, as the browser bundle
 * holds them: empty, filled when a page in one of those languages first needs
 * it.
 *
 * Every page's JavaScript carried all four languages (the mobile audit of
 * 25 November 2026, docs/audits/). On the server, and in the tests,
 * `lib/i18n.ts` imports `./i18n-ms`, `./i18n-zh` and `./i18n-ta` as written;
 * in the browser bundle only, `next.config.ts` points those imports at this
 * module instead (lib/dictionary-split.ts), and `loadDictionary` fetches the
 * real one as a chunk of its own, cached like any other. The language
 * provider waits for it before the page in that language hydrates
 * (components/Language.tsx), so what the browser renders is what the server
 * rendered. English is the only one every page carries.
 */

/** Stand-ins for `MS`, `ZH` and `TA` (lib/i18n-ms.ts, lib/i18n-zh.ts, lib/i18n-ta.ts), filled in place, so `DICTIONARIES` holds them already. */
export const MS = {} as Record<Phrase, string>;
export const ZH = {} as Record<Phrase, string>;
export const TA = {} as Record<Phrase, string>;
export const CUSTOMER_ERRORS_MS: Record<string, string> = {};
export const CUSTOMER_ERRORS_ZH: Record<string, string> = {};
export const CUSTOMER_ERRORS_TA: Record<string, string> = {};

/** A phrase every dictionary has: present once a language's dictionary is filled. */
const PROBE: Phrase = "meta.title";

/** Whether this language's phrases are here (English always is; every language on the server always is). */
export function dictionaryLoaded(locale: Locale): boolean {
  return PROBE in (DICTIONARIES[locale] ?? DICTIONARIES.en);
}

const STAND_IN_REFUSALS: Record<Exclude<Locale, "en">, Record<string, string>> = { ms: CUSTOMER_ERRORS_MS, zh: CUSTOMER_ERRORS_ZH, ta: CUSTOMER_ERRORS_TA };

/** Copies a language's phrases and refusals into the dictionaries this bundle reads. */
export function installDictionary(
  locale: Locale,
  phrases: Record<string, string>,
  refusals: Record<string, string>,
  into: { phrases: Record<string, string>; refusals: Record<string, string> } = {
    phrases: DICTIONARIES[locale],
    refusals: locale === "en" ? {} : STAND_IN_REFUSALS[locale],
  }
): void {
  Object.assign(into.phrases, phrases);
  Object.assign(into.refusals, refusals);
}

const pending = new Map<Locale, Promise<void>>();
const done = Promise.resolve();

/** The real dictionary's own chunk: each `import()` is a chunk of its own in the browser's build. */
function fetchDictionary(locale: Exclude<Locale, "en">): Promise<void> {
  if (locale === "ta") return import("./i18n-ta").then((m) => installDictionary("ta", m.TA, m.CUSTOMER_ERRORS_TA));
  if (locale === "zh") return import("./i18n-zh").then((m) => installDictionary("zh", m.ZH, m.CUSTOMER_ERRORS_ZH));
  return import("./i18n-ms").then((m) => installDictionary("ms", m.MS, m.CUSTOMER_ERRORS_MS));
}

/**
 * The language's dictionary, fetched once (the same promise every time, as
 * React's `use` needs). Tried twice; if it cannot be had, the page shows
 * English rather than the names of its phrases.
 */
export function loadDictionary(locale: Locale): Promise<void> {
  if (locale === "en" || dictionaryLoaded(locale)) return done;
  const known = pending.get(locale);
  if (known) return known;
  const loading = fetchDictionary(locale)
    .catch(() => fetchDictionary(locale))
    .catch(() => installDictionary(locale, DICTIONARIES.en, {}));
  pending.set(locale, loading);
  return loading;
}

import { STAFF_DICTIONARIES, STAFF_REFUSALS_IN, type StaffLocale } from ".";

/**
 * The staff dashboard's Malay or Chinese, fetched in the browser when the
 * dashboard is read in it (lib/staff-i18n/deferred.ts holds the stand-ins).
 * `useStaffT` (components/admin/StaffLanguage.tsx) waits for it, so a screen
 * read in Malay is never drawn in English first; on the server, and in the
 * tests, every language is always here.
 */

/** A phrase every staff dictionary has: present once a language's dictionary is filled. */
const PROBE = "c.save";

/** Whether this staff language's phrases are here (English always is; every language on the server always is). */
export function staffDictionaryLoaded(locale: StaffLocale): boolean {
  return PROBE in (STAFF_DICTIONARIES[locale] ?? STAFF_DICTIONARIES.en);
}

/** Copies a staff language's phrases and refusals into the dictionaries this bundle reads. */
export function installStaffDictionary(
  locale: "ms" | "zh",
  phrases: Record<string, string>,
  refusals: Record<string, string>,
  into: { phrases: Record<string, string>; refusals: Record<string, string> } = { phrases: STAFF_DICTIONARIES[locale], refusals: STAFF_REFUSALS_IN[locale] }
): void {
  Object.assign(into.phrases, phrases);
  Object.assign(into.refusals, refusals);
}

const pending = new Map<StaffLocale, Promise<void>>();
const done = Promise.resolve();

/** Each `import()` is a chunk of its own in the browser's build: the language's areas, and the server's refusals said in it. */
function fetchStaffDictionary(locale: "ms" | "zh"): Promise<void> {
  if (locale === "zh") return import("./zh").then((m) => installStaffDictionary("zh", m.ZH, m.REFUSALS_ZH));
  return import("./ms").then((m) => installStaffDictionary("ms", m.MS, m.REFUSALS_MS));
}

/**
 * The staff language's dictionary, fetched once (the same promise every time,
 * as React's `use` needs). Tried twice; if it cannot be had, the dashboard is
 * in English rather than waiting for ever.
 */
export function loadStaffDictionary(locale: StaffLocale): Promise<void> {
  if (locale === "en" || staffDictionaryLoaded(locale)) return done;
  const known = pending.get(locale);
  if (known) return known;
  const loading = fetchStaffDictionary(locale)
    .catch(() => fetchStaffDictionary(locale))
    .catch(() => installStaffDictionary(locale, STAFF_DICTIONARIES.en, {}));
  pending.set(locale, loading);
  return loading;
}

import type { StaffPhrase } from ".";

/**
 * The staff dashboard's Malay and Chinese, as the browser bundle holds them:
 * empty, filled when the dashboard is first read in one of them
 * (lib/staff-i18n/load.ts).
 *
 * On the server, and in the tests, `lib/staff-i18n/index.ts` imports `./ms`
 * and `./zh` as written; in the browser bundle only, `next.config.ts` points
 * those two imports here instead (lib/dictionary-split.ts), so a dashboard
 * read in English carries neither, and one read in Malay fetches only the
 * Malay. Stand-ins for what `./ms/index.ts` and `./zh/index.ts` export to
 * `index.ts`, filled in place, so `STAFF_DICTIONARIES` holds them already.
 */
export const MS = {} as Record<StaffPhrase, string>;
export const ZH = {} as Record<StaffPhrase, string>;
export const REFUSALS_MS: Record<string, string> = {};
export const REFUSALS_ZH: Record<string, string> = {};

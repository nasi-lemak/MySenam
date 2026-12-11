import { EN_AREAS } from ".";
import { AREAS as MS_AREAS, REFUSALS_MS } from "./ms";
import { AREAS as ZH_AREAS, REFUSALS_ZH } from "./zh";
import { REFUSAL_SENTENCES } from "./refusals";

/**
 * Every staff dictionary at once, area by area, in all three languages: for
 * the tests, which hold the languages against each other. No page imports
 * this (tests/page-weight.test.ts): a screen reads its words through
 * `staffTranslator` (index.ts), which in the browser has only the language
 * it is read in.
 */
type Areas = typeof EN_AREAS;
type Area<K extends keyof Areas> = { en: Areas[K]; ms: Record<keyof Areas[K], string>; zh: Record<keyof Areas[K], string> };

export const STAFF_AREAS = Object.fromEntries(
  (Object.keys(EN_AREAS) as (keyof Areas)[]).map((k) => [k, { en: EN_AREAS[k], ms: MS_AREAS[k], zh: ZH_AREAS[k] }])
) as { [K in keyof Areas]: Area<K> };

/** The English refusals as sent (refusals.ts), the one list each language's own file is held against. */
export { REFUSAL_SENTENCES };

/** Each staff language's own refusals (ms/refusals.ts, zh/refusals.ts), by language: what each language's chunk brings. */
export const STAFF_REFUSALS_BY_LANGUAGE: Record<"ms" | "zh", Record<string, string>> = { ms: REFUSALS_MS, zh: REFUSALS_ZH };

/** English refusals as sent, in Malay and Chinese side by side, for the tests; those with {0}, {1}… as patterns. */
export const STAFF_REFUSALS: Record<string, { ms: string; zh: string }> = Object.fromEntries(
  REFUSAL_SENTENCES.map((en) => [en, { ms: REFUSALS_MS[en], zh: REFUSALS_ZH[en] }])
);

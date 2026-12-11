import { EN_AREAS } from ".";
import { AREAS as MS_AREAS } from "./ms";
import { AREAS as ZH_AREAS } from "./zh";
import { REFUSALS as REFUSALS_1 } from "./refusals-1";
import { REFUSALS as REFUSALS_2 } from "./refusals-2";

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

/** English refusals as sent, in Malay and Chinese; those with {0}, {1}… as patterns. */
export const STAFF_REFUSALS: Record<string, { ms: string; zh: string }> = { ...REFUSALS_1, ...REFUSALS_2 };

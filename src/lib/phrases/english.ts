/**
 * The English customer phrases this bundle holds, filled by each part
 * (lib/phrases/<part>.ts) as it is loaded: `DICTIONARIES.en` (lib/i18n.ts).
 *
 * On the server, and in the tests, lib/i18n.ts imports every part, so all of
 * them are here. In the browser it imports only lib/phrases/common.ts, and
 * every other part comes with the client modules that say its phrases: each
 * imports the parts it needs (`import "@/lib/phrases/venue";`), so a part is
 * here before any of its phrases is said, and a page's first load carries
 * only the parts its client components import (lib/dictionary-split.ts,
 * ADR 0116).
 */
export const ENGLISH: Record<string, string> = {};

/** A part's phrases, added to `ENGLISH` when the part is loaded; given back as they are, for their type. */
export function english<P extends Record<string, string>>(phrases: P): P {
  Object.assign(ENGLISH, phrases);
  return phrases;
}

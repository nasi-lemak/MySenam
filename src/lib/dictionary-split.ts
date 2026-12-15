/**
 * For `next.config.ts`: in the browser bundle, a page carries only the
 * dictionaries it says: the English parts its client components import, and
 * every language but English fetched by the page that needs one, as a chunk
 * of its own; otherwise every page's JavaScript carries all of them.
 *
 * - The English customer phrases: `lib/i18n.ts`'s imports of its parts
 *   (`./phrases/<part>`) are pointed at `lib/phrases/stand-in.ts`, all but
 *   `./phrases/common` and `./phrases/english`; a client module that says a
 *   part's phrases imports the part itself (ADR 0116).
 * - The customer dictionaries: `lib/i18n.ts`'s imports of `./i18n-ms`,
 *   `./i18n-zh` and `./i18n-ta` are pointed at `lib/i18n-deferred.ts`.
 * - The staff dashboard's: `lib/staff-i18n/index.ts`'s imports of `./ms` and
 *   `./zh` are pointed at `lib/staff-i18n/deferred.ts`.
 *
 * The server bundle, and the tests, import them as written. Only those
 * imports, and only from those two files: the loaders' own `import()` of
 * them (lib/i18n-deferred.ts, lib/staff-i18n/load.ts), and a client module's
 * import of a part, must reach the real files.
 */
export const DEFERRED_DICTIONARY = /^\.\/(i18n-(ms|zh|ta)|ms|zh|phrases\/[\w-]+)$/;

const CUSTOMER = /^\.\/i18n-(ms|zh|ta)$/;
const STAFF = /^\.\/(ms|zh)$/;
/** The English parts every page carries, imported from lib/i18n.ts as written. */
const ENGLISH_PART = /^\.\/phrases\/(?!(common|english)$)[\w-]+$/;
const I18N = /[\\/]src[\\/]lib[\\/]i18n\.ts$/;

/** A webpack `NormalModuleReplacementPlugin` callback (its `resolveData`). */
export function deferDictionaries(resource: { request?: string; contextInfo?: { issuer?: string } }): void {
  const request = resource.request ?? "";
  const issuer = resource.contextInfo?.issuer ?? "";
  if (CUSTOMER.test(request) && I18N.test(issuer)) resource.request = "./i18n-deferred";
  else if (ENGLISH_PART.test(request) && I18N.test(issuer)) resource.request = "./phrases/stand-in";
  else if (STAFF.test(request) && /[\\/]src[\\/]lib[\\/]staff-i18n[\\/]index\.ts$/.test(issuer)) resource.request = "./deferred";
}

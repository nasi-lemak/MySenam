/**
 * For `next.config.ts`: in the browser bundle, the dictionaries of every
 * language but English are fetched by the page that needs one, as a chunk of
 * its own; otherwise every page's JavaScript carries all of them.
 *
 * - The customer dictionaries: `lib/i18n.ts`'s imports of `./i18n-ms`,
 *   `./i18n-zh` and `./i18n-ta` are pointed at `lib/i18n-deferred.ts`.
 * - The staff dashboard's: `lib/staff-i18n/index.ts`'s imports of `./ms` and
 *   `./zh` are pointed at `lib/staff-i18n/deferred.ts`.
 *
 * The server bundle, and the tests, import them as written. Only those
 * imports, and only from those two files: the loaders' own `import()` of
 * them (lib/i18n-deferred.ts, lib/staff-i18n/load.ts) must reach the real
 * files.
 */
export const DEFERRED_DICTIONARY = /^\.\/(i18n-(ms|zh|ta)|ms|zh)$/;

const CUSTOMER = /^\.\/i18n-(ms|zh|ta)$/;
const STAFF = /^\.\/(ms|zh)$/;

/** A webpack `NormalModuleReplacementPlugin` callback (its `resolveData`). */
export function deferDictionaries(resource: { request?: string; contextInfo?: { issuer?: string } }): void {
  const request = resource.request ?? "";
  const issuer = resource.contextInfo?.issuer ?? "";
  if (CUSTOMER.test(request) && /[\\/]src[\\/]lib[\\/]i18n\.ts$/.test(issuer)) resource.request = "./i18n-deferred";
  else if (STAFF.test(request) && /[\\/]src[\\/]lib[\\/]staff-i18n[\\/]index\.ts$/.test(issuer)) resource.request = "./deferred";
}

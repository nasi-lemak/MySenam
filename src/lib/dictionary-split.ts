/**
 * For `next.config.ts`: in the browser bundle, `lib/i18n.ts`'s imports of the
 * Chinese and Tamil dictionaries are pointed at `lib/i18n-deferred.ts`, which
 * fetches the one a page needs as a chunk of its own; otherwise every page's
 * JavaScript carries all four languages. The server bundle, and the tests,
 * import them as written. Only those two imports, and only from `lib/i18n.ts`:
 * `lib/i18n-deferred.ts`'s own `import()` of them must reach the real files.
 */
export const DEFERRED_DICTIONARY = /^\.\/i18n-(zh|ta)$/;

/** A webpack `NormalModuleReplacementPlugin` callback (its `resolveData`). */
export function deferDictionaries(resource: { request?: string; contextInfo?: { issuer?: string } }): void {
  if (DEFERRED_DICTIONARY.test(resource.request ?? "") && /[\\/]src[\\/]lib[\\/]i18n\.ts$/.test(resource.contextInfo?.issuer ?? ""))
    resource.request = "./i18n-deferred";
}

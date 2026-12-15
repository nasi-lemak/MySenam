# ADR 0116: The English customer phrases are in parts, each imported by the client modules that say it

- **Status:** current, decided 2026-12-15 (workstream L of the
  [refinement round](../../audits/refinement-2026-12-15.md)); fixes B181 in
  [known limitations](../../roadmap/known-limitations.md#fixed-since-the-audit). How to add a phrase is in
  [regions and tax](../../product/regions-and-tax.md) (*Languages*); the guard is `tests/phrase-parts.test.ts` and the
  budgets `tests/page-weight.test.ts` ([testing](../../development/testing.md#mobile-speed-and-accessibility)).
  Builds on the deferral of the other languages (B96) and of the staff dashboard's (B95).
- **Context:** every customer page's first load carried the whole English customer dictionary, `src/lib/i18n.ts`:
  about 570 kB of source, 7,544 phrases, 70% of the home page's own code and 85% of the sign-in page's, of which a
  page's client components said a tenth at most. A third of it was said only by the server (emails, notices, page
  metadata, server-drawn pages) and never needed in a browser at all. The script budgets of `/`, `/my-booking`,
  `/classes`, `/venue/[id]`, `/login` and `/tournaments/[id]` had been raised for it. Malay, Chinese and Tamil were
  already fetched only by a page in that language, but each fetch carried the server's phrases too.

## Decision

- **Parts by page area.** The English is in `src/lib/phrases/<part>.ts`, one object per part, and the same keys in
  Malay, Chinese and Tamil in `src/lib/phrases/ms/<part>.ts`, `zh/` and `ta/`, each typed against its English part, so
  a phrase missing in one language does not compile (as the staff dictionaries' areas are). The parts: `common` (the
  shell, and what the client components of more than one area say), `errors` (refusals by code), `server` (said only
  by the server), and one per area of pages: `home`, `venue`, `booking`, `account`, `classes`, `games`,
  `competitions`, `auth`, `for-venues` and `dashboard` (the customer's words the staff dashboard says). Each part's
  file names the routes it is for.
- **A client module imports the parts it says.** `import "@/lib/phrases/venue";` beside its other imports. A part
  adds its phrases to the one English dictionary as it is loaded (`english()`, `src/lib/phrases/english.ts`), which is
  `DICTIONARIES.en`; `t("key")`, `Phrase` and `translator` are unchanged. ES modules load a module's imports before
  it runs, so a part is in the dictionary before any phrase of it is said: first paint never waits for English, and
  what the browser renders is what the server rendered. Server rendering, emails and the tests have every part:
  `src/lib/i18n.ts` imports them all.
- **In the browser, only common.** `next.config.ts` points `src/lib/i18n.ts`'s imports of the other parts at an
  empty stand-in in the browser's bundle (`src/lib/dictionary-split.ts`), as it already did for Malay, Chinese and
  Tamil. A page's first load carries `common` and the parts its client modules import, and no module the browser can
  load reaches `server`.
- **Malay, Chinese and Tamil, one chunk each.** A page in one of them still waits for the language's own chunk before
  it hydrates (`src/lib/i18n-deferred.ts`); the chunk is now every part but `server` (`src/lib/phrases/<language>/index.ts`)
  with the refusals keyed on their English: one fetch per language, cached for every page, so moving between pages
  never waits for a language again. `src/lib/i18n-ms.ts` and the others add the server's part for the server.
- **The guard.** `tests/phrase-parts.test.ts` reads every module the browser can load (from each `"use client"`
  module, by static imports and `import()`) and refuses a phrase it names that is not in `common` or a part it
  imports itself: a string that is a key, a counted phrase's stem, and every key a template or a sum begins
  (`` `games.level.${level}` ``). A module that says a refusal by its code (`errorText`) must import `errors`. It also
  holds that each language's part has its English part's keys, that the server's part is in no browser bundle and said
  by no client module, and that each language's chunk is every part but the server's.
- **Refusals.** The English of a refusal is not needed in the browser to show it: `translateError` shows the server's
  sentence in English, and in another language the code's phrase from that language's chunk, which holds `errors`. So
  `errors` comes only with a module that writes a refusal from its code. A refusal a page's component names itself
  (`t("err.CODE")`) is in that page's part.

## Consequences

- Measured as `tests/page-weight.test.ts` measures (the application's own source of a route's first load), before
  and after: `/` 837 → 330 kB, `/venue/[id]` 1,268 → 889, `/my-booking` 1,057 → 559, `/login` 686 → 181,
  `/play` 823 → 353, `/classes` 1,029 → 531, `/tournaments/[id]` 963 → 500, `/admin` 1,923 → 1,444; the budgets were
  lowered to about a tenth above. What a phone downloads, minified and compressed, is measured from a build by
  `scripts/mobile-audit.mjs`, by hand.
- A phrase goes in a part by where it is said; adding one means choosing its part, and the guard says when the choice
  is wrong. A component that comes to be used by another area keeps importing its part, which then comes with that
  area's pages too; moving its phrases to `common` is a choice the budgets weigh.
- The guard sees the phrases a module names. A phrase's name that reaches a client component as data (in a server's
  answer or a prop) is seen only if the component names its family; one it does not would show its name in English
  and differ from the server's render. In development the browser's console reports such a phrase. This is B225.
- A page in Malay, Chinese or Tamil fetches every page's phrases in that language at once, and `/venue/[id]` carries
  every refusal's English for the pass picker's explanations (B226).
- `tests/i18n.test.ts`, `tests/site.test.ts` and the other tests that read `DICTIONARIES` see every phrase in every
  language as before; tests that read the dictionaries' source read every part.

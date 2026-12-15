/**
 * Three languages, one dictionary.
 *
 * MySenam is used in Malaysia and Singapore by people who are not all
 * comfortable in English, so the customer-facing side speaks Bahasa Malaysia
 * and Simplified Chinese as well (each country offers its own, lib/region.ts). The
 * choice lives in a cookie rather than the URL: this is an application people
 * come to in order to book, not a site they arrive at from a search engine,
 * and a `/ms` prefix on every route would have been a large amount of routing
 * for very little.
 *
 * English is the source text and the others are typed against it, so a
 * phrase added on one side and forgotten on the other does not compile. That
 * is the whole point of the shape below — "is it all translated?" should be a
 * question the build answers, not one somebody has to go and check.
 *
 * The phrases are in parts (lib/phrases/<part>.ts in English, and
 * lib/phrases/ms/<part>.ts, zh/ and ta/ the same keys in Malay, Chinese and
 * Tamil), so a page's JavaScript carries only the English its client
 * components say, and none of what only the server says (ADR 0116). Here they
 * are all, on the server and in the tests: in the browser only common.ts is
 * imported from here, the other parts coming with the client modules that
 * import them (lib/phrases/english.ts), and Malay, Chinese and Tamil each as
 * a chunk of its own when a page is in that language (lib/i18n-deferred.ts).
 */

import { activityName } from "./activity-registry";
import { siteName } from "./site";
import { currencySymbol, plainAmount, region } from "./region";
import { CUSTOMER_ERRORS_MS, MS } from "./i18n-ms";
import { CUSTOMER_ERRORS_ZH, ZH } from "./i18n-zh";
import { CUSTOMER_ERRORS_TA, TA } from "./i18n-ta";
import { ENGLISH } from "./phrases/english";
// In the browser every part but common.ts is a stand-in here (lib/dictionary-split.ts): the client modules that say a
// part's phrases import it themselves.
import common from "./phrases/common";
import errors from "./phrases/errors";
import server from "./phrases/server";
import home from "./phrases/home";
import venue from "./phrases/venue";
import booking from "./phrases/booking";
import account from "./phrases/account";
import classes from "./phrases/classes";
import games from "./phrases/games";
import competitions from "./phrases/competitions";
import auth from "./phrases/auth";
import forVenues from "./phrases/for-venues";
import dashboard from "./phrases/dashboard";

export const LOCALES = ["en", "ms", "zh", "ta"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "ms_lang";

/** What each language calls itself — never translated. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  ms: "Bahasa Malaysia",
  zh: "中文",
  ta: "தமிழ்",
};

/** On the language switch (shown upper-case): a code where that reads, the script where it does not. */
export const LOCALE_SHORT: Record<Locale, string> = {
  en: "en",
  ms: "ms",
  zh: "中文",
  ta: "தமிழ்",
};

/** Gateways by name, for copy (the gateways themselves are server code). */
const GATEWAY_NAMES: Record<string, string> = { billplz: "Billplz", stripe: "Stripe" };

// Dates are formatted with `intlTag(locale)` (lib/region.ts): Intl already
// knows the weekday and month names, so a date belongs in the locale tag,
// not in the dictionary.

export function isLocale(value: string | undefined | null): value is Locale {
  return (LOCALES as readonly string[]).includes(value ?? "");
}

/** The languages this install offers (lib/region.ts), the first its default. */
export function offeredLocales(): Locale[] {
  return region().locales.filter(isLocale);
}

/**
 * The English text, which is also the set of keys, by part (lib/phrases/):
 * which part a phrase goes in is said in docs/product/regions-and-tax.md
 * (*Languages*), and tests/phrase-parts.test.ts refuses one a client module
 * says without importing its part.
 *
 * `{name}` is a placeholder filled at the call site. A key ending `_one` must
 * have an `_other` beside it: English counts, Bahasa Malaysia does not, and
 * `plural()` below is what hides the difference.
 */
export const EN_PARTS = { common, errors, server, home, venue, booking, account, classes, games, competitions, auth, forVenues, dashboard };

type English = typeof common &
  typeof errors &
  typeof server &
  typeof home &
  typeof venue &
  typeof booking &
  typeof account &
  typeof classes &
  typeof games &
  typeof competitions &
  typeof auth &
  typeof forVenues &
  typeof dashboard;


export type Phrase = keyof English;

/**
 * Exported so a test can hold the languages against each other. The English is
 * the parts loaded so far (all of them, but in the browser); Malay, Chinese and
 * Tamil are, in the browser, stand-ins filled when a page is in one.
 */
export const DICTIONARIES: Record<Locale, Record<Phrase, string>> = { en: ENGLISH as Record<Phrase, string>, ms: MS, zh: ZH, ta: TA };

export type Vars = Record<string, string | number>;

export function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text
    // An amount after the currency is written as money() writes it: 4.80, not 4.8.
    .replace(/\{cur\}\{(\w+)\}/g, (whole, name: string) =>
      "cur" in vars && typeof vars[name] === "number" ? `${vars.cur}${plainAmount(vars[name] as number)}` : whole
    )
    .replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

export interface T {
  (phrase: Phrase, vars?: Vars): string;
  /** The `_one` or `_other` form, with `{n}` already filled in. */
  plural(stem: string, n: number, vars?: Vars): string;
  locale: Locale;
  /** What this install calls itself. */
  site: string;
}

/**
 * The name of a refusal the customer can be shown.
 *
 * Derived from the dictionary rather than written out again: a code exists
 * exactly when there is something to say for it, in both languages, and
 * misspelling one in the store is a compile error rather than an English
 * sentence leaking into a Malay page.
 */
type ErrPhrase<P> = P extends `err.${infer C}` ? C : never;
type Stem<C> = C extends `${infer S}_one` ? S : C extends `${infer S}_other` ? S : C;
export type ErrorCode = Stem<ErrPhrase<Phrase>>;

/**
 * Filled into any phrase that names them: the site, the install's currency,
 * how a phone number is written there, the gateway venues pay through and how
 * customers pay with it, a place to search near, and the data law. The staff
 * dictionaries (lib/staff-i18n) are filled with the same.
 */
export function phraseVars(locale: Locale, site: string): Vars {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
  const r = region();
  return {
    site,
    cur: currencySymbol(),
    phoneEx: r.phone.example,
    gateway: GATEWAY_NAMES[r.gateway],
    payMethods: dict[`gw.${r.gateway}.methods` as Phrase] ?? "",
    placeEx: r.placeExample,
    tagline: r.tagline,
    dataAct: r.legal.dataAct,
  };
}

/** Whether the dictionary has this phrase at all (in the browser: in the English parts loaded so far, lib/phrases/english.ts). */
export function hasPhrase(key: string): key is Phrase {
  return key in DICTIONARIES.en;
}

/** Whether this language's dictionary, as this bundle holds it, says the phrase: on the server, any phrase there is. */
function says(locale: Locale, key: string): boolean {
  return key in (DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE]);
}

/** Phrases already reported missing, in development (`missing`). */
const reported = new Set<string>();

/**
 * In development, in the browser: a phrase said that this page's English does
 * not have, because the client module saying it does not import its part
 * (lib/phrases/english.ts). Production shows the phrase's name, as before.
 */
function missing(phrase: string): void {
  if (process.env.NODE_ENV !== "development" || typeof window === "undefined" || reported.has(phrase)) return;
  reported.add(phrase);
  console.error(`The phrase "${phrase}" is not in this page's English: import its part (lib/phrases/) in the module that says it.`);
}

/**
 * The lookup for one language. `{site}` in any phrase is the install's name:
 * on the server that comes from SITE_NAME; in the browser, from the server,
 * through the language provider.
 */
export function translator(locale: Locale, site: string = siteName()): T {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
  const base = phraseVars(locale, site);
  // A language that could not be fetched (lib/i18n-deferred.ts) says what the English has; on the server every language has every phrase.
  const said = (phrase: Phrase): string | undefined => {
    const text = dict[phrase] ?? DICTIONARIES.en[phrase];
    if (text === undefined) missing(phrase);
    return text;
  };
  const t = ((phrase: Phrase, vars?: Vars) => fill(said(phrase) ?? String(phrase), { ...base, ...vars })) as T;
  t.plural = (stem: string, n: number, vars?: Vars) =>
    fill(said(`${stem}_${n === 1 ? "one" : "other"}` as Phrase) ?? stem, { ...base, n, ...vars });
  t.locale = locale;
  t.site = site;
  return t;
}

/** What this language calls a sport. The icons are the same either way. */
/** An activity's name in the page's language, as this country calls it (the catalogue, lib/activity-registry.ts). */
export function sportLabel(t: T, sport: string): string {
  return activityName(sport, t.locale);
}

/** What a refused request sends back: the sentence, and the name of the refusal. */
export interface RefusalBody {
  error?: string;
  code?: string;
  vars?: Vars;
}

/**
 * A refused request, in this language.
 *
 * The code is the good path: the store names the refusal and the dictionary
 * says it, with whatever it quotes filled in — so "Maximum 3 hours per booking"
 * reads as "Maksimum 3 jam bagi setiap tempahan" rather than staying English
 * because it happened to have a number in it. A refusal with no code falls back
 * to matching its exact English, and one matching neither is shown as it came.
 */
export function translateError(t: T, body: string | RefusalBody | null | undefined): string {
  const sentence = typeof body === "string" ? body : (body?.error ?? "");
  const code = typeof body === "string" ? undefined : body?.code;
  if (t.locale === "en") return sentence;
  if (code && (says(t.locale, `err.${code}`) || says(t.locale, `err.${code}_one`)))
    return errorText(t, code as ErrorCode, typeof body === "string" ? undefined : body?.vars);
  return (t.locale === "zh" ? CUSTOMER_ERRORS_ZH : t.locale === "ta" ? CUSTOMER_ERRORS_TA : CUSTOMER_ERRORS_MS)[sentence] ?? sentence;
}

/**
 * The sentence for a refusal, in this language.
 *
 * A code whose phrase counts something (`_one` / `_other`) is looked up through
 * `plural` using `vars.n`, so the caller does not have to know which kind it is.
 */
export function errorText(t: T, code: ErrorCode, vars?: Vars): string {
  const key = `err.${code}`;
  // A name the refusal quotes by its key (a built-in concession's, `pre.con.student`): said in this language, the English kept where there is none.
  const nameKey = vars?.nameKey;
  if (typeof nameKey === "string" && nameKey.startsWith("pre.") && hasPhrase(nameKey) && DICTIONARIES[t.locale]?.[nameKey])
    vars = { ...vars, name: t(nameKey) };
  if (says(t.locale, key)) return t(key as Phrase, vars);
  return t.plural(key, Number(vars?.n ?? 0), vars);
}

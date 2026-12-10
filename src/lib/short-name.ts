/**
 * The short form of a name, as the public sees a declared minor (lib/public-names.ts holds who is shown short, and where;
 * docs/architecture/privacy.md#minors-names-on-public-pages). Pure, with no database, so a guardian's page can show the exact
 * public form of their child's name as they read it.
 */

/**
 * Patronymic and name particles that are not a name of their own (Malay, Indonesian, Arabic, Tamil/Indian, Welsh, Dutch, German, Spanish
 * and French usage), compared lower-case and with dots removed, so "Binti", "bt.", "A/L", "a.l." and "S/O" all match. Install
 * constants, not settings: the list is data, and a particle missing from it only means a minor's short name shows that word's initial.
 */
export const NAME_PARTICLES: ReadonlySet<string> = new Set([
  "bin", "binti", "binte", "bte", "bt", "b", "ibni", "anak", "a/l", "a/p", "al", "ap", "el", "van", "der", "den", "de", "von", "s/o", "d/o",
]);

const isParticle = (word: string): boolean => NAME_PARTICLES.has(word.toLowerCase().replace(/\./g, ""));

/** The first character a reader sees: a whole grapheme ("கு", not "க"; an emoji whole), where the runtime can tell one. */
function firstCharacter(word: string): string {
  const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Segmenter) {
    for (const { segment } of new Segmenter(undefined, { granularity: "grapheme" }).segment(word)) return segment;
    return "";
  }
  return [...word][0] ?? "";
}

/**
 * Their first name and the initial of the first word after it that is not a particle: "Aina Lee" is "Aina L.", "Aina Binti Lim"
 * "Aina L.", "Muthu a/l Kumar" "Muthu K.", "Siti Nur bt Ahmad" "Siti N.". The first word is always kept, even if it is itself a
 * particle ("Van Nguyen" is "Van N."). For each of a pair. The app cannot know the order a name is written in (a Chinese name may be
 * surname first: "Tan Wei Ming" is "Tan W."), so the order is as typed.
 *
 * **Where the rule cannot shorten a name, it fails closed**: a name of one word (typed with no space, "李明轩", "ArjunKrishnan",
 * "Arjun-Krishnan") or of a first word and particles only ("Aina binti") is shown as its first character and a full stop ("李.",
 * "A."), never whole: a word the app cannot split may be a whole name.
 *
 * `failClosed: false` is for adults' names shortened by choice rather than by the minors' rule (an organiser's *everybody short*,
 * the door display, an opponent's captain): there a name the rule cannot shorten keeps its first word, as it always has, since a
 * declared adult's one-word name is what they chose to give.
 */
/** An adult's name shortened by choice: as `shortName`, but a name the rule cannot shorten keeps its first word. */
export const shortAdultName = (name: string): string => shortName(name, { failClosed: false });

export function shortName(name: string, opts: { failClosed?: boolean } = {}): string {
  const failClosed = opts.failClosed ?? true;
  return name
    .split(" / ")
    .map((part) => {
      const words = part.trim().split(/\s+/).filter(Boolean);
      if (words.length === 0) return "";
      const next = words.slice(1).find((w) => !isParticle(w));
      if (next !== undefined) return `${words[0]} ${[...next][0].toUpperCase()}.`;
      return failClosed ? `${firstCharacter(words[0]).toUpperCase()}.` : words[0];
    })
    .join(" / ");
}

import { describe, expect, it } from "vitest";
import { DICTIONARIES, LOCALES } from "../src/lib/i18n";

/**
 * A control's spoken name contains the words it shows (WCAG 2.5.3, *label in name*), so somebody using voice control
 * can say what they see. Where a control's name and its visible text are separate phrases, each pair is listed here and
 * checked in every language: the rendered review of 15 December 2026 found the Malay heart on a venue's page named
 * *Log masuk untuk menyimpan …* beside the visible word *Simpan*.
 */
const PAIRS: [name: string, shown: string][] = [["fav.signIn", "fav.saveShort"]];

describe("a name says what is shown", () => {
  for (const [name, shown] of PAIRS)
    it(`${name} contains ${shown} in every language`, () => {
      for (const locale of LOCALES) {
        const dict = DICTIONARIES[locale] as Record<string, string>;
        expect(dict[name], `${locale} ${name}`).toBeTruthy();
        expect(dict[name].toLocaleLowerCase(), `${locale} ${name}`).toContain(dict[shown].toLocaleLowerCase());
      }
    });
});

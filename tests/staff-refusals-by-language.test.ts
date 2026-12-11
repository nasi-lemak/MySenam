import { afterEach, describe, expect, it, vi } from "vitest";
import { REFUSAL_SENTENCES, STAFF_REFUSALS_BY_LANGUAGE } from "../src/lib/staff-i18n/all";

/**
 * The server's English refusals, said in each staff language by that
 * language's own file (lib/staff-i18n/ms/refusals.ts, zh/refusals.ts), held
 * against the one English list (lib/staff-i18n/refusals.ts). A dashboard read
 * in Malay fetches the Malay alone, and the Chinese alone in Chinese
 * (lib/staff-i18n/load.ts); a refusal a language lacks is shown as the server
 * sent it, in English.
 */

const LANGUAGES = ["ms", "zh"] as const;
const slots = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("each staff language's refusals", () => {
  it("say every English refusal, and nothing that is not one", () => {
    expect(new Set(REFUSAL_SENTENCES).size).toBe(REFUSAL_SENTENCES.length);
    expect(REFUSAL_SENTENCES.length).toBeGreaterThan(1000);
    for (const l of LANGUAGES) {
      const said = STAFF_REFUSALS_BY_LANGUAGE[l];
      for (const en of REFUSAL_SENTENCES) expect(said[en]?.trim(), `${en} in ${l}`).toBeTruthy();
      expect(Object.keys(said).filter((en) => !(REFUSAL_SENTENCES as readonly string[]).includes(en)), l).toEqual([]);
    }
  });

  it("carry the same values in every language as in the English", () => {
    for (const en of REFUSAL_SENTENCES)
      for (const l of LANGUAGES) expect(slots(STAFF_REFUSALS_BY_LANGUAGE[l][en]), `${en} in ${l}`).toEqual(slots(en));
  });

  it("are each language's own: no translation is merely another language's", () => {
    // Malay is written in Latin letters, Chinese in Han characters: neither file holds the other's.
    const han = /[一-鿿]/;
    for (const en of REFUSAL_SENTENCES) {
      expect(han.test(STAFF_REFUSALS_BY_LANGUAGE.ms[en]), `${en} in ms`).toBe(false);
      expect(han.test(STAFF_REFUSALS_BY_LANGUAGE.zh[en]), `${en} in zh`).toBe(true);
    }
  });
});

describe("a staff language's refusals in the browser", () => {
  /** Which language's refusal and phrase modules were evaluated, in order. */
  const evaluated: string[] = [];

  afterEach(() => {
    evaluated.length = 0;
    for (const l of LANGUAGES) {
      vi.doUnmock(`../src/lib/staff-i18n/${l}/refusals`);
      vi.doUnmock(`../src/lib/staff-i18n/${l}`);
    }
    vi.doUnmock("../src/lib/staff-i18n");
    vi.resetModules();
  });

  /**
   * The loader as the browser bundle has it: lib/staff-i18n/index.ts holding
   * the stand-ins (deferred.ts), as next.config.ts arranges, and each language's
   * modules noted when they are evaluated.
   */
  async function browserLoader() {
    vi.resetModules();
    vi.doMock("../src/lib/staff-i18n", async () => {
      const standIns = await vi.importActual<typeof import("../src/lib/staff-i18n/deferred")>("../src/lib/staff-i18n/deferred");
      return {
        STAFF_DICTIONARIES: { en: { "c.save": "Save" }, ms: standIns.MS, zh: standIns.ZH },
        STAFF_REFUSALS_IN: { ms: standIns.REFUSALS_MS, zh: standIns.REFUSALS_ZH },
      };
    });
    for (const l of LANGUAGES) {
      vi.doMock(`../src/lib/staff-i18n/${l}/refusals`, async (actual: () => Promise<unknown>) => {
        evaluated.push(`${l}/refusals`);
        return actual();
      });
      vi.doMock(`../src/lib/staff-i18n/${l}`, async (actual: () => Promise<unknown>) => {
        evaluated.push(l);
        return actual();
      });
    }
    const load = await import("../src/lib/staff-i18n/load");
    const index = (await import("../src/lib/staff-i18n")) as unknown as {
      STAFF_DICTIONARIES: Record<string, Record<string, string>>;
      STAFF_REFUSALS_IN: Record<"ms" | "zh", Record<string, string>>;
    };
    return { ...load, ...index };
  }

  const ANY = "A box holds 3 to 6.";

  it("loads Malay without fetching the Chinese refusals", async () => {
    const { loadStaffDictionary, staffDictionaryLoaded, STAFF_DICTIONARIES, STAFF_REFUSALS_IN } = await browserLoader();
    expect(evaluated).toEqual([]);
    expect(staffDictionaryLoaded("ms")).toBe(false);
    await loadStaffDictionary("ms");
    expect(evaluated.sort()).toEqual(["ms", "ms/refusals"]);
    expect(STAFF_DICTIONARIES.ms["c.save"]).toBe("Simpan");
    expect(STAFF_REFUSALS_IN.ms[ANY]).toBe(STAFF_REFUSALS_BY_LANGUAGE.ms[ANY]);
    expect(Object.keys(STAFF_REFUSALS_IN.zh)).toEqual([]);
  });

  it("loads Chinese without fetching the Malay refusals", async () => {
    const { loadStaffDictionary, STAFF_DICTIONARIES, STAFF_REFUSALS_IN } = await browserLoader();
    await loadStaffDictionary("zh");
    expect(evaluated.sort()).toEqual(["zh", "zh/refusals"]);
    expect(STAFF_DICTIONARIES.zh["c.save"]).toBe("保存");
    expect(STAFF_REFUSALS_IN.zh[ANY]).toBe(STAFF_REFUSALS_BY_LANGUAGE.zh[ANY]);
    expect(Object.keys(STAFF_REFUSALS_IN.ms)).toEqual([]);
  });

  it("loads English without fetching any", async () => {
    const { loadStaffDictionary } = await browserLoader();
    await loadStaffDictionary("en");
    expect(evaluated).toEqual([]);
  });
});

describe("a refusal a staff language does not say", () => {
  afterEach(() => {
    vi.doUnmock("../src/lib/staff-i18n/ms/refusals");
    vi.resetModules();
  });

  it("is shown as the server sent it, in English, and the rest still in the language", async () => {
    const missing = "A box holds 3 to 6.";
    const kept = REFUSAL_SENTENCES.find((en) => en !== missing && !en.includes("{"))!;
    vi.resetModules();
    vi.doMock("../src/lib/staff-i18n/ms/refusals", async (actual: () => Promise<{ REFUSALS: Record<string, string> }>) => {
      const { [missing]: _dropped, ...rest } = (await actual()).REFUSALS;
      return { REFUSALS: rest };
    });
    const { staffTranslator, staffRefusal } = await import("../src/lib/staff-i18n");
    expect(staffRefusal(missing, "ms")).toBeNull();
    expect(staffTranslator("ms", "MySenam").err({ error: missing })).toBe(missing);
    expect(staffTranslator("ms", "MySenam").err({ error: kept })).toBe(STAFF_REFUSALS_BY_LANGUAGE.ms[kept]);
    // English is never looked up: it is the language the server writes in.
    expect(staffRefusal(kept, "en")).toBeNull();
  });
});

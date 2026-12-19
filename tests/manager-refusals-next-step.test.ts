import { describe, expect, it } from "vitest";
import { DICTIONARIES, LOCALES } from "../src/lib/i18n";
import { STAFF_DICTIONARIES } from "../src/lib/staff-i18n";
import { REFUSAL_SENTENCES, STAFF_REFUSALS_BY_LANGUAGE } from "../src/lib/staff-i18n/all";

/**
 * A refusal saying only a manager may do something says what to do next (B264;
 * docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields): ask a manager, and where on the dashboard a
 * manager does it, by the tab's own name (or the panel's, for those at the foot of a manager's dashboard), in every
 * language the refusal is said in. What is refused is not changed, only what is said.
 */

/** The coded refusals (lib/phrases/errors.ts) that say only a manager may do it. */
const CODED = [
  "err.CLASS_PRIORITY_MANAGERS",
  "err.OVERRIDE_NOT_ALLOWED",
  "err.UNPAY_MANAGER",
  "err.COACH_CHANGE_MANAGER",
  "err.R9_OVERRIDE_MANAGERS",
  "err.TD_MANAGER_MOVE",
  "err.TD_MANAGER_ONLY",
  "err.ATTENDANCE_EARLY",
  "err.ATTENDANCE_CLOSED",
  "err.ATTENDANCE_MANAGER",
  "err.CLS3_REQ_NOT_YOURS",
  "err.SAFE1_WINDOW_MANAGERS",
  "err.YG_VERIFY",
  "err.MOVE_KEEP_MANAGER",
] as const;

/** Where a manager does it, in each staff language: the dashboard's tabs, and the panels at the foot of a manager's dashboard. */
const placesIn = (l: "en" | "ms" | "zh") => {
  const d = STAFF_DICTIONARIES[l] as Record<string, string>;
  return [...Object.keys(d).filter((k) => k.startsWith("sh.tab.")), "ppls.ns.title", "ysg.title", "att.title"].map((k) => d[k]);
};
/** Tamil has no dashboard of its own: the tabs as the Tamil refusals name them. */
const TAMIL_PLACES = ["முன்பதிவுகள்", "வகுப்புகள்", "போட்டிகள்", "இளைஞர் குழுக்கள்"];
const ASK = { en: /\bAsk\b|A manager keeps/, ms: /\bMinta\b|Pengurus menyimpannya/, zh: /请(联系)?(该员工或)?经理|请联系|经理可在/, ta: /கேளுங்கள்|மேலாளர் முன்பதிவுகள்/ };

const sayingOnlyAManager = /\bonly (a|the) (venue's )?(business )?manager|only a venue's manager|only the member of staff who asked, or a manager/i;

describe("a refusal that only a manager may do something", () => {
  it("each coded one names the next step and where, in English, Malay, Chinese and Tamil", () => {
    for (const locale of LOCALES) {
      const said = DICTIONARIES[locale] as Record<string, string>;
      for (const key of CODED) {
        const text = said[key];
        expect(text, `${key} in ${locale}`).toMatch(ASK[locale]);
        const places = locale === "ta" ? TAMIL_PLACES : placesIn(locale);
        expect(places.some((p) => text.includes(p)), `${key} in ${locale} names a place: ${text}`).toBe(true);
      }
    }
  });

  it("no coded English refusal says only a manager may do it without saying what to do next", () => {
    const en = DICTIONARIES.en as Record<string, string>;
    const bare = Object.keys(en).filter((k) => k.startsWith("err.") && sayingOnlyAManager.test(en[k]) && !ASK.en.test(en[k]) && !/Ask the venue/.test(en[k]));
    expect(bare).toEqual([]);
  });

  it("each refusal the server sends in English names the next step and where, and is said so in Malay and Chinese", () => {
    const managers = REFUSAL_SENTENCES.filter((s) => sayingOnlyAManager.test(s));
    expect(managers.length).toBeGreaterThanOrEqual(10);
    for (const en of managers) {
      // A refusal of nobody in particular: the line kept for a route that no longer sends it.
      if (en === "Only a business manager or the platform owner can do that.") continue;
      expect(en).toMatch(ASK.en);
      expect(placesIn("en").some((p) => en.includes(p)), `${en} names a place`).toBe(true);
      for (const l of ["ms", "zh"] as const) {
        const said = STAFF_REFUSALS_BY_LANGUAGE[l][en];
        expect(said, `${en} in ${l}`).toMatch(ASK[l]);
        expect(placesIn(l).some((p) => said.includes(p)), `${en} in ${l} names a place: ${said}`).toBe(true);
      }
    }
  });

  it("the staff dashboard's own: a counter payment of an earlier day, and the overrides the desk only reads", () => {
    for (const l of ["en", "ms", "zh"] as const) {
      const d = STAFF_DICTIONARIES[l] as Record<string, string>;
      expect(d["p8a.cx.managerOnly"]).toMatch(ASK[l]);
      expect(d["p8a.cx.managerOnly"]).toContain(d["sh.tab.bookings"]);
      expect(d["r9.set.desk"]).toMatch(ASK[l]);
    }
  });
});

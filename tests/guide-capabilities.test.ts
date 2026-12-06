import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { BUILTIN_ACTIVITIES } from "../src/lib/activity-catalogue";
import { DICTIONARIES, LOCALES } from "../src/lib/i18n";
import { STAFF_ACTIONS } from "../src/lib/roles";
import {
  CAPABILITIES,
  CAPABILITY_GROUPS,
  INTEGRATIONS,
  INTEGRATION_ROWS,
  LIVE_VERIFIED,
  OUTCOME_THEMES,
  REQUIREMENTS,
  availabilityOf,
  availableCapabilities,
  capability,
  requireCapability,
  unsupportedCapabilities,
  verificationOf,
} from "../src/lib/guide/capabilities";
import { DASHBOARD_TABS } from "../src/lib/guide/shell";

/**
 * The capability registry is tied to the repository's own account of itself
 * (docs/features/venue-guide.md#the-capability-registry): an available
 * capability rests on a row of docs/product/feature-status.md that says it is
 * implemented and tested (or tested against fakes, naming its integration);
 * an unsupported one on a row that says it is not built, a known-limitations
 * anchor or an activity's `supportNote`. The guide cannot say MySenam does
 * something its own matrix does not.
 */

const ROOT = path.join(__dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

// The matrix: | Capability | Status | Behaviour | Code | Tests | Gaps |
const rows = new Map<string, { status: string; gaps: string }>();
for (const line of read("docs/product/feature-status.md").split("\n")) {
  if (!/^\|\s*[^-|\s]/.test(line) || line.split("|").length < 8 || /^\|\s*Capability\s*\|/.test(line)) continue;
  const cells = line.split(/(?<!\\)\|/).map((c) => c.trim());
  rows.set(cells[1], { status: cells[2], gaps: cells[6] });
}

/** GitHub's anchors for the register's headings. */
function anchors(text: string): Set<string> {
  return new Set(
    text
      .split("\n")
      .filter((l) => /^#{1,6}\s/.test(l))
      .map((l) =>
        l
          .replace(/^#{1,6}\s+/, "")
          .trim()
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s_-]/gu, "")
          .replace(/\s/g, "-")
      )
  );
}
const limitationAnchors = anchors(read("docs/roadmap/known-limitations.md"));

describe("the capability registry", () => {
  it("is not empty, and names each capability once, in words and hyphens", () => {
    expect(CAPABILITIES.length).toBeGreaterThan(60);
    const ids = CAPABILITIES.map((c) => c.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    for (const id of ids) expect(id, id).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
    expect(requireCapability("memberships").id).toBe("memberships");
    expect(capability("no-such-thing")).toBeUndefined();
    expect(() => requireCapability("no-such-thing")).toThrow();
  });

  it("covers everything the owner's list names, and the things that are not supported", () => {
    const has = (id: string) => expect(capability(id), id).toBeDefined();
    // Courts and resources, shared facilities and linked courts, buffers, prices from a date, concessions, promo codes.
    ["resources", "shared-facilities", "linked-courts", "buffers", "peak-pricing", "rates-from-date", "concessions", "promo-codes"].forEach(has);
    // Memberships, family and guardian rules, passes, classes and coaching, tournaments, leagues, open games, hire.
    ["memberships", "family-memberships", "guardians", "passes", "classes", "coaching", "tournaments", "leagues", "open-games", "equipment-hire"].forEach(has);
    // Staff, the counter and cash-up, payments three ways, refunds and credit notes, check-in and unstaffed access, sign-offs.
    ["staff-invitations", "staff-roles", "counter-payments", "cash-up", "pay-online-billplz", "pay-online-stripe", "stored-credit", "refunds", "receipts-tax", "check-in", "unstaffed-access", "sign-offs", "activity-approvals"].forEach(has);
    // Test bookings, branches and copying, e-invoicing, messages, company accounts, reports and exports, venue cancellations, languages.
    ["test-bookings", "branches", "branch-copy", "e-invoicing", "whatsapp-messages", "email-messages", "company-accounts", "reports", "exports", "venue-cancellations", "languages"].forEach(has);
    // Not supported: per-venue WhatsApp numbers, web push, a native app. (Gym entry without a session is built: lib/entries.ts.)
    for (const id of ["venue-whatsapp-number", "web-push", "native-app"]) expect(capability(id)?.status, id).toBe("unsupported");
    expect(capability("gym-walk-in")?.status).toBe("available");
    expect(unsupportedCapabilities().length + availableCapabilities().length).toBe(CAPABILITIES.length);
  });

  it("rests each available capability on a feature-status row that says it is implemented", () => {
    const bad: string[] = [];
    for (const c of availableCapabilities()) {
      const row = c.featureRow === null ? undefined : rows.get(c.featureRow);
      if (!row) {
        bad.push(`${c.id}: no row called ${JSON.stringify(c.featureRow)}`);
        continue;
      }
      if (row.status !== "IMPLEMENTED_AND_TESTED" && row.status !== "INTEGRATION_VERIFICATION_REQUIRED") bad.push(`${c.id}: its row is ${row.status}`);
      if (row.status === "INTEGRATION_VERIFICATION_REQUIRED" && !c.requires.includes("integration")) bad.push(`${c.id}: its row needs a live check, and requires does not list "integration"`);
    }
    expect(bad).toEqual([]);
  });

  it("lists its integrations exactly when it requires one, and names a row's live-check dependency in its gaps", () => {
    for (const c of CAPABILITIES) {
      const needs = c.requires.includes("integration");
      expect(needs, c.id).toBe((c.integrations ?? []).length > 0);
      for (const i of c.integrations ?? []) expect(INTEGRATIONS, c.id).toContain(i);
      for (const r of c.requires) expect(REQUIREMENTS).toContain(r);
      // A row that pays or messages through a service names that integration in its gaps (AGENTS.md rule 7).
      if (needs && c.status === "available") {
        const row = rows.get(c.featureRow!)!;
        if (row.status === "IMPLEMENTED_AND_TESTED") expect(row.gaps, `${c.id}: ${row.gaps}`).toMatch(/integration|gateway|live|Meta|provider/i);
      }
    }
  });

  it("says what an unsupported one is and what to do instead, and shows where that comes from", () => {
    const catalogue = new Map(BUILTIN_ACTIVITIES.map((a) => [a.key, a]));
    for (const c of unsupportedCapabilities()) {
      expect(c.alternativeKey, c.id).toBeTruthy();
      expect(c.requires, c.id).toEqual([]);
      // Its source: a row of the matrix, a known-limitations anchor, or an activity's own support note.
      const sources = [c.featureRow !== null, c.limitation !== undefined, c.activityNote !== undefined].filter(Boolean);
      expect(sources.length, `${c.id} has no source`).toBeGreaterThan(0);
      if (c.featureRow !== null) expect(rows.has(c.featureRow), `${c.id}: no row ${c.featureRow}`).toBe(true);
      if (c.limitation !== undefined) expect(limitationAnchors.has(c.limitation), `${c.id}: no heading ${c.limitation}`).toBe(true);
      if (c.activityNote !== undefined) {
        const a = catalogue.get(c.activityNote);
        expect(a, `${c.id}: no activity ${c.activityNote}`).toBeDefined();
        expect(a!.support, c.id).not.toBe("full");
        expect(a!.supportNote, c.id).toBeTruthy();
      }
    }
    // Where the register says a capability is not built, it is not offered as available: those rows are not any available one's.
    const available = new Set(availableCapabilities().map((c) => c.featureRow));
    for (const [name, row] of rows) if (["UNSUPPORTED", "BLOCKED"].includes(row.status)) expect(available.has(name), name).toBe(false);
  });

  it("has a title and a blurb in every language, and what to do instead where it is not supported", () => {
    for (const c of CAPABILITIES) {
      const keys = [c.titleKey, c.blurbKey, ...(c.alternativeKey ? [c.alternativeKey] : [])];
      for (const locale of LOCALES)
        for (const key of keys) expect((DICTIONARIES[locale] as Record<string, string>)[key]?.trim(), `${c.id}: ${key} in ${locale}`).toBeTruthy();
    }
  });

  it("says why each available capability matters, under one of the four themes, in every language; an unsupported one has no outcome", () => {
    for (const c of availableCapabilities()) {
      expect(OUTCOME_THEMES, c.id).toContain(c.theme);
      expect(c.outcomeKey, c.id).toBe(`gcap.${c.id}.outcome`);
      for (const locale of LOCALES) expect((DICTIONARIES[locale] as Record<string, string>)[c.outcomeKey!]?.trim(), `${c.id}: outcome in ${locale}`).toBeTruthy();
    }
    for (const c of unsupportedCapabilities()) expect([c.theme, c.outcomeKey], c.id).toEqual([undefined, undefined]);
    // Every theme has something under it.
    for (const theme of OUTCOME_THEMES) expect(availableCapabilities().some((c) => c.theme === theme), theme).toBe(true);
  });

  it("words an outcome as a consequence of what the capability does, never a promise: no guarantee, figure or promised growth", () => {
    const promises = [
      /guarantee/i,
      /\bensures?\b/i,
      /\bincreas\w* (your )?(revenue|income|sales|profits?|occupancy|bookings)/i,
      /\b(more|higher) (revenue|income|sales|profits?|occupancy)\b/i,
      // "Reduce double bookings" is a consequence; "double your bookings" would be a promise.
      /\bdoubl\w* (your|the) /i,
      /\bdoubl\w* (revenue|income|sales|profits?|occupancy)/i,
      /\bboost/i,
      /\bmaximi[sz]/i,
      /\bsav(e|es|ing|ings)\b/i,
      /\bfull(er)? (courts|venue)/i,
    ];
    const bad: string[] = [];
    for (const c of availableCapabilities()) {
      const en = DICTIONARIES.en[c.outcomeKey!];
      for (const p of promises) if (p.test(en)) bad.push(`${c.id}: ${p} in "${en}"`);
      // An outcome is short, and no language puts a number, a percentage or a guarantee in it (ASCII and Tamil digits).
      expect(en.length, c.id).toBeLessThanOrEqual(110);
      for (const locale of LOCALES) {
        const text = (DICTIONARIES[locale] as Record<string, string>)[c.outcomeKey!];
        if (/[0-9௦-௯%％]/.test(text)) bad.push(`${c.id}: a figure in ${locale}: "${text}"`);
        if (/jamin|保证|保證|உத்தரவாத/i.test(text)) bad.push(`${c.id}: a guarantee in ${locale}: "${text}"`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("names a real staff action, where it says who may use the screen, and a real tab", () => {
    for (const c of CAPABILITIES) {
      if (c.staffAction) expect(Object.keys(STAFF_ACTIONS), c.id).toContain(c.staffAction);
      if (c.configure) {
        expect(DASHBOARD_TABS, c.id).toContain(c.configure.tab);
        // Who may use a screen is always said: a staff action, or null for one the front desk uses too.
        expect(c.staffAction !== undefined, `${c.id} has a screen and does not say who may use it`).toBe(true);
      }
      expect(CAPABILITY_GROUPS, c.id).toContain(c.group);
    }
  });

  it("labels what it needs in the guide's five words", () => {
    expect(availabilityOf(requireCapability("check-in"))).toBe("now");
    expect(availabilityOf(requireCapability("memberships"))).toBe("configuration");
    expect(availabilityOf(requireCapability("go-live"))).toBe("approval");
    expect(availabilityOf(requireCapability("pay-online-billplz"))).toBe("integration");
    expect(availabilityOf(requireCapability("web-push"))).toBe("unsupported");
  });

  it("says of a gym what its catalogue entry does: entry without a session is built, and listed with the gym", () => {
    const gym = BUILTIN_ACTIVITIES.find((a) => a.key === "gym")!;
    expect([gym.support, gym.supportNote, gym.entrySuited]).toEqual(["full", null, true]);
    expect(requireCapability("gym-walk-in")).toMatchObject({ status: "available", activityNote: "gym" });
    expect(requireCapability("open-day-pass")).toMatchObject({ status: "available", activityNote: "climbing" });
  });
});

describe("what a public page may say of how far something is checked", () => {
  // The roadmap: | Item | Status | ... |
  const roadmap = new Map<string, string>();
  for (const line of read("docs/roadmap/roadmap.md").split("\n")) {
    if (!/^\|\s*[^-|\s]/.test(line)) continue;
    const cells = line.split(/(?<!\\)\|/).map((c) => c.trim());
    if (cells.length > 3) roadmap.set(cells[1], cells[2]);
  }

  it("calls a service live-verified exactly when its feature-status row no longer waits on a live check", () => {
    for (const i of INTEGRATIONS) {
      const row = rows.get(INTEGRATION_ROWS[i]);
      expect(row, `${i}: no row called ${INTEGRATION_ROWS[i]}`).toBeDefined();
      expect(LIVE_VERIFIED[i], `${i}: its row is ${row!.status}`).toBe(row!.status === "IMPLEMENTED_AND_TESTED");
    }
    // While none is, every capability resting on one says so, and no other does.
    for (const c of availableCapabilities()) {
      const waits = (c.integrations ?? []).some((i) => !LIVE_VERIFIED[i]);
      expect(verificationOf(c), c.id).toBe(waits ? "not-live-verified" : "tested");
    }
    expect(verificationOf(requireCapability("pay-online-billplz"))).toBe("not-live-verified");
    expect(verificationOf(requireCapability("door-devices"))).toBe("not-live-verified");
    expect(verificationOf(requireCapability("memberships"))).toBe("tested");
    for (const c of unsupportedCapabilities()) expect(verificationOf(c), c.id).toBeNull();
  });

  it("says Planned only of something unsupported whose roadmap row is accepted work", () => {
    const planned = CAPABILITIES.filter((c) => c.planned);
    expect(planned.map((c) => c.id)).toContain("web-push");
    for (const c of planned) {
      expect(c.status, c.id).toBe("unsupported");
      expect(roadmap.get(c.planned!), `${c.id}: ${c.planned}`).toBe("PLANNED");
    }
    // Blocked work is not planned: smart locks wait on a vendor, Reserve with Google on a partner.
    for (const id of ["smart-locks", "google-booking"]) expect(capability(id)?.planned, id).toBeUndefined();
  });

  it("offers a venue's own door or turnstile as built, needing the venue's device, and keeps the per-person keypad code unsupported", () => {
    const door = requireCapability("door-devices");
    expect(door.status).toBe("available");
    expect(door.integrations).toEqual(["entry-device"]);
    expect(availabilityOf(door)).toBe("integration");
    expect(requireCapability("door-credentials").status).toBe("unsupported");
    // A door code is shown, not an entry: the words never say the log shows who entered.
    for (const l of LOCALES) expect(DICTIONARIES[l]["gcap.door-credentials.alt"], l).not.toMatch(/who entered|siapa masuk|谁在何时进入/);
  });
});

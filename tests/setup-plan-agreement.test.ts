import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_GEOCODER = "off";
for (const name of ["SMTP_URL", "MAIL_FROM", "SES_ACCESS_KEY_ID", "SES_SECRET_ACCESS_KEY", "SES_REGION", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"]) delete process.env[name];

import { createAdmin } from "../src/lib/admin-auth";
import { getDb } from "../src/lib/db";
import { savePaymentSettings } from "../src/lib/payments";
import { createPassProduct } from "../src/lib/pass-products";
import { fillHolidays } from "../src/lib/peak";
import { markDetailsChecked, venueSetup, type VenueSetup } from "../src/lib/setup";
import { SETUP_STEP_IDS, setupComplete, setupSteps, type SetupFacts } from "../src/lib/setup-steps";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { acknowledge, emptyAnswers, type Acknowledgement } from "../src/lib/guide/answers";
import { setupView } from "../src/lib/guide/http";
import { buildSetupPlan, type SetupPlan } from "../src/lib/guide/plan";
import { emptyProfile } from "../src/lib/guide/profile-types";

/**
 * One setup plan (COM-04; docs/features/venue-guide.md#the-checklist-and-the-journey): the dashboard's checklist
 * (`GET /api/admin/setup`, `venueSetup`) and the venue guide's plan (`GET /api/admin/guide/setup`, `setupView`) take
 * which steps are needed and done from one function (`setupSteps`, lib/setup-steps.ts), so over every state a venue
 * can be in they agree: on each step the checklist shows that the plan also has, on what is needed, and on whether
 * the venue is set up. Held as properties over many venue states, built in the database the way staff build them, and
 * over every combination of the facts the steps read.
 */

/** The ways a venue's setup moves, each as staff (or a customer) would move it. */
const TOGGLES = ["court", "details", "testBooking", "onlineAccount", "payToHold", "paidOnline", "reviewed", "photos", "facilities", "pass", "retiredPass", "holidays"] as const;
type Toggle = (typeof TOGGLES)[number];

let adminId: number;
let seq = 0;
const date = addDays(todayISO(), 4);

async function venueWith(on: ReadonlySet<Toggle>): Promise<number> {
  const n = ++seq;
  const made = await createVenue({ name: `Agree Hall ${n}`, area: "Cheras", address: `${n} Jalan Setuju`, phone: `03123${String(n).padStart(5, "0")}` });
  if (!made.ok) throw new Error(made.error);
  const venueId = made.venue.id;
  const db = getDb();
  if (on.has("court")) {
    const court = await createCourt({ venueId, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!court.ok) throw new Error(court.error);
    if (on.has("testBooking")) {
      const booked = await createBooking({ courtId: court.court.id, date, hours: [10], name: "Test Booking", phone: `01700${String(n).padStart(5, "0")}` });
      if (!booked.ok) throw new Error(booked.error);
    }
  }
  if (on.has("details")) await markDetailsChecked(venueId);
  if (on.has("onlineAccount")) {
    const saved = await savePaymentSettings(venueId, { apiKey: `agree-key-${n}`, collectionId: `col${n}`, xSignatureKey: `sig-${n}`, sandbox: true, enabled: true });
    if (!saved.ok) throw new Error(saved.error);
  }
  if (on.has("payToHold")) await db.prepare("UPDATE venues SET pay_to_hold = 1 WHERE id = ?").run(venueId);
  if (on.has("paidOnline"))
    await db
      .prepare("INSERT INTO online_payments (provider, bill_id, url, venue_id, amount, status, payer_name, payer_phone, paid_at) VALUES ('billplz', ?, 'https://pay.example.test', ?, 20, 'paid', 'Payer', '0100000000', datetime('now'))")
      .run(`agree-bill-${n}`, venueId);
  if (on.has("reviewed")) await acknowledge(venueId, "cancellation-terms", { id: adminId, name: "Agree Manager" });
  if (on.has("photos"))
    await db.prepare("INSERT INTO venue_photos (venue_id, key, width, height, color, position) VALUES (?, ?, 800, 600, '#808080', 0)").run(venueId, `agree-photo-${n}`);
  if (on.has("facilities")) await db.prepare("UPDATE venues SET amenities = ARRAY['showers'] WHERE id = ?").run(venueId);
  if (on.has("holidays")) {
    const filled = await fillHolidays(venueId, "Selangor");
    if (!filled.ok || filled.added === 0) throw new Error("holidays");
  }
  if (on.has("pass") || on.has("retiredPass")) {
    const pass = await createPassProduct(venueId, { name: "Ten visits", entries: 10, price: 150, validDays: 90 }, adminId);
    if (!pass.ok) throw new Error(pass.error);
    if (on.has("retiredPass") && !on.has("pass")) await db.prepare("UPDATE pass_products SET retired_at = now() WHERE venue_id = ?").run(venueId);
  }
  return venueId;
}

/** The two views agree: each step of the checklist that the plan also lists, what is needed, and whether it is all done. */
function expectAgreement(checklist: VenueSetup, plan: SetupPlan, label: string) {
  expect(checklist.steps.map((s) => s.id), label).toEqual([...SETUP_STEP_IDS]);
  for (const step of checklist.steps) {
    const item = plan.items.find((i) => i.id === step.id);
    // A step the plan leaves out for this venue (online payment for one that said it takes none, memberships before it
    // offers any) is not needed by either: it is never one of the needed ones.
    if (!item) {
      expect(step.required, `${label}: ${step.id} needed but not in the plan`).toBe(false);
      continue;
    }
    expect(item.required, `${label}: ${step.id} needed`).toBe(step.required);
    expect(item.state.status === "done", `${label}: ${step.id} done`).toBe(step.done);
  }
  // The plan needs nothing the checklist does not.
  for (const item of plan.items.filter((i) => i.required)) expect(SETUP_STEP_IDS as readonly string[], `${label}: ${item.id}`).toContain(item.id);
  // Set up in one is set up in the other; and the checklist's count of steps left is the plan's.
  expect(checklist.complete, label).toBe(plan.counts.requiredOpen === 0);
  expect(checklist.steps.filter((s) => s.required && !s.done).length, label).toBe(plan.counts.requiredOpen);
}

/** A deterministic spread of venue states: none, all, ready to take bookings at the counter or online, each alone, each left out, and a fixed pseudo-random sample. */
function states(): Set<Toggle>[] {
  const ready: Toggle[] = ["court", "details", "testBooking"];
  const out: Set<Toggle>[] = [new Set(), new Set(TOGGLES), new Set(ready), new Set([...ready, "photos", "facilities", "pass"]), new Set([...ready, "onlineAccount", "reviewed"])];
  for (const t of TOGGLES) {
    out.push(new Set([t, ...(t === "testBooking" ? (["court"] as Toggle[]) : [])]));
    out.push(new Set(TOGGLES.filter((x) => x !== t)));
  }
  let seed = 20261211;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 14; i++) out.push(new Set(TOGGLES.filter(() => next() < 0.5)));
  return out;
}

beforeAll(async () => {
  const made = await createVenue({ name: "Agree Home", area: "Cheras", address: "0 Jalan Setuju", phone: "0312300000" });
  if (!made.ok) throw new Error(made.error);
  const admin = await createAdmin({ name: "Agree Manager", email: "agree@setup-plan.test", password: "a long enough password", venueId: made.venue.id, role: "manager" });
  if (!admin.ok) throw new Error(admin.error);
  adminId = admin.admin.id;
});

describe("the checklist and the guide's plan, over venue states in the database", () => {
  it("agree on every step they share, on what is needed, and on whether the venue is set up", async () => {
    const seen = new Set<string>();
    for (const on of states()) {
      const venueId = await venueWith(on);
      const label = [...on].sort().join("+") || "nothing";
      const checklist = await venueSetup(venueId);
      const view = await setupView(venueId, "manager");
      expectAgreement(checklist, view.plan, label);
      seen.add(`${checklist.complete}:${checklist.steps.find((s) => s.id === "cancellation-terms")!.required}`);
    }
    // The sample reached set up and not, with the cancellation review needed and not.
    expect([...seen].sort()).toEqual(["false:false", "false:true", "true:false", "true:true"]);
  }, 120_000);

  it("needs the cancellation review where money is taken online in any of the three ways, and only there", async () => {
    for (const way of ["onlineAccount", "payToHold", "paidOnline"] as const) {
      const venueId = await venueWith(new Set<Toggle>(["court", "details", "testBooking", way]));
      const checklist = await venueSetup(venueId);
      expect(checklist.onlineMoney, way).toBe(true);
      expect(checklist.complete, way).toBe(false);
      const view = await setupView(venueId, "manager");
      expect(view.plan.items.find((i) => i.id === "cancellation-terms")!.required, way).toBe(true);
    }
    const counter = await venueSetup(await venueWith(new Set<Toggle>(["court", "details", "testBooking"])));
    expect(counter).toMatchObject({ onlineMoney: false, complete: true });
  });
});

describe("the one rule, over every combination of the facts", () => {
  it("is what the plan shows for a profile with those facts", () => {
    const keys = ["courts", "detailsChecked", "testBooking", "onlinePayment", "photos", "facilities", "counterSells", "onlineMoney", "cancellationReviewed", "holidays"] as const;
    for (let mask = 0; mask < 1 << keys.length; mask++) {
      const has = (k: (typeof keys)[number]) => (mask & (1 << keys.indexOf(k))) !== 0;
      const facts: SetupFacts = {
        courts: has("courts") ? 2 : 0,
        detailsChecked: has("detailsChecked"),
        testBooking: has("testBooking"),
        onlinePayment: has("onlinePayment"),
        photos: has("photos"),
        facilities: has("facilities"),
        counterSells: has("counterSells"),
        onlineMoney: has("onlineMoney"),
        cancellationReviewed: has("cancellationReviewed"),
        holidays: has("holidays"),
      };
      // The profile the plan reads, with those facts where the profile keeps them.
      const profile = emptyProfile(1);
      profile.setup = { ...profile.setup, courts: facts.courts, detailsChecked: facts.detailsChecked, testBooking: facts.testBooking, onlinePayment: facts.onlinePayment, photos: facts.photos, facilities: facts.facilities };
      profile.commerce.passProducts = facts.counterSells ? 1 : 0;
      profile.payments.online.accountEnabled = facts.onlinePayment;
      profile.policies.payToHold = facts.onlineMoney && !facts.onlinePayment;
      profile.rates.holidays = facts.holidays ? 3 : 0;
      // An enabled account is money taken online: such a combination is not a venue there can be.
      if (facts.onlinePayment && !facts.onlineMoney) continue;
      const acknowledged: Record<string, Acknowledgement> = facts.cancellationReviewed ? { "cancellation-terms": { at: "2026-12-11 10:00:00", byAdminId: 1, byName: "Musa" } } : {};
      const plan = buildSetupPlan({ profile, answers: emptyAnswers(), acknowledged, role: "manager" });
      const steps = setupSteps(facts);
      const checklist = { ...facts, venueId: 1, dismissed: false, steps, complete: setupComplete(steps), holidayState: null };
      expectAgreement(checklist, plan, JSON.stringify(facts));
    }
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { CancelPolicyEditor } from "../../src/components/admin/CancelPolicyEditor";
import { OnlinePaymentsPanel } from "../../src/components/admin/OnlinePaymentsPanel";
import { AdvancedSettings } from "../../src/components/admin/AdvancedSettings";
import { TaxEditor } from "../../src/components/admin/TaxEditor";
import type { ManagedVenue } from "../../src/components/admin/shared";
import { forgetStaffRole, rememberStaffRole } from "../../src/components/admin/useStaffRole";

/**
 * B317 (the journey walk of 19 December 2026): the venue's page showed a manager settings that do nothing yet ("Player
 * payment window: Not active yet", "Player withdrawal cutoff: Inactive proposal only", "Recruitment holds (future
 * feature)") beside the ones setting up a venue needs, and its sales tax among them. A setting not in use is not shown (and
 * not asked for), with no gate turned on and nothing saved thrown away; the sales tax, time zone and calendar feed fold under
 * *Advanced*, open by themselves where one is already set.
 */

let answers: Record<string, unknown>;
let asked: string[];
function serve(over: Record<string, unknown> = {}) {
  asked = [];
  answers = over;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = String(url);
      asked.push(u);
      const key = Object.keys(answers).find((k) => u.startsWith(k));
      return { ok: true, status: 200, json: async () => (key ? answers[key] : {}) };
    })
  );
}

afterEach(() => {
  cleanup();
  forgetStaffRole();
  vi.unstubAllGlobals();
});

const POLICY = { lateKeep: null, giveBack: false, strikeLimit: null, strikeDays: 30, onlineRefunds: "staff", refundWithinDays: 7 };
const SETTINGS = {
  provider: "billplz", providerName: "Billplz", choices: [{ id: "billplz", name: "Billplz", methods: "FPX", fields: [] }],
  configured: false, enabled: false, sandbox: false, details: {}, unreadable: false, updatedAt: null,
};
const PAYMENTS = { "/api/admin/online-payments": { payments: [], refundsOwed: [], refundsInFlight: [], disputes: [], workload: null, refundWithinDays: 7 } };
const venues = [{ id: 3, name: "Hall", courts: [] }] as unknown as ManagedVenue[];

describe("settings not in use", () => {
  it("the game payment window and withdrawal cutoff are not shown, nor asked for", async () => {
    // A manager, who is the one the settings were for.
    rememberStaffRole({ id: 1, role: "manager" });
    serve({
      "/api/admin/cancel-policy": { policy: POLICY, refunds: { through: [], byHand: ["Billplz"] } },
      "/api/admin/game-payment-window": { policy: { minutes: null }, ready: false },
      "/api/admin/game-withdrawal-cutoff": { policy: { cutoffMinutes: null }, active: false },
    });
    await act(async () => void render(<CancelPolicyEditor venueId={7} />));
    await act(async () => {});
    expect(screen.getByLabelText("Online refunds")).toBeTruthy();
    expect(screen.queryByText(/Player payment window/)).toBeNull();
    expect(screen.queryByText(/Player withdrawal cutoff/)).toBeNull();
    expect(asked.some((u) => u.startsWith("/api/admin/game-payment-window"))).toBe(false);
    expect(asked.some((u) => u.startsWith("/api/admin/game-withdrawal-cutoff"))).toBe(false);
  });

  it("recruitment holds are not shown while not ready, and are where requests are left to see through", async () => {
    serve({ ...PAYMENTS, "/api/admin/venues/3/payment-settings": { settings: SETTINGS, recruitmentReady: false, recruitmentQueueAvailable: false } });
    await act(async () => void render(<OnlinePaymentsPanel venues={venues} />));
    await act(async () => {});
    expect(screen.queryByText(/Recruitment hold/)).toBeNull();
    cleanup();
    serve({ ...PAYMENTS, "/api/admin/venues/3/payment-settings": { settings: SETTINGS, recruitmentReady: false, recruitmentQueueAvailable: true } });
    await act(async () => void render(<OnlinePaymentsPanel venues={venues} />));
    await act(async () => {});
    expect(screen.getByText("Recruitment hold settings")).toBeTruthy();
  });
});

describe("advanced settings", () => {
  const TAX = { registered: false, name: "SST", rate: null, regNo: null };
  const tax = (over: Record<string, unknown> = {}) => ({ "/api/admin/venue-tax": { tax: { ...TAX, ...over }, usual: { name: "SST", venueRate: 8 }, deductions: [], deductionReview: null, deductionHistory: [] } });

  it("fold the sales tax away where nothing is set", async () => {
    serve(tax());
    await act(async () => void render(<AdvancedSettings venueId={3}><TaxEditor venueId={3} /></AdvancedSettings>));
    const fold = screen.getByTestId("venue-advanced-3") as HTMLDetailsElement;
    expect(fold.tagName).toBe("DETAILS");
    expect(fold.open).toBe(false);
    expect(fold.querySelector("summary")?.textContent).toContain("Advanced");
    // Still there, to open: nothing is taken away.
    expect(fold.textContent).toContain("SST");
  });

  it("open by themselves where the venue is registered for sales tax", async () => {
    serve(tax({ registered: true, rate: 8, regNo: "W10-1234-56789012" }));
    await act(async () => void render(<AdvancedSettings venueId={3}><TaxEditor venueId={3} /></AdvancedSettings>));
    expect((screen.getByTestId("venue-advanced-3") as HTMLDetailsElement).open).toBe(true);
  });
});

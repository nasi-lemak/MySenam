// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import { LanguageProvider } from "../../src/components/Language";
import { longDate } from "../../src/lib/region";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * The booking sheet chooses the customer's pass for them (ADR 0097): the one ending soonest that pays for the whole
 * booking, said as "Use your …" with what it uses, what is left after, until when and nothing to pay; the customer may
 * choose another or pay another way, and stored credit stays unticked.
 */

const COURT = { id: 1, venueId: 1, name: "Badminton Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
const HOURLY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 240, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const DAY = addDays(todayISO(), 3);
const slot = (hour: number) => ({ minute: hour * 60, hour, available: true, rate: 15, booked: 0, capacity: 1, blocked: false, className: null });
const availability = [{ court: COURT, grid: 60, unit: 1, policy: HOURLY, slots: [slot(10)], starts: [{ minute: 600, maxLength: 60 }] }];
const SOON = addDays(todayISO(), 20);
const passOf = (over: Record<string, unknown>) => ({
  venueId: 1, venueName: "Dialog Hall", sport: null, kind: "session", entryMinutes: null, maxMinutes: null, entries: 10, price: 100,
  holderName: "Siti", holderPhone: "0123456789", status: "active", createdAt: "2026-11-01", ...over,
});
let passes: unknown[];
let posted: Record<string, unknown> | null;

beforeEach(() => {
  posted = null;
  passes = [
    passOf({ id: 1, code: "PS-LATER", name: "10-session pass", remaining: 8, expiresOn: addDays(todayISO(), 90) }),
    passOf({ id: 2, code: "PS-SOON", name: "5-session pass", remaining: 5, expiresOn: SOON }),
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const u = String(url);
      const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
      if (u.includes("/api/availability")) return answer(200, { availability, closure: null, memberRates: false });
      if (u.includes("/api/quote")) return answer(200, { total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] });
      if (u.includes("/api/auth/me")) return answer(200, { user: { id: 3, name: "Siti", phone: "0123456789", email: "siti@example.test" } });
      if (u.includes("/api/my/passes")) return answer(200, { passes });
      if (u.includes("/api/my/wallet")) return answer(200, { balance: 20 });
      if (u.includes("/api/my/people")) return answer(200, { people: [] });
      if (u.includes("/api/my/")) return answer(200, { accounts: [] });
      if (u.includes("/api/bookings") && init?.method === "POST") {
        posted = JSON.parse(init.body ?? "{}");
        return answer(400, { error: "Stop here." });
      }
      return answer(404, {});
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const settle = (ms = 260) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function openForm() {
  render(
    <LanguageProvider locale="en">
      <BookingBoard venueId={1} venueName="Dialog Hall" sports={["badminton"]} dates={[DAY]} contact={{ phone: "03-4251 7788", whatsapp: "60342517788" }} />
    </LanguageProvider>
  );
  await settle(0);
  await act(async () => within(screen.getByRole("table")).getAllByRole("button")[0].click());
  await settle();
  await settle();
  return screen.getByRole("form", { name: "Your booking" });
}
const choice = (form: HTMLElement) => (within(form).getByRole("combobox", { name: "Which pass pays for whom" }) as HTMLSelectElement).value;

describe("the pass chosen for the customer on the booking sheet", () => {
  it("chooses the one ending soonest, says what it uses and leaves, until when, with nothing to pay, and books with it", async () => {
    const form = await openForm();
    expect(choice(form)).toBe("PS-SOON");
    const use = within(form).getByTestId("pass-use");
    expect(use.textContent).toContain("Use your 5-session pass");
    expect(use.textContent).toContain("Uses 1 entry · 4 entries left after");
    expect(use.textContent).toContain(`good until ${longDate(SOON, "en")}`);
    expect(use.textContent).toMatch(/To pay now: RM0(\.00)?Pay another way/);
    expect(use.className).toContain("border-accent");
    expect(within(form).getByRole("button", { name: "Book with your pass" })).toBeTruthy();
    // Stored credit is not offered beside a pass, and never ticked for the customer.
    expect(within(form).queryByLabelText(/credit/i)).toBeNull();
    await act(async () => void fireEvent.submit(form));
    await settle(0);
    expect(posted?.payWithPasses).toEqual(["PS-SOON"]);
    expect(posted?.payFromWallet).toBe(false);
  });

  it("lets the customer pay another way: no pass, the price to pay, and stored credit offered unticked", async () => {
    const form = await openForm();
    await act(async () => void fireEvent.click(within(form).getByTestId("pass-pay-another-way")));
    await settle(0);
    expect(choice(form)).toBe("");
    expect(within(form).queryByTestId("pass-use")).toBeNull();
    expect(within(form).getByRole("button", { name: /^Book · RM15/ })).toBeTruthy();
    expect((within(form).getByLabelText(/credit/i) as HTMLInputElement).checked).toBe(false);
    await act(async () => void fireEvent.submit(form));
    await settle(0);
    expect(posted?.payWithPasses).toBeUndefined();
  });

  it("keeps another pass the customer chooses", async () => {
    const form = await openForm();
    await act(async () => void fireEvent.change(within(form).getByRole("combobox", { name: "Which pass pays for whom" }), { target: { value: "PS-LATER" } }));
    await settle();
    expect(choice(form)).toBe("PS-LATER");
    expect(within(form).getByTestId("pass-use").textContent).toContain("Use your 10-session pass");
  });

  it("chooses none when no pass pays for the booking by itself", async () => {
    passes = [passOf({ id: 3, code: "PS-ELSE", name: "Other number", remaining: 5, expiresOn: SOON, holderPhone: "0199999999" })];
    const form = await openForm();
    expect(choice(form)).toBe("");
    expect(within(form).queryByTestId("pass-use")).toBeNull();
    expect(within(form).getByRole("button", { name: /^Book · RM15/ })).toBeTruthy();
  });
});

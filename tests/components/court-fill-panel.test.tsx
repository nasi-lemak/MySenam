// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CourtFillPanel } from "../../src/components/admin/CourtFillPanel";
import type { ManagedVenue } from "../../src/components/admin/shared";

/**
 * Fill My Empty Courts (docs/features/pricing.md#fill-my-empty-courts-a-code-for-an-empty-hour) as a manager uses it:
 * the review of an offer, and the draft of a social post, open under the hour they were asked for; what a customer
 * pays with the code; a refusal that says what changed; the venue's own limits; and what the offers came to, said not
 * to be bookings they won. Nothing is created until the manager approves.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const venue = {
  id: 4, name: "Arena", access: "public", publishedAt: "2026-01-01", suspendedAt: null, closedMarkedAt: null, timeZone: "Asia/Kuala_Lumpur",
  courts: [{ id: 1, name: "Court 1", sport: "badminton", activities: [], classesOnly: false }],
} as unknown as ManagedVenue;
const slot = (startMin: number, over: Record<string, unknown> = {}) => ({
  startMin, endMin: startMin + 60, freeCourts: 3, courtName: "Court 1", total: 30, discountable: 20, offPeak: true, blocked: null, offer: null, ...over,
});
const settings = { maxPercent: 15, maxUses: 2, leadMinutes: 180 };
const totals = { offers: 0, emailed: 0, redeemed: 0, bookings: 0, charged: 0, discount: 0, beforeDiscount: 0 };
const report = (over: Record<string, unknown> = {}) => ({
  venueId: 4, sport: "badminton", date: "2026-12-15", area: "Subang Jaya", demand: null, demandWithheld: false,
  slots: [slot(420), slot(480), slot(540)], freeCourtHours: 9, openCourtHours: 9, bookable: true, settings, offers: [], totals, ...over,
});
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function scanned(fetchSpy: ReturnType<typeof vi.fn>, count = 3) {
  vi.stubGlobal("fetch", fetchSpy);
  render(<CourtFillPanel venues={[venue]} />);
  fireEvent.click(screen.getByRole("button", { name: "Find openings" }));
  return waitFor(() => {
    const items = within(screen.getByTestId("court-fill")).getAllByRole("listitem");
    expect(items).toHaveLength(count);
    return items;
  });
}

describe("Fill My Empty Courts", () => {
  it("opens the offer's review and the social draft under the hour chosen, and creates nothing on its own", async () => {
    const fetchSpy = vi.fn(async () => answer(report()));
    const rows = await scanned(fetchSpy);
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Review off-peak offer" }));
    expect(within(rows[1]).getByRole("heading", { name: "Review discount before approval" })).toBeTruthy();
    expect(within(rows[1]).getByRole("button", { name: "Review off-peak offer" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(rows[0]).queryByRole("heading", { name: "Review discount before approval" })).toBeNull();
    expect((within(rows[1]).getByRole("button", { name: "Create promo code" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(rows[2]).getByRole("button", { name: "Prepare social session" }));
    expect(within(rows[2]).getByRole("textbox")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Review discount before approval" })).toBeNull();
    // Only the scan was asked for: no offer was made.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("says what a customer pays with the code, off the court time only, within the venue's own limit", async () => {
    const rows = await scanned(vi.fn(async () => answer(report())));
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Review off-peak offer" }));
    const percent = within(rows[0]).getByRole("spinbutton", { name: "Discount (%, up to 15)" }) as HTMLInputElement;
    expect(percent.max).toBe("15");
    // 10% of the RM20 court time is RM2: RM28 of RM30, lights and fees not discounted.
    expect(within(rows[0]).getByText(/a customer pays RM\s?28(?:\.00)? instead of RM\s?30(?:\.00)?/)).toBeTruthy();
    expect(within(rows[0]).getByText("Good for up to 2 bookings: the courts free now, up to your limit of 2.")).toBeTruthy();
    fireEvent.change(percent, { target: { value: "20" } });
    fireEvent.click(within(rows[0]).getByRole("checkbox"));
    expect((within(rows[0]).getByRole("button", { name: "Create promo code" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(percent, { target: { value: "15" } });
    fireEvent.click(within(rows[0]).getByRole("checkbox"));
    expect((within(rows[0]).getByRole("button", { name: "Create promo code" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("offers nothing on an hour that cannot have one, and says why", async () => {
    const rows = await scanned(vi.fn(async () => answer(report({ slots: [slot(420, { blocked: "soon" }), slot(1080, { offPeak: false, blocked: "peak" })] }))), 2);
    expect(within(rows[0]).queryByRole("button", { name: "Review off-peak offer" })).toBeNull();
    expect(within(rows[0]).getByText("Starts too soon for an offer by your limit (3 h)")).toBeTruthy();
    expect(within(rows[1]).getByText("Peak or mixed rates: no offer")).toBeTruthy();
  });

  it("says what changed when an approval is refused", async () => {
    const fetchSpy = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
      ? answer({ error: "The price of that time has changed since the scan.", code: "priceChanged", total: 32 }, 409)
      : answer(report()));
    const rows = await scanned(fetchSpy);
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Review off-peak offer" }));
    fireEvent.click(within(rows[0]).getByRole("checkbox"));
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Create promo code" }));
    expect(await screen.findByText(/The price has changed since the scan: a customer now pays RM\s?32(?:\.00)?\. Scan again and review it\./)).toBeTruthy();
    const posted = fetchSpy.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(String(posted[1]!.body))).toMatchObject({ startMin: 420, percent: 10, expectedTotal: 30, confirmed: true });
  });

  it("saves the venue's limits inside the system's bounds", async () => {
    const fetchSpy = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "PUT" ? answer({ settings: { maxPercent: 12, maxUses: 4, leadMinutes: 360 } }) : answer(report()));
    await scanned(fetchSpy);
    fireEvent.click(screen.getByText("Your limits for these offers"));
    const most = screen.getByRole("spinbutton", { name: "Largest discount (%)" }) as HTMLInputElement;
    expect([most.min, most.max, most.value]).toEqual(["5", "30", "15"]);
    fireEvent.change(most, { target: { value: "12" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Most bookings one offer is good for" }), { target: { value: "4" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Latest an offer may be made, in hours before it starts" }), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));
    expect(await screen.findByText("Limits saved.")).toBeTruthy();
    const put = fetchSpy.mock.calls.find(([, init]) => init?.method === "PUT")!;
    expect(JSON.parse(String(put[1]!.body))).toEqual({ venueId: 4, maxPercent: 12, maxUses: 4, leadHours: 6 });
  });

  it("shows what the offers came to without claiming the bookings were won, and a demand band withheld", async () => {
    const offer = { date: "2026-12-15", sport: "badminton", startMin: 540, endMin: 600, code: "FILL-ABC123", used: 2, limit: 3, status: "active", percent: 10,
      emails: 1, recipients: 34, confirmedBookings: 2, bookingValue: 36, discountGiven: 4 };
    await scanned(vi.fn(async () => answer(report({ demandWithheld: true, offers: [offer],
      totals: { offers: 1, emailed: 1, redeemed: 1, bookings: 2, charged: 36, discount: 4, beforeDiscount: 40 } }))), 4);
    const sum = within(screen.getByTestId("court-fill-totals"));
    expect(sum.getByText(/Offers: 1 · sent by email: 1 · used: 1 · bookings on them: 2 · charged after the codes: RM\s?36(?:\.00)? · discount given: RM\s?4(?:\.00)? · at full price: RM\s?40(?:\.00)?/)).toBeTruthy();
    expect(screen.getByText("Sent in venue emails: 1, to 34 people who agreed to hear from you")).toBeTruthy();
    expect(screen.getByText(/might have been made anyway at full price/)).toBeTruthy();
    expect(screen.getByText(/has read the demand band often today/)).toBeTruthy();
  });
});

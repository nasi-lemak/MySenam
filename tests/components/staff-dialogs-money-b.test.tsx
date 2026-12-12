// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { OnlinePaymentsPanel } from "../../src/components/admin/OnlinePaymentsPanel";
import { VouchersPanel } from "../../src/components/admin/VouchersPanel";
import { MarketingPanel } from "../../src/components/admin/MarketingPanel";
import type { ManagedVenue } from "../../src/components/admin/shared";
import { money } from "../../src/lib/region";
import { answer, goAhead, keepAsIs } from "./site-dialog";

/**
 * Staff actions that move money or cannot be called back ask first in the page's own dialog
 * (docs/development/design-system.md#confirming), which says where the money goes or who is told. Kept, nothing is sent;
 * gone ahead, the same request as the browser's confirm() let through before.
 */

let posts: { url: string; body: Record<string, unknown> }[];
let route: (url: string) => unknown;
const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method && init.method !== "GET") {
        posts.push({ url: String(url), body: init.body ? JSON.parse(init.body) : {} });
        return json({ ok: true });
      }
      return json(route(String(url)) ?? {});
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const venues = [{ id: 3, name: "Money Hall", courts: [] }] as unknown as ManagedVenue[];
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe("a refund owed", () => {
  const owed = { id: 7, billId: "bill-7", url: "https://pay.test/7", venueId: 3, amount: 40, status: "paid", payerName: "Aina", payerPhone: "0123456789", createdAt: "2026-10-28 10:00:00", paidAt: "2026-10-28 10:01:00", providerName: "Billplz", refundOwed: 40, refunded: 0, refundsByApi: true, bookingCodes: ["ABC123"], purpose: "booking", owed: null };
  beforeEach(() => {
    route = (url) => (url.startsWith("/api/admin/online-payments") ? { payments: [], refundsOwed: [owed], refundsInFlight: [], disputes: [], workload: null, refundWithinDays: 7 } : undefined);
  });

  it("through the gateway: says where the money goes and that it cannot be called back, and refunds only when gone ahead", async () => {
    render(<OnlinePaymentsPanel venues={venues} desk />);
    await settle();
    const refund = screen.getByRole("button", { name: `Refund ${money(40)}` });
    await act(async () => void fireEvent.click(refund));
    const said = await keepAsIs();
    expect(said).toContain(`Refund ${money(40)} to Aina through Billplz now?`);
    expect(said).toContain("The money goes back to the card or account Aina paid with");
    expect(said).toContain("It cannot be called back.");
    expect(posts).toEqual([]);
    await act(async () => void fireEvent.click(refund));
    await goAhead();
    expect(posts).toEqual([{ url: "/api/admin/online-payments", body: { venueId: 3, paymentId: 7, through: "gateway" } }]);
  });

  it("refunded by hand: says nothing is sent from here, and records the reference typed", async () => {
    render(<OnlinePaymentsPanel venues={venues} desk />);
    await settle();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Refunded in Billplz" })));
    expect(await keepAsIs()).toContain("Only recorded here: no money is sent.");
    expect(posts).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Refunded in Billplz" })));
    expect(await answer("FPX-2026-0042")).toContain(`Mark ${money(40)} refunded to Aina?`);
    expect(posts).toEqual([{ url: "/api/admin/online-payments", body: { venueId: 3, paymentId: 7, note: "FPX-2026-0042" } }]);
  });
});

describe("cancelling a gift voucher", () => {
  const voucher = (id: number, code: string, via: "online" | "cash") => ({
    id,
    code,
    venueId: 3,
    venueName: "Money Hall",
    amount: 50,
    buyerName: "Ben",
    buyerEmail: null,
    buyerPhone: null,
    recipientName: null,
    message: null,
    status: "active",
    expiresOn: "2027-06-30",
    createdAt: "2026-12-01 10:00:00",
    paidVia: via,
    paidHow: { via },
    redeemedAt: null,
    redeemedByName: null,
    locale: "en",
    printUrl: `/vouchers/${code}`,
  });
  beforeEach(() => {
    route = (url) => (url.startsWith("/api/admin/vouchers") ? { vouchers: [voucher(1, "GV-ONLINE", "online"), voucher(2, "GV-CASH", "cash")], more: false } : undefined);
  });

  it("says where the money goes, online or at the counter, and voids only when gone ahead", async () => {
    render(<VouchersPanel venues={venues} />);
    await settle();
    const [online, counter] = screen.getAllByRole("button", { name: "Cancel" });
    await act(async () => void fireEvent.click(online));
    expect(await keepAsIs()).toContain("What was paid is listed under refunds owed.");
    await act(async () => void fireEvent.click(counter));
    expect(await keepAsIs()).toContain("Give the money back at the counter.");
    expect(posts).toEqual([]);
    await act(async () => void fireEvent.click(online));
    expect(await goAhead()).toContain("Cancel GV-ONLINE?");
    expect(posts).toEqual([{ url: "/api/admin/vouchers/1/void", body: {} }]);
  });
});

describe("sending news by email", () => {
  beforeEach(() => {
    route = (url) => (url.startsWith("/api/admin/marketing") ? { subscribed: 12, waiting: 0, withdrawn: 0, left: 3, campaigns: [] } : undefined);
  });

  it("says how many it goes to and that it cannot be called back, and sends only when gone ahead", async () => {
    render(<MarketingPanel venues={venues} />);
    await settle();
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Open day" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Come and play on Saturday." } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Send to 12" })));
    const said = await keepAsIs();
    expect(said).toContain("Email this to 12 customers?");
    expect(said).toContain("It cannot be called back.");
    expect(posts).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Send to 12" })));
    await goAhead();
    expect(posts).toEqual([{ url: "/api/admin/marketing", body: { venueId: 3, action: "send", subject: "Open day", body: "Come and play on Saturday.", segment: "all" } }]);
  });
});

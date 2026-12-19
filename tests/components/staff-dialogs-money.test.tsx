// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { AttentionPanel } from "../../src/components/admin/AttentionPanel";
import { CounterSalesPanel } from "../../src/components/admin/CounterSalesPanel";
import type { ManagedVenue } from "../../src/components/admin/shared";

/**
 * Staff actions that move money or cannot be undone ask in the site's own
 * dialog (useConfirm, useAskText), not the browser's: the dialog says what
 * follows, going back sends nothing, and going ahead sends the request the
 * action always sent.
 */

const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 409, json: async () => body });
let posts: { url: string; body: unknown }[] = [];

afterEach(() => vi.unstubAllGlobals());

describe("voiding a counter sale", () => {
  const venues = [{ id: 3, name: "Arena" }] as unknown as ManagedVenue[];
  const sale = {
    id: 41,
    venueId: 3,
    customerName: "Mei",
    lines: [{ addonId: null, name: "Shuttlecocks", quantity: 2, unitPrice: 9 }],
    total: 18,
    paidVia: "cash",
    soldBy: "Kay",
    createdAt: "2026-12-11 10:00:00",
    voidedAt: null,
    voidReason: null,
    receipt: { number: "R-0041", path: "/receipts/41" },
  };

  beforeEach(() => {
    posts = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          posts.push({ url, body: JSON.parse(String(init.body)) });
          return json({ ok: true });
        }
        if (url.startsWith("/api/admin/addons")) return json({ addons: [] });
        return json({ sales: [sale], total: 18, byMethod: [{ via: "cash", total: 18 }] });
      })
    );
  });

  it("says a credit note is written and nothing is refunded, sends nothing when called off, and needs a reason", async () => {
    render(<CounterSalesPanel venues={venues} />);
    await act(async () => {});
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Void" })));
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Void this sale?");
    expect(dialog.textContent).toContain("A credit note is written against its receipt. Give the money back yourself: voiding does not refund anything.");
    // A reason is required: with none, there is nothing to send.
    expect((within(dialog).getByRole("button", { name: "Void" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Never mind" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posts).toHaveLength(0);

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Void" })));
    dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why is it being voided?"), { target: { value: "  Rang up twice  " } });
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Void" })));
    expect(posts).toEqual([{ url: "/api/admin/counter-sales/41/void", body: { reason: "Rang up twice" } }]);
  });
});

describe("a counter sale's method", () => {
  const venues = [{ id: 3, name: "Arena" }] as unknown as ManagedVenue[];

  beforeEach(() => {
    posts = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          posts.push({ url, body: JSON.parse(String(init.body)) });
          return json({ sale: { total: 9, receipt: { number: "R-0042", path: "/receipts/42" } } });
        }
        if (url.startsWith("/api/admin/addons")) return json({ addons: [] });
        return json({ sales: [], total: 0, byMethod: [] });
      })
    );
  });

  it("starts with none chosen, takes nothing until staff say how it was paid, and asks again for the next sale (X1-2)", async () => {
    render(<CounterSalesPanel venues={venues} />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Other item"), { target: { value: "Grip tape" } });
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "9" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add" })));
    const method = screen.getByRole("combobox", { name: "Paid by" }) as HTMLSelectElement;
    expect(method.value).toBe("");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Take RM9" })));
    expect(posts).toEqual([]);
    expect(screen.getByText("Say how it was paid: cash, QR, transfer or card.")).toBeTruthy();
    fireEvent.change(method, { target: { value: "card" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Take RM9" })));
    expect(posts).toEqual([{ url: "/api/admin/counter-sales", body: expect.objectContaining({ venueId: 3, via: "card" }) }]);
    expect(screen.getByText(/Sold: RM9, Card terminal/)).toBeTruthy();
    // The next sale is asked again.
    fireEvent.change(screen.getByLabelText("Other item"), { target: { value: "Grip tape" } });
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "9" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add" })));
    expect((screen.getByRole("combobox", { name: "Paid by" }) as HTMLSelectElement).value).toBe("");
  });
});

describe("cancelling a booking flagged for a decision", () => {
  const flag = {
    id: 5,
    kind: "blocked",
    what: "blocked",
    reason: "Damaged the nets",
    by: "Kay",
    createdAt: "2026-12-10 09:00:00",
    told: true,
    venueId: 3,
    venueName: "Arena",
    bookingCode: "MS-FLAG01",
    name: "Ali Hassan",
    phone: "0123456789",
    date: "2026-12-14",
    start: 1080,
    end: 1140,
    courtName: "Court 1",
    paid: true,
    classId: null,
  };

  beforeEach(() => {
    posts = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          posts.push({ url, body: JSON.parse(String(init.body)) });
          return json({ ok: true });
        }
        return json({ open: [], recent: [], safetyFlags: [flag] });
      })
    );
  });

  it("says what was paid goes back, sends nothing when called off, and cancels the booking when confirmed", async () => {
    render(<AttentionPanel />);
    await act(async () => {});
    const flags = screen.getByTestId("attention-safety-flags");
    await act(async () => fireEvent.click(within(flags).getByRole("button", { name: "Cancel with refund" })));
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Cancel booking MS-FLAG01 and give back what was paid?");
    expect(dialog.textContent).toContain("what was paid goes back the way it was paid");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Never mind" })));
    expect(posts).toHaveLength(0);

    await act(async () => fireEvent.click(within(flags).getByRole("button", { name: "Cancel with refund" })));
    dialog = screen.getByRole("dialog");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Cancel with refund" })));
    expect(posts).toEqual([{ url: "/api/admin/bookings/cancel", body: { code: "MS-FLAG01" } }]);
  });
});

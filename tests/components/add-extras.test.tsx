// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { AddExtras } from "../../src/components/AddExtras";
import { DeskExtras } from "../../src/components/admin/DeskExtras";
import { LanguageProvider } from "../../src/components/Language";
import { money } from "../../src/lib/region";

/**
 * Extras added after booking (docs/features/payments-and-credit.md#extras-added-after-booking): My Booking's *Add extras*
 * for the booking's customer, the same for a player in an open game for themselves, and the desk's own at the counter.
 */

let calls: { url: string; method: string; body: Record<string, unknown> | null; phone?: string }[];
type Route = (url: string, method: string, body: Record<string, unknown> | null) => unknown;
let route: Route = () => undefined;
const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 409, json: async () => body });
let assigned: string | null;

beforeEach(() => {
  calls = [];
  assigned = null;
  route = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string; headers?: HeadersInit }) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(init.body) : null;
      // A booking's phone, where a read sends it: in its header, never the address (lib/booking-phone.ts, B152).
      const phone = new Headers(init?.headers).get("X-Booking-Phone");
      calls.push({ url: String(url), method, body, ...(phone ? { phone } : {}) });
      return route(String(url), method, body) ?? json({});
    })
  );
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, assign: (u: string) => (assigned = u) } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = async (node: React.ReactNode, locale: "en" | "ms" = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

const offered = [
  { id: 1, name: "Racket", kind: "rental", price: 5, left: 2 },
  { id: 2, name: "Shuttle tube", kind: "sale", price: 12, left: null },
];
const state = (over: Record<string, unknown> = {}) => ({ bookingCode: "MS-ABC123", open: true, payOnline: false, offered, purchases: [], ...over });
const owed = { id: 7, lines: [{ name: "Racket", kind: "rental", quantity: 2, unitPrice: 5 }], amount: 10, status: "owed", via: null, receiptUrl: null, paying: false };

describe("My Booking's Add extras", () => {
  it("shows nothing where nothing is offered and nothing was added", async () => {
    route = (u) => (u.startsWith("/api/bookings/extras?") ? json(state({ offered: [] })) : undefined);
    await show(<AddExtras source={{ code: "MS-ABC123", phone: "0123456789" }} />);
    expect(screen.queryByTestId("add-extras")).toBeNull();
  });

  it("is folded until asked for, chooses nothing for the customer, and adds what was picked, to pay at the counter", async () => {
    route = (u, m) =>
      u.startsWith("/api/bookings/extras?")
        ? json(state())
        : m === "POST"
          ? json({ purchase: { ...owed }, state: state({ purchases: [owed] }) })
          : undefined;
    await show(<AddExtras source={{ code: "MS-ABC123", phone: "0123456789" }} />);
    expect(calls[0]).toMatchObject({ url: "/api/bookings/extras?code=MS-ABC123", phone: "0123456789" });
    expect(screen.queryByText("Racket")).toBeNull();
    fireEvent.click(screen.getByText("+ Add extras"));
    // Only two rackets are left: the third cannot be picked.
    fireEvent.click(screen.getByLabelText("One more Racket"));
    fireEvent.click(screen.getByLabelText("One more Racket"));
    expect((screen.getByLabelText("One more Racket") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText("Pay at the venue's counter.").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText(`Add for ${money(10)}`));
    await settle();
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ code: "MS-ABC123", phone: "0123456789", chosen: [{ addonId: 1, quantity: 2 }] });
    expect(assigned).toBeNull();
    expect(screen.getByTestId("extras-purchase-7").textContent).toContain("2 × Racket (to hire)");
    expect(screen.getByText("Take off")).toBeTruthy();
  });

  it("where the venue takes payment online, adds and goes straight to the venue's payment page", async () => {
    route = (u, m, b) =>
      u.startsWith("/api/bookings/extras?")
        ? json(state({ payOnline: true }))
        : m === "POST" && b?.action === "pay"
          ? json({ url: "https://pay.example/bill/1" })
          : m === "POST"
            ? json({ purchase: { ...owed }, state: state({ payOnline: true, purchases: [owed] }) })
            : undefined;
    await show(<AddExtras source={{ code: "MS-ABC123", phone: "0123456789" }} />);
    fireEvent.click(screen.getByText("+ Add extras"));
    fireEvent.click(screen.getByLabelText("One more Shuttle tube"));
    fireEvent.click(screen.getByText(`Add and pay ${money(12)} online`));
    await settle();
    await settle();
    expect(calls.filter((c) => c.method === "POST").map((c) => c.body?.action ?? "add")).toEqual(["add", "pay"]);
    expect(assigned).toBe("https://pay.example/bill/1");
  });

  it("shows extras paid with their receipt, and a refusal in the reader's language", async () => {
    route = (u, m) =>
      u.startsWith("/api/bookings/extras?")
        ? json(state({ purchases: [{ ...owed, id: 8, status: "paid", via: "cash", receiptUrl: "/receipt/R9?t=x" }] }))
        : m === "POST"
          ? json({ error: "Only 1 racket left to hire at that time.", code: "ADDON_FEW_LEFT", vars: { n: 1, name: "racket" } }, false)
          : undefined;
    await show(<AddExtras source={{ code: "MS-ABC123", phone: "0123456789" }} />, "ms");
    expect(screen.getByText("Dibayar di pusat")).toBeTruthy();
    expect(screen.getByText("Resit ↗").getAttribute("href")).toBe("/receipt/R9?t=x");
    fireEvent.click(screen.getByText("+ Tambah item"));
    fireEvent.click(screen.getByLabelText("Tambah satu Racket"));
    fireEvent.click(screen.getByText(`Tambah dengan ${money(5)}`));
    await settle();
    expect(screen.getByText("Hanya tinggal 1 racket untuk disewa pada waktu itu.")).toBeTruthy();
  });
});

describe("a player's own extras in an open game", () => {
  it("asks by the game, says they are the player's alone, and pays the one owed online", async () => {
    route = (u, m) =>
      u.startsWith("/api/bookings/extras?")
        ? json(state({ payOnline: true, purchases: [owed] }))
        : m === "POST"
          ? json({ url: "https://pay.example/bill/2" })
          : undefined;
    await show(<AddExtras source={{ gameId: 42 }} player />);
    expect(calls[0].url).toBe("/api/bookings/extras?gameId=42");
    expect(screen.getByTestId("player-extras").textContent).toContain("For you alone, paid by you on your own receipt.");
    fireEvent.click(screen.getByText(`Pay ${money(10)} online`));
    await settle();
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ gameId: 42, action: "pay", purchaseId: 7 });
    expect(assigned).toBe("https://pay.example/bill/2");
  });
});

describe("the desk's extras on the day list", () => {
  const view = (over: Record<string, unknown> = {}) => ({
    id: 7,
    bookingId: 1,
    bookingCode: "MS-ABC123",
    boughtBy: "player",
    gamePlayerId: 3,
    name: "Pak Player",
    lines: [{ addonId: 1, name: "Racket", kind: "rental", quantity: 2, unitPrice: 5 }],
    amount: 10,
    status: "owed",
    via: null,
    receipt: null,
    receiptUrl: null,
    paying: false,
    ...over,
  });

  it("takes what is owed by the method staff choose, none preselected, and adds more at the counter the same way", async () => {
    const done = vi.fn();
    route = (u, m) => (u.startsWith("/api/admin/bookings/extras?") ? json(state()) : m === "POST" ? json({ purchase: {} }) : undefined);
    await act(async () =>
      void render(
        <DeskExtras code="MS-ABC123" confirmed purchases={[view() as never]} onDone={done} />
      )
    );
    const owedButton = screen.getByText(/Racket.*10.*owed/);
    expect(owedButton.textContent).toContain("for Pak Player");
    fireEvent.click(owedButton);
    fireEvent.click(screen.getByText("Cash"));
    await settle();
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ code: "MS-ABC123", action: "collect", purchaseId: 7, via: "cash" });
    expect(done).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("desk-extras-add-MS-ABC123"));
    await settle();
    fireEvent.click(screen.getByLabelText("One more Shuttle tube"));
    // No method is chosen for staff: the four are offered.
    expect(screen.getByText(`Take ${money(12)} by`)).toBeTruthy();
    fireEvent.click(screen.getByText("Card terminal"));
    await settle();
    expect(calls.filter((c) => c.method === "POST")[1].body).toEqual({ code: "MS-ABC123", chosen: [{ addonId: 2, quantity: 1 }], via: "card" });
  });
});

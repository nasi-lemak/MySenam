// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { YouAreLive } from "../../src/components/admin/YouAreLive";

/**
 * B319 (the journey walk of 19 December 2026): a venue that had just gone live was told nothing on Today, and the card to
 * share its booking link (copy, WhatsApp, the QR poster) was only under Branches & staff. Today says it is live, with that
 * card, in its first weeks until *Got it* puts it away on this browser.
 */
const NOW = Date.parse("2026-12-19T08:00:00Z");
const venue = (over: Record<string, unknown> = {}) => ({ id: 4, name: "Shuttle Hub", publishedAt: "2026-12-18 09:30:00", suspendedAt: null, ...over });

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (String(url).startsWith("/api/admin/booking-link") ? { url: "https://mysenam.test/venue/4?via=venue_link", activities: [] } : {}),
    }))
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("You're live on Today", () => {
  it("says so with the booking link to copy, share on WhatsApp and print, and goes for good on Got it", async () => {
    await act(async () => void render(<YouAreLive venues={[venue()]} now={NOW} />));
    const card = screen.getByTestId("you-are-live-4");
    expect(within(card).getByRole("heading", { name: "You're live" })).toBeTruthy();
    expect(card.textContent).toMatch(/Customers can find and book you now/);
    expect(card.textContent).toContain("Your booking link");
    expect(within(card).getByRole("link", { name: /WhatsApp/ }).getAttribute("href")).toMatch(/^https:\/\/wa\.me\//);
    expect(within(card).getAllByRole("link").some((a) => /poster/i.test(a.textContent ?? ""))).toBe(true);
    await act(async () => within(card).getByRole("button", { name: "Got it" }).click());
    expect(screen.queryByTestId("you-are-live-4")).toBeNull();
    cleanup();
    await act(async () => void render(<YouAreLive venues={[venue()]} now={NOW} />));
    expect(screen.queryByTestId("you-are-live-4")).toBeNull();
  });

  it("is not shown for a draft, a venue taken off, or one live for weeks", async () => {
    await act(async () => void render(<YouAreLive venues={[venue({ publishedAt: null }), venue({ id: 5, suspendedAt: "2026-12-18 10:00:00" }), venue({ id: 6, publishedAt: "2026-10-01 09:00:00" })]} now={NOW} />));
    expect(document.body.textContent).toBe("");
  });

  it("still shows where the browser keeps nothing", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    await act(async () => void render(<YouAreLive venues={[venue()]} now={NOW} />));
    expect(screen.getByTestId("you-are-live-4")).toBeTruthy();
    vi.restoreAllMocks();
  });
});

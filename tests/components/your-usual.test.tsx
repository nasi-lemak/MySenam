// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";

import { YourUsual } from "../../src/components/YourUsual";
import { LanguageProvider } from "../../src/components/Language";

/**
 * Where a signed-in customer usually plays (components/YourUsual.tsx,
 * docs/features/booking.md#your-usual): each place with its usual days and
 * time, the next free times as one tap each to the venue's form with the time
 * picked, the venue's other times; nothing signed out or with no history.
 */

let reply: { status: number; body: unknown };

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: reply.status < 300, status: reply.status, json: async () => reply.body }))
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const HALL = {
  venueId: 3,
  venueName: "Usual Hall",
  venueArea: "Ipoh",
  sport: "badminton",
  startMin: 1200,
  minutes: 60,
  weekdays: [2, 4],
  times: 6,
  options: [
    { date: "2026-11-24", startMin: 1200, endMin: 1260, courtId: 8, totalPrice: 20 },
    { date: "2026-11-26", startMin: 1260, endMin: 1320, courtId: 9, totalPrice: 24 },
  ],
};
const PITCH = { venueId: 4, venueName: "Usual Pitch", venueArea: "Ipoh", sport: "futsal", startMin: 1080, minutes: 90, weekdays: [], times: 1, options: [] };

async function show(locale: "en" | "ms" = "en") {
  render(
    <LanguageProvider locale={locale}>
      <YourUsual />
    </LanguageProvider>
  );
  await act(async () => {});
}

describe("your usual", () => {
  it("shows each place with its usual days and time, and the next free times, each a tap to the form with it picked", async () => {
    reply = { status: 200, body: { usual: [HALL, PITCH] } };
    await show();
    const hall = screen.getByTestId("usual-3-badminton");
    expect(hall.textContent).toContain("Usual Hall");
    expect(hall.textContent).toContain("Usually Tue, Thu, around 8:00 PM · 1 h");
    const links = within(hall).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/venue/3?date=2026-11-24&sport=badminton&court=8&start=1200&minutes=60",
      "/venue/3?date=2026-11-26&sport=badminton&court=9&start=1260&minutes=60",
      "/venue/3?sport=badminton",
    ]);
    expect(links[0].textContent).toBe("Tue, 24 Nov · 8:00 PM");
    expect(links[1].getAttribute("aria-label")).toBe("Book Thu, 26 Nov 9:00 PM, RM24");
    const pitch = screen.getByTestId("usual-4-futsal");
    expect(pitch.textContent).toContain("Usually around 6:00 PM · " + "1 h 30 min");
    expect(pitch.textContent).toContain("Nothing free near your usual time in the next two weeks.");
    expect(within(pitch).getByRole("link", { name: /Other times here/ }).getAttribute("href")).toBe("/venue/4?sport=futsal");
  });

  it("speaks the customer's language", async () => {
    reply = { status: 200, body: { usual: [HALL] } };
    await show("ms");
    expect(screen.getByRole("heading", { name: "Kebiasaan anda" })).toBeTruthy();
  });

  it("shows nothing signed out, or with nothing booked yet", async () => {
    reply = { status: 401, body: { error: "Please sign in." } };
    await show();
    expect(screen.queryByTestId("your-usual")).toBeNull();
    cleanup();
    reply = { status: 200, body: { usual: [] } };
    await show();
    expect(screen.queryByTestId("your-usual")).toBeNull();
  });

  it("on the front page, keeps its space while it loads, so the page below does not jump when it arrives", async () => {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await held;
        return { ok: true, status: 200, json: async () => ({ usual: [HALL] }) };
      })
    );
    render(
      <LanguageProvider locale="en">
        <YourUsual reserve />
      </LanguageProvider>
    );
    await act(async () => {});
    // Loading: its heading and a card's height already there, said to be busy.
    expect(screen.getByTestId("your-usual").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("heading", { name: "Your usual" })).toBeTruthy();
    expect(screen.getByTestId("your-usual-reserved").className).toMatch(/(^| )min-h-40( |$)/);
    release();
    await act(async () => {});
    await act(async () => {});
    // Arrived: the cards take the same height, no longer busy.
    expect(screen.queryByTestId("your-usual-reserved")).toBeNull();
    expect(screen.getByTestId("your-usual").getAttribute("aria-busy")).toBeNull();
    expect(screen.getByTestId("usual-3-badminton").className).toMatch(/(^| )min-h-40( |$)/);
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * From a search for several people (`places` in the venue page's address,
 * docs/features/discovery.md#walk-in-or-a-time-and-how-many): the booking form
 * of a resource with places starts at that many, and is quoted for them.
 */

const POOL = { id: 2, venueId: 1, name: "Pool", sport: "swimming" as const, offPeakRate: 10, peakRate: 10, capacity: 8, maxPlayers: 6 };
const HOURLY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 240, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const HOURS = [8, 9, 10, 11, 12];
const slots = HOURS.map((hour) => ({ minute: hour * 60, hour, available: true, rate: 10, booked: 0, capacity: 8, blocked: false, className: null }));
const row = { court: POOL, grid: 60, unit: 1, policy: HOURLY, slots, starts: HOURS.map((h) => ({ minute: h * 60, maxLength: Math.min(240, 13 * 60 - h * 60) })) };
const DAY = addDays(todayISO(), 1);
let quoted: number[];

beforeEach(() => {
  quoted = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("/api/availability")) return { ok: true, json: async () => ({ availability: [row], closure: null, memberRates: false, concessions: [] }) };
      if (u.includes("/api/quote")) {
        const players = Number(new URL(u, "http://localhost").searchParams.get("players") ?? 1);
        quoted.push(players);
        return { ok: true, json: async () => ({ total: 10 * players, court: 10 * players, fees: 0, billedMinutes: 60, allowed: true, others: [] }) };
      }
      if (u.includes("/api/auth/me")) return { ok: true, json: async () => ({ user: null }) };
      return { ok: true, json: async () => ({}) };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

async function openWith(places?: number) {
  await act(async () => void render(
    <LanguageProvider locale="en">
      <BookingBoard venueId={1} sports={["swimming"]} dates={[DAY]} initial={{ sport: "swimming", date: DAY, courtId: 2, start: 600, minutes: 60, ...(places ? { places } : {}) }} />
    </LanguageProvider>
  ));
  await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
}

describe("places from a search", () => {
  it("starts the form at the count searched for, and quotes it", async () => {
    await openWith(3);
    expect((screen.getByRole("combobox", { name: /^How many/ }) as HTMLSelectElement).value).toBe("3");
    expect(quoted.at(-1)).toBe(3);
  });

  it("never past what one booking may take", async () => {
    await openWith(12);
    expect((screen.getByRole("combobox", { name: /^How many/ }) as HTMLSelectElement).value).toBe("6");
  });

  it("starts at one with no count asked", async () => {
    await openWith();
    expect((screen.getByRole("combobox", { name: /^How many/ }) as HTMLSelectElement).value).toBe("1");
  });
});

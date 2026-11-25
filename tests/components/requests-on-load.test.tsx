// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect } from "react";

vi.mock("next/navigation", () => ({ usePathname: () => "/venue/1" }));

import AuthNav from "../../src/components/AuthNav";
import BookingBoard from "../../src/components/BookingBoard";
import { addDays, todayISO } from "../../src/lib/time";
import { LanguageProvider } from "../../src/components/Language";
import { forgetStaffRole, rememberStaffRole, useStaffRole } from "../../src/components/admin/useStaffRole";

/**
 * Requests a page made on loading that it did not need (mobile audit, 25
 * November 2026): on mobile data each costs a round trip of hundreds of
 * milliseconds.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetStaffRole();
});

describe("on loading a page", () => {
  it("asks who is signed in once, though the header shows the chip twice (wide screen and phone)", async () => {
    const fetcher = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ user: { id: 7, name: "Aina Rahman" } }), text: async () => JSON.stringify({ user: { id: 7, name: "Aina Rahman" } }) }));
    vi.stubGlobal("fetch", fetcher);
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <AuthNav />
          <AuthNav />
        </LanguageProvider>
      )
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("link", { name: /Aina/ })).toHaveLength(2);
  });

  it("does not ask the dashboard's sign-in again for a screen that wants the staff member's role", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    rememberStaffRole({ id: 3, role: "desk" });
    const seen: unknown[] = [];
    function Role() {
      const who = useStaffRole();
      useEffect(() => void seen.push(who), [who]);
      return null;
    }
    await act(async () => void render(<Role />));
    expect(seen.at(-1)).toEqual({ id: 3, role: "desk" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("opening the booking form", () => {
  const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
  const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 60, lengths: null, defaultLength: 60, noticeMinutes: 0 };
  const availability = [
    { court: COURT, grid: 60, unit: 1, policy: POLICY, starts: [{ minute: 480, maxLength: 60 }], slots: [{ minute: 480, hour: 8, available: true, rate: 15, booked: 0, capacity: 1, blocked: false, className: null }] },
  ];
  /** When each request started and ended, by path. */
  async function open(user: unknown) {
    const log: { path: string; at: number; done?: number }[] = [];
    let clock = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const entry: { path: string; at: number; done?: number } = { path: String(url).split("?")[0], at: clock++ };
        log.push(entry);
        await new Promise((r) => setTimeout(r, 5));
        entry.done = clock++;
        const body = String(url).includes("/api/availability")
          ? { availability, closure: null, memberRates: false }
          : String(url).includes("/api/auth/me")
            ? { user }
            : String(url).includes("/api/quote")
              ? { total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] }
              : String(url).includes("/api/my/passes")
                ? { passes: [] }
                : String(url).includes("/api/my/wallet")
                  ? { balance: 0 }
                  : String(url).includes("/api/my/people")
                    ? { people: [] }
                    : String(url).includes("/api/my/accounts")
                      ? { accounts: [] }
                      : {};
        return { ok: true, status: 200, json: async () => body };
      })
    );
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <BookingBoard venueId={1} sports={["badminton"]} dates={[addDays(todayISO(), 1)]} />
        </LanguageProvider>
      )
    );
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    await act(async () => void fireEvent.click(within(screen.getByRole("table")).getAllByRole("button")[0], { detail: 1 }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
    return log;
  }

  it("asks a guest's nothing about passes or credit, which only an account has", async () => {
    const log = await open(null);
    expect(log.map((e) => e.path)).toContain("/api/auth/me");
    expect(log.map((e) => e.path)).not.toContain("/api/my/passes");
    expect(log.map((e) => e.path)).not.toContain("/api/my/wallet");
  });

  it("asks an account's credit and passes together, not one after the other", async () => {
    const log = await open({ id: 7, name: "Aina Rahman", phone: "0123456789", email: "aina@example.my" });
    const wallet = log.find((e) => e.path === "/api/my/wallet")!;
    const passes = log.find((e) => e.path === "/api/my/passes")!;
    expect(wallet && passes).toBeTruthy();
    // The second started before the first had finished.
    expect(Math.max(wallet.at, passes.at)).toBeLessThan(Math.min(wallet.done!, passes.done!));
  });
});

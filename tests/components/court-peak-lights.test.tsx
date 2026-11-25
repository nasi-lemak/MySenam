// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import { CourtPeakLights } from "../../src/components/admin/CourtPeakLights";
import { LanguageProvider } from "../../src/components/Language";
import { money } from "../../src/lib/region";
import { addDays, todayISO } from "../../src/lib/time";
import type { Court } from "../../src/lib/types";

/**
 * Peak hours per court and the lights fee (docs/features/pricing.md#a-courts-own-peak-hours and #lights): the manager's
 * setting in Courts & rates, and the lights as a line of their own on the booking form's price.
 */

let calls: { url: string; method: string; body: Record<string, unknown> | null }[] = [];
let quote: Record<string, unknown> = {};

const COURT = { id: 2, venueId: 1, name: "Court A", sport: "badminton" as const, offPeakRate: 20, peakRate: 40, capacity: 1 };
const HOURLY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 240, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const HOURS = [18, 19, 20];
const slots = HOURS.map((hour) => ({ minute: hour * 60, hour, available: true, rate: 40, booked: 0, capacity: 1, blocked: false, className: null }));
const row = { court: COURT, grid: 60, unit: 1, policy: HOURLY, slots, starts: HOURS.map((h) => ({ minute: h * 60, maxLength: 120 })) };

beforeEach(() => {
  calls = [];
  quote = { total: 90, court: 80, fees: 0, lights: 10, billedMinutes: 60, allowed: true, others: [] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const u = String(url);
      calls.push({ url: u, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body) : null });
      if (u.includes("/api/availability")) return { ok: true, json: async () => ({ availability: [row], closure: null, memberRates: false, concessions: [] }) };
      if (u.includes("/api/quote")) return { ok: true, json: async () => quote };
      if (u.includes("/api/auth/me")) return { ok: true, json: async () => ({ user: null }) };
      if (u.startsWith("/api/admin/courts/")) {
        const body = init?.body ? JSON.parse(init.body) : {};
        return { ok: true, status: 200, json: async () => ({ court: { ...COURT, ...body } }) };
      }
      return { ok: true, json: async () => ({}) };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe("the lights on the booking form's price", () => {
  it("shows the lights as a line of their own, inside the price", async () => {
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <BookingBoard venueId={1} sports={["badminton"]} dates={[addDays(todayISO(), 1)]} />
        </LanguageProvider>
      )
    );
    await act(async () => within(screen.getByRole("table")).getAllByRole("button")[0].click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
    expect(screen.getByTestId("quote-lights").textContent).toBe(`Includes ${money(10)} for the lights`);
    expect(screen.getAllByText(money(90)).length).toBeGreaterThan(0);
  });

  it("shows no lights line where there are none", async () => {
    quote = { total: 40, court: 40, fees: 0, lights: 0, billedMinutes: 60, allowed: true, others: [] };
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <BookingBoard venueId={1} sports={["badminton"]} dates={[addDays(todayISO(), 1)]} />
        </LanguageProvider>
      )
    );
    await act(async () => within(screen.getByRole("table")).getAllByRole("button")[0].click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
    expect(screen.queryByTestId("quote-lights")).toBeNull();
  });
});

describe("several courts, a concession and lights after the start", () => {
  it("shows the total the server will charge: the concession off each court's time, never off its lights", async () => {
    const B = { ...COURT, id: 3, name: "Court B" };
    const rowB = { ...row, court: B };
    const CONCESSION = { id: 7, name: "Student", percent: 50, proof: "a student card", sport: null, offPeakOnly: false, preset: null, scope: "booking" };
    const fetcher = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const u = String(url);
      calls.push({ url: u, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body) : null });
      if (u.includes("/api/availability")) return { ok: true, json: async () => ({ availability: [row, rowB], closure: null, memberRates: false, concessions: [CONCESSION] }) };
      // As the server quotes 18:00–20:00 on each court with lights from 19:00: RM80 of court time and RM10 of lights.
      if (u.includes("/api/quote"))
        return {
          ok: true,
          json: async () => ({
            total: 90,
            court: 80,
            fees: 0,
            lights: 10,
            billedMinutes: 120,
            allowed: true,
            others: u.includes("also=") ? [{ courtId: 3, total: 90, court: 80, allowed: true }] : [],
          }),
        };
      if (u.includes("/api/auth/me")) return { ok: true, json: async () => ({ user: null }) };
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetcher);
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <BookingBoard venueId={1} sports={["badminton"]} dates={[addDays(todayISO(), 1)]} />
        </LanguageProvider>
      )
    );
    // The first row is "any court"; Court A's first hour follows it.
    await act(async () => within(screen.getByRole("table")).getAllByRole("button")[HOURS.length].click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
    // In the form (the grid's cells are named by their row too).
    await act(async () => void fireEvent.click(within(screen.getByTestId("booking-form")).getByLabelText(/Court B/)));
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
    fireEvent.change(screen.getByRole("combobox", { name: /Price/ }), { target: { value: "7" } });
    // What the server charges: on each court RM80 less half (RM40) plus RM10 of lights, RM50; RM100 for both.
    const charged = 2 * (80 - 40 + 10);
    expect(screen.getAllByText(money(charged)).length).toBeGreaterThan(0);
    expect(screen.queryByText(money(95))).toBeNull();
  });
});

describe("a court's peak hours and lights in Courts & rates", () => {
  const court = { ...COURT, ownPeak: null, lights: null } as unknown as Court;

  it("saves the court's own weekday window and a lights fee from a time of day, the weekend left to the venue's", async () => {
    const saved = vi.fn();
    await act(async () => void render(<CourtPeakLights courts={[court]} onSaved={saved} />));
    fireEvent.change(screen.getByLabelText("Court A: weekday peak from"), { target: { value: "17:00" } });
    fireEvent.change(screen.getByLabelText("Court A: weekday peak until"), { target: { value: "22:00" } });
    fireEvent.change(screen.getByLabelText("Court A: lights fee an hour"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Court A: lights from"), { target: { value: "19:00" } });
    fireEvent.click(screen.getByText("Save"));
    await settle();
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toBe("/api/admin/courts/2");
    expect(patch.body).toEqual({ ownPeak: { weekday: { from: 1020, until: 1320 }, weekend: null }, lights: { perHour: 10, fromMin: 1140 } });
    expect(saved).toHaveBeenCalledWith(`Court A: saved, lights ${money(10)} an hour from 7:00 PM.`);
  });

  it("refuses a time it cannot read, and a lights fee without its time, before sending anything", async () => {
    await act(async () => void render(<CourtPeakLights courts={[court]} onSaved={vi.fn()} />));
    fireEvent.change(screen.getByLabelText("Court A: weekend peak from"), { target: { value: "7pm" } });
    fireEvent.change(screen.getByLabelText("Court A: weekend peak until"), { target: { value: "23:00" } });
    fireEvent.click(screen.getByText("Save"));
    await settle();
    expect(screen.getByText(/Write times as HH:MM/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Court A: weekend peak from"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Court A: weekend peak until"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Court A: lights fee an hour"), { target: { value: "10" } });
    fireEvent.click(screen.getByText("Save"));
    await settle();
    expect(screen.getByText(/Give a lights fee an hour/)).toBeTruthy();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("shows what a court has, and clears it back to the venue's peak and no lights", async () => {
    const lit = { ...COURT, ownPeak: { weekday: { from: 1020, until: 1320 }, weekend: null }, lights: { perHour: 10, fromMin: 1140 } } as unknown as Court;
    await act(async () => void render(<CourtPeakLights courts={[lit]} onSaved={vi.fn()} />));
    expect((screen.getByLabelText("Court A: weekday peak from") as HTMLInputElement).value).toBe("17:00");
    expect((screen.getByLabelText("Court A: lights from") as HTMLInputElement).value).toBe("19:00");
    for (const label of ["weekday peak from", "weekday peak until", "lights fee an hour", "lights from"])
      fireEvent.change(screen.getByLabelText(`Court A: ${label}`), { target: { value: "" } });
    fireEvent.click(screen.getByText("Save"));
    await settle();
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ ownPeak: null, lights: null });
  });
});

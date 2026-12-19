// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { SeriesRenew } from "../../src/components/SeriesRenew";
import { SeriesEndingPanel } from "../../src/components/admin/SeriesEndingPanel";
import { answer } from "./site-dialog";
import { LanguageProvider } from "../../src/components/Language";
import { money, shortDate } from "../../src/lib/region";

/**
 * Renewing a weekly booking that ends soon (docs/features/booking.md#renewing-a-weekly-booking): on My Booking and the account, the
 * weeks chosen (the series' own length to start with) and about what they cost, renewed through the booking route with the series'
 * code, what was booked and skipped said after; signed out, the way to sign in instead. At the counter, the series ending this week
 * or next, renewed in one step, paid there if staff say so, a manager asked why where the venue lets them go past a policy.
 */

let calls: { url: string; method: string; body: Record<string, unknown> | null; phone?: string }[];
type Route = (url: string, method: string, body: Record<string, unknown> | null) => unknown;
let route: Route = () => undefined;
const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 409, json: async () => body });

beforeEach(() => {
  calls = [];
  route = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string; headers?: HeadersInit }) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(init.body) : null;
      // A booking's phone, where a read sends it: in its header, never the address (lib/booking-phone.ts).
      const phone = new Headers(init?.headers).get("X-Booking-Phone");
      calls.push({ url: String(url), method, body, ...(phone ? { phone } : {}) });
      return route(String(url), method, body) ?? json({});
    })
  );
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

const plan = {
  seriesCode: "SR-ABC123",
  code: "MS-LAST01",
  lastDate: "2026-11-26",
  from: "2026-12-03",
  weeks: 2,
  maxWeeks: 8,
  venueName: "Renew Hall",
  courtName: "Court 3",
  startMin: 1200,
  endMin: 1260,
};
const planRoute: Route = (u, m) => (u.startsWith("/api/bookings/renew?") && m === "GET" ? json({ renewal: plan, prices: [20, 20, 25, 20, 20, 20, 20, 20] }) : undefined);

describe("renewing a weekly booking, for the customer", () => {
  it("shows nothing where renewal is not offered", async () => {
    route = (u) => (u.startsWith("/api/bookings/renew?") ? json({ error: "This weekly booking has already been renewed.", code: "RENEW_DONE" }, false) : undefined);
    await show(<SeriesRenew code="MS-LAST01" phone="0123456789" signedIn={true} />);
    expect(calls[0]).toMatchObject({ url: "/api/bookings/renew?code=MS-LAST01", phone: "0123456789" });
    expect(screen.queryByTestId("series-renew")).toBeNull();
  });

  it("says when it ends, offers its own length at today's prices, renews through the booking route and says what was skipped", async () => {
    route = (u, m, body) => {
      if (u === "/api/bookings" && m === "POST")
        return { ok: true, status: 201, json: async () => ({ bookings: [{ id: 1 }, { id: 2 }], skipped: [{ date: "2026-12-10", reason: "already booked" }], holdUntil: null, link: "/my-booking?code=MS-NEW001&t=x", seriesCode: body?.weeks === 3 ? "SR-NEW" : null }) };
      return planRoute(u, m, body);
    };
    const renewed = vi.fn();
    await show(<SeriesRenew code="MS-LAST01" phone="0123456789" signedIn={true} onRenewed={renewed} />);
    const card = screen.getByTestId("series-renew");
    expect(card.textContent).toContain(`Your weekly booking ends on ${shortDate("2026-11-26", "en", true)}`);
    expect(card.textContent).toContain(`Court 3 at Renew Hall`);
    expect(card.textContent).toContain(`again from ${shortDate("2026-12-03", "en", true)}`);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Renew it" })));
    expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("2");
    expect(card.textContent).toContain(`About ${money(40)} for 2 weeks at today's prices`);
    await act(async () => void fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } }));
    expect(card.textContent).toContain(`About ${money(65)} for 3 weeks`);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Renew for 3 weeks" })));
    await settle();
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/bookings", method: "POST", body: { renews: "SR-ABC123", phone: "0123456789", weeks: 3 } });
    const done = screen.getByTestId("series-renewed");
    expect(done.textContent).toContain("Weeks booked: 2 of 3.");
    expect(done.textContent).toContain(`Already taken, so skipped: ${shortDate("2026-12-10", "en")}.`);
    expect(screen.getByRole("link", { name: "View the new booking" }).getAttribute("href")).toBe("/my-booking?code=MS-NEW001&t=x");
    expect(renewed).toHaveBeenCalled();
  });

  it("says the weeks are held for payment where the venue holds them, and a refusal in the customer's words", async () => {
    let first = true;
    route = (u, m, body) => {
      if (u === "/api/bookings" && m === "POST") {
        if (first) {
          first = false;
          return json({ error: "This weekly booking has already been renewed.", code: "RENEW_DONE" }, false);
        }
        return { ok: true, status: 201, json: async () => ({ bookings: [{ id: 1 }, { id: 2 }], skipped: [], holdUntil: "2026-11-22T10:15:00Z", link: "/my-booking?code=MS-NEW002&t=y" }) };
      }
      return planRoute(u, m, body);
    };
    await show(<SeriesRenew code="MS-LAST01" phone="0123456789" signedIn={true} open timeZone="Asia/Kuala_Lumpur" />, "ms");
    expect(screen.getByTestId("series-renew").textContent).toContain("Tempahan mingguan anda tamat pada");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Perbaharui untuk 2 minggu" })));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("Tempahan mingguan ini sudah diperbaharui.");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Perbaharui untuk 2 minggu" })));
    await settle();
    expect(screen.getByTestId("series-renewed").textContent).toContain("Minggu yang ditempah: 2 daripada 2.");
    expect(screen.getByTestId("series-renewed").textContent).toContain("Tempahan ini disimpan untuk anda sehingga");
  });

  it("signed out, opened from the email: unfolded, with the way to sign in rather than a renewal that would be refused", async () => {
    route = planRoute;
    await show(<SeriesRenew code="MS-LAST01" phone="0123456789" signedIn={false} open />);
    expect(screen.queryByRole("button", { name: "Renew it" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Renew for/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in to renew it: a weekly booking needs your own account." }).getAttribute("href")).toMatch(/^\/login\?next=/);
    // One week is a single booking, which needs no account.
    await act(async () => void fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1" } }));
    expect(screen.getByRole("button", { name: "Renew for 1 weeks" })).toBeTruthy();
  });
});

describe("the renewal check that could not be made (B314)", () => {
  it("says so on too many lookups, and checking again shows the renewal", async () => {
    let refuse = true;
    route = (u, m, body) => {
      if (u.startsWith("/api/bookings/renew?") && refuse) return { ok: false, status: 429, json: async () => ({ error: "Too many attempts. Please wait a moment and try again." }) };
      return planRoute(u, m, body);
    };
    await show(<SeriesRenew code="MS-LAST01" phone="0123456789" signedIn={true} />);
    expect(screen.queryByTestId("series-renew")).toBeNull();
    const unchecked = screen.getByTestId("series-renew-unchecked");
    expect(unchecked.textContent).toContain("We couldn't check whether this weekly booking can be renewed.");
    refuse = false;
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Check again" })));
    await settle();
    expect(screen.queryByTestId("series-renew-unchecked")).toBeNull();
    expect(screen.getByTestId("series-renew")).toBeTruthy();
    expect(calls.filter((c) => c.url.startsWith("/api/bookings/renew?"))).toHaveLength(2);
  });

  it("says so when the network or the server fails, never when renewal is simply not offered", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await show(<SeriesRenew code="MS-LAST01" phone="0123456789" signedIn={true} />);
    expect(screen.getByTestId("series-renew-unchecked")).toBeTruthy();
  });

  it("says nothing for a booking not this customer's to manage", async () => {
    route = (u) => (u.startsWith("/api/bookings/renew?") ? { ok: false, status: 403, json: async () => ({ code: "BOOKING_MANAGEMENT_REQUIRED" }) } : undefined);
    await show(<SeriesRenew code="MS-LAST01" phone="0123456789" signedIn={true} />);
    expect(screen.queryByTestId("series-renew-unchecked")).toBeNull();
    expect(screen.queryByTestId("series-renew")).toBeNull();
  });
});

describe("weekly bookings ending, at the counter", () => {
  const ending = [
    { seriesCode: "SR-MEI001", code: "MS-MEI002", lastDate: "2026-11-26", venueId: 1, venueName: "Renew Hall", courtName: "Court 1", startMin: 1140, endMin: 1200, name: "Mei", phone: "0121112222", told: true, weeks: 2, renewFrom: null },
    { seriesCode: "SR-RAJ001", code: "MS-RAJ002", lastDate: "2026-12-03", venueId: 1, venueName: "Renew Hall", courtName: "Court 2", startMin: 1200, endMin: 1260, name: "Raj", phone: "0123334444", told: false, weeks: 8, renewFrom: "2026-11-26" },
  ];

  it("shows nothing when none end", async () => {
    route = (u) => (u === "/api/admin/bookings/series-ending" ? json({ series: [] }) : undefined);
    await show(<SeriesEndingPanel />);
    expect(screen.queryByTestId("series-ending")).toBeNull();
  });

  it("lists them, says who is emailed, and renews one at the counter, paid now, a manager asked why for a policy they may go past", async () => {
    let posted = 0;
    route = (u, m) => {
      if (u === "/api/admin/bookings/series-ending") return json({ series: posted >= 2 ? ending.slice(1) : ending });
      if (u === "/api/bookings" && m === "POST") {
        posted++;
        if (posted === 1)
          return json({ error: "A weekly booking needs the customer's own account.", code: "R9_DESK_SERIES", policy: "assisted", overridable: true }, false);
        return { ok: true, status: 201, json: async () => ({ bookings: [{ id: 1 }], skipped: [{ date: "2026-12-10", reason: "already booked" }] }) };
      }
      return undefined;
    };
    const done = vi.fn();
    await show(<SeriesEndingPanel onDone={done} />);
    const panel = screen.getByTestId("series-ending");
    expect(panel.textContent).toContain("Weekly bookings ending this week or next");
    expect(panel.textContent).toContain("Mei · 0121112222 — Court 1, Renew Hall");
    expect(panel.textContent).toContain("Emailed");
    expect(panel.textContent).toContain("No email address: tell them yourself");
    // Raj's next week is beyond the days ahead he may book: from when.
    expect(panel.textContent).toContain(`Can be renewed from ${shortDate("2026-11-26", "en")}`);
    expect(screen.getAllByRole("button", { name: "Renew" })).toHaveLength(1);

    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Renew" })));
    await act(async () => void fireEvent.change(screen.getByRole("combobox"), { target: { value: "cash" } }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Renew for 2 weeks" })));
    await settle();
    // Asked why in the page's own dialog, which says what was refused and that it is recorded as the manager's override.
    const said = await answer("Regular renewing at the desk");
    expect(said).toContain("A weekly booking needs the customer's own account.");
    expect(said).toContain("recorded as your override");
    await settle();
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts[0].body).toEqual({ renews: "SR-MEI001", phone: "0121112222", weeks: 2, paidAtCounter: "cash" });
    expect(posts[1].body).toEqual({
      renews: "SR-MEI001",
      phone: "0121112222",
      weeks: 2,
      paidAtCounter: "cash",
      overridePolicies: ["assisted"],
      overrideReason: "Regular renewing at the desk",
    });
    expect(done).toHaveBeenCalledWith(`Mei: weeks booked 1 of 2. Skipped, already taken: ${shortDate("2026-12-10", "en")}.`);
    expect(screen.getByTestId("series-ending").textContent).not.toContain("Mei · 0121112222");
  });
});

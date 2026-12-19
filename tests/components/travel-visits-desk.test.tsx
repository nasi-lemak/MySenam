// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { EntryDesk, TravelVisits } from "../../src/components/admin/EntryDesk";

/**
 * Travel visits at the desk (docs/features/venue-operations.md#travel-visits):
 * a member of another venue on a trip is offered a travel visit, with where
 * they are from and the days used, and admitted with nothing sold; once the
 * month's days are used it is said, not offered; a manager takes part with a
 * number of days, the desk only sees how it stands; a private venue is told it
 * cannot take part.
 */

const FLOOR = { courtId: 5, venueId: 9, name: "Gym Floor", sport: "gym", capacity: 20, price: 15, maxStay: 240, selfCheckIn: false, count: { courtId: 5, capacity: 20, entries: 0, held: 0, free: 20, level: "quiet" } };
const options = (travel: unknown) => ({ membership: null, passes: [], walkIn: 15, travel, alreadyIn: false, waiverNeeded: false });
const standing = (perMonth: number | null, mayChange: boolean, isPrivate = false) => ({
  setting: { perMonth, located: true, private: isPrivate },
  month: { hosted: 3, away: 1 },
  rules: { minKm: 50, maxVisits: 8, defaultVisits: 4 },
  mayChange,
});

let travel: unknown;
let posts: { url: string; body: Record<string, unknown> }[];
let mayChange: boolean;
let isPrivate: boolean;

beforeEach(() => {
  posts = [];
  mayChange = true;
  isPrivate = false;
  travel = { home: { id: 2, name: "Kuala Lumpur Lift", area: "Kuala Lumpur" }, perMonth: 4, used: 1, visitedToday: false };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) => {
      if (init?.method === "POST") {
        const body = JSON.parse(init.body ?? "{}");
        posts.push({ url, body });
        if (url === "/api/admin/travel-visits") return { ok: true, json: async () => standing(body.perMonth, true) };
        return { ok: true, json: async () => ({ admission: { name: "Tara", stayUntil: new Date().toISOString(), travel: { used: 2, perMonth: 4 } } }) };
      }
      if (url.startsWith("/api/admin/travel-visits")) return { ok: true, json: async () => standing(isPrivate ? 4 : null, mayChange, isPrivate) };
      // The number in its header, never the address (B153).
      if (url.includes("phone=")) throw new Error(`phone in the address: ${url}`);
      if (init?.headers?.["X-Booking-Phone"]) return { ok: true, json: async () => ({ knownName: "Tara Traveller", customer: options(travel), participants: [] }) };
      return { ok: true, json: async () => ({ resources: [FLOOR], inNow: [] }) };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => {});
};

async function lookUp() {
  render(<EntryDesk venues={[{ id: 9, name: "Ipoh Iron" }]} />);
  await settle();
  fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "0123456789" } });
  await act(async () => fireEvent.submit(screen.getByLabelText("Phone number").closest("form")!));
  await settle();
}

describe("a member on a trip, at the desk", () => {
  it("is offered a travel visit with where they are from and the days used, and admitted on it", async () => {
    await lookUp();
    const button = screen.getByRole("button", { name: /travel visit, member at Kuala Lumpur Lift \(Kuala Lumpur\), 1 of 4 days used this month/ });
    await act(async () => fireEvent.click(button));
    await settle();
    expect(posts.find((p) => p.url === "/api/admin/entries")!.body).toMatchObject({ venueId: 9, courtId: 5, by: "travel" });
    expect(screen.getByRole("status").textContent).toContain("Travel visit: 2 of 4 days this month.");
  });

  it("is told the month's days are used, with no button, and a walk-in still offered", async () => {
    travel = { home: { id: 2, name: "Kuala Lumpur Lift", area: "Kuala Lumpur" }, perMonth: 4, used: 4, visitedToday: false };
    await lookUp();
    expect(screen.queryByRole("button", { name: /travel visit/ })).toBeNull();
    expect(screen.getByText("Member at Kuala Lumpur Lift: this month's 4 travel visits here are used")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Walk-in|RM15/ })).toBeTruthy();
  });
});

describe("a walk-in at the desk", () => {
  it("asks how a paid walk-in was paid before admitting them, with nothing chosen to begin with (X1-2)", async () => {
    await lookUp();
    const method = screen.getByRole("combobox", { name: "Paid by" }) as HTMLSelectElement;
    expect(method.value).toBe("");
    const walkIn = screen.getByRole("button", { name: /RM15/ });
    await act(async () => fireEvent.click(walkIn));
    expect(posts.filter((p) => p.url === "/api/admin/entries")).toEqual([]);
    expect(screen.getByText("Say how it was paid: cash, QR, transfer or card.")).toBeTruthy();
    fireEvent.change(method, { target: { value: "qr" } });
    await act(async () => fireEvent.click(walkIn));
    await settle();
    expect(posts.find((p) => p.url === "/api/admin/entries")!.body).toMatchObject({ by: "walk_in", via: "qr" });
  });
});

describe("taking part", () => {
  it("a manager takes part with a number of days a month, and sees this month's counts", async () => {
    render(<TravelVisits venueId={9} />);
    await settle();
    const card = screen.getByTestId("travel-visits");
    expect(card.textContent).toContain("Not taking part.");
    expect(card.textContent).toContain("This month: 3 visits here; 1 by your members elsewhere.");
    fireEvent.change(within(card).getByLabelText("Days a month for each visitor"), { target: { value: "3" } });
    await act(async () => fireEvent.click(within(card).getByRole("button", { name: "Take part" })));
    await settle();
    expect(posts.at(-1)).toMatchObject({ url: "/api/admin/travel-visits", body: { venueId: 9, perMonth: 3 } });
    expect(card.textContent).toContain("Taking part: each visitor up to 3 days a month, visits at any of your branches counted together.");
    await act(async () => fireEvent.click(within(card).getByRole("button", { name: "Stop taking part" })));
    await settle();
    expect(posts.at(-1)!.body).toMatchObject({ perMonth: null });
  });

  it("front desk sees how it stands and cannot change it", async () => {
    mayChange = false;
    render(<TravelVisits venueId={9} />);
    await settle();
    const card = screen.getByTestId("travel-visits");
    expect(card.textContent).toContain("A manager can change this.");
    expect(within(card).queryByRole("button")).toBeNull();
  });

  it("a private venue is told it cannot take part, with nothing to change, even a number it had", async () => {
    isPrivate = true;
    render(<TravelVisits venueId={9} />);
    await settle();
    const card = screen.getByTestId("travel-visits");
    expect(card.textContent).toContain("Not taking part.");
    expect(card.textContent).toContain("A private venue cannot take part: it lets in only the people on its list.");
    expect(within(card).queryByRole("button")).toBeNull();
  });
});

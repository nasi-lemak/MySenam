// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { BookingsTab } from "../../src/components/admin/BookingsTab";
import { CreditTab } from "../../src/components/admin/CreditTab";
import { useDashboardVenue } from "../../src/components/admin/place";

/**
 * The day list as a member of staff leaves it and comes back (docs/features/venue-operations.md#the-day-list): its
 * filters kept in the address across tabs (B263), and a booking picked out never hidden by one kept from before; its
 * venue the dashboard's, shared with every screen, or *All venues* until a venue is chosen anywhere (B260); and a
 * booking's *Open in Credit & passes*, which opens that tab with the customer's number already looked up, the number
 * handed over in memory and never put in the address (B262).
 */

const base = {
  seriesCode: null,
  groupCode: null,
  courtDeposit: 0,
  sport: "badminton",
  date: "2026-10-30",
  endHour: 21,
  email: null,
  status: "confirmed",
  checkedOutAt: null,
  noShow: false,
  priorNoShows: 0,
  hire: null,
  classId: null,
  people: [],
  sharesPaid: 0,
};
const arena = { venueId: 1, venueName: "Arena" };
const annexe = { venueId: 2, venueName: "Annexe" };
const paidIn = { ...base, ...arena, id: 1, code: "MS-PAIDIN", courtId: 1, courtName: "Court 1", startHour: 18, name: "Priya Devi", phone: "0163211606", totalPrice: 20, paymentStatus: "paid", paidVia: "cash", checkedInAt: "2026-10-30T10:00:00Z" };
const unpaid = { ...base, ...arena, id: 2, code: "MS-UNPAID", courtId: 2, courtName: "Court 2", startHour: 19, name: "Ali Hassan", phone: "0123334444", totalPrice: 20, paymentStatus: "unpaid", checkedInAt: null };
const later = { ...base, ...arena, id: 3, code: "MS-LATER1", courtId: 2, courtName: "Court 2", startHour: 20, name: "Liga", phone: "0175556666", totalPrice: 20, paymentStatus: "unpaid", checkedInAt: null };
const away = { ...base, ...annexe, id: 4, code: "MS-ANNEXE", courtId: 9, courtName: "Court A", startHour: 18, name: "Mei Ling", phone: "0189990000", totalPrice: 20, paymentStatus: "unpaid", checkedInAt: null };
const VENUES = [
  { id: 1, name: "Arena" },
  { id: 2, name: "Annexe" },
];

let fetchMock: ReturnType<typeof vi.fn>;
let day: object[];

beforeEach(() => {
  window.history.replaceState(null, "", "/admin?tab=bookings&date=2026-10-30");
  day = [paidIn, unpaid, later];
  fetchMock = vi.fn(async (url: string) => {
    if (url.startsWith("/api/admin/bookings")) return { ok: true, status: 200, json: async () => ({ bookings: day, payouts: [], revenue: 0, collected: 0, outstanding: 0 }) };
    if (url.startsWith("/api/admin/wallet"))
      return { ok: true, status: 200, json: async () => ({ scope: "venue", customer: { id: 5, name: "Ali Hassan", email: "ali@example.com", phone: "0123334444", balance: 35 }, entries: [] }) };
    return { ok: false, status: 404, json: async () => ({}) };
  });
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 3; i++) await act(async () => {});
};
const param = (key: string) => new URLSearchParams(window.location.search).get(key);
const codes = () => [...screen.getByRole("table").querySelectorAll("tbody tr")].map((r) => r.textContent?.match(/MS-[A-Z0-9]{6}/)?.[0]).filter((c, i, all) => c && all.indexOf(c) === i);

async function openList(venues: { id: number; name: string }[] = VENUES.slice(0, 1)) {
  const shown = render(<BookingsTab venues={venues} />);
  await settle();
  return shown;
}

describe("the day list's filters, kept across tabs (B263)", () => {
  it("are as they were on coming back to the tab: unpaid, not checked in, and the court", async () => {
    const first = await openList();
    await act(async () => fireEvent.click(screen.getByLabelText("Unpaid")));
    await act(async () => fireEvent.click(screen.getByLabelText("Not checked in")));
    await act(async () => fireEvent.change(screen.getByLabelText("Court"), { target: { value: "2" } }));
    expect(codes()).toEqual(["MS-UNPAID", "MS-LATER1"]);
    // Another tab, and back: the list is drawn afresh.
    first.unmount();
    await openList();
    expect((screen.getByLabelText("Unpaid") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Not checked in") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Court") as HTMLSelectElement).value).toBe("2");
    expect(codes()).toEqual(["MS-UNPAID", "MS-LATER1"]);
    expect(screen.getByText("2 of 3 shown")).toBeTruthy();
  });

  it("a court kept from another day with no booking on this one filters nothing", async () => {
    window.history.replaceState(null, "", "/admin?tab=bookings&date=2026-10-30&court=99");
    await openList();
    expect(codes()).toEqual(["MS-PAIDIN", "MS-UNPAID", "MS-LATER1"]);
    expect((screen.getByLabelText("Court") as HTMLSelectElement).value).toBe("");
  });

  it("a booking picked out that a kept filter would hide is shown, its filters taken off", async () => {
    window.history.replaceState(null, "", "/admin?tab=bookings&date=2026-10-30&unpaid=1&found=MS-PAIDIN");
    await openList();
    expect((screen.getByLabelText("Unpaid") as HTMLInputElement).checked).toBe(false);
    expect(codes()).toContain("MS-PAIDIN");
    expect(param("unpaid")).toBeNull();
  });
});

describe("the day list's venue, the dashboard's (B260)", () => {
  function Elsewhere() {
    const [venueId, setVenueId] = useDashboardVenue(VENUES);
    return (
      <button data-testid="elsewhere" onClick={() => setVenueId(venueId === 1 ? 2 : 1)}>
        {venueId}
      </button>
    );
  }

  it("opens on the venue chosen on another screen, and a venue chosen here is every screen's", async () => {
    day = [paidIn, unpaid, away];
    window.history.replaceState(null, "", "/admin?tab=bookings&date=2026-10-30&venue=2");
    await openList(VENUES);
    expect(codes()).toEqual(["MS-ANNEXE"]);
    expect((screen.getByLabelText("Venue") as HTMLSelectElement).value).toBe("2");
    await act(async () => fireEvent.change(screen.getByLabelText("Venue"), { target: { value: "1" } }));
    expect(param("venue")).toBe("1");
    expect(codes()).toEqual(["MS-PAIDIN", "MS-UNPAID"]);
  });

  it("keeps All venues across tabs until a venue is chosen on any screen", async () => {
    day = [paidIn, away];
    window.history.replaceState(null, "", "/admin?tab=bookings&date=2026-10-30&venue=1");
    const first = render(
      <>
        <BookingsTab venues={VENUES} />
        <Elsewhere />
      </>
    );
    await settle();
    expect(codes()).toEqual(["MS-PAIDIN"]);
    await act(async () => fireEvent.change(screen.getByLabelText("Venue"), { target: { value: "" } }));
    expect(codes()).toEqual(["MS-PAIDIN", "MS-ANNEXE"]);
    expect(param("venue")).toBe("1");
    first.unmount();
    await openList(VENUES);
    expect(codes()).toEqual(["MS-PAIDIN", "MS-ANNEXE"]);
    cleanup();
    render(
      <>
        <BookingsTab venues={VENUES} />
        <Elsewhere />
      </>
    );
    await settle();
    // Another panel moves to the Annexe: the list follows it.
    await act(async () => screen.getByTestId("elsewhere").click());
    expect(param("venue")).toBe("2");
    expect(param("venues")).toBeNull();
    expect(codes()).toEqual(["MS-ANNEXE"]);
  });

  it("shows every venue where nobody has chosen one", async () => {
    day = [paidIn, away];
    await openList(VENUES);
    expect(codes()).toEqual(["MS-PAIDIN", "MS-ANNEXE"]);
  });
});

describe("a booking's credit and passes (B262)", () => {
  it("opens Credit & passes with the customer's number looked up there, the number never in the address", async () => {
    const tabs: (string | null)[] = [];
    const heard = () => tabs.push(param("tab"));
    window.addEventListener("popstate", heard);
    try {
      day = [paidIn, unpaid, away];
      window.history.replaceState(null, "", "/admin?tab=bookings&date=2026-10-30&venue=1");
      await openList(VENUES);
      const row = [...screen.getByRole("table").querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("MS-UNPAID")) as HTMLElement;
      await act(async () => within(row).getByRole("button", { name: "Open in Credit & passes" }).click());
      expect(tabs).toEqual(["credit"]);
      expect(param("venue")).toBe("1");
      expect(window.location.href).not.toContain("0123334444");
      cleanup();

      render(<CreditTab venues={VENUES.map((v) => ({ ...v, courts: [] })) as never} />);
      await settle();
      const asked = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(asked).toContain("/api/admin/wallet?q=0123334444&venueId=1");
      expect(asked.some((u) => u.startsWith("/api/admin/passes?venueId=1&q=0123334444"))).toBe(true);
      expect(screen.getByText("Ali Hassan")).toBeTruthy();
      expect((screen.getAllByDisplayValue("0123334444") as HTMLInputElement[]).length).toBeGreaterThan(0);
      expect(window.location.href).not.toContain("0123334444");
    } finally {
      window.removeEventListener("popstate", heard);
    }
  });

  it("is not looked up when Credit & passes opens more than a minute after it was handed over", async () => {
    window.history.replaceState(null, "", "/admin?tab=bookings&date=2026-10-30&venue=1");
    await openList(VENUES);
    const row = [...screen.getByRole("table").querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("MS-UNPAID")) as HTMLElement;
    await act(async () => within(row).getByRole("button", { name: "Open in Credit & passes" }).click());
    cleanup();
    const later = Date.now() + 61_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(later);
    try {
      render(<CreditTab venues={VENUES.map((v) => ({ ...v, courts: [] })) as never} />);
      await settle();
    } finally {
      clock.mockRestore();
    }
    expect(fetchMock.mock.calls.map((c) => String(c[0])).some((u) => u.startsWith("/api/admin/wallet"))).toBe(false);
  });

  it("is handed over once: Credit & passes opened afterwards starts empty", async () => {
    render(<CreditTab venues={VENUES.map((v) => ({ ...v, courts: [] })) as never} />);
    await settle();
    expect(fetchMock.mock.calls.map((c) => String(c[0])).some((u) => u.startsWith("/api/admin/wallet"))).toBe(false);
  });
});

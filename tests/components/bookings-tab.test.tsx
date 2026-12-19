// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { BookingsTab } from "../../src/components/admin/BookingsTab";
import { TabNamesProvider } from "../../src/components/admin/TabNames";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * A booking shows up twice — as a card on a phone and as a table row on a
 * screen — and a control that exists in one and not the other is a control
 * somebody at a counter cannot find. CSS decides which is visible; both are
 * always rendered, so both can be checked here.
 */

const booking = {
  id: 1,
  code: "MS-59FNSZ",
  seriesCode: null,
  venueId: 1,
  venueName: "Arena MySenam",
  courtName: "Badminton Court 1",
  courtDeposit: 0,
  sport: "badminton",
  date: "2026-10-02",
  startHour: 20,
  endHour: 21,
  name: "Priya Devi",
  phone: "0163211606",
  totalPrice: 25,
  status: "confirmed",
  paymentStatus: "paid",
  checkedInAt: null,
  checkedOutAt: null,
  noShow: false,
  priorNoShows: 0,
  hire: null,
  classId: null,
  // Who takes part (lib/participant-bookings.ts): nobody named, the customer alone.
  people: [],
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () =>
    ({ ok: true, json: async () => ({ bookings: [booking], revenue: 25, collected: 25, outstanding: 0 }) })
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

async function show() {
  render(<BookingsTab />);
  await act(async () => {});
}

describe("a booking at the counter", () => {
  it("offers the same controls in the card and in the row", async () => {
    await show();
    const card = screen.getByRole("list").querySelector("li")!;
    const row = screen.getByRole("table").querySelector("tbody tr")!;

    for (const name of ["✓ paid", "check in", "no-show?", "Move", "Change time", "Cancel booking"]) {
      expect(within(card as HTMLElement).getByText(name), `card is missing "${name}"`).toBeTruthy();
      expect(within(row as HTMLElement).getByText(name), `row is missing "${name}"`).toBeTruthy();
    }
  });

  it("offers no-show only once the booking has started, as the server holds to (staging walk, B229)", async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ bookings: [{ ...booking, date: addDays(todayISO(), 1) }], revenue: 25, collected: 25, outstanding: 0 }),
    }));
    await show();
    const card = screen.getByRole("list").querySelector("li")! as HTMLElement;
    const row = screen.getByRole("table").querySelector("tbody tr")! as HTMLElement;
    for (const where of [card, row]) {
      expect(within(where).getByText("check in")).toBeTruthy();
      expect(within(where).queryByText("no-show?")).toBeNull();
    }
  });

  it("names where strikes are counted by this account's own tab bar in the no-show dialog", async () => {
    render(
      <TabNamesProvider names={{ venues: "Venue details" }}>
        <BookingsTab />
      </TabNamesProvider>
    );
    await act(async () => {});
    const card = screen.getByRole("list").querySelector("li")! as HTMLElement;
    await act(async () => within(card).getByText("no-show?").click());
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("If you count strikes (Venue details → Cancellations, refunds and no-shows), this counts against their number.");
    expect(dialog.textContent).not.toContain("Venues & staff → Cancellations)");
    await act(async () => within(dialog).getByRole("button", { name: "Never mind" }).click());
  });

  it("makes the number callable on the card, where a phone is what you are holding", async () => {
    await show();
    const card = screen.getByRole("list").querySelector("li")!;
    const tel = within(card as HTMLElement).getByRole("link", { name: "0163211606" });
    expect(tel.getAttribute("href")).toBe("tel:0163211606");
  });

  it("hides the card list from a screen 1,100 px wide or more and the table from a narrower one (a 1,024 px tablet gets cards: OPS-10)", async () => {
    await show();
    expect(screen.getByRole("list").className).toContain("min-[1100px]:hidden");
    expect(screen.getByRole("table").parentElement!.className).toContain("hidden");
    expect(screen.getByRole("table").parentElement!.className).toContain("min-[1100px]:block");
  });

  it("marks a booking unpaid from either one, once staff confirm in the page's own dialog", async () => {
    await show();
    const card = screen.getByRole("list").querySelector("li")!;
    const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === "POST");
    await act(async () => within(card as HTMLElement).getByText("✓ paid").click());
    expect(within(screen.getByRole("dialog")).getByRole("heading").textContent).toBe("Mark MS-59FNSZ unpaid?");
    await act(async () => within(screen.getByRole("dialog")).getByRole("button", { name: "Never mind" }).click());
    expect(posts()).toHaveLength(0);
    await act(async () => within(card as HTMLElement).getByText("✓ paid").click());
    await act(async () => within(screen.getByRole("dialog")).getByRole("button", { name: "Mark unpaid" }).click());
    expect(posts()).toHaveLength(1);
    const [post] = posts();
    expect(JSON.parse(post[1].body)).toMatchObject({ code: "MS-59FNSZ", paid: false });
  });

  it("asks how an unpaid booking was paid: cash, QR, transfer or card", async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ bookings: [{ ...booking, paymentStatus: "unpaid" }], revenue: 25, collected: 0, outstanding: 25 }),
    }));
    await show();
    const row = screen.getByRole("table").querySelector("tbody tr")! as HTMLElement;
    await act(async () => within(row).getByText("unpaid").click());
    for (const m of ["cash", "QR", "transfer", "card"]) expect(within(row).getByText(m)).toBeTruthy();
    await act(async () => within(row).getByText("QR").click());
    const posts = fetchMock.mock.calls.filter((c) => c[1]?.method === "POST");
    expect(JSON.parse(posts[0][1].body)).toEqual({ code: "MS-59FNSZ", paid: true, via: "qr" });
  });

  it("says plainly when a day has nothing on it", async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ bookings: [], revenue: 0, collected: 0, outstanding: 0 }),
    }));
    await show();
    expect(screen.getByText(/No bookings on/)).toBeTruthy();
  });

  it("gives the date picker a name a screen reader can say", async () => {
    await show();
    expect(screen.getByLabelText("Day to show")).toBeTruthy();
  });

  // Found by the acceptance scenarios: the list for the day the dashboard opened on, answering
  // after the day chosen, showed "No bookings on <the chosen day>" over that day's bookings.
  it("never shows a day asked for earlier under the day chosen, whichever answer arrives last", async () => {
    const answers: ((bookings: unknown[]) => void)[] = [];
    fetchMock.mockImplementation(
      (url: string) =>
        new Promise((resolve) => {
          if (!url.startsWith("/api/admin/bookings?date=")) return resolve({ ok: true, json: async () => ({}) });
          answers.push((bookings) => resolve({ ok: true, json: async () => ({ bookings, revenue: 0, collected: 0, outstanding: 0 }) }));
        })
    );
    render(<BookingsTab />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Day to show"), { target: { value: "2026-10-02" } });
    await act(async () => {});
    expect(fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith("/api/admin/bookings?date="))).toHaveLength(2);
    // The chosen day answers first, the opening day's late.
    await act(async () => answers[1]([booking]));
    await act(async () => answers[0]([]));
    expect(screen.queryByText(/No bookings on/)).toBeNull();
    expect(screen.getAllByText("MS-59FNSZ").length).toBeGreaterThan(0);
  });
});

describe("who came, person by person (workstream M's follow-up)", () => {
  const withPeople = (date: string) => ({
    ...booking,
    date,
    players: 2,
    people: [
      { placeId: 11, participantId: 5, name: "Amani", arrivedAt: null, noShow: false },
      { placeId: 12, participantId: 6, name: "Bella", arrivedAt: "2026-10-02T12:01:00Z", noShow: false },
    ],
  });
  const marks = () =>
    fetchMock.mock.calls.filter((c) => String(c[0]) === "/api/admin/check-in" && c[1]?.method === "POST").map((c) => JSON.parse(c[1].body));

  it("offers a person's no-show only from the booking's start, as the server holds to", async () => {
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ bookings: [withPeople(addDays(todayISO(), 1))], revenue: 25, collected: 25, outstanding: 0 }) }));
    await show();
    for (const where of [screen.getByRole("list").querySelector("li")!, screen.getByRole("table").querySelector("tbody tr")!] as HTMLElement[]) {
      expect(within(where).getByText("Amani?")).toBeTruthy();
      expect(within(where).queryByRole("button", { name: "Amani: no-show?" })).toBeNull();
      expect(within(where).queryByRole("button", { name: "Bella: no-show?" })).toBeNull();
    }
    const row = screen.getByRole("table").querySelector("tbody tr")! as HTMLElement;
    // Pressing a person not yet said marks them arrived; pressing one who arrived clears it (never a no-show: they checked in).
    await act(async () => within(row).getByText("Amani?").click());
    await act(async () => within(row).getByText("Bella: in").click());
    expect(marks()).toEqual([
      { code: "MS-59FNSZ", placeId: 11, mark: "arrived" },
      { code: "MS-59FNSZ", placeId: 12, mark: "clear" },
    ]);
  });

  it("once the booking has started, marks somebody not yet said a no-show, and nobody who arrived", async () => {
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ bookings: [withPeople(addDays(todayISO(), -1))], revenue: 25, collected: 25, outstanding: 0 }) }));
    await show();
    const row = screen.getByRole("table").querySelector("tbody tr")! as HTMLElement;
    const card = screen.getByRole("list").querySelector("li")! as HTMLElement;
    expect(within(card).getByRole("button", { name: "Amani: no-show?" }).textContent).toBe("no-show?");
    expect(within(row).queryByRole("button", { name: "Bella: no-show?" })).toBeNull();
    await act(async () => within(row).getByRole("button", { name: "Amani: no-show?" }).click());
    expect(marks()).toEqual([{ code: "MS-59FNSZ", placeId: 11, mark: "no_show" }]);
  });
});

describe("one person's concession at the counter", () => {
  // Found by acceptance scenario L (tests/uat/round4.uat.ts): a person's proof could be seen but never
  // remembered from the dashboard, though a booking's own could be (docs/features/pricing.md#concession-prices).
  it("asks until when not to ask again for that person's proof, and sends it with the check", async () => {
    const withConcession = {
      ...booking,
      paymentStatus: "unpaid",
      players: 2,
      people: [
        { placeId: 11, participantId: 5, name: "Amani", arrivedAt: null, noShow: false },
        { placeId: 12, participantId: 6, name: "Bella", arrivedAt: null, noShow: false },
      ],
      placeConcessions: [{ id: 77, name: "Amani", concessionName: "Junior swimmer", concessionPreset: null, amount: 5, check: "due" }],
    };
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ bookings: [withConcession], revenue: 15, collected: 0, outstanding: 15 }) }));
    await show();
    const row = screen.getByRole("table").querySelector("tbody tr")! as HTMLElement;
    expect(within(row).getByText(/Junior swimmer for Amani .*: check their proof/)).toBeTruthy();
    await act(async () => within(row).getByText("Proof seen").click());
    for (const choice of ["next visit", "month end", "year end"]) expect(within(row).getByText(choice)).toBeTruthy();
    await act(async () => within(row).getByText("12 months").click());
    const posts = fetchMock.mock.calls.filter((c) => c[1]?.method === "POST");
    expect(String(posts[0][0])).toBe("/api/admin/concessions/check");
    expect(JSON.parse(posts[0][1].body)).toEqual({ bookingId: 1, placeBenefitId: 77, outcome: "seen", remember: "twelve" });
  });
});

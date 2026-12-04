// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";
import { shortDate } from "../../src/lib/region";

/**
 * The board is where a customer books: a start and a length, picked on the
 * grid or in the form, within what the court's rules offer, priced by the
 * server before anything is booked. A board that lets you pick what the
 * server will refuse wastes the attempt and reads as a bug.
 */

const COURT = {
  id: 1,
  venueId: 1,
  name: "Badminton Court 1",
  sport: "badminton" as const,
  offPeakRate: 15,
  peakRate: 25,
  capacity: 1,
};

const SHARED = { ...COURT, id: 2, name: "Gym Floor", sport: "gym" as const, capacity: 20 };

/** On the hour, an hour to four, an hour first: the platform's own rules. */
const HOURLY = {
  startEvery: 60,
  startOffset: 0,
  startTimes: null,
  lengthStep: 60,
  minLength: 60,
  maxLength: 240,
  lengths: null,
  defaultLength: 60,
  noticeMinutes: 0,
};

function slots(hours: number[], free = true, extra: Record<string, unknown> = {}) {
  return hours.map((hour) => ({
    minute: hour * 60,
    hour,
    available: free,
    rate: hour >= 18 ? 25 : 15,
    booked: 0,
    capacity: 1,
    blocked: false,
    className: null,
    ...extra,
  }));
}

/** The court open 08:00 to 13:00: starts each hour, as long as the day and four hours allow. */
const HOURS = [8, 9, 10, 11, 12];
const CLOSE = 13 * 60;
const starts = (hours: number[], policy = HOURLY) =>
  hours.map((h) => ({ minute: h * 60, maxLength: Math.min(policy.maxLength, CLOSE - h * 60) }));

const row = (extra: Record<string, unknown> = {}) => ({
  court: COURT,
  grid: 60,
  unit: 1,
  policy: HOURLY,
  slots: slots(HOURS),
  starts: starts(HOURS),
  ...extra,
});

// Days still ahead, so no hour on the board has already passed.
const DAY = addDays(todayISO(), 1);
const NEXT_DAY = addDays(todayISO(), 2);

function reply(availability: unknown[], extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    json: async () => ({ availability, closure: null, memberRates: false, ...extra }),
  };
}

/** The server's quote: 15 an hour, to the minute. */
function quote(url: string) {
  const q = new URL(url, "http://localhost").searchParams;
  const minutes = Number(q.get("end")) - Number(q.get("start"));
  const total = Math.round(15 * minutes) / 60;
  return { ok: true, json: async () => ({ total, court: total, fees: 0, billedMinutes: minutes, allowed: true, others: [] }) };
}

let fetchMock: ReturnType<typeof vi.fn>;
let availability: unknown[] = [row()];
let extra: Record<string, unknown> = {};

beforeEach(() => {
  availability = [row()];
  extra = {};
  fetchMock = vi.fn(async (url: string) => {
    if (String(url).includes("/api/availability")) return reply(availability, extra);
    if (String(url).includes("/api/quote")) return quote(String(url));
    if (String(url).includes("/api/auth/me")) return { ok: true, json: async () => ({ user: null }) };
    return { ok: true, json: async () => ({}) };
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

function board(initial?: Record<string, unknown>, locale: "en" | "ms" = "en") {
  return render(
    <LanguageProvider locale={locale}>
      <BookingBoard venueId={1} sports={["badminton"]} dates={[DAY, NEXT_DAY]} initial={initial} />
    </LanguageProvider>
  );
}

/** Let the form ask the server for its price. */
const priced = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));
const cells = () => within(screen.getByRole("table")).getAllByRole("button");
const tap = (i: number) => act(async () => cells()[i].click());

describe("choosing a time", () => {
  it("shows a price on every free hour", async () => {
    await act(async () => void board());
    expect(cells().map((b) => b.textContent)).toEqual(["15", "15", "15", "15", "15"]);
  });

  it("says Book, never a price of nothing, until the server has priced the time", async () => {
    await act(async () => void board());
    await tap(0);
    const book = screen.getByRole("button", { name: /^Book( ·|$)/ });
    expect(book.textContent).toBe("Book");
    expect((book as HTMLButtonElement).disabled).toBe(true);
    await priced();
    expect(book.textContent).toMatch(/^Book · RM15/);
  });

  it("picks the court's usual length from the time tapped, priced by the server", async () => {
    await act(async () => void board());
    await tap(0);
    await priced();
    expect(screen.getByRole("button", { name: /Book · RM15/ })).toBeTruthy();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/quote?courtId=1") && String(u).includes("start=480&end=540"))).toBe(true);
  });

  it("stretches to a later cell tapped, through the time between", async () => {
    await act(async () => void board());
    await tap(0);
    await tap(2);
    await priced();
    // 08:00 to 11:00.
    expect(screen.getByRole("button", { name: /Book · RM45/ })).toBeTruthy();
  });

  it("stretches no further than a booking may run", async () => {
    await act(async () => void board());
    await tap(0);
    await tap(4);
    await priced();
    // Four hours from 08:00, not five.
    expect(screen.getByRole("button", { name: /Book · RM60/ })).toBeTruthy();
  });

  it("tells the times picked by more than colour: pressed, ticked and ringed (ADR 0081)", async () => {
    await act(async () => void board());
    expect(cells().map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "false", "false"]);
    await tap(0);
    await tap(2);
    expect(cells().map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "true", "true", "false", "false"]);
    const picked = cells()[0];
    expect(picked.className).toMatch(/\bbg-accent\b/);
    expect(picked.className).toMatch(/\bring-2\b/);
    // The tick is a picture beside the price, not read out: aria-pressed says it.
    const tick = picked.querySelector('[aria-hidden="true"], [aria-hidden=""]');
    expect(tick?.textContent).toBe("✓");
    expect(cells()[3].className).not.toMatch(/\bbg-accent\b/);
  });

  it("lets the booking go on a tap inside it", async () => {
    await act(async () => void board());
    await tap(0);
    await tap(1);
    await tap(1);
    expect(screen.queryByRole("button", { name: /Book · RM/ })).toBeNull();
  });

  it("offers the court's starts and lengths in the form, and sends exactly them", async () => {
    await act(async () => void board());
    await tap(1);
    await priced();
    const start = screen.getByLabelText(/Start/) as HTMLSelectElement;
    const length = screen.getByLabelText(/Length/) as HTMLSelectElement;
    expect([...start.options].map((o) => o.value)).toEqual(["480", "540", "600", "660", "720"]);
    // From 09:00, up to the four hours left before closing.
    expect([...length.options].map((o) => o.value)).toEqual(["60", "120", "180", "240"]);
    await act(async () => void fireEvent.change(length, { target: { value: "120" } }));
    await priced();
    expect(screen.getByRole("button", { name: /Book · RM30/ })).toBeTruthy();
  });

  it("takes a minute a court starts at, where the court starts every few minutes", async () => {
    const fine = { ...HOURLY, startEvery: 5, lengthStep: 5, minLength: 30, defaultLength: 75 };
    availability = [
      row({
        policy: fine,
        grid: 15,
        slots: slots(HOURS),
        starts: Array.from({ length: 48 }, (_, i) => ({ minute: 480 + i * 5, maxLength: Math.min(240, CLOSE - 480 - i * 5) })),
      }),
    ];
    await act(async () => void board({ courtId: 1, start: 8 * 60 + 5, minutes: 75 }));
    await priced();
    // 08:05 to 09:20, 75 minutes at 15 an hour.
    expect(screen.getByRole("button", { name: /Book · RM18\.75/ })).toBeTruthy();
  });
});

describe("times that cannot be booked", () => {
  it("offers the waitlist on a taken hour rather than nothing", async () => {
    availability = [row({ slots: [...slots([8], false), ...slots([9, 10, 11, 12])], starts: starts([9, 10, 11, 12]) })];
    await act(async () => void board());
    const taken = cells()[0];
    expect(taken.textContent).toBe("+");
    // Hatched, so it differs from a free hour in pattern as well as colour.
    expect(taken.className).toMatch(/\bbg-hatch\b/);
    expect(taken.hasAttribute("disabled")).toBe(false);
    await tap(0);
    expect(screen.getByRole("button", { name: /Join waitlist/ })).toBeTruthy();
  });

  it("refuses an hour reserved for a class, because no cancellation frees it", async () => {
    availability = [row({ slots: [...slots([8], false, { className: "Yoga Flow" }), ...slots([9, 10, 11, 12])], starts: starts([9, 10, 11, 12]) })];
    await act(async () => void board());
    const reserved = cells()[0];
    expect(reserved.hasAttribute("disabled")).toBe(true);
    expect(reserved.getAttribute("title")).toContain("Yoga Flow");
  });

  it("marks an hour held for part of it, and books from where it is free", async () => {
    // Held until 09:20 (a booking to the minute, or a buffer): the 09:00 cell is partly free.
    availability = [
      row({
        slots: [...slots([8], false), ...slots([9], false, { partly: true }), ...slots([10, 11, 12])],
        starts: [{ minute: 9 * 60 + 30, maxLength: 210 }, ...starts([10, 11, 12])],
      }),
    ];
    await act(async () => void board());
    expect(cells()[1].textContent).toBe("½");
    await tap(1);
    await priced();
    expect((screen.getByLabelText(/Start/) as HTMLSelectElement).value).toBe(String(9 * 60 + 30));
  });
});

describe("a shared facility", () => {
  it("counts places left rather than showing a price", async () => {
    availability = [row({ court: SHARED, slots: slots([8], true, { capacity: 20, booked: 12 }), starts: starts([8]) })];
    await act(async () => void board());
    expect(cells()[0].textContent).toBe("8");
    expect(cells()[0].getAttribute("title")).toContain("8 of 20 places left");
  });
});

describe("kinds of kit", () => {
  it("adds another kind at the same time, with how many of it, priced and sent as such; not a whole court", async () => {
    const SINGLES = { ...COURT, id: 11, name: "Single kayaks", sport: "kayak" as const, capacity: 6 };
    const DOUBLES = { ...COURT, id: 12, name: "Double kayaks", sport: "kayak" as const, capacity: 3 };
    const shared = (court: { capacity: number }) => row({ court, slots: slots(HOURS, true, { capacity: court.capacity, booked: 0 }) });
    availability = [shared(SINGLES), shared(DOUBLES), row()];
    const posts: Record<string, unknown>[] = [];
    const fallback = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
    fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
      if (String(url).includes("/api/bookings") && init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return { ok: false, status: 409, json: async () => ({ error: "Stop here." }) };
      }
      return fallback(url);
    });
    await act(async () => void board());
    // The first row is "any court"; the singles' first hour follows it.
    await tap(HOURS.length);
    await priced();
    expect(screen.getByText("Add other kinds at the same time")).toBeTruthy();
    // The doubles are offered beside the singles; the whole court is not (in the form: the grid's cells are named by their row too).
    const form = within(screen.getByTestId("booking-form"));
    expect(form.queryByLabelText(/Badminton Court 1/)).toBeNull();
    await act(async () => void fireEvent.click(form.getByLabelText(/Double kayaks/)));
    const count = screen.getByTestId("more-count-12") as HTMLInputElement;
    expect(count.max).toBe("3");
    await act(async () => void fireEvent.change(count, { target: { value: "2" } }));
    await priced();
    expect(fetchMock.mock.calls.map((c) => String(c[0])).some((u) => u.includes("also=12:2"))).toBe(true);
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Paddler" } }));
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: "0123456789" } }));
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: /^Book/ }).closest("form")!));
    expect(posts[0]).toMatchObject({ courtId: 11, moreCourts: [{ courtId: 12, places: 2 }] });
  });
});

describe("a deposit for each item hired", () => {
  it("says the deposit is for each one on the board, and what it comes to for the number chosen in the form", async () => {
    const KAYAKS = { ...COURT, id: 41, name: "Single kayaks", sport: "kayak" as const, capacity: 6, deposit: 50 };
    availability = [row({ court: KAYAKS, slots: slots(HOURS, true, { capacity: 6, booked: 0 }) })];
    await act(async () => void board());
    expect(screen.getByText(/RM50 deposit each/)).toBeTruthy();
    await tap(0);
    await priced();
    // One: the deposit as it always read.
    expect(screen.getByText(/Plus an RM50 deposit at the counter/)).toBeTruthy();
    await act(async () => void fireEvent.change(screen.getByLabelText(/^How many/), { target: { value: "2" } }));
    expect(screen.getByText("Plus a RM50 deposit for each one hired (RM100 for 2) at the counter, back in your hand when the kit is.")).toBeTruthy();
  });

  it("confirms the deposit for each one and what it comes to for the booking", async () => {
    const KAYAKS = { ...COURT, id: 43, name: "Single kayaks", sport: "kayak" as const, capacity: 6, deposit: 50 };
    availability = [row({ court: KAYAKS, slots: slots(HOURS, true, { capacity: 6, booked: 0 }) })];
    const booking = { id: 10, code: "MS-KAY2", courtId: 43, date: DAY, startHour: 8, endHour: 9, startMin: 480, endMin: 540, name: "Paddler", phone: "0123456789", totalPrice: 30, paymentStatus: "paid", status: "confirmed", players: 2 };
    const fallback = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (String(url).includes("/api/bookings") && init?.method === "POST")
        return { ok: true, status: 201, json: async () => ({ booking, bookings: [booking], skipped: [], seriesCode: null, court: KAYAKS, venue: { name: "Lake", area: "PJ" } }) };
      return fallback(url);
    });
    await act(async () => void board());
    await tap(0);
    await priced();
    await act(async () => void fireEvent.change(screen.getByLabelText(/^How many/), { target: { value: "2" } }));
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Paddler" } }));
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: "0123456789" } }));
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: /^Book/ }).closest("form")!));
    expect(await screen.findByText("RM50 each (RM100 for 2), returned with the kit")).toBeTruthy();
  });

  it("keeps one deposit on a resource hired whole, whatever the number", async () => {
    const ROOM = { ...COURT, id: 42, name: "Party boat", sport: "kayak" as const, capacity: 6, deposit: 80, flatRate: true };
    availability = [row({ court: ROOM, slots: slots(HOURS, true, { capacity: 6, booked: 0 }) })];
    await act(async () => void board());
    expect(screen.queryByText(/deposit each/)).toBeNull();
    expect(screen.getByText(/RM80 deposit/)).toBeTruthy();
  });
});

describe("kinds of kit under one heading", () => {
  it("shows the heading with its kinds beneath it, together, and offers the other kinds first", async () => {
    const SINGLES = { ...COURT, id: 21, name: "Single kayak", sport: "kayak" as const, capacity: 6, heading: "Kayaks" };
    const DOUBLES = { ...COURT, id: 22, name: "Double kayak", sport: "kayak" as const, capacity: 3, heading: "Kayaks" };
    const BOARDS = { ...COURT, id: 23, name: "Paddleboards", sport: "kayak" as const, capacity: 4 };
    const shared = (court: { capacity: number }) => row({ court, slots: slots(HOURS, true, { capacity: court.capacity, booked: 0 }) });
    // As the server lists them, by id: a kind of something else between the two kayaks.
    availability = [shared(SINGLES), shared(BOARDS), shared(DOUBLES)];
    await act(async () => void board());
    const table = screen.getByRole("table");
    const names = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((r) => r.textContent ?? "");
    // The heading, then each kind under it, then what is not under it.
    const at = (text: string) => names.findIndex((n) => n.startsWith(text));
    expect(names.some((n) => n === "Kayaks")).toBe(true);
    expect(at("Kayaks")).toBeLessThan(at("Single kayak"));
    expect(at("Single kayak") + 1).toBe(at("Double kayak"));
    expect(at("Double kayak")).toBeLessThan(at("Paddleboards"));
    expect(screen.getByTestId("heading-21").textContent).toBe("Kayaks");
    // Picking the singles' first hour (after "any court"), the doubles come first among the others, by the heading.
    await tap(HOURS.length);
    await priced();
    expect(screen.getByText("Kayaks · Single kayak")).toBeTruthy();
    expect(screen.getByText("Add other kinds of Kayaks at the same time")).toBeTruthy();
    const offered = screen.getAllByRole("checkbox").map((b) => b.closest("label")?.textContent ?? "");
    expect(offered.findIndex((l) => l.startsWith("Double kayak"))).toBeLessThan(offered.findIndex((l) => l.startsWith("Paddleboards")));
  });

  it("arriving from search, marks the heading searched for and says what each kind's rules ask first", async () => {
    const SINGLES = { ...COURT, id: 31, name: "Single kayak", sport: "kayak" as const, capacity: 6, heading: "Kayaks" };
    const DOUBLES = { ...COURT, id: 32, name: "Double kayak", sport: "kayak" as const, capacity: 3, heading: "Kayaks" };
    const BOARDS = { ...COURT, id: 33, name: "Paddleboards", sport: "kayak" as const, capacity: 4, heading: "Boards" };
    const shared = (court: { capacity: number }, policy = HOURLY) => row({ court, policy, slots: slots(HOURS, true, { capacity: court.capacity, booked: 0 }) });
    availability = [shared(SINGLES), shared(DOUBLES, { ...HOURLY, needs: "signOff" } as typeof HOURLY), shared(BOARDS)];
    await act(async () => void board({ sport: "badminton", date: DAY, start: 9 * 60, minutes: 60, heading: "kayaks" }));
    expect(screen.getByTestId("heading-31").getAttribute("data-focus")).toBe("true");
    expect(screen.getByTestId("heading-33").getAttribute("data-focus")).toBeNull();
    const needs = screen.getByRole("table").querySelectorAll("[data-needs]");
    expect([...needs].map((n) => n.textContent)).toEqual(["needs the venue's sign-off"]);
  });
});

describe("a built-in concession", () => {
  it("reads in the customer's language; one the venue typed reads as typed", async () => {
    extra = {
      concessions: [
        { id: 1, name: "Student", percent: 20, proof: "your student card", sport: null, offPeakOnly: false, preset: "student" },
        { id: 2, name: "Warga emas 65+", percent: 30, proof: "your IC", sport: null, offPeakOnly: false, preset: null },
      ],
    };
    await act(async () => void board(undefined, "ms"));
    await tap(0);
    await priced();
    const options = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(options.some((o) => o.includes("Pelajar"))).toBe(true);
    expect(options.some((o) => o.includes("Student"))).toBe(false);
    expect(options.some((o) => o.includes("Warga emas 65+"))).toBe(true);
  });
});

describe("the day the venue is shut", () => {
  it("says so instead of showing an empty grid", async () => {
    availability = [row({ slots: slots(HOURS, false), starts: [] })];
    extra = { closure: { date: DAY, reason: "Public holiday" } };
    await act(async () => void board());
    // The day with its weekday, as every customer date is written (audit R8 X2-16).
    expect(screen.getByText(new RegExp(`Closed on ${shortDate(DAY, "en", true)}`))).toBeTruthy();
    expect(screen.getByText("Public holiday")).toBeTruthy();
  });
});

describe("member prices", () => {
  it("tells a member the rates they are looking at are theirs", async () => {
    extra = { memberRates: true };
    await act(async () => void board());
    expect(screen.getByText(/You are a member here/)).toBeTruthy();
  });
});

describe("a manager", () => {
  it("may book outside the court's rules, and says so", async () => {
    extra = { mayOverride: true };
    await act(async () => void board());
    await tap(0);
    await priced();
    const box = screen.getByLabelText(/Book outside this court's rules/) as HTMLInputElement;
    await act(async () => void fireEvent.click(box));
    // Any minute and any length, typed.
    expect((screen.getByLabelText(/Start/) as HTMLInputElement).type).toBe("time");
    expect((screen.getByLabelText(/Length/) as HTMLInputElement).type).toBe("number");
  });
});

describe("in Bahasa Malaysia", () => {
  it("labels the grid and the form in Malay", async () => {
    await act(async () => void board(undefined, "ms"));
    expect(screen.getByText("Gelanggang")).toBeTruthy();
    await tap(0);
    await priced();
    expect(screen.getByRole("button", { name: /Tempah · RM15/ })).toBeTruthy();
  });
});

describe("when the booking cannot be finished because so many are booking at once", () => {
  it("says so, books nothing, and leaves the same time ready to try again", async () => {
    const BUSY = "So many people are booking right now that this could not be finished. Nothing was booked or charged: please try again.";
    const posts: unknown[] = [];
    const fallback = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
    fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
      if (String(url).includes("/api/bookings") && init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return { ok: false, status: 503, json: async () => ({ error: BUSY, code: "BUSY" }) };
      }
      return fallback(url);
    });
    await act(async () => void board());
    await tap(0);
    await priced();
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Busy Booker" } }));
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: "0123456789" } }));
    const book = () => screen.getByRole("button", { name: /Book · RM15/ });
    await act(async () => void fireEvent.submit(book().closest("form")!));
    expect(posts).toHaveLength(1);

    // Told plainly, and not shown a confirmation.
    expect(screen.getByRole("alert").textContent).toBe(BUSY);
    expect(screen.queryByRole("dialog")).toBeNull();
    // The same time is still chosen, and the button works again: a second try is a second request.
    expect((book() as HTMLButtonElement).disabled).toBe(false);
    await act(async () => void fireEvent.submit(book().closest("form")!));
    expect(posts).toHaveLength(2);
    expect(posts[1]).toEqual(posts[0]);
  });
});

describe("the confirmation, for somebody else", () => {
  it("says whom the booking is for, as the server named them", async () => {
    const booking = {
      id: 9,
      code: "MS-FOR1",
      courtId: 1,
      date: DAY,
      startHour: 8,
      endHour: 9,
      startMin: 480,
      endMin: 540,
      name: "Mum",
      phone: "0123456789",
      totalPrice: 15,
      paymentStatus: "paid",
      status: "confirmed",
      participantName: "Alya, Bilal",
    };
    const fallback = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (String(url).includes("/api/bookings") && init?.method === "POST")
        return {
          ok: true,
          status: 201,
          json: async () => ({ booking, bookings: [booking], skipped: [], seriesCode: null, court: COURT, venue: { name: "Hall", area: "PJ" } }),
        };
      return fallback(url);
    });
    await act(async () => void board());
    await tap(0);
    await priced();
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Mum" } }));
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: "0123456789" } }));
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: /^Book/ }).closest("form")!));
    expect(await screen.findByText("For Alya, Bilal")).toBeTruthy();
  });
});

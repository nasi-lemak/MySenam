// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const detours: { code?: string; next?: string }[] = [];
vi.mock("../../src/lib/phone-detour", () => ({
  accountDetour: (body: { code?: string } | null, next?: string) => {
    if (body?.code !== "PHONE_NEEDED") return false;
    detours.push({ code: body.code, next });
    return true;
  },
}));

import BookingBoard from "../../src/components/BookingBoard";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";
import { choiceOnly, choiceSearch } from "../../src/lib/booking-address";

/**
 * What used to make a customer start again or hunt for things (booking.md):
 * the choice kept in the address, a sign-in offered for credit and passes and
 * coming back to the same choice, Book in reach on a phone, the booking and
 * the waiting lists one link away, every week of a weekly booking in the
 * calendar file, and a failed load that can be tried again.
 */

const COURT = { id: 1, venueId: 1, name: "Badminton Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
const COURT2 = { ...COURT, id: 2, name: "Badminton Court 2" };
const HOURLY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 240, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const DAY = addDays(todayISO(), 2);
const NEXT_DAY = addDays(todayISO(), 3);
const slot = (hour: number, available: boolean) => ({ minute: hour * 60, hour, available, rate: 15, booked: available ? 0 : 1, capacity: 1, blocked: false, className: null });
const row = (court = COURT) => ({
  court,
  grid: 60,
  unit: 1,
  policy: HOURLY,
  // 10:00 and 11:00 free; 12:00 taken by somebody, to queue for.
  slots: [slot(10, true), slot(11, true), slot(12, false)],
  starts: [
    { minute: 600, maxLength: 120 },
    { minute: 660, maxLength: 60 },
  ],
});

const booked = (code: string, date: string) => ({
  id: Number(code.slice(-1)),
  code,
  courtId: 1,
  date,
  startMin: 600,
  endMin: 660,
  startHour: 10,
  endHour: 11,
  totalPrice: 15,
  paymentStatus: "paid",
  phone: "0123456789",
  players: 1,
});

let user: unknown;
let availability: unknown[];
let availabilityFails: number;
let bookingAnswer: { status: number; body: unknown };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.history.replaceState(null, "", "/venue/1?near=3.1,101.6");
  detours.length = 0;
  user = null;
  availability = [row()];
  availabilityFails = 0;
  bookingAnswer = {
    status: 201,
    body: {
      booking: booked("MS-AAAAA1", DAY),
      bookings: [booked("MS-AAAAA1", DAY)],
      skipped: [],
      seriesCode: null,
      court: COURT,
      venue: { name: "Friction Hall", area: "Cheras" },
      link: "/my-booking?code=MS-AAAAA1&t=abc.def",
    },
  };
  fetchMock = vi.fn(async (url: string, init?: { method?: string }) => {
    const u = String(url);
    const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
    if (u.includes("/api/availability")) {
      if (availabilityFails > 0) {
        availabilityFails--;
        return answer(500, { error: "Database is having a moment." });
      }
      return answer(200, { availability, closure: null, memberRates: false });
    }
    if (u.includes("/api/quote")) return answer(200, { total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] });
    if (u.includes("/api/auth/me")) return answer(200, { user });
    if (u.includes("/api/bookings") && init?.method === "POST") return answer(bookingAnswer.status, bookingAnswer.body);
    if (u.includes("/api/waitlist") && init?.method === "POST") return answer(201, { position: 1, leaveToken: "0123abcd" });
    if (u.includes("/api/my/")) return answer(200, { people: [], accounts: [], passes: [], balance: 0 });
    return answer(404, {});
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

const settle = (ms = 260) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

async function board(initial?: Record<string, unknown>) {
  render(
    <LanguageProvider locale="en">
      <BookingBoard venueId={1} venueName="Friction Hall" sports={["badminton", "tennis"]} dates={[DAY, NEXT_DAY]} initial={initial} />
    </LanguageProvider>
  );
  await settle(0);
}

const cells = () => within(screen.getByRole("table")).getAllByRole("button");

async function openForm(cell = 0) {
  await board();
  await act(async () => cells()[cell].click());
  await settle();
  return screen.getByRole("form", { name: "Your booking" });
}

async function fillAndBook(form: HTMLElement) {
  fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Siti Test" } });
  fireEvent.change(within(form).getByLabelText("Phone"), { target: { value: "0123456789" } });
  await act(async () => void fireEvent.submit(form));
  await settle(0);
}

const query = () => new URLSearchParams(window.location.search);

describe("the choice kept in the address", () => {
  it("is left alone until something is chosen", async () => {
    await board();
    expect(window.location.search).toBe("?near=3.1,101.6");
  });

  it("writes the sport, day, court, start and length as they are picked, keeping the rest, without a new history entry", async () => {
    const before = window.history.length;
    await openForm(0);
    expect(window.location.pathname).toBe("/venue/1");
    expect(Object.fromEntries(query())).toEqual({ near: "3.1,101.6", sport: "badminton", date: DAY, court: "1", start: "600", minutes: "60" });
    // A longer time picked in the form.
    fireEvent.change(screen.getByLabelText("Length"), { target: { value: "120" } });
    await settle(0);
    expect(query().get("minutes")).toBe("120");
    // Closed: the time goes from the address, the day stays.
    await act(async () => screen.getByRole("button", { name: "Close, and choose another time" }).click());
    expect(query().get("court")).toBeNull();
    expect(query().get("start")).toBeNull();
    expect(query().get("date")).toBe(DAY);
    expect(window.history.length).toBe(before);
  });

  it("follows a change of day and sport", async () => {
    await board();
    await act(async () => screen.getByRole("button", { name: /Tennis/ }).click());
    await settle(0);
    expect(query().get("sport")).toBe("tennis");
    expect(query().get("date")).toBe(DAY);
  });

  it("writes the Any court row as court=any, and opens it again from there", async () => {
    availability = [row(), row(COURT2)];
    await board();
    // The first cell of the Any court row.
    await act(async () => cells()[0].click());
    await settle();
    expect(query().get("court")).toBe("any");
    expect(query().get("start")).toBe("600");
    // As the page reads it back (app/venue/[id]/page.tsx): the Any court row, picked again.
    document.body.innerHTML = "";
    await board({ sport: "badminton", date: DAY, courtId: -1, start: 600, minutes: 60 });
    await settle();
    const form = screen.getByRole("form", { name: "Your booking" });
    expect(within(form).getByText("Any court")).toBeTruthy();
  });

  it("starts a weekly booking at the weeks a weekly game carried on asks for, never more than the venue allows", async () => {
    // A weekly booking is an account's (SERIES_NEEDS_ACCOUNT), as is the weekly game that asks for it: signed in.
    user = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    await board({ sport: "badminton", date: DAY, courtId: 1, start: 600, minutes: 60, weeks: 6 });
    await settle();
    const repeat = within(screen.getByRole("form", { name: "Your booking" })).getByLabelText("Repeat") as HTMLSelectElement;
    expect(repeat.value).toBe("6");
    cleanup();
    // Twelve asked, eight the most here: eight.
    await board({ sport: "badminton", date: DAY, courtId: 1, start: 600, minutes: 60, weeks: 12 });
    await settle();
    expect((within(screen.getByRole("form", { name: "Your booking" })).getByLabelText("Repeat") as HTMLSelectElement).value).toBe("8");
  });

  it("an account detour (a phone still to give) comes back to this very choice", async () => {
    bookingAnswer = { status: 400, body: { error: "Add your phone number first.", code: "PHONE_NEEDED" } };
    const form = await openForm(1);
    await fillAndBook(form);
    expect(detours).toHaveLength(1);
    const next = new URL(detours[0].next!, "http://x");
    expect(next.pathname).toBe("/venue/1");
    expect(Object.fromEntries(next.searchParams)).toEqual({ near: "3.1,101.6", sport: "badminton", date: DAY, court: "1", start: "660", minutes: "60" });
  });
});

describe("signing in from the booking form", () => {
  it("is offered to somebody signed out, for their credit or passes, back to this choice", async () => {
    const form = await openForm(0);
    const link = within(form).getByRole("link", { name: "Sign in to use your credit or passes" });
    const next = new URL(link.getAttribute("href")!, "http://x");
    expect(next.pathname).toBe("/login");
    expect(next.searchParams.get("next")).toBe(`/venue/1?near=3.1%2C101.6&sport=badminton&date=${DAY}&court=1&start=600&minutes=60`);
  });

  it("is not offered to somebody signed in", async () => {
    user = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    const form = await openForm(0);
    expect(within(form).queryByRole("link", { name: "Sign in to use your credit or passes" })).toBeNull();
  });
});

describe("the Book button on a phone", () => {
  it("sits in a footer kept at the foot of the sheet, with the total, and there is only one", async () => {
    const form = await openForm(0);
    const footer = within(form).getByTestId("booking-footer");
    for (const c of ["sticky", "bottom-0", "sm:static"]) expect(footer.className.split(" ")).toContain(c);
    expect(within(form).getAllByRole("button", { name: /^Book · / })).toHaveLength(1);
    const book = within(footer).getByRole("button", { name: /^Book · RM15/ });
    expect(book.className).toContain("bg-accent");
    expect(book.className).toContain("text-on-accent");
    expect(within(footer).getByTestId("booking-footer-total").textContent).toContain("RM15");
  });
});

describe("the confirmation", () => {
  it("links to the booking itself, by its own link", async () => {
    const form = await openForm(0);
    await fillAndBook(form);
    const dialog = screen.getByRole("dialog", { name: "Booking confirmed!" });
    expect(within(dialog).getByRole("link", { name: "View my booking" }).getAttribute("href")).toBe("/my-booking?code=MS-AAAAA1&t=abc.def");
  });

  it("signed in, offers finding players or inviting a group for the court just booked (lib/roll-call.ts)", async () => {
    user = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    const form = await openForm(0);
    await act(async () => void fireEvent.submit(form));
    await settle(0);
    const dialog = screen.getByRole("dialog", { name: "Booking confirmed!" });
    expect(within(dialog).getByRole("link", { name: /Find players or invite your group/ }).getAttribute("href")).toBe("/games/host?booking=MS-AAAAA1");
  });

  it("booked to host a game (/games' Book a court to host, ?host=1), leads straight on to hosting it (docs/features/matchmaking.md#hosting-where-it-starts-and-what-it-costs)", async () => {
    window.history.replaceState(null, "", "/venue/1?sport=badminton&host=1");
    user = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    try {
      const form = await openForm(0);
      await act(async () => void fireEvent.submit(form));
      await settle(0);
      const link = within(screen.getByRole("dialog", { name: "Booking confirmed!" })).getByTestId("find-players");
      expect(link.getAttribute("href")).toBe("/games/host?booking=MS-AAAAA1");
      expect(link.textContent).toContain("Open this booking to players");
      expect(link.className).toContain("min-h-11");
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("shares where to go: the venue's address in the WhatsApp message and the calendar, and directions to it", async () => {
    bookingAnswer = {
      status: 201,
      body: { ...(bookingAnswer.body as object), venue: { name: "Friction Hall", area: "Cheras", address: "1 Jalan Friction, Cheras", lat: 3.1, lng: 101.7 } },
    };
    const form = await openForm(0);
    await fillAndBook(form);
    const share = within(screen.getByTestId("booking-done-share"));
    const text = new URL(share.getByRole("link", { name: /Share/ }).getAttribute("href")!).searchParams.get("text")!;
    expect(text).toContain("📍 1 Jalan Friction, Cheras");
    expect(new URL(share.getByRole("link", { name: /Google Calendar/ }).getAttribute("href")!).searchParams.get("location")).toBe("1 Jalan Friction, Cheras");
    expect(share.getByRole("link", { name: /Directions/ }).getAttribute("href")).toBe("https://www.google.com/maps/dir/?api=1&destination=3.1,101.7");
  });

  it("copies the booking's code, and the message WhatsApp would send, for any other app", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    try {
      const form = await openForm(0);
      await fillAndBook(form);
      const dialog = within(screen.getByRole("dialog", { name: "Booking confirmed!" }));
      await act(async () => void fireEvent.click(dialog.getByRole("button", { name: "Copy code" })));
      expect(writeText).toHaveBeenLastCalledWith("MS-AAAAA1");
      expect(dialog.getByTestId("booking-done-copy-code").textContent).toContain("Copied");
      const share = within(screen.getByTestId("booking-done-share"));
      await act(async () => void fireEvent.click(share.getByRole("button", { name: /Copy message/ })));
      const sent = new URL(share.getByRole("link", { name: /Share/ }).getAttribute("href")!).searchParams.get("text");
      expect(writeText).toHaveBeenLastCalledWith(sent);
      // What the share already says, never the link that manages the booking.
      expect(sent).toContain("MS-AAAAA1");
      expect(sent).not.toContain("abc.def");
    } finally {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    }
  });

  it("signed out, does not: a guest's booking is not on an account to open as a game", async () => {
    const form = await openForm(0);
    await fillAndBook(form);
    expect(within(screen.getByRole("dialog", { name: "Booking confirmed!" })).queryByTestId("find-players")).toBeNull();
  });

  it("says in plain words what the code and number do, and what only the link does (B309)", async () => {
    const form = await openForm(0);
    await fillAndBook(form);
    const text = screen.getByRole("dialog", { name: "Booking confirmed!" }).textContent ?? "";
    expect(text).toContain("Your code and phone number look the booking up, but cannot change or cancel it: only its link can.");
    expect(text).not.toContain("alone only find it");
  });

  it("signed out, suggests an account, filled in from this phone (B309)", async () => {
    const form = await openForm(0);
    await fillAndBook(form);
    const offer = within(screen.getByRole("dialog", { name: "Booking confirmed!" })).getByTestId("done-make-account");
    expect(offer.textContent).toContain("your name and number are filled in");
    expect(within(offer).getByRole("link", { name: "Create an account" }).getAttribute("href")).toBe("/login?mode=register&next=%2Fmy-booking");
  });

  it("signed in, does not suggest an account (B309)", async () => {
    user = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    const form = await openForm(0);
    await act(async () => void fireEvent.submit(form));
    await settle(0);
    expect(within(screen.getByRole("dialog", { name: "Booking confirmed!" })).queryByTestId("done-make-account")).toBeNull();
  });

  it("signed in, a weekly booking that carries on a weekly game asks to carry it on, in one tap (B301)", async () => {
    user = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    const weeks = [booked("MS-AAAAA1", DAY), booked("MS-AAAAA2", addDays(DAY, 7))];
    bookingAnswer = { status: 201, body: { ...(bookingAnswer.body as object), booking: weeks[0], bookings: weeks, seriesCode: "SR-WEEKLY" } };
    const base = fetchMock.getMockImplementation() as (url: string, init?: { method?: string }) => Promise<unknown>;
    const posted: unknown[] = [];
    fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
      const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
      if (url === "/api/games/series?carryInto=SR-WEEKLY")
        return answer(200, { carry: { seriesId: 12, bookingCode: "MS-AAAAA1", title: "Tuesday smash", groupName: null } });
      if (url === "/api/games/series/12" && init?.method === "POST") {
        posted.push(JSON.parse(init.body ?? "null"));
        return answer(200, { series: { id: 12 }, skipped: [] });
      }
      return base(url, init);
    });
    const form = await openForm(0);
    await act(async () => void fireEvent.submit(form));
    await settle(0);
    const carry = within(screen.getByTestId("carry-on-weekly"));
    expect(carry.getByText("Carry on your weekly game, Tuesday smash?")).toBeTruthy();
    await act(async () => void fireEvent.click(carry.getByRole("button", { name: "Carry it on" })));
    await settle(0);
    expect(posted).toEqual([{ action: "carryOn", bookingCode: "MS-AAAAA1" }]);
    expect(carry.getByRole("status").textContent).toBe("Carried on: each new date has its game, with the same settings and group.");
  });

  it("asks nothing about a weekly game where the weekly booking carries none on", async () => {
    user = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    const weeks = [booked("MS-AAAAA1", DAY), booked("MS-AAAAA2", addDays(DAY, 7))];
    bookingAnswer = { status: 201, body: { ...(bookingAnswer.body as object), booking: weeks[0], bookings: weeks, seriesCode: "SR-WEEKLY" } };
    const form = await openForm(0);
    await act(async () => void fireEvent.submit(form));
    await settle(0);
    // Asked, and the answer was none (here a 404): nothing shown, and the booking's own way to find players stays.
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("carryInto"))).toBe(true);
    expect(screen.queryByTestId("carry-on-weekly")).toBeNull();
    expect(screen.getByTestId("find-players")).toBeTruthy();
  });

  it("asks a guest's weekly booking nothing about weekly games", async () => {
    const weeks = [booked("MS-AAAAA1", DAY), booked("MS-AAAAA2", addDays(DAY, 7))];
    bookingAnswer = { status: 201, body: { ...(bookingAnswer.body as object), booking: weeks[0], bookings: weeks, seriesCode: "SR-WEEKLY" } };
    const form = await openForm(0);
    await fillAndBook(form);
    expect(screen.queryByTestId("carry-on-weekly")).toBeNull();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("carryInto"))).toBe(false);
  });

  it("puts every week of a weekly booking in the calendar file", async () => {
    const weeks = [booked("MS-AAAAA1", DAY), booked("MS-AAAAA2", addDays(DAY, 7)), booked("MS-AAAAA3", addDays(DAY, 14))];
    bookingAnswer = {
      status: 201,
      body: { ...(bookingAnswer.body as object), booking: weeks[0], bookings: weeks, seriesCode: "SR-WEEKLY" },
    };
    const form = await openForm(0);
    await fillAndBook(form);
    const dialog = screen.getByRole("dialog");
    const blobs: Blob[] = [];
    const anchor = { href: "", download: "", click: vi.fn() };
    const realCreate = document.createElement.bind(document);
    const spy = vi.spyOn(document, "createElement").mockImplementation(((tag: string) => (tag === "a" ? anchor : realCreate(tag))) as typeof document.createElement);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => (blobs.push(b), "blob:fake"), revokeObjectURL: vi.fn() }));
    await act(async () => within(dialog).getByRole("button", { name: /\.ics file/ }).click());
    spy.mockRestore();
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(anchor.download).toBe("mysenam-SR-WEEKLY.ics");
    const ics = await blobs[0].text();
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    for (const w of weeks) expect(ics).toContain(`UID:${w.code}@mysenam`);
  });
});

describe("the waiting list", () => {
  // Signed in, the dialog joins as the account (components/BookingAs.tsx); a guest types their details.
  async function join(asAccount = false) {
    await board();
    await act(async () => cells()[2].click());
    const dialog = screen.getByRole("dialog");
    if (asAccount) expect(within(dialog).getByTestId("booking-as").textContent).toContain("Siti");
    else {
      fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Siti Test" } });
      fireEvent.change(within(dialog).getByLabelText("Phone"), { target: { value: "0123456789" } });
    }
    await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
    await settle(0);
    return screen.getByRole("dialog", { name: "You're on the waitlist" });
  }

  it("signed in, links to the account page where every list they are on is", async () => {
    user = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    const joined = await join(true);
    expect(within(joined).getByRole("link", { name: "See your waiting lists" }).getAttribute("href")).toBe("/my-booking#waitlist"); // straight to the lists, not a link onward
  });

  it("signed out, has only the link to leave", async () => {
    const joined = await join();
    expect(within(joined).queryByRole("link", { name: "See your waiting lists" })).toBeNull();
    expect(within(joined).getByRole("link", { name: /Leave the waiting list/ })).toBeTruthy();
  });
});

describe("a failed load", () => {
  it("can be tried again", async () => {
    availabilityFails = 1;
    await board();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Database is having a moment.");
    await act(async () => within(alert).getByRole("button", { name: "Try again" }).click());
    await settle(0);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(cells().length).toBeGreaterThan(0);
  });
});

describe("the address helpers", () => {
  it("write the choice over what was there, the older hour and duration too", () => {
    expect(choiceSearch("?hour=18&duration=2&near=1,2", { sport: "tennis", date: "2026-12-01", pick: { courtId: 4, start: 1080, minutes: 90 } })).toBe(
      "?near=1%2C2&sport=tennis&date=2026-12-01&court=4&start=1080&minutes=90"
    );
    expect(choiceSearch("", { sport: "tennis", date: "2026-12-01", pick: { courtId: -1, start: 600, minutes: 60 } })).toContain("court=any");
  });

  it("keep just the choice from a page's query, for a sign-in's way back", () => {
    expect(choiceOnly({ date: "2026-12-01", court: "4", start: "600", near: "1,2", where: "KL" })).toBe("?date=2026-12-01&court=4&start=600");
    expect(choiceOnly({})).toBe("");
  });
});

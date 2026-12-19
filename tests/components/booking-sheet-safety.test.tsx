// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * The booking sheet when things go wrong, and what it says once booked (product redesign audit, 10 December 2026):
 * - every try of one choice carries the same `attemptKey`, a new choice a new one (DSC-01);
 * - an answer that never came keeps the sheet and what was typed, says nothing is confirmed yet, offers Try again with
 *   the same key and My Booking to check, and never says "Failed to fetch" or that the venue has no courts (DSC-07, DSC-08);
 * - the confirmation says how it was paid: credit and what is left, a pass and what is left, or where to pay (FAM-05);
 * - a weekly booking says what the weeks come to and what the credit ticked pays of it (FAM-20), each week at the price
 *   the server quotes for its own date (B125), and Book says that total, never one week's price a week (B140);
 * - Escape closes the sheet back to the time, and the confirmation closing leaves the focus on the page (SYS-A9, SYS-A5);
 * - the grid says each resource's own noun (DSC-09, COM-05), and the promo code and pass fold behind one toggle (DSC-23).
 */

const COURT = { id: 1, venueId: 1, name: "Lane 1", sport: "swimming" as const, offPeakRate: 15, peakRate: 15, capacity: 1 };
const COURT2 = { ...COURT, id: 2, name: "Lane 2" };
const HOURLY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 120, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const DAY = addDays(todayISO(), 3);
const slot = (hour: number, available = true) => ({ minute: hour * 60, hour, available, rate: 15, booked: available ? 0 : 1, capacity: 1, blocked: false, className: null });
const row = (court: typeof COURT) => ({
  court,
  grid: 60,
  unit: 1,
  policy: HOURLY,
  slots: [slot(10), slot(11)],
  starts: [
    { minute: 600, maxLength: 120 },
    { minute: 660, maxLength: 60 },
  ],
});
const availability = [row(COURT), row(COURT2)];

const booked = (over: Record<string, unknown> = {}) => {
  const b = { id: 5, code: "MS-SAFE01", courtId: 1, date: DAY, startMin: 600, endMin: 660, startHour: 10, endHour: 11, totalPrice: 15, paymentStatus: "unpaid", phone: "0123456789", players: 1, ...over };
  return { booking: b, bookings: [b], skipped: [], seriesCode: null, court: COURT, venue: { name: "Safe Pool", area: "Cheras" } };
};

let bookingAnswers: (() => unknown)[];
let availabilityFails = false;
let me: unknown = null;
let wallet = 0;
// What each week of a weekly booking costs, as the server's quote says for its date (`weeks=` asked); the same every week by default.
let weekPrices: ((week: number) => number) | null = null;
// A promo code as the server checks it on each week of a weekly booking (`weeks=` and `promoCode=` asked).
let weekPromo: ((week: number) => Record<string, unknown>) | null = null;
const quoted: string[] = [];
const sent: Record<string, unknown>[] = [];

beforeEach(() => {
  bookingAnswers = [];
  availabilityFails = false;
  me = null;
  wallet = 0;
  weekPrices = null;
  weekPromo = null;
  quoted.length = 0;
  sent.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const u = String(url);
      const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
      if (u.includes("/api/availability")) {
        if (availabilityFails) throw new TypeError("Failed to fetch");
        return answer(200, { availability, nouns: { 1: "lane", 2: "lane" }, closure: null, memberRates: false });
      }
      if (u.includes("/api/quote")) {
        quoted.push(u);
        const weeks = Number(new URL(u, "http://localhost").searchParams.get("weeks") ?? 1);
        const price = weekPrices ?? (() => 15);
        const coded = weekPromo && new URL(u, "http://localhost").searchParams.get("promoCode") ? weekPromo : null;
        const series =
          weeks > 1
            ? Array.from({ length: weeks }, (_, w) => ({ date: addDays(DAY, 7 * w), total: price(w), court: price(w), fees: 0, lights: 0, allowed: true, ...(coded ? { promo: coded(w) } : {}) }))
            : undefined;
        return answer(200, { total: price(0), court: price(0), fees: 0, billedMinutes: 60, allowed: true, others: [], ...(series ? { series } : {}), ...(coded ? { promo: coded(0) } : {}) });
      }
      if (u.includes("/api/auth/me")) return answer(200, { user: me });
      if (u.includes("/api/my/wallet")) return answer(200, { balance: wallet });
      if (u.includes("/api/my/passes")) return answer(200, { passes: [] });
      if (u.includes("/api/my/")) return answer(200, { accounts: [], people: [] });
      if (u.includes("/api/bookings") && init?.method === "POST") {
        sent.push(JSON.parse(init.body ?? "{}"));
        const next = bookingAnswers.shift();
        if (!next) return answer(201, booked());
        const got = next();
        if (got instanceof Error) throw got;
        return got;
      }
      return answer(404, {});
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = (ms = 260) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

async function board(payNote: string | null = null) {
  render(
    <LanguageProvider locale="en">
      <main>
        <h1>Safe Pool</h1>
        <BookingBoard venueId={1} venueName="Safe Pool" sports={["swimming"]} dates={[DAY]} payNote={payNote} />
      </main>
    </LanguageProvider>
  );
  await settle(0);
}

const cell = (name: string) => screen.getByRole("button", { name });

async function open(name = "Lane 1, 10:00 AM: 15") {
  await act(async () => void fireEvent.click(cell(name)));
  await settle();
  return screen.getByRole("form", { name: "Your booking" });
}

async function fillAndBook(form: HTMLElement) {
  fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Siti Test" } });
  fireEvent.change(within(form).getByLabelText("Phone"), { target: { value: "0123456789" } });
  await act(async () => void fireEvent.submit(form));
  await settle(0);
}

describe("a booking sent again", () => {
  it("carries one key for every try of a choice, and a new one for another choice", async () => {
    bookingAnswers = [() => ({ ok: false, status: 409, json: async () => ({ error: "Taken.", code: "SLOT_TAKEN" }) })];
    await board();
    const form = await open();
    await fillAndBook(form);
    await act(async () => void fireEvent.submit(form));
    await settle(0);
    expect(sent).toHaveLength(2);
    expect(typeof sent[0].attemptKey).toBe("string");
    expect(String(sent[0].attemptKey)).toMatch(/^[A-Za-z0-9-]{16,100}$/);
    expect(sent[1].attemptKey).toBe(sent[0].attemptKey);
    // Another time: another attempt.
    await act(async () => void fireEvent.click(cell("Lane 2, 11:00 AM: 15")));
    await settle();
    await act(async () => void fireEvent.submit(screen.getByRole("form", { name: "Your booking" })));
    await settle(0);
    expect(sent[2].attemptKey).not.toBe(sent[0].attemptKey);
  });

  it("keeps the sheet and what was typed when no answer came, and Try again sends the same attempt", async () => {
    bookingAnswers = [() => new TypeError("Failed to fetch")];
    await board();
    const form = await open();
    await fillAndBook(form);
    const said = within(form).getByTestId("booking-not-reached");
    expect(said.textContent).toContain("Your booking is not confirmed yet");
    expect(said.textContent).toContain("it is never made twice");
    expect(within(said).getByRole("link", { name: /Check My Booking/ }).getAttribute("href")).toBe("/my-booking");
    expect(document.activeElement).toBe(said);
    expect(document.body.textContent).not.toContain("Failed to fetch");
    expect(document.body.textContent).not.toContain("Nothing to book");
    expect((within(form).getByLabelText("Name") as HTMLInputElement).value).toBe("Siti Test");
    expect((within(form).getByLabelText("Phone") as HTMLInputElement).value).toBe("0123456789");
    await act(async () => void fireEvent.click(within(said).getByRole("button", { name: "Try again" })));
    await settle(0);
    expect(sent).toHaveLength(2);
    expect(sent[1].attemptKey).toBe(sent[0].attemptKey);
    expect(screen.getByRole("dialog", { name: "Booking confirmed!" })).toBeTruthy();
  });

  it("says a grid that could not be read as a sentence, never as having no courts", async () => {
    availabilityFails = true;
    await board();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("The site could not be reached to load the times.");
    expect(document.body.textContent).not.toContain("Failed to fetch");
    expect(document.body.textContent).not.toContain("Nothing to book");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("how it was paid", () => {
  async function confirmation(answer: unknown) {
    bookingAnswers = [() => ({ ok: true, status: 201, json: async () => answer })];
    await board();
    await fillAndBook(await open());
    return screen.getByRole("dialog", { name: "Booking confirmed!" });
  }
  const payment = (dialog: HTMLElement) => within(dialog).getByText("Payment").nextElementSibling?.textContent;

  it("from credit: says so, where, and what is left; never pay at the counter", async () => {
    const dialog = await confirmation({ ...booked({ paymentStatus: "paid", paidVia: "credit" }), paidWith: { how: "credit", balance: 35 } });
    expect(payment(dialog)).toBe("Paid from your credit at Safe Pool: RM35 left");
    expect(dialog.textContent).not.toMatch(/pay at (the )?counter/i);
  });

  it("with a pass: says which and how many entries are left", async () => {
    const dialog = await confirmation({ ...booked({ paymentStatus: "paid", paidVia: "pass" }), paidWith: { how: "pass", name: "10 swims", kind: "session", remaining: 7 } });
    expect(payment(dialog)).toBe("Paid with your pass 10 swims: 7 entries left");
    expect(dialog.textContent).not.toMatch(/pay at (the )?counter/i);
  });

  it("unpaid: where to pay it", async () => {
    expect(payment(await confirmation(booked()))).toBe("To pay at the counter");
  });

  it("free: no payment line", async () => {
    const dialog = await confirmation(booked({ totalPrice: 0 }));
    expect(within(dialog).queryByText("Payment")).toBeNull();
  });
});

// B320: the venue's own words on how to pay it, where payment is at the counter; the money goes to the venue directly.
describe("how to pay the venue", () => {
  const NOTE = "DuitNow to 012-345 6789, or cash at the front desk";
  const withNote = (over: Record<string, unknown> = {}) => {
    const answer = booked(over);
    return { ...answer, venue: { ...answer.venue, paymentNote: NOTE } };
  };

  it("is on the booking form, as the venue's words, saying the money goes to the venue", async () => {
    await board(NOTE);
    const note = within(await open()).getByTestId("payment-note");
    expect(note.textContent).toContain("How to pay Safe Pool");
    expect(note.textContent).toContain(NOTE);
    expect(note.textContent).toContain("You pay Safe Pool directly");
    expect(note.textContent).toMatch(/does not take or hold the money/);
  });

  it("is not on the form where the venue said nothing", async () => {
    await board(null);
    expect(within(await open()).queryByTestId("payment-note")).toBeNull();
  });

  it("is on the confirmation of a booking still to pay, and not of one paid", async () => {
    bookingAnswers = [() => ({ ok: true, status: 201, json: async () => withNote() })];
    await board(NOTE);
    await fillAndBook(await open());
    const dialog = screen.getByRole("dialog", { name: "Booking confirmed!" });
    expect(within(dialog).getByTestId("payment-note").textContent).toContain(NOTE);
    cleanup();
    bookingAnswers = [() => ({ ok: true, status: 201, json: async () => ({ ...withNote({ paymentStatus: "paid", paidVia: "credit" }), paidWith: { how: "credit", balance: 35 } }) })];
    await board(NOTE);
    await fillAndBook(await open());
    expect(within(screen.getByRole("dialog", { name: "Booking confirmed!" })).queryByTestId("payment-note")).toBeNull();
  });
});

describe("a weekly booking with credit", () => {
  it("says what the weeks come to and that the credit pays only some of them", async () => {
    me = { id: 3, name: "Siti", phone: "0123456789", email: "siti@example.test" };
    wallet = 50;
    await board();
    const form = await open();
    await settle();
    fireEvent.change(within(form).getByLabelText("Repeat"), { target: { value: "4" } });
    fireEvent.click(within(form).getByLabelText(/Pay from my credit balance/));
    // The weeks are priced again by the server (each on its own date).
    await settle();
    expect(within(form).getByTestId("series-total").textContent).toContain("4 weeks: about RM60 in all");
    expect(within(form).getByTestId("series-credit").textContent).toBe(
      "Your credit (RM50) pays for 3 of the 4 weeks, a whole week at a time; about RM15 is still to pay for the rest."
    );
    expect(within(form).getByTestId("booking-footer-total").textContent).toContain("Total, 4 weeksRM60");
  });

  it("prices each week as the server quotes its date, across a dated price change, and what the credit pays of them (B125)", async () => {
    me = { id: 3, name: "Siti", phone: "0123456789", email: "siti@example.test" };
    wallet = 50;
    // RM15 for the first two weeks, RM25 from the third (a price changed from a date).
    weekPrices = (w) => (w < 2 ? 15 : 25);
    // A weekly booking is an account's (SERIES_NEEDS_ACCOUNT): signed in.
    me = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    await board();
    const form = await open();
    await settle();
    fireEvent.change(within(form).getByLabelText("Repeat"), { target: { value: "4" } });
    fireEvent.click(within(form).getByLabelText(/Pay from my credit balance/));
    await settle();
    // The weeks were asked of the server, not worked out here.
    expect(quoted.some((u) => u.includes("weeks=4"))).toBe(true);
    expect(within(form).getByTestId("series-total").textContent).toContain("4 weeks: about RM80 in all");
    // Week by week: 15 and 15 paid (RM20 left), 25 not, 25 not: two weeks, RM50 to pay.
    expect(within(form).getByTestId("series-credit").textContent).toBe(
      "Your credit (RM50) pays for 2 of the 4 weeks, a whole week at a time; about RM50 is still to pay for the rest."
    );
    expect(within(form).getByTestId("booking-footer-total").textContent).toContain("Total, 4 weeksRM80");
  });

  it("says on Book what the weeks come to, never the first week's price a week (B140)", async () => {
    // RM15 for the first two weeks, RM25 from the third: no one price a week is true.
    weekPrices = (w) => (w < 2 ? 15 : 25);
    // A weekly booking is an account's (SERIES_NEEDS_ACCOUNT): signed in.
    me = { id: 7, name: "Siti", phone: "0123456789", email: "" };
    await board();
    const form = await open();
    await settle();
    fireEvent.change(within(form).getByLabelText("Repeat"), { target: { value: "4" } });
    await settle();
    const book = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
    expect(book.textContent).toBe("Book 4 weeks · RM80 in all");
    expect(book.textContent).not.toContain("/wk");
  });
});

describe("a promo code on a weekly booking (9d)", () => {
  it("names the weeks it does not cover, totals each week as the server checked it, and sends each week's price", async () => {
    me = { id: 3, name: "Siti", phone: "0123456789", email: "siti@example.test" };
    // 10% off (RM1.50 a week) on the first two weeks; the code runs out before the third.
    weekPromo = (w) =>
      w < 2
        ? { ok: true, code: "MONTH10", kind: "percent", value: 10, combinable: false, discount: 1.5 }
        : { ok: false, error: `This code ran out on ${addDays(DAY, 13)}.` };
    await board();
    const form = await open();
    await settle();
    await act(async () => void fireEvent.click(within(form).getByTestId("codes-ask")));
    fireEvent.change(within(form).getByLabelText("Promo code?"), { target: { value: "MONTH10" } });
    fireEvent.change(within(form).getByLabelText("Repeat"), { target: { value: "4" } });
    await settle();
    const said = within(form).getByTestId("promo-weeks").textContent ?? "";
    expect(said).toContain("MONTH10 takes RM3");
    expect(said).toContain("on 2 of 4 weeks");
    const notCovered = within(form).getByTestId("promo-weeks-not").querySelectorAll("li");
    expect(notCovered).toHaveLength(2);
    expect(notCovered[0].textContent).toContain(`This code ran out on ${addDays(DAY, 13)}.`);
    // 13.50 + 13.50 + 15 + 15.
    expect(within(form).getByTestId("series-total").textContent).toContain("4 weeks: about RM57 in all");
    expect(form.querySelector<HTMLButtonElement>("button[type=submit]")!.textContent).toBe("Book 4 weeks · RM57 in all");
    await act(async () => void fireEvent.submit(form));
    await settle(0);
    expect(sent[0].promoCode).toBe("MONTH10");
    expect(sent[0].expectedWeeks).toEqual({ [DAY]: 1350, [addDays(DAY, 7)]: 1350, [addDays(DAY, 14)]: 1500, [addDays(DAY, 21)]: 1500 });
  });

  it("says a first-time code is for a first booking before booking", async () => {
    me = { id: 3, name: "Siti", phone: "0123456789", email: "siti@example.test" };
    weekPromo = () => ({ ok: true, code: "HELLO5", kind: "amount", value: 5, combinable: false, firstTime: true, discount: 5 });
    await board();
    const form = await open();
    await settle();
    await act(async () => void fireEvent.click(within(form).getByTestId("codes-ask")));
    fireEvent.change(within(form).getByLabelText("Promo code?"), { target: { value: "HELLO5" } });
    await settle();
    expect(within(form).getByTestId("promo-first-time").textContent).toBe("For a first booking here only: checked against your account when you book.");
  });
});

describe("the focus", () => {
  it("goes back to the time when Escape closes the sheet", async () => {
    await board();
    const form = await open();
    await act(async () => void fireEvent.keyDown(within(form).getByLabelText("Name"), { key: "Escape" }));
    await settle(0);
    expect(screen.queryByRole("form", { name: "Your booking" })).toBeNull();
    expect(document.activeElement).toBe(cell("Lane 1, 10:00 AM: 15"));
  });

  it("stays on the page when the confirmation closes, not on nothing", async () => {
    await board();
    await fillAndBook(await open());
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Done" })));
    await settle(0);
    expect(screen.queryByRole("dialog")).toBeNull();
    // The time booked, still free in this test's grid; else the page's heading.
    expect(document.activeElement).toBe(cell("Lane 1, 10:00 AM: 15"));
  });

  it("goes to the page's heading when the time booked can no longer take it", async () => {
    await board();
    const form = await open();
    // Booked: the grid read again shows the time taken, with no waiting list to offer in its place.
    availability[0].slots[0].available = false;
    await fillAndBook(form);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Done" })));
    await settle(0);
    availability[0].slots[0].available = true;
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Safe Pool", level: 1 }));
  });
});

describe("the grid's words", () => {
  it("calls lanes lanes", async () => {
    await board();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader")[0].textContent).toBe("Lane");
    expect(within(table).getByText("Any lane")).toBeTruthy();
    expect(within(table).queryByText(/court/i)).toBeNull();
  });
});

describe("the promo code and the pass", () => {
  it("open and close behind one toggle", async () => {
    await board();
    const form = await open();
    const ask = within(form).getByTestId("codes-ask");
    expect(ask.getAttribute("aria-expanded")).toBe("false");
    await act(async () => void fireEvent.click(ask));
    expect(ask.getAttribute("aria-expanded")).toBe("true");
    expect(within(form).getByLabelText(/promo/i)).toBeTruthy();
    expect(within(form).getByLabelText(/pass/i)).toBeTruthy();
    await act(async () => void fireEvent.click(ask));
    expect(within(form).queryByLabelText(/promo/i)).toBeNull();
  });
});

describe("a request that stopped after booking (B150)", () => {
  const line = (over: Record<string, unknown> = {}) => ({
    code: "MS-STOP01",
    date: DAY,
    startMin: 600,
    endMin: 660,
    court: "Lane 1",
    status: "confirmed",
    holdUntil: null,
    payment: "unpaid",
    paidVia: null,
    paymentStarted: false,
    ...over,
  });
  const stoppedAnswer = (code: string, stopped: Record<string, unknown>) => () => ({
    ok: false,
    status: 409,
    json: async () => ({
      error: "Already booked.",
      code,
      bookings: [],
      link: "/my-booking?code=MS-STOP01&t=abc.def",
      stopped: { asked: null, escalated: false, timeZone: "Asia/Kuala_Lumpur", missing: [], of: null, ...stopped },
    }),
  });
  async function stoppedWith(answer: () => unknown) {
    bookingAnswers = [answer];
    await board();
    const form = await open();
    await fillAndBook(form);
    return within(form).getByTestId("booking-stopped");
  }

  it("partial: which bookings are theirs by date, time and lane, whether each stands and is paid, the dates not booked, and not to book again", async () => {
    const said = await stoppedWith(
      stoppedAnswer("ATTEMPT_PARTIAL", {
        kind: "partial",
        escalated: true,
        asked: "credit",
        of: 3,
        missing: [addDays(DAY, 14)],
        bookings: [line({ payment: "paid", paidVia: "credit" }), line({ code: "MS-STOP02", date: addDays(DAY, 7) })],
      })
    );
    expect(said.dataset.kind).toBe("partial");
    expect(said.textContent).toContain("Only part of your booking was made");
    expect(said.textContent).toContain("2 of the 3 bookings you asked for were made.");
    const lines = within(said).getAllByTestId("booking-stopped-line");
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toMatch(/10:00 AM – 11:00 AM · Lane 1/);
    expect(lines[0].textContent).toContain("Booked · Paid from your credit");
    expect(lines[0].textContent).toContain("Booking code MS-STOP01");
    expect(lines[1].textContent).toContain("Booked · Not paid: your credit was not used for it");
    expect(said.textContent).toMatch(/Not booked: .*To book those dates, choose them again as a new booking\./);
    expect(said.textContent).toContain("The venue has been told and will check the payment, extras and any coach. You do not need to do anything now");
    expect(said.textContent).toContain("Do not book these again: they are already yours.");
    expect(within(said).getByRole("link", { name: "Open My Booking" }).getAttribute("href")).toBe("/my-booking?code=MS-STOP01&t=abc.def");
    expect(document.activeElement).toBe(said);
    // Not the bare error line.
    expect(said.textContent).not.toContain("Already booked.");
  });

  it("unresolved: all made, a payment started online and not confirmed is never to be paid again", async () => {
    const said = await stoppedWith(stoppedAnswer("ATTEMPT_UNRESOLVED", { kind: "unresolved", escalated: true, bookings: [line({ paymentStarted: true })] }));
    expect(said.textContent).toContain("Your booking was made, but we could not confirm everything");
    expect(said.textContent).toContain("These bookings are yours and are on My Booking:");
    expect(said.textContent).toContain("Online payment not confirmed yet. Do not pay again");
    expect(said.textContent).toContain("Do not book these again");
  });

  it("processing: still being finished, nothing to do; held for payment says by when, and not that the venue was told", async () => {
    const said = await stoppedWith(
      stoppedAnswer("ATTEMPT_BUSY", { kind: "processing", escalated: false, bookings: [line({ holdUntil: `${DAY} 03:30:00` })] })
    );
    expect(said.dataset.kind).toBe("processing");
    expect(said.textContent).toContain("We are still finishing your booking");
    expect(said.textContent).toMatch(/Held for payment online until 11:30/);
    expect(said.textContent).toContain("To keep a booking held for payment, pay for it online on My Booking by the time shown");
    expect(said.textContent).not.toContain("The venue has been told");
    // Without a hold: nothing to do, look again in a few minutes.
    cleanup();
    const plain = await stoppedWith(stoppedAnswer("ATTEMPT_BUSY", { kind: "processing", bookings: [line()] }));
    expect(plain.textContent).toContain("We are finishing the rest of your request. You do not need to do anything");
  });
});

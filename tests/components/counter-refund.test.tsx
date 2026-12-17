// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/my-booking" }));

import AccountHub from "../../src/app/account/AccountHub";
import MyBookingClient from "../../src/app/my-booking/MyBookingClient";
import { CounterRefund } from "../../src/components/CounterRefund";
import { LanguageProvider, useT } from "../../src/components/Language";
import type { CounterRefundStatus } from "../../src/lib/counter-refunds";
import { addDays, todayISO } from "../../src/lib/time";
import { accountSummaryOf } from "../helpers/account-summary";
import { myBookingStartOf } from "../helpers/my-booking-start";

/**
 * What a customer reads of money paid at the counter, every time the booking is shown (brief item 10;
 * docs/features/payments-and-credit.md#what-the-customer-sees-of-a-counter-refund): each state in its words, never
 * "refunded" for money only owed, the figures that exist, the venue to contact while it is owed; on My Booking and on
 * the account (under Refunds, and in a line on the past and cancelled list).
 */

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => json({ user: null, passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [] }))
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const show = async (node: React.ReactNode) => {
  await act(async () => void render(<LanguageProvider locale="en">{node}</LanguageProvider>));
  await settle();
};

const status = (over: Partial<CounterRefundStatus>): CounterRefundStatus => ({
  bookingId: 7,
  state: "owed",
  paid: 80,
  retained: 0,
  owed: 80,
  refunded: 0,
  refundedOn: null,
  credited: 0,
  creditedOn: null,
  via: "cash",
  refundedVia: null,
  creditNotes: [],
  ...over,
});

const contact = { phone: "0355550301", whatsapp: null };

function One({ s }: { s: CounterRefundStatus }) {
  const t = useT();
  return <CounterRefund t={t} status={s} venue="Arena" contact={contact} code="MS-CRF001" />;
}

describe("each state, in the customer's words", () => {
  it("owed: awaiting the counter, never said as refunded, with the venue to contact and the credit note said not to be the refund", async () => {
    await show(<One s={status({ creditNotes: [{ number: "R12", url: "/receipts/R12?t=abc" }] })} />);
    const box = screen.getByTestId("counter-refund");
    expect(box.dataset.state).toBe("owed");
    expect(box.textContent).toContain("Refund owed to you: RM80");
    expect(box.textContent).toContain("Awaiting counter refund. The venue has not yet recorded this refund as paid. Contact the venue to arrange collection.");
    expect(box.textContent).not.toMatch(/Refunded/);
    expect(box.textContent).toContain("Paid at the counter");
    expect(box.textContent).toContain("RM80 · Cash");
    expect(box.textContent).toContain("Still owed to you");
    expect(within(box).getByRole("link", { name: "Credit note R12" }).getAttribute("href")).toBe("/receipts/R12?t=abc");
    expect(box.textContent).toContain("A credit note records the cancellation. It is not the refund.");
    // The venue's number, to arrange it.
    expect(within(box).getAllByRole("link").some((a) => a.getAttribute("href")?.startsWith("tel:"))).toBe(true);
  });

  it("partly settled: what went back and what is still owed, still waiting on the venue", async () => {
    await show(<One s={status({ state: "partly", paid: 60, refunded: 35, refundedOn: "2026-12-01", owed: 25 })} />);
    const box = screen.getByTestId("counter-refund");
    expect(box.textContent).toContain("Refund partly settled: RM35 returned, RM25 still owed to you");
    expect(box.textContent).toContain("The venue has not yet recorded it as paid.");
    expect(box.textContent).toContain("Handed back at the counter");
    expect(box.textContent).toContain("Still owed to you");
  });

  it("refunded at the counter: the day, and the way it was handed back where another than paid", async () => {
    await show(<One s={status({ state: "refunded", owed: 0, refunded: 80, refundedOn: "2026-12-01", via: "qr", refundedVia: "cash" })} />);
    const box = screen.getByTestId("counter-refund");
    expect(box.dataset.state).toBe("refunded");
    expect(box.textContent).toMatch(/Refunded at the counter: RM80 on .*1 Dec/);
    expect(box.textContent).toContain("RM80 · QR");
    expect(box.textContent).toMatch(/Handed back at the counter.*· Cash/);
    // Nothing more to arrange: no contact asked for.
    expect(box.textContent).not.toContain("Contact the venue");
  });

  it("refunded to venue credit, at that venue", async () => {
    await show(<One s={status({ state: "credited", owed: 0, credited: 80, creditedOn: "2026-12-02" })} />);
    expect(screen.getByTestId("counter-refund").textContent).toMatch(/Refunded to your credit at Arena: RM80 on .*2 Dec/);
  });

  it("nothing refundable: what was kept under the terms, said rather than left out", async () => {
    await show(<One s={status({ state: "nothing", paid: 20, retained: 20, owed: 0, via: "credit" })} />);
    const box = screen.getByTestId("counter-refund");
    expect(box.textContent).toContain("Nothing to refund");
    expect(box.textContent).toContain("Under the venue's cancellation terms it kept the RM20 paid, so nothing goes back.");
    expect(box.textContent).toContain("RM20 · credit");
  });

  it("a late cancellation: what the venue kept and what is owed", async () => {
    await show(<One s={status({ paid: 20, retained: 5, owed: 15, via: "card" })} />);
    const box = screen.getByTestId("counter-refund");
    expect(box.textContent).toContain("Refund owed to you: RM15");
    expect(box.textContent).toContain("Kept under the cancellation terms");
    expect(box.textContent).toContain("RM5");
  });
});

const booking = { id: 7, code: "MS-CRF001", courtId: 3, classId: null, date: "2030-05-01", startHour: 18, endHour: 19, name: "Aina", phone: "0123000111", status: "cancelled", paymentStatus: "paid", paidVia: "cash", totalPrice: 80, checkInToken: null, players: 1 };
const found = (over: Record<string, unknown> = {}) => ({
  booking,
  court: { id: 3, name: "Court 1", unmanned: false },
  venue: { name: "Arena", area: "PJ", address: "1 Jalan", cancelCutoffHours: 0, timeZone: "Asia/Kuala_Lumpur", contact },
  payOnline: false,
  ...over,
});

describe("on My Booking", () => {
  it("shows the counter status of the booking every time it is opened, and the price line says owed, not refunded", async () => {
    window.history.replaceState(null, "", "/my-booking?code=MS-CRF001&t=abc.def");
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-CRF001", found: found({ counterRefund: status({}) }) })} />);
    const box = screen.getByTestId("counter-refund");
    expect(box.textContent).toContain("Refund owed to you: RM80");
    expect(document.body.textContent).toContain("RM80 paid, refund owed");
    expect(document.body.textContent).not.toContain("paid, refunded");
  });

  it("settled at the counter: refunded, with its day", async () => {
    window.history.replaceState(null, "", "/my-booking?code=MS-CRF001&t=abc.def");
    await show(
      <MyBookingClient start={myBookingStartOf({ code: "MS-CRF001", found: found({ counterRefund: status({ state: "refunded", owed: 0, refunded: 80, refundedOn: "2026-12-01" }) }) })} />
    );
    expect(screen.getByTestId("counter-refund").dataset.state).toBe("refunded");
    expect(document.body.textContent).toContain("RM80 paid, refunded");
  });

  it("nothing refundable: the price line says kept", async () => {
    window.history.replaceState(null, "", "/my-booking?code=MS-CRF001&t=abc.def");
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-CRF001", found: found({ counterRefund: status({ state: "nothing", retained: 80, owed: 0 }) }) })} />);
    expect(screen.getByTestId("counter-refund").textContent).toContain("Nothing to refund");
    expect(document.body.textContent).toContain("RM80 paid, kept by the venue");
  });

  it("paid online and being processed: the provider's state, and no counter status", async () => {
    window.history.replaceState(null, "", "/my-booking?code=MS-CRF001&t=abc.def");
    const refunds = [{ paymentId: 4, bookingIds: [7], owed: 80, refunded: 0, how: "gateway", state: "processing", clock: null, refundedAt: null }];
    await show(<MyBookingClient start={myBookingStartOf({ code: "MS-CRF001", found: found({ booking: { ...booking, paidVia: "online" }, refunds, counterRefund: null }) })} />);
    expect(document.body.textContent).toContain("The refund of RM80 is being processed by the payment provider.");
    expect(screen.queryByTestId("counter-refund")).toBeNull();
  });
});

const tomorrow = addDays(todayISO(), 1);
const lastWeek = addDays(todayISO(), -7);
const row = (over: Record<string, unknown> = {}) => ({
  id: 7,
  code: "MS-CRF001",
  courtId: 3,
  classId: null,
  date: lastWeek,
  startHour: 18,
  endHour: 19,
  startMin: 1080,
  endMin: 1140,
  name: "Bala",
  phone: "0123000111",
  email: null,
  status: "cancelled",
  paymentStatus: "paid",
  paidVia: "cash",
  totalPrice: 80,
  sharesPaid: 0,
  holdUntil: null,
  checkInToken: null,
  players: 1,
  courtName: "Court 1",
  sport: "badminton",
  venueId: 2,
  venueName: "Arena",
  venueArea: "PJ",
  venueAddress: "1 Jalan",
  venueTimeZone: "Asia/Kuala_Lumpur",
  venueContact: contact,
  venueCancelCutoffHours: 0,
  venueLateCancelKeep: null,
  venueLateGiveBack: false,
  venueStrikeLimit: null,
  reviewUrl: null,
  mostSpots: 4,
  seriesCode: null,
  payOnline: true,
  depositPercent: null,
  lastDate: tomorrow,
  participantName: null,
  ...over,
});

describe("on the account", () => {
  it("under Refunds, each booking's status named by venue, day and time; in the past list, its headline", async () => {
    const owed = status({ bookingId: 7 });
    const done = status({ bookingId: 8, state: "refunded", owed: 0, refunded: 20, paid: 20, refundedOn: lastWeek });
    await show(
      <AccountHub
        initial={accountSummaryOf([row(), row({ id: 8, code: "MS-CRF002", totalPrice: 20, startHour: 9, startMin: 540, endMin: 600 })], { counterRefunds: [owed, done] })}
      />
    );
    await settle();
    // Account shows one view at a time (#104): Coming up holds the past list, Money the refunds; a visited view stays mounted.
    await act(async () => {
      window.location.hash = "coming-up";
      window.dispatchEvent(new Event("hashchange"));
    });
    await settle();
    await act(async () => {
      window.location.hash = "money";
      window.dispatchEvent(new Event("hashchange"));
    });
    await settle();
    const refunds = screen.getByTestId("account-refunds");
    const boxes = within(refunds).getAllByTestId("counter-refund");
    expect(boxes.map((b) => b.dataset.state)).toEqual(["owed", "refunded"]);
    expect(boxes[0].textContent).toContain("Refund owed to you: RM80");
    expect(boxes[0].textContent).toContain("The venue has not yet recorded this refund as paid.");
    expect(refunds.textContent).toMatch(/Arena · .*Court 1/);
    expect(boxes[1].textContent).toContain("Refunded at the counter: RM20");
    // The past and cancelled list: one line each, the same headline.
    const lines = within(screen.getByTestId("past-section")).getAllByTestId("counter-refund-line");
    expect(lines.map((l) => l.textContent)).toEqual(expect.arrayContaining(["Refund owed to you: RM80", expect.stringMatching(/^Refunded at the counter: RM20/)]));
  });

  it("no counter status and no online refund: no Refunds section", async () => {
    await show(<AccountHub initial={accountSummaryOf([row({ status: "confirmed", date: tomorrow })])} />);
    await settle();
    expect(screen.queryByTestId("account-refunds")).toBeNull();
    expect(screen.queryByTestId("counter-refund")).toBeNull();
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { BookingsTab } from "../../src/components/admin/BookingsTab";
import { ScheduleTab } from "../../src/components/admin/ScheduleTab";
import { bookingsChanged } from "../../src/components/admin/place";

/**
 * The front desk on a busy evening (docs/features/venue-operations.md#the-day-list):
 * an unpaid booking checked in and paid in one step, by the method pressed; a refusal said beside
 * the booking it came from; a lapsed member admitted and a customer's note written in the row, not
 * in a browser dialog; "/", Enter and "n"; the booking the address names picked out and scrolled to;
 * thirty or sixty minutes more on a booking (part-paid and on an account included, with the money shown); a booked schedule cell opening its booking.
 */

const base = {
  seriesCode: null,
  groupCode: null,
  venueId: 1,
  venueName: "Arena MySenam",
  courtDeposit: 0,
  sport: "badminton",
  date: "2026-10-30",
  email: null,
  status: "confirmed",
  checkedOutAt: null,
  noShow: false,
  priorNoShows: 0,
  hire: null,
  classId: null,
  people: [],
  sharesPaid: 0,
  accountName: null,
  holdUntil: null,
};
const unpaid = { ...base, id: 2, code: "MS-UNPAID", courtId: 2, courtName: "Court 2", startHour: 19, endHour: 20, startMin: 1140, endMin: 1200, name: "Ali Hassan", phone: "0123334444", totalPrice: 20, paymentStatus: "unpaid", checkedInAt: null };
const paid = { ...base, id: 1, code: "MS-PAIDUP", courtId: 1, courtName: "Court 1", startHour: 18, endHour: 19, startMin: 1080, endMin: 1140, name: "Priya Devi", phone: "0163211606", totalPrice: 20, paymentStatus: "paid", paidVia: "cash", checkedInAt: null };

let fetchMock: ReturnType<typeof vi.fn>;
let answers: Record<string, { ok?: boolean; body: unknown }[]>;
/** The day's bookings the list is given, where a test does not say otherwise. */
let listed: unknown[];

beforeEach(() => {
  answers = {};
  listed = [paid, unpaid];
  window.history.replaceState(null, "", "/admin");
  fetchMock = vi.fn(async (url: string, init?: { method?: string }) => {
    const key = `${init?.method ?? "GET"} ${String(url).split("?")[0]}`;
    const next = answers[key]?.shift();
    if (next) return { ok: next.ok !== false, json: async () => next.body };
    return { ok: true, json: async () => ({ bookings: listed, revenue: 40, collected: 20, outstanding: 20 }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  // Nothing at the desk is asked in a browser dialog.
  vi.stubGlobal("confirm", () => {
    throw new Error("window.confirm was used");
  });
  vi.stubGlobal("prompt", () => {
    throw new Error("window.prompt was used");
  });
});
afterEach(() => vi.unstubAllGlobals());

const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => ({ url: String(c[0]), body: JSON.parse(c[1].body) }));
const rowOf = (code: string) => [...screen.getByRole("table").querySelectorAll("tbody tr")].find((r) => r.textContent?.includes(code)) as HTMLElement;
const panelRow = (code: string) => screen.getByRole("table").querySelector(`tr[data-row-panel="${code}"]`) as HTMLElement | null;

async function show() {
  render(<BookingsTab venues={[{ id: 1, name: "Arena MySenam" }]} />);
  await act(async () => {});
}

describe("check in and paid in one step", () => {
  it("offers in & paid by each method, or in and pay later, and sends the method with the check-in in one request", async () => {
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByText("check in").click());
    const row = rowOf("MS-UNPAID");
    expect(within(row).getByText("in & paid:")).toBeTruthy();
    for (const m of ["cash", "QR", "transfer", "card"]) expect(within(row).getByText(m)).toBeTruthy();
    expect(within(row).getByText("in, pay later")).toBeTruthy();
    // Nothing sent until a method is pressed: none is assumed.
    expect(posts()).toHaveLength(0);
    await act(async () => within(row).getByText("QR").click());
    expect(posts()).toEqual([{ url: "/api/admin/check-in", body: { code: "MS-UNPAID", out: false, paidVia: "qr", expectedCounterCents: 2000 } }]);
  });

  it("checks in and leaves the payment for later", async () => {
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByText("check in").click());
    await act(async () => within(rowOf("MS-UNPAID")).getByText("in, pay later").click());
    expect(posts()).toEqual([{ url: "/api/admin/check-in", body: { code: "MS-UNPAID", out: false } }]);
  });

  it("checks a paid booking straight in, with nothing to ask", async () => {
    await show();
    await act(async () => within(rowOf("MS-PAIDUP")).getByText("check in").click());
    expect(posts()).toEqual([{ url: "/api/admin/check-in", body: { code: "MS-PAIDUP", out: false } }]);
  });

  it("says beside the booking when it was checked in but the payment was not recorded", async () => {
    answers["POST /api/admin/check-in"] = [{ body: { booking: unpaid, paymentError: { error: "This booking is already marked paid." } } }];
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByText("check in").click());
    await act(async () => within(rowOf("MS-UNPAID")).getByText("cash").click());
    await act(async () => {});
    expect(within(panelRow("MS-UNPAID")!).getByRole("alert").textContent).toContain("MS-UNPAID is checked in, but the payment was not recorded: This booking is already marked paid.");
  });
});

describe("a refusal beside the booking it came from", () => {
  it("shows the error in that booking's card and row, not above the list", async () => {
    answers["POST /api/admin/check-in"] = [{ ok: false, body: { error: "Too early to check in." } }];
    await show();
    await act(async () => within(rowOf("MS-PAIDUP")).getByText("check in").click());
    expect(within(panelRow("MS-PAIDUP")!).getByRole("alert").textContent).toContain("Too early to check in.");
    // On the card too (a phone's view), and nowhere else: no banner above the list.
    const card = [...screen.getByRole("list").querySelectorAll(":scope > li")].find((l) => l.textContent?.includes("MS-PAIDUP")) as HTMLElement;
    expect(within(card).getByRole("alert").textContent).toContain("Too early to check in.");
    expect(screen.getAllByText(/Too early to check in/)).toHaveLength(2);
    // Not beside the other booking.
    expect(panelRow("MS-UNPAID")).toBeNull();
    // Dismissed, it goes.
    await act(async () => within(panelRow("MS-PAIDUP")!).getByLabelText("Cancel").click());
    expect(panelRow("MS-PAIDUP")).toBeNull();
  });
});

describe("asked in the row, not in a dialog", () => {
  it("asks whether to admit a member whose membership lapsed, with the reason, and sends the method again", async () => {
    answers["POST /api/admin/check-in"] = [
      { ok: false, body: { error: "Membership.", code: "MV6_DESK_WARNING", warnings: [{ name: "Aina", date: "2026-10-30", lapse: { kind: "cancelled" } }] } },
      { body: { booking: { ...unpaid, paymentStatus: "paid" } } },
    ];
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByText("check in").click());
    await act(async () => within(rowOf("MS-UNPAID")).getByText("card").click());
    const panel = panelRow("MS-UNPAID")!;
    expect(panel.textContent).toContain("This session is for members. Before you check them in:");
    expect(panel.textContent).toContain("Aina's membership was cancelled.");
    await act(async () => void fireEvent.change(within(panel).getByLabelText("Why are you admitting them? (kept with the check-in)"), { target: { value: "Renewed at the counter today" } }));
    await act(async () => within(panelRow("MS-UNPAID")!).getByText("Admit and check in").click());
    expect(posts().at(-1)).toEqual({ url: "/api/admin/check-in", body: { code: "MS-UNPAID", out: false, admit: true, note: "Renewed at the counter today", paidVia: "card", expectedCounterCents: 2000 } });
  });

  it("leaves a lapsed member out when staff do not admit them", async () => {
    answers["POST /api/admin/check-in"] = [{ ok: false, body: { error: "Membership.", code: "MV6_DESK_WARNING", warnings: [{ name: "Aina", date: "2026-10-30" }] } }];
    await show();
    await act(async () => within(rowOf("MS-PAIDUP")).getByText("check in").click());
    await act(async () => within(panelRow("MS-PAIDUP")!).getByText("Don't admit").click());
    expect(posts()).toHaveLength(1);
    expect(panelRow("MS-PAIDUP")).toBeNull();
  });

  it("writes the venue's note on a customer in the row", async () => {
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByTitle("Write a note on this customer").click());
    const panel = panelRow("MS-UNPAID")!;
    await act(async () => void fireEvent.change(within(panel).getByRole("textbox"), { target: { value: "Pays by QR" } }));
    await act(async () => within(panelRow("MS-UNPAID")!).getByText("Save the note").click());
    expect(posts()).toEqual([{ url: "/api/admin/customer-notes", body: { venueId: 1, phone: "0123334444", note: "Pays by QR" } }]);
    expect(panelRow("MS-UNPAID")).toBeNull();
  });
});

describe("keys and the booking the address names", () => {
  it("focuses the search on /, leaves keys alone while typing, and opens a single result on Enter", async () => {
    answers["GET /api/admin/bookings"] = [];
    await show();
    const search = screen.getByLabelText("Find a booking") as HTMLInputElement;
    await act(async () => void fireEvent.keyDown(document.body, { key: "/" }));
    expect(document.activeElement).toBe(search);
    // "n" typed in the box is a letter, not a new booking.
    const link = screen.getByRole("button", { name: "New booking" });
    const clicked = vi.spyOn(link, "click").mockImplementation(() => undefined);
    await act(async () => void fireEvent.keyDown(search, { key: "n" }));
    expect(clicked).not.toHaveBeenCalled();
    fetchMock.mockImplementationOnce(async () => ({
      ok: true,
      json: async () => ({ hits: [{ code: "MS-OTHER1", date: "2026-11-02", startHour: 9, endHour: 10, courtName: "Court 1", venueName: "Arena MySenam", name: "Ali", phone: "0123334444", status: "confirmed", paymentStatus: "unpaid" }] }),
    }));
    await act(async () => void fireEvent.change(search, { target: { value: "33344" } }));
    await act(async () => void fireEvent.submit(search.closest("form")!));
    expect(fetchMock.mock.calls.some((c) => String(c[0]) === "/api/admin/bookings?q=33344")).toBe(true);
    expect(screen.getByText("MS-OTHER1")).toBeTruthy();
    await act(async () => void fireEvent.submit(search.closest("form")!));
    expect(new URLSearchParams(window.location.search).get("found")).toBe("MS-OTHER1");
    expect(new URLSearchParams(window.location.search).get("date")).toBe("2026-11-02");
    expect(screen.queryByText("MS-OTHER1")).toBeNull();
  });

  it("starts a new booking on n", async () => {
    await show();
    const link = screen.getByRole("button", { name: "New booking" });
    const clicked = vi.spyOn(link, "click").mockImplementation(() => undefined);
    await act(async () => void fireEvent.keyDown(document.body, { key: "n" }));
    expect(clicked).toHaveBeenCalled();
    // Not with a modifier held (a browser's own shortcut).
    await act(async () => void fireEvent.keyDown(document.body, { key: "n", ctrlKey: true }));
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("picks out and scrolls to the booking the address names", async () => {
    window.history.replaceState(null, "", "/admin?tab=bookings&date=2026-10-30&found=MS-UNPAID");
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    await show();
    expect(rowOf("MS-UNPAID").getAttribute("data-found")).toBe("true");
    expect(rowOf("MS-PAIDUP").getAttribute("data-found")).toBeNull();
    expect(scrolled).toHaveBeenCalledTimes(1);
  });
});

describe("more time on a booking", () => {
  it("shows what 30 minutes more would cost, then adds it to what is owed or takes it by the method pressed", async () => {
    answers["GET /api/admin/bookings/extend"] = [{ body: { until: 1230, priceChange: 10, total: 30 } }, { body: { until: 1230, priceChange: 10, total: 30 } }];
    answers["POST /api/admin/bookings/extend"] = [
      { body: { booking: { ...unpaid, endMin: 1230, totalPrice: 30, paymentStatus: "paid" }, priceChange: 10 } },
      { body: { booking: { ...unpaid, endMin: 1230, totalPrice: 30 }, priceChange: 10 } },
    ];
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByText("Extend").click());
    await act(async () => within(panelRow("MS-UNPAID")!).getByText("+30 min").click());
    expect(fetchMock.mock.calls.some((c) => String(c[0]) === "/api/admin/bookings/extend?code=MS-UNPAID&minutes=30")).toBe(true);
    const panel = panelRow("MS-UNPAID")!;
    expect(panel.textContent).toContain("Until");
    expect(panel.textContent).toContain("RM10 more");
    await act(async () => within(panel).getByText("cash").click());
    expect(posts().at(-1)).toEqual({ url: "/api/admin/bookings/extend", body: { code: "MS-UNPAID", minutes: 30, via: "cash" } });
    expect(screen.getByText(/MS-UNPAID now runs until .*, and is paid by Cash\./)).toBeTruthy();

    await act(async () => within(rowOf("MS-UNPAID")).getByText("Extend").click());
    await act(async () => within(panelRow("MS-UNPAID")!).getByText("+30 min").click());
    await act(async () => within(panelRow("MS-UNPAID")!).getByText("Add to what is owed").click());
    expect(posts().at(-1)).toEqual({ url: "/api/admin/bookings/extend", body: { code: "MS-UNPAID", minutes: 30 } });
    expect(screen.getByText(/MS-UNPAID now runs until .*: RM10 more, added to what is owed\./)).toBeTruthy();
  });

  it("on a paid booking, takes only the difference, on its own receipt, once a method is pressed", async () => {
    answers["GET /api/admin/bookings/extend"] = [{ body: { until: 1170, priceChange: 15, total: 20, paid: true } }];
    answers["POST /api/admin/bookings/extend"] = [{ body: { booking: { ...paid, endMin: 1170 }, priceChange: 15, paid: true, receipt: "R-000042" } }];
    await show();
    await act(async () => within(rowOf("MS-PAIDUP")).getByText("Extend").click());
    await act(async () => within(panelRow("MS-PAIDUP")!).getByText("+30 min").click());
    const panel = panelRow("MS-PAIDUP")!;
    expect(panel.textContent).toContain("the time added goes on a receipt of its own");
    expect(panel.textContent).toContain("RM15 more");
    // Nothing to put on what is owed: it is paid; and nothing sent until a method is pressed.
    expect(within(panel).queryByText("Add to what is owed")).toBeNull();
    expect(posts()).toHaveLength(0);
    await act(async () => within(panel).getByText("QR").click());
    expect(posts().at(-1)).toEqual({ url: "/api/admin/bookings/extend", body: { code: "MS-PAIDUP", minutes: 30, via: "qr" } });
    expect(screen.getByText(/MS-PAIDUP now runs until .*: RM15 taken by .*, on receipt R-000042\./)).toBeTruthy();
  });

  it("is not offered on a booking on an account's invoice already; it is on one part-paid", async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({
        bookings: [
          { ...paid, accountName: "Syarikat ABC", invoiced: true },
          { ...unpaid, sharesPaid: 5 },
        ],
        revenue: 40,
        collected: 20,
        outstanding: 20,
      }),
    }));
    await show();
    expect(within(rowOf("MS-PAIDUP")).queryByText("Extend")).toBeNull();
    expect(within(rowOf("MS-UNPAID")).getByText("Extend")).toBeTruthy();
  });

  it("part-paid: shows the breakdown, then adds the time to what is still to pay or takes the rest by the method pressed", async () => {
    const breakdown = { arrangement: "partPaid", originalTotal: 20, paid: 5, deposit: 5, paidVia: null, added: 15, lights: 5, revisedTotal: 35, outstanding: 30 };
    answers["GET /api/admin/bookings/extend"] = [{ body: { until: 1230, priceChange: 15, total: 35, breakdown } }];
    answers["POST /api/admin/bookings/extend"] = [{ body: { booking: { ...unpaid, endMin: 1230, totalPrice: 35, sharesPaid: 5 }, priceChange: 15, breakdown } }];
    listed = [paid, { ...unpaid, sharesPaid: 5 }];
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByText("Extend").click());
    await act(async () => within(panelRow("MS-UNPAID")!).getByText("+30 min").click());
    const panel = panelRow("MS-UNPAID")!;
    const money = within(panel).getByTestId("extend-breakdown").textContent;
    for (const text of ["Total before", "RM20", "Paid", "RM5 · deposit online", "Time added", "RM15 · lights RM5 included", "New total", "RM35", "Still to pay", "RM30"])
      expect(money).toContain(text);
    expect(panel.textContent).toContain("Part-paid: what was paid stays as it is");
    expect(panel.textContent).toContain("take the rest now (RM30) by:");
    // Nothing sent until staff confirm.
    expect(posts()).toHaveLength(0);
    await act(async () => within(panel).getByText("Add to what is owed").click());
    expect(posts().at(-1)).toEqual({ url: "/api/admin/bookings/extend", body: { code: "MS-UNPAID", minutes: 30 } });
  });

  it("on an account: says it goes on the account's next invoice, and takes nothing at the counter", async () => {
    const breakdown = { arrangement: "account", account: "Syarikat ABC", originalTotal: 20, paid: 0, deposit: 0, paidVia: null, added: 10, lights: 0, revisedTotal: 30, outstanding: 30 };
    answers["GET /api/admin/bookings/extend"] = [{ body: { until: 1230, priceChange: 10, total: 30, breakdown } }];
    answers["POST /api/admin/bookings/extend"] = [{ body: { booking: { ...unpaid, endMin: 1230, totalPrice: 30, accountName: "Syarikat ABC" }, priceChange: 10, breakdown } }];
    listed = [paid, { ...unpaid, accountName: "Syarikat ABC" }];
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByText("Extend").click());
    await act(async () => within(panelRow("MS-UNPAID")!).getByText("+30 min").click());
    const panel = panelRow("MS-UNPAID")!;
    expect(within(panel).getByTestId("extend-breakdown").textContent).toContain("On the next invoice");
    expect(panel.textContent).toContain("Charged to Syarikat ABC: the time added goes on the account's next invoice");
    expect(within(panel).queryByText("cash")).toBeNull();
    expect(within(panel).queryByText("Add to what is owed")).toBeNull();
    await act(async () => within(panel).getByText("Add to Syarikat ABC's invoice").click());
    expect(posts().at(-1)).toEqual({ url: "/api/admin/bookings/extend", body: { code: "MS-UNPAID", minutes: 30 } });
    expect(screen.getByText(/MS-UNPAID now runs until .*: RM10 more, on Syarikat ABC's next invoice\./)).toBeTruthy();
  });

  it("shows time added after paying, and how it was taken, in the booking's row", async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({
        bookings: [{ ...paid, endMin: 1170, extensionsPaid: [{ id: 3, minutes: 30, amount: 15, via: "card", receipt: "R-000042" }] }],
        revenue: 35,
        collected: 35,
        outstanding: 0,
      }),
    }));
    await show();
    expect(within(rowOf("MS-PAIDUP")).getByText(/\+30 min: RM15 by/)).toBeTruthy();
  });

  it("says a refusal beside the booking", async () => {
    answers["GET /api/admin/bookings/extend"] = [{ ok: false, body: { error: "Court 2 is not free for that long after this booking, so the time cannot be added.", code: "EXTEND_TAKEN", vars: { court: "Court 2" } } }];
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByText("Extend").click());
    await act(async () => within(panelRow("MS-UNPAID")!).getByText("+60 min").click());
    expect(within(panelRow("MS-UNPAID")!).getByRole("alert").textContent).toContain("Court 2 is not free for that long after this booking");
  });
});

describe("a booked cell on the schedule", () => {
  it("opens that booking in the day list, or queues a caller for the time", async () => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () =>
        String(url).startsWith("/api/admin/slots")
          ? { courts: [{ court: { id: 7, name: "Court 7", sport: "badminton", capacity: 1, venueId: 1 }, grid: 60, slots: [{ minute: 1080, hour: 18, status: "booked", booked: 1, bookingCode: "MS-BOOKED" }], entries: [] }] }
          : { entries: [] },
    }));
    const popped = vi.fn();
    window.addEventListener("popstate", popped);
    render(<ScheduleTab venues={[{ id: 1, name: "Arena MySenam", courts: [] } as never]} />);
    await act(async () => {});
    await act(async () => screen.getByText("BOOKED").click());
    const choice = screen.getByTestId("booked-cell-choice");
    expect(choice.textContent).toContain("MS-BOOKED is booked here.");
    expect(within(choice).getByText("Add a caller to its waiting list")).toBeTruthy();
    await act(async () => within(choice).getByText("Open in day list").click());
    const address = new URLSearchParams(window.location.search);
    expect(address.get("tab")).toBe("bookings");
    expect(address.get("found")).toBe("MS-BOOKED");
    expect(address.get("date")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(popped).toHaveBeenCalled();
    window.removeEventListener("popstate", popped);
  });
});

describe("a refusal stays until staff act on it", () => {
  // The list reads itself again every minute, back on the tab, and when another panel changes bookings (useAutoRefresh).
  const readAgain = async () => {
    await act(async () => {
      bookingsChanged();
    });
    await act(async () => {});
  };

  it("keeps a refusal beside the booking when the list reads itself again, until it is dismissed", async () => {
    answers["POST /api/admin/check-in"] = [{ ok: false, body: { error: "Too early to check in." } }];
    await show();
    await act(async () => within(rowOf("MS-PAIDUP")).getByText("check in").click());
    const reads = fetchMock.mock.calls.filter((c) => String(c[0]).startsWith("/api/admin/bookings?")).length;
    await readAgain();
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).startsWith("/api/admin/bookings?")).length).toBeGreaterThan(reads);
    expect(within(panelRow("MS-PAIDUP")!).getByRole("alert").textContent).toContain("Too early to check in.");
    await act(async () => within(panelRow("MS-PAIDUP")!).getByLabelText("Cancel").click());
    expect(panelRow("MS-PAIDUP")).toBeNull();
  });

  it("shows a paper waiver refused, though the list is read again after it, and keeps it through a refresh", async () => {
    answers["POST /api/admin/waiver/sign"] = [{ ok: false, body: { error: "This venue asks for no waiver." } }];
    await show();
    await act(async () => within(rowOf("MS-PAIDUP")).getByText(/No waiver yet/).click());
    await act(async () => within(screen.getByRole("dialog")).getByRole("button", { name: "Yes, signed on paper" }).click());
    await act(async () => {});
    expect(within(panelRow("MS-PAIDUP")!).getByRole("alert").textContent).toContain("This venue asks for no waiver.");
    await readAgain();
    expect(within(panelRow("MS-PAIDUP")!).getByRole("alert").textContent).toContain("This venue asks for no waiver.");
  });

  it("shows a refusal to take a booking off its account, though the list is read again after it", async () => {
    listed = [{ ...unpaid, accountName: "Sekolah Seri", invoiced: false }];
    answers["POST /api/admin/accounts/charge"] = [{ ok: false, body: { error: "It is on an invoice already." } }];
    await show();
    await act(async () => within(rowOf("MS-UNPAID")).getByLabelText("Take it off the account").click());
    await act(async () => {});
    expect(within(panelRow("MS-UNPAID")!).getByRole("alert").textContent).toContain("It is on an invoice already.");
  });

  it("says a day that could not be read above the list, with a way to dismiss it, and takes it away once the day reads again", async () => {
    answers["GET /api/admin/bookings"] = [{ ok: true, body: { bookings: listed, revenue: 40, collected: 20, outstanding: 20 } }, { ok: false, body: { error: "The server did not answer." } }];
    await show();
    await readAgain();
    expect(screen.getByTestId("day-error").textContent).toContain("The server did not answer.");
    expect(within(screen.getByTestId("day-error")).getByLabelText("Cancel")).toBeTruthy();
    await readAgain();
    expect(screen.queryByTestId("day-error")).toBeNull();
  });

  it("keeps a refusal said above the list (money owed back) through a refresh, until it is dismissed", async () => {
    const owedRow = { id: 7, bookingId: 1, bookingCode: "MS-GONE07", name: "Siti", date: "2026-10-29", startMin: 1080, amount: 20, via: "cash", cause: "closure", owedSince: "2026-10-29 10:00:00", managerOnly: false, byCustomer: false, account: null };
    const day = { bookings: listed, owed: [owedRow], revenue: 40, collected: 20, outstanding: 20 };
    answers["GET /api/admin/bookings"] = [{ body: day }, { body: day }];
    answers["POST /api/admin/bookings/owed"] = [{ ok: false, body: { error: "Only a manager hands this back." } }];
    await show();
    await act(async () => within(screen.getByTestId("owed")).getByRole("button", { name: "Handed back RM20" }).click());
    await act(async () => within(screen.getByRole("dialog")).getByRole("button", { name: "Yes, handed back" }).click());
    await act(async () => {});
    expect(screen.getByTestId("day-error").textContent).toContain("Only a manager hands this back.");
    await readAgain();
    expect(screen.getByTestId("day-error").textContent).toContain("Only a manager hands this back.");
    await act(async () => within(screen.getByTestId("day-error")).getByLabelText("Cancel").click());
    expect(screen.queryByTestId("day-error")).toBeNull();
  });
});

describe("checking a customer out", () => {
  const inAt = "2026-10-30T10:02:00Z";

  it("says in as a status, and checks out only from Check out, once staff say yes", async () => {
    listed = [{ ...paid, checkedInAt: inAt }];
    await show();
    const row = rowOf("MS-PAIDUP");
    const status = within(row).getByText(/^in /);
    expect(status.tagName).toBe("SPAN");
    expect(status.closest("button")).toBeNull();
    await act(async () => fireEvent.click(status));
    expect(posts()).toHaveLength(0);
    await act(async () => within(row).getByRole("button", { name: "check out" }).click());
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Check Priya Devi out of MS-PAIDUP?");
    expect(dialog.textContent).toContain("It cannot be taken back.");
    await act(async () => within(dialog).getByRole("button", { name: "Never mind" }).click());
    expect(posts()).toHaveLength(0);
    await act(async () => within(row).getByRole("button", { name: "check out" }).click());
    dialog = screen.getByRole("dialog");
    await act(async () => within(dialog).getByRole("button", { name: "Check out" }).click());
    expect(posts()).toEqual([{ url: "/api/admin/check-in", body: { code: "MS-PAIDUP", out: true } }]);
  });

  it("says left as a status with nothing to press, on the card and the row", async () => {
    listed = [{ ...paid, checkedInAt: inAt, checkedOutAt: "2026-10-30T11:00:00Z" }];
    await show();
    const card = [...screen.getByRole("list").querySelectorAll(":scope > li")].find((l) => l.textContent?.includes("MS-PAIDUP")) as HTMLElement;
    for (const where of [rowOf("MS-PAIDUP"), card]) {
      const left = within(where).getByText(/^left /);
      expect(left.closest("button")).toBeNull();
      expect(within(where).queryByRole("button", { name: "check out" })).toBeNull();
    }
  });
});

describe("a customer's no-shows before", () => {
  it("are said in words with the count, not a bare number", async () => {
    listed = [{ ...paid, priorNoShows: 2 }, { ...unpaid, priorNoShows: 1 }];
    await show();
    expect(within(rowOf("MS-PAIDUP")).getByText("2 no-shows")).toBeTruthy();
    expect(within(rowOf("MS-UNPAID")).getByText("1 no-show")).toBeTruthy();
    expect(within(rowOf("MS-PAIDUP")).getByTitle("2 previous no-shows")).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import BookingHelp, { termLines } from "../../src/components/BookingHelp";
import SupportForm from "../../src/components/SupportForm";
import { ContactMySenam } from "../../src/components/admin/ContactMySenam";
import { PlatformOverview, sortVenues } from "../../src/components/admin/PlatformOverview";
import { SupportQueue, bookingLink } from "../../src/components/admin/SupportQueue";
import { LanguageProvider } from "../../src/components/Language";
import { translator } from "../../src/lib/i18n";
import type { OverviewVenue } from "../../src/lib/platform-overview";
import type { SupportCase } from "../../src/lib/support";

/**
 * Support on screen (the team's decisions of 23 November 2026; lib/support.ts): *Need help with this booking?* sends a
 * customer to the venue first; *Report a problem* and *Contact MySenam* make a case; the platform owner's queue answers,
 * notes, closes and reopens; the platform overview lists every venue in counts, sortable, with its flags.
 */

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, ok = true, status = ok ? 200 : 400) => ({
  ok,
  status,
  headers: new Headers({ "content-type": "application/json" }),
  json: async () => body,
  text: async () => JSON.stringify(body),
});
const posted = () => fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST").map((c) => [c[0], JSON.parse(String((c[1] as RequestInit).body))]);

beforeEach(() => {
  window.localStorage.clear();
  fetchMock = vi.fn(async () => json({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Need help with this booking?", () => {
  const t = translator("en");

  it("shows the venue's number, its WhatsApp chat and its cancellation terms, then a way to report a problem with the code", () => {
    render(
      <BookingHelp
        t={t}
        venue="Arena Damansara"
        contact={{ phone: "03-7777 8888", whatsapp: "60377778888" }}
        code="MS-ABC123"
        terms={{ cutoffHours: 24, lateKeep: 50 }}
      />
    );
    const help = screen.getByTestId("booking-help");
    expect(within(help).getByText("Need help with this booking?")).toBeTruthy();
    expect(help.textContent).toContain("Most questions are for Arena Damansara");
    expect(within(help).getByText("03-7777 8888").getAttribute("href")).toBe("tel:0377778888");
    expect(within(help).getByText("Chat on WhatsApp").getAttribute("href")).toContain("https://wa.me/60377778888");
    expect(help.textContent).toContain("Free cancellation until 24 hours before your slot starts.");
    expect(help.textContent).toContain("the venue keeps 50% of what you paid");
    expect(within(help).getByText(/Report a problem/).getAttribute("href")).toBe("/support?topic=booking&booking=MS-ABC123");
  });

  it("reads the terms for the venue when it is not given them", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/venues/7/terms") ? json({ terms: { cutoffHours: 2, lateKeep: null, giveBack: true } }) : json({}, false, 404)
    );
    render(<BookingHelp t={t} venue="Arena" contact={null} code="MS-X1" venueId={7} sport="badminton" />);
    await act(async () => {});
    expect(fetchMock.mock.calls[0][0]).toBe("/api/venues/7/terms?sport=badminton");
    expect(screen.getByTestId("booking-help-terms").textContent).toContain("give the court back online");
  });

  it("says the terms in the reader's language", () => {
    expect(termLines(translator("ms"), { cutoffHours: 0, lateKeep: null })[0]).toBe(translator("ms")("terms.untilStart"));
    expect(termLines(t, { cutoffHours: 3, lateKeep: null })[1]).toBe("After that you cannot cancel online: call the venue.");
  });
});

describe("Report a problem", () => {
  it("sends the topic, the code from the address, the message, the email and the page's language, and says the case number", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/support" ? json({ ok: true, ref: "S-42" }, true, 201) : url === "/api/auth/me" ? json({ user: { name: "Aina", email: "aina@example.my", phone: "012" } }) : json({}, false, 404)
    );
    render(
      <LanguageProvider locale="en">
        <SupportForm booking="MS-ABC123" topic="payment" />
      </LanguageProvider>
    );
    await act(async () => {});
    // The account's address, filled in and editable.
    expect((screen.getByLabelText("Your email, for our reply") as HTMLInputElement).value).toBe("aina@example.my");
    expect((screen.getByLabelText("Booking code (optional)") as HTMLInputElement).value).toBe("MS-ABC123");
    expect(screen.getByText(/No attachments/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "I was charged twice for this booking." } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(posted()).toEqual([
      ["/api/support", { topic: "payment", bookingCode: "MS-ABC123", message: "I was charged twice for this booking.", email: "aina@example.my", website: "", locale: "en" }],
    ]);
    expect(screen.getByRole("status").textContent).toContain("Your case number is S-42");
  });

  it("says a refusal in the reader's language", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/support" ? json({ error: "Give an email address we can reply to.", code: "SUPPORT_EMAIL" }, false) : json({ user: null })
    );
    render(
      <LanguageProvider locale="ms">
        <SupportForm />
      </LanguageProvider>
    );
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Apa yang berlaku"), { target: { value: "Aplikasi tidak dapat dibuka langsung." } });
    fireEvent.change(screen.getByLabelText("E-mel anda, untuk jawapan kami"), { target: { value: "x@y.my" } });
    await act(async () => {
      fireEvent.submit(screen.getByRole("button", { name: "Hantar" }).closest("form")!);
    });
    expect(screen.getByRole("alert").textContent).toBe("Berikan alamat e-mel untuk kami membalas.");
  });
});

describe("Contact MySenam, for a venue's staff", () => {
  it("asks which venue for somebody at several, and sends the case", async () => {
    fetchMock.mockImplementation(async () => json({ ok: true, ref: "S-7" }, true, 201));
    render(<ContactMySenam venues={[{ id: 1, name: "Arena One" }, { id: 2, name: "Arena Two" }]} email="farah@arena.my" />);
    expect(screen.getByText(/We answer by email to farah@arena.my/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Venue"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("What it is about"), { target: { value: "payment" } });
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "Payouts have not arrived this week." } });
    await act(async () => {
      fireEvent.submit(screen.getByLabelText("What happened").closest("form")!);
    });
    expect(posted()).toEqual([["/api/admin/support/contact", { venueId: 2, topic: "payment", bookingCode: "", message: "Payouts have not arrived this week." }]]);
    expect(screen.getByRole("status").textContent).toContain("S-7");
  });

  it("does not ask which venue for somebody at one", () => {
    render(<ContactMySenam venues={[{ id: 1, name: "Arena One" }]} email="farah@arena.my" />);
    expect(screen.queryByLabelText("Venue")).toBeNull();
  });
});

const supportCase = (over: Partial<SupportCase> = {}): SupportCase => ({
  id: 12,
  ref: "S-12",
  topic: "payment",
  bookingCode: "MS-ABC123",
  booking: { id: 3, code: "MS-ABC123", date: "2026-11-30", venueId: 4, venueName: "Arena Damansara" },
  message: "I was charged twice.",
  email: "aina@example.my",
  locale: "en",
  signedIn: false,
  venue: { id: 4, name: "Arena Damansara" },
  fromStaff: null,
  status: "open",
  createdAt: "2026-11-22T02:00:00.000Z",
  updatedAt: "2026-11-22T02:00:00.000Z",
  closedAt: null,
  erased: false,
  entries: [{ id: 1, kind: "note", body: "Checking Billplz.", author: "Owner Olivia", createdAt: "2026-11-22T03:00:00.000Z" }],
  ...over,
});

describe("the platform owner's support queue", () => {
  it("lists a status's cases with their details, the booking's link, replies and notes", async () => {
    fetchMock.mockImplementation(async () => json({ status: "open", cases: [supportCase()], counts: { open: 1, waiting: 2, closed: 5 }, replyTo: true }));
    render(<SupportQueue />);
    await act(async () => {});
    const card = screen.getByTestId("support-case-12");
    expect(card.textContent).toContain("S-12");
    expect(card.textContent).toContain("A payment");
    expect(card.textContent).toContain("From a customer, not signed in");
    expect(card.textContent).toContain("Replies go to aina@example.my");
    expect(card.textContent).toContain("I was charged twice.");
    expect(card.textContent).toContain("Internal note by Owner Olivia");
    expect(within(card).getByText("Open the booking").getAttribute("href")).toBe("/admin?tab=bookings&venue=4&date=2026-11-30&found=MS-ABC123");
    expect(screen.getByRole("button", { name: "Waiting for them (2)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Closed (5)" })).toBeTruthy();
    expect(screen.queryByText(/MYSENAM_SUPPORT_EMAIL is not set/)).toBeNull();
  });

  it("emails a reply, keeps a note and closes, each through the route, and loads another status", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "POST" ? json({ ok: true }) : json({ status: "open", cases: url.includes("closed") ? [] : [supportCase()], counts: { open: 1, waiting: 0, closed: 0 }, replyTo: false })
    );
    render(<SupportQueue />);
    await act(async () => {});
    expect(screen.getByText(/MYSENAM_SUPPORT_EMAIL is not set/)).toBeTruthy();
    const box = screen.getByLabelText("Reply or internal note");
    fireEvent.change(box, { target: { value: "Refunded the second charge." } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Email the reply and close" }));
    });
    fireEvent.change(box, { target: { value: "Told the venue too." } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add internal note" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
    });
    expect(posted()).toEqual([
      ["/api/admin/support", { id: 12, action: "reply", text: "Refunded the second charge.", close: true }],
      ["/api/admin/support", { id: 12, action: "note", text: "Told the venue too." }],
      ["/api/admin/support", { id: 12, action: "status", status: "closed" }],
    ]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Closed (0)" }));
    });
    expect(fetchMock.mock.calls.some((c) => c[0] === "/api/admin/support?status=closed")).toBe(true);
    expect(screen.getByText("No cases here.")).toBeTruthy();
  });

  it("shows the tab now open when an earlier tab's answer comes back after it (the UAT Support AR race)", async () => {
    const slowOpen: { release?: () => void } = {};
    let reads = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ ok: true });
      if (url.endsWith("status=waiting")) return json({ status: "waiting", cases: [supportCase({ status: "waiting" })], counts: { open: 0, waiting: 1, closed: 0 }, replyTo: true });
      reads++;
      // The first read of Open answers at once; the next one (a reload after a reply) is held back until after the click.
      if (reads === 1) return json({ status: "open", cases: [supportCase()], counts: { open: 1, waiting: 0, closed: 0 }, replyTo: true });
      await new Promise<void>((done) => (slowOpen.release = done));
      return json({ status: "open", cases: [], counts: { open: 0, waiting: 1, closed: 0 }, replyTo: true });
    });
    render(<SupportQueue />);
    await act(async () => {});
    // A reply is emailed, so Open is read again; the owner opens Waiting before that read answers.
    fireEvent.change(screen.getByLabelText("Reply or internal note"), { target: { value: "Refunded." } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Email the reply$/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Waiting for them/ }));
    });
    expect(screen.getByTestId("support-case-12")).toBeTruthy();
    await act(async () => {
      slowOpen.release?.();
    });
    // The late answer for Open does not empty the Waiting list.
    expect(screen.getByTestId("support-case-12")).toBeTruthy();
    expect(screen.queryByText("No cases here.")).toBeNull();
  });

  it("offers to reopen a closed case, says who a staff case is from, and offers no reply once its account was erased", async () => {
    fetchMock.mockImplementation(async () =>
      json({
        status: "closed",
        cases: [
          supportCase({ id: 1, ref: "S-1", status: "closed", closedAt: "2026-11-22T05:00:00.000Z", fromStaff: "Farah", booking: null, bookingCode: null }),
          supportCase({ id: 2, ref: "S-2", status: "closed", closedAt: "2026-11-22T05:00:00.000Z", erased: true, email: null, message: "(removed)", entries: [], booking: null, bookingCode: null }),
        ],
        counts: { open: 0, waiting: 0, closed: 2 },
        replyTo: true,
      })
    );
    render(<SupportQueue />);
    await act(async () => {});
    const staff = screen.getByTestId("support-case-1");
    expect(staff.textContent).toContain("From Farah, staff at Arena Damansara");
    expect(within(staff).getByRole("button", { name: "Reopen" })).toBeTruthy();
    const erased = screen.getByTestId("support-case-2");
    expect(erased.textContent).toContain("Its account was erased");
    expect(within(erased).queryByRole("button", { name: "Email the reply" })).toBeNull();
  });

  it("links a booking on its own venue's day", () => {
    expect(bookingLink({ code: "MS-1 2", date: "2026-12-01", venueId: 9 })).toBe("/admin?tab=bookings&venue=9&date=2026-12-01&found=MS-1%202");
  });
});

const venue = (over: Partial<OverviewVenue>): OverviewVenue => ({
  id: 1,
  name: "Arena",
  area: "PJ",
  businessName: null,
  status: "live",
  bookings7: 0,
  bookings30: 0,
  marketplace30: 0,
  lastBookingAt: null,
  staffLastSeen: null,
  openCases: 0,
  quietLive: false,
  staffAway: false,
  ...over,
});

describe("the platform overview", () => {
  const venues = [
    venue({ id: 1, name: "Busy Hall", bookings7: 12, bookings30: 40, staffLastSeen: "2026-11-21 09:00:00", openCases: 1 }),
    venue({ id: 2, name: "Quiet Hall", bookings30: 1, quietLive: true, staffAway: true, staffLastSeen: "2026-10-30 09:00:00" }),
    venue({ id: 3, name: "Draft Hall", status: "draft", staffAway: true }),
  ];

  it("lists every venue with its status, counts, staff last seen, cases and flags, flagged first", async () => {
    fetchMock.mockImplementation(async () => json({ venues, quietDays: 14 }));
    render(<PlatformOverview />);
    await act(async () => {});
    expect(screen.getByText(/3 venues, 2 flagged/)).toBeTruthy();
    const rows = screen.getAllByTestId(/^overview-/).map((r) => r.getAttribute("data-testid"));
    expect(rows).toEqual(["overview-2", "overview-3", "overview-1"]);
    const quiet = screen.getByTestId("overview-2");
    expect(quiet.textContent).toContain("Live, no bookings in 14 days");
    expect(quiet.textContent).toContain("No staff sign-in in 14 days");
    expect(screen.getByTestId("overview-3").textContent).toContain("Draft");
    expect(screen.getByTestId("overview-3").textContent).toContain("Never");
    expect(screen.getByTestId("overview-1").textContent).toContain("12");
  });

  it("sorts by a column, each way, and shows the flagged only when asked", async () => {
    fetchMock.mockImplementation(async () => json({ venues, quietDays: 14 }));
    render(<PlatformOverview />);
    await act(async () => {});
    const order = () => screen.getAllByTestId(/^overview-/).map((r) => r.getAttribute("data-testid"));
    // A count sorts the most first, then the other way.
    fireEvent.click(screen.getByRole("button", { name: "Bookings, 30 days" }));
    expect(order()).toEqual(["overview-1", "overview-2", "overview-3"]);
    fireEvent.click(screen.getByRole("button", { name: /Bookings, 30 days/ }));
    expect(order()).toEqual(["overview-3", "overview-2", "overview-1"]);
    fireEvent.click(screen.getByLabelText("Flagged only"));
    expect(order()).toEqual(["overview-3", "overview-2"]);
  });

  it("sorts names alphabetically and statuses live first", () => {
    expect(sortVenues(venues, "name", true).map((v) => v.name)).toEqual(["Busy Hall", "Draft Hall", "Quiet Hall"]);
    expect(sortVenues(venues, "status", true).map((v) => v.status)).toEqual(["live", "live", "draft"]);
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

const { router } = vi.hoisted(() => ({ router: { push: () => {}, replace: () => {}, refresh: () => {} } }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account" }));

import AccountHub from "../../src/app/account/AccountHub";
import { accountSummaryOf } from "../helpers/account-summary";
import RatingsPage from "../../src/app/ratings/page";
import { CantCome } from "../../src/components/CantCome";
import FamilySessions from "../../src/components/FamilySessions";
import ManagedPeople from "../../src/components/ManagedPeople";
import MyAttendance from "../../src/components/MyAttendance";
import { RegisterPanel, type RegisterKey } from "../../src/components/RegisterPanel";
import { LanguageProvider } from "../../src/components/Language";
import { translator } from "../../src/lib/i18n";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * The parent's screens (docs/features/programmes.md#cant-come-to-a-class, docs/features/booking.md#a-familys-sessions): can't come
 * on a class place (the page's own cancel before the cutoff, a notice after it, saying nothing is refunded), the family's sessions
 * with only their own children named, each child's links to their ratings and attendance and the reminder copy on their row, the
 * register saying an absence was the customer's word, and the account's bookings soonest first with a class named.
 */

let calls: { url: string; method: string; body: Record<string, unknown> | null; phone?: string }[];
type Route = (url: string, method: string) => unknown;
let route: Route = () => undefined;
const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 409, json: async () => body });

beforeEach(() => {
  calls = [];
  route = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string; headers?: HeadersInit }) => {
      const method = init?.method ?? "GET";
      // A booking's phone, where a read sends it: in its header, never the address (lib/booking-phone.ts).
      const phone = new Headers(init?.headers).get("X-Booking-Phone");
      calls.push({ url: String(url), method, body: init?.body ? JSON.parse(init.body) : null, ...(phone ? { phone } : {}) });
      return route(String(url), method) ?? json({});
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const show = async (node: React.ReactNode, locale: "en" | "ms" = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const state = (over: Record<string, unknown>) => ({ ok: true, bookingId: 7, stage: "notice", noticeGiven: false, booker: true, cutoffHours: 12, ...over });

describe("can't come on a class place", () => {
  it("after the cutoff, says nothing is refunded, asks first, and tells the venue", async () => {
    let given = false;
    route = (u, m) => {
      if (!u.startsWith("/api/my/bookings/absence")) return undefined;
      if (m === "POST") given = calls.at(-1)?.body?.withdraw !== true;
      return json({ cantCome: state({ noticeGiven: given }) });
    };
    const done = vi.fn();
    await show(<CantCome source={{ bookingId: 7 }} who="Aisha" onDone={done} />);
    expect(screen.getByTestId("cant-come").textContent).toContain("the venue is told Aisha can't come and the place is kept. Nothing is refunded.");
    // Asked in the page's own dialog, which says the place is kept and nothing is refunded; closing it tells nobody.
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Can't come" })));
    let dialog = screen.getByRole("dialog", { name: "Tell the venue Aisha can't come to this session?" });
    expect(dialog.textContent).toContain("The place is kept and nothing is refunded.");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Can't come" })));
    dialog = screen.getByRole("dialog", { name: "Tell the venue Aisha can't come to this session?" });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Can't come" })));
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/my/bookings/absence", method: "POST", body: { bookingId: 7 } });
    expect(done).toHaveBeenCalledWith(expect.stringContaining("marked excused in the register"));
    expect(screen.getByText("You told the venue Aisha can't come.")).toBeTruthy();
    // Taken back with a tap, no confirmation needed.
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Coming after all? Take it back" })));
    expect(calls.filter((c) => c.method === "POST").at(-1)?.body).toEqual({ bookingId: 7, withdraw: true });
  });

  it("before the cutoff, is the page's own cancel; by code and number on My Booking", async () => {
    route = (u) => (u === "/api/bookings/absence?code=MS-ABC" ? json({ cantCome: state({ stage: "cancel" }) }) : undefined);
    const cancel = vi.fn();
    await show(<CantCome source={{ code: "MS-ABC", phone: "0123" }} onCancel={cancel} />);
    expect(calls[0]).toMatchObject({ url: "/api/bookings/absence?code=MS-ABC", phone: "0123" });
    expect(screen.getByTestId("cant-come").textContent).toContain("can't come cancels this place, with the venue's usual refund");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Can't come" })));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("for a guardian who did not book it, says only whoever booked it can cancel; shows nothing once it has begun", async () => {
    route = (u) => (u.startsWith("/api/my/bookings/absence") ? json({ cantCome: state({ booker: false }) }) : undefined);
    await show(<CantCome source={{ bookingId: 7 }} who="Aisha" />, "ms");
    expect(screen.getByTestId("cant-come").textContent).toContain("Ditempah oleh orang lain: pusat dimaklumkan bahawa Aisha tidak dapat hadir.");
    route = (u) => (u.startsWith("/api/my/bookings/absence") ? json({ cantCome: state({ stage: "closed" }) }) : undefined);
    await show(<CantCome source={{ bookingId: 8 }} />);
    expect(screen.getAllByTestId("cant-come")).toHaveLength(1);
  });
});

describe("the account page", () => {
  const day = (k: number) => addDays(todayISO(), k);
  const row = (over: Record<string, unknown>) => ({
    id: 1, code: "MS-A", courtId: 3, classId: null, date: day(2), startHour: 18, endHour: 19, startMin: 1080, endMin: 1140, name: "Mum", phone: "0123000111", email: null,
    status: "confirmed", paymentStatus: "unpaid", totalPrice: 15, sharesPaid: 0, holdUntil: null, checkInToken: null, players: 1, courtName: "Pool 1", sport: "gym", venueId: 2,
    venueName: "Swim Club", venueArea: "PJ", venueAddress: "1 Jalan", venueTimeZone: "Asia/Kuala_Lumpur", venueCancelCutoffHours: 12, venueLateCancelKeep: null, venueLateGiveBack: false,
    venueStrikeLimit: null, reviewUrl: null, mostSpots: 1, seriesCode: null, payOnline: false, depositPercent: null, lastDate: day(14), classTitle: null, ...over,
  });

  it("lists bookings to come soonest first, names a class with its room, and offers can't come on a class place", async () => {
    const bookings = [
      row({ id: 3, code: "MS-LATER", date: day(9) }),
      row({ id: 2, code: "MS-CLASS", date: day(4), classId: 55, classTitle: "Junior swim", participantName: "Aisha" }),
      row({ id: 1, code: "MS-SOON", date: day(1) }),
      row({ id: 4, code: "MS-PAST", date: day(-3) }),
    ];
    route = (u) =>
      u.startsWith("/api/my/summary")
        ? json(accountSummaryOf(bookings, { user: { id: 1, name: "Mum", email: "mum@x.my", phone: "0123000111" } }))
        : u.startsWith("/api/my/bookings/absence?bookingId=2")
          ? json({ cantCome: state({ bookingId: 2 }) })
          : u.startsWith("/api/my/bookings")
            ? json({ bookings, refunds: [] })
            : json({ passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [] });
    // Account opens on its overview and shows one view at a time (#104, docs/features/booking.md#the-account-page).
    window.history.replaceState(null, "", "/account#coming-up");
    await show(<AccountHub />);
    const codes = within(screen.getByTestId("coming-up-bookings")).getAllByTestId(/^booking-card-/).map((e) => e.dataset.testid!.replace("booking-card-", ""));
    expect(codes).toEqual(["MS-SOON", "MS-CLASS", "MS-LATER"]);
    expect(screen.getByText(/Junior swim · Pool 1/)).toBeTruthy();
    // Only the class place asks; a court booking has none.
    expect(calls.filter((c) => c.url.startsWith("/api/my/bookings/absence")).map((c) => c.url)).toEqual(["/api/my/bookings/absence?bookingId=2"]);
    expect(screen.getByTestId("cant-come").textContent).toContain("Aisha can't come");
    // Past ones stay below.
    expect(screen.getByText("MS-PAST")).toBeTruthy();
  });

  it("lists a weekly booking once, its next week shown and the weeks after folded under it (B315)", async () => {
    const weekly = (id: number, k: number) => row({ id, code: `MS-WK${id}`, date: day(k), seriesCode: "SR-WEEKLY", courtName: "Court 2", sport: "badminton" });
    const bookings = [weekly(11, 1), weekly(12, 8), weekly(13, 15), row({ id: 5, code: "MS-SOLO", date: day(3) }), weekly(14, 22)];
    route = (u) =>
      u.startsWith("/api/my/summary")
        ? json(accountSummaryOf(bookings, { user: { id: 1, name: "Mum", email: "mum@x.my", phone: "0123000111" } }))
        : u.startsWith("/api/my/bookings")
          ? json({ bookings, refunds: [] })
          : json({ passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [] });
    window.history.replaceState(null, "", "/account#coming-up");
    await show(<AccountHub />);
    const list = within(screen.getByTestId("coming-up-bookings"));
    const folded = list.getByTestId("series-weeks-SR-WEEKLY");
    // The next week and the other booking are in the list; the three weeks after it are folded, and say how many and to when.
    const shown = list.getAllByTestId(/^booking-card-/).filter((e) => !folded.contains(e)).map((e) => e.dataset.testid!.replace("booking-card-", ""));
    expect(shown).toEqual(["MS-WK11", "MS-SOLO"]);
    expect(folded.tagName).toBe("DETAILS");
    expect((folded as HTMLDetailsElement).open).toBe(false);
    expect(folded.querySelector("summary")!.textContent).toContain("3 more weeks of this weekly booking");
    expect(within(folded).getAllByTestId(/^booking-card-/).map((e) => e.dataset.testid)).toEqual(["booking-card-MS-WK12", "booking-card-MS-WK13", "booking-card-MS-WK14"]);
    // Its renewal is asked about once, on the week it is listed by, not on a week folded away.
    expect(calls.filter((c) => c.url.startsWith("/api/bookings/renew?")).map((c) => c.url)).toEqual(["/api/bookings/renew?code=MS-WK11"]);
  });

  it("shows a family's sessions naming only the guardian's children, with can't come on one somebody else booked", async () => {
    route = (u) =>
      u === "/api/my/family"
        ? json({
            sessions: [
              { bookingId: 9, names: ["Aisha Rahman"], participantIds: [41], date: day(3), startMin: 1020, endMin: 1080, zone: "Asia/Kuala_Lumpur", venueName: "Swim Club", where: "Pool 1", classTitle: "Junior swim", sport: "gym", bookedByYou: false },
              { bookingId: 10, names: ["Aisha Rahman"], participantIds: [41], date: day(5), startMin: 600, endMin: 660, zone: "Asia/Kuala_Lumpur", venueName: "Swim Club", where: "Court 2", classTitle: null, sport: "badminton", bookedByYou: true },
            ],
            copies: [],
          })
        : u.startsWith("/api/my/bookings/absence?bookingId=9")
          ? json({ cantCome: state({ bookingId: 9, booker: false }) })
          : undefined;
    await show(<FamilySessions />);
    const items = screen.getAllByTestId("family-session");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("Aisha Rahman")).toBeTruthy();
    expect(items[0].textContent).toContain("Junior swim · Pool 1");
    expect(items[0].textContent).toContain("Booked by someone else");
    expect(within(items[0]).getByTestId("cant-come").textContent).toContain("Only whoever booked it can cancel it.");
    // The account's own booking is acted on from its own card: nothing here.
    expect(items[1].textContent).toContain("Booked by you");
    expect(within(items[1]).queryByTestId("cant-come")).toBeNull();
    expect(calls.filter((c) => c.url.includes("absence"))).toHaveLength(1);
  });

  it("keeps an authorised legacy account session link without starting guardian actions there", async () => {
    route = u => u === "/api/my/family" ? json({ sessions: [
      { bookingId: 29, names: ["Aisha Rahman"], participantIds: [41], date: day(3), startMin: 1020, endMin: 1080, zone: "Asia/Kuala_Lumpur", venueName: "Swim Club", where: "Pool 1", classTitle: "Junior swim", sport: "gym", bookedByYou: false },
    ] }) : undefined;
    await show(<FamilySessions linksOnly />);
    const item = screen.getByTestId("family-session");
    expect(item.id).toBe("family-session-29");
    expect(within(item).getByTestId("family-session-booking-link").getAttribute("href")).toBe("/my-booking#family-session-29");
    expect(within(item).queryByTestId("cant-come")).toBeNull();
    expect(calls.filter(c => c.url.includes("/absence"))).toEqual([]);
  });

  it("shows a child's lesson the other guardian booked as a lesson, with its coach (B144)", async () => {
    route = (u) =>
      u === "/api/my/family"
        ? json({
            sessions: [
              { bookingId: 11, names: ["Aisha Rahman"], participantIds: [41], date: day(4), startMin: 600, endMin: 660, zone: "Asia/Kuala_Lumpur", venueName: "Swim Club", where: "Court 1", classTitle: null, coachName: "Coach Ana", sport: "badminton", bookedByYou: false },
            ],
            copies: [],
          })
        : undefined;
    await show(<FamilySessions />);
    const [lesson] = screen.getAllByTestId("family-session");
    expect(lesson.textContent).toContain("Lesson with Coach Ana · Court 1");
  });

  it("shows nothing for an account that is nobody's guardian", async () => {
    route = (u) => (u === "/api/my/family" ? json({ sessions: [], copies: [] }) : undefined);
    await show(<FamilySessions />);
    expect(screen.queryByTestId("family-sessions")).toBeNull();
  });
});

describe("each child's row", () => {
  const PERSON = { id: 41, displayName: "Aisha", birthYear: 2013, relationship: "parent", authorityDeclaredAt: "", createdAt: "", archivedAt: null, otherGuardians: 1, linked: false, reminderCopy: false };

  it("links to their ratings and attendance, and turns the reminder copy on", async () => {
    route = (u, m) =>
      u.startsWith("/api/my/people?")
        ? json({ people: [PERSON], own: null, requests: { toAnswer: [], pending: [], paused: [], changes: [] } })
        : u === "/api/my/family" && m === "POST"
          ? json({ copies: [41] })
          : undefined;
    await show(<ManagedPeople />);
    const row = screen.getByTestId("family-child");
    expect(within(row).getByRole("link", { name: "Ratings" }).getAttribute("href")).toBe("/ratings?for=41");
    expect(within(row).getByRole("link", { name: "Attendance" }).getAttribute("href")).toBe("#attendance-41");
    const box = within(row).getByRole("checkbox", { name: /day-before reminder for Aisha's sessions that someone else books/ }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await act(async () => void fireEvent.click(box));
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/my/family", method: "POST", body: { participantId: 41, reminderCopy: true } });
    expect(box.checked).toBe(true);
  });

  it("the attendance link shows that child's alone, and an absence told in advance says so", async () => {
    window.history.replaceState(null, "", "/account#attendance-41");
    route = (u) =>
      u === "/api/my/attendance"
        ? json({
            attendance: [
              { date: "2026-11-20", startMin: 1020, kind: "class", title: "Junior swim", venue: "Swim Club", mark: "excused", forName: "Aisha", participantId: 41, told: true },
              { date: "2026-11-19", startMin: 1020, kind: "class", title: "Junior judo", venue: "Swim Club", mark: "present", forName: "Omar", participantId: 42, told: false },
              { date: "2026-11-18", startMin: 600, kind: "class", title: "Adult yoga", venue: "Swim Club", mark: "present", forName: null, participantId: null, told: false },
            ],
          })
        : undefined;
    await show(<MyAttendance />);
    const section = screen.getByTestId("my-attendance");
    expect(section.textContent).toContain("Showing one child's attendance.");
    expect(section.textContent).toContain("Junior swim");
    expect(section.textContent).toContain("Excused (told in advance)");
    expect(section.textContent).not.toContain("Junior judo");
    expect(section.textContent).not.toContain("Adult yoga");
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: "Show everyone's" })));
    expect(section.textContent).toContain("Junior judo");
  });

  it("the attendance link is never dead: with nothing recorded the place it lands on is there, and a child asked for says none, scrolled to", async () => {
    route = (u) => (u === "/api/my/attendance" ? json({ attendance: [] }) : undefined);
    await show(<MyAttendance />);
    expect(screen.getByTestId("my-attendance-anchor").id).toBe("attendance");
    expect(screen.queryByTestId("my-attendance")).toBeNull();

    const scrolled = vi.fn();
    const was = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrolled;
    onTestFinished(() => void (Element.prototype.scrollIntoView = was));
    await act(async () => {
      window.history.replaceState(null, "", "/account#attendance-41");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    const section = screen.getByTestId("my-attendance");
    expect(section.id).toBe("attendance");
    expect(section.textContent).toContain("Showing one child's attendance.");
    expect(scrolled).toHaveBeenCalled();
  });

  it("the ratings link shows that child's ratings alone", async () => {
    window.history.replaceState(null, "", "/ratings?for=41");
    const pool = (rating: number) => ({ venueId: 2, venueName: "Swim Club", sport: "badminton", format: "singles", rating, provisional: false, games: 12, wins: 6, draws: 0, losses: 6, form: [], earns: null, rankAfter: null });
    route = (u) =>
      u === "/api/my/ratings"
        ? json({
            ratings: { who: [{ participantId: null, name: null, pools: [pool(1500)] }, { participantId: 41, name: "Aisha", pools: [pool(1234)] }, { participantId: 42, name: "Omar", pools: [pool(1111)] }], teams: [] },
            rules: { start: 1500, provisionalGames: 10 },
          })
        : undefined;
    await show(<RatingsPage />);
    expect(screen.getByTestId("ratings-one").textContent).toContain("Showing one child's ratings.");
    expect(screen.getByRole("heading", { name: "For Aisha" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "For Omar" })).toBeNull();
    expect(screen.getAllByTestId("rating-pool").map((p) => p.textContent?.match(/\d{4}/)?.[0])).toEqual(["1234"]);
  });
});

describe("the register", () => {
  it("says an absence was told by the customer", async () => {
    const t = translator("en");
    const register = {
      session: { kind: "class", id: 5, title: "Junior swim", where: "Pool 1", date: "2026-11-24", startMin: 1020, endMin: 1080, seriesCode: null, cancelled: false },
      lines: [{ key: "p:9:41", name: "Aisha Rahman", walkIn: false, booked_for: true, bookingCode: null, phone: null, cancelled: false, mark: "excused", note: null, markedBy: null, markedAt: "", changes: 0, toldByCustomer: true }],
      phase: "early",
      canMark: false,
      canCorrect: false,
      canLock: false,
      locked: null,
      closesOn: "2026-12-08",
    };
    await show(
      <RegisterPanel
        load={async () => json({ register }) as unknown as Response}
        send={async () => json({}) as unknown as Response}
        say={(key: RegisterKey, vars) => t(`clsb.c.${key}`, vars)}
        errorText={(_d, f) => f}
      />
    );
    expect(screen.getByTestId("told-by-customer").textContent).toBe("Excused (told by the customer)");
    expect(screen.getByRole("button", { name: "Aisha Rahman: Excused" }).getAttribute("aria-pressed")).toBe("true");
  });
});

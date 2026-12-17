// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

const { router } = vi.hoisted(() => ({ router: { push: () => {}, replace: () => {}, refresh: () => {} } }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account" }));

import AccountHub from "../../src/app/account/AccountHub";
import { CantCome } from "../../src/components/CantCome";
import { LanguageProvider } from "../../src/components/Language";
import { MS } from "../../src/lib/i18n-ms";
import { TA } from "../../src/lib/i18n-ta";
import { ZH } from "../../src/lib/i18n-zh";
import { money } from "../../src/lib/region";
import { addDays, todayISO } from "../../src/lib/time";
import { accountSummaryOf } from "../helpers/account-summary";

/**
 * Giving up one session's class place from the can't-come card (docs/features/programmes.md#giving-up-one-sessions-place;
 * components/PlaceRelease.tsx): offered apart from *Can't come*, asked first in the page's own dialog saying exactly what it does on the
 * place's terms; given up, *Take the place back* while that is possible, or why not; a guardian who did not book it is told why not; the
 * account page keeps a place given up on view to take it back; the words in English, Malay, Chinese and Tamil.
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
      const phone = new Headers(init?.headers).get("X-Booking-Phone");
      calls.push({ url: String(url), method, body: init?.body ? JSON.parse(init.body) : null, ...(phone ? { phone } : {}) });
      return route(String(url), method) ?? json({});
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Locale = "en" | "ms" | "zh" | "ta";
const show = async (node: React.ReactNode, locale: Locale = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const open = (terms: Record<string, unknown> = {}) => ({ status: "open", terms: { paid: 20, pass: false, term: false, makeupLost: false, ...terms } });
const state = (over: Record<string, unknown>) => ({ ok: true, bookingId: 7, stage: "notice", noticeGiven: false, booker: true, cutoffHours: 12, makeup: null, move: null, release: open(), ...over });

describe("giving up the place from the can't-come card", () => {
  it("is offered apart from can't come, asks first saying nothing is refunded and what else happens, and gives it up", async () => {
    let given = false;
    route = (u, m) => {
      if (!u.startsWith("/api/my/bookings/absence")) return undefined;
      if (m === "POST") {
        given = true;
        return json({ offered: true, cantCome: state({ stage: "closed", release: { status: "released", takeBack: false, code: "RELEASE_OFFERED", error: "x" } }) });
      }
      return json({ cantCome: state(given ? { stage: "closed", release: { status: "released", takeBack: false, code: "RELEASE_OFFERED", error: "x" } } : {}) });
    };
    const done = vi.fn();
    await show(<CantCome source={{ bookingId: 7 }} onDone={done} />);
    // Can't come stays as it was; giving the place up is its own, separate button.
    expect(screen.getByRole("button", { name: "Can't come" })).toBeTruthy();
    expect(screen.getByTestId("place-release").textContent).toContain("You can give up this session's place.");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Give up this session's place" })));
    let dialog = screen.getByRole("dialog", { name: "Give up your place in this session?" });
    const lines = within(dialog).getAllByRole("listitem").map((li) => li.textContent);
    expect(lines).toEqual([
      `Nothing is refunded: the ${money(20)} paid stays with the venue, even if the venue later calls the session off.`,
      "The place goes to the class's waiting list first; if nobody is waiting, anyone can book it.",
      "You can take it back until the session starts, unless someone has been offered it or booked it by then.",
    ]);
    // Closing the dialog gives nothing up.
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Give up this session's place" })));
    dialog = screen.getByRole("dialog", { name: "Give up your place in this session?" });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Give up this session's place" })));
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/my/bookings/absence", method: "POST", body: { bookingId: 7, release: "give-up" } });
    expect(done).toHaveBeenCalledWith("Given up: the place has been offered to someone on the waiting list. Nothing is refunded.");
  });

  it("says a pass entry stays used, the rest of a term stays booked and a make-up is lost, for a child by name", async () => {
    route = (u) => (u.startsWith("/api/my/bookings/absence") ? json({ cantCome: state({ noticeGiven: true, release: open({ paid: 0, pass: true, term: true, makeupLost: true }) }) }) : undefined);
    await show(<CantCome source={{ bookingId: 7 }} who="Aisha" />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Give up this session's place" })));
    const dialog = screen.getByRole("dialog", { name: "Give up Aisha's place in this session?" });
    expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent).slice(0, 3)).toEqual([
      "Nothing is refunded: the pass entry used for it stays used, even if the venue later calls the session off.",
      "Only this session: the rest of the term stays booked.",
      "The make-up earned for this session is lost with the place.",
    ]);
  });

  it("given up: takes it back while possible, by code and number; once offered, says why not in Malay", async () => {
    route = (u, m) =>
      u.startsWith("/api/bookings/absence")
        ? json({ cantCome: state({ stage: m === "POST" ? "notice" : "closed", release: m === "POST" ? open() : { status: "released", takeBack: true } }) })
        : undefined;
    const done = vi.fn();
    await show(<CantCome source={{ code: "MS-REL", phone: "0123" }} heading="Junior swim · 12 Dec" onDone={done} />);
    expect(calls[0]).toMatchObject({ url: "/api/bookings/absence?code=MS-REL", phone: "0123" });
    const card = screen.getByTestId("cant-come-released");
    expect(card.textContent).toContain("Junior swim · 12 Dec");
    expect(card.textContent).toContain("You gave up your place in this session. Nothing was refunded.");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Changed your mind? Take the place back" })));
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/bookings/absence", method: "POST", body: { code: "MS-REL", phone: "0123", release: "take-back" } });
    expect(done).toHaveBeenCalledWith("Taken back: the place is yours again, as it was.");
  });

  it("once offered to the waiting list, says it can't be taken back, in Malay", async () => {
    route = (u) =>
      u.startsWith("/api/my/bookings/absence")
        ? json({ cantCome: state({ stage: "closed", release: { status: "released", takeBack: false, code: "RELEASE_OFFERED", error: "The place has been offered to someone on the waiting list, so it can't be taken back." } }) })
        : undefined;
    await show(<CantCome source={{ bookingId: 7 }} who="Hana" />, "ms");
    expect(screen.getByTestId("place-release-final").textContent).toBe(MS["err.RELEASE_OFFERED"]);
    expect(screen.getByTestId("cant-come-released").textContent).toContain("Anda telah melepaskan tempat Hana dalam sesi ini.");
    expect(screen.queryByRole("button", { name: MS["rel.takeBack"] })).toBeNull();
  });

  it("a guardian who did not book it is told only whoever booked it can give it up, beside the notice", async () => {
    route = (u) =>
      u.startsWith("/api/my/bookings/absence")
        ? json({ cantCome: state({ booker: false, release: { status: "not", code: "RELEASE_NOT_BOOKER", error: "Only whoever booked this place can give it up. You can still tell the venue they can't come." } }) })
        : undefined;
    await show(<CantCome source={{ bookingId: 7 }} who="Hana" />, "zh");
    expect(screen.getByTestId("place-release-not").textContent).toBe(ZH["err.RELEASE_NOT_BOOKER"]);
    expect(screen.queryByTestId("place-release")).toBeNull();
    expect(screen.getByRole("button", { name: ZH["abs.cantCome"] })).toBeTruthy();
  });

  it("before the cutoff, nothing of it is shown: cancelling is the way", async () => {
    route = (u) => (u.startsWith("/api/my/bookings/absence") ? json({ cantCome: state({ stage: "cancel", release: null }) }) : undefined);
    await show(<CantCome source={{ bookingId: 7 }} onCancel={() => {}} />);
    expect(screen.queryByTestId("place-release")).toBeNull();
  });

  it.each([
    ["en", "Not coming, and happy for someone else to have the place? You can give up this session's place.", "Give up this session's place", "Give up your place in this session?"],
    ["ms", MS["rel.offer"], MS["rel.giveUp"], MS["rel.confirmTitleYou"]],
    ["zh", ZH["rel.offer"], ZH["rel.giveUp"], ZH["rel.confirmTitleYou"]],
    ["ta", TA["rel.offer"], TA["rel.giveUp"], TA["rel.confirmTitleYou"]],
  ] as [Locale, string, string, string][])("says it in the reader's language (%s)", async (locale, offer, button, title) => {
    route = (u) => (u.startsWith("/api/my/bookings/absence") ? json({ cantCome: state({}) }) : undefined);
    await show(<CantCome source={{ bookingId: 7 }} />, locale);
    expect(screen.getByTestId("place-release").textContent).toContain(offer);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: button })));
    expect(screen.getByRole("dialog", { name: title })).toBeTruthy();
    if (locale !== "en") expect(offer).not.toBe("Not coming, and happy for someone else to have the place? You can give up this session's place.");
  });
});

describe("the account page", () => {
  const day = (k: number) => addDays(todayISO(), k);
  const row = (over: Record<string, unknown>) => ({
    id: 1, code: "MS-A", courtId: 3, classId: null, date: day(2), startHour: 18, endHour: 19, startMin: 1080, endMin: 1140, name: "Mum", phone: "0123000111", email: null,
    status: "confirmed", paymentStatus: "paid", totalPrice: 20, sharesPaid: 0, holdUntil: null, checkInToken: null, players: 1, courtName: "Pool 1", sport: "gym", venueId: 2,
    venueName: "Swim Club", venueArea: "PJ", venueAddress: "1 Jalan", venueTimeZone: "Asia/Kuala_Lumpur", venueCancelCutoffHours: 12, venueLateCancelKeep: null, venueLateGiveBack: false,
    venueStrikeLimit: null, reviewUrl: null, mostSpots: 1, seriesCode: null, payOnline: false, depositPercent: null, lastDate: day(14), classTitle: null, ...over,
  });

  it("keeps a class place given up on view, to take it back, while the card for any other cancellation shows nothing", async () => {
    const bookings = [
      row({ id: 5, code: "MS-GAVE", date: day(1), classId: 55, classTitle: "Junior swim", status: "cancelled" }),
      row({ id: 6, code: "MS-CANC", date: day(2), classId: 56, classTitle: "Adult swim", status: "cancelled" }),
      row({ id: 7, code: "MS-OLD", date: day(-2), classId: 57, classTitle: "Old swim", status: "cancelled" }),
    ];
    route = (u) =>
      u.startsWith("/api/my/summary")
        ? json(accountSummaryOf(bookings, { user: { id: 1, name: "Mum", email: "mum@x.my", phone: "0123000111" } }))
        : u.startsWith("/api/my/bookings/absence?bookingId=5")
          ? json({ cantCome: state({ bookingId: 5, stage: "closed", release: { status: "released", takeBack: true } }) })
          : u.startsWith("/api/my/bookings/absence?bookingId=6")
            ? json({ cantCome: state({ bookingId: 6, stage: "closed", release: null }) })
            : u.startsWith("/api/my/bookings")
              ? json({ bookings, refunds: [] })
              : json({ passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [] });
    // Account opens on its overview and shows one view at a time (#104, docs/features/booking.md#the-account-page).
    window.history.replaceState(null, "", "/account#coming-up");
    await show(<AccountHub />);
    // Only the class places still to come are asked about; one over is not.
    expect(calls.filter((c) => c.url.startsWith("/api/my/bookings/absence")).map((c) => c.url).sort()).toEqual(["/api/my/bookings/absence?bookingId=5", "/api/my/bookings/absence?bookingId=6"]);
    const given = screen.getAllByTestId("cant-come-released");
    expect(given).toHaveLength(1);
    expect(given[0].textContent).toContain("Junior swim");
    expect(within(given[0]).getByRole("button", { name: "Changed your mind? Take the place back" })).toBeTruthy();
  });
});

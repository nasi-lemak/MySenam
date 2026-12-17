// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

const { router } = vi.hoisted(() => ({ router: { push: () => {}, replace: vi.fn(), refresh: () => {} } }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account" }));

import AccountHub from "../../src/app/account/AccountHub";
import { accountSectionForHash, LazySection, SETTLE_MS } from "../../src/app/account/sections";
import ManagedPeople from "../../src/components/ManagedPeople";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";
import { accountSummaryOf } from "../helpers/account-summary";

/**
 * The account as the customer's hub (docs/features/booking.md#the-account-page; the redesign audit's section 4):
 * Coming up, Money, Family and Settings & data in that order, with a menu of them; each booking saying who it is for,
 * what it is and how it is paid, and that it carries an open game, whose time changes through the game (PLY-07);
 * cancelling asked in a dialog from the cancellation's preview (FAM-07, PLY-06), and the money sections read again
 * after (FAM-09); Money and Family drawn only near the screen, in space kept for them (FAM-15, SYS-P2); and a person's
 * consequential choices in a sheet, each asked in a dialog (SYS-A8, FAM-16).
 */

type Init = { method?: string; body?: string };
let calls: { url: string; method: string; body: Record<string, unknown> | null }[];
let route: (url: string, init?: Init) => unknown;
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  calls = [];
  route = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: Init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body) : null });
      return route(String(url), init) ?? json({ passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [] });
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const show = async (node: React.ReactNode) => {
  await act(async () => void render(<LanguageProvider locale="en">{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const fetched = (part: string) => calls.filter((c) => c.url.includes(part)).length;

const tomorrow = addDays(todayISO(), 1);
const row = (over: Record<string, unknown> = {}) => ({
  id: 7,
  code: "MS-HUB001",
  courtId: 3,
  classId: null,
  date: tomorrow,
  startHour: 18,
  endHour: 19,
  startMin: 1080,
  endMin: 1140,
  name: "Bala",
  phone: "0123000111",
  email: null,
  status: "confirmed",
  paymentStatus: "paid",
  paidVia: "credit",
  totalPrice: 20,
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
  venueCancelCutoffHours: 0,
  venueLateCancelKeep: null,
  venueLateGiveBack: false,
  venueStrikeLimit: null,
  reviewUrl: null,
  mostSpots: 4,
  seriesCode: null,
  payOnline: true,
  depositPercent: null,
  lastDate: addDays(todayISO(), 14),
  participantName: null,
  ...over,
});

describe("the hub's parts", () => {
  it("are Coming up, Money, Family and Settings & data, in that order, each linked from the menu at the top", async () => {
    window.history.replaceState(null, "", "/account#coming-up");
    await show(<AccountHub initial={accountSummaryOf([row()], { money: { credit: [{ venueId: 2, venueName: "Arena", balance: 35 }], perVenue: true, passes: 1, memberships: 0, receipts: 2 }, family: { people: 2, toAnswer: 1 } })} />);
    const parts = [...document.querySelectorAll("section#coming-up, section#money, section#family, section#settings")].map((s) => s.id);
    expect(parts).toEqual(["coming-up", "money", "family", "settings"]);
    const menu = within(screen.getByRole("navigation", { name: "Parts of this page" }));
    expect(menu.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Your personal account", "#overview"],
      ["Settings & data", "#settings"],
      ["Saved venues", "#saved-venues"],
      ["Money", "#money"],
      ["Family", "#family"],
      ["Coming up", "#coming-up"],
    ]);
    // The headlines come from the summary, before any section's own detail.
    expect(screen.getByTestId("money-headline").textContent).toContain("Arena credit RM35");
    expect(screen.getByTestId("family-headline").textContent).toContain("People you book for: 2");
    // Nothing asked again of who is signed in, nor of the bookings: the summary had them.
    expect(fetched("/api/auth/me")).toBe(0);
    expect(fetched("/api/my/summary")).toBe(0);
    expect(fetched("/api/my/bookings")).toBe(0);
  });

  it("sends the competitions entered and not over to Play, where they are listed (staging walk, decided 15 December 2026)", async () => {
    window.history.replaceState(null, "", "/account#coming-up");
    await show(<AccountHub initial={accountSummaryOf([row()])} />);
    const line = screen.getByTestId("competitions-on-play");
    expect(line.closest("section#coming-up")).toBeTruthy();
    expect(line.textContent).toContain("The tournaments, box leagues and ladders you have entered are on Play.");
    expect(within(line).getByRole("link", { name: "Your competitions on Play" }).getAttribute("href")).toBe("/play#your-competitions");
  });

  it("points to plans on Play instead of listing separate plan destinations on Account", async () => {
    window.history.replaceState(null, "", "/account#coming-up");
    await show(<AccountHub initial={accountSummaryOf([row()])} />);
    expect(screen.getByTestId("account-plans-on-play").getAttribute("href")).toBe("/play#your-plans");
    expect(document.querySelector('a[href="/my-plans"]')).toBeNull();
    expect(document.querySelector('a[href="/make-it-happen#saved"]')).toBeNull();
  });

  it("says when there is no money on the account, rather than nothing", async () => {
    await show(<AccountHub initial={accountSummaryOf([])} />);
    expect(screen.getByTestId("money-headline").textContent).toContain("No credit, passes or memberships on this account yet.");
  });

  it("reads the summary once when the server did not draw it, and sends somebody signed out to sign in", async () => {
    route = (u) => (u.startsWith("/api/my/summary") ? json({ error: "Please sign in." }, 401) : undefined);
    await show(<AccountHub />);
    expect(fetched("/api/my/summary")).toBe(1);
    expect(router.replace).toHaveBeenCalledWith("/login");
  });
});

describe("focused account views", () => {
  it("opens legacy links in their containing view", () => {
    for (const [hash, view] of [
      ["#people", "family"], ["#attendance-12", "family"], ["#pmy-guardian", "family"],
      ["#favourites", "saved-venues"], ["#your-usual-title", "saved-venues"],
      ["#family-session-7", "coming-up"], ["#booking-7", "coming-up"],
      ["#waitlist", "coming-up"], ["#money", "money"], ["#profile-title", "settings"],
      ["#%ZZ", "coming-up"], ["", "overview"], ["#overview", "overview"],
    ]) expect(accountSectionForHash(hash)).toBe(view);
  });

  it("preserves legacy routine links as a Home shortcut without fetching recommendations on Account", async () => {
    window.history.replaceState(null, "", "/account#your-usual-title");
    route = u => u === "/api/my/venues" ? json({ venues: [{ id: 97, name: "Residents Hall", area: "PJ" }] }) : undefined;
    await show(<AccountHub initial={accountSummaryOf([row()])} />);
    await settle();
    const section = within(screen.getByTestId("hub-saved-venues"));
    const shortcut = section.getByTestId("account-routine-on-home");
    expect(shortcut.getAttribute("href")).toBe("/");
    expect(document.getElementById("your-usual")).toBe(shortcut);
    expect(document.getElementById("your-usual-title")).toBeTruthy();
    expect(section.getByRole("link", { name: /Residents Hall/ }).getAttribute("href")).toBe("/venue/97");
    expect(fetched("/api/my/usual")).toBe(0);
    expect(screen.getByRole("link", { name: "Saved venues" }).getAttribute("aria-current")).toBe("location");
  });

  it("opens a personal overview by default without mounting the sporting dashboard, then retains discovery in Coming up", async () => {
    await show(<AccountHub initial={accountSummaryOf([])} />);
    const overview = within(screen.getByTestId("account-overview"));
    expect(overview.getByRole("link", { name: "My Booking" }).getAttribute("href")).toBe("/my-booking");
    expect(overview.getByRole("link", { name: "Play" }).getAttribute("href")).toBe("/play");
    expect(screen.queryByTestId("account-activity-empty")).toBeNull();
    expect(fetched("/api/my/family")).toBe(0);
    expect(fetched("/api/my/waitlist")).toBe(0);
    await act(async () => {
      window.location.hash = "coming-up";
      window.dispatchEvent(new Event("hashchange"));
    });
    await settle();
    expect(screen.queryByTestId("account-overview")).toBeNull();
    expect(screen.getByTestId("account-activity-empty").textContent).toContain("Ready for your first activity?");
    expect(screen.getByRole("link", { name: "Book a court" }).getAttribute("href")).toBe("/");
    expect(screen.getByTestId("hub-money").hasAttribute("hidden")).toBe(true);
    await act(async () => {
      window.location.hash = "money";
      window.dispatchEvent(new Event("hashchange"));
    });
    await settle();
    expect(screen.getByRole("link", { name: "Money" }).getAttribute("aria-current")).toBe("location");
    expect(document.getElementById("coming-up")?.hidden).toBe(true);
    expect(screen.getByTestId("hub-money").hidden).toBe(false);
  });

  it("opens the saved-venues deep link without showing bookings and retains private venue access", async () => {
    window.history.replaceState(null, "", "/account#saved-venues");
    route = (u) => u === "/api/my/venues" ? json({ venues: [{ id: 27, name: "Residents Court", area: "PJ" }] }) : undefined;
    await show(<AccountHub initial={accountSummaryOf([row()])} />);
    await settle();
    expect(screen.getByTestId("hub-saved-venues").hidden).toBe(false);
    expect(document.getElementById("coming-up")).toBeNull();
    expect(screen.getByTestId("hub-money").hidden).toBe(true);
    expect(screen.getByRole("link", { name: /Residents Court/ }).getAttribute("href")).toBe("/venue/27");
    expect(screen.getByRole("link", { name: "Saved venues" }).getAttribute("aria-current")).toBe("location");
    expect(fetched("/api/my/wallet")).toBe(0);
  });
});

describe("venue entry in account settings", () => {
  it.each([
    { listVenue: true, staffWorkspace: false, href: "/list-your-venue", name: "List your venue" },
    { listVenue: true, staffWorkspace: true, href: "/admin", name: "Open venue workspace" },
    { listVenue: false, staffWorkspace: true, href: "/admin", name: "Open venue workspace" },
    { listVenue: false, staffWorkspace: false, href: null, name: "" },
  ])("keeps the appropriate business entry in settings only: $href", async ({ listVenue, staffWorkspace, href, name }) => {
    await show(<AccountHub initial={accountSummaryOf([])} listVenue={listVenue} staffWorkspace={staffWorkspace} />);
    await act(async () => {
      window.location.hash = "settings";
      window.dispatchEvent(new Event("hashchange"));
    });
    await settle();
    if (href) {
      expect(within(screen.getByTestId("account-venue-entry")).getByRole("link", { name }).getAttribute("href")).toBe(href);
      expect(within(screen.getByTestId("account-venue-entry")).getAllByRole("link")).toHaveLength(1);
      // In Settings & data, and nowhere else on the page.
      expect(screen.getAllByTestId("account-venue-entry")).toHaveLength(1);
      expect(screen.getByTestId("account-venue-entry").closest("section")?.id).toBe("settings");
    } else expect(screen.queryByTestId("account-venue-entry")).toBeNull();
  });
});

async function openBookingActions(code = "MS-HUB001") {
  const details = within(screen.getByTestId(`booking-card-${code}`)).getByTestId("account-booking-actions") as HTMLDetailsElement;
  await act(async () => { details.open = true; });
}

describe("a booking on the hub", () => {
  beforeEach(() => window.history.replaceState(null, "", "/account#coming-up"));
  it("keeps management folded by default and provides a direct booking link", async () => {
    await show(<AccountHub initial={accountSummaryOf([row()])} />);
    const card = within(screen.getByTestId("booking-card-MS-HUB001"));
    const details = card.getByTestId("account-booking-actions") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(card.getByTestId("manage-booking-MS-HUB001").getAttribute("href")).toBe("/my-booking?code=MS-HUB001");
    expect(details.contains(card.getByTestId("manage-booking-MS-HUB001"))).toBe(false);
    await openBookingActions();
    expect(within(details).getByRole("button", { name: "Cancel booking" })).toBeTruthy();
  });

  it("keeps the held booking notice visible outside the folded management actions", async () => {
    await show(<AccountHub initial={accountSummaryOf([row({ paymentStatus: "unpaid", holdUntil: "2030-05-01 10:45:00" })])} />);
    const card = within(screen.getByTestId("booking-card-MS-HUB001"));
    const details = card.getByTestId("account-booking-actions") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.contains(card.getByTestId("hold-notice"))).toBe(false);
  });
  it("says who it is for, what it is and how it is paid", async () => {
    await show(
      <AccountHub
        initial={accountSummaryOf([row({ participantName: "Arjun", classId: 55, classTitle: "Junior swim", courtName: "Pool 1", paidVia: "credit" })])}
      />
    );
    const card = within(screen.getByTestId("booking-card-MS-HUB001"));
    expect(card.getByText("For Arjun")).toBeTruthy();
    expect(card.getByText(/Junior swim · Pool 1/)).toBeTruthy();
    expect(card.getByTestId("booking-paid").textContent).toBe("RM20 · Paid with credit");
  });

  it("carrying an open game others joined, says so and changes its time through the game, never the booking's own tool", async () => {
    await show(<AccountHub initial={accountSummaryOf([row({ openGameId: 4, openGamePlayers: 2 })])} />);
    const card = within(screen.getByTestId("booking-card-MS-HUB001"));
    expect(card.getByTestId("carries-game-MS-HUB001").getAttribute("href")).toBe("/games/mine?game=4");
    await openBookingActions();
    expect(card.getByTestId("move-game-MS-HUB001").getAttribute("href")).toBe("/games/mine?game=4");
    expect(card.queryByRole("button", { name: "Change date or time" })).toBeNull();
  });

  it("with a game nobody has joined yet, keeps its own change of time", async () => {
    await show(<AccountHub initial={accountSummaryOf([row({ openGameId: 4, openGamePlayers: 0 })])} />);
    const card = within(screen.getByTestId("booking-card-MS-HUB001"));
    expect(card.getByTestId("carries-game-MS-HUB001")).toBeTruthy();
    await openBookingActions();
    expect(card.queryByTestId("move-game-MS-HUB001")).toBeNull();
    expect(card.getByRole("button", { name: "Change date or time" })).toBeTruthy();
  });
});

describe("cancelling from the hub", () => {
  beforeEach(() => window.history.replaceState(null, "", "/account#coming-up"));
  it("asks in a dialog saying where the money goes and the game it calls off; kept, nothing is cancelled", async () => {
    route = (u, init) =>
      u === "/api/my/bookings/cancel" && init?.method === "POST"
        ? json({ preview: { refund: 20, kept: 0, late: false, keptPercent: null, how: "credit", game: { id: 4, told: 2 } } })
        : undefined;
    await show(<AccountHub initial={accountSummaryOf([row({ openGameId: 4, openGamePlayers: 1 })])} />);
    await openBookingActions();
    await act(async () => void within(screen.getByTestId("booking-card-MS-HUB001")).getByRole("button", { name: "Cancel booking" }).click());
    await settle();
    const dialog = screen.getByRole("dialog", { name: "Cancel this booking?" });
    const said = within(dialog).getByTestId("cancel-consequences").textContent;
    expect(said).toContain("RM20 goes back to your Arena credit at once, with a credit note.");
    expect(said).toContain("This also calls off your open game on it: 2 players in it or waiting are told");
    expect(calls.find((c) => c.url === "/api/my/bookings/cancel")?.body).toEqual({ bookingId: 7, preview: true });
    await act(async () => void within(dialog).getByRole("button", { name: "Keep it" }).click());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.filter((c) => c.url === "/api/my/bookings/cancel" && !c.body?.preview)).toEqual([]);
  });

  it("confirmed, cancels, says so, and reads the bookings and the money sections again", async () => {
    const before = accountSummaryOf([row()], { money: { credit: [{ venueId: 2, venueName: "Arena", balance: 15 }], perVenue: true, passes: 0, memberships: 0, receipts: 1 } });
    const after = accountSummaryOf([{ ...row(), status: "cancelled" }], { money: { credit: [{ venueId: 2, venueName: "Arena", balance: 35 }], perVenue: true, passes: 0, memberships: 0, receipts: 1 } });
    route = (u, init) => {
      if (u === "/api/my/bookings/cancel" && init?.method === "POST")
        return JSON.parse(init.body!).preview ? json({ preview: { refund: 20, kept: 0, late: false, keptPercent: null, how: "credit", game: null } }) : json({ kept: 0, refunds: [] });
      if (u.startsWith("/api/my/summary")) return json(after);
      return undefined;
    };
    await show(<AccountHub initial={before} />);
    await act(async () => {
      window.location.hash = "money";
      window.dispatchEvent(new Event("hashchange"));
    });
    await settle();
    const wallet = fetched("/api/my/wallet");
    const passes = fetched("/api/my/passes");
    expect(wallet).toBeGreaterThan(0);
    await act(async () => {
      window.location.hash = "coming-up";
      window.dispatchEvent(new Event("hashchange"));
    });
    await settle();
    await openBookingActions();
    await act(async () => void within(screen.getByTestId("booking-card-MS-HUB001")).getByRole("button", { name: "Cancel booking" }).click());
    await settle();
    await act(async () => void within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel booking" }).click());
    await settle();
    await settle();
    expect(screen.getByTestId("booking-notice").textContent).toBe("Booking cancelled.");
    expect(fetched("/api/my/summary")).toBe(1);
    // The credit, passes and memberships read again, so they show the credit back (FAM-09).
    expect(fetched("/api/my/wallet")).toBeGreaterThan(wallet);
    expect(fetched("/api/my/passes")).toBeGreaterThan(passes);
    expect(screen.getByTestId("money-headline").textContent).toContain("Arena credit RM35");
    expect(screen.queryByTestId("booking-card-MS-HUB001")).toBeNull();
  });
});

describe("a part drawn only near the screen", () => {
  let observers: { callback: IntersectionObserverCallback; el: Element | null }[];
  beforeEach(() => {
    observers = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        entry: { callback: IntersectionObserverCallback; el: Element | null };
        constructor(callback: IntersectionObserverCallback) {
          this.entry = { callback, el: null };
          observers.push(this.entry);
        }
        observe(el: Element) {
          this.entry.el = el;
        }
        disconnect() {}
        unobserve() {}
        takeRecords() {
          return [];
        }
      }
    );
  });

  it("keeps its space and fetches nothing until it comes near, then draws its detail", async () => {
    await show(
      <LazySection id="money" title="Money" reserve={420} headline={<p>Arena credit RM35</p>}>
        <p>the detail</p>
      </LazySection>
    );
    const part = screen.getByTestId("hub-money");
    expect(part.dataset.state).toBe("waiting");
    expect(part.style.minHeight).toBe("420px");
    expect(screen.getByRole("heading", { name: "Money" })).toBeTruthy();
    expect(screen.getByText("Arena credit RM35")).toBeTruthy();
    expect(screen.queryByText("the detail")).toBeNull();
    await act(async () => observers[0].callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(part.dataset.state).toBe("shown");
    expect(part.style.minHeight).toBe("");
    expect(screen.getByText("the detail")).toBeTruthy();
  });

  describe("once its detail is drawn (B137)", () => {
    let sized: (() => void)[];
    /** Where the detail ends, measured from the section's top: jsdom draws no layout, so the test says. */
    let detailBottom: number;
    beforeEach(() => {
      sized = [];
      detailBottom = 0;
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(callback: () => void) {
            sized.push(callback);
          }
          observe() {}
          disconnect() {}
          unobserve() {}
        }
      );
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        const bottom = this.dataset.testid?.startsWith("hub-") ? 0 : detailBottom;
        return { top: 0, bottom, height: bottom, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });
    /** Comes near the screen; the clock is the test's from here. */
    const near = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await act(async () => observers[0].callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    };

    it("keeps its place while its parts are still asking for what they show, and lets it go once they are still", async () => {
      await show(
        <LazySection id="money" title="Money" reserve={420}>
          <p>the detail</p>
        </LazySection>
      );
      const part = screen.getByTestId("hub-money");
      await near();
      // Drawn, its parts not yet filled: the place is kept, rather than falling to the heading and climbing back.
      expect(screen.getByText("the detail")).toBeTruthy();
      expect(part.style.minHeight).toBe("420px");
      // A part fills, smaller than the place: still kept, and the wait starts again.
      detailBottom = 200;
      await act(async () => sized[0]());
      await act(async () => void vi.advanceTimersByTime(SETTLE_MS - 1));
      expect(part.style.minHeight).toBe("420px");
      // Still for long enough: let go, in one step.
      await act(async () => void vi.advanceTimersByTime(1));
      expect(part.style.minHeight).toBe("");
    });

    it("lets its place go at once when the detail fills it, when nothing moves", async () => {
      await show(
        <LazySection id="money" title="Money" reserve={420}>
          <p>the detail</p>
        </LazySection>
      );
      const part = screen.getByTestId("hub-money");
      await near();
      expect(part.style.minHeight).toBe("420px");
      detailBottom = 480;
      await act(async () => sized[0]());
      expect(part.style.minHeight).toBe("");
    });
  });

  it("is drawn at once when the address asks for it or a place inside it", async () => {
    window.history.replaceState(null, "", "/account#attendance-12");
    await show(
      <LazySection id="family" title="Family" reserve={300} anchors={["people", "attendance"]}>
        <p>the people</p>
      </LazySection>
    );
    expect(screen.getByText("the people")).toBeTruthy();
  });

  it("on the hub, Money and Family wait while Coming up is drawn, and nothing of theirs is fetched", async () => {
    window.history.replaceState(null, "", "/account#coming-up");
    await show(<AccountHub initial={accountSummaryOf([row()], { family: { people: 1, toAnswer: 0 } })} />);
    expect(screen.getByTestId("booking-card-MS-HUB001")).toBeTruthy();
    expect(screen.getByTestId("hub-money").dataset.state).toBe("waiting");
    expect(screen.getByTestId("hub-family").dataset.state).toBe("waiting");
    expect(Number.parseInt(screen.getByTestId("hub-family").style.minHeight)).toBeGreaterThan(0);
    expect(fetched("/api/my/wallet")).toBe(0);
    expect(fetched("/api/my/people")).toBe(0);
  });
});

describe("a person's consequential choices", () => {
  const PERSON = { id: 41, displayName: "Aisha", birthYear: 2015, relationship: "parent", authorityDeclaredAt: "", createdAt: "", archivedAt: null, otherGuardians: 0, linked: false, reminderCopy: false };
  beforeEach(() => {
    route = (u, init) =>
      u.startsWith("/api/my/people") && (init?.method ?? "GET") === "GET"
        ? json({ people: [PERSON], own: null, requests: { toAnswer: [], pending: [], paused: [], changes: [] } })
        : u === "/api/my/people" && init?.method === "PATCH"
          ? json({ ok: true })
          : undefined;
  });

  it("sit in the person's sheet as buttons, each asked in a dialog; the add form is folded", async () => {
    await show(<ManagedPeople />);
    expect(screen.queryByRole("button", { name: "Stop managing" })).toBeNull();
    expect((screen.getByText("Add another person").closest("details") as HTMLDetailsElement).open).toBe(false);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "More for Aisha" })));
    const sheet = within(screen.getByRole("dialog", { name: "More for Aisha" }));
    await act(async () => void fireEvent.click(sheet.getByRole("button", { name: "Stop managing" })));
    const asked = screen.getByRole("dialog", { name: "Stop managing Aisha?" });
    await act(async () => void fireEvent.click(within(asked).getByRole("button", { name: "Not now" })));
    expect(calls.filter((c) => c.method === "PATCH")).toEqual([]);

    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "More for Aisha" })));
    await act(async () => void fireEvent.click(within(screen.getByRole("dialog", { name: "More for Aisha" })).getByRole("button", { name: "Stop being their guardian" })));
    const end = screen.getByRole("dialog", { name: "Stop being Aisha's guardian?" });
    fireEvent.change(within(end).getByLabelText("Why? (optional, kept with the record)"), { target: { value: "Moved abroad" } });
    await act(async () => void fireEvent.click(within(end).getByRole("button", { name: "Stop being their guardian" })));
    await settle();
    expect(calls.find((c) => c.method === "PATCH")).toEqual({ url: "/api/my/people", method: "PATCH", body: { id: 41, end: true, reason: "Moved abroad" } });
  });
});

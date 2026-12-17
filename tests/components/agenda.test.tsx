// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/account" }));

import AccountHub from "../../src/app/account/AccountHub";
import { Agenda, AGENDA_SHOWN } from "../../src/app/account/Agenda";
import { LanguageProvider } from "../../src/components/Language";
import { buildAgenda, ME, participantPerson, type AgendaEntry } from "../../src/lib/agenda";
import { translator, type Locale } from "../../src/lib/i18n";
import { addDays, todayISO } from "../../src/lib/time";
import { accountSummaryOf } from "../helpers/account-summary";

/**
 * *Your agenda* at the top of the account's *Coming up* (src/app/account/Agenda.tsx; docs/features/booking.md#your-agenda;
 * PLY-13): one list in time order, each item a link to its own page saying what, when (the day in words), where and for
 * whom; both items of a clash marked and saying what they clash with, nothing offered to cancel; drawn from the summary,
 * with no request of its own.
 */

const KL = "Asia/Kuala_Lumpur";
const tomorrow = addDays(todayISO(KL), 1);
const arjun = participantPerson(12, "Arjun");

function entry(key: string, startMin: number, endMin: number, over: Partial<AgendaEntry> = {}): AgendaEntry {
  return {
    key,
    kind: "court",
    event: null,
    classTitle: null,
    coachName: null,
    court: "Court 1",
    venueName: "Arena",
    sport: "badminton",
    date: tomorrow,
    startMin,
    endMin,
    zone: KL,
    people: [ME],
    link: `/account#${key}`,
    bookingId: null,
    hosting: false,
    ...over,
  };
}

const week = () =>
  buildAgenda([
    entry("booking-1", 17 * 60, 18 * 60, { bookingId: 1, link: "/account#booking-1" }),
    entry("game-4", 17 * 60 + 30, 18 * 60 + 30, { kind: "game", court: "Court 2", link: "/games?game=4", bookingId: 9 }),
    entry("booking-2", 17 * 60, 18 * 60, { kind: "class", classTitle: "Junior swim", court: "Pool 1", people: [arjun], bookingId: 2, link: "/account#family-session-2" }),
    entry("booking-3", 18 * 60, 19 * 60, { bookingId: 3, link: "/account#booking-3", people: [ME, arjun], hosting: true }),
    entry("tournament-7", 9 * 60, 10 * 60, { kind: "match", event: "Club Open", court: "Court 3", date: addDays(tomorrow, 2), link: "/tournaments/5#match-7" }),
  ]);

let calls: string[];
beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(String(url));
      const body = { passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [], sessions: [], copies: [], matches: [] };
      return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = async (node: React.ReactNode, locale: Locale = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};

describe("your agenda", () => {
  it("is at the top of Coming up, in time order, each a link to its page saying what, when, where and for whom", async () => {
    // Account opens on its overview and shows one view at a time (#104, docs/features/booking.md#the-account-page).
    window.history.replaceState(null, "", "/account#coming-up");
    await show(<AccountHub initial={accountSummaryOf([], { agenda: week() })} />);
    const comingUp = document.querySelector("section#coming-up")!;
    const agenda = within(comingUp as HTMLElement).getByTestId("agenda");
    expect(within(agenda).getByRole("heading", { name: "Your agenda" })).toBeTruthy();
    const rows = within(agenda).getAllByTestId("agenda-item");
    const links = rows.map((r) => within(r).getByRole("link"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/account#booking-1", "/account#family-session-2", "/games?game=4", "/account#booking-3", "/tournaments/5#match-7"]);
    expect(links[0].textContent).toContain("Court 1");
    expect(links[0].textContent).toContain("Tomorrow, 5:00 PM – 6:00 PM");
    expect(links[0].textContent).toContain("Arena · You");
    expect(links[1].textContent).toContain("Junior swim · Pool 1");
    expect(links[1].textContent).toContain("For Arjun");
    expect(links[2].textContent).toContain("Open game · Court 2");
    expect(links[3].textContent).toContain("Court 1 · you host an open game on it");
    expect(links[3].textContent).toContain("You and Arjun");
    expect(links[4].textContent).toContain("Club Open: match · Court 3");
    // The day in words, never an ISO date.
    expect(agenda.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("marks both of a clash for the same person and says what with; a child's class at the same time is no clash for the parent", async () => {
    await show(<Agenda t={translator("en")} items={week()} />);
    const rows = screen.getAllByTestId("agenda-item");
    const clashing = rows.filter((r) => r.dataset.clash === "yes");
    // The parent's 5:00 court and the 5:30 game; the game and the 6:00 court. The 6:00 court only touches the 5:00 ones.
    expect(clashing.map((r) => r.querySelector("a")!.getAttribute("href"))).toEqual(["/account#booking-1", "/games?game=4", "/account#booking-3"]);
    expect(clashing[0].textContent).toContain("Clash");
    expect(clashing[0].textContent).toContain("Clashes with Open game · Court 2, Tomorrow, 5:30 PM – 6:30 PM");
    expect(clashing[1].textContent).toContain("Clashes with Court 1, Tomorrow, 5:00 PM – 6:00 PM");
    // The 6:00 booking is for the parent and the child; the clash is the parent's: said for whom.
    expect(rows[3].textContent).toContain("Clashes with Open game · Court 2, Tomorrow, 5:30 PM – 6:30 PM (You)");
    expect(screen.getByTestId("agenda-clash-summary").textContent).toContain("Nothing has been changed or cancelled");
    // Only said: nothing to cancel or move from here.
    expect(screen.queryByRole("button", { name: /cancel/i })).toBeNull();
  });

  it("shows the first eight, then all on asking, and says so to a screen reader", async () => {
    const many = buildAgenda(Array.from({ length: AGENDA_SHOWN + 3 }, (_, i) => entry(`booking-${i + 1}`, 8 * 60 + i * 60, 8 * 60 + i * 60 + 60, { bookingId: i + 1 })));
    await show(<Agenda t={translator("en")} items={many} />);
    expect(screen.getAllByTestId("agenda-item")).toHaveLength(AGENDA_SHOWN);
    const more = screen.getByRole("button", { name: `Show all ${AGENDA_SHOWN + 3}` });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(more.getAttribute("aria-controls")).toBe("agenda-list");
    await act(async () => void fireEvent.click(more));
    expect(screen.getAllByTestId("agenda-item")).toHaveLength(AGENDA_SHOWN + 3);
    expect(screen.getByRole("button", { name: "Show fewer" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("is not there when nothing is coming, and asks the server nothing of its own", async () => {
    await show(<AccountHub initial={accountSummaryOf([])} />);
    expect(screen.queryByTestId("agenda")).toBeNull();
    expect(calls.filter((u) => u.includes("agenda") || u.includes("/api/my/summary"))).toEqual([]);
  });

  it("speaks the reader's language", async () => {
    await show(<Agenda t={translator("ms")} items={week()} />);
    expect(screen.getByRole("heading", { name: "Agenda anda" })).toBeTruthy();
    expect(screen.getAllByTestId("agenda-item")[0].textContent).toContain("Esok, 5:00 PM – 6:00 PM");
    expect(screen.getAllByTestId("agenda-item")[1].textContent).toContain("Untuk Arjun");
  });
});

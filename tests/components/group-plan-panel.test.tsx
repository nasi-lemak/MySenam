// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }) }));

import { GroupPlanPanel } from "../../src/components/GroupPlanPanel";
import { LanguageProvider } from "../../src/components/Language";
import type { GroupPlanView } from "../../src/lib/group-plans";
import type { CourtProposalView } from "../../src/lib/group-plan-court";

/**
 * The shared plan page as a friend and as its organiser (docs/features/group-planning.md): one link, the dates and
 * votes first, the court and its status next, the organiser's tools apart and only for the organiser; a WhatsApp share
 * of the plan's own link; nothing that books, pays or names anybody.
 */
afterEach(cleanup);

const id = "a".repeat(36);
function plan(over: Partial<GroupPlanView> = {}): GroupPlanView {
  return {
    id, choices: { sport: "badminton", area: "Petaling Jaya", fromHour: 18, toHour: 21, minutes: 60, people: 4 },
    options: [
      { date: "2027-03-01", votes: 2, path: "/search?sport=badminton&date=2027-03-01", past: false },
      { date: "2027-03-02", votes: 1, path: "/search?sport=badminton&date=2027-03-02", past: false },
    ],
    closed: false, selected: null, linked: false, revision: 0, pollRevision: 0, owner: false, voted: null, ...over,
  };
}
const booked: CourtProposalView = { venueName: "Arena", courtName: "Court 2", startMin: 1080, endMin: 1140, path: null, state: "confirmed", calendarAvailable: true, gameAvailable: false };
const show = (p: GroupPlanView, proposal: CourtProposalView | null = null) =>
  render(<LanguageProvider locale="en"><GroupPlanPanel plan={p} proposal={proposal} /></LanguageProvider>);

describe("the shared plan page", () => {
  it("lets a friend vote and share the plan on WhatsApp, with no organiser tools", () => {
    show(plan());
    expect(screen.getAllByRole("button", { name: "Vote for this date" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Pick this date" })).toBeNull();
    expect(screen.queryByTestId("plan-organiser")).toBeNull();
    const share = screen.getByRole("link", { name: "Share on WhatsApp" }) as HTMLAnchorElement;
    expect(new URL(share.href).hostname).toBe("wa.me");
    expect(new URL(share.href).searchParams.get("text")).toContain(`/plan/${id}`);
  });

  it("gives the organiser one way to pick a date, and no way to close the poll without one", () => {
    show(plan({ owner: true }));
    expect(screen.getAllByRole("button", { name: "Pick this date" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /close voting/i })).toBeNull();
  });

  it("lets the organiser share a booking made before any court was suggested", () => {
    show(plan({ owner: true, closed: true, selected: 0 }));
    const tools = screen.getByTestId("plan-organiser");
    expect(within(tools).getByRole("button", { name: "Show the group my booking" })).toBeTruthy();
    expect(within(tools).getByRole("button", { name: "Find a court for this date" })).toBeTruthy();
    expect(screen.getByText("No court suggested yet.")).toBeTruthy();
  });

  it("shows friends a confirmed booking with calendar links, and no booking code, price or payment controls", () => {
    const { container } = show(plan({ closed: true, selected: 0, linked: true }), booked);
    expect(screen.getByRole("status").textContent).toContain("Booked");
    expect(screen.getByText("Arena · Court 2")).toBeTruthy();
    expect((screen.getByRole("link", { name: "Download calendar event" }) as HTMLAnchorElement).getAttribute("href")).toBe(`/api/plans/${id}/calendar?format=ics`);
    expect(screen.queryByTestId("plan-organiser")).toBeNull();
    expect(screen.queryByRole("link", { name: "Pay your share" })).toBeNull();
    expect(container.textContent).not.toMatch(/RM|code/i);
  });

  it("offers the organiser the same-link restart once the booking no longer stands", () => {
    show(plan({ owner: true, closed: true, selected: 0, linked: true }), { ...booked, state: "unavailable", calendarAvailable: false });
    expect(screen.getByRole("status").textContent).toContain("changed or been cancelled");
    const tools = screen.getByTestId("plan-organiser");
    expect(within(tools).getAllByRole("button", { name: /^Restart this plan for/ })).toHaveLength(2);
    expect(within(tools).getByRole("button", { name: "Start new poll" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Download calendar event" })).toBeNull();
  });

  it("puts sending the link first, counts one player as one, and marks the date voted for in words", () => {
    const { container } = show(plan({ voted: 0, choices: { ...plan().choices, people: 1 } }));
    const share = screen.getByRole("link", { name: "Share on WhatsApp" });
    const firstDate = screen.getAllByRole("heading", { level: 2 })[0];
    expect(share.compareDocumentPosition(firstDate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.textContent).toContain("1 player");
    expect(container.textContent).not.toContain("1 players");
    expect(screen.getByText("Your vote")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Vote for this date" })).toHaveLength(1);
  });

  it("gives the organiser's suggested court one clear next step: booking it", () => {
    show(plan({ owner: true, closed: true, selected: 0 }), { ...booked, state: "proposed", path: "/venue/1?court=2", calendarAvailable: false });
    const tools = screen.getByTestId("plan-organiser");
    const book = within(tools).getByRole("link", { name: "Book this court" });
    expect(book.className).toContain("bg-primary");
    expect(within(tools).getByRole("button", { name: "Show the group my booking" }).className).not.toContain("bg-primary");
  });
});

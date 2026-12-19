// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }) }));

import { GroupPlanPanel } from "../../src/components/GroupPlanPanel";
import { LanguageProvider } from "../../src/components/Language";
import type { OwnerRecruitmentView } from "../../src/lib/group-plan-recruitment-view";
import type { GroupPlanView } from "../../src/lib/group-plans";
import type { GroupPlanInterestView } from "../../src/lib/group-plan-interest";
import type { CourtProposalView } from "../../src/lib/group-plan-court";
import type { GroupPlanPaymentShareView } from "../../src/lib/group-plan-payment-share";
import { friendNext, organiserNext, planStage } from "../../src/lib/group-plan-stage";

/**
 * The shared plan page as a friend and as its organiser (docs/features/group-planning.md#what-each-stage-asks): one
 * link; at each stage one next action for the organiser, in a card only they see, and for a friend the status line and,
 * once booked, the session with its calendar entry; a friend never sees the organiser's unfinished work; a WhatsApp
 * share whose text says where the plan stands; nothing that books, pays or names anybody.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const id = "a".repeat(36);
function plan(over: Partial<GroupPlanView> = {}): GroupPlanView {
  return {
    id, choices: { sport: "badminton", area: "Petaling Jaya", fromHour: 18, toHour: 21, minutes: 60, people: 4 },
    options: [
      { date: "2027-03-01", votes: 2, path: "/search?sport=badminton&date=2027-03-01", past: false },
      { date: "2027-03-02", votes: 1, path: "/search?sport=badminton&date=2027-03-02", past: false },
    ],
    closed: false, selected: null, linked: false, revision: 0, pollRevision: 0, owner: false, voted: null,
    voting: "casual", canVote: "yes", ...over,
  };
}
const noVotes = (p: GroupPlanView) => ({ ...p, options: p.options.map(o => ({ ...o, votes: 0 })) });
const booked: CourtProposalView = {
  venueName: "Arena", courtName: "Court 2", startMin: 1080, endMin: 1140, path: null, state: "confirmed", calendarAvailable: true, gameAvailable: false,
  venueAddress: "1 Jalan Arena, Petaling Jaya", arrivalPath: "/venue/7#getting-here",
};
const suggested: CourtProposalView = { ...booked, state: "proposed", path: "/venue/7?court=2", calendarAvailable: false, venueAddress: null, arrivalPath: null };
const changed: CourtProposalView = { ...booked, state: "unavailable", calendarAvailable: false, venueAddress: null, arrivalPath: null };
const show = (p: GroupPlanView, proposal: CourtProposalView | null = null, extra: { paymentShare?: GroupPlanPaymentShareView; bookingReady?: boolean; interest?: GroupPlanInterestView | null; recruitment?: OwnerRecruitmentView } = {}) =>
  render(<LanguageProvider locale="en"><GroupPlanPanel plan={p} proposal={proposal} {...extra}><p>Follow switch</p></GroupPlanPanel></LanguageProvider>);
const whatsappText = (name = "Share on WhatsApp") => new URL((screen.getByRole("link", { name }) as HTMLAnchorElement).href).searchParams.get("text")!;
const nextStep = () => within(screen.getByTestId("plan-organiser")).getByRole("heading", { level: 2 }).textContent;

describe("non-binding pre-booking interest", () => {
  it("shows only the organiser's total and keeps the court search as the primary action", () => {
    show(plan({ closed: true, selected: 0, owner: true }), null, { interest: { owner: true, count: 3 } });
    expect(within(screen.getByTestId("plan-organiser")).getByText("Interested accounts: 3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "I'm interested" })).toBeNull();
  });

  it("lets a friend express interest without showing the aggregate or proposed court", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    show(plan({ closed: true, selected: 0, revision: 2 }), suggested, { interest: { owner: false, mine: false, access: "yes" } });
    expect(screen.getByText(/not a reservation or a payment commitment/i)).toBeTruthy();
    expect(screen.queryByText("Interested accounts: 3")).toBeNull();
    expect(screen.queryByText("Arena · Court 2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "I'm interested" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(`/api/plans/${id}/interest`, expect.objectContaining({
      method: "POST", body: JSON.stringify({ interested: true, revision: 2 }),
    })));
  });

  it("offers withdrawal of a recorded response and does not display the check after booking", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    show(plan({ closed: true, selected: 0 }), null, { interest: { owner: false, mine: true, access: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "Withdraw interest" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(`/api/plans/${id}/interest`, expect.objectContaining({
      method: "POST", body: JSON.stringify({ interested: false, revision: 0 }),
    })));
    cleanup();
    show(plan({ closed: true, selected: 0, linked: true }), booked, { interest: { owner: false, mine: true, access: "yes" } });
    expect(screen.queryByRole("heading", { name: "Interested in playing?" })).toBeNull();
  });
});

describe("each stage's one next action", () => {
  it("reads the stage from the plan and the court, and names one action for each side", () => {
    const closed = plan({ closed: true, selected: 0 });
    expect(planStage(plan(), null)).toBe("voting");
    expect(planStage(plan({ closed: true }), null)).toBe("closedNoDate");
    expect(planStage(closed, null)).toBe("dateChosen");
    expect(planStage(closed, suggested)).toBe("courtSuggested");
    expect(planStage({ ...closed, linked: true }, booked)).toBe("booked");
    expect(planStage({ ...closed, linked: true }, changed)).toBe("changed");
    expect(planStage({ ...closed, linked: true }, null)).toBe("changed");
    expect(planStage({ ...closed, options: closed.options.map(o => ({ ...o, past: true })) }, null)).toBe("over");
    expect(organiserNext("voting", noVotes(plan()))).toBe("share");
    expect(organiserNext("voting", plan())).toBe("pickDate");
    expect(organiserNext("dateChosen", closed)).toBe("findCourt");
    expect(organiserNext("dateChosen", closed, true)).toBe("showBooking");
    expect(organiserNext("courtSuggested", closed)).toBe("bookCourt");
    expect(organiserNext("courtSuggested", closed, true)).toBe("showBooking");
    expect(organiserNext("booked", closed)).toBe("tellGroup");
    expect(organiserNext("changed", closed)).toBe("rearrange");
    expect(friendNext("voting", plan())).toBe("vote");
    expect(friendNext("voting", plan({ voted: 1 }))).toBe("waitForDate");
    expect(friendNext("voting", plan({ voting: "verified", canVote: "signIn" }))).toBe("signInToVote");
    expect(friendNext("voting", plan({ voting: "verified", canVote: "confirmEmail" }))).toBe("confirmEmailToVote");
    expect(friendNext("dateChosen", closed)).toBe("waitForBooking");
    expect(friendNext("courtSuggested", closed)).toBe("waitForBooking");
    expect(friendNext("booked", closed)).toBe("addToCalendar");
    expect(friendNext("changed", closed)).toBe("doNotTravel");
  });

  it("organiser, poll just made: send it to the group, with the voting mode still open to choose", () => {
    show(noVotes(plan({ owner: true })));
    expect(nextStep()).toBe("Your next step: send the poll to your group");
    const tools = screen.getByTestId("plan-organiser");
    expect(within(tools).getByRole("link", { name: "Share on WhatsApp" }).className).toContain("bg-primary");
    expect(screen.getAllByRole("link", { name: "Share on WhatsApp" })).toHaveLength(1);
    expect(within(tools).getByText("Voting: anyone with the link, counted once per browser.")).toBeTruthy();
    expect(within(tools).getByRole("button", { name: "Allow only one vote per signed-in account" })).toBeTruthy();
    expect(whatsappText()).toBe(`Which day works for Badminton? Vote here: ${window.location.origin}/plan/${id}`);
  });

  it("organiser, votes in: pick the leading date, with no way to change the voting mode any more", () => {
    show(plan({ owner: true }));
    expect(nextStep()).toBe("Your next step: pick the date");
    const tools = screen.getByTestId("plan-organiser");
    expect(within(tools).getByText(/Most votes so far: .*1 Mar.* \(2\)\./)).toBeTruthy();
    expect(within(tools).getByRole("button", { name: /^Pick .*1 Mar/ }).className).toContain("bg-primary");
    expect(screen.getAllByRole("button", { name: "Pick this date" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /close voting/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Allow only one vote per signed-in account" })).toBeNull();
  });

  it("friend, voting: vote is the primary action; the casual poll says honestly it cannot stop a second vote", () => {
    show(plan());
    const votes = screen.getAllByRole("button", { name: "Vote for this date" });
    expect(votes).toHaveLength(2);
    expect(votes[0].className).toContain("bg-primary");
    expect(screen.getByText(/counted once per browser, so this cannot guarantee one vote per person/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pick this date" })).toBeNull();
    expect(screen.queryByTestId("plan-organiser")).toBeNull();
    const share = screen.getByRole("link", { name: "Share on WhatsApp" }) as HTMLAnchorElement;
    expect(new URL(share.href).hostname).toBe("wa.me");
    expect(whatsappText()).toContain(`/plan/${id}`);
  });

  it("friend, verified poll: signed out is asked to sign in, unconfirmed to confirm the email, and neither gets a vote button", () => {
    show(plan({ voting: "verified", canVote: "signIn" }));
    expect((screen.getByRole("link", { name: "Sign in to vote" }) as HTMLAnchorElement).getAttribute("href")).toBe(`/login?next=${encodeURIComponent(`/plan/${id}`)}`);
    expect(screen.queryByRole("button", { name: "Vote for this date" })).toBeNull();
    expect(screen.getByText(/One vote per account/)).toBeTruthy();
    cleanup();
    show(plan({ voting: "verified", canVote: "confirmEmail" }));
    expect(screen.getByText(/yours is not confirmed yet/)).toBeTruthy();
    expect((screen.getByRole("link", { name: "Confirm it with a link sent to your email" }) as HTMLAnchorElement).getAttribute("href")).toBe("/forgot-password");
    expect(screen.queryByRole("button", { name: "Vote for this date" })).toBeNull();
    cleanup();
    show(plan({ voting: "verified", canVote: "yes" }));
    expect(screen.getAllByRole("button", { name: "Vote for this date" })).toHaveLength(2);
  });

  it("puts sending the link first, shows only a headcount the organiser chose, and marks the date voted for in words", () => {
    const { container } = show(plan({ voted: 0, choices: { ...plan().choices, people: 1 } }));
    const share = screen.getByRole("link", { name: "Share on WhatsApp" });
    const firstDate = screen.getAllByRole("heading", { level: 2 })[0];
    expect(share.compareDocumentPosition(firstDate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 1 is the search's "not asked" (B300): no "1 player" the organiser never chose.
    expect(container.textContent).not.toMatch(/\b1 player/);
    expect(screen.getByText("Your vote")).toBeTruthy();
    expect(screen.getByText(/^You voted for .*1 Mar.*You can change your vote/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Vote for this date" })).toHaveLength(1);
  });

  it("shows a headcount the organiser chose, and the plan's own name above its sport (B300)", () => {
    const { container } = show(plan({ name: "Thursday crew", choices: { ...plan().choices, people: 4 } }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Thursday crew");
    expect(container.textContent).toContain("4 players");
    expect(container.textContent).toMatch(/Badminton/);
  });

  it("organiser, date picked: find a court is the primary action, and a booking made first can still be shown", () => {
    show(plan({ owner: true, closed: true, selected: 0 }));
    expect(screen.getByRole("status").textContent).toMatch(/^You picked .*Nothing is booked yet/);
    expect(nextStep()).toMatch(/^Your next step: book a court for /);
    const tools = screen.getByTestId("plan-organiser");
    expect(within(tools).getByRole("button", { name: "Find a court for this date" }).className).toContain("bg-primary");
    expect(within(tools).getByRole("button", { name: "Show the group my booking" }).className).not.toContain("bg-primary");
    expect(screen.getByText("No court suggested yet.")).toBeTruthy();
  });

  it("organiser who has booked: showing the booking becomes the one primary action", () => {
    show(plan({ owner: true, closed: true, selected: 0 }), suggested, { bookingReady: true });
    expect(nextStep()).toBe("Your next step: show the group your booking");
    const tools = screen.getByTestId("plan-organiser");
    const buttons = within(tools).getAllByRole("button", { name: "Show the group my booking" });
    expect(buttons).toHaveLength(1);
    expect(buttons[0].className).toContain("bg-primary");
    expect(within(tools).queryByRole("link", { name: "Book this court" })).toBeNull();
  });

  it("gives the organiser's suggested court one clear next step: booking it", () => {
    show(plan({ owner: true, closed: true, selected: 0 }), suggested);
    expect(nextStep()).toBe("Your next step: book the court");
    const tools = screen.getByTestId("plan-organiser");
    const book = within(tools).getByRole("link", { name: "Book this court" });
    expect(book.className).toContain("bg-primary");
    expect(within(tools).getByRole("button", { name: "Show the group my booking" }).className).not.toContain("bg-primary");
  });

  it("friend, date picked or court suggested: told plainly the organiser still needs to book, and shown none of the organiser's work", () => {
    for (const proposal of [null, suggested]) {
      const { container } = show(plan({ closed: true, selected: 0 }), proposal);
      expect(screen.getByRole("status").textContent).toMatch(/it is\. Not booked yet: the organiser still needs to book a court, so do not go to a venue yet\.$/);
      expect(container.textContent).not.toContain("Arena");
      expect(screen.queryByRole("link", { name: "Book this court" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Check live courts" })).toBeNull();
      expect(screen.queryByRole("button", { name: /court/i })).toBeNull();
      expect(screen.queryByRole("button", { name: "Vote for this date" })).toBeNull();
      expect(whatsappText()).toMatch(/^Badminton on .*1 Mar.*\. Not booked yet; the court and time will be on this link: /);
      // The follow switch is offered next, before the dates.
      const follow = screen.getByText("Follow switch");
      expect(follow.compareDocumentPosition(screen.getAllByRole("heading", { level: 2 })[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      cleanup();
    }
  });

  it("friend, booked: the session first (venue, court, date, time, address, how to get there) with the calendar as the action, and no code, price or payment controls", () => {
    const { container } = show(plan({ closed: true, selected: 0, linked: true }), booked);
    expect(screen.getByRole("status").textContent).toContain("Booked");
    const session = screen.getByRole("region", { name: "The booked game" });
    expect(within(session).getByText("Arena · Court 2")).toBeTruthy();
    expect(within(session).getByText("1 Jalan Arena, Petaling Jaya")).toBeTruthy();
    expect((within(session).getByRole("link", { name: "How to get there" }) as HTMLAnchorElement).getAttribute("href")).toBe("/venue/7#getting-here");
    const calendar = within(session).getByRole("link", { name: "Add to calendar" }) as HTMLAnchorElement;
    expect(calendar.getAttribute("href")).toBe(`/api/plans/${id}/calendar?format=ics`);
    expect(calendar.className).toContain("bg-primary");
    expect(session.compareDocumentPosition(screen.getByRole("link", { name: "Share on WhatsApp" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("plan-organiser")).toBeNull();
    expect(screen.queryByRole("link", { name: "Pay your share" })).toBeNull();
    expect(container.textContent).not.toMatch(/RM|code/i);
    expect(whatsappText()).toMatch(/^Booked: Badminton on .*1 Mar.*, 6.*7.*, at Arena \(Court 2\)\. Details and calendar: /);
  });

  it("friend, booked with the cost shared: Pay your share sits with the session", () => {
    show(plan({ closed: true, selected: 0, linked: true }), booked, { paymentShare: { published: true, canEnable: false, canDisable: false } });
    const session = screen.getByRole("region", { name: "The booked game" });
    expect((within(session).getByRole("link", { name: "Pay your share" }) as HTMLAnchorElement).getAttribute("href")).toBe(`/api/plans/${id}/payment-share`);
  });

  it("organiser, booked: tell the group is the primary action, the calendar secondary", () => {
    show(plan({ owner: true, closed: true, selected: 0, linked: true }), booked, { paymentShare: { published: false, canEnable: true, canDisable: false } });
    expect(nextStep()).toBe("Your next step: tell the group it is booked");
    const tools = screen.getByTestId("plan-organiser");
    expect(within(tools).getByRole("link", { name: "Tell the group on WhatsApp" }).className).toContain("bg-primary");
    expect(screen.getByRole("link", { name: "Add to calendar" }).className).not.toContain("bg-primary");
    expect(whatsappText("Tell the group on WhatsApp")).toContain("Booked: Badminton");
  });

  it("organiser, booked with a game: friends pay their share in the game, with a link to it, not on a split it cannot have (B299)", () => {
    show(plan({ owner: true, closed: true, selected: 0, linked: true }), { ...booked, gameAvailable: true }, { paymentShare: { published: false, canEnable: false, canDisable: false } });
    const tools = screen.getByTestId("plan-organiser");
    expect(within(tools).queryByText(/split the cost on Manage booking and payments first/)).toBeNull();
    const inGame = within(tools).getByTestId("plan-shares-in-game");
    expect(inGame.textContent).toContain("friends pay their share in the game");
    expect(within(inGame).getByRole("link", { name: "Open group game" }).getAttribute("href")).toBe(`/api/plans/${id}/game`);
  });

  it("D8: turning Pay your share on says first, exactly, what the link's holders will see, and sends nothing until agreed", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    show(plan({ owner: true, closed: true, selected: 0, linked: true }), booked, { paymentShare: { published: false, canEnable: true, canDisable: false } });
    fireEvent.click(screen.getByRole("button", { name: "Put the pay-your-share link on this plan" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/including anyone it is forwarded to/)).toBeTruthy();
    expect(within(dialog).getAllByRole("listitem").map(li => li.textContent)).toEqual([
      "your first name", "the venue, court, date and time", "the amount of one share", "how many shares are paid",
    ]);
    expect(within(dialog).getByText(/Never your phone number, email, booking code or who has paid/)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Put the pay-your-share link on this plan" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Put the pay-your-share link on this plan" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/plans/${id}/payment-share`);
    expect(JSON.parse(init.body as string)).toEqual({ enabled: true, revision: 0 });
  });

  it("organiser, booking changed: arranging a replacement is the next step, on the plan's own dates or a fresh poll", () => {
    show(plan({ owner: true, closed: true, selected: 0, linked: true }), changed);
    expect(screen.getByRole("status").textContent).toContain("changed or been cancelled");
    expect(nextStep()).toBe("Rearrange this game");
    const tools = screen.getByTestId("plan-organiser");
    const restarts = within(tools).getAllByRole("button", { name: /^Restart this plan for/ });
    expect(restarts).toHaveLength(2);
    expect(restarts[0].className).toContain("bg-primary");
    expect(within(tools).getByRole("button", { name: "Start new poll" })).toBeTruthy();
    expect(within(tools).getByRole("link", { name: "The old booking and its refund are on My Booking" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Add to calendar" })).toBeNull();
  });

  it("friend, booking changed: told not to travel, with no calendar and the organiser's recovery hidden", () => {
    show(plan({ closed: true, selected: 0, linked: true }), changed);
    expect(screen.getByRole("status").textContent).toContain("Check with the organiser before you travel");
    expect(screen.queryByRole("link", { name: "Add to calendar" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Restart/ })).toBeNull();
    expect(whatsappText()).toBe(`Our Badminton booking has changed. Please do not travel yet. Updates here: ${window.location.origin}/plan/${id}`);
  });

  it("after a restart, a friend is told a replacement is coming, then that the calendar entry replaces the old one", () => {
    show(plan({ closed: true, selected: 1, revision: 1 }));
    expect(screen.getByText(/arranging a replacement. Do not travel/)).toBeTruthy();
    cleanup();
    show(plan({ closed: true, selected: 1, revision: 1, linked: true }), booked);
    expect(screen.getByText(/replacement booking is confirmed/)).toBeTruthy();
    expect(screen.getByText(/Adding it again replaces the old entry/)).toBeTruthy();
  });

  it("counts the original votes kept after a restart in proper plurals (staging: \"1 original votes\")", () => {
    const restarted = plan({ closed: true, selected: 1, revision: 1, pollRevision: 0 });
    const { container } = show({ ...restarted, options: [{ ...restarted.options[0], votes: 1 }, { ...restarted.options[1], votes: 2 }] });
    expect(screen.getByText("1 original vote")).toBeTruthy();
    expect(screen.getByText("2 original votes")).toBeTruthy();
    expect(container.textContent).not.toContain("1 original votes");
    cleanup();
    show(plan({ voted: null }));
    expect(screen.getByText("Votes: 2")).toBeTruthy();
    expect(screen.getByText("Votes: 1")).toBeTruthy();
  });

  it("a plan whose date has passed offers nothing to do", () => {
    const past = plan({ owner: true, closed: true, selected: 0 });
    show({ ...past, options: past.options.map(o => ({ ...o, past: true })) });
    expect(screen.getByRole("status").textContent).toBe("This plan's date has passed.");
    expect(screen.queryByRole("link", { name: "Share on WhatsApp" })).toBeNull();
    expect(within(screen.getByTestId("plan-organiser")).queryAllByRole("button")).toHaveLength(0);
  });
});

describe("private recruitment controls", () => {
  const held: OwnerRecruitmentView = {
    request: { requestId: 1, venueId: 7, venueName: "Arena", courtId: 2, courtName: "Court 2",
      date: "2027-03-01", startMin: 1080, endMin: 1140, minutes: 30, state: "held",
      requestExpiresAtMs: Date.now() + 600_000, grantExpiresAtMs: Date.now() + 1_800_000 },
    candidate: null, checkout: null, bookingCode: null, bookingState: null, used: true,
  };
  it("never displays the organiser's recruitment grant to a friend", () => {
    show(plan({ closed: true, selected: 0 }), suggested, { recruitment: held });
    expect(screen.queryByTestId("recruitment-owner")).toBeNull();
    expect(screen.queryByText("Court temporarily held")).toBeNull();
  });
  it("replaces the ordinary court checkout while a hold is active", () => {
    show(plan({ owner: true, closed: true, selected: 0 }), suggested, { recruitment: held });
    expect(screen.getByTestId("recruitment-owner")).toBeTruthy();
    expect(screen.getByText("Court temporarily held")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Book this court" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Continue to payment" })).toBeNull();
    expect(screen.getByRole("button", { name: "Release court" })).toBeTruthy();
  });
});

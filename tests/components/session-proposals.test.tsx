// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { ProposalConsent } from "../../src/components/play/ProposalConsent";
import { ProposeButton } from "../../src/components/play/ProposeButton";
import { SessionPlayers } from "../../src/components/play/SessionPlayers";
import { SessionProposals } from "../../src/components/play/SessionProposals";
import { MakeItHappenAlternatives } from "../../src/components/play/MakeItHappenAlternatives";
import type { ProposalView, SessionCandidate } from "../../src/lib/session-proposals";
import type { Alternative } from "../../src/lib/make-it-happen-alternatives";

/**
 * The screens of sessions proposed between two players and of alternatives when nothing matches
 * (docs/features/matchmaking.md#sessions-proposed-between-two-players, #when-nothing-matches): each control sends the
 * one action it names; a block is confirmed first; the proposer sees where to book and which booking to open; an
 * alternative leads with what it changes and links with every detail carried; long names wrap rather than push the page
 * sideways on a phone.
 */

let calls: { url: string; body: Record<string, unknown> }[];
let status: number;

beforeEach(() => {
  calls = [];
  status = 200;
  refresh.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    return { ok: status < 400, status, json: async () => (status < 400 ? { id: "p", status: "agreed" } : { code: "PROPOSAL_LIMIT" }) };
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const session = { venueId: 1, venue: "Arena Damansara", courtId: 2, court: "Court 3", startMin: 19 * 60, minutes: 60, price: 40, share: 20 };
const proposal = (over: Partial<ProposalView> = {}): ProposalView => ({
  id: "a".repeat(36), role: "invitee", status: "proposed", other: { name: "Aina R.", level: "intermediate" },
  sport: "badminton", area: "Petaling Jaya", date: "2026-12-22", fromHour: 19, toHour: 20, session,
  reasons: [{ code: "BOTH_FREE", points: 0, vars: { date: "2026-12-22", from: 19, to: 20 } }, { code: "LEVEL_SAME", points: 25, vars: { level: "intermediate" } }],
  expiresAt: "2026-12-21T11:00:00.000Z", expires: { date: "2026-12-21", minute: 19 * 60 }, ...over,
});

describe("the request's own yes to proposals", () => {
  it("turns proposals on and off for that request, and says a party of more is not proposed to anybody", async () => {
    const { unmount } = render(<ProposalConsent id="x" on={false} people={1} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Let compatible players propose a session with me" })));
    expect(calls).toEqual([{ url: "/api/my/play-intents", body: { action: "proposals", id: "x", on: true } }]);
    expect(refresh).toHaveBeenCalled();
    unmount();
    const off = render(<ProposalConsent id="x" on={true} people={1} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop proposals for this request" })));
    expect(calls[1].body).toEqual({ action: "proposals", id: "x", on: false });
    expect(screen.getByText("Compatible players can suggest a session for this request.")).toBeTruthy();
    off.unmount();
    render(<ProposalConsent id="x" on={false} people={2} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Sessions are suggested only for a request for one person.")).toBeTruthy();
  });
});

describe("players who want the same session", () => {
  it("shows a first name and initial, the reasons and the court, and proposes that session", async () => {
    const players: SessionCandidate[] = [{ userId: 7, name: "Bee L.", level: "intermediate", distance: { km: 5 }, score: 45, fromHour: 19, toHour: 20, session,
      reasons: [{ code: "NEAR_EACH_OTHER", points: 8, vars: { km: 5 } }, { code: "LEVEL_SAME", points: 25, vars: { level: "intermediate" } }] }];
    render(<SessionPlayers intentId="i" date="2026-12-22" players={players} gameFirst={false} />);
    expect(screen.getByText("Bee L.")).toBeTruthy();
    expect(screen.getByText("Within 5 km of each other")).toBeTruthy();
    expect(screen.getByText("Both intermediate")).toBeTruthy();
    expect(screen.getByText(/Arena Damansara · Court 3/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Suggest this session to Bee L." })));
    expect(calls).toEqual([{ url: "/api/my/session-proposals", body: { action: "propose", intentId: "i", userId: 7 } }]);
    expect(screen.getByRole("status").textContent).toContain("Suggested.");
  });

  it("puts an open game first, and says when there is nobody", () => {
    const { unmount } = render(<SessionPlayers intentId="i" date="2026-12-22" players={[]} gameFirst={true} />);
    expect(screen.getByText(/An open game already suits this request/)).toBeTruthy();
    unmount();
    render(<SessionPlayers intentId="i" date="2026-12-22" players={[]} gameFirst={false} />);
    expect(screen.getByText("Nobody with a compatible request has asked for proposals yet.")).toBeTruthy();
  });

  it("says why a proposal was refused by its limit", async () => {
    status = 429;
    render(<ProposeButton intentId="i" userId={7} name="Bee L." />);
    await act(async () => fireEvent.click(screen.getByRole("button")));
    expect(screen.getByRole("alert").textContent).toContain("You have suggested several sessions already");
  });
});

describe("sessions suggested", () => {
  it("lets the one proposed to say yes or not this time, and blocks only after a confirm", async () => {
    render(<SessionProposals proposals={[proposal()]} />);
    expect(screen.getByText("Aina R. suggests playing together")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, let’s play" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Not this time" })));
    fireEvent.click(screen.getByRole("button", { name: "Block Aina R." }));
    expect(calls.map((c) => c.body.action)).toEqual(["accept", "decline"]);
    expect(screen.getByText(/Neither of you will be suggested to the other again/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Block Aina R." })));
    expect(calls.map((c) => c.body)).toEqual([{ action: "accept", id: "a".repeat(36) }, { action: "decline", id: "a".repeat(36) }, { action: "block", id: "a".repeat(36) }]);
  });

  it("reports the other to the platform's team, with a reason, from the proposal itself", async () => {
    render(<SessionProposals proposals={[proposal()]} />);
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "spam" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Report" })));
    expect(calls).toEqual([{ url: "/api/my/session-proposals", body: { action: "report", reason: "spam", id: "a".repeat(36) } }]);
    expect(screen.getByText("Thanks. The platform's team will look at it.")).toBeTruthy();
  });

  it("shows the proposer, once agreed, where to book and which of their bookings to open as the game", async () => {
    render(<SessionProposals proposals={[proposal({ role: "proposer", status: "agreed", bookHref: "/venue/1?court=2&start=1140&places=2", bookings: ["K7Q4MX", "Z9Y8W7"] })]} />);
    expect(screen.getByText("You suggested playing with Aina R.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Book the court" }).getAttribute("href")).toBe("/venue/1?court=2&start=1140&places=2");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Z9Y8W7" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open it as a game and invite Aina R." })));
    expect(calls[0].body).toEqual({ action: "arrange", id: "a".repeat(36), bookingCode: "Z9Y8W7" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Withdraw" })));
    expect(calls[1].body).toEqual({ action: "withdraw", id: "a".repeat(36) });
  });

  it("tells the proposer when no booking fits yet, the other who books, and links an arranged session to its game", () => {
    const { unmount } = render(<SessionProposals proposals={[proposal({ role: "proposer", status: "agreed", bookHref: "/venue/1", bookings: [] })]} />);
    expect(screen.getByText(/No booking of yours fits this session yet/)).toBeTruthy();
    unmount();
    const waiting = render(<SessionProposals proposals={[proposal({ status: "agreed" })]} />);
    expect(screen.getByText("Aina R. books the court and invites you to the game. You will get an email.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Book the court" })).toBeNull();
    waiting.unmount();
    render(<SessionProposals proposals={[proposal({ status: "arranged", gameHref: "/games?game=9" })]} />);
    expect(screen.getByRole("link", { name: "See the game" }).getAttribute("href")).toBe("/games?game=9");
    // Arranged, nothing is left to answer, withdraw or block here; reporting stays open to both.
    expect(screen.getAllByRole("button").map(b => b.textContent)).toEqual(["Report"]);
  });
});

describe("alternatives when nothing matches", () => {
  const intent = { sport: "badminton", area: "Petaling Jaya", date: "2026-12-22", fromHour: 18, toHour: 19, minutes: 60, people: 1, maxShare: 25 };
  const alt = (over: Partial<Alternative>): Alternative => ({
    kind: "court", changes: [], venue: "Arena Damansara Utama Sports Centre", place: "Court 12 (air-conditioned, wooden floor)", area: "Petaling Jaya",
    date: intent.date, startMin: 20 * 60, minutes: 60, people: 1, price: 24, priceIs: "total", cost: 2, ...over,
  });

  it("says nothing matched in one sentence, then each alternative led by what it changes, linking with the details", () => {
    render(<MakeItHappenAlternatives intent={intent} alternatives={[
      alt({ changes: [{ code: "LATER", vars: { minutes: 60 } }], href: "/venue/1?court=2&start=1200&minutes=60" }),
      alt({ kind: "game", changes: [{ code: "EARLIER", vars: { minutes: 90 } }], price: 8, priceIs: "each", href: "/games?game=4", cost: 3 }),
      alt({ changes: [{ code: "AREA", vars: { area: "Subang Jaya", from: "Petaling Jaya", km: 5 } }], href: "/venue/3?x=1", cost: 4 }),
      alt({ kind: "player", changes: [{ code: "WITH_PLAYER", vars: { name: "Bee L.", share: 20 } }], people: 2, price: 20, priceIs: "each", propose: { intentId: "i", userId: 7, name: "Bee L." } }),
    ]} />);
    expect(screen.getByText(/^Nothing matches all of that: no game, class or court for Badminton in Petaling Jaya/)).toBeTruthy();
    expect(screen.getByText("1 hour later")).toBeTruthy();
    expect(screen.getByText("1 hour 30 minutes earlier")).toBeTruthy();
    expect(screen.getByText("In Subang Jaya, within 5 km of Petaling Jaya")).toBeTruthy();
    expect(screen.getByText(/^With Bee L\., who wants the same session: about .*20 each$/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review game" }).getAttribute("href")).toBe("/games?game=4");
    expect(screen.getAllByRole("link", { name: "Review booking" }).map((l) => l.getAttribute("href"))).toEqual(["/venue/1?court=2&start=1200&minutes=60", "/venue/3?x=1"]);
    expect(screen.getByRole("button", { name: "Suggest this session to Bee L." })).toBeTruthy();
    // At phone width a long venue or court name wraps inside its card instead of widening the page.
    const cards = screen.getByTestId("alternatives").querySelectorAll("li");
    expect(cards).toHaveLength(4);
    for (const card of cards) {
      expect(card.className).toContain("min-w-0");
      expect(card.querySelector("p.break-words")).not.toBeNull();
    }
    expect(screen.getByTestId("alternatives").innerHTML).not.toMatch(/\bw-\[\d|min-w-\[|whitespace-nowrap|overflow-x/);
  });

  it("says plainly when nothing is close either, inventing nothing", () => {
    render(<MakeItHappenAlternatives intent={intent} alternatives={[]} />);
    expect(screen.getByText("Nothing close to it either. Try another date or area.")).toBeTruthy();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });
});

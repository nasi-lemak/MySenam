// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "5" }) }));

import TeamPage from "../../src/app/teams/[id]/page";
import TeamsPage from "../../src/app/teams/page";
import TeamLeaguePage from "../../src/app/team-leagues/[id]/page";
import { TeamEntry } from "../../src/components/TeamEntry";
import { translator } from "../../src/lib/i18n";
import { DEFAULT_RULES } from "../../src/lib/tournament-rules";

/**
 * The customer screens for teams and leagues of teams: a team page for its members (a child named only where it may
 * be), the team picker on a team event's entry form, and a league's fixtures with the captain's report.
 */

afterEach(cleanup);

const team = {
  id: 5,
  name: "Shuttle Club",
  sport: "badminton",
  venueId: null,
  venueName: null,
  groupId: null,
  groupName: null,
  description: null,
  published: false,
  status: "active",
  captainName: "Amir",
  members: 3,
  isCaptain: true,
  mine: [{ memberId: 1, participantId: null, role: "captain" }],
  invitations: [],
  roster: [
    { id: 1, role: "captain", name: "Amir", junior: false, mine: true, birthDeclared: false, genderDeclared: false, joinedAt: "2026-11-01" },
    { id: 2, role: "member", name: "Bala", junior: false, mine: false, birthDeclared: true, genderDeclared: false, joinedAt: "2026-11-02" },
    { id: 3, role: "member", name: null, junior: true, mine: false, birthDeclared: false, genderDeclared: false, joinedAt: "2026-11-03" },
  ],
};

describe("a team's page", () => {
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  beforeEach(() => {
    posts.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (init?.method && init.method !== "GET") {
          posts.push({ url, body: JSON.parse(init.body ?? "{}") });
          return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ team, link: "http://localhost/team-invitation?token=abcdefghijklmnopqrstuvwxyz" }), text: async (): Promise<string> => "" };
        }
        const body = url.includes("/history") ? { history: { tournaments: [], leagues: [] } } : url.includes("/api/my/people") ? { people: [{ id: 9, displayName: "Mia" }] } : { team, signedIn: true };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
  });

  it("names a child only where it may, shows the captain's tools, and makes a link once", async () => {
    render(<TeamPage />);
    expect(await screen.findByText("Shuttle Club", { exact: false })).toBeTruthy();
    expect(screen.getByText("Bala")).toBeTruthy();
    // The child the captain cannot name for another's guardian is "a junior player".
    expect(screen.getByText("A junior player")).toBeTruthy();
    expect(screen.getByText("Invite somebody")).toBeTruthy();
    expect(screen.getByText("This team is not published: only its members can see it.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByText("Make a link to share"));
    });
    expect(posts.at(-1)).toMatchObject({ url: "/api/teams/5", body: { action: "inviteLink" } });
    expect(await screen.findByText("Your link (shown once)")).toBeTruthy();
    expect((screen.getByLabelText("Your link (shown once)") as HTMLInputElement).value).toContain("team-invitation?token=");
    // Asking a member to take the team on is offered for a member with an account, never for a child (ADR 0102).
    expect(screen.getAllByText("Ask to captain")).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByText("Ask to captain"));
    });
    expect(posts.at(-1)).toMatchObject({ url: "/api/teams/5", body: { action: "askCaptain", memberId: 2 } });
  });

  it("counts its members in the right number: 1 member, 3 members (B332)", async () => {
    render(<TeamPage />);
    expect(await screen.findByText(/· 3 members/)).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => {
      const body = { team: { ...team, members: 1 }, signedIn: true };
      return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
    }));
    render(<TeamPage />);
    expect(await screen.findByText(/· 1 member ·/)).toBeTruthy();
  });

  it("writes when each invitation runs out in words, never as an ISO date (staging walk, B230)", async () => {
    const inviting = { ...team, invitations: [{ id: 4, kind: "email", expiresAt: "2026-12-29 03:00:00" }, { id: 5, kind: "link", expiresAt: "2026-12-30 20:00:00" }] };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const body = url.includes("/history") ? { history: { tournaments: [], leagues: [] } } : url.includes("/api/my/people") ? { people: [] } : { team: inviting, signedIn: true };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    render(<TeamPage />);
    expect(await screen.findByText("by email · until Tue, 29 Dec 2026")).toBeTruthy();
    // 20:00 UTC on the 30th is the 31st in Kuala Lumpur, where the invitation runs out.
    expect(screen.getByText("by link · until Thu, 31 Dec 2026")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("shows the captain the request they made, with a withdrawal, and no second request (ADR 0102)", async () => {
    const asked = { ...team, captainProposal: { memberId: 2, name: "Bala", at: "2026-12-11 09:00:00", toYou: false, by: "Amir" } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (init?.method && init.method !== "GET") {
          posts.push({ url, body: JSON.parse(init.body ?? "{}") });
          return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ team }), text: async (): Promise<string> => "" };
        }
        const body = url.includes("/history") ? { history: { tournaments: [], leagues: [] } } : url.includes("/api/my/people") ? { people: [] } : { team: asked, signedIn: true };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    render(<TeamPage />);
    expect(await screen.findByText("You asked Bala to captain the team on Fri, 11 Dec 2026. You stay captain until they accept.")).toBeTruthy();
    expect(screen.getByText("asked to captain")).toBeTruthy();
    expect(screen.queryByText("Ask to captain")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByText("Withdraw the request"));
    });
    expect(posts.at(-1)).toMatchObject({ url: "/api/teams/5", body: { action: "withdrawCaptain" } });
  });

  it("asks the member asked to accept or decline; a team with no captain says so", async () => {
    const offered = {
      ...team,
      isCaptain: false,
      captainName: null,
      invitations: undefined,
      mine: [{ memberId: 2, participantId: null, role: "member" }],
      captainProposal: { memberId: 2, name: "Bala", at: "2026-12-11 09:00:00", toYou: true, by: null },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (init?.method && init.method !== "GET") {
          posts.push({ url, body: JSON.parse(init.body ?? "{}") });
          return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ team: offered }), text: async (): Promise<string> => "" };
        }
        const body = url.includes("/history") ? { history: { tournaments: [], leagues: [] } } : url.includes("/api/my/people") ? { people: [] } : { team: offered, signedIn: true };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    render(<TeamPage />);
    expect(await screen.findByText("This team has no captain. You are asked to take it on; you become captain only if you accept.")).toBeTruthy();
    expect(screen.getByText("This team has no captain just now.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByText("Decline"));
    });
    expect(posts.at(-1)).toMatchObject({ url: "/api/teams/5", body: { action: "declineCaptain" } });
    await act(async () => {
      fireEvent.click(screen.getByText("Accept the captaincy"));
    });
    expect(posts.at(-1)).toMatchObject({ url: "/api/teams/5", body: { action: "acceptCaptain" } });
  });

  it("does not show a stranger anything but the name", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const body = { team: { id: 5, name: "Shuttle Club", sport: "badminton", published: true, status: "active", members: 0, venueName: null, description: null }, signedIn: false };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    render(<TeamPage />);
    expect(await screen.findByText("This team's name is public. Nothing else about it is.")).toBeTruthy();
    expect(screen.queryByText("Members")).toBeNull();
    expect(screen.queryByText("Invite somebody")).toBeNull();
  });

  it("starts the member's own details with the gender their account says, and a child's with nothing", async () => {
    const withChild = {
      ...team,
      mine: [...team.mine, { memberId: 4, participantId: 7, role: "member" }],
      roster: [...team.roster, { id: 4, role: "member", name: "Mia", junior: true, mine: true, participantId: 7, birthDeclared: false, genderDeclared: false, joinedAt: "2026-11-04" }],
    };
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        const body = url.includes("/api/my/about")
          ? { gender: "woman" }
          : url.includes("/history")
            ? { history: { tournaments: [], leagues: [] } }
            : url.includes("/api/my/people")
              ? { people: [] }
              : { team: withChild, signedIn: true };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    const { container } = render(<TeamPage />);
    await screen.findByText("Shuttle Club", { exact: false });
    await act(async () => {});
    const own = container.querySelector('select[name="gender1"]') as HTMLSelectElement;
    const child = container.querySelector('select[name="gender4"]') as HTMLSelectElement;
    expect(own.value).toBe("woman");
    expect(child.value).toBe("");
    // The account keeps no date of birth: it starts empty, and stays the member's to change.
    expect((container.querySelector('input[name="dob1"]') as HTMLInputElement).value).toBe("");
    fireEvent.change(own, { target: { value: "man" } });
    expect(own.value).toBe("man");
    expect(asked.filter((u) => u.includes("/api/my/about"))).toHaveLength(1);
  });
});

describe("the teams page", () => {
  it("lists the invitations by email waiting for the account, each opening the invitation page by its number (B231)", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        const body = url.startsWith("/api/team-invitations")
          ? { invitations: [{ id: 41, team: "Shuttle Squad", sport: "badminton", by: "Hafiz", expiresAt: "2026-12-29 03:00:00" }] }
          : url.startsWith("/api/teams")
            ? { teams: [] }
            : { sports: ["badminton"] };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    render(<TeamsPage />);
    const box = await screen.findByTestId("team-invitations");
    expect(box.textContent).toContain("Invitations to you");
    expect(box.textContent).toContain("Hafiz invited you to Shuttle Squad (Badminton) · until Tue, 29 Dec 2026");
    expect(screen.getByRole("link", { name: "See the invitation" }).getAttribute("href")).toBe("/team-invitation?invitation=41");
    expect(screen.getByText("You are not on a team yet.")).toBeTruthy();
  });

  it("declines an invitation waiting for the account, once asked, and lists what is left", async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    let waiting = [{ id: 41, team: "Shuttle Squad", sport: "badminton", by: "Hafiz", expiresAt: "2026-12-29 03:00:00" }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method ?? "GET", body: init?.body as string | undefined });
        if (url.startsWith("/api/team-invitations") && init?.method === "DELETE") waiting = [];
        const body =
          url.startsWith("/api/team-invitations") && init?.method === "DELETE"
            ? { declined: true }
            : url.startsWith("/api/team-invitations")
              ? { invitations: waiting }
              : url.startsWith("/api/teams")
                ? { teams: [] }
                : { sports: ["badminton"] };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    render(<TeamsPage />);
    await screen.findByTestId("team-invitations");
    // Asked first; keeping it sends nothing.
    await act(async () => screen.getByRole("button", { name: "Decline" }).click());
    expect(screen.getByRole("dialog").textContent).toContain("Decline the invitation to Shuttle Squad?");
    await act(async () => screen.getByRole("button", { name: "Keep it" }).click());
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(0);
    await act(async () => screen.getByRole("button", { name: "Decline" }).click());
    const dialog = screen.getByRole("dialog");
    await act(async () => (dialog.querySelectorAll("button")[1] as HTMLButtonElement).click());
    expect(calls.filter((c) => c.method === "DELETE").map((c) => [c.url, JSON.parse(c.body!)])).toEqual([["/api/team-invitations", { invitationId: 41 }]]);
    expect(screen.getByRole("status").textContent).toBe("You declined the invitation to Shuttle Squad.");
    expect(screen.queryByTestId("team-invitations")).toBeNull();
  });

  it("signed out, asks for no invitations", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        const status = url.startsWith("/api/teams") ? 401 : 200;
        const body = status === 401 ? { error: "Please sign in." } : { sports: [] };
        return { ok: status < 300, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    render(<TeamsPage />);
    expect(await screen.findByText(/Sign in/)).toBeTruthy();
    expect(asked.some((u) => u.startsWith("/api/team-invitations"))).toBe(false);
    expect(screen.queryByTestId("team-invitations")).toBeNull();
  });
});

describe("the team picker on a team event's entry", () => {
  it("picks the roster from the team's members and enters it by the team's id, sending no typed names", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const body = url.startsWith("/api/teams?captain=1") ? { captained: [{ id: 5, name: "Shuttle Club", members: 3 }] } : { team };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    const act2 = vi.fn(async () => undefined);
    render(<TeamEntry t={translator("en")} sport="badminton" roster={{ min: 2, max: 4 }} act={act2} />);
    expect(await screen.findByText("Enter a team you captain")).toBeTruthy();
    await screen.findByLabelText("Bala");
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Amir"));
      fireEvent.click(screen.getByLabelText("Bala"));
    });
    // A child is offered by the junior label for the captain's own view only.
    expect(screen.getByLabelText("A junior player")).toBeTruthy();
    await act(async () => {
      fireEvent.submit(screen.getByText("Enter").closest("form")!);
    });
    expect(act2).toHaveBeenCalledWith({ action: "enter", teamId: 5, rosterMemberIds: [1, 2] });
  });

  it("is not shown to somebody who captains no team of the sport", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ captained: [] }), text: async () => JSON.stringify({ captained: [] }) }))
    );
    const { container } = render(<TeamEntry t={translator("en")} sport="badminton" roster={null} act={async () => undefined} />);
    await act(async () => undefined);
    expect(container.innerHTML).toBe("");
  });
});

const league = {
  id: 5,
  venueId: 1,
  venueName: "Arena",
  name: "Premier League",
  sport: "badminton",
  template: "racket_best_of_3",
  rules: DEFAULT_RULES,
  rubbers: ["singles", "doubles", "singles"],
  table: { tablePoints: { win: 3, draw: 1, loss: 0 }, rankBy: ["points"] },
  legs: 1,
  category: "open",
  ageRange: null,
  membersOnly: false,
  level: null,
  description: null,
  startsOn: "2026-12-01",
  endsOn: "2027-02-01",
  slotsPerNight: 2,
  maxTeams: 8,
  entriesCloseOn: null,
  rosterMin: 2,
  rosterMax: 6,
  maxRubbersPerPlayer: 2,
  rubberMinutes: 45,
  status: "scheduled",
  courts: [{ id: 1, name: "Court 1" }],
  nights: [{ id: 1, no: 1, date: "2026-12-01", startMin: 540 }],
  teams: 2,
  entered: [
    { id: 11, name: "Shuttle Club", withdrawn: false, homeCourtId: null, captain: true, blackouts: [], teamId: 5, roster: [{ memberId: 1, name: "Amir", junior: false }] },
    { id: 12, name: "Net Gains", withdrawn: false, homeCourtId: null },
  ],
  standings: [
    { entryId: 12, leagueTeamId: 12, name: "Net Gains", played: 1, won: 1, drawn: 0, lost: 0, setDiff: 0, setsWon: 0, setsLost: 0, pointsFor: 3, pointsAgainst: 0, pointDiff: 3, points: 3, withdrawn: false, position: 1 },
    { entryId: 11, leagueTeamId: 11, name: "Shuttle Club", played: 1, won: 0, drawn: 0, lost: 1, setDiff: 0, setsWon: 0, setsLost: 0, pointsFor: 0, pointsAgainst: 3, pointDiff: -3, points: 0, withdrawn: false, position: 2 },
  ],
  mine: [{ leagueTeamId: 11, captain: true }],
  fixtures: [
    {
      id: 21,
      leg: 1,
      round: 1,
      nightNo: 1,
      date: "2026-12-01",
      startMin: 540,
      minutes: 135,
      courtId: 1,
      courtName: "Court 1",
      home: { id: 11, name: "Shuttle Club" },
      away: { id: 12, name: "Net Gains" },
      status: "scheduled",
      version: 3,
      forfeitBy: null,
      reportedBy: null,
      result: null,
      rubbers: [
        { no: 1, kind: "singles", score: null, winner: null, played: false, walkover: false },
        { no: 2, kind: "doubles", score: null, winner: null, played: false, walkover: false },
        { no: 3, kind: "singles", score: null, winner: null, played: false, walkover: false },
      ],
      mine: { side: "home", leagueTeamId: 11 },
    },
  ],
};

describe("a league of teams", () => {
  const posts: Record<string, unknown>[] = [];
  beforeEach(() => {
    posts.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
        if (init?.method === "POST") posts.push(JSON.parse(init.body ?? "{}"));
        const body = { league, captained: [], signedIn: true };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
  });

  it("shows the table and the fixtures by name, and lets the captain report each game with the version seen", async () => {
    render(<TeamLeaguePage />);
    expect(await screen.findByText("Table")).toBeTruthy();
    expect(screen.getAllByText("Net Gains").length).toBeGreaterThan(0);
    expect(screen.getByText("Night 1 · Tue, 1 Dec")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByText("Report the result"));
    });
    const selects = screen.getAllByRole("combobox").filter((s) => (s as HTMLSelectElement).name === "");
    expect(selects.length).toBeGreaterThanOrEqual(3);
    // Each game's winner and score, then sent with the fixture's version.
    for (const [i, name] of ["Singles 1", "Doubles 1", "Singles 2"].entries()) {
      await act(async () => {
        fireEvent.change(screen.getByLabelText(`${name}: Winner`), { target: { value: "home" } });
        fireEvent.change(screen.getByLabelText(`${name}: Score`), { target: { value: i === 1 ? "21-18, 19-21, 21-15" : "21-10, 21-12" } });
      });
    }
    await act(async () => {
      fireEvent.submit(screen.getByText("Send the result").closest("form")!);
    });
    expect(posts.at(-1)).toMatchObject({
      action: "report",
      fixtureId: 21,
      version: 3,
      rubbers: [
        { winner: "home", score: "21-10, 21-12" },
        { winner: "home", score: "21-18, 19-21, 21-15" },
        { winner: "home", score: "21-10, 21-12" },
      ],
    });
  });

  it("lets the captain share a fixture still to play with the team on WhatsApp: when and where, never who plays", async () => {
    render(<TeamLeaguePage />);
    expect(await screen.findByText("Table")).toBeTruthy();
    const text = new URL(screen.getByTestId("fixture-share-21").getAttribute("href")!).searchParams.get("text")!;
    expect(text).toContain(`${league.name}: Shuttle Club v Net Gains,`);
    expect(text).toContain(`, Court 1 at ${league.venueName}.`);
    expect(text).toContain(`${window.location.origin}/team-leagues/${league.id}`);
    expect(text).not.toContain("Amir");
  });

  it("offers a captain's own team its roster and the dates it cannot play, and a withdrawal", async () => {
    render(<TeamLeaguePage />);
    expect(await screen.findByText("Your team: Shuttle Club")).toBeTruthy();
    expect(screen.getByText("Withdraw the team")).toBeTruthy();
    expect(screen.getByText("Save the dates")).toBeTruthy();
  });
});

describe("a league of teams, on and before a fixture's day (B330)", () => {
  const reply = (body: object, ok = true) => ({
    ok,
    status: ok ? 200 : 409,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  afterEach(() => vi.useRealTimers());

  it("offers no report before the fixture's day, and says from when", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-28T04:00:00Z"));
    vi.stubGlobal("fetch", vi.fn(async () => reply({ league, captained: [], signedIn: true })));
    render(<TeamLeaguePage />);
    expect(await screen.findByText("Table")).toBeTruthy();
    expect(screen.queryByText("Report the result")).toBeNull();
    expect(screen.getByText("You can report the result from Tue, 1 Dec, the day it is played.")).toBeTruthy();
  });

  it("says a refusal beside the fixture it is about, with its date in words", async () => {
    const reported = { ...league.fixtures[0], status: "reported", reportedBy: 12 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { method?: string }) =>
        init?.method === "POST"
          ? reply({ error: "This fixture is not played until 2026-12-01.", code: "TL_NOT_YET", vars: { date: "2026-12-01" } }, false)
          : reply({ league: { ...league, fixtures: [reported] }, captained: [], signedIn: true })
      )
    );
    render(<TeamLeaguePage />);
    expect(await screen.findByText("Table")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Confirm" })));
    expect(screen.getByTestId("fixture-refusal-21").textContent).toBe("This fixture is not played until Tue, 1 Dec 2026.");
    expect(document.getElementById("fixture-21")!.contains(screen.getByTestId("fixture-refusal-21"))).toBe(true);
  });

  it("says where to start a team when the captain has none to enter, and nothing once theirs is in", async () => {
    const forming = { ...league, status: "forming", fixtures: [], standings: [] };
    vi.stubGlobal("fetch", vi.fn(async () => reply({ league: { ...forming, entered: [], mine: [] }, captained: [], signedIn: true })));
    render(<TeamLeaguePage />);
    expect((await screen.findByRole("link", { name: "Start a team under My teams" })).getAttribute("href")).toBe("/teams");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => reply({ league: forming, captained: [{ id: 5, name: "Shuttle Club", sport: "badminton", members: 3 }], signedIn: true })));
    render(<TeamLeaguePage />);
    expect(await screen.findByText("Your team: Shuttle Club")).toBeTruthy();
    expect(screen.queryByTestId("team-league-start")).toBeNull();
    expect(screen.queryByText(/You captain no active/)).toBeNull();
  });
});

describe("the dates a team cannot play", () => {
  const posts: Record<string, unknown>[] = [];
  const stub = (body: object) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (init?.method === "POST") posts.push(JSON.parse(init.body ?? "{}"));
        const reply = url.startsWith("/api/teams/") ? { team: { roster: [{ id: 1, name: "Amir", junior: false }, { id: 2, name: "Bala", junior: false }] } } : body;
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => reply, text: async () => JSON.stringify(reply) };
      })
    );
  beforeEach(() => {
    posts.length = 0;
  });

  it("are a list of date fields a captain adds to and takes from, sent as the list of dates the league keeps", async () => {
    stub({ league: { ...league, entered: [{ ...league.entered[0], blackouts: ["2026-12-15"] }, league.entered[1]] }, captained: [], signedIn: true });
    render(<TeamLeaguePage />);
    expect(await screen.findByText("Your team: Shuttle Club")).toBeTruthy();
    // No box to type dates into by hand: each date is its own field, the saved one shown.
    expect(document.querySelector("textarea")).toBeNull();
    const first = screen.getByLabelText("Date the team cannot play 1") as HTMLInputElement;
    expect(first.type).toBe("date");
    expect(first.value).toBe("2026-12-15");
    expect([first.min, first.max]).toEqual([league.startsOn, league.endsOn]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Add another date" })));
    fireEvent.change(screen.getByLabelText("Date the team cannot play 2"), { target: { value: "2027-01-05" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Add another date" })));
    // A field left empty is not sent.
    await act(async () => void fireEvent.click(screen.getByText("Save the dates")));
    expect(posts.at(-1)).toEqual({ action: "blackouts", leagueTeamId: 11, dates: ["2026-12-15", "2027-01-05"] });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Remove date 1" })));
    expect((screen.getByLabelText("Date the team cannot play 1") as HTMLInputElement).value).toBe("2027-01-05");
    await act(async () => void fireEvent.click(screen.getByText("Save the dates")));
    expect(posts.at(-1)).toEqual({ action: "blackouts", leagueTeamId: 11, dates: ["2027-01-05"] });
  });

  it("are picked as dates on entering a team, and sent as the entry's blackouts", async () => {
    stub({ league: { ...league, status: "forming", entered: [], mine: [], fixtures: [], standings: [], teams: 0 }, captained: [{ id: 9, name: "New Team", sport: "badminton", members: 2 }], signedIn: true });
    render(<TeamLeaguePage />);
    expect(await screen.findByText("Enter the team")).toBeTruthy();
    expect(document.querySelector("textarea")).toBeNull();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Add a date" })));
    fireEvent.change(screen.getByLabelText("Date the team cannot play 1"), { target: { value: "2026-12-22" } });
    await act(async () => void fireEvent.submit(screen.getByText("Enter the team").closest("form")!));
    expect(posts.at(-1)).toMatchObject({ action: "enter", teamId: 9, blackouts: ["2026-12-22"] });
  });
});

describe("inviting somebody to a team", () => {
  it("does not fill their email in with the captain's own", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const body = url.includes("/history") ? { history: { tournaments: [], leagues: [] } } : { team, signedIn: true };
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) };
      })
    );
    render(<TeamPage />);
    expect(await screen.findByText("Invite somebody")).toBeTruthy();
    expect(screen.getByLabelText("Their email address").getAttribute("autocomplete")).toBe("off");
  });
});

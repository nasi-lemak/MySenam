// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import GroupsPage from "../../src/app/games/groups/page";
import GroupPage from "../../src/app/games/groups/[id]/page";
import TeamsPage from "../../src/app/teams/page";
import type { Group } from "../../src/lib/groups";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Groups and teams as Play's community pages: the groups list filtered by sport and area kept in the address, a new
 * group's sport chosen rather than assumed, a group's members pointed to organising a game for it the existing way,
 * and a team's captain shown where the team can be entered (a member who is not captain only told who enters it).
 */

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply>;
let calls: { url: string; method: string }[];

beforeEach(() => {
  calls = [];
  routes = { "/api/sports": { body: { sports: ["badminton", "pickleball"] } } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      const reply = routes[`${method} ${url}`] ?? routes[url] ?? routes[url.split("?")[0]] ?? { status: 404, body: {} };
      const status = reply.status ?? 200;
      return { ok: status < 300, status, json: async () => reply.body };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const settle = () => act(async () => {});
const resolved = <V,>(value: V) => Object.assign(Promise.resolve(value), { status: "fulfilled", value });
const group = (over: Partial<Group> = {}): Group =>
  ({ id: 7, name: "Tuesday Smashers", sport: "badminton", area: "Subang", description: null, privacy: "public", capacity: 12, members: 4, organiserId: 5, organiserName: "Aina", status: "active", ...over }) as Group;

describe("the groups list", () => {
  it("lists by the sport and area in the address, and keeps a new filter there", async () => {
    window.history.replaceState(null, "", "/games/groups?sport=pickleball&area=Subang");
    routes["/api/groups"] = { body: { groups: [], signedIn: false } };
    render(<GroupsPage />);
    await settle();
    expect(calls.filter((c) => c.url.startsWith("/api/groups")).map((c) => c.url)).toEqual(["/api/groups?sport=pickleball&area=Subang"]);
    const filters = within(screen.getByRole("search", { name: "Find a group" }));
    expect((filters.getByLabelText("Sport") as HTMLSelectElement).value).toBe("pickleball");
    expect((filters.getByLabelText("Area") as HTMLInputElement).value).toBe("Subang");
    expect(screen.getByText("No groups match. Try another sport or area, or start one.")).toBeTruthy();

    fireEvent.change(filters.getByLabelText("Sport"), { target: { value: "" } });
    fireEvent.change(filters.getByLabelText("Area"), { target: { value: " Bangsar " } });
    await act(async () => void fireEvent.click(filters.getByRole("button", { name: "Show" })));
    expect(calls.at(-1)!.url).toBe("/api/groups?area=Bangsar");
    expect(window.location.search).toBe("?area=Bangsar");
    // All sports is the filter's own first choice.
    expect((filters.getByRole("option", { name: "All sports" }) as HTMLOptionElement).value).toBe("");
  });

  it("asks for a new group's sport rather than assuming one, and gives its description the width of the form", async () => {
    routes["/api/groups"] = { body: { groups: [], signedIn: true } };
    render(<GroupsPage />);
    await settle();
    expect(screen.getByText("No groups yet.")).toBeTruthy();
    const create = within(screen.getByTestId("group-create"));
    const sport = create.getByLabelText("Sport") as HTMLSelectElement;
    expect(sport.value).toBe("");
    expect(sport.required).toBe(true);
    expect(create.queryByText("All sports")).toBeNull();
    const about = create.getByLabelText("What it is about");
    expect(about.tagName).toBe("TEXTAREA");
    expect(about.closest("label")!.className).toContain("sm:col-span-2");
    fireEvent.change(create.getByLabelText("Name"), { target: { value: "Pickle Pals" } });
    await act(async () => void fireEvent.submit(create.getByRole("button", { name: "Start a group" }).closest("form")!));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe("Choose a sport");
  });
});

describe("organising a game for a group", () => {
  const open = async (g: Group) => {
    routes["/api/groups/7"] = { body: { group: g, signedIn: true } };
    render(<GroupPage params={resolved({ id: "7" })} />);
    await settle();
    await settle();
  };

  it("is offered to the group's members, through opening a game from their own booking", async () => {
    await open(group({ mine: { memberId: 30, role: "member", status: "member" } }));
    const link = screen.getByRole("link", { name: "Organise a group game" });
    // The hosting form with this group already chosen (B298).
    expect(link.getAttribute("href")).toBe("/games/host?group=7");
    expect(screen.getByTestId("organise-group-game").textContent).toContain("each member is invited and says yes or no");
    cleanup();
    await open(group({ mine: { memberId: 31, role: "organiser", status: "member" } }));
    expect(screen.getByRole("link", { name: "Organise a group game" })).toBeTruthy();
  });

  it("is not offered to somebody not in it, only asking or invited, or once the group is closed", async () => {
    for (const g of [
      group(),
      group({ mine: { memberId: 30, role: "member", status: "requested" } }),
      group({ mine: { memberId: 30, role: "member", status: "invited" } }),
      group({ status: "closed", mine: { memberId: 30, role: "member", status: "member" } }),
    ]) {
      await open(g);
      expect(screen.queryByRole("link", { name: "Organise a group game" })).toBeNull();
      cleanup();
    }
  });
});

describe("entering a team", () => {
  const soon = addDays(todayISO(), 10);
  const team = (over: Record<string, unknown> = {}) => ({ id: 5, name: "Shuttle Club", sport: "badminton", status: "active", members: 4, isCaptain: true, ...over });

  it("shows a captain the team leagues and team tournaments of the team's sport taking entries, linking to each", async () => {
    routes["/api/teams"] = { body: { teams: [team(), team({ id: 6, name: "Old Side", status: "archived" })] } };
    routes["/api/team-leagues?sport=badminton"] = {
      body: {
        leagues: [
          { id: 1, name: "Winter League", status: "forming", entriesCloseOn: null, startsOn: soon },
          { id: 2, name: "Closed League", status: "forming", entriesCloseOn: addDays(todayISO(), -1), startsOn: soon },
          { id: 3, name: "Running League", status: "scheduled", entriesCloseOn: null, startsOn: soon },
        ],
      },
    };
    routes["/api/tournaments?sport=badminton"] = {
      body: {
        tournaments: [
          { id: 8, name: "Club Teams Cup", status: "open", entryKind: "team", entriesCloseOn: null, startsOn: soon },
          { id: 9, name: "Singles Open", status: "open", entryKind: "player", entriesCloseOn: null, startsOn: soon },
        ],
      },
    };
    render(<TeamsPage />);
    await settle();
    await settle();
    const enter = within(screen.getByTestId("enter-team"));
    expect(enter.getByRole("heading", { name: "Enter your team" })).toBeTruthy();
    expect(enter.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Team league: Winter League", "/team-leagues/1"],
      ["Team tournament: Club Teams Cup", "/tournaments/8"],
    ]);
    // An archived team is entered in nothing.
    expect(enter.queryByText("Old Side")).toBeNull();
    // A new team's sport is chosen, not assumed.
    expect((screen.getByLabelText("Sport") as HTMLSelectElement).value).toBe("");
  });

  it("says so when nothing for the sport is taking entries, with the lists for it", async () => {
    routes["/api/teams"] = { body: { teams: [team()] } };
    routes["/api/team-leagues?sport=badminton"] = { body: { leagues: [] } };
    routes["/api/tournaments?sport=badminton"] = { body: { tournaments: [] } };
    render(<TeamsPage />);
    await settle();
    await settle();
    const enter = within(screen.getByTestId("enter-team"));
    expect(enter.getByText(/Nothing for Badminton teams is taking entries right now\./)).toBeTruthy();
    expect(enter.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/team-leagues?sport=badminton", "/tournaments?sport=badminton"]);
  });

  it("only tells a member who captains no team that the captain enters it, looking nothing up", async () => {
    routes["/api/teams"] = { body: { teams: [team({ isCaptain: false })] } };
    render(<TeamsPage />);
    await settle();
    await settle();
    expect(screen.getByTestId("enter-team").textContent).toBe("Your captain enters the team in events.");
    expect(calls.some((c) => c.url.startsWith("/api/team-leagues") || c.url.startsWith("/api/tournaments"))).toBe(false);
  });
});

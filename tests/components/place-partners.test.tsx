// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

const params = { id: "31" };
vi.mock("next/navigation", () => ({ useParams: () => params }));

import LeaguePage from "../../src/app/leagues/[id]/page";
import LadderPage from "../../src/app/ladders/[id]/page";
import { PartnerInvite } from "../../src/components/PartnerInvite";
import { translator } from "../../src/lib/i18n";
import { DEFAULT_RULES } from "../../src/lib/tournament-rules";

/**
 * A doubles partner with an account of their own on a league's or a ladder's place (lib/place-partners.ts): the holder's card
 * invites them (a guardian's for a child names the adult who accepted, and says what they see of the child); the partner sees
 * the place by its public name, reports and answers its results, and has neither the match's messages nor the holder's acts.
 */

const posts: Record<string, unknown>[] = [];
let answer: Record<string, unknown> = {};
beforeEach(() => {
  posts.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") posts.push(JSON.parse(init.body ?? "{}"));
      return { ok: true, json: async () => answer };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const season = { id: 1, number: 1, startsOn: "2026-11-01", endsOn: "2026-11-28", status: "running" };
const pairs = {
  id: 31,
  venueId: 1,
  venueName: "Arena Damansara",
  area: "Damansara",
  name: "Doubles Box",
  sport: "badminton",
  teamSize: 2,
  who: "anyone",
  level: null,
  boxSize: 4,
  moves: 1,
  seasonDays: 28,
  fee: 15,
  description: null,
  status: "running",
  players: 3,
  current: season,
  payOnline: true,
  rules: DEFAULT_RULES,
  template: "racket_best_of_3",
  rated: false,
  seasons: [season],
  viewing: season,
  boxes: [{ boxNo: 1, table: [] }],
  places: [
    { id: 1, playerId: 12, boxNo: 1, finish: null, move: null, paid: false, withdrawn: false },
    { id: 2, playerId: 13, boxNo: 1, finish: null, move: null, paid: false, withdrawn: false },
  ],
  matches: [{ id: 70, boxNo: 1, a: 12, b: 13, score: null, winner: null, status: "unplayed", reportedBy: null, reportedAt: null, version: 0 }],
  people: [
    { id: 12, name: "Alya R. / Coach D.", status: "active" },
    { id: 13, name: "Other Holder / Other Partner", status: "active" },
  ],
};

describe("the holder's card", () => {
  it("invites the partner by email for a place of one's own", async () => {
    const t = translator("en");
    const acts: object[] = [];
    render(<PartnerInvite t={t} state={{ invited: null, accepted: null }} words="place" act={async (b) => void acts.push(b)} />);
    expect(screen.getByText(t("ptp.ui.intro"))).toBeTruthy();
    fireEvent.change(screen.getByLabelText(t("ptn.ui.email")), { target: { value: "kim@example.my" } });
    fireEvent.click(screen.getByRole("button", { name: t("ptn.ui.send") }));
    await act(async () => {});
    expect(acts).toEqual([{ action: "invite_partner", email: "kim@example.my" }]);
  });

  it("takes the partner off only once confirmed in the page's own dialog, which says what stops, what stays and who is told", async () => {
    const t = translator("en");
    const acts: object[] = [];
    render(<PartnerInvite t={t} state={{ invited: null, accepted: { at: "2026-11-22 10:00:00" } }} words="place" act={async (b) => void acts.push(b)} />);
    fireEvent.click(screen.getByRole("button", { name: t("ptn.ui.remove") }));
    await act(async () => {});
    let dialog = screen.getByRole("dialog", { name: t("ptn.ui.removeTitle") });
    expect(dialog.textContent).toContain("They stop seeing this pair's matches and getting its emails; the name it was entered under stays. The other side is told.");
    fireEvent.click(within(dialog).getByRole("button", { name: t("dlg.notNow") }));
    await act(async () => {});
    expect(acts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: t("ptn.ui.remove") }));
    await act(async () => {});
    dialog = screen.getByRole("dialog", { name: t("ptn.ui.removeTitle") });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ptn.ui.remove") }));
    await act(async () => {});
    expect(acts).toEqual([{ action: "end_partner" }]);
  });

  it("leaves a league only once confirmed in the page's own dialog, which says unplayed matches become walkovers", async () => {
    answer = { league: pairs, mine: { playerId: 12, name: "Alya R. / Coach D.", place: null, contacts: [], partner: null }, managed: [], people: [], signedIn: true };
    render(<LeaguePage />);
    await act(async () => {});
    const t = translator("en");
    fireEvent.click(screen.getByRole("button", { name: t("leag.leave") }));
    await act(async () => {});
    let dialog = screen.getByRole("dialog", { name: t("leag.leaveTitle") });
    expect(dialog.textContent).toContain("Matches you haven't played this season become walkovers.");
    fireEvent.click(within(dialog).getByRole("button", { name: t("dlg.notNow") }));
    await act(async () => {});
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: t("leag.leave") }));
    await act(async () => {});
    dialog = screen.getByRole("dialog", { name: t("leag.leaveTitle") });
    fireEvent.click(within(dialog).getByRole("button", { name: t("leag.leave") }));
    await act(async () => {});
    expect(posts).toEqual([{ action: "leave" }]);
  });

  it("names to a guardian the adult who accepted for their child's place, and nobody to an adult's own", () => {
    const t = translator("ms");
    const { unmount } = render(<PartnerInvite t={t} state={{ invited: null, accepted: { at: "2026-11-22 10:00:00", name: "Coach Daniel" } }} words="childPlace" act={async () => {}} />);
    expect(screen.getByText(t("ptp.ui.acceptedBy", { name: "Coach Daniel" }))).toBeTruthy();
    unmount();
    render(<PartnerInvite t={t} state={{ invited: null, accepted: { at: "2026-11-22 10:00:00" } }} words="place" act={async () => {}} />);
    expect(screen.getByText(t("ptp.ui.accepted"))).toBeTruthy();
    expect(screen.queryByText(/Coach Daniel/)).toBeNull();
  });

  it("on the league page, a guardian's place for a child invites with its place named in the request", async () => {
    answer = {
      league: pairs,
      mine: null,
      managed: [
        {
          playerId: 12,
          name: "Alya Binti Rahman / Coach Daniel",
          participantId: 4,
          place: pairs.places[0],
          contacts: [],
          partner: { invited: null, accepted: null },
        },
      ],
      people: [{ id: 4, name: "Alya Binti Rahman" }],
      partnered: [],
      signedIn: true,
    };
    render(<LeaguePage />);
    await act(async () => {});
    const t = translator("en");
    expect(screen.getByText(t("ptp.ui.introChild"))).toBeTruthy();
    fireEvent.change(screen.getByLabelText(t("ptn.ui.email")), { target: { value: "coach@example.my" } });
    fireEvent.click(screen.getByRole("button", { name: t("ptn.ui.send") }));
    await act(async () => {});
    expect(posts.at(-1)).toEqual({ action: "invite_partner", email: "coach@example.my", playerId: 12 });
  });
});

describe("the partner's view", () => {
  it("on a league, the place by its public name, its results to report, no messages, and a way to stop", async () => {
    answer = { league: pairs, mine: null, managed: [], people: [], partnered: [{ playerId: 12 }], signedIn: true };
    render(<LeaguePage />);
    await act(async () => {});
    const t = translator("en");
    expect(screen.getByText(t("ptp.ui.partnerOn", { name: "Alya R. / Coach D." }))).toBeTruthy();
    expect(screen.queryByText(/Alya Binti/)).toBeNull();
    expect(screen.getByRole("button", { name: t("leag.report") })).toBeTruthy();
    expect(screen.queryByText(t("pmsg.open", { what: t("pmsg.what.match") }))).toBeNull();
    // No fee to pay and no leaving the league: those are the holder's.
    expect(screen.queryByText(t("leag.leave"))).toBeNull();
    // Asked in the page's own dialog: what stops, what stays, and that the holder is told; closing it sends nothing.
    fireEvent.click(screen.getByRole("button", { name: t("ptn.ui.leave") }));
    await act(async () => {});
    let dialog = screen.getByRole("dialog", { name: t("ptn.ui.leaveTitle") });
    expect(dialog.textContent).toContain(`${t("ptp.ui.leaveConfirm")} ${t("ptn.ui.otherTold")}`);
    fireEvent.click(within(dialog).getByRole("button", { name: t("dlg.notNow") }));
    await act(async () => {});
    expect(posts.some((p) => p.action === "end_partner")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: t("ptn.ui.leave") }));
    await act(async () => {});
    dialog = screen.getByRole("dialog", { name: t("ptn.ui.leaveTitle") });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ptn.ui.leave") }));
    await act(async () => {});
    expect(posts.at(-1)).toEqual({ action: "end_partner", playerId: 12 });
  });

  it("on a ladder, the challenge's result to confirm, and none of the holder's acts", async () => {
    const challenge = {
      id: 90,
      challenger: 21,
      challenged: 20,
      challengerName: "Low Holder / Low Partner",
      challengedName: "Top Holder / Top Partner",
      status: "reported",
      awaiting: null,
      respondBy: null,
      playBy: "2026-12-05",
      proposedOn: null,
      proposedMin: null,
      proposedBy: null,
      agreedOn: null,
      agreedMin: null,
      winner: 21,
      score: "21-19, 21-19",
      forfeit: false,
      reportedBy: 21,
      version: 3,
      rev: 1,
      hold: null,
      contact: null,
      booking: null,
    };
    answer = {
      ladder: {
        id: 31,
        venueId: 1,
        venueName: "Arena Damansara",
        name: "Doubles Ladder",
        sport: "badminton",
        teamSize: 2,
        who: "anyone",
        audience: "adults",
        level: null,
        description: null,
        status: "open",
        rules: DEFAULT_RULES,
        rated: false,
        settings: { reach: 3, respondDays: 3, playDays: 14 },
        kind: "players",
        courtTime: { on: false, courtIds: [], minutes: null, matchMinutes: 40, needsConfirmation: true },
        team: null,
        players: 2,
        season: { id: 1, number: 1, startedOn: "2026-11-01" },
        seasons: [{ id: 1, number: 1, startedOn: "2026-11-01", endedOn: null }],
        viewing: { id: 1, number: 1, startedOn: "2026-11-01", endedOn: null },
        rows: [
          { playerId: 20, rank: 1, name: "Top Holder / Top Partner", frozenUntil: null },
          { playerId: 21, rank: 2, name: "Low Holder / Low Partner", frozenUntil: null },
        ],
        results: [],
      },
      mine: [],
      partnered: [
        { playerId: 20, name: "Top Holder / Top Partner", participantId: null, rank: 1, frozenUntil: null, targets: [], open: [challenge], history: [], bookingPage: "/venue/1", partner: null, asPartner: true },
      ],
      people: [],
      signedIn: true,
    };
    render(<LadderPage />);
    await act(async () => {});
    const t = translator("en");
    expect(screen.getByText(t("ptp.ui.partnerOn", { name: "Top Holder / Top Partner" }))).toBeTruthy();
    expect(screen.queryByText(t("pmsg.open", { what: t("pmsg.what.match") }))).toBeNull();
    expect(screen.queryByRole("button", { name: t("ldp.freeze") })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("ldp.confirm") }));
    await act(async () => {});
    expect(posts.at(-1)).toMatchObject({ action: "confirm", version: 3 });
  });
});

import { describe, expect } from "vitest";
import { courtFor, dayAhead, scenario, signInOwner, signUp, url, type Actor, type Scenario } from "./harness";

/**
 * Tournaments as players meet them: entering, being told from which day a
 * result can be reported, and the venue's staff entering one; nobody but the
 * players in a match may report it.
 */

// Further out than the other scenarios' bookings, so the draw finds its courts free.
let day = 20;

async function tournamentWithPlayers(s: Scenario, names: [string, string]) {
  const owner = await signInOwner(await s.actor("Organiser"));
  const { venueId, courtIds } = await courtFor();
  const date = dayAhead(day++);
  const made = await owner.api("POST", "/api/admin/tournaments", {
    venueId,
    courtIds: courtIds.slice(-1),
    name: `UAT Cup ${date}`,
    sport: "badminton",
    format: "knockout",
    teamSize: 1,
    entryFee: 0,
    maxEntries: 8,
    startsOn: date,
    endsOn: date,
    startHour: 9,
    endHour: 18,
    resultsBy: "players",
  });
  if (made.status !== 201) throw new Error(`tournament: ${JSON.stringify(made.body)}`);
  const id = (made.body.tournament as { id: number }).id;
  const players: Actor[] = [];
  for (const name of names) {
    const p = await signUp(await s.actor(name));
    players.push(p);
    await s.step(p, "enters the tournament on its page", async () => {
      await p.page.goto(`${url}/tournaments/${id}`);
      await p.page.getByRole("button", { name: "Enter" }).click();
      await p.page.getByText("You're entered").waitFor();
    });
  }
  await s.step(owner, "closes entries and makes the draw", async () => {
    expect((await owner.api("POST", `/api/admin/tournaments/${id}`, { action: "close" })).status).toBe(200);
    expect((await owner.api("POST", `/api/admin/tournaments/${id}`, { action: "draw" })).status).toBe(200);
  });
  const detail = (await owner.api("GET", `/api/admin/tournaments/${id}`)).body.tournament as {
    matches: { id: number; a: number | null; b: number | null }[];
    entries: { id: number; userId: number | null; name: string }[];
  };
  const match = detail.matches.find((m) => m.a !== null && m.b !== null)!;
  return { owner, id, players, match };
}

describe("tournaments", () => {
  // A tournament starts after today (so players can enter) and a result is reported on or after its match's day
  // (TN_REPORT_NOT_YET, B326), so in one visit players meet the wait, and only staff enter a result. Reporting on the day,
  // confirming and disputing are covered with the match on today in tests/match-reports.test.ts.
  scenario("Tournament 1: players enter, and are told the result is reported from the day the match is played", async (s) => {
    const { id, players, match } = await tournamentWithPlayers(s, ["Amir", "Bee"]);
    const [amir] = players;
    await s.step(amir, "sees from which day the result can be reported, with no form to send it before then", async () => {
      await amir.page.goto(`${url}/tournaments/${id}`);
      await amir.page.getByText(/You can report the result from/).waitFor();
      expect(await amir.page.getByRole("button", { name: "Send the result" }).count()).toBe(0);
    });
    await s.step(amir, "cannot send one early through the API either", async () => {
      const r = await amir.api("POST", `/api/tournaments/${id}`, { action: "report", matchId: match.id, winner: match.a, score: "21-15, 21-17" });
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(r.body.code).toBe("TN_REPORT_NOT_YET");
    });
  });

  scenario("Tournament 2: only players may report, and the venue's staff enter a result", async (s) => {
    const { owner, id, players, match } = await tournamentWithPlayers(s, ["Chen", "Devi"]);
    const [, devi] = players;
    const outsider = await signUp(await s.actor("Outsider"));
    await s.step(outsider, "cannot report a match they are not in", async () => {
      const r = await outsider.api("POST", `/api/tournaments/${id}`, { action: "report", matchId: match.id, winner: match.a, score: "21-0, 21-0" });
      expect(r.status).toBeGreaterThanOrEqual(400);
    });
    await s.step(owner, "enters the result as staff", async () => {
      const entries = ((await owner.api("GET", `/api/admin/tournaments/${id}`)).body.tournament as { entries: { id: number; name: string }[] }).entries;
      const deviEntry = entries.find((e) => e.name.startsWith("Devi"))!.id;
      // Scores are written from the first-named side's view.
      const score = match.a === deviEntry ? "19-21, 21-18, 21-15" : "21-19, 18-21, 15-21";
      const r = await owner.api("POST", `/api/admin/tournaments/${id}/matches/${match.id}`, { winner: deviEntry, score });
      expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    });
    await s.step(devi, "sees the venue's result stand", async () => {
      await devi.page.goto(`${url}/tournaments/${id}`);
      await devi.page.getByText(/Winner: Devi/).waitFor();
    });
  });
});

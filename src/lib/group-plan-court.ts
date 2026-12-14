import { getDb, withTransaction } from "./db";
import { validPlanToken, type GroupPlanView } from "./group-plans";
import { LISTED_PUBLICLY } from "./listing";
import { searchAvailability } from "./store";
import { isPastSlot } from "./time";
import { venueZoneOf } from "./zones";
import { withSource } from "./booking-source";

export interface CourtProposalInput {
  venueId: number;
  courtId: number;
  startMin: number;
}
export interface CourtProposalView {
  venueName: string;
  courtName: string;
  startMin: number;
  endMin: number;
  path: string | null;
}

export function readCourtProposal(body: Record<string, unknown>): CourtProposalInput | null {
  const { venueId, courtId, startMin } = body;
  const id = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
  if (!id(venueId) || !id(courtId) || typeof startMin !== "number" ||
      !Number.isInteger(startMin) || startMin < 0 || startMin >= 1440) return null;
  return { venueId, courtId, startMin };
}

/** Only ordinary public, timed, whole-court results, not named-participant, game or arrival-assigned inventory. */
export async function proposeGroupCourt(id: string, ownerId: number, input: CourtProposalInput, scope?: number[]): Promise<boolean> {
  if (!validPlanToken(id) || !readCourtProposal({ ...input }) || (scope && !scope.includes(input.venueId))) return false;
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(
      "SELECT choices, dates, selected_option FROM group_plans WHERE id = ? AND owner_id = ? AND expires_at > now() AND closed_at IS NOT NULL FOR UPDATE"
    ).get(id, ownerId) as { choices: string; dates: string; selected_option: number | null } | undefined;
    if (!plan || plan.selected_option === null) return false;
    const choices = JSON.parse(plan.choices) as GroupPlanView["choices"];
    const date = (JSON.parse(plan.dates) as string[])[plan.selected_option];
    if (!date || input.startMin < choices.fromHour * 60 || input.startMin > choices.toHour * 60) return false;
    const results = await searchAvailability({
      sport: choices.sport, date, area: choices.area || undefined,
      venueIds: [input.venueId], fromMin: input.startMin, toMin: input.startMin,
      minutes: choices.minutes, places: choices.people, limit: 1,
    });
    const result = results[0];
    if (!result || result.court.id !== input.courtId || result.venue.access !== "public" ||
        result.startMin !== input.startMin || result.endMin - result.startMin !== choices.minutes ||
        result.court.capacity !== 1 || result.needs || result.games || result.laneOnArrival) return false;
    await db.prepare("UPDATE group_plans SET proposed_venue_id = ?, proposed_court_id = ?, proposed_start_min = ? WHERE id = ?")
      .run(input.venueId, input.courtId, input.startMin, id);
    return true;
  });
}

/** Never expose a proposal for a venue that has since stopped being publicly listed. */
export async function groupCourtProposal(plan: GroupPlanView, scope?: number[]): Promise<CourtProposalView | null> {
  if (plan.selected === null) return null;
  const row = await getDb().prepare(`
    SELECT v.id AS venue_id, v.name AS venue_name, c.id AS court_id, c.name AS court_name,
      v.time_zone, v.lat, v.lng, p.proposed_start_min AS start_min
    FROM group_plans p JOIN venues v ON v.id = p.proposed_venue_id
      JOIN courts c ON c.id = p.proposed_court_id AND c.venue_id = v.id
    WHERE p.id = ? AND p.expires_at > now() AND ${LISTED_PUBLICLY} AND v.access = 'public'
  `).get(plan.id) as { venue_id: number; venue_name: string; court_id: number; court_name: string;
    time_zone: string | null; lat: number | null; lng: number | null; start_min: number } | undefined;
  const date = plan.options[plan.selected]?.date;
  if (!row || !date || (scope && !scope.includes(row.venue_id))) return null;
  const past = isPastSlot(date, row.start_min / 60, venueZoneOf(row));
  const query = new URLSearchParams({ date, sport: plan.choices.sport, court: String(row.court_id),
    start: String(row.start_min), minutes: String(plan.choices.minutes) });
  if (plan.choices.people > 1) query.set("places", String(plan.choices.people));
  return {
    venueName: row.venue_name, courtName: row.court_name, startMin: row.start_min,
    endMin: row.start_min + plan.choices.minutes,
    path: past ? null : withSource(`/venue/${row.venue_id}?${query}`, "shared"),
  };
}

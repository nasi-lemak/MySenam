import { getDb, withTransaction } from "./db";
import { validPlanToken, type GroupPlanView } from "./group-plans";
import { LISTED_PUBLICLY } from "./listing";
import { searchAvailability } from "./store";
import { isPastSlot } from "./time";
import { venueZoneOf } from "./zones";
import { withSource } from "./booking-source";
import { standingGroupBooking } from "./group-plan-booking";
import { gameForViewer, openGameOn } from "./games";
import { blockedInGame } from "./player-safety";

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
  state: "proposed" | "confirmed" | "unavailable";
  calendarAvailable: boolean;
  gameAvailable: boolean;
  /** Only once booked and standing: the venue's public address and its *Getting here* section (arrival details). */
  venueAddress: string | null;
  arrivalPath: string | null;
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
export async function proposeGroupCourt(id: string, ownerId: number, input: CourtProposalInput, scope?: number[], revision = 0): Promise<boolean> {
  if (!validPlanToken(id) || !readCourtProposal({ ...input }) || (scope && !scope.includes(input.venueId))) return false;
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(
      "SELECT choices, dates, selected_option FROM group_plans WHERE id = ? AND owner_id = ? AND expires_at > now() AND closed_at IS NOT NULL AND booking_linked_at IS NULL AND recovery_revision = ? FOR UPDATE"
    ).get(id, ownerId, revision) as { choices: string; dates: string; selected_option: number | null } | undefined;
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
async function readGroupPlanCourt(plan: GroupPlanView, scope?: number[]) {
  if (plan.selected === null) return null;
  const date = plan.options[plan.selected]?.date;
  if (!date) return null;
  const row = await getDb().prepare(`
    SELECT v.id AS venue_id, v.name AS venue_name, c.id AS court_id, c.name AS court_name,
      v.time_zone, v.lat, v.lng, v.address AS venue_address, p.proposed_start_min AS start_min,
      p.booking_linked_at IS NOT NULL AS linked,
      b.status, b.payment_status, b.deposit_paid, b.hold_until, b.code AS booking_code, b.id AS booking_id
    FROM group_plans p JOIN venues v ON v.id = p.proposed_venue_id
      JOIN courts c ON c.id = p.proposed_court_id AND c.venue_id = v.id
    LEFT JOIN bookings b ON b.id = p.linked_booking_id AND b.user_id = p.owner_id AND b.court_id = c.id
      AND b.date = ? AND b.sport = ? AND b.start_min = p.proposed_start_min
      AND b.end_min = p.proposed_start_min + ?
    WHERE p.id = ? AND p.recovery_revision = ? AND p.expires_at > now() AND ${LISTED_PUBLICLY} AND v.access = 'public'
  `).get(date, plan.choices.sport, plan.choices.minutes, plan.id, plan.revision) as { venue_id: number; venue_name: string; court_id: number; court_name: string;
    time_zone: string | null; lat: number | null; lng: number | null; start_min: number; venue_address: string; booking_code: string | null; booking_id: number | null;
    linked: boolean; status: string | null; payment_status: string | null; deposit_paid: number | string | null; hold_until: string | null } | undefined;
  if (!row || (scope && !scope.includes(row.venue_id))) return null;
  const state = !row.linked ? "proposed" : row.status !== null && row.payment_status !== null &&
    standingGroupBooking({ status: row.status, payment_status: row.payment_status, deposit_paid: row.deposit_paid ?? 0, hold_until: row.hold_until })
    ? "confirmed" : "unavailable";
  const timeZone = venueZoneOf(row);
  const past = isPastSlot(date, row.start_min / 60, timeZone);
  const query = new URLSearchParams({ date, sport: plan.choices.sport, court: String(row.court_id),
    start: String(row.start_min), minutes: String(plan.choices.minutes) });
  if (plan.choices.people > 1) query.set("places", String(plan.choices.people));
  const view: CourtProposalView = {
    venueName: row.venue_name, courtName: row.court_name, startMin: row.start_min,
    endMin: row.start_min + plan.choices.minutes,
    state, calendarAvailable: state === "confirmed" && !past, gameAvailable: false,
    path: past || state !== "proposed" ? null : withSource(`/venue/${row.venue_id}?${query}`, "shared"),
    venueAddress: state === "confirmed" && row.venue_address ? row.venue_address : null,
    arrivalPath: state === "confirmed" ? `/venue/${row.venue_id}#getting-here` : null,
  };
  return { view, date, timeZone, venueAddress: row.venue_address, bookingCode: row.booking_code, bookingId: row.booking_id };
}

async function visiblePlanGame(bookingId: number, viewerId: number | null): Promise<number | null> {
  // A plan link is not a game invitation, not even for a signed-in visitor.
  if (viewerId === null) return null;
  const gameId = await openGameOn(bookingId);
  if (gameId === null) return null;
  const game = await gameForViewer(gameId, viewerId);
  if (!game || game.status === "cancelled") return null;
  // Existing accepted players keep access to their own place (including any
  // payment or refund); do not use the plan to suggest a blocked game.
  if (!game.yours && game.mine?.status !== "accepted" && await blockedInGame(viewerId, gameId)) return null;
  return gameId;
}

export async function groupCourtProposal(plan: GroupPlanView, scope?: number[], viewerId: number | null = null): Promise<CourtProposalView | null> {
  const found = await readGroupPlanCourt(plan, scope);
  if (!found) return null;
  if (found.view.calendarAvailable && found.bookingId !== null) {
    found.view.gameAvailable = (await visiblePlanGame(found.bookingId, viewerId)) !== null;
  }
  return found.view;
}

export async function groupPlanGame(plan: GroupPlanView, viewerId: number | null, scope?: number[]): Promise<number | null> {
  if (viewerId === null) return null;
  const found = await readGroupPlanCourt(plan, scope);
  if (!found?.view.calendarAvailable || found.bookingId === null) return null;
  return visiblePlanGame(found.bookingId, viewerId);
}

/** Calendar data is deliberately independent of the booking code, price and plan link. */
export async function groupPlanCalendarDetails(plan: GroupPlanView, scope?: number[]) {
  const found = await readGroupPlanCourt(plan, scope);
  if (!found?.view.calendarAvailable) return null;
  return { date: found.date, timeZone: found.timeZone, venueName: found.view.venueName,
    courtName: found.view.courtName, venueAddress: found.venueAddress,
    startMin: found.view.startMin, endMin: found.view.endMin };
}

/** Only an authenticated organiser may obtain these server-only handoff identifiers. */
export async function groupPlanHostBooking(plan: GroupPlanView, scope?: number[]) {
  if (!plan.owner) return null;
  const found = await readGroupPlanCourt(plan, scope);
  if (!found?.view.calendarAvailable || !found.bookingCode || found.bookingId === null) return null;
  return { code: found.bookingCode, id: found.bookingId };
}

/** Server-only booking identity for the explicit payment-share handoff, subject to the shared plan's live checks. */
export async function groupPlanShareBookingId(plan: GroupPlanView, scope?: number[]): Promise<number | null> {
  const found = await readGroupPlanCourt(plan, scope);
  return found?.view.calendarAvailable ? found.bookingId : null;
}

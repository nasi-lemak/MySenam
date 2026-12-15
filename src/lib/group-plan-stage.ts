import type { GroupPlanView } from "./group-plans";
import type { CourtProposalView } from "./group-plan-court";

/**
 * Where a group plan stands, read from what the page already has (docs/features/group-planning.md#what-each-stage-asks):
 * one stage, and from it one next action for the organiser and one for a friend. Pure, for the page and its tests.
 *
 * - `voting`: the poll is open.
 * - `closedNoDate`: voting closed through the API with no date (the page never does this; a date can still be picked).
 * - `dateChosen`: the organiser picked a date; no court suggested, nothing booked.
 * - `courtSuggested`: the organiser suggested a court; still not booked.
 * - `booked`: the organiser's booking is shown and still stands as shown.
 * - `changed`: the shown booking no longer stands (cancelled, moved, another account's, venue no longer public).
 * - `over`: the chosen date (or, with none, every date) has passed.
 */
export type PlanStage = "voting" | "closedNoDate" | "dateChosen" | "courtSuggested" | "booked" | "changed" | "over";

/** The organiser's one obvious next action at each stage. */
export type OrganiserNext = "share" | "pickDate" | "findCourt" | "bookCourt" | "showBooking" | "tellGroup" | "rearrange" | null;
/** A friend's one obvious next action: what they can do, or what they are waiting for. */
export type FriendNext = "vote" | "signInToVote" | "confirmEmailToVote" | "waitForDate" | "waitForBooking" | "addToCalendar" | "doNotTravel" | null;

export function planStage(plan: GroupPlanView, proposal: CourtProposalView | null): PlanStage {
  const linked = plan.linked || (proposal !== null && proposal.state !== "proposed");
  if (linked) {
    if (proposal?.state === "confirmed") return proposal.calendarAvailable ? "booked" : "over";
    return "changed";
  }
  const selected = plan.selected === null ? null : plan.options[plan.selected];
  if (selected ? selected.past : plan.options.every(o => o.past)) return "over";
  if (selected) return proposal ? "courtSuggested" : "dateChosen";
  return plan.closed ? "closedNoDate" : "voting";
}

/** The date with most votes that has not passed (the earliest of a tie), or null when nobody has voted. */
export function leadingOption(plan: GroupPlanView): number | null {
  let best: number | null = null;
  plan.options.forEach((option, index) => {
    if (option.past || option.votes === 0) return;
    if (best === null || option.votes > plan.options[best].votes) best = index;
  });
  return best;
}

/**
 * `bookingReady`: the organiser has a booking the plan would show now (lib/group-plan-booking.ts, groupBookingReady),
 * so showing it to the group, not booking again, is the next thing to do.
 */
export function organiserNext(stage: PlanStage, plan: GroupPlanView, bookingReady = false): OrganiserNext {
  switch (stage) {
    case "voting": return plan.options.some(o => o.votes > 0) ? "pickDate" : "share";
    case "closedNoDate": return "pickDate";
    case "dateChosen": return bookingReady ? "showBooking" : "findCourt";
    case "courtSuggested": return bookingReady ? "showBooking" : "bookCourt";
    case "booked": return "tellGroup";
    case "changed": return "rearrange";
    default: return null;
  }
}

export function friendNext(stage: PlanStage, plan: GroupPlanView): FriendNext {
  switch (stage) {
    case "voting":
      if (plan.canVote === "signIn") return "signInToVote";
      if (plan.canVote === "confirmEmail") return "confirmEmailToVote";
      return plan.voted === null ? "vote" : "waitForDate";
    case "closedNoDate": return "waitForDate";
    case "dateChosen":
    case "courtSuggested": return "waitForBooking";
    case "booked": return "addToCalendar";
    case "changed": return "doNotTravel";
    default: return null;
  }
}

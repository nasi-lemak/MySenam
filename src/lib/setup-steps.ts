/**
 * What is left to set up at a venue: the one list of the setup steps both the dashboard's checklist and the venue
 * guide's setup plan show, and the one rule for when each is needed and done (COM-04;
 * docs/features/venue-guide.md#the-checklist-and-the-journey).
 *
 * The checklist (`components/admin/SetupChecklist.tsx`, from `venueSetup` in lib/setup.ts) and the plan
 * (`lib/guide/steps.ts`, from the venue profile) each read the venue's facts their own way and present the steps their
 * own way, but which steps there are, which are needed, and whether each is done are decided here only, so the two
 * cannot disagree. Pure and browser-safe: facts in, steps out.
 *
 * None of these is what stops a venue going live: asking to go live needs only what the go-live banner lists
 * (`goLiveStatus` in lib/applications.ts). A step marked `required` is what the guide asks to be finished first.
 */

/** What the venue has done, as the setup steps read it. Each is a saved fact, never a click on the checklist. */
export interface SetupFacts {
  /** Courts (or other resources) it has. */
  courts: number;
  /** Its hours and details saved, or said to be right as they are. */
  detailsChecked: boolean;
  /** Any booking at it: the test booking of its own, or a real one. */
  testBooking: boolean;
  /** An online payment account switched on. */
  onlinePayment: boolean;
  /** A cover photo, and some facilities ticked. */
  photos: boolean;
  facilities: boolean;
  /** A pass or a membership plan still offered: something for the counter to sell. */
  counterSells: boolean;
  /** Money is taken online: an account switched on, paying online to hold, or online payments already taken (`takesMoneyOnline`). */
  onlineMoney: boolean;
  /** A manager said they reviewed the cancellation and refund terms (the guide's `cancellation-terms` review). */
  cancellationReviewed: boolean;
  /** Public holidays to come on its list, priced like the weekend (lib/peak.ts). */
  holidays: boolean;
}

/** The steps, in the order the checklist lists them. Ids are the guide's own (permanent: reviews are recorded under them). */
export const SETUP_STEP_IDS = ["courts", "details", "test-booking", "cancellation-terms", "online-payment", "photos", "holidays", "memberships"] as const;
export type SetupStepId = (typeof SETUP_STEP_IDS)[number];

export interface SetupStepState {
  id: SetupStepId;
  /** Asked to be finished first ("needed before going live" in the guide's words); it does not stop going live. */
  required: boolean;
  done: boolean;
}

/** Whether money is taken online, from the three facts that say so: the one rule (`usesOnlinePayments` reads it too). */
export function takesMoneyOnline(f: { accountEnabled: boolean; payToHold: boolean; paidOnline: boolean }): boolean {
  return f.accountEnabled || f.payToHold || f.paidOnline;
}

/** Each step, needed or not, and done or not, for these facts. */
export function setupSteps(f: SetupFacts): SetupStepState[] {
  const step = (id: SetupStepId, required: boolean, done: boolean): SetupStepState => ({ id, required, done });
  return [
    step("courts", true, f.courts > 0),
    step("details", true, f.detailsChecked),
    step("test-booking", true, f.testBooking),
    // Where money is taken online, how it goes back is settled before customers pay; otherwise it is the venue's to look at.
    step("cancellation-terms", f.onlineMoney, f.cancellationReviewed),
    step("online-payment", false, f.onlinePayment),
    step("photos", false, f.photos && f.facilities),
    // The public holidays priced like the weekend: filled in from the calendar, for the venue's state (B322).
    step("holidays", false, f.holidays),
    // What the counter sells: until there is a pass or a plan, nothing (OPS-14).
    step("memberships", false, f.counterSells),
  ];
}

/** One step's state, for these facts. */
export function setupStep(f: SetupFacts, id: SetupStepId): SetupStepState {
  return setupSteps(f).find((s) => s.id === id)!;
}

/** Every needed step done: the checklist is then put away, and the plan counts all its needed steps done. */
export function setupComplete(steps: readonly SetupStepState[]): boolean {
  return steps.every((s) => !s.required || s.done);
}

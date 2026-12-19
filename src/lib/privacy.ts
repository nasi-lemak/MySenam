import { DELIVERIES_OF_USER, PAYMENTS_OF_USER } from "./erasure-traces";
import { getDb } from "./db";
import { ATTEMPT_EMPTY_DAYS, ATTEMPT_REPLAY_DAYS } from "./booking-attempts";
import { ATTEMPT_MARKER_DAYS } from "./attempt-key";
import { addDays, todayISO } from "./time";
import { deleteStaleDrafts, STALE_DRAFT_DAYS, staleDrafts } from "./drafts";
import { forgetPlayer } from "./games";
import { withdraw } from "./tournaments";
import { forgetLeaguePlayer } from "./leagues";
import { removeVenuePhotoFiles } from "./photos";
import { money } from "./region";
import { englishOf, said, type StaffText } from "./staff-text";
import { ACCOUNT_ACTS_FOR, VERIFIED_BY_ROLE, participantsExport, unusedParticipantsWhere } from "./participants";
import { ACTIVE_CASE_GROUPS } from "./youth-evidence-sql";
import { reportRetentionDays as messageReportDays, threadRetentionDays as messageThreadDays, youthThreadRetentionDays as messageYouthDays } from "./message-privacy";

/**
 * Personal data: what is kept, for how long, and how somebody gets it back or
 * gets rid of it.
 *
 * Malaysia's PDPA gives a person the right to see what is held about them and
 * to have it corrected or removed, and it expects data to be kept no longer
 * than the purpose needs. Three obligations follow, and each is a function
 * here: export, erasure, and retention.
 *
 * The hard part is not the deleting. It is that a booking is *also* the
 * venue's accounting record, so "forget me" cannot mean "make the takings
 * disappear". Erasure therefore anonymises rather than deletes: the money and
 * the hour survive, the person does not.
 *
 * The second hard part is deciding what counts as *theirs*. A phone number is
 * not identity here — nothing verifies it, so anybody can register an account
 * claiming any number. Keying on it would let somebody register with a
 * stranger's number and then read that stranger's history, or cancel their
 * courts. So both export and erasure follow `user_id` and nothing else.
 * Anything sold across a counter to a phone number — a pass, a membership, an
 * induction — is reachable through the venue, which checks who it is talking
 * to in person.
 */

/** How long each kind of record lives once it stops being operationally useful. */
export const RETENTION = {
  /**
   * Door codes tie a named person to a time and a building. It is the most
   * sensitive thing here and the least useful once an incident window has
   * passed, so it goes first.
   */
  accessRevealDays: 180,
  /** Arrivals, once the day they belong to is long gone. */
  checkInDays: 365,
  /** Queue entries that were claimed, expired or cancelled. */
  waitlistDays: 90,
  /** Short-lived operational observations, not customer strikes. */
  rescheduleObservationDays: 90,
  /**
   * WhatsApp and email messages, once sent or given up on. Each one carries a
   * phone number or address and a body that names the customer, and there is
   * one or more for every booking: kept for ever, it is both the biggest
   * table and the most personal. Long enough to answer "did they get it?".
   */
  messageDays: 90,
  /**
   * A message staff or a coach sent to everyone booked on a session (lib/session-messages.ts): its text as written, who sent it and
   * which bookings it could not reach. As long as the outbox keeps the emails it went out as: the team's decision of 23 November 2026.
   */
  sessionMessageDays: 90,
  /** What was sent to a venue's own systems, delivered or given up on: each carries a booking, name and all. */
  webhookDeliveryDays: 30,
  /** A booking stops naming anybody after this, but its money stays. */
  bookingIdentityDays: 730,
  /**
   * Attendance marks (lib/attendance.ts): who came to a class or lesson, a walk-in's name and the instructor's note, with the register's
   * lock and each correction, after the session's day; the same period as the booking's own names.
   */
  attendanceDays: 730,
  /** Withdrawn out-of-hours access, kept a while in case it is disputed. */
  revokedInductionDays: 365,
  /**
   * A participant nobody acts for any more (every guardian account's
   * relationship ended or archived this long ago; no linked login), or one a
   * venue added and nobody has used this long, once nothing still rests on
   * them: no application, no sign-off or induction in force and no booking
   * in that time or to come (lib/participants.ts).
   */
  archivedManagedDays: 365,
  /**
   * A venue application whose emailed link was never followed: somebody's
   * name, email and password hash, with nobody shown to want it kept.
   */
  unconfirmedApplicationDays: 7,
  /** A private hire enquiry: answered long since, or never will be. */
  enquiryDays: 365,
  /** A support case to the platform's operator (lib/support.ts), after it was closed: the team's decision of 23 November 2026. */
  supportCaseDays: 730,
  /**
   * A customer a venue brought across from its old records (lib/customer-import.ts, `venue_customers`): by then they have
   * booked (and their bookings make them known at the counter) or have not come for two years.
   */
  importedCustomerDays: 730,
  /**
   * A phone check's code or link, used or not: a number, and who claimed it.
   * Only the last day's count matters (the daily caps).
   */
  phoneCodeDays: 1,
  /**
   * A customer's counter code for a first-time offer (lib/counter-promo.ts): who it was for, the venue, the number's key
   * and which booking used it, good for ten minutes. The booking and the code's use keep what the books need.
   */
  counterPromoDays: 1,
  /*
   * Applications to be approved for an activity (lib/approval-retention.ts;
   * docs/architecture/privacy.md#applications-to-be-approved-for-an-activity).
   * Provisional defaults the owner accepted, each by its purpose, and each the
   * most an activity's own setting may be: longer only under a recorded hold.
   * Not statutory periods; subject to legal review.
   */
  /**
   * A supporting document (a certificate), after the decision: long enough to
   * answer a question about it. What was seen stays on the sign-off it wrote.
   */
  approvalDocumentDays: 90,
  /**
   * The review or appeal window: a refused, withdrawn or lapsed application's
   * documents, or those of an approval that has ended, go this long after.
   */
  approvalReviewDays: 30,
  /**
   * An application's answers, declarations and history, after it closed
   * (refused, withdrawn, lapsed, or its approval ended); on an approval still
   * standing, after the decision, leaving the approval itself.
   */
  approvalRequestDays: 365,
  /** What is left of a deleted application (that it existed, how it ended, who decided), and who opened its documents. */
  approvalAuditDays: 730,
  /** A hold placed by a manager lasts at most this long, and a manager may keep one application at most the second figure in all. */
  approvalManagerHoldDays: 90,
  approvalManagerHoldTotalDays: 180,
  /** A hold placed by the platform owner lasts at most a year at a time. */
  approvalOwnerHoldDays: 365,
  /**
   * A member's own reason for asking to freeze their membership (lib/membership-freezes.ts), after the request was decided
   * or withdrawn: long enough to answer a question about the decision. The request's dates and outcome stay with the membership.
   */
  freezeReasonDays: 90,
} as const;

export interface RetentionLine {
  what: string;
  /** The same, as a phrase a staff screen says in the staff language. */
  whatPhrase: StaffText;
  /** Days after which the record, or the person inside it, goes. */
  days: number;
  /** A period set in years instead (e-invoice records): `days` is then the same, roughly. */
  years?: number;
  /** What actually happens when the clock runs out. */
  action: "deleted" | "anonymised";
  affected: number;
}

/** What a booking's customer is called once nobody is entitled to know. */
export const ANONYMOUS = "(removed)";

/**
 * One line of the policy: which rows are due, and what happens to them.
 *
 * Counting what is due and acting on it share the same `where`, so the
 * screen that says what a prune will do cannot drift from what it does.
 * Every `where` compares a stored timestamp with a date directly — text in
 * 'YYYY-MM-DD HH:MM:SS' sorts by time, so `< '2026-01-01'` means "before that
 * day" — which lets an index answer it (see db/migrations/0002).
 */
interface Rule {
  what: StaffText;
  days: number;
  action: RetentionLine["action"];
  table: string;
  where: string;
  /** For an anonymising rule: what the matching rows become. */
  set?: string;
  /**
   * For one a single UPDATE cannot do: applied to the rows `where` matches
   * (given the cutoff), before the other rules, so what they clear (the
   * booking's names) is still there to know.
   */
  apply?: (where: string, cutoff: string) => Promise<void>;
}

const RULES: Rule[] = [
  {
    what: said("srv.ret.phoneCodes"),
    days: RETENTION.phoneCodeDays,
    action: "deleted",
    table: "phone_codes",
    where: "created_at < ?",
  },
  {
    // Counter codes for a first-time offer (lib/counter-promo.ts), used or not, and who looked each up.
    what: said("srv.ret.counterPromo"),
    days: RETENTION.counterPromoDays,
    action: "deleted",
    table: "counter_promo_permissions",
    where: "created_at < ?::date",
  },
  {
    what: said("srv.ret.enquiries"),
    days: RETENTION.enquiryDays,
    action: "deleted",
    table: "hire_enquiries",
    where: "created_at < ?",
  },
  {
    // A support case and its replies and notes (lib/support.ts), two years after it was closed; reopening it starts again.
    what: said("spt.ret.cases"),
    days: RETENTION.supportCaseDays,
    action: "deleted",
    table: "support_cases",
    where: "status = 'closed' AND closed_at < ?::timestamptz",
  },
  {
    what: said("srv.imp.retention"),
    days: RETENTION.importedCustomerDays,
    action: "deleted",
    table: "venue_customers",
    where: "created_at < ?::date",
  },
  {
    what: said("srv.ret.doorCodes"),
    days: RETENTION.accessRevealDays,
    action: "deleted",
    table: "access_reveals",
    where: "revealed_at < ?",
  },
  {
    // What a venue's door device was answered (lib/entry-devices.ts): which door, allowed or not, the account's or booking's id.
    // A door log ties a person to a time and a building, so it goes with the door codes shown.
    what: said("srv.ret.deviceEvents"),
    days: RETENTION.accessRevealDays,
    action: "deleted",
    table: "entry_device_events",
    where: "at < ?::timestamptz",
  },
  {
    what: said("srv.ret.arrivals"),
    days: RETENTION.checkInDays,
    action: "deleted",
    table: "check_ins",
    where: "checked_in_at < ?",
  },
  {
    // Entries without a booking (lib/entries.ts): who came in and when, kept as long as arrivals at the desk.
    what: said("srv.ret.entries"),
    days: RETENTION.checkInDays,
    action: "deleted",
    table: "entries",
    where: "admitted_at < ?::timestamptz",
  },
  {
    what: said("srv.ret.rescheduleObservations"),
    days: RETENTION.rescheduleObservationDays,
    action: "deleted",
    table: "customer_reschedule_events",
    where: "moved_at < ?::timestamptz",
  },
  {
    what: said("srv.ret.waitlist"),
    days: RETENTION.waitlistDays,
    action: "deleted",
    table: "waitlist",
    where: "status IN ('claimed','expired','cancelled') AND created_at < ?",
  },
  {
    what: said("srv.ret.messages"),
    days: RETENTION.messageDays,
    action: "deleted",
    table: "messages",
    // Never one still waiting to go.
    where: "status IN ('sent','abandoned') AND created_at < ?",
  },
  {
    // A message to everyone booked on a session (lib/session-messages.ts), with who sent it and which bookings it did not reach.
    what: said("smsg.ret"),
    days: RETENTION.sessionMessageDays,
    action: "deleted",
    table: "session_messages",
    where: "sent_at < ?::timestamptz",
  },
  {
    what: said("srv.ret.webhooks"),
    days: RETENTION.webhookDeliveryDays,
    action: "deleted",
    table: "webhook_deliveries",
    // Delivered, or tried as often as it will be, or waiting on an address turned off (nothing sends those: they would stay for
    // ever); never one still to go to an address that is on.
    where:
      "(delivered_at IS NOT NULL OR attempts >= 8 OR NOT EXISTS (SELECT 1 FROM webhook_endpoints e WHERE e.id = webhook_deliveries.endpoint_id AND e.active = 1)) AND created_at < ?",
  },
  {
    what: said("srv.ret.bookingNames"),
    days: RETENTION.bookingIdentityDays,
    action: "anonymised",
    table: "bookings",
    // The literal, not a parameter, so the planner can use the partial index
    // that holds only bookings still naming somebody.
    where: `date < ? AND name <> '${ANONYMOUS}'`,
    // The booking survives — its price is the venue's record. The person in
    // it does not, nor anybody it was booked for.
    set: `name = '${ANONYMOUS}', phone = '', email = NULL, check_in_token = NULL, participant_name = NULL`,
  },
  {
    // A booker's own list of who owes them on a booking (lib/share-lists.ts): the friends' names they typed go with the
    // booking's names, the whole list with them (nothing of the venue's is on it).
    what: said("owe.ret.lists"),
    days: RETENTION.bookingIdentityDays,
    action: "deleted",
    table: "share_lists",
    where: "booking_id IN (SELECT id FROM bookings WHERE date < ?)",
  },
  {
    // Whoever added extras after booking (lib/addon-purchases.ts): the purchase stays, with its booking, the person does not.
    what: said("srv.ret.bookingNames"),
    days: RETENTION.bookingIdentityDays,
    action: "anonymised",
    table: "addon_purchases",
    where: `created_at < ? AND name <> '${ANONYMOUS}'`,
    set: `name = '${ANONYMOUS}', phone = NULL`,
  },
  {
    // The payer of an online payment (the name and number typed when paying): the money row stays, as the booking does, the person does not (docs/architecture/privacy.md#online-payments).
    what: said("fx7.ret.payers"),
    days: RETENTION.bookingIdentityDays,
    action: "anonymised",
    table: "online_payments",
    where: `created_at < ? AND ((payer_name IS NOT NULL AND payer_name <> '${ANONYMOUS}') OR payer_phone IS NOT NULL)`,
    set: `payer_name = CASE WHEN payer_name IS NULL THEN NULL ELSE '${ANONYMOUS}' END, payer_phone = NULL`,
  },
  {
    // A register's marks (lib/attendance.ts): who came, a walk-in's name and a note; each correction goes with its mark.
    what: said("clsb.ret.attendance"),
    days: RETENTION.attendanceDays,
    action: "deleted",
    table: "attendance_marks",
    where: "session_date < ?",
  },
  {
    what: said("clsb.ret.attendance"),
    days: RETENTION.attendanceDays,
    action: "deleted",
    table: "attendance_sessions",
    where: "session_date < ?",
  },
  {
    // Make-ups earned by an absence told in advance (lib/class-makeups.ts): kept as long as the register they came from, after their last day.
    what: said("clsb.ret.attendance"),
    days: RETENTION.attendanceDays,
    action: "deleted",
    table: "class_makeups",
    where: "expires_on < ?",
  },
  {
    // A class place a customer moved to another session (lib/class-place-moves.ts): kept as long as the register of the session it went to.
    what: said("clsb.ret.attendance"),
    days: RETENTION.attendanceDays,
    action: "deleted",
    table: "class_place_moves",
    where: "to_date < ?",
  },
  {
    // A class place its customer gave up for one session (lib/class-place-releases.ts): kept as long as that session's register.
    what: said("clsb.ret.attendance"),
    days: RETENTION.attendanceDays,
    action: "deleted",
    table: "class_place_releases",
    where: "session_date < ?",
  },
  {
    // How a class place met the class's ages, as declared (lib/class-entry.ts): kept as long as the register of its session.
    what: said("clsb.ret.attendance"),
    days: RETENTION.attendanceDays,
    action: "deleted",
    table: "class_age_checks",
    where: "session_date < ?",
  },
  {
    // A member's reason for asking to freeze their membership (lib/membership-freezes.ts): cleared once the request has been closed this long.
    what: said("frz.ret.reasons"),
    days: RETENTION.freezeReasonDays,
    action: "anonymised",
    table: "membership_freeze_requests",
    where: "reason IS NOT NULL AND status <> 'open' AND closed_at < ?::timestamptz",
    set: "reason = NULL",
  },
  {
    // A lesson the venue moved (lib/lesson-venue-moves.ts): where it was and is, the price difference and the member of staff who moved it.
    what: said("clsb.ret.lessonMoves"),
    days: RETENTION.attendanceDays,
    action: "deleted",
    table: "lesson_moves",
    where: "moved_at < ?::timestamptz",
  },
  {
    what: said("ptc.ret.placeNames"),
    days: RETENTION.bookingIdentityDays,
    action: "anonymised",
    table: "booking_participants",
    // Who took each place, by name, goes with the booking's names; the participant link stays theirs.
    where: "name IS NOT NULL AND booking_id IN (SELECT id FROM bookings WHERE date < ?)",
    set: "name = NULL",
  },
  {
    what: said("ptc.ret.placeNames"),
    days: RETENTION.bookingIdentityDays,
    action: "anonymised",
    // Who was taken off a booking (lib/place-withdrawals.ts), by name, goes with the booking's names; what it cost stays.
    table: "place_withdrawals",
    where: "name IS NOT NULL AND booking_id IN (SELECT id FROM bookings WHERE date < ?)",
    set: "name = NULL",
  },
  {
    what: said("srv.ret.receiptNames"),
    days: RETENTION.bookingIdentityDays,
    action: "anonymised",
    table: "receipts",
    // Due by its date, the customer or the names inside its lines still there; and one anonymised before its
    // lines' names were cleared too (an erasure before migration 0207), whatever its date.
    where: `(names_cleared_at IS NULL OR customer_name <> '${ANONYMOUS}')
            AND (issued_at < ? OR (customer_name = '${ANONYMOUS}' AND names_cleared_at IS NULL))`,
    // Kept for the books, like the bookings: what was sold and the tax on it. Nobody named: not the customer,
    // nor whom its lines were for (lib/receipt-names.ts).
    apply: async (where, cutoff) => (await import("./receipt-names")).anonymiseReceipts(where, cutoff),
  },
  {
    what: said("srv.ret.access"),
    days: RETENTION.revokedInductionDays,
    action: "deleted",
    table: "inductions",
    where: "revoked_at IS NOT NULL AND revoked_at < ?",
  },
  {
    what: said("srv.ret.signOffs"),
    days: RETENTION.revokedInductionDays,
    action: "deleted",
    table: "sign_offs",
    where: "revoked_at IS NOT NULL AND revoked_at < ?",
  },
  {
    what: said("ptc.ret.participants"),
    days: RETENTION.archivedManagedDays,
    action: "deleted",
    table: "participants",
    where: unusedParticipantsWhere(RETENTION.archivedManagedDays),
  },
  {
    what: said("srv.ret.applications"),
    days: RETENTION.unconfirmedApplicationDays,
    action: "deleted",
    table: "venue_applications",
    where: "email_check = 'waiting' AND created_at < ?",
  },
  {
    // A conversation between players, once its game, team, group or fixture has ended (MESSAGE_RETENTION_DAYS; lib/message-privacy.ts).
    what: said("pmg.ret.threads"),
    days: messageThreadDays(),
    action: "deleted",
    table: "player_message_threads",
    where: "ended_at IS NOT NULL AND ended_at < ? AND youth = 0",
    apply: async (_where, cutoff) => (await import("./message-privacy")).pruneMessages(cutoff),
  },
  {
    // A supervised youth group's conversation, once its group has ended, for a shorter period (YOUTH_MESSAGE_RETENTION_DAYS); and the words of a message a supervisor removed, sooner (YOUTH_REMOVED_RETENTION_DAYS).
    what: said("pmg.ret.youthThreads"),
    days: messageYouthDays(),
    action: "deleted",
    table: "player_message_threads",
    // Never while a case is active in the group (a report open or its restriction in force, a review or a request for one open, a legal hold): lib/youth-evidence-sql.ts.
    where: `ended_at IS NOT NULL AND ended_at < ? AND youth = 1 AND context_id NOT IN (${ACTIVE_CASE_GROUPS})`,
    apply: async (_where, cutoff) => (await import("./message-privacy")).pruneYouthMessages(cutoff),
  },
  {
    // A report of a message in an ordinary (adults') thread and the copy frozen with it, once dealt with (MESSAGE_REPORT_RETENTION_DAYS). A report in a youth
    // thread is safeguarding evidence: no period is invented for it (lib/youth-evidence.ts; ADR 0052).
    what: said("pmg.ret.reports"),
    days: messageReportDays(),
    action: "deleted",
    table: "player_message_reports",
    where: "urgent = 0 AND status = 'reviewed' AND reviewed_at < ?",
    apply: async (_where, cutoff) => (await import("./message-privacy")).pruneMessageReports(cutoff),
  },
];

/** What a prune would do right now, without doing it. */
export async function retentionDue(): Promise<RetentionLine[]> {
  const db = getDb();
  const today = todayISO();
  const count = async (sql: string, ...args: unknown[]) =>
    (await db.prepare(sql).get(...args) as { n: number }).n;

  const lines: RetentionLine[] = [];
  for (const rule of RULES)
    lines.push({
      what: englishOf(rule.what),
      whatPhrase: rule.what,
      days: rule.days,
      action: rule.action,
      affected: await count(`SELECT COUNT(*) AS n FROM ${rule.table} WHERE ${rule.where}`, addDays(today, -rule.days)),
    });
  // Closed safeguarding cases, only where the install itself sets a period (SAFEGUARDING_EVIDENCE_RETENTION_DAYS, which needs legal approval before it is set).
  const evidenceDays = (await import("./youth-launch")).safeguardingEvidenceRetentionDays();
  if (evidenceDays !== null) {
    const evidence = said("msg4.ret.evidence");
    lines.push({ what: englishOf(evidence), whatPhrase: evidence, days: evidenceDays, action: "deleted", affected: await (await import("./youth-evidence")).safeguardingEvidenceDue() });
  }
  // Applications to be approved for an activity: by purpose, per activity, and never while held.
  lines.push(...(await (await import("./approval-retention")).approvalRetentionDue()));
  // E-invoice records, after the install's statutory period (lib/einvoice-retention.ts): a sent one cleared to a
  // tombstone for the books, a draft never sent deleted (lib/myinvois.ts pruneEInvoices).
  const einvoiceYears = (await (await import("./einvoice-retention")).einvoiceRetention()).years;
  const einvoices = said("ei8.ret.einvoices");
  lines.push({
    what: englishOf(einvoices),
    whatPhrase: einvoices,
    days: Math.round(einvoiceYears * 365.25),
    years: einvoiceYears,
    action: "anonymised",
    affected: await (await import("./myinvois")).einvoicesDue(),
  });
  // The erasure ledger, once no backup that could be restored is old enough to need it (lib/erasure-ledger.ts).
  const ledger = await import("./erasure-ledger");
  const erased = said("srv.retx.erasureLedger");
  lines.push({ what: englishOf(erased), whatPhrase: erased, days: ledger.ERASURE_LEDGER_DAYS, action: "deleted", affected: await ledger.ledgerDue() });
  const drafts = said("srv.ret.drafts", { n: STALE_DRAFT_DAYS });
  const sessions = said("srv.ret.sessions");
  lines.push({
    what: englishOf(drafts),
    whatPhrase: drafts,
    days: STALE_DRAFT_DAYS,
    action: "deleted",
    affected: (await staleDrafts()).length,
  });
  lines.push({
    what: englishOf(sessions),
    whatPhrase: sessions,
    days: 0,
    action: "deleted",
    affected:
      (await count("SELECT COUNT(*) AS n FROM sessions WHERE expires_at < datetime('now')")) +
      (await count("SELECT COUNT(*) AS n FROM admin_sessions WHERE expires_at < datetime('now')")),
  });
  return lines;
}

export interface PruneResult {
  ranAt: string;
  lines: RetentionLine[];
  total: number;
}

/**
 * Apply the retention policy.
 *
 * At most once a day: from the scheduler's minute tick (lib/scheduler.ts),
 * and, where that is turned off, whenever staff open the dashboard.
 */
export async function pruneOldData(): Promise<PruneResult> {
  const db = getDb();
  const today = todayISO();
  const lines = await retentionDue();
  let photoKeys: string[] = [];

  const approvals = await import("./approval-retention");
  const ledger = await import("./erasure-ledger");
  await db.transaction(async () => {
    photoKeys = [];
    // Applications first, so an approval's end is noted before the sign-off it rests on can go.
    await approvals.pruneApprovals();
    await (await import("./youth-evidence")).pruneSafeguardingEvidence();
    await ledger.pruneErasureLedger();
    await (await import("./myinvois")).pruneEInvoices();
    // Those that read other records first (a receipt's names, from its booking), before the other rules clear them.
    for (const rule of RULES) if (rule.apply) await rule.apply(rule.where, addDays(today, -rule.days));
    for (const rule of RULES) {
      if (rule.apply) continue;
      const cutoff = addDays(today, -rule.days);
      await db
        .prepare(
          rule.set
            ? `UPDATE ${rule.table} SET ${rule.set} WHERE ${rule.where}`
            : `DELETE FROM ${rule.table} WHERE ${rule.where}`
        )
        .run(cutoff);
    }
    await deleteStaleDrafts(photoKeys);
    await db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
    await db.prepare("DELETE FROM admin_sessions WHERE expires_at < datetime('now')").run();
    // Shared rate-limit windows that have passed.
    await db.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").run(Date.now());
    // Errors, 90 days after they last happened: long enough to see one is fixed.
    await db.prepare("DELETE FROM error_events WHERE last_at < ?").run(`${addDays(todayISO(), -90)} 00:00:00`);
    // The staff activity log: two years, long enough for any dispute or audit.
    // Entries about youth messaging are audit records (class (c), ADR 0052): no period is invented for them, and they are never deleted by this.
    await db.prepare("DELETE FROM staff_actions WHERE created_at < ? AND action NOT LIKE 'messages.youth%'").run(`${addDays(todayISO(), -730)} 00:00:00`);
    // The record that a customer was owed a message (lib/notices-owed.ts), once it was told: nothing in it is personal, and 60 days is long past any sweep.
    await db.prepare("DELETE FROM notices_owed WHERE told_at IS NOT NULL AND told_at < ?").run(`${addDays(todayISO(), -60)} 00:00:00`);
    // Booking attempts' keys (lib/booking-attempts.ts; ADR 0103; B124 as decided 11 December 2026): an answered or finished
    // one seven days after it was answered or finished, answered again all that time; one with nothing standing under it
    // two days after it was made; one stopped part-way (bookings made, never finished) never before it is reconciled (the
    // app finished it, or the owner marked its alert dealt with), then seven days after that and not before the day after
    // the last date it was for, so its key never books again while that booking could still be made. Nothing personal in
    // them; their links to bookings go with them.
    await db
      .prepare(
        `WITH removed AS (DELETE FROM booking_attempts a
          WHERE ((a.booking_ids IS NOT NULL OR a.settled_at IS NOT NULL)
                  AND COALESCE(a.answered_at, a.settled_at, a.created_at) < now() - interval '${ATTEMPT_REPLAY_DAYS} days')
             OR (a.booking_ids IS NULL AND a.settled_at IS NULL AND a.created_at < now() - interval '${ATTEMPT_EMPTY_DAYS} days'
                  AND NOT EXISTS (SELECT 1 FROM booking_attempt_bookings l WHERE l.attempt_key = a.key) AND NOT (a.made > 0 AND a.plan IS NULL))
             OR (a.booking_ids IS NULL AND a.settled_at IS NULL AND a.resolved_at < now() - interval '${ATTEMPT_REPLAY_DAYS} days'
                  AND (a.keep_until IS NULL OR a.keep_until < CURRENT_DATE))
          RETURNING a.key, a.booking_ids, a.settled_at, a.resolved_at, a.keep_until
        )
        INSERT INTO booking_attempt_tombstones (key_digest, expires_at)
          SELECT encode(sha256(convert_to(key, 'UTF8')), 'hex'),
                 CASE WHEN key LIKE 'v1-%' THEN now() + interval '${ATTEMPT_MARKER_DAYS} days'
                      ELSE GREATEST(now() + interval '400 days', keep_until::timestamptz) END
            FROM removed
           WHERE booking_ids IS NOT NULL OR settled_at IS NOT NULL OR resolved_at IS NOT NULL
        ON CONFLICT (key_digest) DO UPDATE SET expires_at = GREATEST(booking_attempt_tombstones.expires_at, EXCLUDED.expires_at)`
      )
      .run();
    // B154: prune only the minimal retirement markers once their separate retention window ends.
    await db.prepare("DELETE FROM booking_attempt_tombstones WHERE expires_at < now()").run();
    // The sales pages' daily totals (lib/venue-sales-counts.ts): nothing personal in them, kept 400 days to compare a month with last year's.
    await (await import("./venue-sales-counts")).pruneSalesCounts(today);
    // A guest let into a private venue until a date is not on its list after it.
    await db.prepare("DELETE FROM venue_access_list WHERE expires_on IS NOT NULL AND expires_on < ?").run(todayISO());
    await db.prepare(
      "INSERT INTO settings (key, value) VALUES ('retention_last_run', datetime('now'))" +
        " ON CONFLICT(key) DO UPDATE SET value = datetime('now')"
    ).run();
  })();
  // The photo files of drafts deleted, now the deletion has stuck.
  await removeVenuePhotoFiles(photoKeys);
  // And the erasure ledger's copy beside the backups, the same entries gone.
  try {
    ledger.pruneLedgerFile();
  } catch (err) {
    console.error("[mysenam] could not prune the erasure ledger beside the backups:", err instanceof Error ? err.message : err);
  }

  return {
    ranAt: new Date().toISOString(),
    lines,
    total: lines.reduce((n, l) => n + l.affected, 0),
  };
}

/** When the policy was last applied, or null if it never has been. */
export async function retentionLastRun(): Promise<string | null> {
  const row = await getDb()
    .prepare("SELECT value FROM settings WHERE key = 'retention_last_run'")
    .get() as { value: string } | undefined;
  return row?.value ?? null;
}

/** Run it if a day has passed, and say whether it did. */
export async function pruneIfDue(): Promise<PruneResult | null> {
  const last = await retentionLastRun();
  if (last !== null && Date.now() - Date.parse(`${last.replace(" ", "T")}Z`) < 86_400_000)
    return null;
  return await pruneOldData();
}

/* ---------------- What one person can ask for ---------------- */

export interface CustomerExport {
  takenAt: string;
  account: {
    id: number;
    name: string;
    email: string;
    phone: string;
    createdAt: string | null;
    phoneCheckedAt: string | null;
    /** Which games they said they play in: woman, man, or prefer not to say. */
    playsIn: string | null;
    /** The language their emails are written in: the one they last used the site in. */
    language: string | null;
  };
  /** Ways of signing in besides a password: which provider, and the email it gave. */
  signIns: unknown[];
  bookings: unknown[];
  wallet: { balance: number; entries: unknown[] };
  passes: unknown[];
  /**
   * Memberships this account holds or bought, with whom each is for: a participant's own, or the dependants a family one
   * covers; and each suspension of it, with its dates and reasons (lib/membership-suspensions.ts).
   */
  memberships: unknown[];
  /** Places on members-only or private venues' lists linked to this account (lib/access.ts). */
  venueLists: unknown[];
  /** Memberships bought online, as chosen before paying, and what became of each: made, released, owed back (lib/membership-purchases.ts). */
  membershipPurchases: unknown[];
  /**
   * Every change to whom the account's memberships cover, oldest first
   * (lib/membership-purchases.ts `coverChangesExport`): named, added, removed
   * or corrected, when, and whether by the account or the venue's staff.
   */
  membershipCoverChanges: unknown[];
  /** Requests to freeze a membership the account made (lib/membership-freezes.ts): the dates, its own reason, and how each ended. */
  membershipFreezeRequests: unknown[];
  doorCodesShown: unknown[];
  /** Online payments that are theirs (their bookings, top-ups, membership, pass, game or entry), with the payer's name and number as typed when paying (lib/erasure-traces.ts). */
  onlinePayments: unknown[];
  /** What a venue's own systems were sent about their bookings, while it is still held (lib/webhooks.ts; the last weeks only). */
  webhookDeliveries: unknown[];
  /** Open games they hosted or asked to join, and the levels they gave. */
  games: unknown[];
  levels: unknown[];
  /** Venues it saved as favourites, and when: every one, whether or not it can still be seen (lib/favourites.ts). */
  favouriteVenues: unknown[];
  /** Saved instructor IDs and when the account saved them. */
  favouriteCoaches: unknown[];
  sportingPreferences: unknown;
  /** Its own lists of who owes it a share of a booking it paid for, with each friend's name, amount and when marked received (lib/share-lists.ts). */
  whoOwesYou: unknown[];
  /** How they like to play, who they blocked, reports they made, their community groups, and their bookings looking for an opponent and requests to play (lib/opponents.ts). */
  matchmaking: { profile: unknown; blocks: unknown[]; reportsMade: unknown[]; groups: unknown[]; opponents: { listings: unknown[]; requests: unknown[] } };
  tournaments: unknown[];
  /** Leagues joined, and each season's box, finish and fee. */
  leagues: unknown[];
  /** Ladders joined: the place, its status, and the challenges it was in (lib/ladders.ts). */
  ladders: unknown[];
  /** Teams it is on, or acts for a child who is: its place on each and what it declared for events' age ranges and categories (lib/teams.ts). */
  teams: unknown[];
  /** Tournament pairs' entries it is, or was, the partner on with its own account, and the partners it invited who accepted (lib/entry-partners.ts). */
  tournamentPartners: unknown[];
  /** League and ladder pairs' places it is, or was, the partner on with its own account, and the partners it invited who accepted (lib/place-partners.ts). */
  placePartners: unknown[];
  /** Messages to and from people they play with: their setting, threads they can read, reports they made, suspensions (lib/message-privacy.ts). */
  playerMessages: unknown;
  /** Group plan email notification subscriptions, without shared link tokens. */
  groupPlanFollows: unknown[];
  /** Group plans this account organises: what was asked and decided, without link tokens or anybody's ballot. */
  groupPlans: unknown[];
  /** Recruitment holds on courts for plans this account organises, without link tokens or the approving manager. */
  groupPlanRecruitmentHolds: unknown[];
  /** This account's exact-slot recruitment requests and what became of them, without link tokens or manager identity. */
  recruitmentRequests: unknown[];
  /** When this account was last granted a recruitment hold (the cross-venue cooldown), if any. */
  recruitmentCooldown: unknown[];
  /** The account's own ballots on plans that count one vote per account (verified voting), without link tokens. */
  groupPlanBallots: unknown[];
  /** The account's own non-binding interest in a chosen plan date, without link tokens or anybody else's answer. */
  groupPlanInterests: unknown[];
  /** The account’s saved play requests, without internal identifiers. */
  playIntents: unknown[];
  /** Sessions it proposed or was proposed (lib/session-proposals.ts): what, where, when and how it stands, never the other person. */
  sessionProposals: unknown[];
  /** Ratings earned from results at rated events: where it stands at each venue, sport and format, and each result that moved it (lib/ratings.ts). */
  ratings: unknown;
  /** Receipts and credit notes issued to this account. */
  receipts: unknown[];
  /**
   * E-invoices made for its receipts, with the buyer details given for its own, and credit notes against them
   * (lib/myinvois.ts `einvoicesExport`): kept for the statutory period, account or not.
   */
  einvoices: unknown[];
  waitlist: unknown[];
  /** Gift vouchers turned into credit on this account. */
  vouchers: unknown[];
  /** Reviews of venues written from their bookings. */
  reviews: unknown[];
  /** Venues they agreed to hear from by email, in the words agreed to, and when they stopped. */
  marketing: unknown[];
  /** Concession proof a venue saw at its counter for their number: the fact and until when, no proof itself. */
  concessionProofs: unknown[];
  /** Venues' records of their number brought across from the venue's old records (lib/customer-import.ts). */
  broughtAcross: unknown[];
  /** Notes venues' staff keep on their number (lib/customer-notes.ts). */
  staffNotes: unknown[];
  staffNoteHistory: unknown[];
  /** Private hire enquiries they sent from their number or address (lib/enquiries.ts). */
  enquiries: unknown[];
  /** Problems they reported to the platform's operator, signed in or from their address, with the replies and notes on each (lib/support.ts). */
  supportCases: unknown[];
  /** Venues' waivers agreed to from their number: kept, as each venue's record of consent (lib/waivers.ts). */
  waivers: unknown[];
  /** Emails and WhatsApp messages about their bookings, or to their address, still kept. */
  messages: unknown[];
  /** Applications to be approved for an activity: answers, declarations, history and documents still held (lib/approvals.ts). */
  approvals: unknown[];
  /**
   * Participants this account manages (lib/participants.ts): what is held of
   * each, this account's relationship, and their record (sign-offs,
   * inductions, places on bookings, waivers agreed for them).
   */
  managedPeople: unknown[];
  /** Each authorisation this account gave for a child's full name on public pages: the child, the scope, the wording seen and when (lib/public-name-consents.ts). */
  publicNameAuthorisations: unknown[];
  /** Relationships to participants this account ended, or that were revoked: the relationship alone. */
  guardianshipsEnded: unknown[];
  /** Where this account is a participant's own login: that participant's record, which is theirs. */
  asParticipant: unknown | null;
  /** Requests this account accepted to become somebody's guardian, still waiting: that one is pending, and nothing about the participant (lib/guardian-requests.ts). */
  guardianRequestsPending: unknown[];
  /** Requests this account started, accepted (once decided), agreed to or refused: its part, the outcome and when; the participant's name only while it acts for them. */
  guardianRequests: unknown[];
  /** Its relationships paused while a manager reviews them: the relationship alone. */
  guardianshipsPaused: unknown[];
  /** What instructors and the desk recorded about it at classes and lessons, and about the people it manages: the day, the session, the mark and the note (lib/attendance.ts). */
  attendance: unknown[];
  /** People taken off its bookings, the others staying booked (lib/place-withdrawals.ts): what each place cost and what went back. */
  placeWithdrawals: unknown[];
  /** Benefits redeemed for one place of its bookings: a concession or a member's price, and what each took off (lib/entitlements.ts). */
  placeBenefits: unknown[];
  /** Make-ups an absence told in advance earned on its places and its children's: the class, the session missed, until when, whether used (lib/class-makeups.ts). */
  makeups: unknown[];
  /** Ages declared for class places it took or queued for (lib/class-entry.ts): the class, the session's date, the age worked out and how; never a date of birth. */
  classAges: unknown[];
  /** Its calendar feed of *Your matches*, where it has one: since and until when, and whether it lapsed; never the address (lib/match-feed.ts). */
  matchCalendarFeed: unknown | null;
  /** Its personal entry code for venues' doors, where it has one: since when; never the code (lib/entry-codes.ts). */
  entryCode: unknown | null;
  /** What venues' doors were answered for it: when, where, allowed or not and why (lib/entry-devices.ts). */
  doorEvents: unknown[];
  /** Why this file is not quite everything, in the person's own terms. */
  heldAtACounter: string;
}


/**
 * SQL: competition row `x` (a tournament entry, box-league or ladder place, with `user_id` and `participant_id`) was made by its
 * account for a child it no longer acts for (S42; as `teamsExport` does for teams, ADR 0102). No parameters.
 */
const NO_LONGER_ACTS = (x: string) =>
  `(${x}.participant_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM participants cp WHERE cp.id = ${x}.participant_id AND ${ACCOUNT_ACTS_FOR("cp", `${x}.user_id`)}))`;

/**
 * An account's tournament entries, box-league places and ladder places, for its export. Its own, and those it made for a child
 * it still acts for, in full. One it made for a child it no longer acts for keeps only its own act (which event, when it entered,
 * what it paid and agreed to), never the child's name, declared dates of birth, the entry's status now or what was played since
 * (S42; nothing is deleted to keep it out).
 */
async function competitionEntriesExport(all: (sql: string, ...args: unknown[]) => Promise<unknown[]>, userId: number) {
  const RECORD = "you entered a child, and no longer act for them";
  const strip = (r: Record<string, unknown>) => {
    const { _gone, _id, ...rest } = r;
    void _gone;
    void _id;
    return rest;
  };
  const tournaments = (await all(
    `SELECT e.id AS _id, ${NO_LONGER_ACTS("e")} AS _gone, t.name AS tournament, t.starts_on, v.name AS venue, e.name AS entered_as, e.status, e.paid_at,
            e.birth_date AS declared_birth_date, e.partner_birth_date AS declared_partner_birth_date,
            e.guardian_name, e.guardian_consent_at, e.checked_in_at, e.eligibility_checked_at, e.created_at AS entered_at
       FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id JOIN venues v ON v.id = t.venue_id
      WHERE e.user_id = ? ORDER BY t.starts_on DESC`,
    userId
  )) as Record<string, unknown>[];
  const leagueRows = (await all(
    `SELECT p.id AS _id, ${NO_LONGER_ACTS("p")} AS _gone, l.name AS league, v.name AS venue, p.name AS playing_as, p.status, p.joined_at,
            s.number AS season, s.starts_on, lp.box_no, lp.finish, lp.move, lp.paid_at
       FROM league_players p
       JOIN leagues l ON l.id = p.league_id
       JOIN venues v ON v.id = l.venue_id
       LEFT JOIN league_places lp ON lp.player_id = p.id
       LEFT JOIN league_seasons s ON s.id = lp.season_id
      WHERE p.user_id = ? ORDER BY p.id, s.number`,
    userId
  )) as Record<string, unknown>[];
  const ladders = (await all(
    `SELECT p.id AS _id, ${NO_LONGER_ACTS("p")} AS _gone, l.name AS ladder, v.name AS venue, p.name AS playing_as, p.status, p.joined_at, r.rank AS rank_now,
            (SELECT COUNT(*)::int FROM ladder_challenges c WHERE c.challenger = p.id OR c.challenged = p.id) AS challenges
       FROM ladder_players p
       JOIN ladders l ON l.id = p.ladder_id
       JOIN venues v ON v.id = l.venue_id
       LEFT JOIN ladder_ranks r ON r.player_id = p.id
      WHERE p.user_id = ? ORDER BY p.id`,
    userId
  )) as Record<string, unknown>[];
  // A box-league place is one row a season; one it made for a child it no longer acts for is one record, with what it paid.
  const leagues: Record<string, unknown>[] = [];
  const goneLeague = new Map<unknown, Record<string, unknown>>();
  for (const r of leagueRows) {
    if (!r._gone) {
      leagues.push(strip(r));
      continue;
    }
    let rec = goneLeague.get(r._id);
    if (!rec) {
      rec = { record: RECORD, league: r.league, venue: r.venue, joined_at: r.joined_at, paid_at: [] as unknown[] };
      goneLeague.set(r._id, rec);
      leagues.push(rec);
    }
    if (r.paid_at) (rec.paid_at as unknown[]).push(r.paid_at);
  }
  return {
    tournaments: tournaments.map((r) =>
      r._gone
        ? { record: RECORD, tournament: r.tournament, starts_on: r.starts_on, venue: r.venue, entered_at: r.entered_at, paid_at: r.paid_at, guardian_consent_at: r.guardian_consent_at }
        : strip(r)
    ),
    leagues,
    ladders: ladders.map((r) => (r._gone ? { record: RECORD, ladder: r.ladder, venue: r.venue, joined_at: r.joined_at } : strip(r))),
  };
}

/**
 * Everything held about one signed-in customer, in one object.
 *
 * Keyed on the account *and* on the phone number it registered with, because
 * most of what a venue holds — a pass bought at the counter, a membership, an
 * induction — is filed against a number rather than a login.
 */
export async function exportCustomerData(userId: number): Promise<CustomerExport | null> {
  const db = getDb();
  const account = await db
    .prepare("SELECT id, name, email, phone, created_at, phone_verified_at, gender, locale FROM users WHERE id = ?")
    .get(userId) as
    | { id: number; name: string; email: string; phone: string; created_at: string | null; phone_verified_at: string | null; gender: string | null; locale: string | null }
    | undefined;
  if (!account) return null;

  const all = async (sql: string, ...args: unknown[]) => await db.prepare(sql).all(...args);
  const { ACCOUNT_OWN_BOOKING } = await import("./store");

  return {
    takenAt: new Date().toISOString(),
    account: {
      id: account.id,
      name: account.name,
      email: account.email,
      phone: account.phone,
      createdAt: account.created_at ?? null,
      phoneCheckedAt: account.phone_verified_at ?? null,
      playsIn: account.gender ?? null,
      language: account.locale ?? null,
    },
    signIns: await all("SELECT provider, email, created_at FROM user_identities WHERE user_id = ?", userId),
    bookings: await all(
      `SELECT b.code, b.date, b.start_min, b.end_min, b.total_price, b.status,
              b.payment_status, b.created_at, c.name AS court, v.name AS venue, b.participant_name AS booked_for,
              b.reschedule_customer_changes, b.reschedule_original_date,
              (SELECT json_agg(json_build_object('moved_at', e.moved_at, 'notice_minutes', e.notice_minutes, 'date_changed', e.date_changed) ORDER BY e.id)
                 FROM customer_reschedule_events e WHERE e.booking_id = b.id) AS reschedule_observations
       FROM bookings b
       JOIN courts c ON c.id = b.court_id
       JOIN venues v ON v.id = c.venue_id
       WHERE ${ACCOUNT_OWN_BOOKING("b")}
       ORDER BY b.date DESC`,
      userId,
      userId
    ),
    wallet: {
      balance: (
        await db
          .prepare("SELECT COALESCE(SUM(amount), 0) AS balance FROM wallet_entries WHERE user_id = ?")
          .get(userId) as { balance: number }
      ).balance,
      entries: await all(
        "SELECT amount, reason, created_at FROM wallet_entries WHERE user_id = ? ORDER BY id",
        userId
      ),
    },
    // Whose each is: the account holder's own, or a participant's it was sold for (ADR 0025); a family membership with the people it covers.
    passes: await all(
      `SELECT p.code, p.name, p.entries, p.price, p.expires_on, p.status, v.name AS venue, p.holder_kind, hp.display_name AS holder_participant
       FROM passes p JOIN venues v ON v.id = p.venue_id LEFT JOIN participants hp ON hp.id = p.holder_participant_id
       WHERE p.user_id = ?`,
      userId
    ),
    memberships: await all(
      `SELECT m.code, m.starts_on, m.expires_on, m.price, m.status, v.name AS venue, m.holder_kind,
              hp.display_name AS for_participant, hp.display_name AS holder_participant,
              (SELECT string_agg(cp.display_name, ', ' ORDER BY cp.id) FROM membership_participants mp
                 JOIN participants cp ON cp.id = mp.participant_id WHERE mp.membership_id = m.id) AS covers,
              (SELECT json_agg(json_build_object('from', s.starts_on, 'until', s.until_on, 'endsOn', s.ends_on, 'reason', s.reason,
                      'suspendedAt', s.created_at, 'reactivatedAt', s.lifted_at, 'reactivationReason', s.lift_reason, 'daysAddedToEnd', s.extended_days)
                      ORDER BY s.starts_on, s.id)
                 FROM membership_suspensions s WHERE s.membership_id = m.id) AS suspensions
       FROM memberships m JOIN venues v ON v.id = m.venue_id
       LEFT JOIN participants hp ON hp.id = m.holder_participant_id
       WHERE m.user_id = ?`,
      userId
    ),
    venueLists: await all(
      `SELECT v.name AS venue, a.name, a.phone, a.label, a.kind, a.expires_on, a.created_at, a.linked_at
       FROM venue_access_list a JOIN venues v ON v.id = a.venue_id
       WHERE a.user_id = ? ORDER BY a.id`,
      userId
    ),
    membershipPurchases: await (await import("./membership-purchases")).purchasesExport(userId),
    membershipCoverChanges: await (await import("./membership-purchases")).coverChangesExport(userId),
    // Asking to freeze a membership (lib/membership-freezes.ts): the dates, the account's own reason, and how each ended.
    membershipFreezeRequests: await (await import("./membership-freezes")).freezeRequestsExport(userId),
    doorCodesShown: await all(
      `SELECT r.revealed_at, b.code AS booking, c.name AS court
       FROM access_reveals r
       JOIN bookings b ON b.id = r.booking_id
       JOIN courts c ON c.id = b.court_id
       WHERE b.user_id = ?
       ORDER BY r.revealed_at DESC`,
      userId
    ),
    games: await all(
      `SELECT b.date, b.start_min, v.name AS venue, b.sport,
              CASE WHEN g.host_id = ? THEN 'host' ELSE p.status END AS role,
              CASE WHEN g.host_id = ? THEN g.title END AS title,
              g.share, p.paid_at AS share_paid_at, p.no_show, p.no_show_status, p.no_show_scope, p.no_show_reason, p.no_show_at,
              p.no_show_dispute_note, p.no_show_review_note
         FROM open_games g
         JOIN bookings b ON b.id = g.booking_id
         JOIN courts c ON c.id = b.court_id
         JOIN venues v ON v.id = c.venue_id
         LEFT JOIN open_game_players p ON p.game_id = g.id AND p.user_id = ?
        WHERE g.host_id = ? OR p.user_id = ?
        ORDER BY b.date DESC`,
      userId,
      userId,
      userId,
      userId,
      userId
    ),
    levels: await all("SELECT sport, level, updated_at FROM player_levels WHERE user_id = ?", userId),
    favouriteVenues: await (await import("./favourites")).favouritesExport(userId),
    favouriteCoaches: await (await import("./favourite-coaches")).favouriteCoachesExport(userId),
    sportingPreferences: await (await import("./player-preferences-read")).playerPreferences(userId),
    whoOwesYou: await (await import("./share-lists")).shareListsExport(userId),
    matchmaking: {
      profile: (await all("SELECT * FROM player_profiles WHERE user_id = ?", userId))[0] ?? null,
      blocks: await all("SELECT u.name AS blocked, k.created_at FROM player_blocks k JOIN users u ON u.id = k.blocked_id WHERE k.blocker_id = ?", userId),
      reportsMade: await all("SELECT reason, note, status, created_at FROM player_reports WHERE reporter_id = ?", userId),
      groups: await all(
        "SELECT g.name, g.sport, m.role, m.status, m.created_at FROM group_members m JOIN community_groups g ON g.id = m.group_id WHERE m.user_id = ?",
        userId
      ),
      opponents: await (await import("./opponents")).opponentsExport(userId),
    },
    ...(await competitionEntriesExport(all, userId)),
    teams: await (await import("./teams")).teamsExport(userId),
    tournamentPartners: await (await import("./entry-partners")).partnersExport(userId),
    placePartners: await (await import("./place-partners")).placePartnersExport(userId),
    playerMessages: await (await import("./message-privacy")).messagesExport(userId),
    groupPlanFollows: await all("SELECT f.followed_at, p.choices, p.dates, p.expires_at FROM group_plan_followers f JOIN group_plans p ON p.id = f.plan_id WHERE f.user_id = ?", userId),
    groupPlans: await all("SELECT choices, dates, closed_at, selected_option, booking_linked_at, expires_at FROM group_plans WHERE owner_id = ? ORDER BY expires_at", userId),
    groupPlanRecruitmentHolds: await all("SELECT venue_id, court_id, lower(during) AS starts_at, upper(during) AS ends_at, created_at, expires_at FROM group_plan_recruitment_holds WHERE owner_id = ? ORDER BY created_at", userId),
    recruitmentRequests: await all("SELECT venue_id, court_id, slot_date, start_min, end_min, requested_minutes, requested_at, request_expires_at, approved_at, grant_expires_at, released_at, request_closed_at, request_close_reason, release_reason FROM group_plan_recruitment_requests WHERE owner_id = ? ORDER BY requested_at", userId),
    recruitmentCooldown: await all("SELECT last_granted_at FROM recruitment_grant_account_fences WHERE owner_id = ? AND last_granted_at IS NOT NULL", userId),
    // The account's own ballots on plans that count one vote per account: the dates and the one chosen, not the link.
    groupPlanBallots: await all("SELECT p.dates, v.option_index, p.expires_at FROM group_plan_votes v JOIN group_plans p ON p.id = v.plan_id WHERE v.user_id = ? ORDER BY p.expires_at", userId),
    groupPlanInterests: await all("SELECT p.choices, p.dates, p.selected_option, p.expires_at, i.expressed_at FROM group_plan_interests i JOIN group_plans p ON p.id = i.plan_id AND p.recovery_revision = i.recovery_revision WHERE i.user_id = ? ORDER BY p.expires_at", userId),
    playIntents: await all("SELECT sport, area, play_date, from_hour, to_hour, minutes, people, max_share, expires_at, created_at, venue_demand_opted_at FROM play_intents WHERE user_id = ?", userId),
    sessionProposals: await (await import("./session-proposals")).proposalsExport(userId),
    ratings: await (await import("./ratings")).ratingsExport(userId),
    receipts: await all(
      `SELECT r.kind, r.number, r.issued_at, r.total, r.lines, r.paid_via, r.customer_name, r.customer_phone, v.name AS venue
         FROM receipts r LEFT JOIN venues v ON v.id = r.venue_id
        WHERE r.user_id = ? ORDER BY r.id`,
      userId
    ),
    einvoices: await (await import("./myinvois")).einvoicesExport(userId),
    waitlist: await all(
      `SELECT w.status, w.date, w.start_min, w.end_min, w.name, w.phone, w.email, w.created_at, k.name AS class
         FROM waitlist w LEFT JOIN classes k ON k.id = w.class_id
        WHERE w.user_id = ? ORDER BY w.id`,
      userId
    ),
    vouchers: await all(
      `SELECT g.code, g.amount, g.redeemed_at, v.name AS venue
         FROM gift_vouchers g JOIN venues v ON v.id = g.venue_id
        WHERE g.redeemed_by = ? ORDER BY g.id`,
      userId
    ),
    reviews: await all(
      `SELECT v.name AS venue, r.author, r.rating, r.body, r.played_on, r.created_at, r.updated_at, r.reply
         FROM venue_reviews r JOIN venues v ON v.id = r.venue_id
        WHERE r.user_id = ? OR r.booking_id IN (SELECT b.id FROM bookings b WHERE ${ACCOUNT_OWN_BOOKING("b")}) ORDER BY r.id`,
      userId,
      userId,
      userId
    ),
    marketing: await all(
      `SELECT v.name AS venue, c.email, c.wording, c.source, c.consented_at, c.withdrawn_at
         FROM marketing_consents c JOIN venues v ON v.id = c.venue_id
        WHERE c.user_id = ? OR c.email_key = lower(?) ORDER BY c.id`,
      userId,
      account.email
    ),
    // The structured record only (no card, number or file): what, where, when seen, until when, whether still current, and who saw it by role.
    concessionProofs: await all(
      `SELECT v.name AS venue, c.name AS concession, c.preset AS concession_type, p.seen_on, p.valid_until,
              CASE WHEN p.valid_until >= ? THEN 'current' ELSE 'expired' END AS status, ${VERIFIED_BY_ROLE} AS verified_by
         FROM concession_proofs p JOIN concessions c ON c.id = p.concession_id JOIN venues v ON v.id = p.venue_id
         LEFT JOIN admins a ON a.id = p.seen_by
        WHERE p.phone_key = phone_key(?) ORDER BY p.seen_on`,
      todayISO(),
      account.phone
    ),
    // A venue's record of the number, brought across from its old records (lib/customer-import.ts), as its note on it is.
    broughtAcross: await all(
      `SELECT v.name AS venue, vc.name, vc.phone, vc.email, vc.created_at, i.admin_name AS brought_across_by
         FROM venue_customers vc JOIN venues v ON v.id = vc.venue_id LEFT JOIN customer_imports i ON i.id = vc.import_id
        WHERE vc.phone_key = phone_key(?) ORDER BY v.name`,
      account.phone
    ),
    staffNotes: await all(
      `SELECT v.name AS venue, n.note, n.updated_at FROM customer_notes n JOIN venues v ON v.id = n.venue_id
        WHERE n.phone_key = phone_key(?) ORDER BY v.name`,
      account.phone
    ),
    // What each venue's note said before it was changed or taken away (lib/customer-notes.ts): the person's own data as the note is.
    staffNoteHistory: await all(
      `SELECT v.name AS venue, h.action, h.previous_note, h.new_note, h.changed_at FROM customer_note_history h JOIN venues v ON v.id = h.venue_id
        WHERE h.phone_key = phone_key(?) ORDER BY v.name, h.id`,
      account.phone
    ),
    enquiries: await all(
      `SELECT v.name AS venue, e.created_at, e.kind, e.wanted_on, e.people, e.message, e.status
         FROM hire_enquiries e JOIN venues v ON v.id = e.venue_id
        WHERE e.phone_key = phone_key(?) OR lower(e.email) = lower(?) ORDER BY e.id`,
      account.phone,
      account.email
    ),
    supportCases: await (await import("./support")).supportCasesExport(userId, account.email),
    waivers: await all(
      `SELECT v.name AS venue, s.name, s.participant_name AS on_behalf_of, s.signed_at, w.text
         FROM waiver_signatures s JOIN venue_waivers w ON w.id = s.waiver_id JOIN venues v ON v.id = w.venue_id
        WHERE s.phone_key = phone_key(?) ORDER BY s.signed_at`,
      account.phone
    ),
    messages: await all(
      `SELECT m.created_at, m.channel, m.kind, m.recipient, m.status, m.subject, m.body
         FROM messages m
        WHERE m.booking_id IN (SELECT b.id FROM bookings b WHERE ${ACCOUNT_OWN_BOOKING("b")}) OR (m.channel = 'email' AND lower(m.recipient) = lower(?))
        ORDER BY m.id`,
      userId,
      userId,
      account.email
    ),
    onlinePayments: await all(
      `SELECT p.created_at, p.paid_at, v.name AS venue, p.provider, p.bill_id, p.purpose, p.status, p.amount, p.refunded, p.payer_name, p.payer_phone
         FROM online_payments p LEFT JOIN venues v ON v.id = p.venue_id
        WHERE ${PAYMENTS_OF_USER} ORDER BY p.id`,
      userId, userId, userId, userId, userId, userId
    ),
    webhookDeliveries: await all(
      `SELECT d.created_at, d.event, d.delivered_at, d.payload FROM webhook_deliveries d WHERE ${DELIVERIES_OF_USER} ORDER BY d.id`,
      userId
    ),
    approvals: await (await import("./approvals")).approvalsExport(userId),
    publicNameAuthorisations: await (await import("./public-name-consents")).consentsExport(userId),
    ...(await (async () => {
      const people = await participantsExport(userId);
      return {
        managedPeople: people.managed,
        guardianshipsEnded: people.ended,
        asParticipant: people.asParticipant,
        guardianRequestsPending: people.guardianRequestsPending,
        guardianRequests: people.guardianRequests,
        guardianshipsPaused: people.paused,
      };
    })()),
    attendance: await (await import("./attendance")).attendanceExport(userId),
    makeups: await (await import("./class-makeups")).makeupsForAccount(userId, new Date(), true),
    classAges: await (await import("./class-entry")).ageChecksForAccount(userId),
    matchCalendarFeed: await (await import("./match-feed")).matchFeedExport(userId),
    entryCode: await (await import("./entry-codes")).entryCodeExport(userId),
    doorEvents: await all(
      `SELECT v.name AS venue, c.name AS door, d.action, d.allowed, d.reason, d.recorded, d.at
         FROM entry_device_events d JOIN venues v ON v.id = d.venue_id LEFT JOIN courts c ON c.id = d.court_id
        WHERE d.user_id = ? ORDER BY d.id`,
      userId
    ),
    placeWithdrawals: await all(
      `SELECT b.code AS booking, v.name AS venue, b.date, w.takes_part_as, w.name, w.places, w.price, w.paid, w.refunded, w.kept, w.late,
              w.units_returned, w.by_kind AS withdrawn_by, w.reason, w.created_at
         FROM place_withdrawals w JOIN bookings b ON b.id = w.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
        WHERE b.user_id = ? ORDER BY w.id`,
      userId
    ),
    placeBenefits: await all(
      `SELECT b.code AS booking, v.name AS venue, b.date, bp.name AS place, pb.kind, pb.concession_name, pb.amount, pb.proof_check,
              pb.created_at, pb.reversed_at, pb.reversed_why
         FROM place_benefits pb JOIN bookings b ON b.id = pb.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
         LEFT JOIN booking_participants bp ON bp.id = pb.place_id
        WHERE b.user_id = ? ORDER BY pb.id`,
      userId
    ),
    heldAtACounter:
      "A pass, membership, waiting-list place, induction, sign-off or booking made at a counter is filed against a phone number rather than this account. Ask the venue for those: its manager can give you everything it holds against your number once they have checked who you are in person, which this page cannot.",
  };
}

/* ---------------- What a venue holds against a phone number ---------------- */

export interface PhoneExport {
  takenAt: string;
  phone: string;
  venues: string[];
  bookings: unknown[];
  waitlist: unknown[];
  passes: unknown[];
  memberships: unknown[];
  inductions: unknown[];
  /** Staff sign-offs for an activity: a belay check, a range briefing (lib/sign-offs.ts). */
  signOffs: unknown[];
  /** On the venue's list of who it is for (lib/access.ts). */
  accessList: unknown[];
  blocked: unknown[];
  receipts: unknown[];
  giftVouchers: unknown[];
  reviews: unknown[];
  counterSales: unknown[];
  entries: unknown[];
  /** Concession proof seen at the counter: the fact, by whom and until when; no proof itself is kept. */
  concessionProofs: unknown[];
  /** Company or school accounts that list this number as allowed to book on them (lib/accounts.ts). */
  accountBookers: unknown[];
  /** The venue's record of this number, brought across from its old records (lib/customer-import.ts). */
  broughtAcross: unknown[];
  /** The venue's staff's note on this customer (lib/customer-notes.ts). */
  staffNotes: unknown[];
  staffNoteHistory: unknown[];
  /** Online payments made to these venues with this number as the payer's. */
  onlinePayments: unknown[];
  /** Private hire enquiries from this number (lib/enquiries.ts). */
  enquiries: unknown[];
  /** The venue's waivers this number agreed to, and when (lib/waivers.ts). */
  waivers: unknown[];
  messages: unknown[];
  /** Applications to be approved for an activity from this number: answers and history; the documents are counted, not copied (lib/approvals.ts). */
  approvals: unknown[];
}

/**
 * Everything these venues hold against a phone number, for a request made in
 * person.
 *
 * The other half of `exportCustomerData`. A pass, a membership or a guest
 * booking is filed against a number, and a number is not proof of who is
 * asking, so this is for a venue's manager to run after checking who is at
 * the counter, never for anybody online. It reaches only the venues that
 * manager runs, and what it finds is that venue's own record of the person.
 */
export async function exportPhoneData(venueIds: number[], phone: string): Promise<PhoneExport> {
  const db = getDb();
  const marks = venueIds.map(() => "?").join(",");
  const all = async (sql: string, ...args: unknown[]) => await db.prepare(sql).all(...args);
  const names = (await all(`SELECT name FROM venues WHERE id IN (${marks}) ORDER BY id`, ...venueIds)) as { name: string }[];
  return {
    takenAt: new Date().toISOString(),
    phone,
    venues: names.map((v) => v.name),
    bookings: await all(
      `SELECT b.code, b.date, b.start_min, b.end_min, b.name, b.phone, b.email, b.total_price, b.status, b.payment_status,
              b.paid_via, b.no_show, b.late_cancelled, b.created_at, c.name AS court, v.name AS venue,
              ci.checked_in_at, ci.checked_out_at, b.reschedule_customer_changes, b.reschedule_original_date,
              (SELECT json_agg(json_build_object('moved_at', e.moved_at, 'notice_minutes', e.notice_minutes, 'date_changed', e.date_changed) ORDER BY e.id)
                 FROM customer_reschedule_events e WHERE e.booking_id = b.id) AS reschedule_observations
         FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
         LEFT JOIN check_ins ci ON ci.booking_id = b.id
        WHERE c.venue_id IN (${marks}) AND b.phone_key = phone_key(?)
        ORDER BY b.date DESC, b.start_min DESC`,
      ...venueIds,
      phone
    ),
    waitlist: await all(
      `SELECT w.status, w.date, w.start_min, w.end_min, w.name, w.phone, w.email, w.created_at, k.name AS class
         FROM waitlist w
         LEFT JOIN classes k ON k.id = w.class_id
         LEFT JOIN courts c ON c.id = COALESCE(w.court_id, k.court_id)
        WHERE c.venue_id IN (${marks}) AND phone_key(w.phone) = phone_key(?)
        ORDER BY w.id`,
      ...venueIds,
      phone
    ),
    passes: await all(
      `SELECT p.code, p.name, p.holder_name, p.holder_phone, p.entries, p.price, p.expires_on, p.status, p.created_at
         FROM passes p WHERE p.venue_id IN (${marks}) AND phone_key(p.holder_phone) = phone_key(?) ORDER BY p.id`,
      ...venueIds,
      phone
    ),
    memberships: await all(
      `SELECT m.code, m.holder_name, m.holder_phone, m.starts_on, m.expires_on, m.price, m.status,
              (SELECT json_agg(json_build_object('from', s.starts_on, 'until', s.until_on, 'endsOn', s.ends_on, 'reason', s.reason,
                      'suspendedAt', s.created_at, 'reactivatedAt', s.lifted_at, 'reactivationReason', s.lift_reason, 'daysAddedToEnd', s.extended_days)
                      ORDER BY s.starts_on, s.id)
                 FROM membership_suspensions s WHERE s.membership_id = m.id) AS suspensions
         FROM memberships m WHERE m.venue_id IN (${marks}) AND phone_key(m.holder_phone) = phone_key(?) ORDER BY m.id`,
      ...venueIds,
      phone
    ),
    inductions: await all(
      `SELECT name, phone, for_participant, note, created_at, revoked_at FROM inductions
        WHERE venue_id IN (${marks}) AND phone_key(phone) = phone_key(?) ORDER BY id`,
      ...venueIds,
      phone
    ),
    signOffs: await all(
      `SELECT sport, kind, reference, name, phone, note, expires_on, created_at, revoked_at, revoke_reason FROM sign_offs
        WHERE (venue_id IN (${marks}) OR business_id IN (SELECT business_id FROM venues WHERE id IN (${marks})))
          AND phone_key(phone) = phone_key(?) ORDER BY id`,
      ...venueIds,
      ...venueIds,
      phone
    ),
    accessList: await all(
      `SELECT name, phone, label, kind, expires_on, created_at FROM venue_access_list
        WHERE venue_id IN (${marks}) AND phone_key = phone_key(?) ORDER BY id`,
      ...venueIds,
      phone
    ),
    blocked: await all(
      `SELECT phone, reason, created_at FROM venue_blocked_phones WHERE venue_id IN (${marks}) AND phone_key = phone_key(?)`,
      ...venueIds,
      phone
    ),
    receipts: await all(
      `SELECT kind, number, issued_at, total, lines, paid_via, customer_name, customer_phone FROM receipts
        WHERE venue_id IN (${marks}) AND phone_key(customer_phone) = phone_key(?) ORDER BY id`,
      ...venueIds,
      phone
    ),
    giftVouchers: await all(
      `SELECT code, amount, buyer_name, buyer_email, buyer_phone, recipient_name, message, status, created_at
         FROM gift_vouchers WHERE venue_id IN (${marks}) AND status <> 'pending' AND phone_key(buyer_phone) = phone_key(?) ORDER BY id`,
      ...venueIds,
      phone
    ),
    reviews: await all(
      `SELECT author, rating, body, played_on, created_at, updated_at, reply, hidden_at FROM venue_reviews
        WHERE venue_id IN (${marks}) AND phone_key = phone_key(?) ORDER BY id`,
      ...venueIds,
      phone
    ),
    counterSales: await all(
      `SELECT created_at, customer_name, customer_phone, lines, total, paid_via, voided_at FROM counter_sales
        WHERE venue_id IN (${marks}) AND phone_key(customer_phone) = phone_key(?) ORDER BY id`,
      ...venueIds,
      phone
    ),
    // Entries without a booking (lib/entries.ts) on the number: who came in, where, on what, and when.
    entries: await all(
      `SELECT e.name, c.name AS resource, e.admitted_by, e.channel, e.admitted_at, e.checked_out_at FROM entries e JOIN courts c ON c.id = e.court_id
        WHERE e.venue_id IN (${marks}) AND phone_key(e.phone) = phone_key(?) ORDER BY e.id`,
      ...venueIds,
      phone
    ),
    concessionProofs: await all(
      `SELECT v.name AS venue, c.name AS concession, p.seen_on, p.valid_until, a.name AS seen_by
         FROM concession_proofs p JOIN concessions c ON c.id = p.concession_id JOIN venues v ON v.id = p.venue_id
         LEFT JOIN admins a ON a.id = p.seen_by
        WHERE p.venue_id IN (${marks}) AND p.phone_key = phone_key(?) ORDER BY p.seen_on`,
      ...venueIds,
      phone
    ),
    accountBookers: await all(
      `SELECT v.name AS venue, a.name AS account, k.name, k.phone
         FROM account_bookers k JOIN venue_accounts a ON a.id = k.account_id JOIN venues v ON v.id = a.venue_id
        WHERE a.venue_id IN (${marks}) AND k.phone_key = phone_key(?) ORDER BY a.name`,
      ...venueIds,
      phone
    ),
    broughtAcross: await all(
      `SELECT v.name AS venue, vc.name, vc.phone, vc.email, vc.created_at, i.admin_name AS brought_across_by
         FROM venue_customers vc JOIN venues v ON v.id = vc.venue_id LEFT JOIN customer_imports i ON i.id = vc.import_id
        WHERE vc.venue_id IN (${marks}) AND vc.phone_key = phone_key(?)`,
      ...venueIds,
      phone
    ),
    staffNotes: await all(
      `SELECT v.name AS venue, n.note, n.updated_at FROM customer_notes n JOIN venues v ON v.id = n.venue_id
        WHERE n.venue_id IN (${marks}) AND n.phone_key = phone_key(?)`,
      ...venueIds,
      phone
    ),
    staffNoteHistory: await all(
      `SELECT v.name AS venue, h.action, h.previous_note, h.new_note, h.changed_at FROM customer_note_history h JOIN venues v ON v.id = h.venue_id
        WHERE h.venue_id IN (${marks}) AND h.phone_key = phone_key(?) ORDER BY v.name, h.id`,
      ...venueIds,
      phone
    ),
    onlinePayments: await all(
      `SELECT v.name AS venue, p.created_at, p.paid_at, p.purpose, p.status, p.amount, p.refunded, p.payer_name, p.payer_phone
         FROM online_payments p JOIN venues v ON v.id = p.venue_id
        WHERE p.venue_id IN (${marks}) AND p.payer_phone IS NOT NULL AND phone_key(p.payer_phone) = phone_key(?) ORDER BY p.id`,
      ...venueIds,
      phone
    ),
    enquiries: await all(
      `SELECT v.name AS venue, e.created_at, e.name, e.phone, e.email, e.kind, e.wanted_on, e.people, e.message, e.status
         FROM hire_enquiries e JOIN venues v ON v.id = e.venue_id
        WHERE e.venue_id IN (${marks}) AND e.phone_key = phone_key(?) ORDER BY e.id`,
      ...venueIds,
      phone
    ),
    waivers: await all(
      `SELECT v.name AS venue, s.name, s.signed_at, w.created_at AS version_of, w.text, a.name AS recorded_by
         FROM waiver_signatures s JOIN venue_waivers w ON w.id = s.waiver_id JOIN venues v ON v.id = w.venue_id
         LEFT JOIN admins a ON a.id = s.recorded_by
        WHERE w.venue_id IN (${marks}) AND s.phone_key = phone_key(?) ORDER BY s.signed_at`,
      ...venueIds,
      phone
    ),
    messages: await all(
      `SELECT created_at, channel, kind, recipient, status, subject, body FROM messages
        WHERE venue_id IN (${marks}) AND channel = 'whatsapp' AND phone_key(recipient) = phone_key(?) ORDER BY id`,
      ...venueIds,
      phone
    ),
    approvals: await (await import("./approvals")).approvalsForPhone(venueIds, phone),
  };
}

/** Why an account cannot be closed while a hold keeps one of its applications (in the customer's language: lib/i18n.ts). */
export const APPLICATION_HELD =
  "One of your applications to a venue is being kept under a legal, safety or dispute hold, so the account cannot be closed yet. Ask the venue about it; the account can be closed once the hold ends.";

export type EraseResult =
  | { ok: true; bookingsAnonymised: number; cancelled: number }
  | { ok: false; error: string };

/**
 * Forget a customer.
 *
 * What survives is deliberate. Past bookings keep their hour and their price
 * because they are the venue's accounting record, and a person cannot erase a
 * business's books by closing an account — but they stop naming anybody.
 * Upcoming bookings are cancelled, because holding a court for somebody who no
 * longer exists helps nobody.
 *
 * It refuses while the customer is owed something. Credit, a live pass or a
 * running membership all represent money the venue holds, and erasing the only
 * record of whose money it is would settle the argument in the venue's favour.
 *
 * It reaches only what the account owns. A booking made as a guest — no
 * account, just a name and a number — is not touched, because a phone number
 * is not proof: numbers are shared, reassigned, and typed in by whoever is at
 * the counter. Cancelling a stranger's court because they once used the same
 * number would be far worse than leaving a guest booking named.
 */
export async function eraseCustomer(userId: number, opts: { reapplying?: boolean } = {}): Promise<EraseResult> {
  const db = getDb();
  const account = await db.prepare("SELECT id, email, created_at FROM users WHERE id = ?").get(userId) as
    | { id: number; email: string; created_at: string }
    | undefined;
  if (!account) return { ok: false, error: "Account not found." };

  // Credit at a venue closed for good, whose every branch sharing it is closed too, can no longer be spent anywhere: what the
  // close-down settled is in its own record (lib/venue-closedown.ts, ADR 0093), and it no longer keeps the account from going.
  const { CLOSED_VENUES, CREDIT_RELEASED_VENUES } = await import("./venue-closing");
  const heldCredit = `user_id = ? AND (venue_id IS NULL OR venue_id NOT IN (${CREDIT_RELEASED_VENUES}))`;
  const { balance } = await db
    .prepare(`SELECT COALESCE(SUM(amount), 0) AS balance FROM wallet_entries WHERE ${heldCredit}`)
    .get(userId) as { balance: number };
  if (balance > 0)
    return {
      ok: false,
      error: `You still hold ${money(balance)} in credit. Spend it, or ask a venue to refund it, and then close the account.`,
    };

  const today = todayISO();
  const { live } = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM passes
           WHERE user_id = ? AND status = 'active' AND expires_on >= ? AND venue_id NOT IN (${CLOSED_VENUES}))
       + (SELECT COUNT(*) FROM memberships
           WHERE user_id = ? AND status = 'active' AND expires_on >= ? AND venue_id NOT IN (${CLOSED_VENUES}))
       AS live`
    )
    .get(userId, today, userId, today) as { live: number };
  if (live > 0)
    return {
      ok: false,
      error:
        "You still hold a pass or membership that has not expired. Use it up, or ask the venue to cancel it, and then close the account.",
    };

  // A hold for an actual legal, safety or dispute reason keeps an application, and so the account, until it ends.
  if (await (await import("./approval-retention")).heldUntilFor(userId))
    return { ok: false, error: APPLICATION_HELD };

  let cancelled = 0;
  let bookingsAnonymised = 0;
  // Recorded with the erasure, so a restore from an earlier backup erases it again (lib/erasure-ledger.ts).
  const ledger = await import("./erasure-ledger");
  let entry: Awaited<ReturnType<typeof ledger.recordErasure>> | null = null;
  const store = await import("./store");
  let freed: Awaited<ReturnType<typeof store.cancelForErasure>>[] = [];

  const givesBack = await db.transaction(async () => {
    entry = null;
    freed = [];
    cancelled = 0;
    // The bookings the account lists as its holder's own (`ACCOUNT_OWN_BOOKING`: a guest's under its confirmed email,
    // one claimed by its checked number) become the account's first, so every step below takes them as it takes those
    // it made. Never one that merely shares a phone number: it may belong to the person who used the counter before
    // them. A child's go with the child (`eraseManaged`).
    await db.prepare(`UPDATE bookings b SET user_id = ? WHERE b.user_id IS NULL AND ${store.ACCOUNT_OWN_BOOKING("b")}`).run(userId, userId, userId);
    // Nothing should still be held for somebody who is leaving. Each is cancelled on
    // their own terms, as if they had cancelled it, through the one
    // cancellation money path: credit notes, what is owed back online, shares
    // owed to friends and players, a company account's credit (lib/store.ts
    // `cancelForErasure`). One already started stands, as an hour played.
    const upcoming = await db
      .prepare(
        `SELECT id FROM bookings
         WHERE user_id = ? AND status = 'confirmed' AND date >= ? ORDER BY id`
      )
      .all(userId, addDays(today, -1)) as { id: number }[];
    for (const booking of upcoming) {
      const off = await store.cancelForErasure(booking.id);
      if (!off) continue;
      freed.push(off);
      cancelled++;
    }
    // Credit a cancellation gave back would be lost with the account (its credit goes with it): refused, with
    // nothing changed, as holding credit already is. (Entries go back to the pass that paid: one of the
    // account's own still running refuses the erasure above; any other stays with whoever holds it.)
    const { back } = (await db
      .prepare(`SELECT COALESCE(SUM(amount), 0)::float AS back FROM wallet_entries WHERE ${heldCredit}`)
      .get(userId)) as { back: number };
    if (Number(back) > 0) throw new ErasureGivesBack();
    // The payer on their payments, what was sent them and about them, and what a venue's own systems were told: while their
    // bookings, games and entries still say whose they are (lib/erasure-traces.ts).
    await (await import("./erasure-traces")).eraseTracesOfUser(userId, account.email);
    await forgetPlayer(userId);
    // Requests to play another team's booking withdrawn (a match ended, its booker told, a half paid owed back), listings ended (lib/opponents.ts).
    await (await import("./opponents")).forgetOpponentsOfUser(userId);
    // Sessions proposed with them, still waiting or agreed, withdrawn, the other told where they had said yes (lib/session-proposals.ts).
    await (await import("./session-proposals")).forgetProposalsOfUser(userId);
    // What they wrote to people they play with becomes "message removed"; the other side's stays for them (lib/message-privacy.ts).
    await (await import("./message-privacy")).forgetMessagesOfUser(userId);
    // Off every waiting list. A place they were waiting for, or were offered,
    // goes to the next person in line, as if they had left it themselves.
    const { leaveWaitlist } = await import("./store");
    const waiting = (await db
      .prepare("SELECT id, phone FROM waitlist WHERE user_id = ? AND status IN ('waiting', 'offered')")
      .all(userId)) as { id: number; phone: string }[];
    for (const w of waiting) await leaveWaitlist(w.id, w.phone);
    await db.prepare("DELETE FROM waitlist WHERE user_id = ?").run(userId);
    // Out of tournaments still to come; and off every draw, past or not, by name.
    const entered = (await db
      .prepare(
        `SELECT e.id FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id
          WHERE e.user_id = ? AND e.participant_id IS NULL AND e.status <> 'withdrawn' AND t.status IN ('open', 'closed', 'drawn')`
      )
      .all(userId)) as { id: number }[];
    for (const e of entered) await withdraw(e.id);
    // An entry they made for a participant stays the participant's: only the account (and its name, as guardian) comes off it.
    await db.prepare("UPDATE tournament_entries SET user_id = NULL, guardian_name = NULL WHERE user_id = ? AND participant_id IS NOT NULL").run(userId);
    await db
      .prepare("UPDATE tournament_entries SET name = ?, partner_name = NULL, user_id = NULL, birth_date = NULL, partner_birth_date = NULL, guardian_name = NULL, eligibility_checked_by = NULL WHERE user_id = ?")
      .run(ANONYMOUS, userId);
    // Out of leagues too, and off their boxes and tables by name.
    await forgetLeaguePlayer(userId, ANONYMOUS);
    // And off every ladder (lib/ladders.ts): out of it, their name in its places replaced.
    await (await import("./ladders")).forgetLadderPlayer(userId, ANONYMOUS);
    // Off every team: the captaincy handed on or the team archived, the children they act for taken off, names kept on rosters anonymised.
    await (await import("./teams")).forgetTeamsOfUser(userId, ANONYMOUS);
    // Nobody's partner any more, and its partner invitations not yet accepted gone (lib/entry-partners.ts).
    await (await import("./entry-partners")).forgetPartnersOfUser(userId);
    // Their place in the ratings ledger becomes "(removed)", standing at the rating it had then, and the pools they were in are replayed (lib/ratings.ts).
    await (await import("./ratings")).forgetRatingsOfUser(userId);
    // What was marked about their own places at classes and lessons: kept as counts, naming nobody (lib/attendance.ts).
    await (await import("./attendance")).forgetAttendanceOfUser(userId);
    // Make-ups earned on their places, or used by them: kept with the booking's place, no longer naming the account (lib/class-makeups.ts).
    await (await import("./class-makeups")).forgetMakeupsOfUser(userId);
    // Class places they moved to another session: the move stays with the booking's place, no longer naming the account (lib/class-place-moves.ts).
    await (await import("./class-place-moves")).forgetPlaceMovesOfUser(userId);
    // Its requests to freeze a membership: an open one withdrawn, its reasons cleared, the requests no longer naming it.
    await (await import("./membership-freezes")).forgetFreezeRequestsOfUser(userId);
    // Their applications to be approved for an activity: answers, documents and any slot held. A sign-off already given stays the venue's record.
    await (await import("./approvals")).eraseApprovals(userId);
    // Their relationships to participants go; one nobody else acts for goes too, a sign-off or induction in force taken back first.
    await (await import("./managed-people")).eraseManaged(userId);
    // Nor a concession proof remembered against the account's number.
    await db.prepare("DELETE FROM concession_proofs WHERE phone_key = phone_key((SELECT phone FROM users WHERE id = ?))").run(userId);
    // What they reported to the platform's operator: the cases stay, saying nothing of them (lib/support.ts).
    await (await import("./support")).forgetSupportCasesOfUser(userId, account.email);
    // Nor their enquiries about private hire.
    await db
      .prepare("DELETE FROM hire_enquiries WHERE phone_key = phone_key((SELECT phone FROM users WHERE id = ?)) OR lower(email) = lower(?)")
      .run(userId, account.email);
    // Nor a venue's record of that number brought across from its old records, or of the one proved (lib/customer-import.ts).
    await db
      .prepare(
        `DELETE FROM venue_customers WHERE phone_key IN (SELECT phone_key(phone) FROM users WHERE id = ?
                                                         UNION SELECT phone_key(verified_phone) FROM users WHERE id = ? AND verified_phone IS NOT NULL)`
      )
      .run(userId, userId);
    // Nor a note staff kept on that number, or the one proved.
    await db
      .prepare(
        `DELETE FROM customer_notes WHERE phone_key IN (SELECT phone_key(phone) FROM users WHERE id = ?
                                                        UNION SELECT phone_key(verified_phone) FROM users WHERE id = ? AND verified_phone IS NOT NULL)`
      )
      .run(userId, userId);
    // Its history goes with it: what a note said before is as much the person's as what it says now.
    await db
      .prepare(
        `DELETE FROM customer_note_history WHERE phone_key IN (SELECT phone_key(phone) FROM users WHERE id = ?
                                                               UNION SELECT phone_key(verified_phone) FROM users WHERE id = ? AND verified_phone IS NOT NULL)`
      )
      .run(userId, userId);
    // Nor on a company's list of who may book on its account, by that number or the one proved.
    await db
      .prepare(
        `DELETE FROM account_bookers WHERE phone_key IN (SELECT phone_key(phone) FROM users WHERE id = ?
                                                         UNION SELECT phone_key(verified_phone) FROM users WHERE id = ? AND verified_phone IS NOT NULL)`
      )
      .run(userId, userId);
    // Nobody left to send news to.
    await db.prepare("DELETE FROM marketing_consents WHERE user_id = ? OR email_key = lower(?)").run(userId, account.email);
    // Their reviews go: an opinion is theirs, not the venue's record.
    await db
      .prepare("DELETE FROM venue_reviews WHERE user_id = ? OR booking_id IN (SELECT id FROM bookings WHERE user_id = ?)")
      .run(userId, userId);

    // Receipts and credit notes, theirs and their bookings': the venue's books keep what was sold, not to whom, nor
    // whom it was for (lib/receipt-names.ts). Before their bookings stop being linked to them.
    await (await import("./receipt-names")).clearReceiptNamesForUser(userId);
    // Their own name on a place they gave up (lib/place-withdrawals.ts) goes with the booking's.
    await db
      .prepare("UPDATE place_withdrawals SET name = NULL WHERE takes_part_as = 'customer' AND booking_id IN (SELECT id FROM bookings WHERE user_id = ?)")
      .run(userId);
    // Extras they added after booking (lib/addon-purchases.ts), and those on their bookings: the sale stays, not to whom.
    await db
      .prepare("UPDATE addon_purchases SET name = ?, phone = NULL WHERE user_id = ? OR booking_id IN (SELECT id FROM bookings WHERE user_id = ?)")
      .run(ANONYMOUS, userId, userId);
    await db.prepare("DELETE FROM customer_reschedule_events WHERE booking_id IN (SELECT id FROM bookings WHERE user_id = ?)").run(userId);
    const result = await db
      .prepare(
        `UPDATE bookings SET name = ?, phone = '', email = NULL, check_in_token = NULL, user_id = NULL
         WHERE user_id = ?`
      )
      .run(ANONYMOUS, userId);
    bookingsAnonymised = result.changes;

    await db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
    // Its calendar feed of its matches stops: the address answers nothing more (lib/match-feed.ts).
    await (await import("./match-feed")).stopMatchFeed(userId);
    // Its entry code stops (doors refuse it from now), and what doors were answered no longer names the account.
    await (await import("./entry-codes")).stopEntryCode(userId);
    await db.prepare("UPDATE entry_device_events SET user_id = NULL WHERE user_id = ?").run(userId);
    // Spent passes and lapsed memberships keep their money but lose the name.
    await db.prepare(
      "UPDATE passes SET holder_name = ?, holder_phone = '', user_id = NULL WHERE user_id = ?"
    ).run(ANONYMOUS, userId);
    // A suspension's reasons are about the holder: cleared with their name; its dates stay with the membership's money.
    await db
      .prepare("UPDATE membership_suspensions SET reason = ?, lift_reason = CASE WHEN lift_reason IS NULL THEN NULL ELSE ? END WHERE membership_id IN (SELECT id FROM memberships WHERE user_id = ?)")
      .run(ANONYMOUS, ANONYMOUS, userId);
    await db.prepare(
      "UPDATE memberships SET holder_name = ?, holder_phone = '', user_id = NULL WHERE user_id = ?"
    ).run(ANONYMOUS, userId);
    // Entries without a booking (lib/entries.ts) they made as themself: who it was goes; that somebody came in stays.
    await db.prepare("UPDATE entries SET name = ?, phone = '', user_id = NULL WHERE user_id = ?").run(ANONYMOUS, userId);
    await db.prepare("DELETE FROM users WHERE id = ?").run(userId);
    // Applied again after a restore, it is the same erasure: no second entry.
    if (!opts.reapplying) entry = await ledger.recordErasure(userId, String(account.created_at));
  })().then(
    () => false,
    (err: unknown) => {
      if (err instanceof ErasureGivesBack) return true;
      throw err;
    }
  );
  if (givesBack) return { ok: false, error: ERASURE_GIVES_BACK };
  if (entry) await ledger.appendToLedgerFile(entry);

  // Once it is all kept: each place freed goes to whoever has waited longest, and money owed back online goes
  // back to the card where the venue's gateway can send it (never into credit the account no longer has), else
  // it is listed for the venue's staff to refund.
  const offered = freed.filter((f): f is NonNullable<typeof f> => f !== null);
  for (const f of offered) await store.offerErasedPlace(f);
  if (offered.length > 0) await (await import("./payments")).refundCancelled(offered.map((f) => f.bookingId), { byVenue: true });

  return { ok: true, bookingsAnonymised, cancelled };
}

/** Closing the account would put credit back into it as its bookings are cancelled. */
class ErasureGivesBack extends Error {}

export const ERASURE_GIVES_BACK =
  "Cancelling your upcoming bookings would put credit back into your account, and it would be lost with it. Cancel those bookings yourself first, spend the credit or ask the venue to refund it, and then close the account.";

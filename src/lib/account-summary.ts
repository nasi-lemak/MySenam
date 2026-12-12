import type { User } from "./auth";
import { listMembershipsFor, listPassesFor, listUserBookings, walletBalances, type UserBookingRow } from "./store";
import { refundStatusFor, takesPaymentOnline, type RefundStatus } from "./payments";
import { counterRefundStatus, type CounterRefundStatus } from "./counter-refunds";
import { holdPolicy } from "./holds";
import { struckOut } from "./cancel-policy";
import { windowFor } from "./house-rules";
import { addDays, todayISO } from "./time";
import { customerCourtName, laneHidden } from "./lanes";
import { currentLocale } from "./locale";
import type { Locale } from "./i18n";
import { openLessonMove, type MovedLessonOffer } from "./lesson-venue-moves";
import { phoneStatus, type PhoneStatus } from "./phone-check";
import { playerGender } from "./who";
import { hostableBookings } from "./games";
import { documentsForUser } from "./documents";
import { listManaged } from "./managed-people";
import { accountRequests } from "./guardian-requests";
import { creditScope } from "./mode";
import { accountAgenda } from "./agenda-reads";
import type { AgendaItem } from "./agenda";
import { shareListsForAccount, type ShareListState } from "./share-lists";

/**
 * The account page's first screen in one read (FAM-15, SYS-P2 of the product redesign audit): who is signed in, their
 * bookings with what My Booking says of each still to come, and the headlines of the sections below (credit by venue,
 * how many passes, memberships and receipts, and whether the account manages anybody). The page draws its top from
 * this on the server, and reads it again with `GET /api/my/summary` after a cancellation; the sections below fetch their
 * own detail only once they are near the screen. Each figure is the same library call the section's own route makes,
 * so a headline and its section never disagree. The agenda (`agenda`) is read here too, after the bookings it starts from.
 */

/** One of the account's bookings, with what My Booking says of it while it is still to come. */
export type AccountBooking = UserBookingRow & {
  payOnline?: boolean;
  depositPercent?: number | null;
  lastDate?: string;
  movedLesson?: MovedLessonOffer | null;
  /** The booker's own private list of who owes them on it, or that one may be started (lib/share-lists.ts); absent otherwise. */
  whoOwes?: ShareListState;
};

export interface MoneyHeadlines {
  /** Credit held, one line per venue (or business) it is spendable at; `venueId` null: spendable anywhere. */
  credit: { venueId: number | null; venueName: string | null; balance: number }[];
  /** Credit is kept per venue on this install (lib/mode.ts `creditScope`). */
  perVenue: boolean;
  passes: number;
  /** Running or yet to start. */
  memberships: number;
  receipts: number;
}

export interface FamilyHeadlines {
  /** People the account manages now (not archived). */
  people: number;
  /** Another adult's requests waiting for this account's answer. */
  toAnswer: number;
}

export interface AccountSummary {
  user: User;
  phone: PhoneStatus | null;
  gender: string | null;
  bookings: AccountBooking[];
  refunds: RefundStatus[];
  /** Counter money owed back, handed back, given as credit or kept, on any of the bookings (lib/counter-refunds.ts `counterRefundStatus`). */
  counterRefunds: CounterRefundStatus[];
  /** Codes of the bookings a game could be opened on now (lib/games.ts `hostableBookings`). */
  hostable: string[];
  money: MoneyHeadlines;
  family: FamilyHeadlines;
  /**
   * Everything the account and the people it books for have coming that has a time, in time order, with clashes for the
   * same person marked (lib/agenda.ts, lib/agenda-reads.ts): drawn at the top of *Coming up* from this same answer, so
   * the page asks nothing more for it.
   */
  agenda: AgendaItem[];
}

/**
 * The account's bookings (lib/store.ts `ACCOUNT_BOOKING`), with what My Booking says of each one still to come: whether
 * the venue takes payment online, the deposit that holds one held unpaid, the last day it may move to, and a lesson the
 * venue moved. `GET /api/my/bookings` answers with this too.
 */
export async function accountBookings(userId: number): Promise<{ bookings: AccountBooking[]; refunds: RefundStatus[]; counterRefunds: CounterRefundStatus[] }> {
  const listed = await listUserBookings(userId);
  // A lane given on arrival is not named before check-in (lib/lanes.ts).
  const locale = listed.some(laneHidden) ? await currentLocale() : "en";
  const rows = listed.map((b) => ({ ...b, courtName: customerCourtName(b.courtName, b, locale) }));
  const online = new Map<number, boolean>();
  const bookings: AccountBooking[] = [];
  for (const b of rows) {
    if (b.status !== "confirmed" || b.date < todayISO(b.venueTimeZone)) {
      bookings.push(b);
      continue;
    }
    if (!online.has(b.venueId)) online.set(b.venueId, await takesPaymentOnline(b.venueId));
    bookings.push({
      ...b,
      payOnline: online.get(b.venueId)!,
      // As My Booking works it out (app/api/bookings): the venue's deposit holds it, unless the number is past its strikes.
      depositPercent:
        b.holdUntil && b.paymentStatus === "unpaid" && (b.depositPaid ?? 0) === 0 && !(await struckOut(b.venueId, b.phone)).out
          ? (await holdPolicy(b.venueId)).depositPercent
          : null,
      lastDate: addDays(todayISO(b.venueTimeZone), await windowFor(b.venueId, [b.phone])),
      // A lesson the venue moved, while its customer may still cancel it with everything back (lib/lesson-venue-moves.ts).
      movedLesson: b.coachId ? await openLessonMove(b.id) : null,
    });
  }
  // The account's own lists of who owes it, on bookings it paid in full (lib/share-lists.ts): for its eyes only.
  const lists = await shareListsForAccount(userId, rows);
  for (const b of bookings) {
    const whoOwes = lists.get(b.id);
    if (whoOwes) b.whoOwes = whoOwes;
  }
  // Money paid online and owed back, or refunded, on any of them: for the customer to follow. So is money paid at the counter.
  const ids = rows.map((b) => b.id);
  return { bookings, refunds: await refundStatusFor(ids), counterRefunds: await counterRefundStatus(ids) };
}

/** Everything the account page's first screen needs, read together rather than one request after another. */
export async function accountSummary(user: User): Promise<AccountSummary> {
  const today = todayISO();
  const [phone, gender, own, hostable, credit, passes, memberships, receipts, people, requests] = await Promise.all([
    phoneStatus(user.id),
    playerGender(user.id),
    accountBookings(user.id),
    hostableBookings(user.id),
    walletBalances(user.id),
    listPassesFor(user.id),
    listMembershipsFor(user.id),
    documentsForUser(user.id),
    listManaged(user.id),
    accountRequests(user.id),
  ]);
  // Its own bookings as just read; the rest of what it has coming in a fixed number of queries. A child's lane given on
  // arrival is named in the reader's words.
  const agenda = await accountAgenda(user.id, own.bookings, { locale: await currentLocale().catch((): Locale => "en") });
  return {
    user,
    phone,
    gender,
    agenda,
    bookings: own.bookings,
    refunds: own.refunds,
    counterRefunds: own.counterRefunds,
    hostable,
    money: {
      credit: credit.map((c) => ({ venueId: c.venueId, venueName: c.venueName, balance: Number(c.balance) })),
      perVenue: creditScope() === "venue",
      passes: passes.length,
      memberships: memberships.filter((m) => m.status === "active" && m.expiresOn >= today).length,
      receipts: receipts.length,
    },
    family: { people: people.filter((p) => !p.archivedAt).length, toAnswer: requests.toAnswer.length },
  };
}

import type { T } from "./i18n";
import { money } from "./region";
import type { Booking } from "./types";

/**
 * One line each for who a booking is for, what it is, and how it is paid (FAM-10, DSC-12 of the product redesign audit):
 * the account page and My Booking's list say the same three things of every booking, so "Badminton Court 2" never
 * stands alone for a child's class or a lesson. Browser-safe and pure. A participant's name is shown only on the
 * account's own screens, which are the guardian's (ADR 0023): never in public.
 */

type Described = Pick<Booking, "totalPrice" | "paymentStatus" | "paidVia" | "paidOnline" | "holdUntil" | "accountId" | "sharesPaid" | "status" | "participantName"> & {
  courtName: string;
  classTitle?: string | null;
  coachName?: string | null;
  coachId?: number | null;
};

/** What it is: the class and its room, the lesson and its coach with the court, or the court (or other resource) alone. */
export function bookingWhat(t: T, b: Described): string {
  if (b.classTitle) return `${b.classTitle} · ${b.courtName}`;
  if (b.coachName) return `${t("clsb.att.lesson", { coach: b.coachName })} · ${b.courtName}`;
  return b.courtName;
}

/** Who takes part, where it is somebody the account books for (a child; ADR 0023); null for the account's own. */
export function bookingWho(t: T, b: Pick<Booking, "participantName">): string | null {
  return b.participantName ? t("guard.forLine", { name: b.participantName }) : null;
}

/**
 * How it is paid, in words: free, held until paid online, paid with a pass, with credit, online or at the counter,
 * charged to a company account, or what is still to pay at the counter (less what was paid towards it already).
 */
export function bookingPaidWords(t: T, b: Described): string {
  if (b.totalPrice === 0) return t("price.free");
  if (b.paymentStatus === "paid") {
    if (b.accountId) return t("bw.paid.account");
    if (b.paidVia === "pass") return t("bw.paid.pass");
    if (b.paidVia === "credit") return t("bw.paid.credit");
    if (b.paidVia === "online" || b.paidOnline) return t("bw.paid.online");
    return t("bw.paid.counter");
  }
  if (b.status === "confirmed" && b.holdUntil) return t("hold.total", { amount: b.totalPrice });
  if (b.accountId) return t("bw.paid.account");
  const owed = Math.round((b.totalPrice - (b.sharesPaid ?? 0)) * 100) / 100;
  return t("bw.owed", { amount: money(Math.max(0, owed)) });
}

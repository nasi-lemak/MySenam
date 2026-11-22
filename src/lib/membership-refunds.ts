import { getDb } from "./db";
import { addMonths } from "./membership-plans";
import { addDays, todayISO } from "./time";
import { money, region, roundMoney } from "./region";
import { translator, type Phrase } from "./i18n";
import { accountLocale, baseUrl, enqueue } from "./outbox";

/**
 * What goes back when a manager cancels a membership (the team's decision of
 * 23 November 2026, the owner having left it to them;
 * docs/features/pricing.md#cancelling-a-membership): nothing (the default),
 * its unused whole months, or all of it. Worked out here, shown before the
 * manager confirms (`GET /api/admin/memberships/:id/void`), and given back by
 * `voidMembership` (lib/store.ts) on a credit note for that much, by the way
 * a full refund goes back (lib/payments.ts `oweBackMembership`,
 * lib/entry-fee-refunds.ts `oweCounterRefund`).
 */
export type MembershipGiveBack = "nothing" | "unused" | "all";
export const MEMBERSHIP_GIVE_BACKS: readonly MembershipGiveBack[] = ["nothing", "unused", "all"];

export function isGiveBack(value: unknown): value is MembershipGiveBack {
  return typeof value === "string" && (MEMBERSHIP_GIVE_BACKS as readonly string[]).includes(value);
}

/**
 * The whole months a term was sold for, from its first day to its last day as
 * sold, as the sale works a plan's months out (`addMonths`, the day before
 * the same date that many months on); and how many of them had not begun on
 * `today`. A month begins on the same date as the first day (clamped to the
 * month's last day); one already begun is kept. Days past the last whole
 * month belong to it. Neither the days a manager gave back nor a suspension's
 * extension move the term as sold, so neither adds months.
 */
export function unusedMonths(startsOn: string, soldUntil: string, today: string): { months: number; unused: number } {
  let months = 0;
  while (months < 60 && addDays(addMonths(startsOn, months + 1), -1) <= soldUntil) months++;
  let unused = 0;
  for (let k = 0; k < months; k++) if (addMonths(startsOn, k) > today) unused++;
  return { months, unused };
}

/** The price times the unused share, rounded down to the sen (never up). */
export function unusedShare(price: number, months: number, unused: number): number {
  if (!(months > 0) || !(unused > 0) || !(price > 0)) return 0;
  const scale = 10 ** region().currency.minorUnits;
  return Math.floor((Math.round(price * scale) * Math.min(unused, months)) / months) / scale;
}

export interface MembershipRefundQuote {
  membershipId: number;
  code: string;
  /** What its receipt says was paid; 0 where nothing was (brought across, free). */
  paid: number;
  /** Already given back on it (its receipt's credit notes). */
  refunded: number;
  /** The most that can still go back: what was paid less what was refunded. */
  refundable: number;
  /** The whole months it was sold for, and those not begun today. */
  months: number;
  unusedMonths: number;
  /** What each choice gives back, within `refundable`. */
  amounts: Record<MembershipGiveBack, number>;
  /** How the money goes back: on the online payment that bought it, or across the counter. */
  way: "online" | "counter";
}

/** What each choice would give back if this membership were cancelled today; null when there is no such membership. */
export async function membershipRefundQuote(membershipId: number, today: string = todayISO()): Promise<MembershipRefundQuote | null> {
  const db = getDb();
  const m = (await db
    .prepare("SELECT id, code, starts_on, COALESCE(sold_until, expires_on) AS sold_until FROM memberships WHERE id = ?")
    .get(membershipId)) as { id: number; code: string; starts_on: string; sold_until: string } | undefined;
  if (!m) return null;
  const receipt = (await db
    .prepare("SELECT id, total::float AS total FROM receipts WHERE source = ? AND kind = 'receipt'")
    .get(`membership:${membershipId}`)) as { id: number; total: number } | undefined;
  const paid = receipt ? roundMoney(Number(receipt.total)) : 0;
  const refunded = receipt
    ? roundMoney(
        Number(
          ((await db
            .prepare("SELECT COALESCE(SUM(total), 0)::float AS credited FROM receipts WHERE kind = 'credit_note' AND credits_id = ?")
            .get(receipt.id)) as { credited: number }).credited
        )
      )
    : 0;
  const refundable = Math.max(0, roundMoney(paid - refunded));
  const { months, unused } = unusedMonths(m.starts_on, m.sold_until, today);
  const online = await db
    .prepare("SELECT 1 FROM online_payments WHERE membership_id = ? AND purpose = 'membership' AND status = 'paid' LIMIT 1")
    .get(membershipId);
  return {
    membershipId,
    code: m.code,
    paid,
    refunded,
    refundable,
    months,
    unusedMonths: unused,
    amounts: { nothing: 0, unused: Math.min(unusedShare(paid, months, unused), refundable), all: refundable },
    way: online ? "online" : "counter",
  };
}

/**
 * Tell the holder their membership was cancelled and what goes back: the
 * account that holds or bought it, in the language it last used, through the
 * outbox, as a suspension is told (lib/membership-suspensions.ts). Nobody it
 * covers is written to, nor an account that said it is under 18; one sold at
 * the counter with no account is told by the venue. False where nobody was.
 */
export async function tellMembershipCancelled(
  membershipId: number,
  what: { giveBack: MembershipGiveBack; amount: number; months: number; unusedMonths: number; way: "online" | "counter" }
): Promise<boolean> {
  const db = getDb();
  const m = (await db
    .prepare("SELECT m.code, m.venue_id, m.user_id, v.name AS venue_name FROM memberships m JOIN venues v ON v.id = m.venue_id WHERE m.id = ?")
    .get(membershipId)) as { code: string; venue_id: number; user_id: number | null; venue_name: string } | undefined;
  if (!m || m.user_id === null) return false;
  const user = (await db.prepare("SELECT name, email FROM users WHERE id = ?").get(m.user_id)) as { name: string; email: string | null } | undefined;
  if (!user?.email) return false;
  const { declaredAdult } = await import("./player-profiles");
  if ((await declaredAdult(m.user_id)) === false) return false;
  const { siteName } = await import("./site");
  const { linkIn } = await import("./link-locale");
  const locale = await accountLocale(m.user_id);
  const t = translator(locale, siteName());
  const vars = { venue: m.venue_name, code: m.code, amount: money(what.amount), n: what.unusedMonths, total: what.months };
  const back = what.amount > 0 && what.giveBack !== "nothing";
  const body: Phrase[] = [
    "mcr.mail.cancelled",
    ...(back
      ? ([what.giveBack === "unused" ? "mcr.mail.unused" : "mcr.mail.all", what.way === "online" ? "mcr.mail.online" : "mcr.mail.counter"] as Phrase[])
      : (["mcr.mail.nothing"] as Phrase[])),
    "mcr.mail.kept",
  ];
  const joined = body.map((k) => t(k, vars)).join(t.locale === "zh" ? "" : " ");
  const text = `${t("mail.hi", { name: user.name.split(/\s+/)[0] })}\n\n${joined}\n\n${linkIn(`${baseUrl()}/account`, locale)}\n\n${siteName()}`;
  await enqueue({
    venueId: m.venue_id,
    kind: "account_email",
    channel: "email",
    recipient: user.email,
    locale,
    subject: "msg.programmeSubject",
    body: "msg.programmeBody",
    vars: { subject: t("mcr.mail.subject", vars), text },
  });
  return true;
}

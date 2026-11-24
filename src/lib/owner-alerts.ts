import { isOwner, listAdmins } from "./admin-auth";
import { getDb } from "./db";
import { emailPlain } from "./outbox";
import { siteName } from "./site";
import { staffTranslator, type StaffT } from "./staff-i18n";
import { staffReaderLocale } from "./staff-locales";

/**
 * What an alert may be told to leave out: people (by staff login email) who are not to be told, and a kind of its own for what is not for the
 * outbox screens a reported member of staff can read (`safeguarding_notice`, lib/outbox.ts: not listed there, and with no venue).
 */
export interface AlertOptions {
  exceptEmails?: string[];
  kind?: "staff_alert" | "safeguarding_notice";
  /**
   * What this alert is about, when telling it twice would be wrong (a sweep, a job run on two servers, a run after a stop): each
   * person's email is queued once under it (the outbox's own dedupe), so telling again writes nothing more.
   */
  dedupeKey?: string;
  /** Owners only: leave out the closing "nothing needs doing if that is right" line, for a message that is not about a change to undo (a daily summary). */
  noUndoFooter?: boolean;
}

/** An alert no longer worth sending a week on (an outbox with no mail server set up for that long). */
const ALERT_EXPIRES_MINUTES = 7 * 24 * 60;

/** An alert as one reader reads it: written by `write` with the lookup in their own staff language. */
export type WriteAlert = (t: StaffT) => { subject: string; body: string };

/** Sentences joined as the reader's language writes them: a space between, none in Chinese. */
export function staffSentences(t: StaffT, ...parts: (string | false | null | undefined)[]): string {
  return parts.filter((p): p is string => Boolean(p)).join(t.locale === "zh" ? "" : " ");
}

/**
 * Tell every platform owner something they would want to know about: a
 * venue's new name, a sudden pile of new courts or classes, a dispute, a
 * failure. Nothing is held back waiting for them; they hear about it, and can
 * undo it. Each owner reads it in their own staff language
 * (lib/staff-locales.ts `staffReaderLocale`): `write` says the subject and
 * body with the lookup it is handed, once per owner. Queued in the outbox, so
 * a mail server that is down delays it rather than losing it, and the owners
 * can see under Messages how it went. An account with no address (blank) is
 * skipped, never queued to nobody. Returns how many were queued.
 */
export async function tellOwnersEach(write: WriteAlert, opts: AlertOptions = {}): Promise<number> {
  const except = new Set((opts.exceptEmails ?? []).map((e) => e.toLowerCase()));
  const owners = (await listAdmins()).filter(isOwner).filter((o) => o.email.trim() !== "" && !except.has(o.email.toLowerCase()));
  for (const owner of owners) {
    const t = staffTranslator(staffReaderLocale(owner.locale));
    const { subject, body } = write(t);
    await emailPlain({
      to: owner.email,
      subject,
      text: `${body}\n\n${opts.noUndoFooter ? siteName() : t.customer("sl8.mail.ownerFooter", { site: siteName() })}`,
      kind: opts.kind ?? "staff_alert",
      expiresMinutes: ALERT_EXPIRES_MINUTES,
      locale: t.locale,
      ...(opts.dedupeKey ? { dedupeKey: `${opts.dedupeKey}:${owner.email.toLowerCase()}` } : {}),
    });
  }
  return owners.length;
}

/**
 * A venue's own managers and staff, by email: its business's managers, and
 * anyone at that branch, each in their own staff language, as
 * `tellOwnersEach`. `managersOnly` leaves out the branch's front desk (a
 * decision that is a manager's: lib/team-forfeits.ts). An account with no
 * address is skipped. Returns how many were queued (none: nobody was told).
 */
export async function tellVenueStaffEach(venueId: number, write: WriteAlert, opts: AlertOptions & { managersOnly?: boolean } = {}): Promise<number> {
  const except = new Set((opts.exceptEmails ?? []).map((e) => e.toLowerCase()));
  const people = (await getDb()
    .prepare(
      // Whoever works at this venue, by the role they hold here (staff_venue_roles, ADR 0092).
      `SELECT a.email, a.name, a.locale FROM staff_venue_roles r JOIN admins a ON a.id = r.admin_id
        WHERE r.venue_id = ?${opts.managersOnly ? " AND r.role = 'manager'" : ""} ORDER BY a.id`
    )
    .all(venueId)) as { email: string; name: string; locale: string | null }[];
  const told = people.filter((x) => x.email.trim() !== "" && !except.has(x.email.toLowerCase()));
  for (const p of told) {
    const t = staffTranslator(staffReaderLocale(p.locale));
    const { subject, body } = write(t);
    await emailPlain({
      to: p.email,
      subject,
      text: t("r9d.venueMail", { name: p.name, body, site: siteName() }),
      kind: opts.kind ?? "staff_alert",
      venueId: opts.kind === "safeguarding_notice" ? null : venueId,
      expiresMinutes: ALERT_EXPIRES_MINUTES,
      locale: t.locale,
      ...(opts.dedupeKey ? { dedupeKey: `${opts.dedupeKey}:${p.email.toLowerCase()}` } : {}),
    });
  }
  return told.length;
}

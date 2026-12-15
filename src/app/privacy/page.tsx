import type { Metadata } from "next";
import { RETENTION } from "@/lib/privacy";
import { retentionPolicy, type RetentionPolicy, type ScopeKey } from "@/lib/retention-policy";
import { serverT } from "@/lib/locale";
import { isMarketplace } from "@/lib/mode";
import { siteName } from "@/lib/site";
import { BROAD_MONTHS } from "@/lib/public-name-consents";
import type { Phrase, T } from "@/lib/i18n";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("privacy.metaTitle"), description: t("privacy.metaDescription") };
}

/**
 * The retention figure that belongs in each row, so the table cannot drift
 * away from what the code actually prunes.
 */
const HOW_LONG_VARS: Record<number, { n: number }> = {
  4: { n: RETENTION.checkInDays },
  5: { n: RETENTION.accessRevealDays },
  8: { n: RETENTION.messageDays },
};

const CLASS_WORDS: Record<ScopeKey, Phrase> = {
  documentDays: "apr.retx2.clsDocuments",
  reviewDays: "apr.retx2.clsReview",
  recordDays: "apr.retx2.clsRecords",
  quarantineDays: "apr.retx2.clsQuarantine",
};

/**
 * What the notice says of a review of the periods, for the install's own
 * country: provisional where none is recorded; otherwise each one, as the
 * platform owner recorded it and not verified by MySenam, and whatever is
 * still provisional. Never that the periods are legally approved.
 */
function reviewWords(t: T, policy: RetentionPolicy): string {
  const here = policy.coverage[policy.home];
  if (here.reviews.length === 0) return t("scan.privacyProvisional");
  const classes = (keys: ScopeKey[]) => keys.map((k) => t(CLASS_WORDS[k])).join(", ");
  return [
    ...here.reviews.map((r) =>
      t("apr.retx2.privacyRecorded", { classes: classes(r.scope), country: t(`apr.retx2.${policy.home}`), name: r.reviewerName, role: r.reviewerRole, firm: r.firm, date: r.reviewedOn, site: siteName() })
    ),
    ...(here.provisional.length > 0 ? [t("apr.retx2.privacyStill", { classes: classes(here.provisional) })] : []),
  ].join(" ");
}

function heldRows(t: T, policy: RetentionPolicy) {
  return [
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
      what: t(`privacy.held${i}What` as Phrase),
      why: t(`privacy.held${i}Why` as Phrase),
      how: t(`privacy.held${i}How` as Phrase, HOW_LONG_VARS[i]),
    })),
    // Applications to be approved for an activity (lib/approvals.ts): the install's periods (lib/retention-policy.ts), provisional until reviewed.
    {
      what: t("apr.privacyWhat"),
      why: t("apr.privacyWhy"),
      how: `${t("aprdoc.privacyHow", { n: policy.documentDays, review: policy.reviewDays, m: policy.recordDays })}. ${reviewWords(t, policy)}`,
    },
    // People an adult manages from their account, participants apart from accounts (lib/participants.ts).
    { what: t("guard.privacyWhat"), why: t("guard.privacyWhy"), how: t("ptc.privacyHow", { n: RETENTION.archivedManagedDays }) },
    // One emergency contact a guardian gives for a child (lib/emergency-contacts.ts): no medical details.
    { what: t("emc.privacyWhat"), why: t("emc.privacyWhy"), how: t("emc.privacyHow") },
    // A problem reported to the platform's operator (lib/support.ts): kept two years after the case is closed.
    { what: t("sup.privacyWhat"), why: t("sup.privacyWhy"), how: t("sup.privacyHow", { n: Math.round(RETENTION.supportCaseDays / 365) }) },
    // A message the venue's staff or a coach sent to everyone booked on a session (lib/session-messages.ts): kept as the outbox's emails are.
    { what: t("smsg.privacyWhat"), why: t("smsg.privacyWhy"), how: t("smsg.privacyHow", { n: RETENTION.sessionMessageDays }) },
    // A booker's own list of who owes them a share of a booking (lib/share-lists.ts): theirs alone, as long as the booking's names.
    { what: t("owe.privacyWhat"), why: t("owe.privacyWhy"), how: t("owe.privacyHow", { n: Math.round(RETENTION.bookingIdentityDays / 365) }) },
  ];
}

/** Who answers for the data, from the same OPERATOR_* settings as the terms. Named only with a way to write to them. */
function dataUser(): { name: string; address: string | null; email: string } | null {
  const name = process.env.OPERATOR_NAME?.trim();
  const email = process.env.OPERATOR_EMAIL?.trim();
  return name && email ? { name, address: process.env.OPERATOR_ADDRESS?.trim() || null, email } : null;
}

export default async function PrivacyPage() {
  const t = await serverT();
  const contact = dataUser();
  const policy = await retentionPolicy();

  return (
    <div className="mx-auto max-w-2xl space-y-8 py-2">
      <header>
        <h1 className="text-2xl font-bold">{t("privacy.title")}</h1>
        <p className="mt-2 text-sm text-slate-600">{t("privacy.intro")}</p>
      </header>

      <section>
        <h2 className="text-lg font-bold">{t("privacy.heldTitle")}</h2>
        <ScrollRegion label={t("privacy.heldTitle")} className="mt-3 rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                {(["privacy.colWhat", "privacy.colWhy", "privacy.colHowLong"] as const).map((h) => (
                  <th key={h} className="px-3 py-2 font-semibold">
                    {t(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {heldRows(t, policy).map((row) => (
                <tr key={row.what} className="border-b border-slate-100 last:border-0 align-top">
                  <td className="px-3 py-2 font-medium">{row.what}</td>
                  <td className="px-3 py-2 text-slate-600">{row.why}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600">{row.how}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
        <p className="mt-3 text-sm text-slate-600">
          {t("privacy.anonAfter")}{" "}
          <strong>
            {t("privacy.years", { n: Math.round(RETENTION.bookingIdentityDays / 365) })}
          </strong>
          {t("privacy.anonRest")}
        </p>
      </section>

      <section>
        <h2 className="text-lg font-bold">{t("privacy.seeTitle")}</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-600">
          <li>
            <strong>{t("privacy.seeVenueLead")}</strong> {t("privacy.seeVenueBody")}
          </li>
          <li>
            <strong>{t("privacy.seePlayersLead")}</strong> {t("privacy.seePlayersBody")}
          </li>
          <li>
            <strong>{t("privacy.seeNoneLead")}</strong> {t("privacy.seeNoneBody")}
          </li>
          {/* The sales pages' daily totals (lib/venue-sales-counts.ts, ADR 0100), where there are sales pages: nothing about the visitor. */}
          {isMarketplace() && (
            <li>
              <strong>{t("privacy.countLead")}</strong> {t("privacy.countBody")}
            </li>
          )}
          <li>
            <strong>{t("pn1.privacyLead")}</strong> {t("pn1.privacyBody", { months: BROAD_MONTHS, site: siteName() })}
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-bold">{t("privacy.doTitle")}</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-600">
          <li>
            <strong>{t("privacy.doSeeLead")}</strong> {t("privacy.doSeeBody1")}{" "}
            <em>{t("privacy.doSeeLink")}</em> {t("privacy.doSeeBody2")}
          </li>
          <li>
            <strong>{t("privacy.doFixLead")}</strong> {t("privacy.doFixBody")}
          </li>
          <li>
            <strong>{t("privacy.doEraseLead")}</strong> <em>{t("privacy.doEraseLink")}</em>{" "}
            {t("privacy.doEraseBody")}
          </li>
          <li>
            <strong>{t("privacy.doGuestLead")}</strong> {t("privacy.doGuestBody")}
          </li>
          <li>
            <strong>{t("scan.privacyBackupsLead")}</strong> {t("scan.privacyBackupsBody")} {t("apr.retx2.privacyLedger")}
          </li>
        </ul>
      </section>

      {contact && (
        <section>
          <h2 className="text-lg font-bold">{t("privacy.contactTitle")}</h2>
          <p className="mt-2 text-sm text-slate-700">{t("privacy.contactBody", { name: contact.name })}</p>
          <address className="mt-2 text-sm not-italic text-slate-700">
            {contact.name}
            {contact.address && (
              <>
                <br />
                {contact.address}
              </>
            )}
            <br />
            <a className="underline" href={`mailto:${contact.email}`}>
              {contact.email}
            </a>
          </address>
        </section>
      )}

      <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
        <h2 className="text-sm font-bold text-amber-900">{t("privacy.draftTitle")}</h2>
        <p className="mt-1 text-sm text-amber-800">{t(contact ? "privacy.draftBodyNamed" : "privacy.draftBody")}</p>
      </section>
    </div>
  );
}

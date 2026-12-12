import type { T } from "@/lib/i18n";
import type { CounterRefundStatus } from "@/lib/counter-refunds";
import type { VenueContact as Contact } from "@/lib/venue-contact";
import { counterRefundWords } from "@/lib/refund-text";
import VenueContact from "@/components/VenueContact";

/**
 * Where money paid at the counter for one booking stands, for as long as the booking is shown (My Booking, the account's
 * bookings; lib/counter-refunds.ts `counterRefundStatus`): owed and not yet recorded as handed back (with the venue's number
 * to arrange it), partly settled, handed back on a day, given as credit, or nothing to give back under the terms. The
 * figures that exist below it, and the credit notes, each said to be the record of the cancellation and not the refund.
 * Only shows: nothing here pays, asks or sends anything.
 */
export function CounterRefund({
  t,
  status,
  venue,
  contact,
  code,
  compact = false,
}: {
  t: T;
  status: CounterRefundStatus;
  venue: string;
  contact?: Contact | null;
  /** The booking, written into a WhatsApp chat to the venue. */
  code?: string;
  /** One line: the headline alone (a row of a list). */
  compact?: boolean;
}) {
  const words = counterRefundWords(t, status, venue);
  const tone = words.owed ? "border-amber-300 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (compact)
    return (
      <span className={`mt-1 block text-xs font-medium ${words.owed ? "text-amber-800" : "text-fg-muted"}`} data-testid="counter-refund-line">
        {words.title}
      </span>
    );
  return (
    <div className={`mt-3 rounded-lg border px-3 py-2 text-sm ${tone}`} data-testid="counter-refund" data-state={status.state}>
      <p className="font-semibold">{words.title}</p>
      {words.status && <p className="mt-1">{words.status}</p>}
      {words.rows.length > 0 && (
        <dl className="mt-2 space-y-1">
          {words.rows.map((row) => (
            <div key={row.label} className="flex justify-between gap-4">
              <dt className="shrink-0 opacity-80">{row.label}</dt>
              <dd className="text-right font-medium">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {status.creditNotes.length > 0 && (
        <p className="mt-2">
          {status.creditNotes.map((n, i) => (
            <span key={n.number}>
              {i > 0 && " · "}
              <a href={n.url} className="inline-flex min-h-11 items-center font-medium underline">
                {t("crf.creditNote", { number: n.number })}
              </a>
            </span>
          ))}
          {words.owed && <span className="block text-xs opacity-80">{t("crf.creditNoteNotRefund")}</span>}
        </p>
      )}
      {words.owed && <VenueContact t={t} venue={venue} contact={contact} code={code} className="mt-2 text-sm" />}
    </div>
  );
}

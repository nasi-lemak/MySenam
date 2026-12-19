"use client";

import type { T } from "@/lib/i18n";

/**
 * A venue's own words on how to pay it (`venues.payment_note`, migration 0615; docs/features/payments-and-credit.md#how-to-pay-the-venue),
 * where payment is at the counter: on the booking form, the confirmation and My Booking. Said as the venue's, with the money
 * going to the venue directly: the site never takes or holds it. Nothing where the venue said nothing.
 */
export function PaymentNote({ t, venue, note, className = "" }: { t: T; venue: string; note: string | null | undefined; className?: string }) {
  const text = note?.trim();
  if (!text) return null;
  return (
    <section aria-label={t("paynote.title", { venue })} className={`rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 ${className}`} data-testid="payment-note">
      <p className="font-semibold text-slate-800">{t("paynote.title", { venue })}</p>
      <p className="mt-0.5 whitespace-pre-line break-words">{text}</p>
      <p className="mt-1 text-slate-500">{t("paynote.direct", { venue })}</p>
    </section>
  );
}

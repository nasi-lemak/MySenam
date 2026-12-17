"use client";

import "@/lib/phrases/account";
import type { T } from "@/lib/i18n";
import { refundLines } from "@/lib/refund-text";
import { SeriesCancel } from "@/components/SeriesCancel";

/**
 * Cancelling a whole weekly booking from My Booking: the button, the form (components/SeriesCancel.tsx) and the notice
 * it ends with, in one module with the account phrases they say, so My Booking loads them only for an owned series.
 */
export function SeriesCancelControl({ t, seriesCode, phone, open, onOpen, onClose, onDone }: {
  t: T;
  seriesCode: string;
  phone: string;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onDone: (notice: string) => void;
}) {
  if (!open) {
    return (
      <button type="button" className="min-h-11 rounded-lg border border-red-300 px-3 text-sm font-semibold text-danger" onClick={onOpen}>
        {t("acct.cancelWholeSeries")}
      </button>
    );
  }
  return (
    <SeriesCancel
      key={seriesCode}
      t={t}
      seriesCode={seriesCode}
      phone={phone}
      onClose={onClose}
      onDone={(data) => {
        const lines = [
          t("acct.cancelledLower") + ": " + data.cancelled,
          ...refundLines(t, data.refunds as Parameters<typeof refundLines>[1]),
          ...(data.left ?? []).map((w) => t("series.leftOne", { date: w.date })),
        ];
        onDone(lines.join(" · "));
      }}
    />
  );
}

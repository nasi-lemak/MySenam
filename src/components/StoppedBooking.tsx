"use client";

import { useEffect, useRef } from "react";
import type { T } from "@/lib/i18n";
import type { StoppedLine } from "@/lib/booking-attempts";
import { localTimeOf, shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";
import "@/lib/phrases/venue";

/** What `POST /api/bookings` answers with `409` when a request with this key stopped after booking (lib/booking-attempts.ts). */
export interface StoppedAnswer {
  /** Fewer made than asked and left to a person; all made, the rest not known and left to a person; or still being finished by the app. */
  kind: "partial" | "unresolved" | "processing";
  bookings: StoppedLine[];
  /** How the request asked to pay: credit, a pass, a company account, or nothing now. */
  asked: "credit" | "pass" | "account" | null;
  /** Left to a person: the venue's managers and the platform's owners have been told. */
  escalated: boolean;
  timeZone: string | null;
  /** The dates it meant to book and did not. */
  missing: string[];
  of: number | null;
}

/** Whether an answer carries a stopped request's detail, as this component reads it. */
export function isStoppedAnswer(v: unknown): v is StoppedAnswer {
  const s = v as StoppedAnswer | null;
  return !!s && typeof s === "object" && Array.isArray(s.bookings) && (s.kind === "partial" || s.kind === "unresolved" || s.kind === "processing");
}

/** Whether it stands, in the customer's words: booked, held for payment online until a time (pay by then), or let go. */
function statusWords(t: T, b: StoppedLine, zone: string | null): string {
  if (b.status === "cancelled") return t("stp.status.cancelled");
  if (b.holdUntil) return t("stp.status.held", { time: localTimeOf(b.holdUntil, zone ?? undefined, t.locale) });
  return t("stp.status.confirmed");
}

/** Whether it is paid, and how; a payment started online and not confirmed (never pay again); credit or a pass not used. */
function paymentWords(t: T, b: StoppedLine, asked: StoppedAnswer["asked"]): string {
  switch (b.payment) {
    case "free":
      return t("stp.pay.free");
    case "account":
      return t("stp.pay.account");
    case "paid":
      return b.paidVia === "credit" ? t("stp.pay.paidCredit") : b.paidVia === "pass" ? t("stp.pay.paidPass") : b.paidVia === "online" ? t("stp.pay.paidOnline") : t("stp.pay.paid");
    default:
      if (b.paymentStarted) return t("stp.pay.startedOnline");
      if (asked === "credit") return t("stp.pay.creditNotUsed");
      if (asked === "pass") return t("stp.pay.passNotUsed");
      return t("stp.pay.unpaid");
  }
}

/**
 * A booking request that stopped after booking, said booking by booking (B150; docs/features/booking.md#a-request-that-stopped-after-booking):
 * which bookings are the customer's (the date, time and court, not a bare code), whether each stands and is paid (and how),
 * a payment started online and not confirmed (never to be paid again), the dates not booked, what happens next and whether
 * anything is needed of them, and not to book them again; with their booking's own link. Takes the focus, as an alert.
 */
export function StoppedBooking({ t, stopped, link }: { t: T; stopped: StoppedAnswer; link: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [stopped]);
  const made = stopped.bookings.length;
  const title = stopped.kind === "partial" ? t("stp.title.partial") : stopped.kind === "unresolved" ? t("stp.title.unresolved") : t("stp.title.processing");
  const intro = stopped.kind === "partial" ? t("stp.intro.partial", { made, of: stopped.of ?? made }) : t("stp.intro.yours");
  // Held unpaid: paid online by the time it says, or let go; that is the one thing a customer may need to do.
  const held = stopped.bookings.some((b) => b.status === "confirmed" && b.holdUntil && !b.paymentStarted);
  const told = stopped.kind !== "processing" && stopped.escalated;
  // Nothing to do, unless a booking is held for payment online; never "pay again" for a payment started and not confirmed.
  const next = held ? `${told ? `${t("stp.next.toldVenue")} ` : ""}${t("stp.next.payHeld")}` : told ? t("stp.next.escalated") : t("stp.next.processing");
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      data-testid="booking-stopped"
      data-kind={stopped.kind}
      className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 focus:outline-none"
    >
      <p className="font-semibold">{title}</p>
      <p className="mt-1">{intro}</p>
      <ul className="mt-2 space-y-2">
        {stopped.bookings.map((b) => (
          <li key={b.code} className="rounded-md bg-white/70 px-2 py-1.5" data-testid="booking-stopped-line">
            <span className="block font-medium">
              {shortDate(b.date, t.locale, true)} · {formatHour(b.startMin / 60, t.locale)} – {formatHour(b.endMin / 60, t.locale)} · {b.court}
            </span>
            <span className="block">
              {statusWords(t, b, stopped.timeZone)} · {paymentWords(t, b, stopped.asked)}
            </span>
            <span className="block font-mono text-xs text-amber-800">{t("stp.code", { code: b.code })}</span>
          </li>
        ))}
      </ul>
      {stopped.missing.length > 0 && (
        <p className="mt-2">{t("stp.missing", { dates: stopped.missing.map((d) => shortDate(d, t.locale, true)).join(", ") })}</p>
      )}
      <p className="mt-2">{next}</p>
      <p className="mt-2 font-semibold">{t("stp.noRebook")}</p>
      {link && (
        <p className="mt-2">
          <a href={link} className="inline-flex min-h-11 items-center font-medium underline">
            {t("stp.open")}
          </a>
        </p>
      )}
    </div>
  );
}

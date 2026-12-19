"use client";

import { money } from "@/lib/region";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import type { BookingTerms, YourStanding } from "@/lib/booking-terms";
import "@/lib/phrases/venue";

const KEY = (venueId: number) => `ms-terms-${venueId}`;

/** This browser's "don't show again", for a guest. Storage may be off: then it just shows. */
function readLocal(venueId: number): string | null {
  try {
    return window.localStorage.getItem(KEY(venueId));
  } catch {
    return null;
  }
}

function writeLocal(venueId: number, version: string) {
  try {
    window.localStorage.setItem(KEY(venueId), version);
  } catch {
    // Not remembered; it shows next time.
  }
}

type TermsAnswer = { terms: BookingTerms; dismissed: boolean | null; you: YourStanding | null } | null;

/**
 * The answers a page has had, by address, for the forms it opens one after another (B98): a venue's booking grid
 * opens a new form for each time picked, and booking does not change the venue's rules, so the second form takes the
 * first one's answer. Held by the page that opens the forms (`useTermsMemo`), so a new page, signed in since, asks again.
 */
export type TermsMemo = Map<string, Promise<TermsAnswer>>;

/** One memo for as long as the component holding it is shown. */
export function useTermsMemo(): TermsMemo {
  const [memo] = useState<TermsMemo>(() => new Map());
  return memo;
}

/**
 * "Before you book": the venue's cancellation, no-show and payment rules,
 * next to the button that commits to them (lib/booking-terms.ts). Can be put
 * away for this venue until its rules change; the customer's own strikes are
 * shown regardless. Given a `memo`, it asks only what the page has not asked already.
 */
export default function BookingTermsNotice({ venueId, sport, memo }: { venueId: number; sport?: string; memo?: TermsMemo }) {
  const t = useT();
  const [terms, setTerms] = useState<BookingTerms | null>(null);
  const [you, setYou] = useState<YourStanding | null>(null);
  const [open, setOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  const url = `/api/venues/${venueId}/terms${sport ? `?sport=${sport}` : ""}`;
  useEffect(() => {
    let asked = memo?.get(url);
    if (!asked) {
      asked = fetch(url, { cache: "no-store" }).then((r) => (r.ok ? (readJson(r) as Promise<TermsAnswer>) : null));
      // A failed or refused answer is not kept: the next form asks again.
      const kept = asked;
      memo?.set(url, kept);
      kept.then(
        (d) => {
          if (!d && memo?.get(url) === kept) memo.delete(url);
        },
        () => {
          if (memo?.get(url) === kept) memo.delete(url);
        }
      );
    }
    let live = true;
    void asked
      .then((d) => {
        if (!d || !live) return;
        setTerms(d.terms);
        setYou(d.you);
        setSignedIn(d.dismissed !== null);
        const dismissed = d.dismissed ?? readLocal(venueId) === d.terms.version;
        setOpen(!dismissed);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [url, venueId, memo]);

  if (!terms) return null;

  async function dismiss() {
    if (!terms) return;
    setOpen(false);
    writeLocal(venueId, terms.version);
    // Put away for the forms this page opens next, as it is for the account.
    const asked = memo?.get(url);
    if (asked && signedIn) memo?.set(url, asked.then((d) => (d ? { ...d, dismissed: true } : d)));
    if (signedIn)
      await fetch(`/api/venues/${venueId}/terms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: terms.version }),
      }).catch(() => undefined);
  }


  return (
    <div className="space-y-2 text-xs">
      {you && (
        <p
          role="alert"
          className={`rounded-lg px-3 py-2 font-medium ${you.out ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}
        >
          ⚠{" "}
          {you.out
            ? t(terms.struckOutPays ? "terms.struck" : "terms.struckCounter", { limit: you.limit })
            : t("terms.yours", { n: you.strikes, limit: you.limit })}
        </p>
      )}
      {open ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-amber-950">
          <p className="font-semibold">📋 {t("terms.title")}</p>
          <BookingTermsList terms={terms} />
          <button type="button" onClick={dismiss} className="mt-1.5 inline-flex min-h-6 pointer-coarse:min-h-11 items-center font-medium text-amber-900 underline">
            {t("terms.dismiss")}
          </button>
          <span className="text-amber-800"> · {t("terms.dismissNote")}</span>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="font-medium text-slate-500 underline">
          📋 {t("terms.reopen")}
        </button>
      )}
    </div>
  );
}

/** The exact supplied terms, without another fetch or dismissal. Also used
 * by recruitment checkout, where accepting a specific version is required. */
export function BookingTermsList({ terms }: { terms: BookingTerms }) {
  const t = useT();
  const lines = [
    terms.cutoffHours > 0 ? t.plural("mine.freeCancel", terms.cutoffHours) : t("terms.untilStart"),
    ...(terms.cutoffHours > 0
      ? [terms.lateKeep !== null ? t("terms.lateKeep", { pct: terms.lateKeep }) : terms.giveBack ? t("q8a.terms.giveBack") : t("terms.lateCall")]
      : []),
    ...(terms.maxCustomerChanges !== undefined ? [terms.maxCustomerChanges === 0 ? t("terms.rescheduleStaff") : t("terms.rescheduleLimit", { n: terms.maxCustomerChanges })] : []),
    ...(terms.maxPostponementDays !== undefined && terms.maxCustomerChanges !== 0 ? [t("terms.rescheduleHorizon", { n: terms.maxPostponementDays })] : []),
    ...(terms.rescheduleCutoffHours !== undefined && terms.maxCustomerChanges !== 0 ? [t("terms.rescheduleNotice", { n: terms.rescheduleCutoffHours })] : []),
    ...(terms.rescheduleKeepPromoWindow && terms.maxCustomerChanges !== 0 ? [t("terms.reschedulePromoWindow")] : []),
    ...(terms.rescheduleFeeCents && terms.maxCustomerChanges !== 0 ? [t("terms.rescheduleFee", { amount: money(terms.rescheduleFeeCents / 100), n: terms.rescheduleFreeChanges ?? 0 })] : []),
    t("terms.noShow"),
    ...(terms.strikeLimit !== null
      ? [t(terms.struckOutPays ? "terms.strikes" : "terms.strikesCounter", { n: terms.strikeLimit, days: terms.strikeDays })]
      : []),
    ...(terms.holdMinutes !== null ? [t("terms.hold", { m: terms.holdMinutes })] : []),
    ...(terms.holdMinutes !== null && terms.depositPercent ? [t("terms.deposit", { pct: terms.depositPercent })] : []),
    ...(terms.refundsAsCredit ? [t("terms.creditRefund")] : []),
  ];

  return <ul className="mt-1 list-disc space-y-0.5 pl-4">{lines.map(line => <li key={line}>{line}</li>)}</ul>;
}

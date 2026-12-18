"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/Language";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { BookingTermsList } from "@/components/BookingTermsNotice";
import { recruitmentMinutesLeft, useRecruitmentClock } from "@/components/useRecruitmentClock";
import type { OwnerRecruitmentView } from "@/lib/group-plan-recruitment-view";
import type { Phrase } from "@/lib/i18n";
import { money, shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";
import { readJson } from "@/lib/read-response";
import "@/lib/phrases/account";
import "@/lib/phrases/venue";

const statePhrase = {
  pending: "recruit.pending", held: "recruit.held", expired: "recruit.expired",
  withdrawn: "recruit.withdrawn", declined: "recruit.declined",
  released: "recruit.released", invalidated: "recruit.invalidated", converted: "recruit.converted",
} as const satisfies Record<NonNullable<OwnerRecruitmentView["request"]>["state"], Phrase>;

/** Only the server decides eligibility, expiry, price, or a successful
 * conversion. Neither a request nor an approved grant confirms a booking. */
export function recruitmentBlocksOrdinaryBooking(view: OwnerRecruitmentView | null): boolean {
  return view?.request?.state === "pending" || view?.request?.state === "held" ||
    (view?.request?.state === "converted" && (view.bookingState === "awaitingPayment" || view.bookingState === "standing"));
}

function failurePhrase(status: number, reason: unknown): Phrase {
  if (status === 429) return "recruit.rate";
  if (status === 401 || status === 403 || status === 404) return "recruit.unavailable";
  if (reason === "priceChanged" || reason === "termsChanged") return "recruit.changedQuote";
  if (reason === "accountPending" || reason === "accountLimit" || reason === "cooldown") return "recruit.accountLimit";
  if (reason === "queueFull" || reason === "venueLimit") return "recruit.venueLimit";
  if (reason === "bookingRefused") return "recruit.bookingRefused";
  return "recruit.actionError";
}

type Props = {
  planId: string;
  view: OwnerRecruitmentView;
  disabled?: boolean;
  showTitle?: boolean;
  onView: (view: OwnerRecruitmentView) => void;
  /** Prevent the parent from offering a conflicting booking while an
   * operation may have committed but its response is not yet reconciled. */
  onLock: (locked: boolean) => void;
};

export function RecruitmentOwnerPanel({ planId, view, disabled, showTitle = true, onView, onLock }: Props) {
  const t = useT();
  const router = useRouter();
  const [dialog, ask] = useConfirm();
  const now = useRecruitmentClock();
  const [minutesChoice, setMinutesChoice] = useState<{ generation: number; minutes: number } | null>(null);
  const [accepted, setAccepted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<Phrase | null>(null);
  const [inaccessible, setInaccessible] = useState(false);
  const active = useRef(true);
  const running = useRef(false);
  const confirming = useRef(false);
  const { request, candidate, checkout, bookingCode, bookingState } = view;
  const live = request?.state === "pending" || request?.state === "held";
  const deadline = request?.state === "pending" ? request.requestExpiresAtMs : request?.state === "held" ? request.grantExpiresAtMs : null;
  const remaining = recruitmentMinutesLeft(deadline, now);
  const quoteKey = request && checkout ? `${request.requestId}:${checkout.terms.version}:${checkout.totalCents}` : null;
  const endpoint = `/api/plans/${planId}/recruitment`;

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; onLock(false); };
  }, [onLock]);

  const read = useCallback(async () => {
    const response = await fetch(endpoint, { cache: "no-store" });
    const data = await readJson(response);
    if (!active.current) return false;
    if (!response.ok) {
      if ([401, 403, 404].includes(response.status)) setInaccessible(true);
      return false;
    }
    if (!data || typeof data.used !== "boolean" || !("request" in data) || !("checkout" in data)) return false;
    onView(data as OwnerRecruitmentView);
    if (data.bookingState === "standing" && bookingState !== "standing") router.refresh();
    setInaccessible(false);
    setUncertain(false);
    onLock(false);
    return true;
  }, [endpoint, onView, onLock, bookingState, router]);

  const refresh = useCallback(async (silent = false) => {
    if (running.current || confirming.current || !active.current) return;
    running.current = true;
    setBusy(true);
    if (!silent) setError(null);
    try {
      if (!(await read()) && active.current && !silent) setError("recruit.refreshError");
    } catch {
      if (active.current) setError("recruit.refreshError");
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }, [read]);

  // Approval may arrive while this page is open. No writes or background
  // reads in hidden tabs; one read at a time, far below the read allowance.
  useEffect(() => {
    if ((!live && bookingState !== "awaitingPayment") || inaccessible) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh(true);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [live, bookingState, inaccessible, refresh]);

  async function mutate(body: Record<string, unknown>) {
    if (running.current || disabled || inaccessible || uncertain) return;
    running.current = true;
    setBusy(true);
    onLock(true);
    setError(null);
    setAccepted(null);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await readJson(res);
      if (!active.current) return;
      if (!res.ok || result?.ok !== true) {
        setError(failurePhrase(res.status, result?.reason));
        // A changed price/terms needs fresh consent; never silently retry.
        if (!(await read()) && active.current) { setUncertain(true); onLock(true); }
        return;
      }
      if (body.action === "checkout" && typeof result.code === "string" && result.code) {
        // Conversion only creates the ordinary payment hold. No money is
        // captured by this action and no booking is announced to the group.
        setUncertain(true);
        router.push(`/my-booking?code=${encodeURIComponent(result.code)}`);
        return;
      }
      if (!(await read()) && active.current) {
        setUncertain(true);
        setError("recruit.refreshError");
      }
    } catch {
      if (active.current) { setUncertain(true); setError("recruit.refreshError"); }
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }

  // Existing ordinary booking actions remain available when no current
  // recruitment candidate or request exists. The parent guards the owner.
  if (!request && !candidate && !uncertain && !inaccessible) return null;
  const blocked = !!disabled || busy || uncertain || inaccessible;
  const minutes = candidate && minutesChoice && minutesChoice.generation === candidate.generation
    ? Math.min(minutesChoice.minutes, candidate.maximumMinutes)
    : Math.min(30, candidate?.maximumMinutes ?? 15);
  const choices = candidate ? [...new Set([...Array.from({ length: Math.floor(candidate.maximumMinutes / 15) }, (_, i) => (i + 1) * 15), candidate.maximumMinutes])] : [];
  const range = (date: string, start: number, end: number) => `${shortDate(date, t.locale, true)} · ${formatHour(start / 60, t.locale)} – ${formatHour(end / 60, t.locale)}`;

  async function withdraw() {
    if (!request || blocked || confirming.current) return;
    const held = request.state === "held";
    confirming.current = true;
    const confirmed = await ask({ title: t(held ? "recruit.release" : "recruit.withdraw"),
      body: t(held ? "recruit.releaseConfirm" : "recruit.withdrawConfirm"),
      confirmLabel: t(held ? "recruit.release" : "recruit.withdraw"), cancelLabel: t("dlg.notNow"), tone: "danger" });
    confirming.current = false;
    if (confirmed && active.current) await mutate({ action: "withdraw", requestId: request.requestId });
  }

  return <div data-testid="recruitment-owner" className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
    {dialog}
    {showTitle && <h3 className="font-semibold">{t("recruit.title")}</h3>}
    {view.acceptingNewRequests === false && !inaccessible && <p className="text-sm text-amber-800" role="status">{t("recruit.admissionsPaused")}</p>}
    {request && !inaccessible && <>
      <p className="text-sm font-medium" role="status">{t(statePhrase[request.state])}</p>
      {(live || request.state === "converted") && <div className="text-sm">
        <p className="font-medium">{request.venueName} · {request.courtName}</p>
        <p>{range(request.date, request.startMin, request.endMin)}</p>
      </div>}
      {live && remaining !== null && <p className="text-sm font-medium text-amber-800">{t(remaining === 0 ? "recruit.deadlinePassed" : "recruit.minutesLeft", { n: remaining })}</p>}
      {request.state === "pending" && <p className="text-sm text-slate-600">{t("recruit.pendingExplain")}</p>}
      {request.state === "held" && <>
        <p className="text-sm text-slate-600">{t("recruit.heldExplain")}</p>
        {checkout && quoteKey && <>
          <p className="text-lg font-semibold">{t("recruit.total", { amount: money(checkout.totalCents / 100) })}</p>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
            <p className="font-medium">{t("terms.title")}</p>
            <BookingTermsList terms={checkout.terms} />
          </div>
          <label className="flex min-h-11 items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 accent-brand-600" checked={accepted === quoteKey} disabled={blocked || remaining === 0}
              onChange={e => setAccepted(e.target.checked ? quoteKey : null)} />
            {t("recruit.accept")}
          </label>
          <Button variant="commit" size="lg" disabled={blocked || remaining === 0 || accepted !== quoteKey}
            onClick={() => void mutate({ action: "checkout", requestId: request.requestId, expectedTotalCents: checkout.totalCents, expectedTermsVersion: checkout.terms.version, acceptTerms: true })}>
            {t("recruit.continuePay")}
          </Button>
        </>}
        {!checkout && <p className="text-sm text-amber-800">{t("recruit.quoteUnavailable")}</p>}
      </>}
      {request.state === "converted" && bookingCode && <ButtonLink variant="secondary" size="lg" href={`/my-booking?code=${encodeURIComponent(bookingCode)}`}>
        {t(bookingState === "awaitingPayment" ? "recruit.continuePay" : "recruit.openBooking")}
      </ButtonLink>}
      {request.state === "converted" && bookingState === "ended" && <p className="text-sm text-slate-600">{t("recruit.endedBooking")}</p>}
      {live && <Button variant="secondary" disabled={blocked} onClick={() => void withdraw()}>{t(request.state === "held" ? "recruit.release" : "recruit.withdraw")}</Button>}
    </>}
    {candidate && !live && !inaccessible && <>
      <p className="text-sm text-slate-600">{t("recruit.offer")}</p>
      <p className="text-sm text-slate-600">{t("recruit.noticeExplain")}</p>
      <p className="text-sm">{range(candidate.date, candidate.startMin, candidate.endMin)}</p>
      <label className="block text-sm font-medium">
        {t("recruit.duration")}
        <select className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2"
          value={minutes} disabled={blocked} onChange={e => setMinutesChoice({ generation: candidate.generation, minutes: Number(e.target.value) })}>
          {choices.map(m => <option key={m} value={m}>{t("recruit.durationOption", { n: m })}</option>)}
        </select>
      </label>
      <Button variant="secondary" disabled={blocked} onClick={() => {
        void mutate({ action: "request", generation: candidate.generation, revision: candidate.revision, venueId: candidate.venueId,
          courtId: candidate.courtId, date: candidate.date, startMin: candidate.startMin, endMin: candidate.endMin, minutes });
      }}>{t("recruit.ask")}</Button>
    </>}
    {(request || uncertain || inaccessible) && <Button variant="quiet" disabled={busy || disabled} onClick={() => void refresh()}>{t("recruit.refresh")}</Button>}
    {error && <p role="alert" className="text-sm text-red-700">{t(error)}</p>}
  </div>;
}

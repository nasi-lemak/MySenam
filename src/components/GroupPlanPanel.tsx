"use client";

import Link from "next/link";
import { readJson } from "@/lib/read-response";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { GroupPlanView } from "@/lib/group-plans";
import type { CourtProposalView } from "@/lib/group-plan-court";
import type { GroupPlanPaymentShareView } from "@/lib/group-plan-payment-share";
import type { SearchResult } from "@/lib/store";
import { useT } from "@/components/Language";
import { sportLabel } from "@/lib/i18n";
import { money, shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";

export function GroupPlanPanel({ plan, proposal, paymentShare = { published: false, canEnable: false, canDisable: false } }: { plan: GroupPlanView; proposal: CourtProposalView | null; paymentShare?: GroupPlanPaymentShareView }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState("");
  const [checking, setChecking] = useState(false);
  const [prices, setPrices] = useState<Record<string, number | null>>({});

  const [courtOptions, setCourtOptions] = useState<SearchResult[] | null>(null);
  const [loadingCourts, setLoadingCourts] = useState(false);
  const selectedDate = plan.selected === null ? null : plan.options[plan.selected];

  const linked = plan.linked || (proposal !== null && proposal.state !== "proposed");
  const [linkingError, setLinkingError] = useState(false);

  const [recoverError, setRecoverError] = useState(false);
  const [paymentShareError, setPaymentShareError] = useState(false);

  async function changePaymentShare(enabled: boolean) {
    setBusy(true);
    setPaymentShareError(false);
    try {
      const res = await fetch(`/api/plans/${plan.id}/payment-share`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, revision: plan.revision }),
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setPaymentShareError(true);
    } finally {
      setBusy(false);
    }
  }

  const [newDates, setNewDates] = useState(["", "", ""]);
  const freshDates = newDates.filter(Boolean);

  async function restart(option: number | string[]) {
    if (!window.confirm(t("poll.restartConfirm"))) return;
    setBusy(true);
    setRecoverError(false);
    try {
      const response = await fetch(`/api/plans/${plan.id}/recover`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(Array.isArray(option) ? { dates: option } : { option }), revision: plan.revision }),
      });
      if (!response.ok) throw new Error();
      router.refresh();
    } catch {
      setRecoverError(true);
    } finally {
      setBusy(false);
    }
  }

  async function shareBooking() {
    setBusy(true);
    setLinkingError(false);
    try {
      const response = await fetch(`/api/plans/${plan.id}/booking`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: plan.revision }),
      });
      if (!response.ok) throw new Error();
      setCourtOptions(null);
      router.refresh();
    } catch {
      setLinkingError(true);
    } finally {
      setBusy(false);
    }
  }

  async function loadCourts() {
    if (linked || !selectedDate || selectedDate.past) return;
    setLoadingCourts(true);
    setCourtOptions(null);
    setError(false);
    try {
      const query = new URL(selectedDate.path, window.location.origin).searchParams;
      query.set("sort", "cheapest");
      const response = await fetch(`/api/search?${query}`, { cache: "no-store" });
      const data = await readJson(response);
      if (!response.ok || !Array.isArray(data.results)) throw new Error();
      setCourtOptions((data.results as SearchResult[]).filter(r =>
        r.venue.access === "public" && r.court.capacity === 1 && !r.needs && !r.games &&
        !r.laneOnArrival && r.endMin - r.startMin === plan.choices.minutes).slice(0, 8));
    } catch {
      setError(true);
    } finally {
      setLoadingCourts(false);
    }
  }

  async function chooseCourt(result: SearchResult) {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(`/api/plans/${plan.id}/court`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId: result.venue.id, courtId: result.court.id, startMin: result.startMin, revision: plan.revision }),
      });
      if (!response.ok) throw new Error();
      setCourtOptions(null);
      router.refresh();
    } catch {
      setCourtOptions(null);
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function compare() {
    setChecking(true);
    try {
      const estimates = await Promise.all(plan.options.filter(o => !o.past).map(async option => {
        try {
          const query = new URL(option.path, window.location.origin).searchParams;
          query.set("sort", "cheapest");
          const response = await fetch(`/api/search?${query}`, { cache: "no-store" });
          const data = await readJson(response);
          if (!response.ok || !Array.isArray(data.results)) return [option.date, null] as const;
          const totals = data.results
            .map((result: { totalPrice?: unknown }) => result.totalPrice)
            .filter((price: unknown): price is number => typeof price === "number" && Number.isFinite(price) && price >= 0);
          return [option.date, totals.length ? Math.min(...totals) : null] as const;
        } catch {
          return [option.date, null] as const;
        }
      }));
      setPrices(Object.fromEntries(estimates));
    } finally {
      setChecking(false);
    }
  }

  async function change(option: number | null, finalise = false) {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/plans/${plan.id}`, {
        method: finalise || option === null ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ option, revision: plan.revision }),
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const { choices } = plan;
  return (
    <section className="mx-auto max-w-2xl space-y-4 py-4">
      <h1 className="text-2xl font-bold">{t("poll.title", { sport: sportLabel(t, choices.sport) })}</h1>
      <p className="text-sm text-slate-700">
        {[choices.area, `${formatHour(choices.fromHour, t.locale)} – ${formatHour(choices.toHour, t.locale)}`, t("poll.players", { n: choices.people })].filter(Boolean).join(" · ")}
      </p>
      <p className="text-sm text-slate-600">{t(linked ? "poll.bookingShared" : plan.selected !== null ? "poll.finalised" : plan.closed ? "poll.closed" : "poll.explain")}</p>
      {plan.revision > 0 && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t(linked && proposal?.state === "confirmed" ? "poll.replacementConfirmed" : "poll.replacementPending")}</p>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {plan.options.map((option, index) => (
          <li key={option.date} className={`space-y-2 rounded-xl border bg-white p-4 ${plan.selected === index ? "border-brand-600" : "border-slate-200"}`}>
            <h2 className="font-semibold">{shortDate(option.date, t.locale, true)}</h2>
            <p className="text-sm text-slate-600">{t(plan.revision > plan.pollRevision ? "poll.originalVotes" : "poll.votes", { n: option.votes })}</p>
            {plan.selected === index && <p className="text-sm font-semibold text-brand-700">{t("poll.selected")}</p>}
            {!option.past && option.date in prices && (
              <p className="text-sm text-slate-700">
                {prices[option.date] === null ? t("poll.noQuote") : t("poll.price", { price: money(prices[option.date]!) })}
              </p>
            )}
            {!plan.closed && !option.past && (
              <button type="button" aria-pressed={plan.voted === index} disabled={busy || plan.voted === index}
                onClick={() => void change(index)} className="mr-3 min-h-11 rounded-lg border border-brand-600 px-3 text-sm font-medium text-brand-700 disabled:opacity-60">
                {t(plan.voted === index ? "poll.voted" : "poll.vote")}
              </button>
            )}
            {!linked && !option.past && <Link className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline" href={option.path}>{t(plan.owner && plan.selected === index ? "poll.findCourt" : "poll.check")}</Link>}
            {plan.owner && !plan.closed && !option.past && (
              <button type="button" className="block min-h-11 text-sm font-medium text-brand-700 underline disabled:opacity-60" disabled={busy} onClick={() => void change(index, true)}>{t("poll.finalise")}</button>
            )}
          </li>
        ))}
      </ul>
      {selectedDate && (
        <section aria-label={t("poll.courtProposal")} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold">{t(linked ? "poll.sharedBooking" : "poll.courtProposal")}</h2>
          {proposal && (
            <div className="space-y-1">
              <p className="font-medium">{proposal.venueName} · {proposal.courtName}</p>
              <p className="text-sm">{shortDate(selectedDate.date, t.locale, true)} · {formatHour(proposal.startMin / 60, t.locale)} – {formatHour(proposal.endMin / 60, t.locale)}</p>
              {!linked && plan.owner && proposal.path && <Link className="inline-flex min-h-11 items-center font-medium text-brand-700 underline" href={proposal.path}>{t("poll.reviewBooking")}</Link>}
            </div>
          )}
          {linked ? (
            <div className="space-y-2">
              <p role="status" className="font-medium text-sm">
                {t(proposal?.state === "confirmed" ? "poll.bookingConfirmed" : "poll.bookingUnavailable")}
              </p>
              {proposal?.calendarAvailable && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <a href={`/api/plans/${plan.id}/calendar?format=ics`} className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{t("poll.calendarDownload")}</a>
                  <a href={`/api/plans/${plan.id}/calendar?format=google`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{t("poll.googleCalendar")}</a>
                </div>
              )}
              {proposal?.calendarAvailable && <p className="text-sm text-slate-600">{t("poll.calendarSnapshot")}</p>}
              {proposal?.gameAvailable && (
                <a href={`/api/plans/${plan.id}/game`} className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{t("poll.openGame")}</a>
              )}
              {plan.owner && proposal?.calendarAvailable && !proposal.gameAvailable && (
                <a href={`/api/plans/${plan.id}/host`} className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{t("poll.hostGame")}</a>
              )}
              {plan.owner && (proposal?.calendarAvailable ? (
                <div className="space-y-1">
                  <a href={`/api/plans/${plan.id}/payment`} className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{t("poll.manageShares")}</a>
                  <p className="text-sm text-slate-600">{t("poll.sharesExplain")}</p>
                </div>
              ) : <Link href="/my-booking" className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{t("poll.manageBooking")}</Link>)}
              {paymentShare.published && proposal?.calendarAvailable && (
                <div className="space-y-1 rounded-lg border border-slate-200 p-3">
                  <a href={`/api/plans/${plan.id}/payment-share`} className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{t("poll.sharePaymentOpen")}</a>
                  <p className="text-sm text-slate-600">{t("poll.sharePaymentFriend")}</p>
                </div>
              )}
              {plan.owner && (proposal?.calendarAvailable || paymentShare.canDisable) && (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  {paymentShare.canEnable || paymentShare.canDisable ? (
                    <>
                      <p className="text-sm text-slate-600">{t("poll.sharePaymentExplain")}</p>
                      <div className="flex flex-wrap gap-3">
                        {paymentShare.canEnable && <button type="button" disabled={busy} onClick={() => void changePaymentShare(true)} className="min-h-11 rounded-lg border border-brand-600 px-3 font-medium text-brand-700 disabled:opacity-60">{t("poll.publishPayment")}</button>}
                        {paymentShare.canDisable && <button type="button" disabled={busy} onClick={() => void changePaymentShare(false)} className="min-h-11 text-sm font-medium text-brand-700 underline disabled:opacity-60">{t("poll.unpublishPayment")}</button>}
                      </div>
                    </>
                  ) : <p className="text-sm text-slate-600">{t("poll.sharePaymentSetup")}</p>}
                  {paymentShareError && <p role="alert" className="text-sm text-red-700">{t("poll.sharePaymentError")}</p>}
                </div>
              )}
              {plan.owner && proposal?.state !== "confirmed" && (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  <h3 className="font-semibold">{t("poll.recover")}</h3>
                  <p className="text-sm text-slate-600">{t("poll.recoverExplain")}</p>
                  {plan.options.map((o, index) => !o.past && (
                    <button key={o.date} type="button" disabled={busy} onClick={() => void restart(index)} className="flex min-h-11 items-center font-medium text-brand-700 underline disabled:opacity-60">
                      {t("poll.restartDate", { date: shortDate(o.date, t.locale, true) })}
                    </button>
                  ))}
                  {recoverError && <p role="alert" className="text-sm text-red-700">{t("poll.restartError")}</p>}
                  <form className="space-y-2 border-t border-slate-200 pt-3" onSubmit={e => {
                    e.preventDefault();
                    if (freshDates.length >= 2 && new Set(freshDates).size === freshDates.length) void restart(freshDates);
                  }}>
                    <h4 className="font-semibold">{t("poll.freshTitle")}</h4>
                    <p className="text-sm text-slate-600">{t("poll.freshExplain")}</p>
                    {newDates.map((date, index) => (
                      <label key={index} className="block text-sm">
                        {t(index === 2 ? "poll.freshOptionalDate" : "poll.freshDate", { n: index + 1 })}
                        <input type="date" required={index < 2} value={date} disabled={busy}
                          onChange={e => setNewDates(previous => previous.map((value, i) => i === index ? e.target.value : value))}
                          className="block min-h-11 w-full rounded-lg border border-slate-300 px-3" />
                      </label>
                    ))}
                    <button type="submit" disabled={busy || !newDates[0] || !newDates[1] || new Set(freshDates).size !== freshDates.length}
                      className="min-h-11 rounded-lg bg-brand-600 px-4 font-medium text-white disabled:opacity-60">{t("poll.freshStart")}</button>
                  </form>
                </div>
              )}
            </div>
          ) : (
            <>
              <p className="text-sm text-slate-600">{t("poll.proposalWarning")}</p>
              {plan.owner && proposal?.path && (
                <div className="space-y-1">
                  <button type="button" disabled={busy || loadingCourts} onClick={() => void shareBooking()} className="min-h-11 font-medium text-brand-700 underline disabled:opacity-60">
                    {t("poll.shareBooking")}
                  </button>
                  <p className="text-sm text-slate-600">{t("poll.shareBookingExplain")}</p>
                  {linkingError && <p role="alert" className="text-sm text-red-700">{t("poll.shareBookingError")}</p>}
                </div>
              )}
            </>
          )}
          {!linked && plan.owner && !selectedDate.past && (
            <button type="button" disabled={loadingCourts || busy} onClick={() => void loadCourts()} className="min-h-11 font-medium text-brand-700 underline disabled:opacity-60">
              {t(loadingCourts ? "poll.loadingCourts" : "poll.showCourts")}
            </button>
          )}
          {!linked && courtOptions?.length === 0 && <p role="status" className="text-sm">{t("poll.noCourtOptions")}</p>}
          {!linked && courtOptions && courtOptions.length > 0 && (
            <ul className="space-y-2">
              {courtOptions.map(r => (
                <li key={`${r.venue.id}:${r.court.id}:${r.startMin}`} className="rounded-lg border border-slate-200 p-3">
                  <p className="font-medium">{r.venue.name} · {r.court.name}</p>
                  <p className="text-sm">{formatHour(r.startHour, t.locale)} – {formatHour(r.endHour, t.locale)} · {money(r.totalPrice)}</p>
                  <button type="button" disabled={busy || loadingCourts} onClick={() => void chooseCourt(r)} className="min-h-11 text-sm font-medium text-brand-700 underline disabled:opacity-60">{t("poll.chooseCourt")}</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <div className="flex flex-wrap gap-4 text-sm font-medium">
        {!linked && plan.options.some(option => !option.past) && (
          <button type="button" className="min-h-11 text-brand-700 underline" disabled={checking} onClick={() => void compare()}>
            {t(checking ? "poll.checkingPrices" : "poll.checkPrices")}
          </button>
        )}
        <button type="button" className="min-h-11 text-brand-700 underline" onClick={async () => {
          const url = window.location.origin + `/plan/${plan.id}`;
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          } catch {
            setManualLink(url);
          }
        }}>{t("plan.copy")}</button>
        {plan.owner && !plan.closed && <button type="button" className="min-h-11 text-brand-700 underline" disabled={busy} onClick={() => void change(null)}>{t("poll.close")}</button>}
      </div>
      {manualLink && <input aria-label={t("plan.link")} className="w-full rounded-md border border-slate-300 p-2 text-sm" readOnly value={manualLink} onFocus={e => e.target.select()} />}
      {copied && <p role="status" className="text-sm text-slate-600">{t("plan.copied")}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{t("poll.error")}</p>}
    </section>
  );
}

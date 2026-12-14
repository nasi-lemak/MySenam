"use client";

import Link from "next/link";
import { readJson } from "@/lib/read-response";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import type { GroupPlanView } from "@/lib/group-plans";
import type { CourtProposalView } from "@/lib/group-plan-court";
import type { GroupPlanPaymentShareView } from "@/lib/group-plan-payment-share";
import type { SearchResult } from "@/lib/store";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { sportLabel } from "@/lib/i18n";
import { money, shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";

const linkClass = "inline-flex min-h-11 items-center font-medium text-brand-700 underline disabled:opacity-60";
const noSubscription = () => () => {};

/**
 * One shared plan, one link (docs/features/group-planning.md): what everybody with the link sees first (the dates and
 * votes, then the court and whether it is booked), and below it what only the organiser can do. Nothing here books or
 * pays: the court is booked in the ordinary booking flow, and shares are paid on the booking's own split page.
 */
export function GroupPlanPanel({ plan, proposal, paymentShare = { published: false, canEnable: false, canDisable: false } }: { plan: GroupPlanView; proposal: CourtProposalView | null; paymentShare?: GroupPlanPaymentShareView }) {
  const t = useT();
  const router = useRouter();
  const [confirmDialog, ask] = useConfirm();
  // The page's own address, read in the browser only, so the server's and the browser's first render agree.
  const origin = useSyncExternalStore(noSubscription, () => window.location.origin, () => "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState("");
  const [checking, setChecking] = useState(false);
  const [prices, setPrices] = useState<Record<string, number | null>>({});
  const [courtOptions, setCourtOptions] = useState<SearchResult[] | null>(null);
  const [loadingCourts, setLoadingCourts] = useState(false);
  const [linkingError, setLinkingError] = useState(false);
  const [recoverError, setRecoverError] = useState(false);
  const [paymentShareError, setPaymentShareError] = useState(false);
  const [newDates, setNewDates] = useState(["", "", ""]);

  const selectedDate = plan.selected === null ? null : plan.options[plan.selected];
  const linked = plan.linked || (proposal !== null && proposal.state !== "proposed");
  const confirmed = linked && proposal?.state === "confirmed";
  const freshDates = newDates.filter(Boolean);
  const { choices } = plan;
  const sport = sportLabel(t, choices.sport);
  const planUrl = `${origin}/plan/${plan.id}`;

  /** Every change is one request, then a fresh server render: the page never shows a state the server has not got. */
  async function send(url: string, method: string, body: unknown, onError: (failed: boolean) => void): Promise<boolean> {
    setBusy(true);
    onError(false);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error();
      router.refresh();
      return true;
    } catch {
      onError(true);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const vote = (option: number) => send(`/api/plans/${plan.id}`, "POST", { option, revision: plan.revision }, setError);
  const pickDate = (option: number) => send(`/api/plans/${plan.id}`, "PATCH", { option, revision: plan.revision }, setError);
  const changePaymentShare = (enabled: boolean) => send(`/api/plans/${plan.id}/payment-share`, "POST", { enabled, revision: plan.revision }, setPaymentShareError);
  async function shareBooking() {
    if (await send(`/api/plans/${plan.id}/booking`, "POST", { revision: plan.revision }, setLinkingError)) setCourtOptions(null);
  }

  async function restart(option: number | string[]) {
    if (!(await ask({ title: t("poll.restartTitle"), body: t("poll.restartConfirm"), confirmLabel: t("poll.restartGo"), cancelLabel: t("dlg.notNow") }))) return;
    await send(`/api/plans/${plan.id}/recover`, "POST", { ...(Array.isArray(option) ? { dates: option } : { option }), revision: plan.revision }, setRecoverError);
  }

  async function chooseCourt(result: SearchResult) {
    await send(`/api/plans/${plan.id}/court`, "POST", { venueId: result.venue.id, courtId: result.court.id, startMin: result.startMin, revision: plan.revision }, setError);
    setCourtOptions(null);
  }

  async function search(path: string): Promise<SearchResult[]> {
    const query = new URL(path, window.location.origin).searchParams;
    query.set("sort", "cheapest");
    const response = await fetch(`/api/search?${query}`, { cache: "no-store" });
    const data = await readJson(response);
    if (!response.ok || !Array.isArray(data.results)) throw new Error();
    return data.results as SearchResult[];
  }

  async function loadCourts() {
    if (linked || !selectedDate || selectedDate.past) return;
    setLoadingCourts(true);
    setCourtOptions(null);
    setError(false);
    try {
      // The kinds the server takes as a proposal (lib/group-plan-court.ts): a public, whole, timed court.
      setCourtOptions((await search(selectedDate.path)).filter(r =>
        r.venue.access === "public" && r.court.capacity === 1 && !r.needs && !r.games &&
        !r.laneOnArrival && r.endMin - r.startMin === choices.minutes).slice(0, 8));
    } catch {
      setError(true);
    } finally {
      setLoadingCourts(false);
    }
  }

  async function compare() {
    setChecking(true);
    try {
      const estimates = await Promise.all(plan.options.filter(o => !o.past).map(async option => {
        try {
          const totals = (await search(option.path)).map(r => r.totalPrice).filter(p => typeof p === "number" && Number.isFinite(p) && p >= 0);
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

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(planUrl);
      setCopied(true);
    } catch {
      setManualLink(planUrl);
    }
  }

  const status = confirmed ? "poll.statusBooked" : linked ? "poll.bookingUnavailable" : plan.selected !== null
    ? (proposal ? "poll.statusProposed" : "poll.finalised") : plan.closed ? "poll.closed" : "poll.explain";

  return (
    <section className="mx-auto max-w-2xl space-y-4 py-4">
      {confirmDialog}
      <h1 className="text-2xl font-bold">{t("poll.title", { sport })}</h1>
      <p className="text-sm text-slate-700">
        {[choices.area, `${formatHour(choices.fromHour, t.locale)} – ${formatHour(choices.toHour, t.locale)}`, t("poll.players", { n: choices.people })].filter(Boolean).join(" · ")}
      </p>
      <p role="status" className="text-sm text-slate-700">{t(status)}</p>
      {plan.revision > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t(confirmed ? "poll.replacementConfirmed" : "poll.replacementPending")}</p>
      )}

      <ul className="grid gap-2 sm:grid-cols-2">
        {plan.options.map((option, index) => (
          <li key={option.date} className={`space-y-1 rounded-xl border bg-white p-4 ${plan.selected === index ? "border-brand-600" : "border-slate-200"}`}>
            <h2 className="font-semibold">{shortDate(option.date, t.locale, true)}</h2>
            <p className="text-sm text-slate-600">{t(plan.revision > plan.pollRevision ? "poll.originalVotes" : "poll.votes", { n: option.votes })}</p>
            {plan.selected === index && <p className="text-sm font-semibold text-brand-700">{t("poll.selected")}</p>}
            {option.past && <p className="text-sm text-slate-500">{t("poll.past")}</p>}
            {!option.past && option.date in prices && (
              <p className="text-sm text-slate-700">{prices[option.date] === null ? t("poll.noQuote") : t("poll.price", { price: money(prices[option.date]!) })}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-4">
              {!plan.closed && !option.past && (
                <button type="button" aria-pressed={plan.voted === index} disabled={busy || plan.voted === index} onClick={() => void vote(index)}
                  className="min-h-11 rounded-lg border border-brand-600 px-3 text-sm font-medium text-brand-700 disabled:opacity-60">
                  {t(plan.voted === index ? "poll.voted" : "poll.vote")}
                </button>
              )}
              {!linked && !option.past && <Link className={`${linkClass} text-sm`} href={option.path}>{t("poll.check")}</Link>}
            </div>
            {plan.owner && plan.selected === null && !option.past && (
              <button type="button" className={`${linkClass} text-sm`} disabled={busy} onClick={() => void pickDate(index)}>{t("poll.finalise")}</button>
            )}
          </li>
        ))}
      </ul>
      {!linked && plan.selected === null && plan.options.some(option => !option.past) && (
        <button type="button" className={`${linkClass} text-sm`} disabled={checking} onClick={() => void compare()}>
          {t(checking ? "poll.checkingPrices" : "poll.checkPrices")}
        </button>
      )}

      {selectedDate && (
        <section aria-labelledby="plan-court" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h2 id="plan-court" className="font-semibold">{t(linked ? "poll.sharedBooking" : "poll.courtProposal")}</h2>
          {proposal ? (
            <div className="space-y-1">
              <p className="font-medium">{proposal.venueName} · {proposal.courtName}</p>
              <p className="text-sm">{shortDate(selectedDate.date, t.locale, true)} · {formatHour(proposal.startMin / 60, t.locale)} – {formatHour(proposal.endMin / 60, t.locale)}</p>
              {!linked && <p className="text-sm text-slate-600">{t("poll.proposalWarning")}</p>}
            </div>
          ) : !linked && <p className="text-sm text-slate-600">{t("poll.noProposal")}</p>}

          {linked && proposal?.calendarAvailable && (
            <div className="space-y-1">
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <a href={`/api/plans/${plan.id}/calendar?format=ics`} className={linkClass}>{t("poll.calendarDownload")}</a>
                <a href={`/api/plans/${plan.id}/calendar?format=google`} target="_blank" rel="noopener noreferrer" className={linkClass}>{t("poll.googleCalendar")}</a>
                {proposal.gameAvailable && <a href={`/api/plans/${plan.id}/game`} className={linkClass}>{t("poll.openGame")}</a>}
              </div>
              <p className="text-sm text-slate-600">{t("poll.calendarSnapshot")}</p>
            </div>
          )}
          {linked && paymentShare.published && proposal?.calendarAvailable && (
            <div className="space-y-1 rounded-lg border border-slate-200 p-3">
              <a href={`/api/plans/${plan.id}/payment-share`} className={linkClass}>{t("poll.sharePaymentOpen")}</a>
              <p className="text-sm text-slate-600">{t("poll.sharePaymentFriend")}</p>
            </div>
          )}

          {plan.owner && (
            <div className="space-y-3 rounded-lg bg-slate-50 p-3" data-testid="plan-organiser">
              <h3 className="text-sm font-semibold text-slate-700">{t("poll.organiser")}</h3>
              {!linked && !selectedDate.past && (
                <>
                  {proposal?.path && <Link className={linkClass} href={proposal.path}>{t("poll.reviewBooking")}</Link>}
                  <div>
                    <button type="button" disabled={loadingCourts || busy} onClick={() => void loadCourts()} className={`${linkClass} text-sm`}>
                      {t(loadingCourts ? "poll.loadingCourts" : proposal ? "poll.changeCourt" : "poll.showCourts")}
                    </button>
                    {courtOptions?.length === 0 && <p role="status" className="text-sm">{t("poll.noCourtOptions")}</p>}
                    {courtOptions && courtOptions.length > 0 && (
                      <ul className="mt-2 space-y-2">
                        {courtOptions.map(r => (
                          <li key={`${r.venue.id}:${r.court.id}:${r.startMin}`} className="rounded-lg border border-slate-200 bg-white p-3">
                            <p className="font-medium">{r.venue.name} · {r.court.name}</p>
                            <p className="text-sm">{formatHour(r.startHour, t.locale)} – {formatHour(r.endHour, t.locale)} · {money(r.totalPrice)}</p>
                            <button type="button" disabled={busy || loadingCourts} onClick={() => void chooseCourt(r)} className={`${linkClass} text-sm`}>{t("poll.chooseCourt")}</button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="space-y-1 border-t border-slate-200 pt-3">
                    <button type="button" disabled={busy || loadingCourts} onClick={() => void shareBooking()} className="min-h-11 rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white disabled:opacity-60">
                      {t("poll.shareBooking")}
                    </button>
                    <p className="text-sm text-slate-600">{t("poll.shareBookingExplain")}</p>
                    {linkingError && <p role="alert" className="text-sm text-red-700">{t("poll.shareBookingError")}</p>}
                  </div>
                </>
              )}

              {linked && (
                <div className="flex flex-wrap gap-x-4">
                  {proposal?.calendarAvailable && !proposal.gameAvailable && <a href={`/api/plans/${plan.id}/host`} className={linkClass}>{t("poll.hostGame")}</a>}
                  {proposal?.calendarAvailable
                    ? <a href={`/api/plans/${plan.id}/payment`} className={linkClass}>{t("poll.manageShares")}</a>
                    : <Link href="/my-booking" className={linkClass}>{t("poll.manageBooking")}</Link>}
                </div>
              )}
              {linked && (proposal?.calendarAvailable || paymentShare.canDisable) && (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  {paymentShare.canEnable || paymentShare.canDisable ? (
                    <>
                      <p className="text-sm text-slate-600">{t("poll.sharePaymentExplain")}</p>
                      <div className="flex flex-wrap gap-3">
                        {paymentShare.canEnable && <button type="button" disabled={busy} onClick={() => void changePaymentShare(true)} className="min-h-11 rounded-lg border border-brand-600 px-3 text-sm font-medium text-brand-700 disabled:opacity-60">{t("poll.publishPayment")}</button>}
                        {paymentShare.canDisable && <button type="button" disabled={busy} onClick={() => void changePaymentShare(false)} className={`${linkClass} text-sm`}>{t("poll.unpublishPayment")}</button>}
                      </div>
                    </>
                  ) : <p className="text-sm text-slate-600">{t("poll.sharePaymentSetup")}</p>}
                  {paymentShareError && <p role="alert" className="text-sm text-red-700">{t("poll.sharePaymentError")}</p>}
                </div>
              )}

              {linked && !confirmed && (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  <h4 className="font-semibold">{t("poll.recover")}</h4>
                  <p className="text-sm text-slate-600">{t("poll.recoverExplain")}</p>
                  {plan.options.map((o, index) => !o.past && (
                    <button key={o.date} type="button" disabled={busy} onClick={() => void restart(index)} className={`${linkClass} flex`}>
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
                          className="block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" />
                      </label>
                    ))}
                    <button type="submit" disabled={busy || !newDates[0] || !newDates[1] || new Set(freshDates).size !== freshDates.length}
                      className="min-h-11 rounded-lg bg-brand-600 px-4 font-medium text-white disabled:opacity-60">{t("poll.freshStart")}</button>
                  </form>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <div className="flex flex-wrap gap-x-4 text-sm font-medium">
        <a className={linkClass} href={`https://wa.me/?text=${encodeURIComponent(t("poll.whatsappText", { sport, url: planUrl }))}`} target="_blank" rel="noopener noreferrer">
          {t("poll.whatsapp")}
        </a>
        <button type="button" className={linkClass} onClick={() => void copyLink()}>{t("plan.copy")}</button>
      </div>
      {manualLink && <input aria-label={t("poll.link")} className="w-full rounded-md border border-slate-300 p-2 text-sm" readOnly value={manualLink} onFocus={e => e.target.select()} />}
      {copied && <p role="status" className="text-sm text-slate-600">{t("plan.copied")}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{t("poll.error")}</p>}
    </section>
  );
}

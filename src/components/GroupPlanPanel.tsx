"use client";

import Link from "next/link";
import { readJson } from "@/lib/read-response";
import { useRouter } from "next/navigation";
import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { RecruitmentOwnerPanel, recruitmentBlocksOrdinaryBooking } from "@/components/RecruitmentOwnerPanel";
import type { OwnerRecruitmentView } from "@/lib/group-plan-recruitment-view";
import type { GroupPlanView } from "@/lib/group-plans";
import type { GroupPlanInterestView } from "@/lib/group-plan-interest";
import type { CourtProposalView } from "@/lib/group-plan-court";
import type { GroupPlanPaymentShareView } from "@/lib/group-plan-payment-share";
import { friendNext, leadingOption, organiserNext, planStage, type PlanStage } from "@/lib/group-plan-stage";
import type { SearchResult } from "@/lib/store";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Button, ButtonLink, buttonClass } from "@/components/ui/Button";
import { sportLabel, type Phrase } from "@/lib/i18n";
import { money, shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";
import "@/lib/phrases/account";

const linkClass = "inline-flex min-h-11 items-center font-medium text-brand-700 underline disabled:opacity-60";
const cardClass = "space-y-3 rounded-xl border border-slate-200 bg-white p-4";
const noSubscription = () => () => {};

/**
 * One shared plan, one link (docs/features/group-planning.md#what-each-stage-asks). The plan's stage
 * (lib/group-plan-stage.ts) gives one next action: for the organiser, a card at the top marked *Only you see this*;
 * for a friend, the status line and, once booked, the session itself with its calendar entry. A friend never sees the
 * organiser's unfinished work (a suggested court, the court search, payment set-up). Nothing here books or pays: the
 * court is booked in the ordinary booking flow, and shares are paid on the booking's own split page. `children` is the
 * follow switch, put where a friend waiting on the organiser looks next.
 */
export function GroupPlanPanel({ plan, proposal, paymentShare = { published: false, canEnable: false, canDisable: false }, bookingReady = false, interest = null, recruitment = null, children }: {
  plan: GroupPlanView; proposal: CourtProposalView | null; paymentShare?: GroupPlanPaymentShareView; bookingReady?: boolean;
  interest?: GroupPlanInterestView | null; recruitment?: OwnerRecruitmentView | null; children?: ReactNode;
}) {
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
  const [votingError, setVotingError] = useState(false);
  const [interestError, setInterestError] = useState(false);
  const [newDates, setNewDates] = useState(["", "", ""]);
  const [recruitmentShadow, setRecruitmentShadow] = useState<{ base: OwnerRecruitmentView; view: OwnerRecruitmentView } | null>(null);
  const [recruitmentLocked, setRecruitmentLocked] = useState(false);
  // A new server render (e.g. another court/revision) supersedes an older private polling response.
  const recruitmentView = plan.owner && recruitment ? (recruitmentShadow && recruitmentShadow.base === recruitment ? recruitmentShadow.view : recruitment) : null;
  const updateRecruitment = useCallback((view: OwnerRecruitmentView) => {
    if (recruitment) setRecruitmentShadow({ base: recruitment, view });
  }, [recruitment]);

  const stage = planStage(plan, proposal);
  const next = plan.owner ? organiserNext(stage, plan, bookingReady) : null;
  const friend = plan.owner ? null : friendNext(stage, plan);
  const privateRecruitment = !!recruitmentView && !plan.linked && stage !== "over" && (stage === "courtSuggested" || !!recruitmentView.request);
  // An already-standing booking may still be shown to friends by the ordinary link action.
  const recruitmentBlocks = privateRecruitment && (recruitmentLocked || recruitmentBlocksOrdinaryBooking(recruitmentView));
  const selectedDate = plan.selected === null ? null : plan.options[plan.selected];
  const linked = stage === "booked" || stage === "changed" || (stage === "over" && plan.linked);
  const leader = leadingOption(plan);
  const totalVotes = plan.options.reduce((sum, o) => sum + o.votes, 0);
  const freshDates = newDates.filter(Boolean);
  const { choices } = plan;
  const sport = sportLabel(t, choices.sport);
  const planUrl = `${origin}/plan/${plan.id}`;
  const day = (date: string) => shortDate(date, t.locale, true);
  const hours = (from: number, to: number) => `${formatHour(from, t.locale)} – ${formatHour(to, t.locale)}`;
  const votingOpen = stage === "voting" || stage === "closedNoDate";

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

  const setInterest = (interested: boolean) => send(`/api/plans/${plan.id}/interest`, "POST", { interested, revision: plan.revision }, setInterestError);
  const vote = (option: number) => send(`/api/plans/${plan.id}`, "POST", { option, revision: plan.revision }, setError);
  const pickDate = (option: number) => send(`/api/plans/${plan.id}`, "PATCH", { option, revision: plan.revision }, setError);
  const changeVoting = (mode: GroupPlanView["voting"]) => send(`/api/plans/${plan.id}/voting`, "POST", { mode, revision: plan.revision }, setVotingError);
  async function shareBooking() {
    if (await send(`/api/plans/${plan.id}/booking`, "POST", { revision: plan.revision }, setLinkingError)) setCourtOptions(null);
  }

  /** D8: what the link's holders will see is said at the moment of turning it on, and nothing is sent until agreed. */
  async function publishPayment() {
    const shown: Phrase[] = ["poll.sharePaymentSeesName", "poll.sharePaymentSeesSession", "poll.sharePaymentSeesShare", "poll.sharePaymentSeesProgress"];
    if (!(await ask({
      title: t("poll.sharePaymentConfirmTitle"),
      body: <div className="space-y-2">
        <p>{t("poll.sharePaymentConfirmWho")}</p>
        <ul className="list-disc space-y-1 pl-5">{shown.map(key => <li key={key}>{t(key)}</li>)}</ul>
        <p>{t("poll.sharePaymentConfirmNever")}</p>
        <p>{t("poll.sharePaymentConfirmOff")}</p>
      </div>,
      confirmLabel: t("poll.publishPayment"), cancelLabel: t("dlg.notNow"),
    }))) return;
    await send(`/api/plans/${plan.id}/payment-share`, "POST", { enabled: true, revision: plan.revision }, setPaymentShareError);
  }
  const unpublishPayment = () => send(`/api/plans/${plan.id}/payment-share`, "POST", { enabled: false, revision: plan.revision }, setPaymentShareError);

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

  // What the group reads in WhatsApp says where the plan stands, so nobody has to open the link to know.
  const whatsappText = stage === "booked" && proposal && selectedDate
    ? t("poll.whatsappBooked", { sport, date: day(selectedDate.date), time: hours(proposal.startMin / 60, proposal.endMin / 60), venue: proposal.venueName, court: proposal.courtName, url: planUrl })
    : stage === "changed" ? t("poll.whatsappChanged", { sport, url: planUrl })
      : (stage === "dateChosen" || stage === "courtSuggested") && selectedDate ? t("poll.whatsappDate", { sport, date: day(selectedDate.date), url: planUrl })
        : t("poll.whatsappText", { sport, url: planUrl });

  const shareRow = (primary: boolean) => (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <a className={buttonClass({ variant: primary ? "primary" : "secondary", size: "lg" })} href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`} target="_blank" rel="noopener noreferrer">
          {t(stage === "booked" && plan.owner ? "poll.whatsappTellBooked" : "poll.whatsapp")}
        </a>
        <button type="button" className={`${linkClass} text-sm`} onClick={() => void copyLink()}>{t("plan.copy")}</button>
      </div>
      {manualLink && <input aria-label={t("poll.link")} className="w-full rounded-md border border-slate-300 p-2 text-sm" readOnly value={manualLink} onFocus={e => e.target.select()} />}
      {copied && <p role="status" className="text-sm text-slate-600">{t("plan.copied")}</p>}
    </div>
  );

  const status = statusPhrase(stage, plan.owner);
  const statusVars = { date: selectedDate ? day(selectedDate.date) : "" };
  // Whether the organiser's card already carries the WhatsApp button as its primary action.
  const shareInCard = next === "share" || next === "tellGroup";

  return (
    <section className="mx-auto max-w-2xl min-w-0 space-y-4 py-4 break-words">
      {confirmDialog}
      {/* The organiser's own name, where they gave one, so two plans can be told apart (B297). */}
      <h1 className="text-2xl font-bold">{plan.name || t("poll.title", { sport })}</h1>
      <p className="text-sm text-slate-700">
        {/* A headcount only where the organiser chose one in the search: 1 is "not asked" (app/search/search-address.ts), never shown as "1 player". */}
        {[plan.name ? t("poll.title", { sport }) : null, choices.area, hours(choices.fromHour, choices.toHour), choices.people > 1 ? t.plural("poll.players", choices.people) : null].filter(Boolean).join(" · ")}
      </p>
      {plan.revision > 0 && stage !== "over" && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t(stage === "booked" ? "poll.replacementConfirmed" : "poll.replacementPending")}</p>
      )}
      <p role="status" className="font-medium text-slate-900">{t(status, statusVars)}</p>
      {votingOpen && <p className="text-sm text-slate-600">{t(plan.voting === "verified" ? "poll.verifiedNote" : "poll.casualNote")}</p>}

      {/* Booked: the session itself first, for everybody, with the calendar entry as the thing to do. */}
      {stage === "booked" && proposal && selectedDate && (
        <section aria-labelledby="plan-session" className={`${cardClass} border-brand-600`}>
          <h2 id="plan-session" className="text-lg font-semibold">{t("poll.sessionTitle")}</h2>
          <div className="space-y-1">
            <p className="font-medium">{proposal.venueName} · {proposal.courtName}</p>
            <p>{day(selectedDate.date)} · {hours(proposal.startMin / 60, proposal.endMin / 60)}</p>
            {proposal.venueAddress && <p className="text-sm text-slate-700">{proposal.venueAddress}</p>}
            {proposal.arrivalPath && <Link href={proposal.arrivalPath} className={`${linkClass} text-sm`}>{t("poll.gettingHere")}</Link>}
          </div>
          {proposal.calendarAvailable && (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <a href={`/api/plans/${plan.id}/calendar?format=ics`} className={buttonClass({ variant: plan.owner ? "secondary" : "primary", size: "lg" })}>{t("poll.calendarDownload")}</a>
                <a href={`/api/plans/${plan.id}/calendar?format=google`} target="_blank" rel="noopener noreferrer" className={`${linkClass} text-sm`}>{t("poll.googleCalendar")}</a>
              </div>
              <p className="text-sm text-slate-600">{t(plan.revision > 0 ? "poll.calendarReplaces" : "poll.calendarSnapshot")}</p>
            </div>
          )}
          {(paymentShare.published || proposal.gameAvailable) && (
            <div className="flex flex-wrap gap-x-4 border-t border-slate-200 pt-2">
              {paymentShare.published && <a href={`/api/plans/${plan.id}/payment-share`} className={linkClass}>{t("poll.sharePaymentOpen")}</a>}
              {proposal.gameAvailable && <a href={`/api/plans/${plan.id}/game`} className={linkClass}>{t("poll.openGame")}</a>}
            </div>
          )}
          {paymentShare.published && <p className="text-sm text-slate-600">{t("poll.sharePaymentFriend")}</p>}
        </section>
      )}

      {/* Friends: one way to vote when signing in is required; otherwise the status line says what happens next. */}
      {friend === "signInToVote" && (
        <ButtonLink href={`/login?next=${encodeURIComponent(`/plan/${plan.id}`)}`} size="lg">{t("poll.signInToVote")}</ButtonLink>
      )}
      {friend === "confirmEmailToVote" && (
        <div className="space-y-1">
          <p className="text-sm">{t("poll.confirmToVote")}</p>
          <Link href="/forgot-password" className={`${linkClass} text-sm`}>{t("poll.confirmToVoteLink")}</Link>
        </div>
      )}
      {friend === "waitForDate" && plan.voted !== null && plan.options[plan.voted] && (
        <p className="text-sm text-slate-700">{t("poll.youVotedFor", { date: day(plan.options[plan.voted].date) })}</p>
      )}

      {!shareInCard && stage !== "over" && shareRow(false)}

      {/* The organiser's one next step, and only then their other tools. */}
      {plan.owner && (
        <section aria-labelledby="plan-next" className="space-y-3 rounded-xl border border-brand-600 bg-slate-50 p-4" data-testid="plan-organiser">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{t("poll.organiser")}</p>
          <h2 id="plan-next" className="text-lg font-semibold">{t(recruitmentBlocks && next !== "showBooking" ? "recruit.title" : nextTitle(next), statusVars)}</h2>

          {next === "share" && <>
            <p className="text-sm text-slate-600">{t("poll.nextShareExplain")}</p>
            {shareRow(true)}
            {totalVotes === 0 && (
              <div className="space-y-1 border-t border-slate-200 pt-3">
                <p className="text-sm font-medium">{t(plan.voting === "verified" ? "poll.votingIsVerified" : "poll.votingIsCasual")}</p>
                <button type="button" disabled={busy} className={`${linkClass} text-sm`}
                  onClick={() => void changeVoting(plan.voting === "verified" ? "casual" : "verified")}>
                  {t(plan.voting === "verified" ? "poll.useCasual" : "poll.useVerified")}
                </button>
                <p className="text-sm text-slate-600">{t("poll.votingFixed")}</p>
                {votingError && <p role="alert" className="text-sm text-red-700">{t("poll.votingError")}</p>}
              </div>
            )}
          </>}

          {next === "pickDate" && <>
            {leader !== null ? <>
              <p className="text-sm text-slate-600">{t("poll.mostVotes", { date: day(plan.options[leader].date), n: plan.options[leader].votes })}</p>
              <Button size="lg" disabled={busy} onClick={() => void pickDate(leader)}>{t("poll.pickLeader", { date: day(plan.options[leader].date) })}</Button>
            </> : <p className="text-sm text-slate-600">{t("poll.pickBelow")}</p>}
            <p className="text-sm text-slate-600">{t("poll.pickExplain")}</p>
          </>}

          {(next === "findCourt" || next === "bookCourt" || next === "showBooking") && selectedDate && <>
            {!recruitmentBlocks && (proposal ? (
              <div className="space-y-1">
                <p className="font-medium">{proposal.venueName} · {proposal.courtName}</p>
                <p className="text-sm">{day(selectedDate.date)} · {hours(proposal.startMin / 60, proposal.endMin / 60)}</p>
                {!recruitmentBlocks && <p className="text-sm text-slate-600">{t("poll.proposalWarning")}</p>}
              </div>
            ) : <p className="text-sm text-slate-600">{t("poll.noProposal")}</p>)}
            {interest?.owner === true && (
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <h3 className="font-semibold">{t("poll.interestCount", { n: interest.count })}</h3>
                <p className="text-sm text-slate-600">{t("poll.interestOwnerHelp")}</p>
              </div>
            )}
            {next === "showBooking" && <>
              <p className="text-sm text-slate-600">{t("poll.bookingReady")}</p>
              <Button size="lg" disabled={busy || loadingCourts || recruitmentLocked} onClick={() => void shareBooking()}>{t("poll.shareBooking")}</Button>
            </>}
            {!recruitmentBlocks && next === "bookCourt" && proposal?.path && <ButtonLink href={proposal.path} size="lg">{t("poll.reviewBooking")}</ButtonLink>}
            {!recruitmentBlocks && <div>
              <button type="button" disabled={loadingCourts || busy} onClick={() => void loadCourts()}
                className={next === "findCourt" ? buttonClass({ variant: "primary", size: "lg" }) : `${linkClass} text-sm`}>
                {t(loadingCourts ? "poll.loadingCourts" : proposal ? "poll.changeCourt" : "poll.showCourts")}
              </button>
              {courtOptions?.length === 0 && <p role="status" className="text-sm">{t("poll.noCourtOptions")}</p>}
              {courtOptions && courtOptions.length > 0 && (
                <ul className="mt-2 divide-y divide-slate-200">
                  {courtOptions.map(r => (
                    <li key={`${r.venue.id}:${r.court.id}:${r.startMin}`} className="py-2">
                      <p className="font-medium">{r.venue.name} · {r.court.name}</p>
                      <p className="text-sm">{hours(r.startHour, r.endHour)} · {money(r.totalPrice)}</p>
                      <button type="button" disabled={busy || loadingCourts} onClick={() => void chooseCourt(r)} className={`${linkClass} text-sm`}>{t("poll.chooseCourt")}</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>}
            {!recruitmentBlocks && next !== "showBooking" && (
              <div className="space-y-1 border-t border-slate-200 pt-3">
                <Button variant="secondary" disabled={busy || loadingCourts} onClick={() => void shareBooking()}>{t("poll.shareBooking")}</Button>
                <p className="text-sm text-slate-600">{t("poll.shareBookingExplain")}</p>
              </div>
            )}
            {linkingError && <p role="alert" className="text-sm text-red-700">{t("poll.shareBookingError")}</p>}
          </>}

          {privateRecruitment && recruitmentView && <RecruitmentOwnerPanel planId={plan.id} view={recruitmentView}
            onView={updateRecruitment} onLock={setRecruitmentLocked} disabled={busy || loadingCourts} showTitle={!recruitmentBlocks || next === "showBooking"} />}

          {next === "tellGroup" && proposal && <>
            <p className="text-sm text-slate-600">{t("poll.nextTellExplain")}</p>
            {shareRow(true)}
            <div className="flex flex-wrap gap-x-4 border-t border-slate-200 pt-3">
              {proposal.calendarAvailable && !proposal.gameAvailable && <a href={`/api/plans/${plan.id}/host`} className={linkClass}>{t("poll.hostGame")}</a>}
              <a href={`/api/plans/${plan.id}/payment`} className={linkClass}>{t("poll.manageShares")}</a>
            </div>
          </>}

          {(next === "tellGroup" || (next === "rearrange" && paymentShare.canDisable)) && (
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <h3 className="font-semibold">{t("poll.sharePaymentTitle")}</h3>
              {paymentShare.canEnable || paymentShare.canDisable ? (
                <>
                  <p className="text-sm text-slate-600">{t(paymentShare.canDisable ? "poll.sharePaymentOn" : "poll.sharePaymentExplain")}</p>
                  <div className="flex flex-wrap gap-3">
                    {paymentShare.canEnable && <Button variant="secondary" disabled={busy} onClick={() => void publishPayment()}>{t("poll.publishPayment")}</Button>}
                    {paymentShare.canDisable && <button type="button" disabled={busy} onClick={() => void unpublishPayment()} className={`${linkClass} text-sm`}>{t("poll.unpublishPayment")}</button>}
                  </div>
                </>
              ) : proposal?.gameAvailable ? (
                // A booking with a game cannot be split (B112): the friends' shares are the game's, paid in it (B296).
                <p className="text-sm text-slate-600" data-testid="plan-shares-in-game">
                  {t("poll.sharePaymentInGame")} <a href={`/api/plans/${plan.id}/game`} className={linkClass}>{t("poll.openGame")}</a>
                </p>
              ) : <p className="text-sm text-slate-600">{t("poll.sharePaymentSetup")}</p>}
              {paymentShareError && <p role="alert" className="text-sm text-red-700">{t("poll.sharePaymentError")}</p>}
            </div>
          )}

          {next === "rearrange" && (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">{t("poll.recoverExplain")}</p>
              {plan.options.map((o, index) => !o.past && (
                <Button key={o.date} variant={index === plan.selected ? "primary" : "secondary"} size="lg" disabled={busy} onClick={() => void restart(index)} className="flex">
                  {t("poll.restartDate", { date: day(o.date) })}
                </Button>
              ))}
              {recoverError && <p role="alert" className="text-sm text-red-700">{t("poll.restartError")}</p>}
              <Link href="/my-booking" className={`${linkClass} text-sm`}>{t("poll.oldBooking")}</Link>
              <form className="space-y-2 border-t border-slate-200 pt-3" onSubmit={e => {
                e.preventDefault();
                if (freshDates.length >= 2 && new Set(freshDates).size === freshDates.length) void restart(freshDates);
              }}>
                <h3 className="font-semibold">{t("poll.freshTitle")}</h3>
                <p className="text-sm text-slate-600">{t("poll.freshExplain")}</p>
                {newDates.map((date, index) => (
                  <label key={index} className="block text-sm">
                    {t(index === 2 ? "poll.freshOptionalDate" : "poll.freshDate", { n: index + 1 })}
                    <input type="date" required={index < 2} value={date} disabled={busy}
                      onChange={e => setNewDates(previous => previous.map((value, i) => i === index ? e.target.value : value))}
                      className="block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" />
                  </label>
                ))}
                <Button type="submit" variant="secondary" disabled={busy || !newDates[0] || !newDates[1] || new Set(freshDates).size !== freshDates.length}>{t("poll.freshStart")}</Button>
              </form>
            </div>
          )}

          {next === null && stage === "over" && <p className="text-sm text-slate-600">{t("poll.overOrganiser")}</p>}
        </section>
      )}

      {friend === "waitForBooking" && interest?.owner === false && (
        <section className={cardClass} aria-labelledby="plan-interest">
          <h2 id="plan-interest" className="font-semibold">{t("poll.interestTitle")}</h2>
          <p className="text-sm text-slate-600">{t("poll.interestExplain")}</p>
          {interest.mine ? <>
            <p role="status" className="text-sm font-medium text-success">{t("poll.interestRecorded")}</p>
            <Button variant="secondary" disabled={busy} onClick={() => void setInterest(false)}>{t("poll.interestWithdraw")}</Button>
          </> : interest.access === "yes" ? (
            <Button variant="secondary" disabled={busy} onClick={() => void setInterest(true)}>{t("poll.interestYes")}</Button>
          ) : interest.access === "signIn" ? (
            <Link href={`/login?next=${encodeURIComponent(`/plan/${plan.id}`)}`} className={linkClass}>{t("poll.interestSignIn")}</Link>
          ) : (
            <p className="text-sm">{t("poll.interestConfirmEmail")} <Link href="/forgot-password" className={linkClass}>{t("poll.confirmToVoteLink")}</Link></p>
          )}
          {interestError && <p role="alert" className="text-sm text-red-700">{t("poll.interestError")}</p>}
        </section>
      )}

      {/* A friend waiting on the organiser is offered the emails next; otherwise they sit at the end. */}
      {!plan.owner && (friend === "waitForDate" || friend === "waitForBooking" || friend === "doNotTravel") && children}

      <ul className="grid gap-2 sm:grid-cols-2">
        {plan.options.map((option, index) => (
          <li key={option.date} className={`space-y-1 rounded-xl border bg-white p-4 ${plan.selected === index ? "border-brand-600" : "border-slate-200"}`}>
            <h2 className="font-semibold">{day(option.date)}</h2>
            <p className="text-sm text-slate-600">{plan.revision > plan.pollRevision ? t.plural("poll.originalVotes", option.votes) : t("poll.votes", { n: option.votes })}</p>
            {plan.selected === index && <p className="text-sm font-semibold text-brand-700">{t("poll.selected")}</p>}
            {option.past && <p className="text-sm text-slate-500">{t("poll.past")}</p>}
            {votingOpen && !option.past && option.date in prices && (
              <p className="text-sm text-slate-700">{prices[option.date] === null ? t("poll.noQuote") : t("poll.price", { price: money(prices[option.date]!) })}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-4">
              {!plan.closed && !option.past && plan.canVote === "yes" && (plan.voted === index
                ? <p className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-success"><span aria-hidden="true">✓</span>{t("poll.voted")}</p>
                : <Button variant={friend === "vote" ? "primary" : "secondary"} disabled={busy} onClick={() => void vote(index)}>{t("poll.vote")}</Button>)}
              {/* Looking at courts is for choosing a date; once one is chosen, booking is the organiser's. */}
              {(votingOpen || (plan.owner && !linked && !recruitmentBlocks)) && !option.past && <Link className={`${linkClass} text-sm`} href={option.path}>{t("poll.check")}</Link>}
            </div>
            {plan.owner && plan.selected === null && !option.past && (
              <button type="button" className={`${linkClass} text-sm`} disabled={busy || recruitmentBlocks} onClick={() => void pickDate(index)}>{t("poll.finalise")}</button>
            )}
          </li>
        ))}
      </ul>
      {votingOpen && plan.options.some(option => !option.past) && (
        <button type="button" className={`${linkClass} text-sm`} disabled={checking} onClick={() => void compare()}>
          {t(checking ? "poll.checkingPrices" : "poll.checkPrices")}
        </button>
      )}

      {(plan.owner || !(friend === "waitForDate" || friend === "waitForBooking" || friend === "doNotTravel")) && children}
      {error && <p role="alert" className="text-sm text-red-700">{t("poll.error")}</p>}
    </section>
  );
}

/** The one line everybody reads first: where the plan stands, said for the organiser or for a friend. */
function statusPhrase(stage: PlanStage, owner: boolean): Phrase {
  switch (stage) {
    case "voting": return owner ? "poll.statusVotingOrganiser" : "poll.explain";
    case "closedNoDate": return "poll.closed";
    case "dateChosen": return owner ? "poll.statusDateOrganiser" : "poll.statusDateFriend";
    case "courtSuggested": return owner ? "poll.statusProposed" : "poll.statusDateFriend";
    case "booked": return "poll.statusBooked";
    case "changed": return "poll.bookingUnavailable";
    default: return "poll.statusOver";
  }
}

function nextTitle(next: ReturnType<typeof organiserNext>): Phrase {
  switch (next) {
    case "share": return "poll.nextShare";
    case "pickDate": return "poll.nextPick";
    case "findCourt": return "poll.nextFindCourt";
    case "bookCourt": return "poll.nextBookCourt";
    case "showBooking": return "poll.nextShowBooking";
    case "tellGroup": return "poll.nextTellGroup";
    case "rearrange": return "poll.recover";
    default: return "poll.nextNone";
  }
}

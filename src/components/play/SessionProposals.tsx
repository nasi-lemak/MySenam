"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/Language";
import type { Phrase } from "@/lib/i18n";
import { money } from "@/lib/region";
import { formatHour } from "@/lib/time";
import type { ProposalView } from "@/lib/session-proposals";
import { proposalAction } from "./session-actions";
import { reasonText, whenText } from "./session-text";
import "@/lib/phrases/games";

/** What a proposal can be reported for: they have not played, so not a missed game. */
const REPORT_REASONS = ["safety", "abuse", "spam", "other"] as const;
const action = "min-h-11 rounded-lg border border-brand-600 px-3 text-left text-sm font-semibold text-brand-700 disabled:opacity-60";
const primary = "min-h-11 rounded-lg bg-brand-600 px-3 text-left text-sm font-semibold text-white disabled:opacity-60";

/** One session suggested to or by the person, with what each side may do now. */
function Proposal({ p }: { p: ProposalView }) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [booking, setBooking] = useState(p.bookings?.[0] ?? "");
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number]>("safety");
  const [reported, setReported] = useState(false);
  const name = p.other.name;
  async function run(body: Record<string, unknown>) {
    setBusy(true);
    setError(false);
    try {
      const r = await proposalAction({ ...body, id: p.id });
      if (!r.ok) throw new Error();
      if (body.action === "report") {
        setReported(true);
        setReporting(false);
        return;
      }
      router.refresh();
    } catch { setError(true); } finally { setBusy(false); }
  }
  const open = p.status === "proposed" || p.status === "agreed";
  const until = whenText(t, p.expires.date, p.expires.minute);
  return <li className="min-w-0 space-y-2 py-3" data-testid="session-proposal">
    <p className="break-words font-semibold">{t(p.role === "invitee" ? "session.fromThem" : "session.fromYou", { name })}
      {p.other.level && <span className="font-normal text-slate-600"> · {t(`games.level.${p.other.level}` as Phrase)}</span>}</p>
    <p className="break-words text-sm">{t("session.court", { venue: p.session.venue, court: p.session.court, when: whenText(t, p.date, p.session.startMin) })}</p>
    <p className="text-sm">{t("session.price", { price: money(p.session.price), share: money(p.session.share) })}</p>
    <ul className="list-disc space-y-0.5 pl-5 text-sm">{p.reasons.map(r => <li key={r.code} className="break-words">{reasonText(t, r)}</li>)}</ul>
    <p className="text-sm font-medium" role="status">{t(`session.status.${p.status}` as Phrase, { until })}</p>
    {p.status === "agreed" && p.role === "proposer" && <div className="space-y-2">
      <p className="text-sm">{t("session.bookFirst", { name })}</p>
      {p.bookHref && <Link href={p.bookHref} className={"inline-flex items-center " + primary}>{t("session.book")}</Link>}
      {(p.bookings ?? []).length > 0 ? <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 text-sm font-medium">{t("session.useBooking")}
          <select value={booking} onChange={e => setBooking(e.target.value)} className="block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
            {p.bookings!.map(code => <option key={code} value={code}>{code}</option>)}
          </select>
        </label>
        <button type="button" disabled={busy || !booking} onClick={() => void run({ action: "arrange", bookingCode: booking })} className={primary}>{t("session.invite", { name })}</button>
      </div> : <p className="text-sm text-slate-600">{t("session.noBooking", { from: formatHour(p.fromHour, t.locale), to: formatHour(p.toHour, t.locale) })}</p>}
    </div>}
    {p.status === "agreed" && p.role === "invitee" && <p className="text-sm">{t("session.waitBook", { name })}</p>}
    {p.status === "arranged" && p.gameHref && <Link href={p.gameHref} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{t("session.seeGame")}</Link>}
    {open && <div className="flex flex-wrap gap-2">
      {p.status === "proposed" && p.role === "invitee" && <>
        <button type="button" disabled={busy} onClick={() => void run({ action: "accept" })} className={primary}>{t("session.accept")}</button>
        <button type="button" disabled={busy} onClick={() => void run({ action: "decline" })} className={action}>{t("session.decline")}</button>
      </>}
      {(p.status === "agreed" || p.role === "proposer") && <button type="button" disabled={busy} onClick={() => void run({ action: "withdraw" })} className={action}>{t("session.withdraw")}</button>}
      {!confirmBlock && <button type="button" disabled={busy} onClick={() => setConfirmBlock(true)} className={action}>{t("session.block", { name })}</button>}
    </div>}
    {open && confirmBlock && <div className="space-y-2 rounded-lg border border-red-200 p-3">
      <p className="text-sm">{t("session.blockConfirm", { name })}</p>
      <button type="button" disabled={busy} onClick={() => void run({ action: "block" })} className="min-h-11 rounded-lg border border-red-700 px-3 text-sm font-semibold text-red-700">{t("session.block", { name })}</button>
    </div>}
    {!reported && !reporting && <button type="button" onClick={() => setReporting(true)} className="min-h-11 text-sm font-semibold text-slate-700 underline">{t("games.report")}</button>}
    {reporting && <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 text-sm font-medium">{t("games.reportReason")}
        <select value={reason} onChange={e => setReason(e.target.value as typeof reason)} className="block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
          {REPORT_REASONS.map(r => <option key={r} value={r}>{t(`games.reason.${r}` as Phrase)}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy} onClick={() => void run({ action: "report", reason })} className={action}>{t("games.report")}</button>
    </div>}
    {reported && <p role="status" className="text-sm">{t("games.reportDone")}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{t("session.error")}</p>}
  </li>;
}

/** The person's sessions suggested either way (lib/session-proposals.ts `myProposals`). */
export function SessionProposals({ proposals }: { proposals: ProposalView[] }) {
  const t = useT();
  return <section id="proposals" className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white p-4">
    <h2 className="text-xl font-bold">{t("session.title")}</h2>
    <p className="text-sm text-slate-600">{t("session.explain")}</p>
    <ul className="divide-y divide-slate-200">{proposals.map(p => <Proposal key={p.id + p.status} p={p} />)}</ul>
  </section>;
}

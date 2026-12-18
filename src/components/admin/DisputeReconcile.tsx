"use client";

import { readJson } from "@/lib/read-response";
import { useState } from "react";
import { money, region } from "@/lib/region";
import type { PaymentDispute } from "@/lib/payments";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useStaffT } from "./StaffLanguage";
import { useStaffRole } from "./useStaffRole";
import { useAnnounce } from "./useAnnounce";

/**
 * A manager's *Reconcile* on one converted dispute held for review
 * (lib/recruitment-disputes.ts `clearRecruitmentDispute`): the final result
 * they checked in the venue's gateway dashboard, won, or lost with the amount
 * taken back, and a note. Confirmed before it is sent; a stale screen is
 * refused by the server and reloaded. Shown to managers only; the server
 * refuses the desk regardless.
 */
export function DisputeReconcile({ venueId, dispute, onDone }: { venueId: number; dispute: PaymentDispute; onDone: () => Promise<void> | void }) {
  const t = useStaffT();
  const who = useStaffRole();
  const [confirmDialog, ask] = useConfirm();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<"won" | "lost" | "">("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useAnnounce(error);
  useAnnounce(done);

  if (who?.role !== "manager" || !dispute.recruitmentReview || !dispute.recruitmentReviewToken) return done ? <p className="text-xs text-emerald-700">{done}</p> : null;
  const max = dispute.recruitmentMaxLoss ?? 0;
  const minor = 10 ** region().currency.minorUnits;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const lostMinor = outcome === "lost" ? Math.round(Number(amount) * minor) : 0;
    if (outcome === "lost" && (!Number.isFinite(lostMinor) || lostMinor <= 0 || lostMinor > Math.round(max * minor))) {
      setError(t("opay.rec.badAmount", { max: money(max) }));
      return;
    }
    if (outcome === "") return;
    const yes = await ask({
      title: t("opay.rec.confirmTitle", { result: outcome === "won" ? t("opay.rec.clearedWon") : t("opay.rec.clearedLost", { amount: money(lostMinor / minor) }) }),
      body: outcome === "won" ? t("opay.rec.confirmWon") : t("opay.rec.confirmLost", { amount: money(lostMinor / minor) }),
      confirmLabel: t("opay.rec.confirm"),
      cancelLabel: t("c.neverMind"),
      tone: outcome === "lost" ? "danger" : "primary",
    });
    if (!yes) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/online-payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venueId,
          action: "reconcile-dispute",
          disputeId: dispute.id,
          outcome,
          ...(outcome === "lost" ? { amountMinor: lostMinor } : {}),
          note,
          token: dispute.recruitmentReviewToken,
        }),
      });
      const data = await readJson(res).catch(() => ({}));
      if (!res.ok) {
        // Changed since it was read: show it as it is now, with the refusal.
        if (data?.reason === "stale" || data?.reason === "alreadyCleared" || data?.reason === "notUnderReview") await onDone();
        throw new Error(t.err(data, t("opay.rec.failed")));
      }
      setDone(
        data.outcome === "won"
          ? t("opay.rec.doneWon")
          : t("opay.rec.doneLost", { amount: money(data.amount), owed: money(data.fromRefundOwed), booking: money(data.fromBooking) })
      );
      setOpen(false);
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("opay.rec.failed"));
    } finally {
      setBusy(false);
    }
  }

  const input = "rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none";
  return (
    <div className="mt-1 w-full text-xs">
      {confirmDialog}
      {!open && (
        <button type="button" onClick={() => { setOpen(true); setError(null); setDone(null); }} className="font-semibold text-red-800 underline">
          {t("opay.rec.open")}
        </button>
      )}
      {done && <p className="text-emerald-700">{done}</p>}
      {open && (
        <form onSubmit={save} className="mt-1 flex flex-col gap-2 rounded-lg border border-red-200 bg-white p-2">
          <p className="text-slate-600">{t("opay.rec.intro")}</p>
          <fieldset className="flex flex-col gap-1">
            <legend className="font-medium text-fg-muted">{t("opay.rec.outcome")}</legend>
            <label className="flex items-center gap-1">
              <input type="radio" name={`rec-${dispute.id}`} required checked={outcome === "won"} onChange={() => setOutcome("won")} className="accent-brand-600" />
              {t("opay.rec.won")}
            </label>
            <label className="flex items-center gap-1">
              <input type="radio" name={`rec-${dispute.id}`} required checked={outcome === "lost"} onChange={() => setOutcome("lost")} className="accent-brand-600" />
              {t("opay.rec.lost")}
            </label>
          </fieldset>
          {outcome === "lost" && (
            <label className="flex flex-col font-medium text-fg-muted">
              {t("opay.rec.amount", { max: money(max) })}
              <input type="number" inputMode="decimal" required min={1 / minor} max={max} step={1 / minor} value={amount} onChange={(e) => setAmount(e.target.value)} className={`mt-1 w-32 ${input}`} />
            </label>
          )}
          <label className="flex flex-col font-medium text-fg-muted">
            {t("opay.rec.note")}
            <textarea required minLength={3} maxLength={500} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("opay.rec.notePlaceholder")} className={`mt-1 ${input}`} />
          </label>
          <span className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || outcome === "" || note.trim().length < 3} className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
              {t("opay.rec.submit")}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="px-1 text-slate-500 underline">
              {t("c.neverMind")}
            </button>
          </span>
          {error && <p className="text-rose-700">{error}</p>}
        </form>
      )}
      {!open && error && <p className="text-rose-700">{error}</p>}
    </div>
  );
}

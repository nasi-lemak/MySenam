"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { money } from "@/lib/region";
import type { Membership } from "@/lib/types";
import type { MembershipGiveBack, MembershipRefundQuote } from "@/lib/membership-refunds";
import type { StaffT } from "@/lib/staff-i18n";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";

/**
 * A manager cancelling a membership (lib/membership-refunds.ts): what goes
 * back, nothing (the default), its unused whole months or all of it, with
 * the amount and how it is worked out shown before confirming (*4 of 6
 * months unused: RM200.00 of RM300.00*). The desk has no Cancel button; the
 * server refuses it the quote and the cancellation (lib/roles.ts).
 */
export function MembershipCancel({
  membership,
  onDone,
  onClose,
}: {
  membership: Pick<Membership, "id" | "code" | "holderName">;
  /** Cancelled: what to tell staff. */
  onDone: (notice: string) => void;
  onClose: () => void;
}) {
  const t = useStaffT();
  const [quote, setQuote] = useState<MembershipRefundQuote | null>(null);
  const [giveBack, setGiveBack] = useState<MembershipGiveBack>("nothing");
  const [error, setError] = useState<string | null>(null);
  // Why the quote could not be read: said in the reader's language as it is shown.
  const [unread, setUnread] = useState<Parameters<StaffT["err"]>[0] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await fetch(`/api/admin/memberships/${membership.id}/void`, { cache: "no-store" });
      const data = await readJson(res).catch(() => ({}));
      if (!live) return;
      if (!res.ok) setUnread(data ?? {});
      else setQuote(data.quote ?? null);
    })();
    return () => {
      live = false;
    };
  }, [membership.id]);

  function preview(q: MembershipRefundQuote): string {
    if (giveBack === "nothing") return t("mcr.cr.previewNothing");
    if (giveBack === "unused" && q.months === 0) return t("mcr.cr.shortTerm");
    const vars = { amount: money(q.amounts[giveBack]), paid: money(q.paid), n: q.unusedMonths, total: q.months };
    return giveBack === "unused" ? t("mcr.cr.previewUnused", vars) : t("mcr.cr.previewAll", vars);
  }

  async function cancelMembership() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/memberships/${membership.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ giveBack }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cr.memberCancelFailed")));
      onDone(
        [
          t("cr.memberCancelled", { code: membership.code }),
          typeof data.refunded === "number" && data.refunded > 0 ? t("mcr.cr.givenBack", { amount: money(data.refunded) }) : "",
          typeof data.owedBack === "number" ? t("mb6.cr.owedBack", { amount: money(data.owedBack) }) : "",
        ]
          .filter(Boolean)
          .join(" ")
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cr.memberCancelFailed"));
    } finally {
      setBusy(false);
    }
  }

  const choices: [MembershipGiveBack, string][] = [
    ["nothing", t("mcr.cr.nothing")],
    ["unused", t("mcr.cr.unused")],
    ["all", t("mcr.cr.all")],
  ];
  const shownError = error ?? (unread !== null ? t.err(unread, t("cr.memberCancelFailed")) : null);
  useAnnounce(shownError);
  return (
    <div role="dialog" aria-label={t("mcr.cr.title")} className="mt-2 whitespace-normal rounded-md border border-red-200 bg-red-50 p-2 text-left text-xs text-slate-700">
      <p className="font-medium">{t("cr.memberCancelConfirm", { name: membership.holderName, code: membership.code })}</p>
      <fieldset className="mt-1">
        <legend className="font-medium text-slate-600">{t("mcr.cr.title")}</legend>
        {choices.map(([c, label]) => (
          <label key={c} className="mr-3 inline-flex items-center gap-1">
            <input type="radio" name={`give-back-${membership.id}`} value={c} checked={giveBack === c} onChange={() => setGiveBack(c)} />
            {label}
          </label>
        ))}
      </fieldset>
      {quote ? (
        <>
          <p className="mt-1 font-semibold" aria-live="polite">
            {preview(quote)}
          </p>
          {giveBack !== "nothing" && quote.refunded > 0 && <p className="text-slate-600">{t("mcr.cr.refundedBefore", { amount: money(quote.refunded) })}</p>}
          {giveBack !== "nothing" && quote.amounts[giveBack] > 0 && (
            <p className="text-slate-600">{quote.way === "online" ? t("mcr.cr.wayOnline") : t("mcr.cr.wayCounter")}</p>
          )}
          <p className="text-slate-600">{t("mcr.cr.kept")}</p>
        </>
      ) : (
        !shownError && <p className="mt-1 text-slate-500">{t("c.loading")}</p>
      )}
      {shownError && <p className="mt-1 text-red-700">{shownError}</p>}
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={busy || quote === null}
          onClick={() => void cancelMembership()}
          className="rounded-md border border-red-300 bg-white px-2 py-1 font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
        >
          {t("mcr.cr.confirm")}
        </button>
        <button type="button" onClick={onClose} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-700 hover:bg-slate-50">
          {t("mcr.cr.keep")}
        </button>
      </div>
    </div>
  );
}

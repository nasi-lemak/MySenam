"use client";

import { useCallback, useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { longDate, money } from "@/lib/region";
import type { CloseDownView, CloseLine } from "@/lib/venue-closedown";
import type { StaffPhrase } from "@/lib/staff-i18n";
import { useStaffT } from "./StaffLanguage";
import { StaffDateWords } from "./StaffDateWords";
import { useAskText, useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { useAnnounce } from "./useAnnounce";

const LINE_LABELS: Record<CloseLine, StaffPhrase> = {
  bookings: "vcd.line.bookings",
  credit: "vcd.line.credit",
  passes: "vcd.line.passes",
  memberships: "vcd.line.memberships",
  entries: "vcd.line.entries",
  refunds: "vcd.line.refunds",
  invoices: "vcd.line.invoices",
};

/** What each line's own button does; the lines without one are settled where they are kept, then marked settled. */
const SETTLE_LABELS: Partial<Record<CloseLine, StaffPhrase>> = {
  bookings: "vcd.settle.bookings",
  memberships: "vcd.settle.memberships",
  passes: "vcd.settle.passes",
  refunds: "vcd.settle.refunds",
};

/** Settled from the day after the closing date, while what they are can still be used up to it. */
const AFTER_DATE: readonly CloseLine[] = ["memberships", "passes"];

/**
 * A venue's close-down (ADR 0093; lib/venue-closedown.ts): for the platform owner, starting it with a closing date and a reason,
 * then what the venue owes by type with counts and amounts, the existing paths that settle each, the customers whose credit is
 * refunded by hand, and marking the venue closed; for the venue's managers, the same list to read, and asking the owner to close it.
 */
export function CloseDownPanel({ venueId, venueName, isOwner, onChanged }: { venueId: number; venueName: string; isOwner: boolean; onChanged: () => void }) {
  const t = useStaffT();
  const [view, setView] = useState<CloseDownView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [closedAt, setClosedAt] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  useAnnounce(error);
  const [confirmDialog, ask] = useConfirm();
  const [askDialog, askText] = useAskText();

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/close-down?venueId=${venueId}`, { cache: "no-store" });
    const data = await readJson(res).catch(() => ({}));
    if (!res.ok) setError(t.err(data, t("vn.requestFailed")));
    else setView(data as CloseDownView);
  }, [venueId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(url: string, body: Record<string, unknown> | null, done: (data: Record<string, unknown>) => string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, body === null ? { method: "DELETE" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await readJson(res).catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(t.err(data, t("vn.requestFailed")));
      const said = done(data);
      setNotice(said);
      announce(said);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("vn.requestFailed"));
    } finally {
      setBusy(false);
    }
  }

  const act = (body: Record<string, unknown>, done: (data: Record<string, unknown>) => string) => send("/api/admin/close-down", { venueId, ...body }, done);
  const settledNow = (data: Record<string, unknown>) => {
    const left = Array.isArray(data.left) ? (data.left as { ref: string; why: string }[]) : [];
    return [t("vcd.settledNow", { n: Number(data.settled ?? 0) }), ...left.map((l) => `${l.ref}: ${t.err(l.why)}`)].join(" ");
  };

  if (!view) return error ? <p className="text-sm text-red-700">{error}</p> : null;
  const { state } = view;
  const button = "rounded-md border border-slate-300 px-2 py-1 text-xs font-medium hover:bg-slate-50 disabled:opacity-40";

  return (
    <section aria-label={t("vcd.title")} className="w-full space-y-3 rounded-lg border border-slate-200 bg-white p-3 text-sm">
      <h4 className="font-semibold">{t("vcd.title")}</h4>
      {error && <p className="text-red-700">{error}</p>}
      {notice && <p className="text-emerald-700">{notice}</p>}

      {!state.closedAt && (
        <>
          <p className="text-slate-600">{t("vcd.intro")}</p>
          {state.request && <p className="text-amber-800">{t("vcd.requested", { who: state.request.by, at: state.request.at.slice(0, 10), note: state.request.note ?? "—" })}</p>}
          {isOwner ? (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const yes = await ask({
                  title: t("vcd.startTitle", { name: venueName, date: longDate(closedAt, t.locale) }),
                  body: t("vcd.startBody"),
                  confirmLabel: t("vcd.start"),
                  cancelLabel: t("c.neverMind"),
                  tone: "danger",
                });
                if (!yes) return;
                void act({ action: "start", closedAt, reason }, () => t("vcd.started", { name: venueName, date: closedAt }));
              }}
            >
              <label className="flex flex-col text-xs text-slate-600">
                {t("vcd.date")}
                <input type="date" required value={closedAt} onChange={(e) => setClosedAt(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
                <StaffDateWords value={closedAt} />
              </label>
              <label className="flex flex-1 flex-col text-xs text-slate-600">
                {t("vcd.reason")}
                <input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
              </label>
              <button type="submit" disabled={busy} className="rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-40">
                {t("vcd.start")}
              </button>
            </form>
          ) : state.request ? (
            <p className="text-slate-600">
              {t("vcd.youAsked", { at: state.request.at.slice(0, 10) })}{" "}
              <button disabled={busy} onClick={() => void send(`/api/admin/close-down/request?venueId=${venueId}`, null, () => t("vcd.withdrawn"))} className={button}>
                {t("vcd.withdraw")}
              </button>
            </p>
          ) : (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send("/api/admin/close-down/request", { venueId, note }, () => t("vcd.asked"));
              }}
            >
              <label className="flex flex-1 flex-col text-xs text-slate-600">
                {t("vcd.askNote")}
                <input value={note} onChange={(e) => setNote(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
              </label>
              <button type="submit" disabled={busy} className={button}>
                {t("vcd.ask")}
              </button>
            </form>
          )}
        </>
      )}

      {state.closedAt && (
        <>
          <p className="text-slate-700">
            {t("vcd.startedBy", { date: state.closedAt, by: state.closingBy ?? "", at: (state.closingSince ?? "").slice(0, 10), reason: state.closingReason ?? "" })}
          </p>
          {state.closedMarkedAt && <p className="font-semibold text-slate-700">{t("vcd.closedBy", { by: state.closedMarkedBy ?? "", at: state.closedMarkedAt.slice(0, 10) })}</p>}
          {!isOwner && <p className="text-slate-500">{t("vcd.readOnly")}</p>}
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-slate-500">
                <th className="py-1 pr-2">{t("vcd.lineHead")}</th>
                <th className="py-1 pr-2">{t("vcd.count")}</th>
                <th className="py-1 pr-2">{t("vcd.amount")}</th>
                <th className="py-1 pr-2">{t("vcd.state")}</th>
                {isOwner && !state.closedMarkedAt && <th className="py-1" />}
              </tr>
            </thead>
            <tbody>
              {view.lines.map((l) => {
                const status = l.settled
                  ? t("vcd.marked", { reason: l.settled.reason })
                  : l.credit === "elsewhere"
                    ? t("vcd.elsewhere")
                    : l.credit === "platform"
                      ? t("vcd.platform")
                      : l.done
                        ? t("vcd.done")
                        : t("vcd.owed");
                const settle = SETTLE_LABELS[l.line];
                const waits = AFTER_DATE.includes(l.line) && !state.afterClosingDate;
                return (
                  <tr key={l.line} className="border-t border-slate-100 align-top">
                    <td className="py-1 pr-2">
                      {t(LINE_LABELS[l.line])}
                      {l.line === "invoices" && l.count > 0 && <div className="text-slate-500">{t("vcd.invoicesHow")}</div>}
                      {l.line === "entries" && l.count > 0 && <div className="text-slate-500">{t("vcd.entriesHow")}</div>}
                    </td>
                    <td className="py-1 pr-2">{l.count}</td>
                    <td className="py-1 pr-2">{money(l.amount)}</td>
                    <td className="py-1 pr-2">{status}</td>
                    {isOwner && !state.closedMarkedAt && (
                      <td className="space-x-1 py-1 whitespace-nowrap">
                        {settle && l.count > 0 && (
                          <button
                            disabled={busy || waits}
                            title={waits ? t("vcd.afterDate") : undefined}
                            onClick={() => void act({ action: "settle", line: l.line }, settledNow)}
                            className={button}
                          >
                            {t(settle)}
                          </button>
                        )}
                        {!l.done && (
                          <button
                            disabled={busy}
                            onClick={async () => {
                              const why = await askText({
                                title: t("vcd.markTitle"),
                                label: t("vcd.markLabel"),
                                required: true,
                                multiline: true,
                                confirmLabel: t("vcd.markSettled"),
                                cancelLabel: t("c.neverMind"),
                              });
                              if (why && why.trim()) void act({ action: "markSettled", line: l.line, reason: why.trim() }, () => t("vcd.markedNow"));
                            }}
                            className={button}
                          >
                            {t("vcd.markSettled")}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {isOwner && view.holders.length > 0 && (
            <div>
              <h5 className="font-semibold">{t("vcd.holders")}</h5>
              <ul className="mt-1 space-y-1 text-xs">
                {view.holders.map((h) => (
                  <li key={h.userId} className="flex flex-wrap items-center gap-2">
                    <span>
                      {h.name}
                      {h.email ? ` (${h.email})` : ""}: {money(h.balance)}
                    </span>
                    {!state.closedMarkedAt && (
                      <button
                        disabled={busy || !state.afterClosingDate}
                        title={state.afterClosingDate ? undefined : t("vcd.afterDate")}
                        onClick={async () => {
                          const how = await askText({
                            title: t("vcd.refundTitle", { amount: money(h.balance), name: h.name }),
                            label: t("vcd.refundLabel"),
                            required: true,
                            multiline: true,
                            confirmLabel: t("vcd.refundHand"),
                            cancelLabel: t("c.neverMind"),
                          });
                          if (how && how.trim()) void act({ action: "creditRefunded", userId: h.userId, note: how.trim() }, () => t("vcd.refundedNow", { amount: money(h.balance), name: h.name }));
                        }}
                        className={button}
                      >
                        {t("vcd.refundHand")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {isOwner && !state.closedMarkedAt && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                disabled={busy || !view.mayClose}
                onClick={async () => {
                  const yes = await ask({
                    title: t("vcd.closeTitle", { name: venueName }),
                    body: t("vcd.closeBody"),
                    confirmLabel: t("vcd.close"),
                    cancelLabel: t("c.neverMind"),
                    tone: "danger",
                  });
                  if (yes) void act({ action: "close" }, () => t("vcd.isClosed", { name: venueName }));
                }}
                className="rounded-md bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-40"
              >
                {t("vcd.close")}
              </button>
              {!view.mayClose && <span className="text-xs text-slate-500">{t("vcd.closeWhen", { date: state.closedAt })}</span>}
              {state.mayCallOff && (
                <button
                  disabled={busy}
                  title={t("vcd.callOffWhen")}
                  onClick={async () => {
                    const why = await askText({
                      title: t("vcd.callOffTitle", { name: venueName }),
                      body: t("vcd.callOffBody"),
                      label: t("c.reason"),
                      required: true,
                      multiline: true,
                      confirmLabel: t("vcd.callOff"),
                      cancelLabel: t("c.neverMind"),
                    });
                    if (!why || !why.trim()) return;
                    void act({ action: "callOff", reason: why.trim() }, (data) => {
                      const stopped = Array.isArray(data.renewalsNotRestarted) ? (data.renewalsNotRestarted as { code: string; holderName: string }[]) : [];
                      return [
                        t("vcd.calledOff", { name: venueName, n: Number(data.told ?? 0) }),
                        ...(stopped.length > 0 ? [t("vcd.renewalsNotRestarted", { list: stopped.map((r) => `${r.code} (${r.holderName})`).join(", ") })] : []),
                      ].join(" ");
                    });
                  }}
                  className={button}
                >
                  {t("vcd.callOff")}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {confirmDialog}
      {askDialog}
    </section>
  );
}

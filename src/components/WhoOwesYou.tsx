"use client";

import { useState } from "react";
import { readJson } from "@/lib/read-response";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { money } from "@/lib/region";
import { MOST_FRIENDS, NAME_MAX, shareSums, splitEqually } from "@/lib/share-lists-shared";
import type { ShareListState, ShareListView } from "@/lib/share-lists";
import { StatusPill } from "@/components/StatusPill";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { FormError, invalidProps } from "@/components/ui/FormError";
import { announce } from "@/components/ui/Announcer";
import "@/lib/phrases/account";

/** A line being edited: the amount as typed, so "12." can be on its way to "12.50". */
type Draft = { id?: number; name: string; amount: string; received: boolean };

function draftOf(list: ShareListView | null, paid: number): Draft[] {
  if (list && list.entries.length > 0) return list.entries.map((e) => ({ id: e.id, name: e.name, amount: e.amount.toFixed(2), received: e.received }));
  // A new list starts with one friend, at half of what was paid: the booker and them.
  return splitEqually(paid, [{ name: "", amount: 0 }]).map((l) => ({ name: "", amount: l.amount.toFixed(2), received: false }));
}

function amountOf(d: Draft): number {
  const n = Number(d.amount.replace(",", "."));
  return Number.isFinite(n) ? n : Number.NaN;
}

/**
 * Who owes you (lib/share-lists.ts): the booker's own private list of friends' shares on a booking they paid in full, on
 * the account page. Names or nicknames with an amount each, split equally or adjusted; a share marked received (and
 * undone); what is still to collect. Said plainly to be the booker's note only: it sends nothing, moves no money and is
 * not the venue's record, which *Split the cost* and the venue's receipts and refunds are.
 */
export function WhoOwesYou({ bookingId, initial }: { bookingId: number; initial: ShareListState }) {
  const t = useT();
  const [state, setState] = useState<ShareListState>(initial);
  const [lines, setLines] = useState<Draft[]>(() => draftOf(initial.list, initial.paid));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const list = state.list;
  const basis = list?.basis ?? state.paid;
  const errorId = `owe-error-${bookingId}`;
  const aside = list?.aside ?? null;

  const sums = shareSums(
    basis,
    lines.map((l) => ({ amount: Number.isFinite(amountOf(l)) ? amountOf(l) : 0, received: l.received }))
  );

  function edit(i: number, patch: Partial<Draft>) {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
    setDirty(true);
  }

  async function send(method: "PUT" | "PATCH" | "DELETE", body: unknown, done: (list: ShareListView | null) => string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/my/who-owes/${bookingId}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("owe.failed"));
      const next = (data?.list ?? null) as ShareListView | null;
      setState((s) => ({ ...s, list: next, may: next === null }));
      setLines(draftOf(next, state.paid));
      setDirty(false);
      announce(done(next));
    } catch (err) {
      const message = err instanceof Error ? err.message : t("owe.failed");
      setError(message);
      announce(message);
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    void send("PUT", { entries: lines.map((l) => ({ id: l.id, name: l.name, amount: amountOf(l) })) }, () => t("owe.saved"));
  const mark = (l: Draft, received: boolean) =>
    void send("PATCH", { entryId: l.id, received }, () => t(received ? "owe.marked" : "owe.unmarked", { name: l.name }));
  const takeNew = (now: number) => void send("PATCH", { useAmount: now }, () => t("owe.usedNew", { now: money(now) }));
  async function remove() {
    if (await ask({ title: t("owe.deleteTitle"), body: t("owe.deleteBody"), confirmLabel: t("owe.delete"), cancelLabel: t("dlg.notNow"), tone: "danger" }))
      void send("DELETE", undefined, () => t("owe.deleted"));
  }

  const summary = !list ? t("owe.start") : list.toCollect > 0 ? t("owe.summary", { amount: money(list.toCollect) }) : t("owe.summaryDone");
  const input = "min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-base text-fg focus:border-primary focus:outline-none";

  return (
    <details className="mt-3 rounded-lg border border-line bg-canvas px-3 py-1 text-sm text-fg" data-testid={`who-owes-${bookingId}`}>
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{summary}</summary>
      {confirmDialog}
      <div className="space-y-3 pb-3 pt-1">
        <p className="text-fg-muted" data-testid="who-owes-private">
          {t("owe.private")}
        </p>
        <p>{t("owe.paid", { amount: money(basis) })}</p>
        {state.paidThroughSplit > 0 && <p className="text-fg-muted">{t("owe.viaSplit", { amount: money(state.paidThroughSplit) })}</p>}
        {list?.changed.cancelled && (
          <p role="status" className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 font-medium text-warning" data-testid="who-owes-cancelled">
            {t("owe.cancelled")}
          </p>
        )}
        {list && list.changed.amountNow !== null && (
          <div role="status" className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-warning" data-testid="who-owes-price">
            <p className="font-medium">{t("owe.priceChanged", { now: money(list.changed.amountNow), was: money(list.basis) })}</p>
            {!aside && (
              <Button variant="secondary" size="lg" className="mt-2" busy={busy} onClick={() => takeNew(list.changed.amountNow!)}>
                {t("owe.useNew", { now: money(list.changed.amountNow) })}
              </Button>
            )}
          </div>
        )}
        {aside && <p className="font-medium">{t("owe.aside")}</p>}

        <ul className="space-y-2" aria-label={t("owe.title")}>
          {lines.map((l, i) => (
            <li key={l.id ?? `new-${i}`} className="flex flex-wrap items-center gap-2" data-testid="who-owes-line">
              {l.received || aside ? (
                <>
                  <span className="min-w-0 flex-1 font-medium">{l.name}</span>
                  <span className="tabular-nums">{money(amountOf(l))}</span>
                  {l.received && <StatusPill tone="success">{t("owe.received")}</StatusPill>}
                  {l.received && !aside && (
                    <Button variant="quiet" size="lg" busy={busy} aria-label={t("owe.undoFor", { name: l.name })} onClick={() => mark(l, false)}>
                      {t("owe.undo")}
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <input
                    aria-label={t("owe.nameN", { n: i + 1 })}
                    placeholder={t("owe.name")}
                    maxLength={NAME_MAX}
                    value={l.name}
                    onChange={(e) => edit(i, { name: e.target.value })}
                    className={`${input} min-w-0 flex-1 basis-40`}
                    {...invalidProps(errorId, error)}
                  />
                  <input
                    aria-label={t("owe.amountFor", { n: i + 1 })}
                    inputMode="decimal"
                    value={l.amount}
                    onChange={(e) => edit(i, { amount: e.target.value })}
                    className={`${input} w-24 tabular-nums`}
                    {...invalidProps(errorId, error)}
                  />
                  {l.id !== undefined && (
                    <Button variant="secondary" size="lg" busy={busy} disabled={dirty} aria-label={t("owe.markReceivedFor", { name: l.name })} onClick={() => mark(l, true)}>
                      {t("owe.markReceived")}
                    </Button>
                  )}
                  {lines.length > 1 && (
                    <Button
                      variant="quiet"
                      size="lg"
                      aria-label={t("owe.remove", { n: i + 1 })}
                      onClick={() => {
                        setLines((ls) => ls.filter((_, j) => j !== i));
                        setDirty(true);
                      }}
                    >
                      ✕
                    </Button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>

        <div className="space-y-0.5 tabular-nums" data-testid="who-owes-sums">
          <p className="font-semibold">{t("owe.toCollect", { amount: money(sums.toCollect) })}</p>
          <p className="text-fg-muted">{t("owe.yours", { amount: money(Math.max(0, sums.yours)) })}</p>
          {sums.yours < 0 && <p className="font-medium text-danger">{t("owe.over", { amount: money(basis) })}</p>}
        </div>
        {dirty && lines.some((l) => l.id !== undefined && !l.received) && <p className="text-fg-muted">{t("owe.unsaved")}</p>}
        <FormError id={errorId} message={error} />

        {!aside && <p className="text-xs text-fg-muted">{t("owe.equalNote", { amount: money(basis) })}</p>}
        {!aside && (
          <div className="flex flex-wrap gap-2">
            {lines.length < MOST_FRIENDS && (
              <Button
                variant="secondary"
                size="lg"
                onClick={() => {
                  setLines((ls) => [...ls, { name: "", amount: "0.00", received: false }]);
                  setDirty(true);
                }}
              >
                {t("owe.add")}
              </Button>
            )}
            <Button
              variant="secondary"
              size="lg"
              onClick={() => {
                const even = splitEqually(basis, lines.map((l) => ({ ...l, amount: amountOf(l) })));
                setLines(even.map((l) => ({ ...l, amount: l.amount.toFixed(2) })));
                setDirty(true);
              }}
            >
              {t("owe.equal")}
            </Button>
            <Button variant="primary" size="lg" busy={busy} busyLabel={t("owe.saving")} disabled={!dirty && !!list} onClick={save}>
              {t("owe.save")}
            </Button>
            {list && (
              <Button variant="danger" size="lg" busy={busy} onClick={() => void remove()}>
                {t("owe.delete")}
              </Button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

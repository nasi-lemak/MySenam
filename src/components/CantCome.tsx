"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { readJson } from "@/lib/read-response";
import { withBookingPhone, bookingJsonHeaders } from "@/lib/booking-phone";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { translateError } from "@/lib/i18n";
import type { CantCome as CantComeState } from "@/lib/absence-notices";
import { MakeupChooser } from "@/components/MakeupChooser";
import { PlaceMover } from "@/components/PlaceMover";
import { PlaceRelease } from "@/components/PlaceRelease";

/**
 * "Can't come" on a class place (lib/absence-notices.ts; docs/features/programmes.md#cant-come-to-a-class). Before the venue's
 * free-cancellation time, for whoever booked it, it is the page's own cancel (`onCancel`, with its usual refund and its own
 * confirmation); after it, or for a guardian who did not book it, it tells the venue: the person is marked excused in the
 * register as the customer's word, the place is kept and nothing is refunded, which it says before anything is done. A notice
 * can be taken back until the session starts. By the account (`bookingId`) or by code and number (My Booking). A notice that earned
 * a make-up (lib/class-makeups.ts) says until when, and offers a session to use it in, after the session too (components/MakeupChooser.tsx).
 * Before the cutoff, where the class lets customers move their own place (lib/class-place-moves.ts), it also offers moving it to another
 * session of the same class at the same price, or says why this place is not moved that way (components/PlaceMover.tsx).
 * Separately, where whoever booked a paid place may give it up for this one session for somebody else (lib/class-place-releases.ts), it
 * offers that, says what it does first, and once given up offers taking it back while that is possible (components/PlaceRelease.tsx).
 */
export function CantCome({
  source,
  who,
  onCancel,
  onDone,
  heading,
}: {
  source: { bookingId: number } | { code: string; phone: string };
  /** Whom the place is for, where that is somebody the account books for (a child); the customer themself otherwise. */
  who?: string | null;
  /** The page's own cancellation, for before the cutoff. */
  onCancel?: () => void;
  onDone?: (message: string) => void;
  /** What the place is, shown at the top where the card stands alone (a place given up, listed apart from the bookings still held). */
  heading?: ReactNode;
}) {
  const t = useT();
  const [state, setState] = useState<CantComeState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const byCode = "code" in source;
  const url = byCode ? "/api/bookings/absence" : "/api/my/bookings/absence";
  // By code, the phone goes in its header, never the address (lib/booking-phone.ts, B152).
  const query = byCode ? `code=${encodeURIComponent(source.code)}` : `bookingId=${source.bookingId}`;
  const phone = byCode ? source.phone : null;
  const name = who || t("abs.you");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${url}?${query}`, phone === null ? { cache: "no-store" } : withBookingPhone(phone));
      if (!res.ok) return setState(null);
      setState((await readJson(res)).cantCome as CantComeState);
    } catch {
      setState(null);
    }
  }, [url, query, phone]);
  useEffect(() => {
    void load();
  }, [load]);

  async function send(withdraw: boolean) {
    // Telling the venue is asked first in the page's own dialog: the place is kept and nothing is refunded.
    if (!withdraw && !(await ask({ title: t("abs.confirmTitle", { who: name }), body: t("abs.confirm"), confirmLabel: t("abs.cantCome"), cancelLabel: t("dlg.notNow") }))) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: bookingJsonHeaders(),
        body: JSON.stringify({ ...source, ...(withdraw ? { withdraw: true } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("abs.failed"));
      setState(data.cantCome as CantComeState);
      onDone?.(withdraw ? t("abs.undone") : t("abs.done", { who: name }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("abs.failed"));
    } finally {
      setBusy(false);
    }
  }

  if (!state) return null;
  const makeup = state.makeup ? (
    <MakeupChooser key={`${state.makeup.id}:${state.makeup.status}`} makeup={state.makeup} source={byCode ? source : { account: true }} who={name} onDone={(message) => {
      onDone?.(message);
      void load();
    }} />
  ) : null;
  const after = (message: string) => {
    onDone?.(message);
    void load();
  };
  const release = state.release ? <PlaceRelease key={state.release.status} release={state.release} source={source} who={who} onDone={after} /> : null;
  // Given up for this session (cancelled, so closed): taking it back, while that is possible, or why not.
  if (state.stage === "closed" && state.release?.status === "released")
    return (
      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-slate-700" data-testid="cant-come-released">
        {heading && <p className="mb-1 text-sm font-semibold text-slate-800">{heading}</p>}
        {release}
        {makeup}
      </div>
    );
  // Begun or over: only a make-up the notice earned is left to show.
  if (state.stage === "closed")
    return makeup ? (
      <div className="mt-3" data-testid="cant-come-makeup">
        {makeup}
      </div>
    ) : null;
  // Moving the place instead, before the cutoff where the class lets customers; not once a notice is given for it.
  const mover =
    state.move && !state.noticeGiven ? (
      <PlaceMover move={state.move} source={source} onDone={(message) => {
        onDone?.(message);
        void load();
      }} />
    ) : null;
  if (state.stage === "cancel" && !onCancel && !mover) return null;
  const button = "mt-2 w-full rounded-lg border border-amber-400 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50";
  return (
    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-slate-700" data-testid="cant-come">
      {state.noticeGiven ? (
        <>
          <p className="font-medium text-amber-900">{t("abs.given", { who: name })}</p>
          {/* Once its make-up is used, the notice is not taken back (ABS_MAKEUP_USED). */}
          {state.makeup?.status !== "used" && (
            <button type="button" disabled={busy} onClick={() => void send(true)} className="mt-1 text-xs font-medium text-brand-700 underline disabled:opacity-50">
              {t("abs.undo")}
            </button>
          )}
          {makeup}
          {release}
        </>
      ) : state.stage === "cancel" ? (
        <>
          {onCancel && (
            <>
              <p>{t("abs.beforeCutoff")}</p>
              <button type="button" disabled={busy} onClick={onCancel} className={button}>
                {t("abs.cantCome")}
              </button>
            </>
          )}
          {mover}
        </>
      ) : (
        <>
          <p>{t(state.booker ? "abs.afterCutoff" : "abs.coGuardian", { who: name })}</p>
          <button type="button" disabled={busy} onClick={() => void send(false)} className={button}>
            {t("abs.cantCome")}
          </button>
          {mover}
          {release}
        </>
      )}
      {error && (
        <p role="alert" className="mt-1 font-medium text-red-700">
          {error}
        </p>
      )}
      {confirmDialog}
    </div>
  );
}

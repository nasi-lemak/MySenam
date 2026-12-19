"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readJson } from "@/lib/read-response";
import { makeDetector, type Detect } from "@/lib/qr-detect";
import { readScannedCode } from "@/lib/scan-code";
import { formatMinute } from "@/lib/interval";
import { money } from "@/lib/region";
import { COUNTER_METHODS, type CounterMethod } from "@/lib/types";
import type { StaffPhrase, StaffT } from "@/lib/staff-i18n";
import { useStaffClock, useStaffT } from "./StaffLanguage";

/**
 * *Scan to check in* (ADR 0097, docs/features/venue-operations.md#scanning-a-customers-qr-code): the desk's own check-in
 * (`POST /api/admin/check-in`, the same rules, window and membership warning), fed by the camera or a typed booking code.
 * A booking's QR code carries its check-in token; the server finds the booking, checks this member of staff may act at its
 * venue, and records who checked it in and how (`via`: `scan` or `code`). In already is said, with when and how, and
 * changes nothing. The camera stays on for the next customer; the same code is read again only once it has been out of
 * view for a few seconds.
 *
 * Decoding (lib/qr-detect.ts): the browser's own `BarcodeDetector` where it has one (Chrome on Android), else jsQR,
 * loaded only when the camera starts (iOS Safari and the rest). Nothing is sent but what was read.
 */

/** What a booking looks like on the scanner (the route's `scannedBooking`). */
interface Scanned {
  code: string;
  name: string;
  courtName: string;
  date: string;
  startMin: number;
  endMin: number;
  totalPrice: number;
  /** Paid towards it already (a deposit, players' shares): what is due is the price less this. */
  sharesPaid?: number;
  paymentStatus: string;
}
/** What is still to take at the counter, as the day list's chip says it. */
const dueOf = (b: Scanned) => Math.round((b.totalPrice - (b.sharesPaid ?? 0)) * 100) / 100;
interface Arrival {
  at: string;
  source: string;
  byName: string | null;
  via: "scan" | "code" | null;
  confirmedAt: string | null;
  confirmedByName: string | null;
}
type Outcome =
  | { kind: "ok"; booking: Scanned; arrival: Arrival | null; paidBy?: CounterMethod; payError?: string }
  | { kind: "already"; booking: Scanned | null; arrival: Arrival | null }
  | { kind: "refused"; message: string }
  | { kind: "warn"; lines: string[]; send: Send };
type Send = { token: string } | { code: string };

/** How long the same code must be out of view before it is read again: until then it is the same customer still there. */
export const SAME_CODE_MS = 4000;
/** How often a frame is looked at for a code. */
const FRAME_MS = 200;

/**
 * Somebody on a members' session whose membership no longer covers it (`MV6_DESK_WARNING`): who and why, one line each,
 * as the bookings list and the scanner both say it. Null: not that warning.
 */
export function memberWarningLines(
  t: StaffT,
  data: { code?: string; warnings?: { name: string; date: string; lapse?: { kind: string; until?: string } }[] }
): string[] | null {
  if (data.code !== "MV6_DESK_WARNING" || !Array.isArray(data.warnings)) return null;
  return data.warnings.map((w) =>
    w.lapse?.kind === "ended"
      ? t("mv6.bk.warnEnded", { name: w.name, until: w.lapse.until ?? "", date: w.date })
      : w.lapse?.kind === "cancelled"
        ? t("mv6.bk.warnCancelled", { name: w.name })
        : w.lapse?.kind === "suspended"
          ? t("ms7.bk.warnSuspended", { name: w.name, date: w.date })
          : t("mv6.bk.warnNone", { name: w.name, date: w.date })
  );
}

export function QrCheckIn({ onClose, onCheckedIn }: { onClose: () => void; onCheckedIn?: () => void }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busy = useRef(false);
  const last = useRef<{ text: string; at: number } | null>(null);
  const live = useRef(true);
  const [camera, setCamera] = useState<"off" | "starting" | "on" | "none" | "denied">("off");
  const [typed, setTyped] = useState("");
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [recent, setRecent] = useState<{ code: string; name: string }[]>([]);
  const [paying, setPaying] = useState(false);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamera((c) => (c === "on" || c === "starting" ? "off" : c));
  }, []);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const send = useCallback(
    async (what: Send, via: "scan" | "code", admit?: string) => {
      busy.current = true;
      setSending(true);
      try {
        const res = await fetch("/api/admin/check-in", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...what, via, ...(admit !== undefined ? { admit: true, note: admit } : {}) }),
        });
        const data = await readJson(res);
        if (!live.current) return;
        if (res.ok) {
          const booking = (data.scanned ?? null) as Scanned | null;
          setOutcome(booking ? { kind: "ok", booking, arrival: data.arrival ?? null } : { kind: "refused", message: t("bk.checkInFailed") });
          if (booking) setRecent((r) => [{ code: booking.code, name: booking.name }, ...r.filter((x) => x.code !== booking.code)].slice(0, 8));
          navigator.vibrate?.(80);
          onCheckedIn?.();
          return;
        }
        if (data.code === "CHECKIN_ALREADY") {
          setOutcome({ kind: "already", booking: data.booking ?? null, arrival: data.arrival ?? null });
          navigator.vibrate?.([60, 60, 60]);
          return;
        }
        const lines = admit === undefined ? memberWarningLines(t, data) : null;
        if (lines) {
          setOutcome({ kind: "warn", lines, send: what });
          navigator.vibrate?.([60, 60, 60]);
          return;
        }
        setOutcome({ kind: "refused", message: t.err(data, t("bk.checkInFailed")) });
        navigator.vibrate?.(300);
      } catch {
        if (live.current) setOutcome({ kind: "refused", message: t("bk.checkInFailed") });
      } finally {
        busy.current = false;
        if (live.current) setSending(false);
      }
    },
    [t, onCheckedIn]
  );

  /** What the camera read: once per customer, never while the last is still being checked or decided. */
  const read = useCallback(
    (text: string) => {
      const now = Date.now();
      if (busy.current) return;
      // Still in view: the window starts again from each sighting, so a phone held up is checked in once, however long.
      if (last.current && last.current.text === text && now - last.current.at < SAME_CODE_MS) {
        last.current.at = now;
        return;
      }
      last.current = { text, at: now };
      const scanned = readScannedCode(text);
      if (scanned.kind === "token") return void send({ token: scanned.token }, "scan");
      if (scanned.kind === "code") return void send({ code: scanned.code }, "scan");
      setOutcome({ kind: "refused", message: t(scanned.kind === "poster" ? "qr.poster" : scanned.kind === "counterPromo" ? "qr.counterPromo" : "qr.notBooking") });
      navigator.vibrate?.(300);
    },
    [send, t]
  );

  const holding = outcome?.kind === "warn";
  useEffect(() => {
    if (camera !== "on") return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let detect: Detect | null = null;
    const tick = async () => {
      if (stop) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      try {
        detect ??= await makeDetector();
        // A decision on screen (a membership warning) waits for staff before the next customer.
        if (video && canvas && !busy.current && !holding && video.readyState >= 2) {
          const text = await detect(video, canvas);
          if (text && !stop) read(text);
        }
      } catch {
        // A frame that could not be read is skipped; the next is tried.
      }
      if (!stop) timer = setTimeout(tick, FRAME_MS);
    };
    timer = setTimeout(tick, FRAME_MS);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [camera, read, holding]);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) return setCamera("none");
    setCamera("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (!live.current) return stream.getTracks().forEach((track) => track.stop());
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        // iOS plays a camera inline only when told to, and muted.
        video.setAttribute("playsinline", "true");
        video.muted = true;
        await video.play().catch(() => undefined);
      }
      setCamera("on");
    } catch (err) {
      setCamera(err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError") ? "denied" : "none");
    }
  }

  function submitTyped(e: React.FormEvent) {
    e.preventDefault();
    const scanned = readScannedCode(typed);
    if (scanned.kind === "other" || scanned.kind === "poster" || scanned.kind === "counterPromo") {
      setOutcome({ kind: "refused", message: t(scanned.kind === "poster" ? "qr.poster" : scanned.kind === "counterPromo" ? "qr.counterPromo" : "qr.notBooking") });
      return;
    }
    if (busy.current) return;
    void send(scanned.kind === "token" ? { token: scanned.token } : { code: scanned.code }, "code").then(() => setTyped(""));
  }

  async function takePayment(code: string, via: CounterMethod) {
    if (outcome?.kind !== "ok") return;
    setPaying(true);
    // The amount shown, as the day list sends it: paid towards since (a share, a deposit), the server says what is due now.
    const expectedCounterCents = Math.round(dueOf(outcome.booking) * 100) || undefined;
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, paid: true, via, expectedCounterCents }),
      });
      const data = await readJson(res);
      if (!live.current) return;
      setOutcome((o) =>
        o?.kind === "ok" && o.booking.code === code
          ? res.ok
            ? { ...o, booking: { ...o.booking, paymentStatus: "paid" }, paidBy: via, payError: undefined }
            : { ...o, payError: t.err(data, t("qr.payFailed")) }
          : o
      );
      if (res.ok) onCheckedIn?.();
    } finally {
      if (live.current) setPaying(false);
    }
  }

  const when = (b: Scanned) => `${b.date} ${formatMinute(b.startMin, t.locale)}–${formatMinute(b.endMin, t.locale)}`;
  const how = (a: Arrival): string => {
    if (a.source === "desk") {
      const name = a.byName ?? t("qr.how.someone");
      return a.via === "scan" ? t("qr.how.scan", { name }) : a.via === "code" ? t("qr.how.code", { name }) : t("qr.how.desk", { name });
    }
    if (a.confirmedAt) return t("qr.how.selfConfirmed", { name: a.confirmedByName ?? t("qr.how.someone") });
    return a.source === "door" ? t("qr.how.door") : a.source === "device" ? t("qr.how.device") : t("qr.how.self");
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="qr-title" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" data-testid="qr-check-in">
      <div className="flex max-h-[100dvh] w-full max-w-md flex-col overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="qr-title" className="text-lg font-semibold text-brand-900">
              {t("qr.title")}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">{t("qr.help")}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {t("qr.close")}
          </button>
        </div>

        <div className="relative mt-3 aspect-square w-full overflow-hidden rounded-xl bg-brand-950">
          <video ref={videoRef} className={`h-full w-full object-cover ${camera === "on" ? "" : "hidden"}`} playsInline muted aria-hidden="true" />
          <canvas ref={canvasRef} className="hidden" />
          {camera === "on" ? (
            <>
              <div className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-accent/90" aria-hidden="true" />
              <p className="absolute inset-x-0 bottom-2 text-center text-xs font-medium text-white/90" aria-live="polite">
                {sending ? t("qr.checking") : t("qr.looking")}
              </p>
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white/90">
              {camera === "starting" ? (
                <p>{t("qr.starting")}</p>
              ) : camera === "none" || camera === "denied" ? (
                <p data-testid="qr-camera-problem">{t(camera === "denied" ? "qr.denied" : "qr.noCamera")}</p>
              ) : null}
              {camera !== "starting" && (
                <button type="button" onClick={startCamera} className="rounded-lg bg-accent px-4 py-2 font-semibold text-on-accent shadow-sm hover:brightness-95">
                  {t("qr.start")}
                </button>
              )}
            </div>
          )}
        </div>
        {camera === "on" && (
          <button type="button" onClick={stopCamera} className="mt-2 self-end text-xs font-medium text-brand-700 underline">
            {t("qr.stop")}
          </button>
        )}

        <div aria-live="assertive" className="mt-3">
          {outcome?.kind === "ok" && (
            <div className="rounded-xl border-2 border-accent bg-accent-soft p-3 text-accent-fg" data-testid="qr-ok">
              <p className="text-base font-bold">✓ {t("qr.ok")}</p>
              <p className="mt-0.5 font-medium">{t("qr.line", { name: outcome.booking.name, court: outcome.booking.courtName, time: when(outcome.booking) })}</p>
              <p className="font-mono text-xs">{outcome.booking.code}</p>
              {outcome.booking.paymentStatus === "paid" || dueOf(outcome.booking) <= 0 ? (
                <p className="mt-1 text-sm">
                  {t("qr.paid")}
                  {outcome.paidBy ? ` · ${t("qr.paidBy", { via: t(`bk.via.${outcome.paidBy}` as StaffPhrase) })}` : ""}
                </p>
              ) : (
                <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-amber-900" data-testid="qr-unpaid">
                  <p className="text-sm font-semibold">{t("qr.toPay", { amount: money(dueOf(outcome.booking)) })}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
                    <span>{t("qr.takeBy")}</span>
                    {COUNTER_METHODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={paying}
                        onClick={() => takePayment(outcome.booking.code, m)}
                        className="rounded-md border border-brand-300 bg-white px-2.5 py-1 font-medium text-brand-800 hover:bg-brand-50 disabled:opacity-50"
                      >
                        {t(`bk.via.${m}` as StaffPhrase)}
                      </button>
                    ))}
                  </div>
                  {outcome.payError && <p className="mt-1 text-sm text-red-700">{outcome.payError}</p>}
                </div>
              )}
            </div>
          )}
          {outcome?.kind === "already" && (
            <div className="rounded-xl border-2 border-brand-300 bg-brand-50 p-3 text-brand-900" data-testid="qr-already">
              <p className="text-base font-bold">↺ {t("qr.already")}</p>
              {outcome.booking && (
                <>
                  <p className="mt-0.5 font-medium">{t("qr.line", { name: outcome.booking.name, court: outcome.booking.courtName, time: when(outcome.booking) })}</p>
                  <p className="font-mono text-xs">{outcome.booking.code}</p>
                </>
              )}
              {outcome.arrival && <p className="mt-1 text-sm">{t("qr.arrived", { time: clock.time(outcome.arrival.at), how: how(outcome.arrival) })}</p>}
            </div>
          )}
          {outcome?.kind === "refused" && (
            <div className="rounded-xl border-2 border-red-300 bg-red-50 p-3 text-red-900" data-testid="qr-refused">
              <p className="text-base font-bold">✕ {t("qr.refused")}</p>
              <p className="mt-0.5 text-sm">{outcome.message}</p>
            </div>
          )}
          {outcome?.kind === "warn" && (
            <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-amber-900" data-testid="qr-warn">
              <p className="text-base font-bold">! {t("qr.warn")}</p>
              <p className="mt-0.5 text-sm font-semibold">{t("mv6.bk.warnTitle")}</p>
              <ul className="mt-1 list-disc pl-5 text-sm">
                {outcome.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <WarnDecision t={t} disabled={sending} onAdmit={(note) => send(outcome.send, "token" in outcome.send ? "scan" : "code", note)} onDecline={() => setOutcome(null)} />
            </div>
          )}
        </div>

        <form onSubmit={submitTyped} className="mt-3 flex items-end gap-2">
          <label className="flex-1 text-sm font-medium text-slate-700">
            {t("qr.codeLabel")}
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={t("qr.codePlaceholder")}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase placeholder:normal-case"
              data-testid="qr-code-input"
            />
          </label>
          <button
            type="submit"
            disabled={sending || typed.trim() === ""}
            className="rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {sending ? t("qr.checking") : t("qr.checkIn")}
          </button>
        </form>

        {recent.length > 0 && (
          <div className="mt-3 border-t border-slate-200 pt-2 text-sm" data-testid="qr-recent">
            <p className="font-medium text-slate-700">
              {t("qr.recent")} · {t.plural("qr.count", recent.length)}
            </p>
            <ul className="mt-1 space-y-0.5 text-slate-600">
              {recent.map((r) => (
                <li key={r.code}>
                  <span className="font-mono text-xs">{r.code}</span> {r.name}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/** Admitting somebody the membership warning names: why, kept with the check-in; or not. */
function WarnDecision({ t, disabled, onAdmit, onDecline }: { t: StaffT; disabled: boolean; onAdmit: (note: string) => void; onDecline: () => void }) {
  const [note, setNote] = useState("");
  return (
    <div className="mt-2">
      <p className="text-sm">{t("mv6.bk.admitConfirm")}</p>
      <label className="mt-1 block text-sm">
        {t("mv6.bk.admitNote")}
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2 py-1.5" />
      </label>
      <div className="mt-2 flex gap-2">
        <button type="button" disabled={disabled} onClick={() => onAdmit(note)} className="rounded-lg bg-brand-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50">
          {t("qr.admit")}
        </button>
        <button type="button" onClick={onDecline} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
          {t("qr.dontAdmit")}
        </button>
      </div>
    </div>
  );
}

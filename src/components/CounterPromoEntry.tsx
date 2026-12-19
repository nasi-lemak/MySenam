"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/components/Language";
import { countdown } from "@/components/CounterPromoCode";
import { translateError } from "@/lib/i18n";
import { makeDetector, type Detect } from "@/lib/qr-detect";
import { readJson } from "@/lib/read-response";
import { readCounterCode } from "@/lib/scan-code";
import { money } from "@/lib/region";
import { announce } from "@/components/ui/Announcer";
import "@/lib/phrases/venue";

/**
 * The counter's side of a customer's counter code (lib/counter-promo.ts, ADR 0110; docs/features/pricing.md#first-time-codes):
 * staff type the six digits or scan the customer's QR code (the staff scanner's decoding, lib/qr-detect.ts), the server
 * checks them (`POST /api/admin/counter-promo`: this member of staff, at this venue, counted against a lockout), and a
 * code found shows the customer's first name and initial and the offer, and puts the offer's code on the booking form.
 * The quote prices it; nothing is used until the booking is made. Each refusal says what to do: a wrong code, one
 * expired or replaced, one used, an offer ended, too many wrong codes.
 */

export interface AppliedCounterPromo {
  permissionId: number;
  customer: string;
  promo: { code: string; kind: "percent" | "amount"; value: number };
  endsAt: number;
}

const FRAME_MS = 200;

export default function CounterPromoEntry({
  venueId,
  applied,
  onApplied,
  onCleared,
}: {
  venueId: number;
  applied: AppliedCounterPromo | null;
  onApplied: (applied: AppliedCounterPromo) => void;
  onCleared: () => void;
}) {
  const t = useT();
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [camera, setCamera] = useState<"off" | "on" | "none">("off");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const live = useRef(true);
  const sending = useRef(false);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamera((c) => (c === "on" ? "off" : c));
  }, []);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // While applied, how long it is still good; at nought it is taken off, and staff told why.
  const secondsLeft = applied ? Math.max(0, Math.ceil((applied.endsAt - now) / 1000)) : 0;
  useEffect(() => {
    if (!applied) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [applied]);
  useEffect(() => {
    if (applied && secondsLeft <= 0) {
      onCleared();
      setError(t("err.PROMO_COUNTER_EXPIRED"));
    }
  }, [applied, secondsLeft, onCleared, t]);

  const check = useCallback(
    async (code: string) => {
      if (sending.current) return;
      sending.current = true;
      setBusy(true);
      setError("");
      try {
        const res = await fetch("/api/admin/counter-promo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ venueId, code }),
          cache: "no-store",
        });
        const data = await readJson(res);
        if (!live.current) return;
        if (!res.ok || typeof data.permissionId !== "number") {
          const said = translateError(t, data) || t("form.failed");
          setError(said);
          announce(said);
          return;
        }
        stopCamera();
        setDigits("");
        setNow(Date.now());
        const seconds = typeof data.secondsLeft === "number" ? data.secondsLeft : 0;
        onApplied({ permissionId: data.permissionId, customer: String(data.customer ?? ""), promo: data.promo, endsAt: Date.now() + seconds * 1000 });
        announce(String(data.customer ?? ""));
      } catch {
        if (live.current) setError(t("form.failed"));
      } finally {
        sending.current = false;
        if (live.current) setBusy(false);
      }
    },
    [venueId, t, onApplied, stopCamera]
  );

  // The camera, a frame every so often, until a code is read.
  useEffect(() => {
    if (camera !== "on") return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let detect: Detect | null = null;
    const tick = async () => {
      if (stop) return;
      try {
        detect ??= await makeDetector();
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && !sending.current && video.readyState >= 2) {
          // Only a counter code is sent (another QR code is no wrong guess), and once: the camera stops at the answer.
          const code = readCounterCode((await detect(video, canvas)) ?? "");
          if (code && !stop) {
            stopCamera();
            await check(code);
          }
        }
      } catch {
        // A frame that could not be read is skipped.
      }
      if (!stop) timer = setTimeout(tick, FRAME_MS);
    };
    timer = setTimeout(tick, FRAME_MS);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [camera, check, stopCamera]);

  async function startCamera() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) return setCamera("none");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (!live.current) return stream.getTracks().forEach((track) => track.stop());
      streamRef.current = stream;
      setCamera("on");
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        video.setAttribute("playsinline", "true");
        video.muted = true;
        await video.play().catch(() => undefined);
      }
    } catch {
      setCamera("none");
    }
  }

  if (applied) {
    const offer = t("cpromo.deskOff", { code: applied.promo.code, amount: applied.promo.kind === "percent" ? `${applied.promo.value}%` : money(applied.promo.value) });
    return (
      <div className="basis-full rounded-md border border-emerald-300 bg-emerald-50 p-2 text-emerald-900" data-testid="cpromo-desk-ok">
        <span className="font-semibold">✓ {t("cpromo.deskOk", { name: applied.customer, offer, time: countdown(secondsLeft) })}</span>{" "}
        <button type="button" onClick={onCleared} className="min-h-9 pointer-coarse:min-h-11 font-medium underline">
          {t("cpromo.deskRemove")}
        </button>
      </div>
    );
  }

  const ready = readCounterCode(digits) !== null;
  function submitCode() {
    const code = readCounterCode(digits);
    if (code && !busy) void check(code);
  }
  return (
    <div className="basis-full space-y-1" data-testid="cpromo-desk">
      {/* A group, not a form: this sits inside the booking form (components/BookingBoard.tsx), and a form inside a form
          is dropped by the HTML parser, so its submit would send the booking page itself. Enter here checks the code
          and goes no further. */}
      <div className="flex flex-wrap items-end gap-2" role="group" aria-label={t("cpromo.deskLabel")}>
        <label className="text-xs">
          <span className="block">{t("cpromo.deskLabel")}</span>
          <input
            value={digits}
            onChange={(e) => {
              setDigits(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 7));
              setError("");
            }}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            maxLength={7}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              submitCode();
            }}
            className="block min-h-11 w-36 rounded-md border border-slate-300 px-2 font-mono text-lg tracking-widest"
            data-testid="cpromo-desk-input"
          />
        </label>
        <button type="button" onClick={submitCode} disabled={busy || !ready} className="min-h-11 rounded-md bg-brand-700 px-3 font-semibold text-white disabled:opacity-50">
          {t("cpromo.deskCheck")}
        </button>
        {camera === "on" ? (
          <button type="button" onClick={stopCamera} className="min-h-11 rounded-md border border-slate-300 px-3 font-medium">
            {t("cpromo.deskScanStop")}
          </button>
        ) : (
          <button type="button" onClick={() => void startCamera()} className="min-h-11 rounded-md border border-brand-300 px-3 font-medium text-brand-800">
            {t("cpromo.deskScan")}
          </button>
        )}
      </div>
      <div className={camera === "on" ? "relative w-56 overflow-hidden rounded-lg bg-brand-950" : "hidden"}>
        <video ref={videoRef} className="aspect-square w-full object-cover" playsInline muted aria-hidden="true" />
        <canvas ref={canvasRef} className="hidden" />
        <p className="absolute inset-x-0 bottom-1 text-center text-xs text-white/90">{t("cpromo.deskLooking")}</p>
      </div>
      {camera === "none" && <p className="text-xs text-amber-800">{t("cpromo.deskNoCamera")}</p>}
      {error && (
        <p role="alert" className="text-red-700" data-testid="cpromo-desk-error">
          {error}
        </p>
      )}
      <p className="text-xs text-slate-600">{t("cpromo.deskHint")}</p>
    </div>
  );
}

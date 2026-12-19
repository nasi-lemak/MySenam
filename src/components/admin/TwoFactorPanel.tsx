"use client";

import { readJson } from "@/lib/read-response";
import { useState } from "react";
import type { TwoFactorStatus } from "@/lib/two-factor";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import { announce } from "@/components/ui/Announcer";
import { CopyButton } from "@/components/ui/CopyButton";
import { STAFF_TAP } from "@/components/ui/Button";

/** The recovery codes as a text file to keep: a line saying what they are, then one code a line. */
export function recoveryFile(heading: string, codes: string[]): string {
  return `${heading}\n\n${codes.join("\n")}\n`;
}

/** Hands the browser the codes as a .txt file to save; nothing is sent anywhere. */
function downloadRecovery(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "two-factor-recovery-codes.txt";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * This staff account's two-factor authentication: set up with an authenticator app,
 * recovery codes shown once (to copy or save as a text file), and turned off again where the install allows. The code
 * fields are forms, so Enter sends them, and say they take a one-time code, so a phone offers the one it received.
 */
export function TwoFactorPanel({ status, onChange }: { status: TwoFactorStatus; onChange: (s: TwoFactorStatus) => void }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState<string[] | null>(null);
  // Turning it on is told to the page only once the codes are put away: a page that redraws on the news (the gate that
  // requires two-factor gives way to the dashboard) would otherwise take the codes off screen before anyone saw them.
  const [turnedOn, setTurnedOn] = useState<TwoFactorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useAnnounce(error);

  async function post(body: object) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/auth/two-factor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("tfa.couldNotSave")));
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("tfa.couldNotSave"));
      return null;
    } finally {
      setBusy(false);
    }
  }

  const input = "w-28 rounded-md border border-slate-300 px-2 py-1 text-center font-mono tracking-widest";
  const quiet = `text-xs font-semibold text-brand-700 underline ${STAFF_TAP}`;
  // Setting up takes the app's six digits, so a phone shows its number pad; once on, a recovery code (letters, digits and a
  // dash) is taken too, so the ordinary keyboard.
  const codeField = (digitsOnly: boolean) => (
    <input
      aria-label={t("tfa.code")}
      inputMode={digitsOnly ? "numeric" : "text"}
      autoCapitalize="none"
      autoComplete="one-time-code"
      autoCorrect="off"
      spellCheck={false}
      placeholder="123456"
      value={code}
      onChange={(e) => setCode(e.target.value)}
      className={input}
      data-testid="tfa-code"
    />
  );

  async function renew() {
    const d = await post({ action: "renew", code });
    if (d) {
      setRecovery(d.recoveryCodes);
      announce(t("tfa.recoveryShown"));
      setCode("");
    }
  }

  async function turnOn() {
    const d = await post({ action: "confirm", code });
    if (d) {
      setRecovery(d.recoveryCodes);
      announce(t("tfa.recoveryShown"));
      setSetup(null);
      setCode("");
      setTurnedOn(d.status);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
      <h3 className="font-semibold">{t("tfa.title")}</h3>
      {recovery ? (
        <div className="mt-2 space-y-2">
          <p className="text-emerald-700">
            {t("tfa.recoveryShown")}
          </p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-sm sm:grid-cols-5" data-testid="tfa-recovery">
            {recovery.map((c) => (
              <li key={c} className="rounded bg-slate-50 px-2 py-1">
                {c}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <CopyButton text={recovery.join("\n")} label={t("tfa.copyAll")} copiedLabel={t("c.copied")} failedLabel={t("c.copyFailed")} className={quiet} testId="tfa-copy-all" />
            <button type="button" onClick={() => downloadRecovery(recoveryFile(t("tfa.fileHeading"), recovery))} className={quiet} data-testid="tfa-download">
              {t("tfa.download")}
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setRecovery(null);
              if (turnedOn) {
                setTurnedOn(null);
                onChange(turnedOn);
              }
            }}
            className={`rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white ${STAFF_TAP}`}
            data-testid="tfa-saved"
          >
            {t("tfa.saved")}
          </button>
        </div>
      ) : status.enabled ? (
        <div className="mt-2 space-y-2">
          <p className="text-slate-600">
            {t("tfa.onSince", { date: status.enabledAt ? clock.day(status.enabledAt) : "", n: status.recoveryLeft })}
          </p>
          {/* Two actions take the same code, and new codes void the old ones, so Enter does neither: each is only its own button. */}
          <div className="flex flex-wrap items-center gap-2">
            {codeField(false)}
            <button
              type="button"
              onClick={() => void renew()}
              disabled={busy || !code}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
            >
              {t("tfa.newCodes")}
            </button>
            {!status.required && (
              <button
                type="button"
                disabled={busy || !code}
                onClick={async () => {
                  const d = await post({ action: "disable", code });
                  if (d) {
                    onChange(d.status);
                    setCode("");
                    announce(t("c.saved"));
                  }
                }}
                className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 disabled:opacity-50"
              >
                {t("tfa.turnOff")}
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">{t("tfa.eitherNeeds")}</p>
        </div>
      ) : setup ? (
        <div className="mt-2 space-y-2">
          <p className="text-slate-600">{t("tfa.scan")}</p>
          <p className="text-xs text-slate-500">{t("tfa.apps")}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt={t("tfa.qrAlt")} width={180} height={180} />
          {/* On a phone the QR code is on the phone itself: the same address as a link opens the authenticator app there. */}
          <a href={setup.uri} className={`inline-flex items-center rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 ${STAFF_TAP}`} data-testid="tfa-open-app">
            {t("tfa.openApp")}
          </a>
          <p className="text-xs text-slate-500">
            {t("tfa.typeKey")} <span className="font-mono" data-testid="tfa-key">{setup.secret.match(/.{1,4}/g)?.join(" ")}</span>{" "}
            {/* The key itself, without the spaces it is shown with: what an authenticator app's "enter a key" takes. */}
            <CopyButton text={setup.secret} label={t("tfa.copyKey")} copiedLabel={t("c.copied")} failedLabel={t("c.copyFailed")} className={quiet} testId="tfa-copy-key" />
          </p>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && code.length >= 6) void turnOn();
            }}
          >
            {codeField(true)}
            <button
              type="submit"
              disabled={busy || code.length < 6}
              className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {t("tfa.turnOn")}
            </button>
          </form>
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          <p className="text-slate-600">
            {status.required
              ? t("tfa.required")
              : t("tfa.why")}
          </p>
          <button
            disabled={busy}
            onClick={async () => {
              const d = await post({ action: "start" });
              if (!d) return;
              setSetup({ secret: d.secret, uri: d.uri, qr: d.qr });
              announce(t("tfa.scan"));
            }}
            className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {t("tfa.setUp")}
          </button>
        </div>
      )}
      {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
    </section>
  );
}

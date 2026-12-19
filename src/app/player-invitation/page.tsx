"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { displayClockRange, shortDate } from "@/lib/region";
import type { PlayerInvitationPreview } from "@/lib/player-invitations";
import "@/lib/phrases/games";

type Accepted = { kind: "game"; gameId: number; status: string } | { kind: "group"; groupId: number; name: string };

/**
 * Where an emailed invitation to an open game or a community group lands.
 * Accepting needs an account signed in with the address it was sent to:
 * somebody signed out is sent to sign in, or to make an account, and comes
 * back here. Accepting waits for a deliberate tap. A friend asked to join a
 * game with somebody (`&friend=1`, lib/games.ts joinWithFriend) can also turn
 * it down, which passes on the place kept for them. An account that has not
 * said whether it is 18 or over is asked here, before accepting (ADR 0119).
 */
export default function PlayerInvitationPage() {
  const t = useT();
  const [token, setToken] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Accepted | null>(null);
  const [friend, setFriend] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [preview, setPreview] = useState<PlayerInvitationPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  // What accepting needs first, by the refusal's code (ADR 0119): their age, asked here; or their address confirmed.
  const [needs, setNeeds] = useState<"age" | "confirmEmail" | null>(null);
  const [ageError, setAgeError] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setToken(q.get("token") ?? "");
    setFriend(q.get("friend") === "1");
    void fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => readJson(r))
      .then((me: { user?: unknown }) => setSignedIn(Boolean(me?.user)))
      .catch(() => setSignedIn(false));
  }, []);

  useEffect(() => {
    if (!signedIn || !token) return;
    let live = true;
    setPreview(null);
    setPreviewError(null);
    setNeeds(null);
    void fetch("/api/player-invitations", {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, preview: true }),
    }).then(async res => {
      const data = await readJson(res);
      if (live) setNeeds(needsFor(data?.code));
      if (!res.ok || !data.preview) throw new Error(translateError(t, data) || t("gi7.paymentPreview.loadError"));
      if (live) setPreview(data.preview as PlayerInvitationPreview);
    }).catch(err => { if (live) setPreviewError(err instanceof Error ? err.message : t("gi7.paymentPreview.loadError")); });
    return () => { live = false; };
  }, [signedIn, token, revision, t]);

  async function accept(decline = false) {
    if (busy || (!decline && !preview)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/player-invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(decline ? { token, decline: true } : { token, ...(preview?.kind === "game" ? { termsVersion: preview.version } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        if (data.code === "GAME_INVITATION_TERMS_CHANGED" || needsFor(data.code)) {
          setPreview(null);
          setRevision(n => n + 1);
        }
        throw new Error(translateError(t, data) || t("err.PLAYER_INVITATION_INVALID"));
      }
      if (decline) setDeclined(true);
      else setDone(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("err.PLAYER_INVITATION_INVALID"));
    } finally {
      setBusy(false);
    }
  }

  /** Their age, as they declare it (recorded as declared, never checked, as the preferences page records it), then the invitation read again. */
  async function declareAge(adult: boolean) {
    setBusy(true);
    setAgeError(false);
    try {
      const res = await fetch("/api/my/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adult }) });
      if (!res.ok) throw new Error();
      setRevision(n => n + 1);
    } catch {
      setAgeError(true);
    } finally {
      setBusy(false);
    }
  }

  const back = token ? `/player-invitation?token=${encodeURIComponent(token)}${friend ? "&friend=1" : ""}` : "/player-invitation";
  const link = "block w-full rounded-lg bg-brand-600 py-2.5 text-center font-semibold text-white hover:bg-brand-700";
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-bold">{t("gi7.title")}</h1>
      {token === null || signedIn === null ? null : token === "" ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{t("gi7.noToken")}</p>
      ) : declined ? (
        <p role="status" className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-800">
          {t("gi7.declined")}
        </p>
      ) : done ? (
        <div className="space-y-4">
          <p role="status" className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-800">
            {done.kind === "group"
              ? t("gi7.groupJoined", { g: done.name })
              : done.status === "requested"
                ? t("gi7.asked")
                : done.status === "waitlisted"
                  ? t("gi7.waitlisted")
                  : preview?.kind === "game" && preview.share > 0 && preview.paymentMinutes !== null && done.status === "accepted"
                    ? t("gi7.paymentPreview.pending") : t("gi7.joined")}
          </p>
          <a href={done.kind === "group" ? `/games/groups/${done.groupId}` : `/games?game=${done.gameId}`} className={link}>
            {t(done.kind === "group" ? "gi7.openGroup" : "gi7.openGame")}
          </a>
        </div>
      ) : signedIn ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("gi7.intro")}</p>
          {friend && <p className="text-sm text-slate-600">{t("gi7.friendIntro")}</p>}
          {preview?.kind === "game" && (
            <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm" data-testid="invitation-payment-preview">
              <h2 className="font-semibold">{t("gi7.paymentPreview.review")}</h2>
              <p>{preview.venue} · {shortDate(preview.date, t.locale, true)} · {displayClockRange(preview.startHour * 60, preview.endHour * 60)}</p>
              <p>{preview.courtPaid ? t("games.sum.courtPaid") : preview.share <= 0 ? t("games.sum.payFree") :
                t(preview.payOnline ? "games.sum.payOnline" : "games.sum.payVenue", { amount: preview.share.toFixed(2), venue: preview.venue })}</p>
              {preview.share > 0 && (
                <>
                  <p>{t("games.prejoin.noCharge")}</p>
                  {preview.paymentMinutes !== null && <p>{t("games.prejoin.deadline", { n: preview.paymentMinutes })}</p>}
                  <p>{t("games.prejoin.leave")}</p>
                </>
              )}
            </section>
          )}
          {needs === "age" ? (
            <fieldset className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm" data-testid="invitation-age">
              <legend className="sr-only">{t("prefs.age")}</legend>
              <p>{t("gi7.age.ask")}</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" disabled={busy} onClick={() => void declareAge(true)} className="min-h-11 rounded-lg border border-brand-300 px-4 font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50">{t("prefs.age.adult")}</button>
                <button type="button" disabled={busy} onClick={() => void declareAge(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{t("prefs.age.minor")}</button>
              </div>
              {ageError && <p role="alert" className="text-red-600">{t("gi7.age.error")}</p>}
            </fieldset>
          ) : previewError && (
            <div role="alert" className="space-y-2 text-sm text-red-600">
              <p>{previewError}</p>
              {needs === "confirmEmail"
                ? <a href={`/forgot-password?next=${encodeURIComponent(back)}`} className="underline">{t("gi7.confirmLink")}</a>
                : <button type="button" className="underline" onClick={() => setRevision(n => n + 1)}>{t("gi7.paymentPreview.retry")}</button>}
            </div>
          )}
          {needs !== "age" && <button
            onClick={() => void accept()}
            disabled={busy || !preview}
            className="w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {busy ? t("gi7.accepting") : t("gi7.accept")}
          </button>}
          {friend && (
            <button
              onClick={() => void accept(true)}
              disabled={busy}
              className="w-full rounded-lg border border-brand-300 py-2.5 font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
            >
              {t("gi7.decline")}
            </button>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("gi7.signedOut")}</p>
          <a href={`/login?next=${encodeURIComponent(back)}`} className={link}>
            {t("gi6.signIn")}
          </a>
          <a
            href={`/login?mode=register&next=${encodeURIComponent(back)}`}
            className="block w-full rounded-lg border border-brand-300 py-2.5 text-center font-semibold text-brand-700 hover:bg-brand-50"
          >
            {t("gi6.register")}
          </a>
        </div>
      )}
    </div>
  );
}

/** What the account the invitation was sent to can do before accepting, from the refusal's code (ADR 0119). */
function needsFor(code: unknown): "age" | "confirmEmail" | null {
  return code === "PLAYER_INVITATION_AGE" ? "age" : code === "PLAYER_INVITATION_CONFIRM_EMAIL" ? "confirmEmail" : null;
}

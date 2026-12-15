"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import "@/lib/phrases/games";

type Accepted = { kind: "game"; gameId: number; status: string } | { kind: "group"; groupId: number; name: string };

/**
 * Where an emailed invitation to an open game or a community group lands.
 * Accepting needs an account signed in with the address it was sent to:
 * somebody signed out is sent to sign in, or to make an account, and comes
 * back here. Accepting waits for a deliberate tap. A friend asked to join a
 * game with somebody (`&friend=1`, lib/games.ts joinWithFriend) can also turn
 * it down, which passes on the place kept for them.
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

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setToken(q.get("token") ?? "");
    setFriend(q.get("friend") === "1");
    void fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => readJson(r))
      .then((me: { user?: unknown }) => setSignedIn(Boolean(me?.user)))
      .catch(() => setSignedIn(false));
  }, []);

  async function accept(decline = false) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/player-invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(decline ? { token, decline: true } : { token }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("err.PLAYER_INVITATION_INVALID"));
      if (decline) setDeclined(true);
      else setDone(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("err.PLAYER_INVITATION_INVALID"));
    } finally {
      setBusy(false);
    }
  }

  const back = token ? `/player-invitation?token=${encodeURIComponent(token)}` : "/player-invitation";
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
                  : t("gi7.joined")}
          </p>
          <a href={done.kind === "group" ? `/games/groups/${done.groupId}` : `/games?game=${done.gameId}`} className={link}>
            {t(done.kind === "group" ? "gi7.openGroup" : "gi7.openGame")}
          </a>
        </div>
      ) : signedIn ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("gi7.intro")}</p>
          {friend && <p className="text-sm text-slate-600">{t("gi7.friendIntro")}</p>}
          <button
            onClick={() => void accept()}
            disabled={busy}
            className="w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {busy ? t("gi7.accepting") : t("gi7.accept")}
          </button>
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

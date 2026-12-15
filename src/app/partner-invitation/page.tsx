"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import "@/lib/phrases/competitions";

type Kind = "tournament" | "league" | "ladder";
type Preview = { kind: Kind; event: string; eventId: number; by: string; canActFor: { participantId: number; name: string }[] };

/** Where the event is opened, and what the button says. */
const PAGES: Record<Kind, { path: string; open: "ptn.inv.open" | "ptp.inv.openLeague" | "ptp.inv.openLadder" }> = {
  tournament: { path: "tournaments", open: "ptn.inv.open" },
  league: { path: "leagues", open: "ptp.inv.openLeague" },
  ladder: { path: "ladders", open: "ptp.inv.openLadder" },
};

/**
 * Where an invitation to be a pair's partner lands: a tournament's entry (lib/entry-partners.ts), or a league's or a ladder's
 * place (lib/place-partners.ts), which a declared adult accepts for themselves only. Accepting needs an account that has said it is
 * an adult, signed in with the address it was sent to; somebody signed out is sent to sign in and comes back here. A
 * guardian may accept for somebody they act for instead of themself. Accepting waits for a deliberate tap.
 */
export default function PartnerInvitationPage() {
  const t = useT();
  const [token, setToken] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ kind: Kind; eventId: number; event: string } | null>(null);

  useEffect(() => {
    const tok = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(tok);
    void fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => readJson(r))
      .then(async (me: { user?: unknown }) => {
        setSignedIn(Boolean(me?.user));
        if (me?.user && tok) {
          const res = await fetch(`/api/partner-invitations?token=${encodeURIComponent(tok)}`, { cache: "no-store" });
          const data = await readJson(res);
          if (res.ok) setPreview(data.invitation);
          else setError(translateError(t, data) || data.error);
        }
      })
      .catch(() => setSignedIn(false));
  }, [t]);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/partner-invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...(who ? { participantId: Number(who) } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || data.error);
      setDone(data.partner);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("err.PTN_INVITE_INVALID"));
    } finally {
      setBusy(false);
    }
  }

  const back = token ? `/partner-invitation?token=${encodeURIComponent(token)}` : "/partner-invitation";
  const link = "block w-full rounded-lg bg-brand-600 py-2.5 text-center font-semibold text-white hover:bg-brand-700";
  const input = "rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none";
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-bold">{t("ptn.inv.title")}</h1>
      {token === null || signedIn === null ? null : token === "" ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{t("ptn.inv.noToken")}</p>
      ) : done ? (
        <div className="space-y-4">
          <p role="status" className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-800">
            {t(done.kind === "tournament" ? "ptn.inv.done" : "ptp.inv.done", { t: done.event })}
          </p>
          <a href={`/${PAGES[done.kind].path}/${done.eventId}`} className={link}>
            {t(PAGES[done.kind].open)}
          </a>
        </div>
      ) : signedIn ? (
        <div className="space-y-4">
          {preview && (
            <>
              <p className="text-sm text-slate-600">{t("ptn.inv.intro", { by: preview.by, t: preview.event })}</p>
              {preview.canActFor.length > 0 && (
                <label className="flex flex-col text-xs text-slate-500">
                  {t("ptn.inv.forChild")}
                  <select value={who} onChange={(e) => setWho(e.target.value)} className={input} name="who">
                    <option value="">{t("ptn.inv.me")}</option>
                    {preview.canActFor.map((p) => (
                      <option key={p.participantId} value={p.participantId}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {who && <p className="text-xs text-slate-500">{t("ptn.inv.childNote")}</p>}
              <p className="text-xs text-slate-500">{t(preview.kind === "tournament" ? "ptn.inv.what" : "ptp.inv.what")}</p>
              <button onClick={accept} disabled={busy} className="w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
                {t("ptn.inv.accept")}
              </button>
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("ptn.inv.signIn")}</p>
          <a href={`/login?next=${encodeURIComponent(back)}`} className={link}>
            {t("nav.signIn")}
          </a>
        </div>
      )}
    </div>
  );
}

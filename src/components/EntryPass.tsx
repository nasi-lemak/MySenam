"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { translateError } from "@/lib/i18n";
import { readJson } from "@/lib/read-response";

interface Status {
  offered: boolean;
  venues: string[];
  on: boolean;
  madeAt: string | null;
}

/**
 * *Your entry code* (lib/entry-codes.ts, ADR 0090): the account's personal code as a QR code, for the door or turnstile of a
 * venue where it holds a membership or pass, or has a booking today. Shown on asking, never in an address; *Make a new code*
 * replaces it and the old one stops at once. Nothing is shown where no venue's door takes it for this account (signed out, no
 * door, or a child's own login: a child is let in at the desk).
 */
export default function EntryPass() {
  const t = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [shown, setShown] = useState<{ code: string; qr: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState(false);
  const [confirmDialog, askConfirm] = useConfirm();

  useEffect(() => {
    let live = true;
    fetch("/api/my/entry-code", { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await readJson(res)) as Status) : null))
      .then((s) => live && setStatus(s))
      .catch(() => live && setStatus(null));
    return () => {
      live = false;
    };
  }, []);

  async function ask(fresh: boolean) {
    setBusy(true);
    setError(null);
    setMade(false);
    try {
      const res = await fetch("/api/my/entry-code", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fresh ? { new: true } : {}),
      });
      const data = await readJson(res).catch(() => ({}));
      if (!res.ok) throw new Error(translateError(t, data) || t("ep.failed"));
      setShown({ code: data.code, qr: data.qr });
      setStatus({ offered: data.offered, venues: data.venues, on: data.on, madeAt: data.madeAt });
      setMade(fresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("ep.failed"));
    } finally {
      setBusy(false);
    }
  }

  if (!status?.offered) return null;
  const button = "rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand-500 disabled:opacity-50";
  return (
    <section data-testid="entry-pass" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
      <h2 className="font-semibold">{t("ep.title")}</h2>
      <p className="mt-1 text-slate-600">{t("ep.intro", { venues: status.venues.join(", ") })}</p>
      {shown ? (
        <div className="mt-3 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/svg+xml;utf8,${encodeURIComponent(shown.qr)}`} alt={t("ep.alt")} className="mx-auto h-48 w-48" />
          {made && (
            <p role="status" className="mt-2 text-xs font-medium text-brand-800">
              {t("ep.made")}
            </p>
          )}
          <p className="mt-2 text-xs text-slate-500">{t("ep.child")}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <button type="button" className={button} onClick={() => setShown(null)}>
              {t("ep.hide")}
            </button>
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={async () => {
                if (await askConfirm({ title: t("ep.newTitle"), body: t("ep.newConfirm"), confirmLabel: t("ep.new"), cancelLabel: t("dlg.notNow"), tone: "danger" })) void ask(true);
              }}
            >
              {t("ep.new")}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={`mt-2 ${button}`} disabled={busy} onClick={() => void ask(false)}>
          {t("ep.show")}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-red-700">
          {error}
        </p>
      )}
      {confirmDialog}
    </section>
  );
}

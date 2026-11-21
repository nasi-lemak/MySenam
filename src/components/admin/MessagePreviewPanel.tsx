"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { LOCALE_NAMES, offeredLocales, type Locale } from "@/lib/i18n";
import type { MessagePreview } from "@/lib/notify";
import type { StaffPhrase } from "@/lib/staff-i18n";
import { useStaffT } from "./StaffLanguage";

const KIND: Record<MessagePreview["kind"], StaffPhrase> = {
  booking_confirmed: "mgr.pv.kind.confirmed",
  booking_reminder: "mgr.pv.kind.reminder",
  booking_cancelled: "mgr.pv.kind.cancelled",
};

/**
 * What a customer of this venue receives, read before any customer does: the confirmation, the reminder and the
 * cancellation, by email and on WhatsApp, for a sample booking, in a language chosen (lib/notify.ts `messagePreviews`,
 * written by the same functions as the real messages). It sends nothing, and it is not a check that a message arrives.
 */
export function MessagePreviewPanel({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const languages = offeredLocales();
  const [open, setOpen] = useState(false);
  const [locale, setLocale] = useState<Locale>(languages[0] ?? "en");
  const [shown, setShown] = useState<{ live: boolean; previews: MessagePreview[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(null);
    void (async () => {
      try {
        const res = await fetch(`/api/admin/message-preview?venueId=${venueId}&locale=${locale}`, { cache: "no-store" });
        const body = await readJson(res);
        if (!live) return;
        if (!res.ok) throw new Error(t.err(body, t("mgr.pv.failed")));
        setShown(body);
      } catch (err) {
        if (!live) return;
        setError(err instanceof Error ? err.message : t("mgr.pv.failed"));
        setShown(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [open, venueId, locale, t]);

  return (
    <div className="w-full border-t border-slate-100 pt-2 text-sm">
      <button onClick={() => setOpen(!open)} className="text-xs font-medium text-brand-700 underline">
        {open ? t("mgr.pv.close") : t("mgr.pv.open")}
      </button>
      {open && (
        <div className="mt-2 space-y-3">
          <p className="text-xs text-slate-500">{t("mgr.pv.intro")}</p>
          {shown && !shown.live && <p className="text-xs font-medium text-amber-700">{t("mgr.pv.draft")}</p>}
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            {t("mgr.pv.language")}
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
              className="rounded-md border border-slate-300 px-2 py-1 text-sm"
            >
              {languages.map((l) => (
                <option key={l} value={l}>
                  {LOCALE_NAMES[l]}
                </option>
              ))}
            </select>
          </label>
          {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
          {shown?.previews.map((p) => (
            <section key={p.kind} className="rounded-lg border border-slate-200 p-3" data-testid={`preview-${p.kind}`}>
              <h4 className="text-sm font-semibold text-slate-800">{t(KIND[p.kind])}</h4>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                <div>
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("mgr.pv.email")}</div>
                  <p className="mt-1 text-xs text-slate-500">
                    {t("mgr.pv.subject")} <span className="font-medium text-slate-800">{p.email.subject}</span>
                  </p>
                  <pre lang={locale} className="mt-1 whitespace-pre-wrap rounded-md bg-slate-50 p-2 font-sans text-xs text-slate-800">{p.email.body}</pre>
                </div>
                <div>
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("mgr.pv.whatsapp")}</div>
                  <p className="mt-1 text-xs text-slate-500">{p.whatsapp.sent ? t("mgr.pv.waOn") : t("mgr.pv.waOff")}</p>
                  <pre lang={locale} className="mt-1 whitespace-pre-wrap rounded-md bg-emerald-50 p-2 font-sans text-xs text-slate-800">{p.whatsapp.text}</pre>
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { readJson } from "@/lib/read-response";
import { MAX_SUPPORT_MESSAGE, MIN_SUPPORT_MESSAGE, SUPPORT_TOPICS, type SupportTopic } from "@/lib/support-shared";
import { useStaffT } from "./StaffLanguage";
import { useDashboardVenue } from "./place";

/**
 * *Contact MySenam* for a venue's staff, front desk included (lib/support.ts, `/api/admin/support/contact`): the same case
 * a customer's *Report a problem* makes, marked as from this venue and this member of staff. Replies go to the account's
 * own address. Somebody at several venues says which one it is about, starting on the dashboard's venue.
 */
export function ContactMySenam({ venues, email }: { venues: { id: number; name: string }[]; email: string }) {
  const t = useStaffT();
  // The dashboard's one venue (./place.tsx, B260): the case is about the branch being worked on unless staff say otherwise.
  const [venueId, setVenueId] = useDashboardVenue(venues);
  const [topic, setTopic] = useState<SupportTopic>("app");
  const [bookingCode, setBookingCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/support/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, topic, bookingCode, message }),
      });
      const data = await readJson(res).catch(() => null);
      if (!res.ok) throw new Error(t.err(data, t("spt.c.failed")));
      setSent(typeof data?.ref === "string" ? data.ref : "");
      setMessage("");
      setBookingCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("spt.c.failed"));
    } finally {
      setBusy(false);
    }
  }

  const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none";
  const label = "block text-xs font-medium text-slate-600";
  return (
    <details className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm" data-testid="contact-mysenam">
      <summary className="cursor-pointer font-medium text-slate-700">{t("spt.c.title")}</summary>
      <p className="mt-2 text-slate-600">{t("spt.c.intro", { email })}</p>
      {sent !== null ? (
        <div className="mt-3 space-y-2">
          <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
            {t("spt.c.sent", { ref: sent, email })}
          </p>
          <button type="button" onClick={() => setSent(null)} className="text-sm font-medium text-brand-700 underline">
            {t("spt.c.another")}
          </button>
        </div>
      ) : (
        <form onSubmit={send} className="mt-3 grid gap-3 sm:grid-cols-2">
          {venues.length > 1 && (
            <label className={label}>
              {t("spt.c.venue")}
              <select value={venueId} onChange={(e) => setVenueId(Number(e.target.value))} className={input}>
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={label}>
            {t("spt.c.topic")}
            <select value={topic} onChange={(e) => setTopic(e.target.value as SupportTopic)} className={input}>
              {SUPPORT_TOPICS.map((k) => (
                <option key={k} value={k}>
                  {t(`spt.topic.${k}`)}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            {t("spt.c.code")}
            <input value={bookingCode} onChange={(e) => setBookingCode(e.target.value)} autoComplete="off" className={`${input} font-mono`} />
          </label>
          <label className={`${label} sm:col-span-2`}>
            {t("spt.c.message")}
            <textarea
              required
              minLength={MIN_SUPPORT_MESSAGE}
              maxLength={MAX_SUPPORT_MESSAGE}
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className={input}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-700 sm:col-span-2">
              {error}
            </p>
          )}
          <div className="sm:col-span-2">
            <button disabled={busy} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
              {busy ? t("spt.c.sending") : t("spt.c.send")}
            </button>
          </div>
        </form>
      )}
    </details>
  );
}

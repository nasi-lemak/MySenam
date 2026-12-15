"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { translateError } from "@/lib/i18n";
import { knownContact } from "@/lib/known-contact";
import { MAX_SUPPORT_MESSAGE, MIN_SUPPORT_MESSAGE, SUPPORT_TOPICS, type SupportTopic } from "@/lib/support-shared";
import { useT } from "@/components/Language";
import "@/lib/phrases/for-venues";

/**
 * *Report a problem* to the platform's operator (lib/support.ts), signed in or not: what it is about, an optional booking
 * code, what happened, and an email to reply to. No attachments. The booking code and the topic may come from the address
 * (`?booking=MS-…&topic=booking`, from *Need help with this booking?*); the email is filled from the account or this
 * device's last booking where known, and stays editable.
 */
export default function SupportForm({ booking = "", topic = "booking" }: { booking?: string; topic?: string }) {
  const t = useT();
  const [form, setForm] = useState({
    topic: (SUPPORT_TOPICS as readonly string[]).includes(topic) ? (topic as SupportTopic) : ("booking" as SupportTopic),
    bookingCode: booking,
    message: "",
    email: "",
    website: "",
  });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ ref: string; email: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void knownContact().then((c) => {
      if (live && c?.email) setForm((f) => ({ ...f, email: f.email || c.email }));
    });
    return () => {
      live = false;
    };
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, locale: t.locale }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("sup.failed"));
      setSent({ ref: typeof data.ref === "string" ? data.ref : "", email: form.email });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sup.failed"));
    } finally {
      setSending(false);
    }
  }

  if (sent)
    return (
      <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
        {t("sup.sent", { ref: sent.ref, email: sent.email })}
      </p>
    );

  const input = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none";
  const label = "block text-sm font-medium text-slate-700";
  return (
    <form onSubmit={send} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <label className={label}>
        {t("sup.topic")}
        <select value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value as SupportTopic })} className={input}>
          {SUPPORT_TOPICS.map((k) => (
            <option key={k} value={k}>
              {t(`sup.topic.${k}`)}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        {t("sup.code")}
        <input
          value={form.bookingCode}
          onChange={(e) => setForm({ ...form, bookingCode: e.target.value })}
          placeholder="MS-XXXXXX"
          autoComplete="off"
          className={`${input} font-mono tracking-wider`}
        />
      </label>
      <label className={label}>
        {t("sup.message")}
        <textarea
          required
          minLength={MIN_SUPPORT_MESSAGE}
          maxLength={MAX_SUPPORT_MESSAGE}
          rows={5}
          value={form.message}
          onChange={(e) => setForm({ ...form, message: e.target.value })}
          className={input}
        />
      </label>
      <label className={label}>
        {t("sup.email")}
        <input required type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={input} />
      </label>
      <p className="text-xs text-slate-500">{t("sup.noAttachments")}</p>
      {/* Nobody fills this in but a script. */}
      <input tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className="hidden" />
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button disabled={sending} className="w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
        {sending ? t("sup.sending") : t("sup.send")}
      </button>
    </form>
  );
}

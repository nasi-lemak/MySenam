"use client";

import { readJson } from "@/lib/read-response";
import { bookingJsonHeaders } from "@/lib/booking-phone";
import { announce } from "@/components/ui/Announcer";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { money } from "@/lib/region";
import { mostSplitParts } from "@/lib/court-activities";
import { knownContact } from "@/lib/known-contact";
import type { ShareState } from "@/lib/splits";
import type { Sport } from "@/lib/types";

type Made = { url: string; share: number; paid: number; parts: number; shares: ShareState[] };

function made(data: { url: string; split: { share: number; paid: number; parts: number }; shares?: ShareState[] }): Made {
  return { url: data.url, share: data.split.share, paid: data.split.paid, parts: data.split.parts, shares: data.shares ?? [] };
}

/**
 * The booker's side: how many ways (ten, or as many as the activity's game takes: `mostSplitParts`), the link to send,
 * and, once split, who has paid each share by the name they gave, or not yet (lib/splits.ts `sharesOf`). Only the
 * booker sees it: it is fetched with the booking's code and number.
 */
export function SplitCost({ code, phone, total, venueName, date, sport, bookingLink }: { code: string; phone: string; total: number; venueName: string; date: string; sport?: Sport; bookingLink?: string | null }) {
  const t = useT();
  // The booking's signed link where the page has it (the confirmation just after booking): the code and number alone do
  // not prove a booking is the booker's (lib/booking-management.ts); elsewhere the page's held link or the account does.
  const token = bookingLink ? (new URL(bookingLink, "https://link.invalid").searchParams.get("t") ?? undefined) : undefined;
  const most = mostSplitParts(sport);
  const [parts, setParts] = useState(2);
  const [link, setLink] = useState<Made | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Listed, or matched, with an opposing team paying half (components/Opponents.tsx says so): no split of the booker's own.
  const [waits, setWaits] = useState(false);
  const share = Math.floor((total / parts) * 100) / 100;

  // A split made before (on the confirmation, another visit): its link and who has paid.
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await fetch("/api/bookings/split/shares", {
          method: "POST",
          headers: bookingJsonHeaders(),
          body: JSON.stringify({ code, phone, token }),
        });
        if (!res.ok) return;
        const data = await readJson(res);
        if (live && data?.waits === "opponent") setWaits(true);
        if (live && data?.split) {
          setLink(made(data));
          setParts(data.split.parts);
        }
      } catch {
        // Nothing shown: the booker can still split it.
      }
    })();
    return () => {
      live = false;
    };
  }, [code, phone, token]);

  async function make() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings/split", {
        method: "POST",
        headers: bookingJsonHeaders(),
        body: JSON.stringify({ code, phone, parts, token }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("split.makeFailed"));
      setLink(made(data));
      // The link to send appears: said, with the message it goes with.
      announce(t("ann.done"));
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : t("split.makeFailed");
      setError(message);
      announce(message);
    } finally {
      setBusy(false);
    }
  }

  if (waits) return null;
  const message = link ? t("split.message", { venue: venueName, date, share: money(link.share), link: link.url }) : "";
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-700">
      <p className="font-semibold">{t("split.title")}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          {t("split.ways")}
          <select value={parts} onChange={(e) => setParts(Number(e.target.value))} className="rounded-md border border-slate-300 px-2 py-1">
            {Array.from({ length: Math.max(most, parts) - 1 }, (_, i) => i + 2).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={busy} onClick={() => void make()} className="rounded-md border border-brand-600 px-3 py-1 font-medium text-brand-700 disabled:opacity-50">
          {t("split.make")}
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-600">{t("split.each", { share: money(share), rest: money(Math.round((total - share * (parts - 1)) * 100) / 100) })}</p>
      <p className="mt-1 text-xs text-amber-800">{t("split.terms")}</p>
      {error && <p className="mt-2 text-rose-700">{error}</p>}
      {link && (
        <div className="mt-2 space-y-1">
          <p>{t("split.link")}</p>
          <p className="break-all rounded bg-slate-50 p-2 font-mono text-xs">{link.url}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="font-medium text-brand-700 underline" onClick={() => void navigator.clipboard?.writeText(link.url)}>
              {t("split.copy")}
            </button>
            <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener" className="font-medium text-brand-700 underline">
              {t("split.whatsapp")}
            </a>
          </div>
          <p className="text-xs text-slate-500">{t("split.progress", { paid: link.paid, of: link.parts - 1 })}</p>
          {link.shares.length > 0 && (
            <ul className="space-y-0.5 text-xs" data-testid="split-shares" aria-label={t("split.sharesTitle")}>
              {link.shares.map((s, i) => (
                <li key={i} className={s.paid ? "text-emerald-800" : "text-slate-500"}>
                  {s.paid
                    ? s.name
                      ? t("split.sharePaidBy", { n: i + 1, name: s.name })
                      : t("split.sharePaid", { n: i + 1 })
                    : t("split.shareOpen", { n: i + 1 })}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** A friend's side: name and number, then the venue's payment page. */
export function SplitPay({ token }: { token: string }) {
  const t = useT();
  const [who, setWho] = useState({ name: "", phone: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The friend's own details: from their account, or from this device's last booking; only fields still empty.
  useEffect(() => {
    let live = true;
    void knownContact().then((c) => {
      if (live && c) setWho((w) => ({ name: w.name || c.name, phone: w.phone || c.phone, email: w.email || c.email }));
    });
    return () => {
      live = false;
    };
  }, []);
  const input = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const res = await fetch(`/api/split/${token}/pay`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(who),
        }).catch(() => null);
        const data = res ? await readJson(res).catch(() => ({})) : {};
        if (res?.ok && data.url) window.location.href = data.url;
        else {
          // Said in the friend's language by its code (lib/payments.ts `startSplitPayment`); the general failure where there is none.
          const message = (res && !res.ok ? translateError(t, data) : "") || t("pay.failed");
          setError(message);
          announce(message);
          setBusy(false);
        }
      }}
    >
      {/* Labelled in sight, as the booking form is: a placeholder that goes once typed in is no label. */}
      <label className="block text-sm font-medium text-slate-700">
        {t("form.name")}
        <input required minLength={2} autoComplete="name" placeholder={t("auth.namePlaceholder")} value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} className={`mt-1 ${input}`} />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        {t("form.phone")}
        <input required type="tel" inputMode="tel" autoComplete="tel" placeholder={t("auth.phonePlaceholder")} value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} className={`mt-1 ${input}`} />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        {t("split.email")}
        <input type="email" autoComplete="email" placeholder={t("auth.emailPlaceholder")} value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} className={`mt-1 ${input}`} />
      </label>
      <p className="text-xs text-slate-500">{t("split.nameShown")}</p>
      {error && <p className="text-rose-700" data-testid="split-pay-error">{error}</p>}
      <button type="submit" disabled={busy} className="w-full rounded-md bg-brand-600 py-2 font-semibold text-white disabled:opacity-50">
        {busy ? t("split.paying") : t("split.pay")}
      </button>
    </form>
  );
}

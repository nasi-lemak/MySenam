"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readJson } from "@/lib/read-response";
import type { SupportCase } from "@/lib/support";
import { SUPPORT_STATUSES, type SupportStatus } from "@/lib/support-shared";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { announce } from "@/components/ui/Announcer";

/** The dashboard's own address for a booking: its venue's day list, the booking picked out (components/admin/BookingsTab.tsx). */
export function bookingLink(b: { code: string; date: string; venueId: number }): string {
  return `/admin?tab=bookings&venue=${b.venueId}&date=${encodeURIComponent(b.date)}&found=${encodeURIComponent(b.code)}`;
}

/**
 * The platform owner's support queue (lib/support.ts, `/api/admin/support`): cases by status (open, waiting for the
 * person, closed), each with what it is about, who sent it and where replies go, the booking it names with a link to it,
 * what was replied and noted, a box to email a reply or keep an internal note, and close or reopen.
 */
export function SupportQueue() {
  const t = useStaffT();
  const clock = useStaffClock();
  const [status, setStatus] = useState<SupportStatus>("open");
  const [cases, setCases] = useState<SupportCase[] | null>(null);
  const [counts, setCounts] = useState<Record<SupportStatus, number>>({ open: 0, waiting: 0, closed: 0 });
  const [replyTo, setReplyTo] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Only the latest read is shown: a slower answer for a tab left since (a reload after a reply, then a click on
  // another tab) never overwrites the tab now open.
  const latest = useRef(0);
  const load = useCallback(
    async (which: SupportStatus) => {
      const asked = ++latest.current;
      setError(null);
      try {
        const res = await fetch(`/api/admin/support?status=${which}`, { cache: "no-store" });
        const data = await readJson(res).catch(() => null);
        if (asked !== latest.current) return;
        if (!res.ok) throw new Error(t.err(data, t("spt.q.loadFailed")));
        setCases((data?.cases ?? []) as SupportCase[]);
        if (data?.counts) setCounts(data.counts);
        setReplyTo(data?.replyTo !== false);
      } catch (err) {
        if (asked !== latest.current) return;
        setError(err instanceof Error ? err.message : t("spt.q.loadFailed"));
      }
    },
    [t]
  );

  useEffect(() => {
    void load(status);
  }, [load, status]);

  async function act(id: number, body: Record<string, unknown>): Promise<boolean> {
    setError(null);
    const res = await fetch("/api/admin/support", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...body }),
    });
    const data = await readJson(res).catch(() => null);
    if (!res.ok) {
      setError(t.err(data, t("spt.q.failed")));
      return false;
    }
    await load(status);
    announce(t("c.saved"));
    return true;
  }

  return (
    <details className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" data-testid="support-queue">
      <summary className="cursor-pointer font-semibold text-slate-800">
        {t("spt.q.title")}
        <span className="font-normal text-slate-500">
          {" · "}
          {t.plural("spt.q.openCount", counts.open)}
        </span>
      </summary>
      <p className="mt-2 text-slate-600">{t("spt.q.intro")}</p>
      {!replyTo && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{t("spt.q.noMailbox")}</p>}
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={t("spt.q.title")}>
        {SUPPORT_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(s)}
            aria-pressed={status === s}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              status === s ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-brand-400"
            }`}
          >
            {t(`spt.q.tab.${s}`, { n: counts[s] })}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
      {cases && cases.length === 0 && <p className="mt-3 text-slate-500">{t("spt.q.none")}</p>}
      {cases && cases.length > 0 && (
        <ul className="mt-3 space-y-3">
          {cases.map((c) => (
            <CaseCard key={c.id} item={c} when={(at) => clock.when(at, c.venue?.id)} act={act} />
          ))}
        </ul>
      )}
    </details>
  );
}

function CaseCard({ item: c, when, act }: { item: SupportCase; when: (at: string) => string; act: (id: number, body: Record<string, unknown>) => Promise<boolean> }) {
  const t = useStaffT();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (body: Record<string, unknown>, clears = false) => {
    setBusy(true);
    const ok = await act(c.id, body);
    if (ok && clears) setText("");
    setBusy(false);
  };
  const from = c.fromStaff
    ? t("spt.q.fromStaff", { name: c.fromStaff, venue: c.venue?.name ?? "—" })
    : c.signedIn
      ? t("spt.q.fromSignedIn")
      : t("spt.q.fromGuest");
  const button = "rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-50";
  return (
    <li className="rounded-lg border border-slate-200 px-3 py-2" data-testid={`support-case-${c.id}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">
          <span className="font-mono">{c.ref}</span> · {t(`spt.topic.${c.topic}`)}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            c.status === "open" ? "bg-amber-100 text-amber-900" : c.status === "waiting" ? "bg-sky-100 text-sky-900" : "bg-slate-100 text-slate-600"
          }`}
        >
          {t(`spt.status.${c.status}`)}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {from} · {t("spt.q.received", { when: when(c.createdAt) })}
        {c.closedAt && <> · {t("spt.q.closedOn", { when: when(c.closedAt) })}</>}
      </p>
      {c.venue && !c.fromStaff && <p className="text-xs text-slate-500">{t("spt.q.venue", { venue: c.venue.name })}</p>}
      {c.email && <p className="text-xs text-slate-500">{t("spt.q.replyTo", { email: c.email })}</p>}
      {c.booking ? (
        <p className="mt-1 text-xs">
          {t("spt.q.booking", { code: c.booking.code, venue: c.booking.venueName, date: c.booking.date })}{" "}
          <a href={bookingLink(c.booking)} className="font-medium text-brand-700 underline">
            {t("spt.q.openBooking")}
          </a>
        </p>
      ) : (
        c.bookingCode && <p className="mt-1 text-xs text-slate-600">{t("spt.q.noBooking", { code: c.bookingCode })}</p>
      )}
      {c.erased ? (
        <p className="mt-2 text-slate-500">{t("spt.q.erased")}</p>
      ) : (
        <p className="mt-2 whitespace-pre-wrap text-slate-800">{c.message}</p>
      )}
      {c.entries.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {c.entries.map((e) => (
            <li key={e.id} className={`rounded-md px-2 py-1.5 ${e.kind === "note" ? "bg-amber-50" : "bg-slate-50"}`}>
              <p className="text-xs text-slate-500">
                {t(e.kind === "note" ? "spt.q.note" : "spt.q.reply", { name: e.author ?? t("spt.q.someone"), when: when(e.createdAt) })}
              </p>
              <p className="whitespace-pre-wrap text-slate-800">{e.body}</p>
            </li>
          ))}
        </ul>
      )}
      <label className="mt-2 block text-xs font-medium text-slate-600">
        {t("spt.q.text")}
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        {c.email && (
          <>
            <button type="button" disabled={busy || !text.trim()} onClick={() => run({ action: "reply", text }, true)} className={`${button} bg-brand-600 text-white hover:bg-brand-700`}>
              {t("spt.q.send")}
            </button>
            {c.status !== "closed" && (
              <button
                type="button"
                disabled={busy || !text.trim()}
                onClick={() => run({ action: "reply", text, close: true }, true)}
                className={`${button} bg-white text-brand-700 ring-1 ring-brand-300 hover:bg-brand-50`}
              >
                {t("spt.q.sendClose")}
              </button>
            )}
          </>
        )}
        <button type="button" disabled={busy || !text.trim()} onClick={() => run({ action: "note", text }, true)} className={`${button} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50`}>
          {t("spt.q.addNote")}
        </button>
        {c.status === "closed" ? (
          <button type="button" disabled={busy} onClick={() => run({ action: "status", status: "open" })} className={`${button} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50`}>
            {t("spt.q.reopen")}
          </button>
        ) : (
          <>
            {c.status === "open" && (
              <button type="button" disabled={busy} onClick={() => run({ action: "status", status: "waiting" })} className={`${button} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50`}>
                {t("spt.q.markWaiting")}
              </button>
            )}
            {c.status === "waiting" && (
              <button type="button" disabled={busy} onClick={() => run({ action: "status", status: "open" })} className={`${button} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50`}>
                {t("spt.q.reopen")}
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => run({ action: "status", status: "closed" })} className={`${button} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50`}>
              {t("spt.q.close")}
            </button>
          </>
        )}
      </div>
    </li>
  );
}

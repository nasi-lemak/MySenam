"use client";

import { readJson } from "@/lib/read-response";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { intlTag, isoOffset, region } from "@/lib/region";
import type { Locale } from "@/lib/i18n";
import type { StaffText } from "@/lib/staff-text";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import { announce } from "@/components/ui/Announcer";
import { useTabName } from "./TabNames";
import type { DashboardTab } from "@/lib/guide/shell";

/* ---------------- First run ---------------- */

interface DemoState {
  empty: boolean;
  seededOn: string | null;
  runsTo: string | null;
  stale: boolean;
  refreshable: boolean;
}

/** A yyyy-mm-dd as a Malaysian would read it. */
function readable(date: string, locale: Locale): string {
  return new Date(`${date}T00:00:00${isoOffset()}`).toLocaleDateString(intlTag(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: region().timeZone,
  });
}

/** A phrase with elements (the tabs it names, as buttons to them) where its `{name}` placeholders are. */
function withElements(text: string, parts: Record<string, ReactNode>): ReactNode[] {
  return text.split(/\{(\w+)\}/).map((piece, i) => (i % 2 ? <Fragment key={i}>{parts[piece] ?? `{${piece}}`}</Fragment> : piece));
}

/**
 * What an empty install — or a demo that has aged out — says for itself.
 *
 * A fresh MySenam has venues and courts and nothing else, so every tab opens
 * blank and a newcomer has no idea which of the eight to start with. The offer
 * to fill it appears only while nothing has been sold — the moment a real
 * booking exists it is gone for good, which is also what stops demo customers
 * ever appearing in a working venue's day list.
 *
 * The demo is written against the day it was loaded, so it runs out. When it
 * does, this offers to move it onto today instead of leaving somebody looking
 * at an empty day list and concluding the software does not work.
 */
export function FirstRun({ onSeeded, onGo }: { onSeeded: () => void; /** Changes the dashboard's tab: each tab named here is then a button to it. */ onGo?: (tab: DashboardTab) => void }) {
  const t = useStaffT();
  // Each tab by the name on this account's tab bar (B92), and a button to it where the tab can be changed from here.
  const tabName = useTabName();
  const tabLink = (tab: DashboardTab) =>
    onGo ? (
      <button type="button" onClick={() => onGo(tab)} className="font-semibold text-brand-700 underline hover:text-brand-800">
        {tabName(tab)}
      </button>
    ) : (
      <strong>{tabName(tab)}</strong>
    );
  const [state, setState] = useState<DemoState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const [done, setDone] = useState<{ bookings: number; extras: string[]; extraPhrases?: StaffText[]; failed?: string[]; failedPhrases?: StaffText[] } | null>(null);
  // A reload throws data away. Cheap to confirm, expensive to mis-click.
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    fetch("/api/admin/demo", { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((d) => setState(d))
      .catch(() => setState(null));
  }, []);

  async function loadDemo(refresh = false) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("fr.couldNotLoad")));
      setDone({ bookings: data.bookings, extras: data.extras, extraPhrases: data.extraPhrases, failed: data.failed, failedPhrases: data.failedPhrases });
      setState(null);
      announce(t("fr.written", { n: data.bookings }));
      onSeeded();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fr.couldNotLoad"));
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
        <p className="text-sm font-semibold text-emerald-900">
          {t("fr.written", { n: done.bookings })}
        </p>
        <p className="mt-1 text-sm text-emerald-800">
          {withElements(t("fr.doneNext", { extras: done.extras.map((e, i) => t.say(done.extraPhrases?.[i], e)).join(t("srv.list.comma")) }), {
            reports: tabLink("reports"),
            bookings: tabLink("bookings"),
          })}
        </p>
        {/* What the demo tried and was refused is said, never passed off as made. */}
        {done.failed && done.failed.length > 0 && (
          <p className="mt-1 text-sm text-amber-900" data-testid="demo-not-made">
            {t("fr.notMade", { list: done.failed.map((e, i) => t.say(done.failedPhrases?.[i], e)).join(t("srv.list.comma")) })}
          </p>
        )}
      </div>
    );

  if (state?.stale && state.refreshable)
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5">
        <h2 className="text-base font-bold text-amber-900">{t("fr.runOut")}</h2>
        <p className="mt-1 max-w-2xl text-sm text-amber-900/85">
          {t("fr.runOutBody", {
            written: state.seededOn ? readable(state.seededOn, t.locale) : t("fr.earlierDay"),
            runsTo: state.runsTo ? readable(state.runsTo, t.locale) : t("fr.datePast"),
          })}
        </p>
        {confirming ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              onClick={() => loadDemo(true)}
              disabled={busy}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {busy ? t("fr.rewriting") : t("fr.confirmReload")}
            </button>
            <button
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="rounded-lg px-3 py-2 text-sm font-medium text-amber-900 underline disabled:opacity-50"
            >
              {t("fr.leaveIt")}
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            className="mt-3 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
          >
            {t("fr.reload")}
          </button>
        )}
        <p className="mt-2 text-xs text-amber-900/70">
          {t("fr.reloadWarning")}
        </p>
        {error && <p className="mt-3 text-sm font-medium text-red-700">{error}</p>}
      </div>
    );

  if (state?.empty !== true) return null;

  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50/70 px-4 py-4">
      <h2 className="text-base font-bold text-brand-900">{t("fr.empty")}</h2>
      <p className="mt-1 max-w-2xl text-sm text-brand-900/80">
        {t("fr.emptyBody")}
      </p>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-brand-200 bg-white p-3.5">
          <p className="text-sm font-semibold">{t("fr.justLooking")}</p>
          <p className="mt-1 text-sm text-slate-600">
            {t("fr.demoBody")}
          </p>
          <button
            onClick={() => loadDemo()}
            disabled={busy}
            className="mt-3 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {busy ? t("fr.writing") : t("fr.loadDemo")}
          </button>
          <p className="mt-2 text-xs text-slate-500">
            {t("fr.demoNote")}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-sm font-semibold">{t("fr.realVenue")}</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>{withElements(t("fr.step1"), { tab: tabLink("venues") })}</li>
            <li>{withElements(t("fr.step2"), { tab: tabLink("courts") })}</li>
            <li>{withElements(t("fr.step3"), { tab: tabLink("venues") })}</li>
          </ol>
          <p className="mt-2 text-xs text-slate-500">
            {t("fr.demoVenues")}
          </p>
        </div>
      </div>

      {error && <p className="mt-3 text-sm font-medium text-red-700">{error}</p>}
    </div>
  );
}

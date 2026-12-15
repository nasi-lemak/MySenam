"use client";

import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import type { T } from "@/lib/i18n";
import type { MatchAction, MyMatch } from "@/lib/my-matches";
import { formatMinute } from "@/lib/interval";
import { shortDate } from "@/lib/region";
import { downloadMatchIcs, matchCalendarInfo } from "@/lib/match-calendar";
import type { MatchFeedStatus } from "@/lib/match-feed";
import "@/lib/phrases/account";

/** A due date ("2026-12-01") or a due moment (ISO), as the reader writes it. */
function dueText(t: T, by: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(by)) return shortDate(by, t.locale, true);
  const at = new Date(by);
  return Number.isNaN(at.getTime()) ? by : `${shortDate(by.slice(0, 10), t.locale, true)} ${at.toLocaleTimeString(t.locale === "en" ? "en-GB" : t.locale, { hour: "2-digit", minute: "2-digit" })}`;
}

function actionText(t: T, a: MatchAction): string {
  switch (a.kind) {
    case "confirm":
      return a.by ? t("ym.action.confirm", { by: dueText(t, a.by) }) : t("ym.action.confirmNoBy");
    case "respond":
      return a.by ? t("ym.action.respond", { by: dueText(t, a.by) }) : t("ym.action.respondNoBy");
    case "arrange":
      return a.by ? t("ym.action.arrange", { by: dueText(t, a.by) }) : t("ym.action.arrangeNoBy");
    case "waiting":
      return t("ym.action.waiting");
    case "report":
      return t("ym.action.report");
    case "disputed":
      return t("ym.action.disputed");
    case "venue":
      return t("ym.action.venue");
    default:
      return t("ym.action.play");
  }
}

type Feed = MatchFeedStatus & { url: string | null };
const OFF: Feed = { on: false, madeAt: null, expiresAt: null, lapsed: false, url: null };

/**
 * *Subscribe in your calendar* (lib/match-feed.ts): the account's own feed address, made or shown again on asking, with
 * *Copy*, a warning that anybody with it sees these matches, until when it works, and *Stop this address*.
 */
function MatchFeed({ feed, onChange }: { feed: Feed; onChange: (f: Feed) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [stopped, setStopped] = useState(false);
  const ask = async (method: "POST" | "DELETE") => {
    setBusy(true);
    setFailed(false);
    setCopied(false);
    try {
      const res = await fetch("/api/my/matches/feed", { method, cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      onChange({ ...OFF, ...(await readJson(res)) });
      setStopped(method === "DELETE");
      // What the panel now says: the feed stopped, or made with its warning (a failure is an alert).
      announce(method === "DELETE" ? t("ym.feed.stopped") : `${t("ann.done")} ${t("ym.feed.warning")}`);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const button = "rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand-500 disabled:opacity-50";
  const live = feed.on && !feed.lapsed && feed.url;
  return (
    <div data-testid="match-feed" className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
      <p className="text-slate-600">{t("ym.feed.intro")}</p>
      {live ? (
        <div className="mt-2 space-y-2">
          <label className="block text-xs font-medium text-slate-700">
            {t("ym.feed.address")}
            <input readOnly value={feed.url!} onFocus={(e) => e.currentTarget.select()} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs" />
          </label>
          <p className="font-medium text-amber-800">{t("ym.feed.warning")}</p>
          {feed.expiresAt && <p className="text-slate-500">{t("ym.feed.until", { date: shortDate(feed.expiresAt.slice(0, 10), t.locale, true) })}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => void navigator.clipboard?.writeText(feed.url!).then(() => setCopied(true), () => setCopied(false))}>
              {copied ? t("ym.feed.copied") : t("ym.feed.copy")}
            </button>
            <button type="button" className={button} disabled={busy} onClick={() => void ask("DELETE")}>
              {t("ym.feed.stop")}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          {stopped && <p className="text-slate-600">{t("ym.feed.stopped")}</p>}
          {feed.on && feed.lapsed && <p className="font-medium text-amber-800">{t("ym.feed.lapsed")}</p>}
          {feed.on && !feed.lapsed && <p className="text-slate-600">{t("ym.feed.hidden")}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => void ask("POST")}>
              {feed.on ? t("ym.feed.new") : t("ym.feed.make")}
            </button>
            {feed.on && !feed.lapsed && (
              <button type="button" className={button} disabled={busy} onClick={() => void ask("DELETE")}>
                {t("ym.feed.stop")}
              </button>
            )}
          </div>
        </div>
      )}
      {failed && <p role="alert" className="mt-2 text-red-700">{t("ym.feed.failed")}</p>}
    </div>
  );
}

/**
 * "Your matches" on the account page (lib/my-matches.ts): every match the account plays or answers for, its own and
 * those of people it acts for, soonest first, each with what is waiting on it, a link to it, and, once it has a day and
 * time, a calendar file for it; and the account's own calendar feed of them (`MatchFeed`). Nothing shown when there is
 * no match and no feed address to stop.
 */
export function MyMatches() {
  const t = useT();
  const [matches, setMatches] = useState<MyMatch[] | null>(null);
  const [feed, setFeed] = useState<Feed>(OFF);

  useEffect(() => {
    void fetch("/api/my/matches", { cache: "no-store" })
      .then(async (res) => (res.ok ? setMatches((await readJson(res)).matches ?? []) : setMatches([])))
      .catch(() => setMatches([]));
    void fetch("/api/my/matches/feed", { cache: "no-store" })
      .then(async (res) => res.ok && setFeed({ ...OFF, ...(await readJson(res)) }))
      .catch(() => undefined);
  }, []);

  if (!matches || (matches.length === 0 && !feed.on)) return null;
  const urgent = (a: MatchAction) => a.kind === "confirm" || a.kind === "respond" || a.kind === "report";
  return (
    <section id="your-matches" className="scroll-mt-20" aria-labelledby="your-matches-title">
      <h2 id="your-matches-title" className="text-lg font-bold">
        {t("ym.title")}
      </h2>
      <p className="mt-1 text-sm text-slate-600">{t("ym.intro")}</p>
      {matches.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
          {matches.map((m) => {
            const timed = m.date !== null && m.startMin !== null && m.minutes !== null;
            return (
              <li key={m.key} data-testid="my-match" className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-[12rem] flex-1 space-y-0.5">
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    {t(`ym.kind.${m.kind}`)} · {m.event} · {m.venueName}
                  </div>
                  <div className="font-medium">
                    {m.opponent ? t("ym.vs", { name: m.opponent }) : t("ym.tbd")}
                    {m.forName && <span className="ml-2 text-xs font-normal text-slate-600">{t("ym.for", { name: m.forName })}</span>}
                    {m.asPartner && <span className="ml-2 text-xs font-normal text-slate-600">{t("ym.asPartner")}</span>}
                    {m.alsoFor && <span className="ml-2 text-xs font-normal text-slate-600">{t("ym.bothSides")}</span>}
                  </div>
                  <div className="text-slate-600">
                    {timed
                      ? `${shortDate(m.date!, t.locale, true)}, ${formatMinute(m.startMin!, t.locale)}${m.court ? ` · ${m.court}` : ""}`
                      : m.date
                        ? shortDate(m.date, t.locale, true)
                        : t("ym.noTime")}
                  </div>
                  <div className={urgent(m.action) ? "font-medium text-amber-800" : "text-slate-500"}>{actionText(t, m.action)}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={m.link} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand-500">
                    {t("ym.open")}
                  </Link>
                  {timed && (
                    <button
                      type="button"
                      onClick={() => {
                        const info = matchCalendarInfo(t, m, window.location.origin);
                        if (info) downloadMatchIcs(info);
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand-500"
                    >
                      {t("ym.ics")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <MatchFeed feed={feed} onChange={setFeed} />
    </section>
  );
}

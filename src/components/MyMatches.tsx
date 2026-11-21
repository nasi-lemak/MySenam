"use client";

import { readJson } from "@/lib/read-response";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import type { T } from "@/lib/i18n";
import type { MatchAction, MyMatch } from "@/lib/my-matches";
import { formatMinute } from "@/lib/interval";
import { shortDate } from "@/lib/region";
import { downloadMatchIcs } from "@/lib/match-calendar";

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
    default:
      return t("ym.action.play");
  }
}

/**
 * "Your matches" on the account page (lib/my-matches.ts): every match the account plays or answers for, its own and
 * those of people it acts for, soonest first, each with what is waiting on it, a link to it, and, once it has a day and
 * time, a calendar file for it. Nothing shown when there is none.
 */
export function MyMatches() {
  const t = useT();
  const [matches, setMatches] = useState<MyMatch[] | null>(null);

  useEffect(() => {
    void fetch("/api/my/matches", { cache: "no-store" })
      .then(async (res) => (res.ok ? setMatches((await readJson(res)).matches ?? []) : setMatches([])))
      .catch(() => setMatches([]));
  }, []);

  if (!matches || matches.length === 0) return null;
  const urgent = (a: MatchAction) => a.kind === "confirm" || a.kind === "respond" || a.kind === "report";
  return (
    <section id="your-matches" className="scroll-mt-20" aria-labelledby="your-matches-title">
      <h2 id="your-matches-title" className="text-lg font-bold">
        {t("ym.title")}
      </h2>
      <p className="mt-1 text-sm text-slate-600">{t("ym.intro")}</p>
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
                    onClick={() =>
                      downloadMatchIcs({
                        key: m.key,
                        date: m.date!,
                        startMin: m.startMin!,
                        minutes: m.minutes!,
                        timeZone: m.timeZone,
                        summary: m.opponent ? t("ym.icsSummary", { event: m.event, name: m.opponent }) : m.event,
                        location: [m.court, m.venueName].filter(Boolean).join(", "),
                        url: `${window.location.origin}${m.link}`,
                        siteName: t.site,
                      })
                    }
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
    </section>
  );
}

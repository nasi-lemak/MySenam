"use client";

import { readJson } from "@/lib/read-response";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import type { T } from "@/lib/i18n";
import type { PastCompetition, PastOutcome } from "@/lib/past-competitions";
import { shortDate } from "@/lib/region";

/** How many are shown before *Show all*. */
export const PAST_SHOWN = 5;

/** How it ended for this side, in words. */
export function outcomeText(t: T, o: PastOutcome): string {
  switch (o.kind) {
    case "place":
      if (o.box !== undefined) {
        const box = t("pc.box", { box: o.box, place: o.place, of: o.of });
        return o.move === "up" || o.move === "down" ? `${box} · ${t(`pc.move.${o.move}`)}` : box;
      }
      if (o.group !== undefined) return t("pc.group", { group: o.group, place: o.place, of: o.of });
      return o.place === 1 ? t("pc.winner") : t("pc.place", { place: o.place, of: o.of });
    case "withdrew":
      return t("pc.withdrew");
    case "retired":
      return t("pc.retired");
    case "disqualified":
      return t("pc.disqualified");
    case "called_off":
      return t("pc.calledOff");
    case "knocked_out": {
      const round = o.round === o.rounds - 1 ? t("tour.semis") : o.round === o.rounds - 2 ? t("tour.quarters") : t("tour.round", { n: o.round });
      return t("pc.knockedOut", { round });
    }
    case "off_ladder":
      return t("pc.offLadder");
    default:
      return t("pc.played");
  }
}

function recordText(t: T, r: NonNullable<PastCompetition["record"]>): string {
  return r.drawn > 0 ? t("pc.recordDrawn", r) : t("pc.record", r);
}

/** A first and last day, or the one day. */
function daysText(t: T, from: string, to: string): string {
  return from === to ? shortDate(from, t.locale) : `${shortDate(from, t.locale)} – ${shortDate(to, t.locale)}`;
}

/**
 * "Past competitions" on the account page (lib/past-competitions.ts): every tournament, box-league or ladder season and team league
 * the account played in, or entered somebody it acts for in, that is over, the latest first, with how it ended, the matches
 * won and lost, and a link to its results. The latest few are shown, the rest on asking. Nothing shown when there is none.
 */
export function PastCompetitions() {
  const t = useT();
  const [list, setList] = useState<PastCompetition[] | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    void fetch("/api/my/competitions", { cache: "no-store" })
      .then(async (res) => setList(res.ok ? ((await readJson(res)).competitions ?? []) : []))
      .catch(() => setList([]));
  }, []);

  if (!list || list.length === 0) return null;
  const shown = all ? list : list.slice(0, PAST_SHOWN);
  return (
    <section id="past-competitions" className="scroll-mt-20" aria-labelledby="past-competitions-title">
      <h2 id="past-competitions-title" className="text-lg font-bold">
        {t("pc.title")}
      </h2>
      <p className="mt-1 text-sm text-slate-600">{t("pc.intro")}</p>
      <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
        {shown.map((c) => {
          const won = c.outcome.kind === "place" && c.outcome.place === 1 && c.outcome.box === undefined && c.outcome.group === undefined;
          return (
            <li key={c.key} data-testid="past-competition" className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-[12rem] flex-1 space-y-0.5">
                <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {t(`ym.kind.${c.kind}`)} · {c.venueName}
                </div>
                <div className="font-medium">
                  {c.event}
                  {c.season !== null && <span className="font-normal text-slate-600"> · {t("pc.season", { n: c.season })}</span>}
                  {c.forName && <span className="ml-2 text-xs font-normal text-slate-600">{t("ym.for", { name: c.forName })}</span>}
                  {c.asPartner && <span className="ml-2 text-xs font-normal text-slate-600">{t("ym.asPartner")}</span>}
                </div>
                <div className="text-slate-600">{daysText(t, c.startsOn, c.endsOn)}</div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span
                    data-testid="past-outcome"
                    className={won ? "rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent" : c.outcome.kind === "place" ? "font-medium text-brand-800" : "text-slate-600"}
                  >
                    {outcomeText(t, c.outcome)}
                  </span>
                  {c.record && c.record.won + c.record.drawn + c.record.lost > 0 && <span className="text-slate-500">{recordText(t, c.record)}</span>}
                </div>
              </div>
              <Link href={c.link} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand-500">
                {t("pc.results")}
              </Link>
            </li>
          );
        })}
      </ul>
      {list.length > PAST_SHOWN && !all && (
        <button type="button" onClick={() => setAll(true)} className="mt-2 text-sm font-medium text-brand-700 hover:underline">
          {t("pc.showAll", { n: list.length })}
        </button>
      )}
    </section>
  );
}

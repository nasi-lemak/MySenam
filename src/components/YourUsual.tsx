"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import { useT } from "@/components/Language";
import type { T } from "@/lib/i18n";
import { formatMinute } from "@/lib/interval";
import { lengthLabel } from "@/lib/length-label";
import { readJson } from "@/lib/read-response";
import { intlTag, money, shortDate } from "@/lib/region";
import { StarterOpportunities } from "@/components/StarterOpportunities";
import type { StarterResult } from "@/lib/starter-opportunities";
import type { RoutineGame } from "@/lib/routine-games";
import { journeyHref } from "@/lib/player-journey";
import type { Usual, UsualOption } from "@/lib/usual";

type Place = Usual & { options: UsualOption[]; game?: RoutineGame; showCourts?: boolean; showLearning?: boolean; preferred?: boolean };

/** A weekday's short name (0 Sunday), from a week known to start on a Sunday. */
function weekdayName(day: number, locale: string): string {
  return new Date(Date.UTC(2026, 10, 15 + day)).toLocaleDateString(intlTag(locale), { weekday: "short", timeZone: "UTC" });
}

/**
 * Where a signed-in customer usually plays (lib/usual.ts; `/api/my/usual`):
 * each venue and activity with the next free times near their usual one, a
 * tap each to the venue's booking form with it picked, and the venue's other
 * times. Nothing at all signed out, or for somebody with no bookings yet.
 *
 * `reserve` (the front page, where the server already knows there is a usual place): its space is kept from the
 * first paint, one row of cards of a set height that scrolls sideways below a wide screen, so nothing below it moves
 * when the times arrive (DSC-06 of the product redesign audit, 10 December 2026).
 */
const RESERVED_CARD = "min-h-40 w-72 shrink-0 lg:w-auto";

export function YourUsual({ className = "", reserve = false, continuity = false, showStatus = false }: { className?: string; reserve?: boolean; continuity?: boolean; showStatus?: boolean }) {
  const t = useT();
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [starter, setStarter] = useState<StarterResult | null>(null);

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    setStarter(null);
    setPlaces(null);
    fetch(continuity ? "/api/my/usual?opportunities=1" : "/api/my/usual", { cache: "no-store", signal: controller.signal })
      .then((res) => { if (!res.ok) throw Error("Routine read failed"); return readJson(res); })
      .then((data) => { if (live) { setPlaces(Array.isArray(data?.usual) ? data.usual : []); setStarter(data?.starter ?? null); } })
      .catch(() => { if (live) { setPlaces([]); if (continuity) setStarter({ status: "unavailable", rows: [], sports: [] }); } });
    return () => {
      live = false;
      controller.abort();
    };
  }, [continuity]);

  const list = reserve ? "mt-3 flex gap-3 overflow-x-auto pb-1 lg:grid lg:grid-cols-3 lg:overflow-visible" : "mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3";
  if (reserve && places === null)
    return (
      <section className={className} data-testid="your-usual" aria-labelledby="your-usual-title" aria-busy="true">
        <h2 id="your-usual-title" className="text-lg font-bold">
          {t("usual.title")}
        </h2>
        <ul className={list} aria-hidden="true">
          <li className={`${RESERVED_CARD} rounded-xl border border-slate-200 bg-slate-50`} data-testid="your-usual-reserved" />
        </ul>
      </section>
    );
  if (showStatus && places === null) return <p role="status" className="text-sm text-fg-muted">{t("classes.loading")}</p>;
  const visible = places?.filter(p => continuity || p.showCourts !== false) ?? [];
  if (visible.length === 0) return continuity && starter ? <StarterOpportunities result={starter} /> : showStatus ? <p className="text-sm text-fg-muted">{t("starter.none")}</p> : null;
  return (<>
    <section className={className} data-testid="your-usual" aria-labelledby="your-usual-title">
      <h2 id="your-usual-title" className="text-lg font-bold">
        {t("usual.title")}
      </h2>
      {continuity && <p className="mt-1 text-sm text-fg-muted">{t("sportPrefs.routineReason")}</p>}
      <ul className={list}>
        {visible.map((p) => (
          <li key={`${p.venueId}:${p.sport}`} className={`${reserve ? `${RESERVED_CARD} ` : ""}rounded-xl border border-slate-200 bg-white p-4 shadow-sm`} data-testid={`usual-${p.venueId}-${p.sport}`}>
            <p className="truncate font-semibold text-slate-900">
              <ActivityGlyph sport={p.sport} /> {p.venueName}
            </p>
            <p className="text-sm text-slate-600">{pattern(t, p)}</p>
            {p.showCourts !== false && (p.options.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {p.options.map((o) => (
                  <Link
                    key={`${o.date}:${o.startMin}`}
                    href={`/venue/${p.venueId}?date=${o.date}&sport=${p.sport}&court=${o.courtId}&start=${o.startMin}&minutes=${o.endMin - o.startMin}`}
                    className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-full border border-brand-600 bg-brand-50 px-3 text-sm font-semibold text-brand-800 hover:bg-brand-100"
                    aria-label={t("usual.bookAt", { when: `${shortDate(o.date, t.locale, true)} ${formatMinute(o.startMin, t.locale)}`, price: money(o.totalPrice) })}
                  >
                    {shortDate(o.date, t.locale, true)} · {formatMinute(o.startMin, t.locale)}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-600">{t("usual.none")}</p>
            ))}
            {continuity && p.game && <div className="mt-3 border-t border-line pt-2">
              <p className="text-xs font-semibold text-fg-muted">{t("routine.game")}</p>
              <Link href={`/games?game=${p.game.id}`} prefetch={false} className="inline-flex min-h-11 flex-col justify-center text-sm font-medium text-brand-700 hover:underline">
                {p.game.title && <span>{p.game.title}</span>}
                <span>{shortDate(p.game.date, t.locale, true)} · {formatMinute(Math.round(p.game.startHour * 60), t.locale)}</span>
              </Link>
            </div>}
            {continuity && p.showLearning !== false && p.times >= 2 && <Link href={journeyHref("/classes", { sport: p.sport, area: p.venueArea })} prefetch={false} className="mr-3 inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline">{t("followup.keepLearning")} →</Link>}
            {p.showCourts !== false && <Link href={`/venue/${p.venueId}?sport=${p.sport}`} className="mt-2 inline-flex min-h-9 pointer-coarse:min-h-11 items-center text-sm font-medium text-brand-700 hover:underline">
              {t("usual.otherTimes")} →
            </Link>}
          </li>
        ))}
      </ul>
    </section>
    {continuity && starter && starter.status !== "setup" && <StarterOpportunities result={starter} />}
  </>);
}

/** "Usually Tue, Thu around 8:00 PM · 1 hour", or without days where there is no pattern. */
function pattern(t: T, p: Place): string {
  const time = formatMinute(p.startMin, t.locale);
  const length = lengthLabel(t, p.minutes);
  if (p.preferred) return [t("sportPrefs.title"), p.weekdays.map(d => weekdayName(d, t.locale)).join(", "), time, length].filter(Boolean).join(" · ");
  return p.weekdays.length > 0
    ? t("usual.pattern", { days: p.weekdays.map((d) => weekdayName(d, t.locale)).join(", "), time, length })
    : t("usual.patternAnyDay", { time, length });
}

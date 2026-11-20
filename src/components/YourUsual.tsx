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
import type { Usual, UsualOption } from "@/lib/usual";

type Place = Usual & { options: UsualOption[] };

/** A weekday's short name (0 Sunday), from a week known to start on a Sunday. */
function weekdayName(day: number, locale: string): string {
  return new Date(Date.UTC(2026, 10, 15 + day)).toLocaleDateString(intlTag(locale), { weekday: "short", timeZone: "UTC" });
}

/**
 * Where a signed-in customer usually plays (lib/usual.ts; `/api/my/usual`):
 * each venue and activity with the next free times near their usual one, a
 * tap each to the venue's booking form with it picked, and the venue's other
 * times. Nothing at all signed out, or for somebody with no bookings yet.
 */
export function YourUsual({ className = "" }: { className?: string }) {
  const t = useT();
  const [places, setPlaces] = useState<Place[] | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/my/usual", { cache: "no-store" })
      .then((res) => (res.ok ? readJson(res) : null))
      .then((data) => live && setPlaces(Array.isArray(data?.usual) ? data.usual : []))
      .catch(() => live && setPlaces([]));
    return () => {
      live = false;
    };
  }, []);

  if (!places || places.length === 0) return null;
  return (
    <section className={className} data-testid="your-usual" aria-labelledby="your-usual-title">
      <h2 id="your-usual-title" className="text-lg font-bold">
        {t("usual.title")}
      </h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {places.map((p) => (
          <li key={`${p.venueId}:${p.sport}`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid={`usual-${p.venueId}-${p.sport}`}>
            <p className="truncate font-semibold text-slate-900">
              <ActivityGlyph sport={p.sport} /> {p.venueName}
            </p>
            <p className="text-sm text-slate-600">{pattern(t, p)}</p>
            {p.options.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {p.options.map((o) => (
                  <Link
                    key={`${o.date}:${o.startMin}`}
                    href={`/venue/${p.venueId}?date=${o.date}&sport=${p.sport}&court=${o.courtId}&start=${o.startMin}&minutes=${o.endMin - o.startMin}`}
                    className="inline-flex min-h-9 items-center rounded-full border border-brand-600 bg-brand-50 px-3 text-sm font-semibold text-brand-800 hover:bg-brand-100"
                    aria-label={t("usual.bookAt", { when: `${shortDate(o.date, t.locale, true)} ${formatMinute(o.startMin, t.locale)}`, price: money(o.totalPrice) })}
                  >
                    {shortDate(o.date, t.locale, true)} · {formatMinute(o.startMin, t.locale)}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-600">{t("usual.none")}</p>
            )}
            <Link href={`/venue/${p.venueId}?sport=${p.sport}`} className="mt-2 inline-flex min-h-9 items-center text-sm font-medium text-brand-700 hover:underline">
              {t("usual.otherTimes")} →
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Usually Tue, Thu around 8:00 PM · 1 hour", or without days where there is no pattern. */
function pattern(t: T, p: Place): string {
  const time = formatMinute(p.startMin, t.locale);
  const length = lengthLabel(t, p.minutes);
  return p.weekdays.length > 0
    ? t("usual.pattern", { days: p.weekdays.map((d) => weekdayName(d, t.locale)).join(", "), time, length })
    : t("usual.patternAnyDay", { time, length });
}

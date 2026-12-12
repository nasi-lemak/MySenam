"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import { useT } from "@/components/Language";
import { sportLabel, type T } from "@/lib/i18n";
import { formatMinute } from "@/lib/interval";
import type { NextFree } from "@/lib/next-free";
import { readJson } from "@/lib/read-response";
import { intlTag, shortDate } from "@/lib/region";

/**
 * The next free time on a venue card (docs/features/discovery.md#the-next-free-time-on-a-card; `/api/venues/next-free`):
 * *Next available today 6:30 PM*, *tomorrow*, or a weekday, as the venue's own calendar has it, a tap to the venue's
 * booking form with that resource, day and time picked (checked again there, as every booking is); *View availability*
 * where none was found in the days looked at, never "no availability". Never "now".
 *
 * The cards of a page ask together: each line asks as it mounts, and the asks of the same moment go as one request (a
 * page of the front page's list is one request), answers kept a minute for a card drawn again. Its line's height is kept
 * while it asks, so nothing below moves.
 */

const KEEP_MS = 60_000;
/** The most cards one request asks for: the server answers no more (lib/next-free.ts `NEXT_FREE_MAX_VENUES`). */
const PER_REQUEST = 24;

type Pending = { key: string; venueId: number; sport: string; minutes: number; resolve: (v: NextFree | null) => void };
let pending: Pending[] = [];
let scheduled = false;
const kept = new Map<string, { at: number; answer: Promise<NextFree | null> }>();

function flush(): void {
  scheduled = false;
  const asks = pending;
  pending = [];
  const byLength = new Map<number, Pending[]>();
  for (const p of asks) byLength.set(p.minutes, [...(byLength.get(p.minutes) ?? []), p]);
  for (const [minutes, list] of byLength) {
    for (let i = 0; i < list.length; i += PER_REQUEST) {
      const part = list.slice(i, i + PER_REQUEST);
      const q = new URLSearchParams(part.map((p) => ["v", `${p.venueId}:${p.sport}`]));
      q.set("minutes", String(minutes));
      void fetch(`/api/venues/next-free?${q}`, { cache: "no-store" })
        .then((res) => (res.ok ? readJson(res) : { times: {} }))
        .then((d: { times?: Record<string, NextFree | null> }) => {
          for (const p of part) {
            const found = d.times?.[String(p.venueId)];
            p.resolve(found && found.sport === p.sport ? found : null);
          }
        })
        .catch(() => {
          for (const p of part) p.resolve(null);
        });
    }
  }
}

/** This venue's next free time for this activity and length, asked with every other card asking at the same moment. */
export function askNextFree(venueId: number, sport: string, minutes: number): Promise<NextFree | null> {
  const key = `${minutes}:${venueId}:${sport}`;
  const had = kept.get(key);
  if (had && Date.now() - had.at < KEEP_MS) return had.answer;
  const answer = new Promise<NextFree | null>((resolve) => {
    pending.push({ key, venueId, sport, minutes, resolve });
    if (!scheduled) {
      scheduled = true;
      setTimeout(flush, 0);
    }
  });
  kept.set(key, { at: Date.now(), answer });
  return answer;
}

/** "Next available today 6:30 PM", "… tomorrow 9:00 AM", "… Saturday 7:00 PM"; a date further than a week. */
export function nextFreeText(t: T, f: Pick<NextFree, "days" | "clockMin" | "startsOn">): string {
  const time = formatMinute(f.clockMin, t.locale);
  if (f.days <= 0) return t("nextFree.today", { time });
  if (f.days === 1) return t("nextFree.tomorrow", { time });
  const day =
    f.days < 7
      ? new Date(`${f.startsOn}T00:00:00Z`).toLocaleDateString(intlTag(t.locale), { weekday: "long", timeZone: "UTC" })
      : shortDate(f.startsOn, t.locale, true);
  return t("nextFree.on", { day, time });
}

/** The venue's booking form with the time picked: the card's own link (its activity, place and source kept) and the time. */
export function nextFreeHref(href: string, f: NextFree): string {
  const url = new URL(href, "http://x");
  url.searchParams.set("date", f.date);
  url.searchParams.set("sport", f.sport);
  url.searchParams.set("court", String(f.courtId));
  url.searchParams.set("start", String(f.startMin));
  url.searchParams.set("minutes", String(f.endMin - f.startMin));
  return `${url.pathname}${url.search}`;
}

export function NextFreeLine({
  venueId,
  venueName,
  sport,
  href,
  minutes = 60,
  named = false,
}: {
  venueId: number;
  venueName: string;
  sport: string;
  /** The card's link to the venue's page, which the time is added to. */
  href: string;
  minutes?: number;
  /** Say which activity (a card for all activities); with one chosen for the page, it goes without saying. */
  named?: boolean;
}) {
  const t = useT();
  const [found, setFound] = useState<NextFree | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void askNextFree(venueId, sport, minutes).then((f) => live && setFound(f));
    return () => {
      live = false;
    };
  }, [venueId, sport, minutes]);

  const what = named ? (
    <>
      <ActivityGlyph sport={sport} /> {sportLabel(t, sport)} ·{" "}
    </>
  ) : null;
  const line = "inline-flex min-h-11 items-center gap-1 text-sm font-semibold";
  return (
    <div className="min-h-11" data-testid={`next-free-${venueId}`} aria-busy={found === undefined}>
      {found === undefined ? (
        <span aria-hidden="true" className="mt-3.5 block h-4 w-48 max-w-full rounded bg-slate-100" />
      ) : found ? (
        <Link href={nextFreeHref(href, found)} className={`${line} text-brand-800 hover:underline`}>
          <span className="sr-only">{venueName}: </span>
          {what}
          {nextFreeText(t, found)}
        </Link>
      ) : (
        <Link href={href} className={`${line} font-medium text-brand-700 hover:underline`}>
          <span className="sr-only">{venueName}: </span>
          {what}
          {t("nextFree.view")}
        </Link>
      )}
    </div>
  );
}

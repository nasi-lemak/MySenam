"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/components/Language";
import { intlTag } from "@/lib/region";

/**
 * The days to choose from, the same on every page that has them (ADR 0083):
 * the venue's grid, search, Find a game and classes. One row that scrolls
 * sideways at every width (arrows on a wide screen, the chosen day kept in
 * view), each day its weekday over its number, the month only where it
 * changes, the weekend's days in bold and a line before each new week, and,
 * where the page knows them, how many there are on each day, a day with none
 * faded but still there to choose. "Any day", where a page has it, stays put
 * at the start. The arrow keys move between days.
 */

/** Day of the week of an ISO date, 0 Sunday to 6 Saturday, whatever the browser's zone. */
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function DateStrip({
  dates,
  value,
  onChange,
  label,
  anyLabel,
  counts,
  weekend = [0, 6],
  today,
}: {
  dates: string[];
  /** The day chosen; "" is any day. */
  value: string;
  onChange: (date: string) => void;
  /** What the row is, for a screen reader. */
  label: string;
  /** Offers "any day" first, under this name. */
  anyLabel?: string;
  /** How many there are on each day, where the page knows; a day not named has none. */
  counts?: Record<string, number> | null;
  /** The days of the weekend, 0 Sunday to 6 Saturday: Saturday and Sunday unless the venue keeps others. */
  weekend?: number[];
  /** Today's date, to name it so. */
  today?: string;
}) {
  const t = useT();
  const tag = intlTag(t.locale);
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, dates.length]);

  // The day chosen stays in view, on a phone too: the strip scrolls sideways to it, never the page (scrollIntoView would also
  // scroll the page down to a strip below the fold as it loads).
  useEffect(() => {
    const strip = scroller.current;
    const el = strip?.querySelector<HTMLElement>(`[data-date="${value}"]`);
    if (!strip || !el) return;
    const left = el.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
    if (left < strip.scrollLeft) strip.scrollLeft = left;
    else if (left + el.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = left + el.offsetWidth - strip.clientWidth;
  }, [value]);

  const page = (direction: 1 | -1) => {
    const el = scroller.current;
    el?.scrollBy?.({ left: direction * el.clientWidth * 0.8, behavior: "smooth" });
  };

  const keys = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    const buttons = [...(e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-date]") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at === -1) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : Math.min(buttons.length - 1, Math.max(0, at + (e.key === "ArrowRight" ? 1 : -1)));
    buttons[next].focus();
    buttons[next].scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  // A day with nothing left is told apart by its grey ground and its dash, never by fading its text: every label here
  // keeps at least 4.5:1 against its ground (WCAG 1.4.3).
  const cell = (on: boolean, empty: boolean) =>
    `flex min-w-[3.25rem] shrink-0 flex-col items-center justify-center rounded-xl px-1.5 py-1.5 leading-tight transition ${
      on
        ? "bg-brand-600 text-white shadow"
        : `ring-1 ring-inset ring-slate-200 hover:ring-brand-400 ${empty ? "bg-slate-50 text-slate-600" : "bg-white text-slate-900"}`
    }`;

  return (
    <div className="flex items-stretch gap-2" role="group" aria-label={label} onKeyDown={keys} data-testid="date-strip">
      {anyLabel !== undefined && (
        <button type="button" data-date="" aria-pressed={value === ""} onClick={() => onChange("")} className={`${cell(value === "", false)} max-w-[5.5rem] px-2 text-center text-xs font-semibold`}>
          {anyLabel}
        </button>
      )}
      <div className="relative min-w-0 flex-1">
        {!edges.start && (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={() => page(-1)}
            className="absolute inset-y-0 left-0 z-10 hidden w-8 items-center justify-center rounded-l-xl bg-gradient-to-r from-white via-white/90 to-transparent text-slate-600 hover:text-brand-700 sm:flex"
          >
            ◀
          </button>
        )}
        <div
          ref={scroller}
          onScroll={measure}
          className={`flex gap-1.5 overflow-x-auto scroll-smooth py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
            edges.end ? "" : "[mask-image:linear-gradient(to_right,black_88%,transparent)]"
          }`}
        >
          {dates.map((date, i) => {
            const day = weekday(date);
            const on = value === date;
            const n = counts ? (counts[date] ?? 0) : null;
            const number = new Date(`${date}T00:00:00Z`).getUTCDate();
            const showMonth = i === 0 || number === 1;
            const long = new Date(`${date}T00:00:00Z`).toLocaleDateString(tag, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
            // A line before each new week (after the first day shown).
            const newWeek = i > 0 && day === 1;
            return (
              <div key={date} className="flex shrink-0 items-stretch gap-1.5">
                {newWeek && <span aria-hidden className="my-1 w-px bg-slate-200" />}
                <button
                  type="button"
                  data-date={date}
                  aria-pressed={on}
                  // Named by what it shows, so speech control can say it (WCAG 2.5.3); the full date is its description.
                  title={n === null ? long : `${long}: ${n}`}
                  onClick={() => onChange(date)}
                  className={cell(on, n === 0)}
                >
                  <span className={`text-[11px] uppercase tracking-wide ${weekend.includes(day) ? "font-extrabold" : "font-medium"} ${on ? "" : "text-slate-600"}`}>
                    {date === today ? t("search.today") : new Date(`${date}T00:00:00Z`).toLocaleDateString(tag, { weekday: "short", timeZone: "UTC" })}
                  </span>
                  <span className="text-lg font-bold tabular-nums">
                    {number}
                    {showMonth && (
                      <span className="ml-0.5 text-[11px] font-semibold">
                        {new Date(`${date}T00:00:00Z`).toLocaleDateString(tag, { month: "short", timeZone: "UTC" })}
                      </span>
                    )}
                  </span>
                  {n !== null && (
                    <span className={`text-[11px] font-semibold tabular-nums ${on ? "" : n > 0 ? "text-brand-700" : ""}`} data-testid={`count-${date}`}>
                      {n > 0 ? n : "–"}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
        {!edges.end && (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={() => page(1)}
            className="absolute inset-y-0 right-0 z-10 hidden w-8 items-center justify-center rounded-r-xl bg-gradient-to-l from-white via-white/90 to-transparent text-slate-600 hover:text-brand-700 sm:flex"
          >
            ▶
          </button>
        )}
      </div>
    </div>
  );
}


"use client";

import Link from "next/link";
import { useState } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import { StatusPill } from "@/components/StatusPill";
import { Button } from "@/components/ui/Button";
import type { AgendaItem, AgendaPerson } from "@/lib/agenda";
import { bookingWhat } from "@/lib/booking-words";
import type { T } from "@/lib/i18n";
import { formatMinute } from "@/lib/interval";
import { shortDate } from "@/lib/region";
import { addDays, todayISO } from "@/lib/time";
import "@/lib/phrases/account";

/** How many items show before *Show all*: about a week for most people, on one phone screen or two. */
export const AGENDA_SHOWN = 8;

/** What it is: the class and room, the lesson and court, the court; an open game; a competition's match, challenge or fixture. */
export function agendaWhat(t: T, item: AgendaItem): string {
  const court = item.court ? ` · ${item.court}` : "";
  switch (item.kind) {
    case "game":
      return `${t(item.hosting ? "agenda.gameHost" : "agenda.gamePlayer")}${court}`;
    case "match":
      return `${t("agenda.match", { event: item.event ?? "" })}${court}`;
    case "challenge":
      return `${t("agenda.challenge", { event: item.event ?? "" })}${court}`;
    case "fixture":
      return `${t("agenda.fixture", { event: item.event ?? "" })}${court}`;
    default: {
      const what = bookingWhat(t, { classTitle: item.classTitle, coachName: item.coachName, courtName: item.court ?? "" } as Parameters<typeof bookingWhat>[1]);
      return item.hosting ? `${what} · ${t("agenda.hostingGame")}` : what;
    }
  }
}

/** The day in words (*Today*, *Tomorrow*, *Sat, 12 Dec*), on the venue's own calendar. */
function dayWords(t: T, date: string, today: string): string {
  if (date === today) return t("search.today");
  if (date === addDays(today, 1)) return t("quick.tomorrow");
  return shortDate(date, t.locale, true);
}

/** When: *Tomorrow, 7:00 PM – 8:00 PM*, in the venue's time. */
export function agendaWhen(t: T, item: Pick<AgendaItem, "date" | "startMin" | "endMin" | "zone">): string {
  return t("agenda.when", { day: dayWords(t, item.date, todayISO(item.zone)), from: formatMinute(item.startMin, t.locale), to: formatMinute(item.endMin, t.locale) });
}

/** For whom: *You*, *For Arjun*, *You and Arjun*. A child's name is this account's to see alone (the agenda is the account's own). */
export function agendaWho(t: T, people: AgendaPerson[]): string {
  const names = people.filter((p) => p.key !== "me").map((p) => p.name ?? "");
  const me = people.some((p) => p.key === "me");
  if (names.length === 0) return t("agenda.you");
  return me ? t("agenda.youAnd", { names: names.join(", ") }) : t("guard.forLine", { name: names.join(", ") });
}

/** What one item clashes with, for each: *Clashes with Junior swim · Pool 1, Today, 5:00 PM – 6:00 PM*, and for whom where it is not everybody on it. */
function clashLines(t: T, item: AgendaItem, byKey: Map<string, AgendaItem>): string[] {
  return item.clashes.flatMap((c) => {
    const other = byKey.get(c.key);
    if (!other) return [];
    const vars = { what: agendaWhat(t, other), when: agendaWhen(t, other) };
    return [c.people.length < item.people.length ? t("agenda.clashesWithFor", { ...vars, names: agendaWho(t, c.people) }) : t("agenda.clashesWith", vars)];
  });
}

/**
 * *Your agenda*, at the top of the account's *Coming up* (lib/agenda.ts; docs/features/booking.md#your-agenda): one list
 * in time order of everything the account and the people it books for have coming that has a time, each a link to its
 * own page saying what, when, where and for whom; where two are at the same time for the same person, both say so
 * (*Clash*, and what with). It only says: nothing is refused or cancelled for a clash. Drawn from the account's summary,
 * so it asks the server nothing of its own. Nothing is shown when nothing is coming.
 */
export function Agenda({ t, items }: { t: T; items: AgendaItem[] }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const byKey = new Map(items.map((i) => [i.key, i]));
  const shown = all ? items : items.slice(0, AGENDA_SHOWN);
  const anyClash = items.some((i) => i.clashes.length > 0);
  return (
    <section aria-labelledby="agenda-title" data-testid="agenda" className="space-y-2">
      <h3 id="agenda-title" className="text-lg font-bold text-fg">
        {t("agenda.title")}
      </h3>
      <p className="text-sm text-fg-muted">{t("agenda.intro")}</p>
      {anyClash && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning" data-testid="agenda-clash-summary">
          {t("agenda.clashSummary")}
        </p>
      )}
      <ol id="agenda-list" className="divide-y divide-line rounded-xl border border-line bg-surface">
        {shown.map((item) => {
          const clashes = clashLines(t, item, byKey);
          return (
            <li key={item.key} data-testid="agenda-item" data-clash={clashes.length > 0 ? "yes" : undefined}>
              <Link href={item.link} className="flex min-h-11 items-start gap-3 px-4 py-3 hover:bg-canvas">
                {item.sport && <ActivityGlyph sport={item.sport} size="1.25em" className="mt-0.5 shrink-0" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold text-fg">{agendaWhat(t, item)}</span>
                  <span className="block text-sm text-fg-muted">{agendaWhen(t, item)}</span>
                  <span className="block text-sm text-fg-muted">
                    {item.venueName} · {agendaWho(t, item.people)}
                  </span>
                  {clashes.map((line) => (
                    <span key={line} className="mt-1 block text-sm font-medium text-warning">
                      {line}
                    </span>
                  ))}
                </span>
                {clashes.length > 0 && (
                  <span className="shrink-0">
                    <StatusPill tone="warning">{t("agenda.clash")}</StatusPill>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ol>
      {items.length > AGENDA_SHOWN && (
        <Button variant="quiet" size="lg" aria-expanded={all} aria-controls="agenda-list" onClick={() => setAll((v) => !v)}>
          {all ? t("agenda.showFewer") : t("agenda.showAll", { n: items.length })}
        </Button>
      )}
    </section>
  );
}

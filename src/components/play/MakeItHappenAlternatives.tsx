"use client";

import Link from "next/link";
import { useT } from "@/components/Language";
import type { Phrase } from "@/lib/i18n";
import { money, shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";
import { sportLabel } from "@/lib/i18n";
import type { Alternative } from "@/lib/make-it-happen-alternatives";
import type { PlayIntent } from "@/lib/play-intent";
import { ProposeButton } from "./ProposeButton";
import { changeText } from "./session-text";
import "@/lib/phrases/games";

/**
 * When a request finds nothing as asked: one honest sentence, then at most four alternatives from real availability and
 * today's prices, each led by what it changes, linking to where it is done with every detail carried.
 */
export function MakeItHappenAlternatives({ intent, alternatives }: { intent: PlayIntent; alternatives: Alternative[] }) {
  const t = useT();
  const time = (m: number) => formatHour(m / 60, t.locale);
  return <section className="min-w-0 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4" data-testid="alternatives">
    <p className="break-words font-semibold">{t("alt.nothing", { sport: sportLabel(t, intent.sport), area: intent.area, date: shortDate(intent.date, t.locale, true),
      from: formatHour(intent.fromHour, t.locale), to: formatHour(intent.toHour, t.locale) })}</p>
    {alternatives.length === 0 ? <p className="text-sm">{t("alt.nothingClose")}</p> : <>
      <h2 className="text-lg font-bold">{t("alt.title")}</h2>
      <p className="text-sm text-slate-700">{t("alt.explain")}</p>
      <ol className="space-y-3">
        {alternatives.map((a, i) => <li key={i} className="min-w-0 space-y-1 rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{t(`alt.kind.${a.kind}` as Phrase)}</p>
          {a.changes.map(c => <p key={c.code} className="break-words font-semibold">{changeText(t, c)}</p>)}
          <p className="break-words text-sm">{a.venue} · {a.place} · {time(a.startMin)}–{time(a.startMin + a.minutes)}</p>
          <p className="text-sm">{t(a.priceIs === "total" ? "alt.priceTotal" : "alt.priceEach", { price: money(a.price) })}</p>
          {a.href && <Link href={a.href} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{t(`alt.go.${a.kind}` as Phrase)}</Link>}
          {a.propose && <ProposeButton intentId={a.propose.intentId} userId={a.propose.userId} name={a.propose.name} />}
        </li>)}
      </ol>
    </>}
  </section>;
}

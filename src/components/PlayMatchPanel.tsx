import Link from "next/link";
import { PlayMatchAction } from "./PlayMatchAction";
import { sportLabel, type T } from "@/lib/i18n";
import { formatMinute } from "@/lib/interval";
import { money, shortDate } from "@/lib/region";
import type { PlayMatchView } from "@/lib/play-matches";

export function PlayMatchPanel({ t, matches, consentId, paused }: { t: T; matches: PlayMatchView[]; consentId: string | null; paused: boolean }) {
  return <section id="matches" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
    <h2 className="text-xl font-bold">{t("pmatch.title")}</h2>
    <p className="text-sm text-slate-600">{t("pmatch.explain")}</p>
    {matches.length === 0 ? <p>{t(paused ? "pmatch.paused" : consentId ? "pmatch.waiting" : "pmatch.off")}</p> : matches.map(m => (
      <article key={m.id} className="space-y-3 rounded-lg border border-brand-200 p-4">
        <h3 className="font-bold">{sportLabel(t, m.sport)} · {m.area}</h3>
        <p>{shortDate(m.date, t.locale, true)} · {formatMinute(m.startMin, t.locale)}–{formatMinute(m.startMin + m.minutes, t.locale)}</p>
        <p>{m.venue} · {m.court}</p>
        <p className="text-sm">{t("pmatch.quote", { total: money(m.quotedTotal) })}</p>
        {!m.bothAccepted ? <>
          <p>{t(m.accepted ? "pmatch.waitOther" : "pmatch.review")}</p>
          {!m.accepted && <PlayMatchAction key={m.id + ":accept"} label="pmatch.accept" command={{ action: "accept", id: m.id }} />}
        </> : <>
          <p className="font-semibold">{t(m.gameHref ? "pmatch.gameLinked" : "pmatch.bothAccepted")}</p>
          {m.gameHref ? <Link href={m.gameHref} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{t("pmatch.openGame")}</Link> :
            m.organiser ? <>
              <p className="text-sm">{t("pmatch.organiser")}</p>
              {m.bookHref && <Link href={m.bookHref} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{t("pmatch.reviewCourt")}</Link>}
              <Link href="/games#open-game" className="block min-h-11 font-semibold text-brand-700 underline">{t("games.host")}</Link>
              {m.eligibleGames.map(g => <div key={g.id} className="space-y-1">
                <p>{g.name}</p>
                <PlayMatchAction label="pmatch.linkGame" command={{ action: "link", id: m.id, gameId: g.id }} />
              </div>)}
            </> : <p>{t("pmatch.waitGame")}</p>}
        </>}
        <p className="text-sm text-slate-600">{t("pmatch.noBooking")}</p>
      </article>
    ))}
    {consentId && <PlayMatchAction key={consentId + ":off"} label="pmatch.stop" command={{ action: "consent", id: consentId, on: false }} />}
  </section>;
}

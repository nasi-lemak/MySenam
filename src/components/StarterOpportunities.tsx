"use client";

import Link from "next/link";
import { useT } from "@/components/Language";
import { ActivityGlyph } from "@/components/Glyph";
import { PLAYER_LINK, PLAYER_PANEL, PLAYER_SECTION_TITLE } from "@/components/ui/player-surface";
import { sportLabel } from "@/lib/i18n";
import { formatMinute } from "@/lib/interval";
import { shortDate, money } from "@/lib/region";
import type { StarterResult } from "@/lib/starter-opportunities";

const actions = { court: "home.mode.venue", game: "home.mode.game", class: "home.mode.class" } as const;
const prices = { court: "starter.courtPrice", game: "starter.gamePrice", class: "starter.classPrice" } as const;

export function StarterOpportunities({ result }: { result: StarterResult }) {
  const t = useT();
  return <section aria-labelledby="starter-title" className={PLAYER_PANEL + " p-4 space-y-3"} data-testid="starter-opportunities">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="starter-title" className={PLAYER_SECTION_TITLE}>{t("starter.title")}</h2>
      <Link href="/account#sporting-preferences" className={PLAYER_LINK}>{t("sportPrefs.edit")}</Link>
    </div>
    <p className="text-sm text-fg-muted">{t(result.status === "setup" ? "starter.setup" : result.status === "unavailable" ? "starter.unavailable" : result.status === "none" ? "starter.none" : "starter.reason")}</p>
    {result.rows.length > 0 && <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {result.rows.map(o => <li key={o.href} className="rounded-xl border border-line p-3 space-y-1">
        <p className="text-xs font-semibold text-fg-muted">{t(actions[o.kind])} · {sportLabel(t, o.sport)}</p>
        <p className="font-semibold text-fg"><ActivityGlyph sport={o.sport} /> {o.title || o.venue}</p>
        {o.title && <p className="text-sm">{o.venue}</p>}
        <p className="text-sm text-fg-muted">{o.area}{o.favourite ? " · " + t("starter.favourite") : ""}</p>
        <p className="text-sm">{shortDate(o.date, t.locale, true)} · {formatMinute(o.startMin, t.locale)}–{formatMinute(o.endMin, t.locale)}</p>
        <p className="text-sm font-semibold">{t(prices[o.kind], { price: money(o.price) })}</p>
        <Link href={o.href} prefetch={false} className={PLAYER_LINK}>{t("starter.details")} →</Link>
      </li>)}
    </ul>}
    {result.status !== "setup" && <p className="text-xs text-fg-muted">{t("starter.note")}</p>}
    <div className="flex flex-wrap gap-x-4">
      <Link href="/account#favourites" className={PLAYER_LINK}>{t("hub.savedVenues")}</Link>
      <Link href="/search" className={PLAYER_LINK}>{t("home.mode.venue")}</Link>
      <Link href="/games" className={PLAYER_LINK}>{t("home.mode.game")}</Link>
      <Link href="/classes" className={PLAYER_LINK}>{t("home.mode.class")}</Link>
    </div>
  </section>;
}

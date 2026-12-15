import Link from "next/link";
import type { T } from "@/lib/i18n";
import { sportLabel } from "@/lib/i18n";
import { wantsActivity, type PlayerPreferences } from "@/lib/player-preferences";
import { journeyHref } from "@/lib/player-journey";
import { PLAYER_LINK, PLAYER_PANEL } from "@/components/ui/player-surface";

/** Explicit discovery links, never a promise that a slot or competition is available. */
export function PreferenceShortcuts({ t, preferences: p, offered }: { t: T; preferences: PlayerPreferences; offered: readonly string[] }) {
  if (!p.enabled || !p.sports.length) return null;
  const sports = p.sports.filter(s => offered.includes(s)).slice(0, 3);
  if (!sports.length) return null;
  return <details className={PLAYER_PANEL + " px-4 py-2"} data-testid="preference-shortcuts">
    <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-fg">{t("sportPrefs.title")} · {sports.map(s => sportLabel(t, s)).join(", ")}</summary>
    <div className="space-y-2 pb-2">
      <Link href="/account#sporting-preferences" className={PLAYER_LINK}>{t("sportPrefs.edit")}</Link>
    {sports.map(s => <div key={s} className="flex flex-wrap items-center gap-x-3">
      <span className="font-medium text-sm">{sportLabel(t, s)}</span>
      {wantsActivity(p, "court") && <Link href={journeyHref("/search", { sport: s })} className={PLAYER_LINK}>{t("home.mode.venue")}</Link>}
      {wantsActivity(p, "social") && <Link href={journeyHref("/games", { sport: s })} className={PLAYER_LINK}>{t("home.mode.game")}</Link>}
      {wantsActivity(p, "learning") && <Link href={journeyHref("/classes", { sport: s })} className={PLAYER_LINK}>{t("home.mode.class")}</Link>}
      {wantsActivity(p, "competitive") && <Link href={`/play?mode=tournaments&sport=${encodeURIComponent(s)}`} className={PLAYER_LINK}>{t("nav.tournaments")}</Link>}
    </div>)}
    </div>
  </details>;
}

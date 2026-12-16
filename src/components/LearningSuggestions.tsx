"use client";
import { PLAYER_SECTION_TITLE, playerChip } from "@/components/ui/player-surface";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useMarketplaceJourney } from "@/components/PlayerJourneyLinks";
import { signedInUser } from "@/components/signed-in";
import { ActivityGlyph } from "@/components/Glyph";
import { useT } from "@/components/Language";
import { sportLabel } from "@/lib/i18n";
import { readJson } from "@/lib/read-response";
import { suggestedLearningSports } from "@/lib/discovery-guidance";
import type { Sport } from "@/lib/types";
import "@/lib/phrases/classes";

/** Suggestions from the current class facets, so date/area/level/age restrictions remain in force. */
export function LearningSuggestions({ facets, onPick }: { facets: { sport: Sport; count: number }[]; onPick: (sport: Sport) => void }) {
  const enabled = useMarketplaceJourney();
  const path = usePathname() ?? "";
  const t = useT();
  const [history, setHistory] = useState<string[]>([]);
  useEffect(() => {
    setHistory([]);
    if (!enabled) return;
    let active = true;
    const controller = new AbortController();
    signedInUser(path).then(async (user) => {
      if (!active || !user) return;
      const res = await fetch("/api/my/discovery-sports", { cache: "no-store", signal: controller.signal });
      const data = res.ok ? await readJson(res) : null;
      if (active && Array.isArray(data?.sports)) setHistory(data.sports.filter((s: unknown): s is string => typeof s === "string"));
    }).catch(() => {});
    return () => { active = false; controller.abort(); };
  }, [enabled, path]);
  const suggested = suggestedLearningSports(history, facets);
  if (!enabled || !suggested.length) return null;
  return (
    <section className="space-y-1" data-testid="learning-suggestions">
      <h2 className={PLAYER_SECTION_TITLE}>{t("journey.learningSuggestions")}</h2>
      <p className="mt-1 text-sm text-fg-muted">{t("sportPrefs.learningReason")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {suggested.map((sport) => (
          <button key={sport} type="button" onClick={() => onPick(sport as Sport)} className={playerChip(false)}>
            <ActivityGlyph sport={sport} /> {sportLabel(t, sport)} <span aria-hidden="true">›</span>
          </button>
        ))}
      </div>
    </section>
  );
}

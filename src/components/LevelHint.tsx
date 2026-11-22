"use client";

import { useT } from "@/components/Language";
import { levelHintPhrase } from "@/lib/level-hints";
import type { Level } from "@/lib/games";
import type { Sport } from "@/lib/types";

/** One line saying what the chosen level means for this sport (lib/level-hints.ts); nothing while no level is chosen. */
export function LevelHint({ level, sport, className = "text-xs text-slate-500" }: { level: Level | "" | null | undefined; sport?: Sport | "" | null; className?: string }) {
  const t = useT();
  if (!level) return null;
  return (
    <p className={className} data-testid="level-hint">
      {t(levelHintPhrase(level, sport || null))}
    </p>
  );
}

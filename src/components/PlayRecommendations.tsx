"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useT } from "@/components/Language";
import { PLAYER_PANEL } from "@/components/ui/player-surface";

/** Home shows recommendations directly. Play is a task/discovery page:
 * don't start a potentially expensive availability preview until requested.
 * After opening once, keep the result mounted for this visit. */
// Its script with it: fetched when opened, not with Play's first load.
const YourUsual = dynamic(() => import("@/components/YourUsual").then(m => m.YourUsual), { ssr: false });

export function PlayRecommendations() {
  const t = useT();
  const [opened, setOpened] = useState(false);
  return <details className={PLAYER_PANEL + " px-4 py-2"} data-testid="play-recommendations"
    onToggle={e => { if (e.currentTarget.open) setOpened(true); }}>
    <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-fg">{t("starter.title")}</summary>
    {opened && <div className="space-y-3 pb-2"><YourUsual continuity showStatus /></div>}
  </details>;
}

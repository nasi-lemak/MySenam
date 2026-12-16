"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import { useT } from "@/components/Language";
import { BookAgain } from "@/components/BookAgain";
import { PLAYER_LINK, PLAYER_PANEL, PLAYER_SECTION_TITLE } from "@/components/ui/player-surface";
import { journeyHref } from "@/lib/player-journey";
import { recentSessionEnd, type PostSession } from "@/lib/post-session";

export function PostSessionCard({ session, renderedAt }: { session: PostSession | null; renderedAt: number }) {
  const t = useT();
  const [now, setNow] = useState(renderedAt);
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [session]);
  if (!session || dismissed === session.key || !recentSessionEnd(session.endsAt, now)) return null;
  const choice = { sport: session.sport };
  const button = "inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50";
  const primary = session.kind === "learning" ? "/classes" : "/search";
  return <section aria-labelledby="post-session-title" className={PLAYER_PANEL + " space-y-3 p-4"} data-testid="post-session-card">
    <div className="flex items-center justify-between gap-2">
      <h2 id="post-session-title" className={PLAYER_SECTION_TITLE}>{t("followup.title")}</h2>
      <button type="button" onClick={() => setDismissed(session.key)} className={PLAYER_LINK + " text-fg-muted"}>{t("followup.dismiss")}</button>
    </div>
    <div className="flex items-start gap-3">
      <ActivityGlyph sport={session.sport} size="1.5em" className="shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold text-fg">{session.title}</p>
        <p className="text-sm text-fg-muted">{session.venue} · {session.when}</p>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {session.againGame !== undefined ? <BookAgain game={session.againGame} className={button} />
        : session.againCode ? <BookAgain code={session.againCode} className={button} />
        : <Link href={journeyHref(primary, choice)} className={button}>{t(session.kind === "learning" ? "followup.keepLearning" : "followup.findCourt")}</Link>}
      <Link href={journeyHref("/games", choice)} className={PLAYER_LINK} prefetch={false}>{t("home.mode.game")}</Link>
      {session.kind !== "learning" && <Link href={journeyHref("/classes", choice)} className={PLAYER_LINK} prefetch={false}>{t("home.mode.class")}</Link>}
      {session.reviewHref && <Link href={session.reviewHref} className={PLAYER_LINK} prefetch={false}>{t("review.rate")}</Link>}
      <Link href={session.detailsHref} className={PLAYER_LINK} prefetch={false}>{t("arrival.sessionDetails")}</Link>
    </div>
  </section>;
}

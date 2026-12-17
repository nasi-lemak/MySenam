"use client";
import { LocationAttribution } from "@/components/LocationAttribution";
import { displayVenueAddress } from "@/lib/venue-address";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import { StatusPill } from "@/components/StatusPill";
import { useT } from "@/components/Language";
import { PLAYER_LINK, PLAYER_PANEL, PLAYER_SECTION_TITLE } from "@/components/ui/player-surface";
import { VenueArrivalDetails } from "@/components/VenueArrivalDetails";
import { ArrivalMap } from "./ArrivalMap";
import { hasParkingGuidance } from "@/lib/arrival-details";
import { arrivalDirections } from "@/lib/venue-arrival";
import { arrivalPhase, visibleArrivalGameAction, type PreArrival } from "@/lib/pre-arrival";

export function PreArrivalCard({ next, renderedAt }: { next: PreArrival | null; renderedAt: number }) {
  const t = useT();
  const router = useRouter();
  const refreshed = useRef<string | null>(null);
  const [now, setNow] = useState(renderedAt);
  useEffect(() => {
    if (!next) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [next]);
  useEffect(() => {
    if (next && now >= next.endsAt && refreshed.current !== next.row.key) {
      refreshed.current = next.row.key;
      router.refresh();
    }
  }, [next, now, router]);
  if (!next) return null;
  const phase = arrivalPhase(next, now);
  if (!phase) return null;
  const { row, venue } = next;
  const gameAction = visibleArrivalGameAction(next, now);
  const directions = venue && arrivalDirections(venue);
  const parkingKnown = venue && (venue.amenities.some(a => a === "free_parking" || a === "paid_parking") ||
    hasParkingGuidance(venue.arrivalDetails));
  return <section aria-labelledby="next-session-title" data-testid="pre-arrival-card" data-phase={phase}
    className={PLAYER_PANEL + " space-y-3 p-4 " + (phase === "later" ? "" : "ring-2 ring-brand-500")}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="next-session-title" className={PLAYER_SECTION_TITLE}>{t("arrival.nextSession")}</h2>
      {phase !== "later" && <StatusPill tone="info">{t(phase === "soon" ? "arrival.withinDay" : "arrival.underway")}</StatusPill>}
    </div>
    <div className="flex items-start gap-3">
      {row.sport && <ActivityGlyph sport={row.sport} size="1.5em" className="shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="font-bold text-fg">{row.title}</p>
        <p className="text-sm text-fg">{row.when}</p>
        <p className="text-sm text-fg-muted">{row.venue} · {row.who}</p>
      </div>
      {row.clash && <StatusPill tone="warning">{t("agenda.clash")}</StatusPill>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {directions && <a href={directions} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
        className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover">{t("arrival.directions")}</a>}
      <Link href={row.link} prefetch={false} className={PLAYER_LINK + " inline-flex min-h-11 items-center px-2"}>{t("arrival.sessionDetails")}</Link>
      {next.entryHref && <Link href={next.entryHref} prefetch={false} className={PLAYER_LINK + " inline-flex min-h-11 items-center px-2"}>{t("arrival.entry")}</Link>}
      {gameAction && <Link href={gameAction.href} prefetch={false} className={PLAYER_LINK + " inline-flex min-h-11 items-center px-2"} data-testid="arrival-game-action">
        {t(gameAction.kind === "host" ? "done.findPlayers" : "games.yours")}
      </Link>}
    </div>
    {venue && <LocationAttribution source={venue.locationCredit} />}
    {venue && <details className="rounded-xl border border-line px-3 py-2">
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-fg">{t("arrival.parkingEntrance")}</summary>
      <div className="space-y-3 pb-2">
        {venue.address && <p className="text-sm text-fg-muted">{displayVenueAddress(venue.address, venue.addressDetails)}</p>}
        {venue.amenities.length > 0 && <div>
          <p className="text-sm text-fg-muted">{t("arrival.reported")}</p>
          <ul className="mt-1 flex flex-wrap gap-2 text-sm">{venue.amenities.map(a => <li key={a} className="rounded-lg border border-line px-2 py-1">{t(`fac.${a}`)}</li>)}</ul>
        </div>}
        <VenueArrivalDetails details={venue.arrivalDetails} />
      <ArrivalMap venue={venue} />
        {!parkingKnown && <p className="text-sm text-fg-muted">{t("arrival.parkingUnknown")}</p>}
      </div>
    </details>}
  </section>;
}

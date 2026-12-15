"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useT } from "@/components/Language";
import { signedInUser } from "@/components/signed-in";
import { journeyHref, type JourneyChoice, type JourneyDestination } from "@/lib/player-journey";
import type { Phrase } from "@/lib/i18n";

/** Marketplace-only contextual shortcuts. Storefront navigation remains controlled by its own catalogue. */
const MarketplaceJourney = createContext(false);

export function useMarketplaceJourney(): boolean { return useContext(MarketplaceJourney); }

export function PlayerJourneyScope({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return <MarketplaceJourney.Provider value={enabled}>{children}</MarketplaceJourney.Provider>;
}

type Page = "home" | "search" | "classes" | "play" | "booking";
const discovery: { page: Page; href: JourneyDestination; label: Phrase }[] = [
  { page: "search", href: "/search", label: "home.mode.venue" },
  { page: "classes", href: "/classes", label: "home.mode.class" },
  { page: "play", href: "/games", label: "home.mode.game" },
];

export function PlayerJourneyLinks({ page, choice = {}, knownSignedIn }: {
  page: Page; choice?: JourneyChoice; knownSignedIn?: boolean;
}) {
  const enabled = useContext(MarketplaceJourney);
  const path = usePathname() ?? "";
  const t = useT();
  const [confirmedPath, setConfirmedPath] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || knownSignedIn !== undefined) return;
    let live = true;
    setConfirmedPath(null);
    signedInUser(path).then((user) => {
      if (live) setConfirmedPath(user ? path : null);
    }).catch(() => { if (live) setConfirmedPath(null); });
    return () => { live = false; };
  }, [enabled, knownSignedIn, path]);
  if (!enabled || !(knownSignedIn ?? (confirmedPath === path))) return null;

  const links: { href: string; label: Phrase }[] = page === "home"
    ? [{ href: "/my-booking", label: "nav.myBooking" }, { href: "/play", label: "journey.playTitle" }, { href: "/account", label: "hub.activities" }]
    : [
        ...discovery.filter((item) => item.page !== page).map((item) => ({ href: journeyHref(item.href, choice), label: item.label })),
        ...(page === "booking" ? [] : [{ href: "/my-booking", label: "nav.myBooking" as const }]),
      ];
  return (
    <nav aria-label={t(page === "home" ? "journey.yourActivities" : "journey.otherWays")} className="rounded-xl border border-slate-200 bg-white px-3 py-2 sm:px-4" data-testid="player-journey-links">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="mr-1 text-sm font-semibold text-fg-muted">{t(page === "home" ? "journey.yourActivities" : "journey.otherWays")}</span>
        {links.map((link) => (
          <Link key={link.href} href={link.href} prefetch={false} className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 hover:underline">
            {t(link.label)} <span aria-hidden="true">›</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}

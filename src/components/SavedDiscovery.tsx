"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useT } from "@/components/Language";
import { signedInUser } from "@/components/signed-in";
import { useMarketplaceJourney } from "@/components/PlayerJourneyLinks";
import { sportLabel } from "@/lib/i18n";
import { journeyHref, type JourneyChoice } from "@/lib/player-journey";
import { discoveryStorageKey, readSavedDiscovery, type SavedDiscovery as Shortcut } from "@/lib/saved-discovery";

export function SavedDiscovery({ choice, onApply, allowedSports }: { choice?: JourneyChoice; onApply?: (saved: Shortcut) => void; allowedSports?: readonly string[] }) {
  const enabled = useMarketplaceJourney();
  const path = usePathname() ?? "";
  const t = useT();
  const [session, setSession] = useState<{ path: string; key: string; saved: Shortcut | null } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setSession(null);
    setFailed(false);
    if (!enabled) return;
    let active = true;
    signedInUser(path).then((user) => {
      if (!active || !user || !Number.isSafeInteger(user.id) || user.id <= 0) return;
      const key = discoveryStorageKey(user.id);
      let saved: Shortcut | null = null;
      try { saved = readSavedDiscovery(JSON.parse(window.localStorage.getItem(key) ?? "null")); }
      catch { /* Unavailable or invalid data is not a saved shortcut. */ }
      setSession({ path, key, saved });
    }).catch(() => {});
    return () => { active = false; };
  }, [enabled, path]);
  const current = choice ? readSavedDiscovery({ sport: choice.sport, area: choice.near ? "" : choice.area?.trim().slice(0, 80) ?? "" }) : null;
  if (!enabled || !session || session.path !== path || (!current && !session.saved)) return null;
  const saved = session.saved;
  function write(next: Shortcut | null) {
    if (!session) return;
    try {
      if (next) window.localStorage.setItem(session.key, JSON.stringify(next));
      else window.localStorage.removeItem(session.key);
      setSession({ ...session, saved: next });
      setFailed(false);
    } catch { setFailed(true); }
  }
  const same = !!(current && saved && saved.sport === current.sport && saved.area === current.area);
  return (
    <details className="rounded-xl border border-line bg-surface px-4 py-2" data-testid="saved-discovery">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold text-fg">{t("journey.savedDiscovery")}{saved ? " · " + sportLabel(t, saved.sport) : ""}</summary>
      <p className="text-sm text-fg-muted">{t("journey.savedDiscoveryNote")}</p>
      {saved && (
        <div className="mt-2 space-y-1">
          <p className="text-sm font-semibold text-fg">{sportLabel(t, saved.sport)}{saved.area ? " · " + saved.area : ""}</p>
          <div className="flex flex-wrap gap-x-3">
            {onApply && (!allowedSports || allowedSports.includes(saved.sport)) && <button type="button" className="min-h-11 font-semibold text-brand-700 text-sm hover:underline" onClick={() => onApply(saved)}>{t("journey.applyDiscovery")}</button>}
            {path !== "/search" && <Link prefetch={false} href={journeyHref("/search", saved)} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">{t("home.mode.venue")}</Link>}
            {path !== "/classes" && <Link prefetch={false} href={journeyHref("/classes", saved)} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">{t("home.mode.class")}</Link>}
            {!saved.area && <Link prefetch={false} href={journeyHref("/games", saved)} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">{t("home.mode.game")}</Link>}
            <button type="button" onClick={() => write(null)} className="min-h-11 text-sm font-medium text-fg-muted hover:underline">{t("journey.clearDiscovery")}</button>
          </div>
        </div>
      )}
      {current && !same && <div className="mt-2"><p className="text-sm text-fg-muted">{sportLabel(t, current.sport)} · {current.area || t("home.allAreas")}</p><button type="button" onClick={() => write(current)} className="min-h-11 text-sm font-semibold text-brand-700 hover:underline">{t(saved ? "journey.replaceDiscovery" : "journey.saveDiscovery")}</button></div>}
      {same && <p role="status" className="py-2 text-sm text-fg-muted">{t("journey.discoverySaved")}</p>}
      {failed && <p role="alert" className="text-sm text-red-700">{t("fav.failed")}</p>}
    </details>
  );
}

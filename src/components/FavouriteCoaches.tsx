"use client";

import { PLAYER_LIST, PLAYER_LINK, PLAYER_SECTION_TITLE } from "@/components/ui/player-surface";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/Language";
import { announce } from "@/components/ui/Announcer";
import { pagePath, signedInUser } from "@/components/signed-in";
import { useMarketplaceJourney } from "@/components/PlayerJourneyLinks";
import { readJson } from "@/lib/read-response";
import { sportLabel } from "@/lib/i18n";
import { withSource } from "@/lib/booking-source";
import type { PublicCoach } from "@/lib/coach-finder";
import type { CoachBookmark } from "@/lib/favourite-coaches";
import "@/lib/phrases/classes";

export function useFavouriteCoaches() {
  const enabled = useMarketplaceJourney();
  const t = useT();
  const path = pagePath();
  const [bookmarks, setBookmarks] = useState<CoachBookmark[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [guestPath, setGuestPath] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const version = useRef(0);
  const pending = useRef(false);
  useEffect(() => {
    // Answers still on their way when this effect is left are ignored (the cleanup moves the version on).
    const versions = version;
    const v = ++version.current;
    setBookmarks(null);
    setGuestPath(null);
    setFailed(false);
    setBusy(false);
    pending.current = false;
    if (enabled) void signedInUser(path).then(async (user) => {
      if (version.current !== v) return;
      if (!user) { setGuestPath(path); return; }
      const res = await fetch("/api/my/favourite-coaches", { cache: "no-store" });
      if (!res.ok) return;
      const data = await readJson(res);
      if (version.current === v && Array.isArray(data?.bookmarks)) setBookmarks(data.bookmarks);
    }).catch(() => {});
    return () => { versions.current++; };
  }, [enabled, path]);
  async function toggle(id: number, coach?: PublicCoach) {
    if (!bookmarks || pending.current) return;
    const saved = bookmarks.some((b) => b.id === id);
    if (!saved && (!coach || coach.venueAssigns)) return;
    pending.current = true;
    const v = version.current;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/my/favourite-coaches/${id}`, { method: saved ? "DELETE" : "PUT" });
      if (!res.ok) throw new Error("Failed");
      if (v !== version.current) return;
      setBookmarks((old) => old ? (saved ? old.filter((b) => b.id !== id) : [{ id, coach: coach ?? null }, ...old]) : old);
      announce(t(saved ? "journey.coachRemoved" : "journey.coachSaved"));
      // Revalidate visibility and ordering using the authoritative list.
      const list = await fetch("/api/my/favourite-coaches", { cache: "no-store" });
      if (!list.ok) throw new Error("Failed");
      const data = await readJson(list);
      if (v === version.current && Array.isArray(data?.bookmarks)) setBookmarks(data.bookmarks);
      else if (v === version.current) throw new Error("Failed");
    } catch {
      if (v === version.current) setFailed(true);
    } finally {
      if (v === version.current) { pending.current = false; setBusy(false); }
    }
  }
  return { bookmarks: enabled ? bookmarks : null, confirmedGuest: enabled && guestPath === path, busy, failed, toggle };
}

export type CoachFavourites = ReturnType<typeof useFavouriteCoaches>;

export function CoachSaveButton({ coach, favourites }: { coach: PublicCoach; favourites: CoachFavourites }) {
  const t = useT();
  if (!favourites.bookmarks || coach.venueAssigns) return null;
  const saved = favourites.bookmarks.some((b) => b.id === coach.id);
  return <button type="button" aria-pressed={saved} aria-label={t("fav.save", { venue: coach.name })} disabled={favourites.busy} onClick={() => void favourites.toggle(coach.id, coach)} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 text-sm font-semibold text-brand-700 disabled:opacity-50" data-testid={`favourite-coach-${coach.id}`}><span aria-hidden="true">{saved ? "♥" : "♡"}</span> {t(saved ? "fav.savedShort" : "fav.saveShort")}</button>;
}

export function SavedCoaches({ favourites }: { favourites: CoachFavourites }) {
  const t = useT();
  if (!favourites.bookmarks || (!favourites.bookmarks.length && !favourites.failed)) return null;
  return <section id="saved-coaches" className="scroll-mt-20 space-y-2" aria-labelledby="saved-coaches-title" data-testid="saved-coaches">
    <h2 id="saved-coaches-title" className={PLAYER_SECTION_TITLE}>{t("journey.savedCoaches")}</h2>
    {favourites.failed && <p role="alert" className="text-sm text-red-700">{t("journey.coachSaveFailed")}</p>}
    {favourites.bookmarks.length === 0 ? <p className="text-sm text-fg-muted">{t("journey.savedCoachesEmpty")}</p> : <ul className={PLAYER_LIST}>
      {favourites.bookmarks.map(({ id, coach }) => <li key={id} className="flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{coach?.name ?? t("journey.coachUnavailable")}</p>
          {coach && <p className="text-sm text-fg-muted">{coach.venueName} · {coach.sports.map((s) => sportLabel(t, s)).join(", ")}</p>}
        </div>
        {coach && <Link href={withSource(`/venue/${coach.venueId}/coach/${coach.id}`, "marketplace")} className={PLAYER_LINK}>{t("coach.book")}</Link>}
        <button type="button" aria-label={coach ? t("journey.removeCoach", { name: coach.name }) : t("journey.removeUnavailableCoach")} disabled={favourites.busy} onClick={() => void favourites.toggle(id)} className="min-h-11 px-2 text-sm text-fg-muted hover:underline disabled:opacity-50">{t("journey.removeCoachShort")}</button>
      </li>)}
    </ul>}
  </section>;
}

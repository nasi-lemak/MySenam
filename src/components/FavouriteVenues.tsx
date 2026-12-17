"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { FavouriteButton } from "@/components/home/FavouriteButton";
import { PLAYER_LIST, PLAYER_LINK } from "@/components/ui/player-surface";
import { ActivityGlyph } from "@/components/Glyph";
import { sportsOf } from "@/lib/court-activities";
import { sportLabel } from "@/lib/i18n";
import { readJson } from "@/lib/read-response";
import { photoAt, type Photo } from "@/lib/photos-shared";
import type { Court, Venue } from "@/lib/types";
import "@/lib/phrases/account";

type Card = Pick<Venue, "id" | "name" | "area" | "access"> & { courts: Court[] };
type Saved = { venues: Card[]; covers: Record<string, Photo> };

/**
 * A compact index of the account's explicitly saved venues. The venue page
 * remains the source of prices, facilities and live availability. Removing
 * a favourite leaves its row available for undo until the next read.
 */
export function FavouriteVenues() {
  const t = useT();
  const [data, setData] = useState<Saved | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void fetch("/api/my/favourites?detail=1", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw Error("Favourites read failed");
        const d: Saved = await readJson(res);
        if (!Array.isArray(d?.venues)) throw Error("Invalid favourites response");
        if (live) setData({ venues: d.venues, covers: d.covers ?? {} });
      })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [attempt]);

  function retry() {
    setFailed(false);
    setAttempt(n => n + 1);
  }

  return (
    <section id="favourites" aria-labelledby="favourites-title" className="scroll-mt-4" data-testid="favourite-venues">
      <h3 id="favourites-title" className="text-lg font-bold text-fg">{t("fav.title")}</h3>
      {failed ? (
        <div className="mt-2">
          <p role="alert" className="text-sm text-fg-muted">{t("error.title")}</p>
          <button type="button" className={PLAYER_LINK} onClick={retry}>{t("error.retry")}</button>
        </div>
      ) : data === null ? (
        <p role="status" className="mt-2 text-sm text-fg-muted">{t("classes.loading")}</p>
      ) : data.venues.length === 0 ? (
        <p className="mt-2 text-sm text-fg-muted">{t("fav.empty")}</p>
      ) : (
        <ul className={`mt-3 ${PLAYER_LIST}`}>
          {data.venues.map((v) => {
            const sports = sportsOf(v.courts);
            const cover = data.covers[String(v.id)];
            return (
              <li key={v.id} className="flex items-center gap-2 p-2 sm:p-3" data-testid={`saved-venue-${v.id}`}>
                <Link href={`/venue/${v.id}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-focus" data-testid={`venue-card-${v.id}`}>
                  <span aria-hidden className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-primary-soft text-primary">
                    {cover?.src.length ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photoAt(cover, 400)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    ) : sports[0] ? <ActivityGlyph sport={sports[0]} /> : "›"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold text-fg">{v.name}</span>
                    <span className="block text-sm text-fg-muted">{v.area}{v.access === "members" && ` · ${t("access.membersBadge")}`}</span>
                    {sports.length > 0 && <span className="block text-xs text-fg-muted">{sports.map(s => sportLabel(t, s)).join(" · ")}</span>}
                  </span>
                </Link>
                <FavouriteButton venueId={v.id} venueName={v.name} initial={true} className="shrink-0" />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

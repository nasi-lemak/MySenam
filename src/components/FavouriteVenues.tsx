"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { VenueCard } from "@/components/home/VenueCard";
import { readJson } from "@/lib/read-response";
import type { Photo } from "@/lib/photos-shared";
import type { Court, Venue } from "@/lib/types";
import "@/lib/phrases/account";

type Card = Pick<Venue, "id" | "name" | "area" | "access" | "amenities"> & { courts: Court[] };

/**
 * The account's favourite venues (docs/features/discovery.md#favourite-venues; `/api/my/favourites?detail=1`): each as
 * the front page draws it (name, area, activities with their starting prices, picture), its heart filled and its next
 * free time a tap from the booking form. Only venues the account may still see. Taking one off leaves its card until
 * the page is drawn again, so a slip is one tap to undo. Says how to add one while there are none.
 */
export function FavouriteVenues() {
  const t = useT();
  const [data, setData] = useState<{ venues: Card[]; covers: Record<string, Photo> } | null>(null);
  useEffect(() => {
    let live = true;
    void fetch("/api/my/favourites?detail=1", { cache: "no-store" })
      .then((res) => (res.ok ? readJson(res) : null))
      .then((d: { venues?: Card[]; covers?: Record<string, Photo> } | null) => live && setData({ venues: d?.venues ?? [], covers: d?.covers ?? {} }))
      .catch(() => live && setData({ venues: [], covers: {} }));
    return () => {
      live = false;
    };
  }, []);
  if (data === null) return null;
  return (
    <section id="favourites" aria-labelledby="favourites-title" className="scroll-mt-4" data-testid="favourite-venues">
      <h3 id="favourites-title" className="text-lg font-bold text-fg">
        {t("fav.title")}
      </h3>
      {data.venues.length === 0 ? (
        <p className="mt-2 text-sm text-fg-muted">{t("fav.empty")}</p>
      ) : (
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.venues.map((v) => (
            <VenueCard
              key={v.id}
              t={t}
              venue={v as Venue & { courts: Court[] }}
              cover={data.covers[String(v.id)]}
              href={`/venue/${v.id}`}
              heart={{ saved: true }}
              nextFree={{}}
            />
          ))}
        </div>
      )}
    </section>
  );
}

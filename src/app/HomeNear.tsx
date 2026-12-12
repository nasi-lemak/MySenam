"use client";

import { useRouter } from "next/navigation";
import { NearPicker, type NearChoice } from "@/components/NearPicker";

/**
 * The home page's "near me": the choice goes in the address, so it can be shared and paged, and the server draws the
 * venue list, the games, the classes and the places to drop in for it. The page's other choices (the way in, the
 * activity, the day, must-haves) are kept; only the page number starts again.
 */
export function HomeNear({ value }: { value: NearChoice | null }) {
  const router = useRouter();
  return (
    <NearPicker
      value={value}
      onChange={(near) => {
        const params = new URLSearchParams(window.location.search);
        for (const k of ["near", "km", "where", "page", "area"]) params.delete(k);
        if (near) {
          // The phone's own position to about a kilometre (a place typed keeps its point), as homeSearchHref writes it.
          const places = near.where ? 5 : 2;
          params.set("near", `${near.lat.toFixed(places)},${near.lng.toFixed(places)}`);
          params.set("km", String(near.km));
          if (near.where) params.set("where", near.where);
        }
        const qs = params.toString();
        router.push(qs ? `/?${qs}` : "/");
      }}
    />
  );
}

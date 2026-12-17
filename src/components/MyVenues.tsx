"use client";

import { readJson } from "@/lib/read-response";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { PLAYER_LIST, PLAYER_LINK } from "@/components/ui/player-surface";
import "@/lib/phrases/account";

/**
 * Private and members-only venues this account is authorised to access.
 * This is an access list, not a list of favourites or past bookings.
 */
export function MyVenues() {
  const t = useT();
  const [venues, setVenues] = useState<{ id: number; name: string; area: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void fetch("/api/my/venues", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw Error("Private venues read failed");
        const d = await readJson(res);
        if (!Array.isArray(d?.venues)) throw Error("Invalid private venues response");
        if (live) setVenues(d.venues);
      })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [attempt]);
  if (!failed && venues.length === 0) return null;
  return (
    <section aria-labelledby="private-venues-title" data-testid="private-venues">
      <h3 id="private-venues-title" className="text-lg font-bold text-fg">{t("access.yourVenues")}</h3>
      {failed ? (
        <div className="mt-2">
          <p role="alert" className="text-sm text-fg-muted">{t("error.title")}</p>
          <button type="button" className={PLAYER_LINK} onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>{t("error.retry")}</button>
        </div>
      ) : (
        <ul className={`mt-3 ${PLAYER_LIST}`}>
          {venues.map((v) => (
            <li key={v.id}>
              <Link href={`/venue/${v.id}`} className="flex min-h-14 items-center gap-3 p-3 rounded-lg focus-visible:outline-2 focus-visible:outline-focus hover:text-primary">
                <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft">🔒</span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-semibold text-fg">{v.name}</span>
                  <span className="block text-sm text-fg-muted">{v.area}</span>
                </span>
                <span aria-hidden>›</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

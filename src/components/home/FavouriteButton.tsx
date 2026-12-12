"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useT } from "@/components/Language";
import { announce } from "@/components/ui/Announcer";
import { buttonClass } from "@/components/ui/Button";
import { readJson } from "@/lib/read-response";

/**
 * The heart that saves a venue as a favourite (docs/features/discovery.md#favourite-venues; `/api/my/favourites`): on a
 * venue's page, its cards in the front page's list, court search and the favourites themselves. A toggle button whose name
 * stays "Save {venue} as a favourite" and whose pressed state says whether it is saved; what happened is announced.
 * Only for somebody signed in: the caller shows it to them alone, and on a venue's page a guest gets a link to sign in.
 *
 * Every heart on a page shares one answer: what the server said when the page was drawn (`initial`), else one request
 * for the account's favourites, made once however many hearts there are; a change made here outranks both, and shows on
 * every heart for that venue (the front page can show a venue twice: in the favourites and in the list).
 */

let loaded: Set<number> | null = null;
let asked = false;
/** What was saved or taken off on this page, which outranks what was loaded. */
const changed = new Map<number, boolean>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function changedNow(): void {
  for (const l of listeners) l();
}
function changedTo(venueId: number): boolean | undefined {
  return changed.get(venueId);
}
function loadedAs(venueId: number): boolean | undefined {
  return loaded ? loaded.has(venueId) : undefined;
}
function load(): void {
  if (asked) return;
  asked = true;
  void fetch("/api/my/favourites", { cache: "no-store" })
    .then((res) => (res.ok ? readJson(res) : { ids: [] }))
    .then((d: { ids?: number[] }) => {
      loaded = new Set(Array.isArray(d.ids) ? d.ids : []);
      changedNow();
    })
    .catch(() => {
      loaded = new Set();
      changedNow();
    });
}

function Heart({ filled }: { filled: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth={2}>
      <path strokeLinejoin="round" d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.4 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" />
    </svg>
  );
}

export function FavouriteButton({
  venueId,
  venueName,
  initial,
  variant = "icon",
  className = "",
}: {
  venueId: number;
  venueName: string;
  /** Whether it is saved, where the server already knows; otherwise asked for once for the page. */
  initial?: boolean;
  /** `icon`: a round heart over a card's picture. `full`: a button with a word, on the venue's page. */
  variant?: "icon" | "full";
  className?: string;
}) {
  const t = useT();
  // A change on this page first, then what the server drew the page with, then the one answer asked for.
  const mine = useSyncExternalStore(subscribe, () => changedTo(venueId), () => undefined);
  const fetched = useSyncExternalStore(subscribe, () => loadedAs(venueId), () => undefined);
  useEffect(() => {
    if (initial === undefined) load();
  }, [initial]);
  const saved = mine ?? initial ?? fetched ?? false;
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (busy) return;
    const next = !saved;
    setBusy(true);
    changed.set(venueId, next);
    changedNow();
    try {
      const res = await fetch(`/api/my/favourites/${venueId}`, { method: next ? "PUT" : "DELETE" });
      if (!res.ok) throw new Error(String(res.status));
      announce(t(next ? "fav.saved" : "fav.removed", { venue: venueName }));
    } catch {
      changed.set(venueId, !next);
      changedNow();
      announce(t("fav.failed"));
    } finally {
      setBusy(false);
    }
  }

  const label = t("fav.save", { venue: venueName });
  if (variant === "full")
    return (
      <button
        type="button"
        aria-pressed={saved}
        aria-label={label}
        onClick={() => void toggle()}
        className={`${buttonClass({ variant: "secondary", size: "lg" })} ${saved ? "border-brand-600 text-brand-800" : ""} ${className}`}
        data-testid={`favourite-${venueId}`}
      >
        <span className="text-brand-700">
          <Heart filled={saved} />
        </span>
        {t(saved ? "fav.savedShort" : "fav.saveShort")}
      </button>
    );
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={label}
      onClick={() => void toggle()}
      className={`inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-brand-700 shadow-sm hover:border-brand-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${className}`}
      data-testid={`favourite-${venueId}`}
    >
      <Heart filled={saved} />
    </button>
  );
}

/** On a venue's page for somebody not signed in: the same heart, as a link to sign in and come back. */
export function FavouriteSignIn({ venueId, venueName }: { venueId: number; venueName: string }) {
  const t = useT();
  return (
    <Link
      href={`/login?next=${encodeURIComponent(`/venue/${venueId}`)}`}
      aria-label={t("fav.signIn", { venue: venueName })}
      className={buttonClass({ variant: "secondary", size: "lg" })}
      data-testid={`favourite-sign-in-${venueId}`}
    >
      <span className="text-brand-700">
        <Heart filled={false} />
      </span>
      {t("fav.saveShort")}
    </Link>
  );
}

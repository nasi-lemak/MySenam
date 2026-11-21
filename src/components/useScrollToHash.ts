"use client";

import { useEffect, useRef } from "react";

/**
 * A page that loads its content after it opens cannot be scrolled to its address's `#anchor` by the browser (the
 * element is not there yet): once `ready`, scroll to it, once. Used where an email links to one match on a page
 * (`/tournaments/7#match-12`, `/leagues/3#match-40`).
 */
export function useScrollToHash(ready: boolean): void {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current || typeof window === "undefined") return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!/^[\w-]{1,64}$/.test(id)) return;
    const el = document.getElementById(id);
    if (!el) return;
    done.current = true;
    el.scrollIntoView?.({ block: "center" });
  }, [ready]);
}

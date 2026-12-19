"use client";

import { useEffect, useRef } from "react";

/**
 * Bring a part of the dashboard into view and put the cursor in it: the set-up checklist's steps (SetupChecklist.tsx)
 * land on the form they are about, not only on its tab. The tab is drawn after it is chosen, so the part is looked for
 * until it is there (for a few seconds at most). The field it names with `data-reveal-focus`, or else its first, is focused,
 * or the part itself where it has none; a part folded under a closed `<details>` is unfolded.
 */
export function revealWhenReady(id: string, tries = 60, every = 50): void {
  if (typeof document === "undefined") return;
  const el = document.getElementById(id);
  if (!el) {
    if (tries > 0) setTimeout(() => revealWhenReady(id, tries - 1, every), every);
    return;
  }
  // A part folded away (under More settings) is unfolded first: scrolling to a closed fold shows nothing.
  for (let fold = el.parentElement?.closest("details"); fold; fold = fold.parentElement?.closest("details") ?? null) {
    if (!fold.open) fold.open = true;
  }
  el.scrollIntoView?.({ behavior: "smooth", block: "start" });
  // The field a part names (`data-reveal-focus`), else its first.
  const field = el.matches("input, select, textarea, button")
    ? el
    : (el.querySelector<HTMLElement>("[data-reveal-focus]") ??
      el.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])"));
  if (field) field.focus({ preventScroll: true });
  else {
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }
}

/** Parts asked to open (a pin picker, a panel shut by default) before they are on the screen to hear it. */
const asked = new Set<string>();
const OPEN_ASKED = "reveal:open";

/**
 * Open a part that starts shut (the map pin picker under Venue details) and bring it into view: the go-live banner's
 * "Pin the venue on the map" lands with the map open, not on a link to open it. The part says it can be opened this
 * way with `useOpenWhenAsked`; asked before its tab is drawn, it opens when it is.
 */
export function openAndReveal(id: string): void {
  if (typeof window === "undefined") return;
  asked.add(id);
  window.dispatchEvent(new CustomEvent(OPEN_ASKED, { detail: id }));
  revealWhenReady(id);
}

/** Opens this part (`open`) when `openAndReveal(id)` asks for it, now or before it was drawn. */
export function useOpenWhenAsked(id: string, open: () => void): void {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const take = () => {
      if (asked.delete(id)) latest.current();
    };
    take();
    const heard = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) take();
    };
    window.addEventListener(OPEN_ASKED, heard);
    return () => window.removeEventListener(OPEN_ASKED, heard);
  }, [id]);
}

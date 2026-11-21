"use client";

/**
 * Bring a part of the dashboard into view and put the cursor in it: the set-up checklist's steps (SetupChecklist.tsx)
 * land on the form they are about, not only on its tab. The tab is drawn after it is chosen, so the part is looked for
 * until it is there (for a few seconds at most). Its first field is focused, or the part itself where it has none.
 */
export function revealWhenReady(id: string, tries = 60, every = 50): void {
  if (typeof document === "undefined") return;
  const el = document.getElementById(id);
  if (!el) {
    if (tries > 0) setTimeout(() => revealWhenReady(id, tries - 1, every), every);
    return;
  }
  el.scrollIntoView?.({ behavior: "smooth", block: "start" });
  const field = el.matches("input, select, textarea, button")
    ? el
    : el.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])");
  if (field) field.focus({ preventScroll: true });
  else {
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }
}

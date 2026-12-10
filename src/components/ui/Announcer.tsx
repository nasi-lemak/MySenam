"use client";

/**
 * One polite live region for the whole site (docs/development/design-system.md#announcing): what an action did is
 * said to a screen reader the moment it happens, wherever the words appear on the page. `<Announcer />` is in the
 * layout once; anything calls `announce("Booking cancelled")`. The region is emptied first, so the same words said
 * twice are read twice.
 */
export const ANNOUNCER_ID = "site-announcer";

export function Announcer() {
  return <div id={ANNOUNCER_ID} role="status" aria-live="polite" aria-atomic="true" className="sr-only" />;
}

export function announce(message: string): void {
  if (typeof document === "undefined") return;
  const region = document.getElementById(ANNOUNCER_ID);
  if (!region) return;
  region.textContent = "";
  // On the next frame, so assistive technology sees a change even when the words are the same as last time.
  const set = () => {
    region.textContent = message;
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(set);
  else set();
}

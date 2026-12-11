"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * A panel a booking's control opened (move, change the time, cancel, correct, a series' weeks), brought to the person
 * who pressed it (OPS-5): scrolled into view when it opens, at any screen size, with the focus moved into it, so a
 * screen reader reads its name and a tablet's tap never looks dead because the panel opened out of sight. Escape
 * closes it, and the focus goes back to the control that opened it where that is still on the page.
 *
 * `label` names it ("Move MS-AB12CD"); give it a `key` per booking so another booking's panel opens afresh.
 */
export function FocusPanel({ label, onClose, testId, children }: { label: string; onClose: () => void; testId?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = ref.current;
    if (el) {
      el.scrollIntoView?.({ block: "start", behavior: "auto" });
      el.focus({ preventScroll: true });
    }
    return () => {
      // Only where the focus was left with the panel (on it, or lost to the page as it went), never taken from elsewhere.
      const at = document.activeElement;
      const lost = at === null || at === document.body || (el !== null && el.contains(at));
      if (opener && opener.isConnected && lost) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      tabIndex={-1}
      data-testid={testId}
      data-focus-panel=""
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close.current();
        }
      }}
      className="scroll-mt-20 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
    >
      {children}
    </div>
  );
}

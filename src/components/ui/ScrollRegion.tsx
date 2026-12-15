"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/**
 * A box that scrolls: a wide table or a code sample sideways, or a long list held to a height
 * (docs/development/design-system.md#tables-that-scroll, B187). While what it holds is wider (or taller) than the box,
 * the box is a keyboard stop with a name: `tabIndex` 0, `role`
 * region and the name of what it holds (the table's caption or heading, passed in), so a keyboard user reaches it and
 * scrolls with the arrow keys, and a screen reader says what the region is. While everything fits it is a plain box:
 * no stop, no landmark. It scrolls sideways (`overflow-x-auto`); a box held to a height adds `max-h-* overflow-auto` in
 * its `className`. Whether it overflows is measured on every change of size of the box or of what it holds
 * (`ResizeObserver`), never guessed from the window's width. It wraps the table and never changes it, so the table's
 * own semantics stay as they are; touch scrolling is the browser's own.
 */
export function ScrollRegion({
  label,
  as: Tag = "div",
  className = "",
  children,
  ...rest
}: {
  /** What the region holds, in the reader's language: usually the table's caption or the heading above it. */
  label: string;
  as?: "div" | "section" | "pre";
  className?: string;
  children: ReactNode;
  "data-testid"?: string;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const overflows = useOverflows(ref);
  return (
    <Tag
      ref={ref as never}
      className={`overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${className}`.trim()}
      // Only while there is something to scroll to: otherwise a stop with nothing to do, and a landmark for a table that fits.
      tabIndex={overflows ? 0 : undefined}
      role={overflows ? "region" : undefined}
      aria-label={overflows ? label : undefined}
      data-overflows={overflows ? "true" : undefined}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** Whether the element's content is wider or taller than the element, kept current as either changes size. */
function useOverflows(ref: RefObject<HTMLElement | null>): boolean {
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // A pixel of rounding is not something to scroll to.
    const measure = () => setOverflows(el.scrollWidth - el.clientWidth > 1 || el.scrollHeight - el.clientHeight > 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(measure);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(el);
      for (const child of Array.from(el.children)) sizes.observe(child);
    };
    watch();
    // A table drawn later (loaded, filtered) is a new child: watched too, and measured.
    const children = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => (watch(), measure()));
    children?.observe(el, { childList: true });
    return () => {
      sizes.disconnect();
      children?.disconnect();
    };
  }, [ref]);
  return overflows;
}

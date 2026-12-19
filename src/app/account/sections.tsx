"use client";

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import type { T } from "@/lib/i18n";
import { buttonClass } from "@/components/ui/Button";
import "@/lib/phrases/account";

/** One part of the account hub, for its in-page menu. */
export interface HubSection {
  id: string;
  label: string;
}

/**
 * The hub's parts (Coming up, Money, Family, Settings & data), one shown at a time, chosen here. Plain anchors, so they
 * work before any script; with it, choosing one changes what is shown under the menu and leaves the page where it is,
 * the menu still under the thumb, rather than jumping to the part's heading as a link to a place on the page would (on a
 * phone that scrolled the menu off the screen at every tap). The address keeps the part (Back returns to the one before).
 */
export function SectionNav({ t, sections, active }: { t: T; sections: HubSection[]; active: AccountSection }) {
  const nav = useRef<HTMLElement>(null);
  const choose = (e: ReactMouseEvent<HTMLAnchorElement>, id: string) => {
    // A new tab or window, or a modified click, is the browser's to handle.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (readHash(window.location.hash) !== id) {
      window.history.pushState(window.history.state, "", `#${id}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
    // Scrolled past the menu (it stays in place on a wide screen), the part chosen starts under it.
    const el = nav.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView?.({ block: "start" });
  };
  return (
    <nav ref={nav} aria-label={t("hub.nav")} data-testid="hub-nav" className="min-w-0 scroll-mt-2 lg:sticky lg:top-4">
      <ul className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:flex-col">
        {sections.map((s) => (
          <li key={s.id}>
            <a href={`#${s.id}`} onClick={(e) => choose(e, s.id)} aria-current={active === s.id ? "location" : undefined} className={`${buttonClass({ variant: active === s.id ? "primary" : "secondary", size: "lg" })} w-full text-center lg:justify-start lg:text-left`}>
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export type AccountSection = "overview" | "coming-up" | "saved-venues" | "money" | "family" | "settings";
const ACCOUNT_SECTIONS: AccountSection[] = ["overview", "coming-up", "saved-venues", "money", "family", "settings"];

function readHash(hash: string): string {
  try { return decodeURIComponent(hash.replace(/^#/, "")); }
  catch { return ""; }
}

/** Preserve legacy fragment links when their target moves into a focused view. */
export function accountSectionForHash(hash: string): AccountSection {
  const id = readHash(hash);
  if (hash === "" || hash === "#" || id === "overview") return "overview";
  const matches = (prefix: string) => id === prefix || id.startsWith(prefix + "-");
  if (matches("saved-venues") || matches("favourites") || matches("your-usual")) return "saved-venues";
  if (matches("money")) return "money";
  if ((matches("family") && !matches("family-session")) || matches("people") || matches("attendance") || matches("pmy-guardian")) return "family";
  if (matches("settings") || matches("profile") || matches("sporting-preferences")) return "settings";
  return "coming-up";
}

export function useAccountSection(): AccountSection {
  const [active, setActive] = useState<AccountSection>("overview");
  useEffect(() => {
    const read = () => setActive(accountSectionForHash(window.location.hash));
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener("popstate", read);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener("popstate", read);
    };
  }, []);
  return active;
}

/** Whether the address asks for this part of the page, or a place inside it (`#people`, `#attendance-12`). */
function askedFor(id: string, anchors: string[]): boolean {
  if (typeof window === "undefined") return false;
  const hash = readHash(window.location.hash);
  return hash === id || anchors.some((a) => hash === a || hash.startsWith(`${a}-`));
}

/** How long the detail must stay still before the place kept for it is let go, in milliseconds. */
export const SETTLE_MS = 1500;

/**
 * A part of the hub whose detail is fetched only once it comes near the screen (FAM-15, SYS-P2): its heading and
 * headline are drawn at once, from the summary; what is under them mounts when the section is within a screen of being
 * seen, when a link asks for it (its own id or one of `anchors`), or at once where the browser cannot tell. It keeps
 * `reserve` pixels, roughly what it will take, so what comes after does not jump when it fills (CLS): before the detail
 * mounts, and after, while its parts are still asking for what they show (each draws nothing until it has its answer).
 * The place is let go once the detail reaches it, when nothing moves, or once the detail has stayed still for
 * `SETTLE_MS` (B137): one step at most, where letting it go as the detail mounted was a fall and then a climb.
 */
export function LazySection({
  id,
  title,
  headline,
  reserve,
  anchors = [],
  active = true,
  children,
}: {
  id: string;
  title: string;
  headline?: ReactNode;
  /** The height kept for it while its detail is not yet drawn, in pixels. */
  reserve: number;
  /** Places inside it a link may ask for. */
  anchors?: string[];
  active?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  // The place is kept until the detail fills it or settles.
  const [held, setHeld] = useState(true);
  // The anchors as one value, so a list written inline does not restart the watching on every render.
  const anchorList = anchors.join(" ");
  useEffect(() => {
    if (shown || !active) return;
    const anchors = anchorList ? anchorList.split(" ") : [];
    if (typeof IntersectionObserver === "undefined" || askedFor(id, anchors)) {
      setShown(true);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShown(true);
    }, { rootMargin: "800px 0px" });
    watch.observe(el);
    const onHash = () => {
      if (askedFor(id, anchors)) setShown(true);
    };
    window.addEventListener("hashchange", onHash);
    return () => {
      watch.disconnect();
      window.removeEventListener("hashchange", onHash);
    };
  }, [id, anchorList, shown, active]);
  useEffect(() => {
    if (!shown || !held || !active) return;
    const el = ref.current;
    const inner = detail.current;
    // A browser that cannot watch sizes lets the place go as the detail mounts.
    if (!el || !inner || typeof ResizeObserver === "undefined") {
      setHeld(false);
      return;
    }
    let still: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(still);
      // As tall as the place kept: letting it go moves nothing.
      if (inner.getBoundingClientRect().bottom - el.getBoundingClientRect().top >= reserve) return setHeld(false);
      still = setTimeout(() => setHeld(false), SETTLE_MS);
    };
    const watch = new ResizeObserver(check);
    watch.observe(inner);
    check();
    return () => {
      watch.disconnect();
      clearTimeout(still);
    };
  }, [shown, held, reserve, active]);
  return (
    <section
      id={id}
      ref={ref}
      hidden={!active}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-4 space-y-4"
      style={held ? { minHeight: `${reserve}px` } : undefined}
      data-testid={`hub-${id}`}
      data-state={shown ? "shown" : "waiting"}
    >
      <h2 id={`${id}-title`} className="text-xl font-bold text-fg">
        {title}
      </h2>
      {headline}
      {shown ? <div ref={detail}>{children}</div> : null}
    </section>
  );
}

/**
 * A link to a place on the page (`/account#people`, `#waitlist`, `#attendance-12`) lands on it once it is drawn: the
 * browser looks for it only as the page first loads, before the parts that hold it have their detail. Watched for a
 * few seconds, then let go.
 */
export function useHashTarget(active: AccountSection): void {
  useEffect(() => {
    let stop: ReturnType<typeof setTimeout> | undefined;
    let watch: MutationObserver | undefined;
    const clear = () => {
      watch?.disconnect();
      clearTimeout(stop);
    };
    const scroll = () => {
      clear();
      const id = readHash(window.location.hash);
      if (!id || accountSectionForHash(window.location.hash) !== active) return;
      // The part itself (`#money`), chosen from the menu or by a link: shown under the menu, nothing to scroll to. Only a
      // place inside a part (`#people`, `#attendance-12`) is brought into view.
      if (ACCOUNT_SECTIONS.includes(id as AccountSection)) return;
      const target = () => document.getElementById(id) ?? document.getElementById(id.replace(/-\d+$/, ""));
      const tryScroll = () => {
        const el = target();
        if (!el || el.closest("[hidden]")) return false;
        el.scrollIntoView?.({ block: "start" });
        return true;
      };
      if (tryScroll() || typeof MutationObserver === "undefined") return;
      watch = new MutationObserver(() => { if (tryScroll()) clear(); });
      watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
      stop = setTimeout(clear, 8000);
    };
    scroll();
    window.addEventListener("hashchange", scroll);
    window.addEventListener("popstate", scroll);
    return () => {
      clear();
      window.removeEventListener("hashchange", scroll);
      window.removeEventListener("popstate", scroll);
    };
  }, [active]);
}

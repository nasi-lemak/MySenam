"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useT } from "@/components/Language";
import { currentNav, navLinks } from "@/components/SiteNav";

/**
 * Pages that keep the bar off (docs/development/design-system.md#the-bottom-bar-on-a-phone): the staff dashboard and
 * the private links staff, coaches and officials work from; a page whose one job is to pay, sign, book a lesson or
 * sign in, which keeps its own way on; a document to print; and the pages for venue operators. Everywhere else a
 * customer browses, it shows below 1,024 px.
 */
const OFF: RegExp[] = [
  /^\/admin(\/|$)/,
  /^\/(coach|officials)\//,
  /^\/oauth(\/|$)/,
  /^\/(receipt|account-invoice|gift)\//,
  /^\/venue\/[^/]+\/poster(\/|$)/,
  /^\/checkin\/entry\/[^/]+\/poster(\/|$)/,
  /^\/(payments|split)(\/|$)/,
  /^\/venue\/[^/]+\/(gift|lesson|waiver)(\/|$)/,
  /^\/(login|register|forgot-password|reset-password)(\/|$)/,
  /^\/(for-venues|list-your-venue|pricing)(\/|$)/,
];

/** Whether the bar is drawn on this page at all (responsive and page-action visibility is handled separately). */
export function bottomNavShown(pathname: string): boolean {
  return !OFF.some((re) => re.test(pathname));
}

/**
 * Only browsers without :has() need DOM observation. Their bar starts hidden
 * until the fallback knows the current page's state, including an already
 * open sheet on hydration. Watch the DOM rather than individual forms, so
 * portal content, async sheets and client-side navigation all use one rule.
 */
function useLegacyBottomNav(shown: boolean) {
  useEffect(() => {
    if (!shown || window.CSS?.supports?.("selector(:has(*))")) return;
    const root = document.documentElement;
    const sync = () => {
      const focused = document.activeElement;
      const typing = focused instanceof HTMLElement &&
        (focused.tagName === "TEXTAREA" ||
          (focused instanceof HTMLInputElement &&
            !["checkbox", "radio", "range", "button", "submit", "reset", "file", "color", "hidden"].includes(focused.type)) ||
          focused.getAttribute("contenteditable") === "true");
      const state = document.querySelector("[data-bottom-action]") ? "blocked" : typing ? "typing" : "ready";
      if (root.getAttribute("data-bottom-nav-legacy") !== state)
        root.setAttribute("data-bottom-nav-legacy", state);
    };
    // Observe removal as well as insertion and attribute changes, even
    // when a sheet is rendered in a portal outside the page's main content.
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true,
      attributeFilter: ["data-bottom-action", "contenteditable", "type"] });
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", sync);
    sync();
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", sync);
      root.removeAttribute("data-bottom-nav-legacy");
    };
  }, [shown]);
}

/**
 * One row, as many columns as destinations, its own height whatever the language or text size (the labels wrap,
 * never overflow), and the device's safe area below it (the home indicator), where the browser reports one.
 */
const ROW = "grid grid-flow-col auto-cols-fr pb-[env(safe-area-inset-bottom)]";
/** 56 px tall, over the 44 px a thumb needs; the words centred, wrapping in a narrow column (a long Tamil word included). */
const ITEM = "flex min-h-14 items-center justify-center px-1 py-1.5 text-center text-sm font-medium leading-tight [overflow-wrap:anywhere]";
/** The section you are in, as in the header: a screen reader is told, and it is underlined and bold, not coloured alone. */
const CURRENT = "font-semibold text-primary underline decoration-2 underline-offset-4";

/**
 * The customer's bottom bar on a phone or a narrow tablet: the header's own four destinations (Book, Classes while
 * there are any, Play, My Booking; `navLinks`), one tap each and in reach of a thumb, the one you are in marked
 * (`currentNav`). Hidden from 1,024 px up, where the header shows them in a row; on the pages in `OFF`; while a page
 * shows a sheet or action bar of its own at the foot of the screen (`data-bottom-action`, app/globals.css); while a
 * field is being typed into on a touch screen; and on a screen too short for it (a phone on its side).
 *
 * Never over the page: an invisible copy of the same row sits in the page's flow under the footer, so the last of the
 * page scrolls clear of the bar at any text size or in any language.
 */
export default function BottomNav({ classes = true }: { classes?: boolean }) {
  const t = useT();
  const pathname = usePathname() ?? "";
  const shown = bottomNavShown(pathname);
  useLegacyBottomNav(shown);
  if (!shown) return null;
  const current = currentNav(pathname);
  const links = navLinks(t, classes);
  return (
    <>
      <div aria-hidden data-bottom-nav="space" className={`invisible ${ROW} lg:hidden print:hidden`}>
        {links.map((l) => (
          <span key={l.href} className={ITEM}>
            {l.label}
          </span>
        ))}
      </div>
      <nav
        aria-label={t("nav.sections")}
        data-bottom-nav="bar"
        data-testid="bottom-nav"
        className={`fixed inset-x-0 bottom-0 z-20 ${ROW} border-t border-line bg-surface text-fg-muted shadow-[0_-2px_8px_rgba(15,23,42,0.06)] lg:hidden print:hidden`}
      >
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={`${ITEM} hover:text-primary-hover ${l.href === current ? CURRENT : ""}`}
            aria-current={l.href === current ? "page" : undefined}
          >
            {l.label}
          </Link>
        ))}
      </nav>
    </>
  );
}

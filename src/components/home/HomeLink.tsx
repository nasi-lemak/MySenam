"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { HOME_PANEL_PARAMS } from "@/lib/home-modes";

/**
 * The search panel's choices that change without the server drawing the page again (the activity does redraw it, so
 * the server's links already carry it): the way, the day, the time, the level and the length.
 */
const KEPT = HOME_PANEL_PARAMS.filter((k) => k !== "sport");

/**
 * `href` with the panel's choices as the address has them now, so a link drawn before somebody changed the day or the
 * way still keeps what they chose.
 */
export function withPanel(href: string, now: string): string {
  const url = new URL(href, "http://x");
  const current = new URLSearchParams(now);
  for (const k of KEPT) {
    const v = current.get(k);
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  const qs = url.searchParams.toString();
  return `${url.pathname}${qs ? `?${qs}` : ""}`;
}

/**
 * A link of the front page's venue list (an area, a must-have, the next page): it keeps the search panel's choices
 * (DSC-04 of the product redesign audit, 10 December 2026). The server writes them into `href`, which works with no
 * script; once the page has its script, the choices made since it was drawn are taken from the address as well.
 */
export function HomeLink({ href, scroll = true, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const router = useRouter();
  return (
    <Link
      {...rest}
      href={href}
      scroll={scroll}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        router.push(withPanel(href, window.location.search), { scroll });
      }}
    />
  );
}

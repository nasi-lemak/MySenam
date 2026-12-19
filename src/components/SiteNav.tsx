"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import AuthNav from "@/components/AuthNav";
import { signOut, signedInUser } from "@/components/signed-in";
import { LanguageToggle, useT } from "@/components/Language";
import { TAP_NAV } from "@/components/ui/Button";
import type { T } from "@/lib/i18n";

/**
 * Every tap target here is 44 pixels tall on a phone and on any touch screen (B97; the booking path's size), 36 with a
 * mouse on a wide screen. Text links default to the height of their line, which on a phone is about twenty — fine to
 * read and awkward to hit, which is the kind of thing nobody notices on a mouse.
 */
const ITEM = `inline-flex ${TAP_NAV} items-center rounded-md px-2 transition hover:text-brand-700`;
/** The section you are in: marked for a screen reader and drawn underlined, not by colour alone. */
const CURRENT = "text-brand-800 underline decoration-2 underline-offset-4";

/** What *Play* covers: playing with others, and the communities and teams you play in. */
const PLAY_SECTION = ["/play", "/games", "/tournaments", "/leagues", "/team-leagues", "/ladders", "/teams"];

/**
 * The menu item for the page being shown, if any: *Play* for every page of playing with others (games and their
 * groups, tournaments, box leagues, team leagues, ladders, teams), else the item whose page or pages below it these are.
 */
export function currentNav(pathname: string): "/search" | "/classes" | "/play" | "/my-booking" | null {
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (PLAY_SECTION.some(under)) return "/play";
  for (const href of ["/search", "/classes", "/my-booking"] as const) if (under(href)) return href;
  return null;
}

/**
 * The four destinations (Book, Classes, Play, My Booking): the header's on a wide screen and in the phone's menu, and the
 * bottom bar's on a phone (components/BottomNav.tsx), so the two never differ. Classes always on MySenam's own site; on
 * a storefront or an install of one business only while there is one to find (ADR 0095): the page itself stays.
 */
export function navLinks(t: T, classes: boolean): { href: "/search" | "/classes" | "/play" | "/my-booking"; label: string }[] {
  return [
    { href: "/search", label: t("nav.find") },
    ...(classes ? [{ href: "/classes" as const, label: t("nav.classes") }] : []),
    { href: "/play", label: t("nav.play") },
    { href: "/my-booking", label: t("nav.myBooking") },
  ];
}

/**
 * The customer's navigation.
 *
 * Hidden on the dashboard: a member of staff working the counter has no use
 * for "Book", and being shown "Sign in" while already signed in as an
 * operator reads as a bug. The two are genuinely different logins — the header
 * just has no business implying otherwise. For the same reason the way in for
 * staff is in the footer, not here: "Admin" in a customer's header means
 * nothing to them.
 *
 * On a phone it is one row — the name, signing in, a menu — the four
 * destinations being on the bottom bar (components/BottomNav.tsx) and in the menu, with the rest (the venue's pages,
 * the language) in the menu (two rows at a large text size, never off the screen), rather than three wrapped rows
 * covering a sixth of the screen on every page.
 */
export default function SiteNav({ listVenue = false, classes = true }: { listVenue?: boolean; classes?: boolean }) {
  const t = useT();
  const pathname = usePathname() ?? "";
  const onDashboard = pathname.startsWith("/admin");
  const [open, setOpen] = useState(false);
  // Only a confirmed signed-out customer sees business acquisition in the header. A pending or failed
  // lookup hides it, and an old route's answer cannot flash the links after sign-in.
  const [guestPath, setGuestPath] = useState<string | null>(null);
  useEffect(() => {
    if (!listVenue || onDashboard) return;
    let active = true;
    setGuestPath(null);
    signedInUser(pathname).then((user) => {
      if (active) setGuestPath(user === null ? pathname : null);
    }).catch(() => {
      if (active) setGuestPath(null);
    });
    return () => { active = false; };
  }, [listVenue, onDashboard, pathname]);
  const showVenueLinks = listVenue && guestPath === pathname;

  // A tap on a link in the menu goes somewhere; the menu should not follow.
  useEffect(() => setOpen(false), [pathname]);
  // Signed in, the phone's menu offers the account and signing out (the header's chip is a link to the account). The
  // page's one answer, shared with the chip (components/signed-in.ts): no second request.
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (onDashboard) return;
    let active = true;
    signedInUser(pathname).then((u) => { if (active) setSignedIn(u !== null); }).catch(() => { if (active) setSignedIn(false); });
    return () => { active = false; };
  }, [onDashboard, pathname]);

  if (onDashboard)
    return (
      <nav className="flex items-center text-sm font-medium text-slate-600">
        <LanguageToggle staff />
      </nav>
    );

  // Four, not seven: booking, classes, playing with others (games,
  // tournaments, leagues, ladders, groups, teams — under /play), and your
  // booking. The logo is home. The one for the page shown says so (`currentNav`).
  const current = currentNav(pathname);
  const links = navLinks(t, classes);

  return (
    <nav className="flex min-w-0 flex-wrap items-center gap-x-1 text-sm font-medium text-slate-600">
      {/* Wide screens: everything in one row. */}
      <div className="hidden items-center gap-x-1 lg:flex">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className={l.href === current ? `${ITEM} ${CURRENT}` : ITEM} aria-current={l.href === current ? "page" : undefined}>
            {l.label}
          </Link>
        ))}
        {showVenueLinks && (
          <Link href="/for-venues" className={ITEM}>
            {t("fit.nav")}
          </Link>
        )}
        {showVenueLinks && (
          <Link
            href="/list-your-venue"
            className={`ml-1 inline-flex ${TAP_NAV} items-center rounded-full border border-slate-300 px-3 transition hover:border-brand-600 hover:text-brand-700`}
          >
            {t("nav.listVenue")}
          </Link>
        )}
        <AuthNav menu />
        <LanguageToggle />
      </div>

      {/* Phones and narrower screens: signing in, and a menu; the four destinations are on the bottom bar as well. */}
      {/* Wraps at a large text size rather than pushing signing in and the menu off the screen (WCAG 1.4.4, 1.4.10). */}
      <div className="flex flex-wrap items-center justify-end gap-x-1 gap-y-1 lg:hidden">
        <AuthNav />
        <button
          type="button"
          aria-expanded={open}
          aria-controls="site-menu"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-slate-300 px-2"
        >
          <span aria-hidden>{open ? "✕" : "☰"}</span>
          <span className="sr-only">{t("nav.menu")}</span>
        </button>
      </div>
      {open && (
        <div
          id="site-menu"
          className="absolute inset-x-0 top-full border-b border-slate-200 bg-white px-4 py-2 shadow-sm lg:hidden"
        >
          {links.map((l) => (
            <Link key={l.href} href={l.href} className={`${ITEM} w-full${l.href === current ? ` ${CURRENT}` : ""}`} aria-current={l.href === current ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
          {showVenueLinks && (
            <Link href="/for-venues" className={`${ITEM} w-full`}>
              {t("fit.nav")}
            </Link>
          )}
          {showVenueLinks && (
            <Link href="/list-your-venue" className={`${ITEM} w-full`}>
              {t("nav.listVenue")}
            </Link>
          )}
          {signedIn && (
            <div className="mt-1 border-t border-slate-200 pt-1" data-testid="menu-account">
              <Link href="/account" className={`${ITEM} w-full`}>
                {t("nav.account")}
              </Link>
              <button type="button" onClick={() => void signOut()} className={`${ITEM} w-full text-left`} data-testid="menu-sign-out">
                {t("nav.signOut")}
              </button>
            </div>
          )}
          <div className="py-1">
            <LanguageToggle />
          </div>
        </div>
      )}
    </nav>
  );
}

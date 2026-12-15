import type { Metadata, Viewport } from "next";
import Link from "next/link";
import SiteNav from "@/components/SiteNav";
import { PlayerJourneyScope } from "@/components/PlayerJourneyLinks";
import BottomNav from "@/components/BottomNav";
import { LanguageProvider } from "@/components/Language";
import { catalogue } from "@/lib/activities";
import ErrorReporter from "@/components/ErrorReporter";
import { currentLocale, currentSiteName, serverT } from "@/lib/locale";
import { accentCss, currentStorefront } from "@/lib/storefront";
import { BRAND } from "@/lib/brand-colours";
import { baseUrl } from "@/lib/outbox";
import { DEFAULT_SITE_NAME, siteName } from "@/lib/site";
import { isMarketplace, isSyntheticInstall } from "@/lib/mode";
import { region } from "@/lib/region";
import "./globals.css";
import { Announcer } from "@/components/ui/Announcer";
import { hasUpcomingClasses, sportsOfferedAt } from "@/lib/store";
import { hasPublicCoaching } from "@/lib/coach-finder";
import { sportLabel } from "@/lib/i18n";

export const viewport: Viewport = { themeColor: BRAND.field };

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return {
    title: t("meta.title"),
    description: t("meta.description"),
    // Added to a home screen: its icon, and a title bar in the site's colour (app/manifest.ts). The same icon in the
    // browser's tab, named here so a first visit does not ask for a `/favicon.ico` there is none of (B98).
    icons: { icon: [{ url: "/app-icon/192", type: "image/png", sizes: "192x192" }], apple: "/app-icon/192" },
    appleWebApp: { capable: true, title: siteName() },
    // A staging or acceptance install (invented data only) is kept out of search engines, page by page as well as in
    // robots.txt; a page that sets its own `robots` is already noindex.
    ...(isSyntheticInstall() ? { robots: { index: false, follow: false } } : {}),
  };
}

/** How many activities the footer names before "and more". */
const FOOTER_ACTIVITIES = 5;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await currentLocale();
  const t = await serverT();
  const storefront = await currentStorefront();
  const site = await currentSiteName();
  // The activity catalogue, for every client component's names and icons.
  const activities = await catalogue();
  // What is offered here, named in the footer (the first few, in the catalogue's order): what the site is for, said by
  // what its venues have, not as courts alone.
  const offered = await sportsOfferedAt(storefront?.venueIds).catch(() => []);
  const offeredList = offered.slice(0, FOOTER_ACTIVITIES).map((s) => sportLabel(t, s)).join(", ");
  // Classes in the navigation (header and bottom bar): always on MySenam's own site, elsewhere while there is one (ADR 0095).
  const classes =
    (isMarketplace() && !storefront) || (await hasUpcomingClasses(storefront?.venueIds).catch(() => true)) || (await hasPublicCoaching(storefront?.venueIds).catch(() => true));

  return (
    <html lang={locale === "zh" ? "zh-Hans" : locale}>
      <body>
        {storefront?.accentColor && (
          // Validated as #rrggbb when saved, and again when written out.
          <style dangerouslySetInnerHTML={{ __html: accentCss(storefront.accentColor) }} />
        )}
        <LanguageProvider locale={locale} site={site} country={region().country} activities={activities}>
          <ErrorReporter />
          {/* The first thing a keyboard reaches: past the header to the page's own content (WCAG 2.4.1). */}
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:font-semibold focus:text-primary focus:shadow-sm">
            {t("site.skipToContent")}
          </a>
          <Announcer />
          {isSyntheticInstall() && (
            // Never mistaken for the real site: every page of a staging install says nothing on it is real.
            <p role="note" className="m-0 border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm font-medium text-amber-900 print:hidden">
              {t("site.synthetic")}
            </p>
          )}
          <header className="sticky top-0 print:hidden z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
            {/* Wraps rather than overflows: at twice the text size on a phone, signing in and the menu move to a second row and stay reachable (WCAG 1.4.4). */}
            <div className="relative mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-3">
              <Link href="/" className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-brand-500">
                {storefront?.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- any https host, sized here
                  <img src={storefront.logoUrl} alt="" className="h-8 w-auto max-w-[8rem] object-contain" />
                ) : (
                  <span aria-hidden>🏸</span>
                )}
                {site === DEFAULT_SITE_NAME ? (
                  <span>
                    My<span className="text-slate-900">Senam</span>
                  </span>
                ) : (
                  <span>{site}</span>
                )}
              </Link>
              <SiteNav listVenue={isMarketplace() && !storefront} classes={classes} />
            </div>
          </header>
          <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8 focus:outline-none"><PlayerJourneyScope enabled={isMarketplace() && !storefront}>{children}</PlayerJourneyScope></main>
          {/* Its links are not fetched ahead (`prefetch={false}`): on a short page the footer is in view at once, and each
              link's page was fetched over mobile data nobody had asked for (mobile audit, 25 November 2026). */}
          <footer className="print:hidden border-t border-slate-200 py-6 text-center text-sm text-slate-500">
            <p>{t("footer.tagline")}</p>
            {offered.length > 0 && (
              <p className="mt-0.5" data-testid="footer-activities">
                {t(offered.length > FOOTER_ACTIVITIES ? "footer.forMore" : "footer.for", { list: offeredList })}
              </p>
            )}
            <p className="mt-1.5">
              <Link
                prefetch={false}
                href="/privacy"
                className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-md px-2 hover:text-brand-700 hover:underline"
              >
                {t("footer.privacy")}
              </Link>
              <Link
                prefetch={false}
                href="/terms"
                className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-md px-2 hover:text-brand-700 hover:underline"
              >
                {t("footer.terms")}
              </Link>
              {isMarketplace() && !storefront && (
                <Link
                  prefetch={false}
                  href="/for-venues"
                  className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-md px-2 hover:text-brand-700 hover:underline"
                >
                  {t("fit.nav")}
                </Link>
              )}
              {isMarketplace() && !storefront && (
                <Link
                  prefetch={false}
                  href="/list-your-venue"
                  className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-md px-2 hover:text-brand-700 hover:underline"
                >
                  {t("footer.listVenue")}
                </Link>
              )}
              {isMarketplace() && !storefront && (
                <Link
                  prefetch={false}
                  href="/pricing"
                  className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-md px-2 hover:text-brand-700 hover:underline"
                >
                  {t("pricing.title")}
                </Link>
              )}
              <Link
                prefetch={false}
                href="/support"
                className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-md px-2 hover:text-brand-700 hover:underline"
              >
                {t("sup.footer")}
              </Link>
              <Link
                prefetch={false}
                href="/admin"
                className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-md px-2 hover:text-brand-700 hover:underline"
              >
                {t("footer.staff")}
              </Link>
            </p>
            {storefront && (
              <p className="mt-1.5 text-xs text-slate-500">
                Bookings by{" "}
                <a href={baseUrl()} className="hover:text-brand-700 hover:underline">
                  {siteName()}
                </a>
              </p>
            )}
          </footer>
          {/* On a phone, the same destinations at the foot of the screen (components/BottomNav.tsx); after the footer, so its
              space in the page's flow is the last thing a page scrolls to. */}
          <BottomNav classes={classes} />
        </LanguageProvider>
      </body>
    </html>
  );
}

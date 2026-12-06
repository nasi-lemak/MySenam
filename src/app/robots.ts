import type { MetadataRoute } from "next";
import { isSyntheticInstall } from "@/lib/mode";
import { siteOrigin } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Venues and listings are for search engines (except on a staging install, `isSyntheticInstall`); accounts, staff pages and links sent to one person are not. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  // A staging or acceptance install holds invented data only: nothing on it is for search engines.
  if (isSyntheticInstall()) return { rules: { userAgent: "*", disallow: "/" } };
  const origin = await siteOrigin();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api/", "/account", "/my-booking", "/receipt/", "/review/", "/unsubscribe/", "/coach/", "/split/", "/ack/", "/payments/", "/waitlist/", "/reset-password", "/forgot-password", "/login", "/register", "/checkin"],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}

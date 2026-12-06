import { shareImage } from "@/components/fit/ShareImage";
import { businessType } from "@/lib/guide/business-types";
import { typeName } from "@/lib/guide/public/present";
import { shareLocale } from "@/lib/for-venues-seo";
import { translator } from "@/lib/i18n";
import { currentSiteName } from "@/lib/locale";
import { isMarketplace } from "@/lib/mode";
import { siteOrigin } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** A type page's preview picture for a shared link: the kind of business, and how the site fits it (docs/features/venue-guide.md#sharing-and-search). */
export async function GET(_req: Request, { params }: { params: Promise<{ type: string }> }) {
  const known = businessType((await params).type);
  if (!known || !isMarketplace()) return new Response("Not found", { status: 404 });
  const site = await currentSiteName();
  const t = translator(shareLocale(), site);
  return shareImage({
    site,
    eyebrow: t("fit.nav"),
    heading: typeName(t, known.id),
    sub: t("fit.title"),
    address: `${new URL(await siteOrigin()).host}/for-venues/${known.id}`,
  });
}

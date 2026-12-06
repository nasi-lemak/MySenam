import { shareImage } from "@/components/fit/ShareImage";
import { shareLocale } from "@/lib/for-venues-seo";
import { translator } from "@/lib/i18n";
import { currentSiteName } from "@/lib/locale";
import { isMarketplace } from "@/lib/mode";
import { siteOrigin } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** The sales page's preview picture for a shared link: its name, its heading and the line under it (docs/features/venue-guide.md#sharing-and-search). */
export async function GET() {
  if (!isMarketplace()) return new Response("Not found", { status: 404 });
  const site = await currentSiteName();
  const t = translator(shareLocale(), site);
  return shareImage({
    site,
    eyebrow: t("fv.hero.eyebrow"),
    heading: t("fv.hero.title"),
    sub: t("fv.hero.lead"),
    address: `${new URL(await siteOrigin()).host}/for-venues`,
  });
}

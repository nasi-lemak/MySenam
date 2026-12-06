import type { Metadata } from "next";
import { mayShowVenue, pageViewer } from "@/lib/listing";
import { currentSiteName } from "@/lib/locale";
import { siteOrigin, venueIsListed } from "@/lib/seo";
import { currentStorefront, shows } from "@/lib/storefront";

/** Nothing to say: the page shows "not found" to this visitor, so its title names nothing and it is not indexed. */
const HIDDEN: Metadata = { robots: { index: false, follow: false } };

/** The longest description written: a search result shows about this much. */
const DESCRIPTION_MAX = 200;

/** Words cut at a word's end within `max`, with an ellipsis where something was cut. */
export function clip(text: string, max = DESCRIPTION_MAX): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const end = cut.lastIndexOf(" ");
  return `${(end > max / 2 ? cut.slice(0, end) : cut).replace(/[\s.,;:·]+$/, "")}…`;
}

/**
 * What a competition's page tells a search engine and a shared link (docs/features/tournaments.md#finding-competitions;
 * decision D3, 6 December 2026): its name, a short description from what the public page shows, and its canonical address.
 * No structured data. A competition this visitor may not see (not found, called off, at a venue hidden from them or not on
 * this storefront) is named nowhere; one at a venue kept out of public lists (private, members only and unlisted, a draft
 * shown to its staff) is not indexed.
 */
export async function competitionMetadata(
  found: { venueId: number; path: string; title: string; description: string } | null
): Promise<Metadata> {
  if (!found) return HIDDEN;
  if (!shows(await currentStorefront(), found.venueId)) return HIDDEN;
  if (!(await mayShowVenue(found.venueId, await pageViewer())).show) return HIDDEN;
  const origin = await siteOrigin();
  const url = `${origin}${found.path}`;
  const title = `${found.title} | ${await currentSiteName()}`;
  const description = clip(found.description);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title: found.title, description, url, type: "website" },
    ...((await venueIsListed(found.venueId)) ? {} : { robots: { index: false, follow: false } }),
  };
}

/** A page's id from its address: a positive whole number, or null. */
export function idOf(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

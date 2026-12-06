import type { Metadata } from "next";
import { offeredLocales, type Locale } from "./i18n";
import { region, roundMoney } from "./region";
import type { VenueOffer } from "./venue-offer";

/**
 * What a search engine and a shared link are told about the sales page and the
 * type pages (docs/features/venue-guide.md#sharing-and-search): the preview
 * picture, and schema.org's words for the application, its questions and where
 * a type page sits. Built only from what the pages already say: the offer from
 * `venueOffer()`, the questions from the list the page renders. Never a rating,
 * a review or a count the application does not hold.
 */

export type JsonLd = Record<string, unknown>;

/** The preview picture's size, as the image route draws it and the metadata names it. */
export const SHARE_IMAGE = { width: 1200, height: 630 } as const;

/** Where a page's preview picture is drawn: `/for-venues/share-image`, or the type page's own. */
export const shareImagePath = (page: string): string => `${page}/share-image`;

/**
 * The Open Graph and Twitter (X) fields for a page: its title and description,
 * its canonical address, and its preview picture at an absolute address, so a
 * shared link shows the picture whatever host the request came in on.
 */
export function sharing(origin: string, page: string, title: string, description: string, alt: string): Pick<Metadata, "openGraph" | "twitter"> {
  const image = { url: `${origin}${shareImagePath(page)}`, width: SHARE_IMAGE.width, height: SHARE_IMAGE.height, alt };
  return {
    openGraph: { title, description, url: `${origin}${page}`, type: "website", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

/**
 * The language the preview picture is written in: the install's first, as a
 * crawler with no cookie sees the page, or English where that one is not
 * written in Latin letters. The picture's only font is the one Next bundles
 * (Latin), and a missing glyph would make the renderer fetch a font from the
 * network, which the picture never does.
 */
export function shareLocale(): Locale {
  const first = offeredLocales()[0] ?? "en";
  return first === "en" || first === "ms" ? first : "en";
}

/**
 * What a venue is charged, as schema.org says it, from the offer alone: nothing
 * set is a price of 0 (listing is free while the marketplace launches); a flat
 * fee is that price a month; saved tiers are their lowest and, when the plan has
 * a top, their highest monthly fee. In the install's own currency. Null when
 * nothing can be said.
 */
export function offersJsonLd(offer: VenueOffer): JsonLd | null {
  const currency = region().currency.code;
  const month = { "@type": "UnitPriceSpecification", unitCode: "MON", priceCurrency: currency };
  const p = offer.pricing;
  if (p.kind === "free") return { "@type": "Offer", price: 0, priceCurrency: currency };
  if (p.kind === "flat") {
    const price = roundMoney(p.fee);
    return { "@type": "Offer", price, priceCurrency: currency, priceSpecification: { ...month, price } };
  }
  if (p.tiers.length === 0) return null;
  const fees = p.tiers.map((tier) => roundMoney(tier.monthlyFee));
  // Past a last tier with a limit, each court or room adds `extraEach`: the price has no top to state.
  const last = p.tiers[p.tiers.length - 1];
  const topped = last.upTo === null || p.extraEach === 0;
  return {
    "@type": "AggregateOffer",
    priceCurrency: currency,
    lowPrice: Math.min(...fees),
    ...(topped ? { highPrice: Math.max(...fees) } : {}),
    offerCount: p.tiers.length,
  };
}

/** The application the sales page sells, as a `SoftwareApplication`. */
export function applicationJsonLd(a: { name: string; url: string; description: string; image: string; offer: VenueOffer }): JsonLd {
  const offers = offersJsonLd(a.offer);
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: a.name,
    url: a.url,
    description: a.description,
    image: a.image,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    ...(offers ? { offers } : {}),
  };
}

/** The questions a page answers, exactly as it renders them, as a `FAQPage`. */
export function faqJsonLd(items: readonly { q: string; a: string }[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}

/** Where a page sits, from the top down, as a `BreadcrumbList`. */
export function breadcrumbJsonLd(trail: readonly { name: string; url: string }[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })),
  };
}

/** The text of a `<script type="application/ld+json">`, with `<` escaped so nothing in it can close the script. */
export const jsonLdText = (data: JsonLd): string => JSON.stringify(data).replace(/</g, "\\u003c");

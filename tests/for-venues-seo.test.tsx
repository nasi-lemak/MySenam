// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { BUSINESS_TYPE_IDS } from "../src/lib/guide/business-types";
import { typeName } from "../src/lib/guide/public/present";
import { jsonLdText, offersJsonLd } from "../src/lib/for-venues-seo";
import { translator } from "../src/lib/i18n";
import { SUGGESTED_TIERS, setPlanTiers } from "../src/lib/plans";
import { venueOffer } from "../src/lib/venue-offer";
import { venueFaqItems } from "../src/components/fit/VenueFaq";
import ForVenuesPage, { generateMetadata as salesMetadata } from "../src/app/for-venues/page";
import ForVenueTypePage, { generateMetadata as typeMetadata } from "../src/app/for-venues/[type]/page";
import { GET as salesImage } from "../src/app/for-venues/share-image/route";
import { GET as typeImage } from "../src/app/for-venues/[type]/share-image/route";

/**
 * What a shared link and a search engine are given for `/for-venues` and the
 * type pages (docs/features/venue-guide.md#sharing-and-search): a picture drawn
 * without the network, Open Graph and Twitter fields on the canonical address,
 * and schema.org data that says only what the page says: the offer from
 * `venueOffer()`, the questions the page renders, never a rating or a review.
 */

const ORIGIN = "https://book.example.my";
const ENV = { ...process.env };
afterEach(async () => {
  delete window.__MYSENAM_COUNTRY__;
  for (const k of ["MYSENAM_MARKETPLACE", "MYSENAM_COUNTRY", "MYSENAM_VENUE_FEE", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"]) {
    if (ENV[k] === undefined) delete process.env[k];
    else process.env[k] = ENV[k];
  }
  await setPlanTiers({ tiers: [], extraEach: 0 });
  vi.restoreAllMocks();
});

const dom = (markup: string) => new DOMParser().parseFromString(`<!doctype html><body>${markup}</body>`, "text/html");
async function salesPage(params: Record<string, string> = {}) {
  process.env.MYSENAM_MARKETPLACE = "on";
  return dom(renderToStaticMarkup((await ForVenuesPage({ searchParams: Promise.resolve(params) })) as never));
}
async function typePage(type: string) {
  process.env.MYSENAM_MARKETPLACE = "on";
  return dom(renderToStaticMarkup((await ForVenueTypePage({ params: Promise.resolve({ type }), searchParams: Promise.resolve({}) })) as never));
}
type Data = Record<string, unknown>;
const jsonLd = (d: Document): Data[] => [...d.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent!) as Data);
const ofType = (d: Document, type: string) => jsonLd(d).find((x) => x["@type"] === type);
const keysOf = (x: unknown): string[] => (x && typeof x === "object" ? Object.entries(x).flatMap(([k, v]) => [k, ...keysOf(v)]) : []);

describe("the metadata a shared link and a search engine read", () => {
  it("gives the sales page its picture, title and description on the canonical address, for Open Graph and Twitter", async () => {
    process.env.MYSENAM_MARKETPLACE = "on";
    const m = await salesMetadata({ searchParams: Promise.resolve({}) });
    const image = { url: `${ORIGIN}/for-venues/share-image`, width: 1200, height: 630, alt: translator("en")("fv.hero.title") };
    expect(m.alternates?.canonical).toBe(`${ORIGIN}/for-venues`);
    expect(m.openGraph).toMatchObject({ url: `${ORIGIN}/for-venues`, title: m.title, description: m.description, images: [image] });
    expect(m.twitter).toMatchObject({ card: "summary_large_image", title: m.title, description: m.description, images: [image] });
    expect(m.robots).toBeUndefined();
    // A chosen combination keeps its picture and points back to the page, but stays out of the index.
    const chosen = await salesMetadata({ searchParams: Promise.resolve({ types: "gym-and-fitness" }) });
    expect(chosen.robots).toEqual({ index: false, follow: true });
    expect(chosen.openGraph).toMatchObject({ url: `${ORIGIN}/for-venues`, images: [image] });
  });

  it("gives each of the thirteen type pages its own picture on its own canonical address", async () => {
    process.env.MYSENAM_MARKETPLACE = "on";
    expect(BUSINESS_TYPE_IDS.length).toBe(13);
    for (const id of BUSINESS_TYPE_IDS) {
      const m = await typeMetadata({ params: Promise.resolve({ type: id }), searchParams: Promise.resolve({}) });
      expect(m.alternates?.canonical, id).toBe(`${ORIGIN}/for-venues/${id}`);
      expect(m.openGraph, id).toMatchObject({ url: `${ORIGIN}/for-venues/${id}`, title: m.title, images: [{ url: `${ORIGIN}/for-venues/${id}/share-image`, width: 1200, height: 630 }] });
      expect(m.twitter, id).toMatchObject({ card: "summary_large_image", images: [{ url: `${ORIGIN}/for-venues/${id}/share-image` }] });
    }
    const unknown = await typeMetadata({ params: Promise.resolve({ type: "bowling" }), searchParams: Promise.resolve({}) });
    expect(unknown.openGraph).toBeUndefined();
    expect(unknown.robots).toEqual({ index: false, follow: false });
  });
});

describe("the structured data", () => {
  it("describes the application with the offer as venueOffer() reads it, and never a rating or a review", async () => {
    // Nothing set: listing is free while the marketplace launches, a price of 0.
    let d = await salesPage();
    let app = ofType(d, "SoftwareApplication")!;
    expect(app).toMatchObject({
      "@context": "https://schema.org",
      name: "MySenam",
      url: `${ORIGIN}/for-venues`,
      image: `${ORIGIN}/for-venues/share-image`,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      offers: { "@type": "Offer", price: 0, priceCurrency: "MYR" },
    });
    expect((await venueOffer()).pricing.kind).toBe("free");

    // A flat fee: that price a month.
    process.env.MYSENAM_VENUE_FEE = "35";
    app = ofType(await salesPage(), "SoftwareApplication")!;
    expect(app.offers).toMatchObject({ "@type": "Offer", price: 35, priceCurrency: "MYR", priceSpecification: { unitCode: "MON", price: 35 } });
    delete process.env.MYSENAM_VENUE_FEE;

    // Saved tiers: the lowest and highest monthly fee; past a limited last tier each court adds more, so no highest.
    await setPlanTiers(SUGGESTED_TIERS);
    const offer = await venueOffer();
    if (offer.pricing.kind !== "tiers") throw new Error("tiers");
    d = await salesPage();
    app = ofType(d, "SoftwareApplication")!;
    expect(app.offers).toEqual({ "@type": "AggregateOffer", priceCurrency: "MYR", lowPrice: Math.min(...offer.pricing.tiers.map((x) => x.monthlyFee)), offerCount: offer.pricing.tiers.length });
    expect(app.offers).toEqual(offersJsonLd(offer));
    expect((app.offers as Data).lowPrice).toBe(offer.fromFee);
    await setPlanTiers({ tiers: [{ name: "Small", upTo: 5, monthlyFee: 20 }, { name: "Any size", upTo: null, monthlyFee: 80 }], extraEach: 0 });
    app = ofType(await salesPage(), "SoftwareApplication")!;
    expect(app.offers).toMatchObject({ "@type": "AggregateOffer", lowPrice: 20, highPrice: 80, offerCount: 2 });

    for (const x of jsonLd(d)) {
      expect(keysOf(x)).not.toContain("aggregateRating");
      expect(keysOf(x)).not.toContain("review");
    }
  });

  it("is in the install's own currency: Singapore dollars on a Singapore install", async () => {
    process.env.MYSENAM_COUNTRY = "SG";
    // Under jsdom the region is read from the page, as in a browser.
    window.__MYSENAM_COUNTRY__ = "SG";
    process.env.MYSENAM_VENUE_FEE = "29";
    const app = ofType(await salesPage(), "SoftwareApplication")!;
    expect(app.offers).toMatchObject({ price: 29, priceCurrency: "SGD" });
    expect(JSON.stringify(app)).not.toContain("MYR");
  });

  it("asks exactly the questions the page renders, with the answers it gives, as the settings change them", async () => {
    for (const setup of [
      async () => {},
      async () => {
        await setPlanTiers(SUGGESTED_TIERS);
        process.env.WHATSAPP_TOKEN = "test-token";
        process.env.WHATSAPP_PHONE_NUMBER_ID = "1";
      },
    ]) {
      await setup();
      const d = await salesPage();
      const faq = ofType(d, "FAQPage")! as { mainEntity: { "@type": string; name: string; acceptedAnswer: { text: string } }[] };
      const shown = [...d.querySelectorAll("#faq details")].map((x) => ({
        q: x.querySelector("summary")!.firstChild!.textContent,
        a: x.querySelector("p")!.textContent,
      }));
      expect(shown.length).toBeGreaterThan(5);
      expect(faq.mainEntity.map((e) => ({ q: e.name, a: e.acceptedAnswer.text }))).toEqual(shown);
      expect(faq.mainEntity.every((e) => e["@type"] === "Question")).toBe(true);
      expect(shown.map((x) => x.q)).toEqual(venueFaqItems(translator("en"), await venueOffer()).map((x) => x.q));
    }
  });

  it("is only on the bare page; a chosen combination has none", async () => {
    expect(jsonLd(await salesPage({ types: "gym-and-fitness" }))).toEqual([]);
  });

  it("places each type page under For venues", async () => {
    const t = translator("en");
    for (const id of BUSINESS_TYPE_IDS) {
      const list = ofType(await typePage(id), "BreadcrumbList")!;
      expect(list.itemListElement, id).toEqual([
        { "@type": "ListItem", position: 1, name: "For venues", item: `${ORIGIN}/for-venues` },
        { "@type": "ListItem", position: 2, name: typeName(t, id), item: `${ORIGIN}/for-venues/${id}` },
      ]);
    }
  });

  it("escapes what could close its script", () => {
    const text = jsonLdText({ name: "</script><script>alert(1)</script>" });
    expect(text).not.toContain("<");
    expect(JSON.parse(text).name).toBe("</script><script>alert(1)</script>");
  });
});

describe("the preview picture", () => {
  const PNG = [0x89, 0x50, 0x4e, 0x47];

  it("is drawn for the sales page and each type page as a PNG, without fetching anything", async () => {
    process.env.MYSENAM_MARKETPLACE = "on";
    const fetched = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("the picture must not use the network"));
    const responses = [await salesImage(), await typeImage(new Request(`${ORIGIN}/x`), { params: Promise.resolve({ type: "badminton-and-pickleball" }) })];
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect([...bytes.slice(0, 4)]).toEqual(PNG);
      expect(bytes.length).toBeGreaterThan(5000);
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it("is not there for an unknown kind of business, nor on an install that is not the marketplace", async () => {
    process.env.MYSENAM_MARKETPLACE = "on";
    expect((await typeImage(new Request(`${ORIGIN}/x`), { params: Promise.resolve({ type: "bowling" }) })).status).toBe(404);
    delete process.env.MYSENAM_MARKETPLACE;
    expect((await salesImage()).status).toBe(404);
    expect((await typeImage(new Request(`${ORIGIN}/x`), { params: Promise.resolve({ type: "badminton-and-pickleball" }) })).status).toBe(404);
  });
});

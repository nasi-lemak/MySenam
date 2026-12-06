// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { BUILTIN_ACTIVITIES } from "../src/lib/activity-catalogue";
import { availableCapabilities, unsupportedCapabilities } from "../src/lib/guide/capabilities";
import { notOfferedHere } from "../src/lib/guide/public/install";
import { translator } from "../src/lib/i18n";
import { SUGGESTED_TIERS, priceFor, setPlanTiers } from "../src/lib/plans";
import { offerFrom, venueOffer } from "../src/lib/venue-offer";
import ForVenuesPage from "../src/app/for-venues/page";
import PricingPage from "../src/app/pricing/page";
import FitPicker from "../src/components/fit/FitPicker";
import FeeEstimator from "../src/components/fit/FeeEstimator";

/**
 * The sales page of `/for-venues` (docs/features/venue-guide.md#the-sales-page):
 * every price read from what the invoices are worked out from, never written
 * into the page or borrowed from another country; every capability from the
 * registry with what it takes and whether its service has been checked for
 * real; real screens labelled as a demo; and a picker that never drops what
 * the visitor ticked.
 */

const ENV = { ...process.env };
afterEach(async () => {
  cleanup();
  delete window.__MYSENAM_COUNTRY__;
  for (const k of ["MYSENAM_MARKETPLACE", "MYSENAM_COUNTRY", "MYSENAM_VENUE_FEE", "MYSENAM_FREE_MONTHS", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"]) {
    if (ENV[k] === undefined) delete process.env[k];
    else process.env[k] = ENV[k];
  }
  await setPlanTiers({ tiers: [], extraEach: 0 });
});

const dom = (markup: string) => new DOMParser().parseFromString(`<!doctype html><body>${markup}</body>`, "text/html");
async function page(params: Record<string, string> = {}) {
  process.env.MYSENAM_MARKETPLACE = "on";
  return dom(renderToStaticMarkup((await ForVenuesPage({ searchParams: Promise.resolve(params) })) as never));
}
const text = (d: Document, sel: string) => (d.querySelector(sel)?.textContent ?? "").replace(/\s+/g, " ");

describe("the offer, read from what the invoices are worked out from", () => {
  it("is the saved tiers, else the flat fee, else free while launching; the least is what one court would be invoiced", () => {
    const tiers = offerFrom(SUGGESTED_TIERS, 50, 1, false, { price: 10, size: 100 });
    expect(tiers.pricing.kind).toBe("tiers");
    expect(tiers.fromFee).toBe(priceFor(1, SUGGESTED_TIERS)!.fee);
    if (tiers.pricing.kind === "tiers") expect(tiers.pricing.tiers.map((x) => [x.from, x.upTo])).toEqual([[1, 5], [6, 15], [16, 30], [31, 50]]);
    expect(offerFrom({ tiers: [], extraEach: 0 }, 49, 2, false, { price: 10, size: 100 })).toMatchObject({ pricing: { kind: "flat", fee: 49 }, fromFee: 49, freeMonths: 2 });
    expect(offerFrom({ tiers: [], extraEach: 0 }, 0, 1, false, { price: 10, size: 100 })).toMatchObject({ pricing: { kind: "free" }, fromFee: null });
    // A WhatsApp pack is offered only where the install sends WhatsApp.
    expect(offerFrom({ tiers: [], extraEach: 0 }, 0, 1, false, { price: 10, size: 100 }).pack).toBeNull();
    expect(offerFrom({ tiers: [], extraEach: 0 }, 0, 1, true, { price: 10, size: 100 }).pack).toEqual({ price: 10, size: 100 });
  });

  it("shows the least a venue pays only once the owner has saved prices, never the suggested ones", async () => {
    // Nothing saved: free while launching, and no setup-fee or monthly claims that need a fee to be true.
    let d = await page();
    expect(text(d, '[data-testid="fv-from"]')).toContain("Free to list while we launch");
    expect(d.body.textContent).not.toContain("19.90");
    expect(text(d, '[data-testid="fv-facts"]')).not.toContain("Month to month");
    expect(text(d, "#pricing")).toContain("Prices for venues are not set yet");
    expect(d.querySelector('[data-testid="fv-tiers"]')).toBeNull();
    // Saved: the starting price, the tiers, what is counted, and the same numbers as the pricing page.
    await setPlanTiers(SUGGESTED_TIERS);
    d = await page();
    expect(text(d, '[data-testid="fv-from"]')).toContain("From RM19.90 a month");
    expect(d.querySelectorAll('[data-testid="fv-tiers"] li').length).toBe(4);
    expect(text(d, "#pricing")).toContain("Classes, coaches, members and staff are never counted");
    expect(text(d, '[data-testid="fv-facts"]')).toContain("Month to month");
    const pricing = dom(renderToStaticMarkup((await PricingPage()) as never));
    for (const fee of ["RM19.90", "RM39.90", "RM69.90", "RM99.90"]) {
      expect(text(d, "#pricing"), fee).toContain(fee);
      expect(pricing.body.textContent, fee).toContain(fee);
    }
  });

  it("is in the install's own currency and gateway: no ringgit and no Billplz on a Singapore install", async () => {
    process.env.MYSENAM_COUNTRY = "SG";
    // Under jsdom the region is read from the page, as in a browser.
    window.__MYSENAM_COUNTRY__ = "SG";
    process.env.MYSENAM_VENUE_FEE = "29";
    const d = await page();
    const body = d.body.textContent!;
    expect(text(d, '[data-testid="fv-from"]')).toContain("From S$29.00 a month");
    expect(body).not.toMatch(/\bRM\s?\d/);
    expect(body).not.toContain("Billplz");
    expect(body).not.toContain("MyInvois");
    expect([...notOfferedHere()].sort()).toEqual(["billplz-refunds", "e-invoicing", "pay-online-billplz"]);
    expect(text(d, "#integrations")).toContain("Stripe");
  });

  it("says online payment is not yet checked against the live service, and counts the free months from the setting", async () => {
    process.env.MYSENAM_VENUE_FEE = "30";
    process.env.MYSENAM_FREE_MONTHS = "2";
    const d = await page();
    expect(text(d, '[data-testid="fv-facts"]')).toContain("Online payment through Billplz is built and tested against a stand-in");
    expect(text(d, '[data-testid="fv-facts"]')).toContain("the rest of that month and 2 more months free");
    expect(text(d, "#get-started")).toContain("the rest of that month and 2 more months free, then one invoice a month");
  });
});

describe("the page's claims", () => {
  it("lists every available capability once under its group, labelled by what it takes, and folds what is not built", async () => {
    const d = await page();
    const everything = d.querySelector("#everything")!;
    const t = translator("en");
    // A Malaysian install offers Billplz, not Stripe, unless it says otherwise.
    expect([...notOfferedHere()]).toEqual(["pay-online-stripe"]);
    for (const c of availableCapabilities()) {
      if (notOfferedHere().has(c.id)) expect(everything.textContent, c.id).not.toContain(t(c.titleKey));
      else expect(everything.textContent, c.id).toContain(t(c.titleKey));
    }
    expect(everything.querySelectorAll(":scope > ul > li").length).toBe(13);
    // What is not built is there, folded, with what to do instead; web push is accepted work, so it says Planned.
    const limits = d.querySelector("details#limits")!;
    expect(limits.hasAttribute("open")).toBe(false);
    for (const c of unsupportedCapabilities()) expect(limits.textContent, c.id).toContain(t(c.titleKey));
    const push = [...limits.querySelectorAll("li")].find((li) => li.textContent!.includes("Web push notifications"))!;
    expect(push.textContent).toContain("Planned");
    const locks = [...limits.querySelectorAll("li")].find((li) => li.textContent!.includes("Smart-lock door credentials"))!;
    expect(locks.textContent).not.toContain("Planned");
    // A capability that rests on an outside service says it has not been checked for real; one that does not, does not.
    const billplz = [...everything.querySelectorAll("li")].find((li) => li.textContent!.startsWith("Paying online through Billplz"))!;
    expect(billplz.textContent).toContain("Not yet live-verified");
    const memberships = [...everything.querySelectorAll("li")].find((li) => li.textContent!.startsWith(t("gcap.memberships.title")))!;
    expect(memberships.textContent).not.toContain("live-verified");
  });

  it("shows real screens, each said to be a demo venue with invented data, and says there is no live demo", async () => {
    const d = await page();
    // Every step of the guided walkthrough, all listed as the page is served (tests/components/for-venues-tour.test.tsx).
    const shots = [...d.querySelectorAll("#see-it img")];
    expect(shots.length).toBe(10);
    for (const img of shots) {
      expect(img.getAttribute("alt")!.length).toBeGreaterThan(20);
      expect(img.getAttribute("width")).toBeTruthy();
    }
    expect(text(d, "#see-it")).toContain("There is no live demo to click through yet");
    expect(text(d, "#see-it")).toContain("the customers, numbers and bookings are invented");
    expect(d.querySelector("h1")!.closest("section")!.querySelector("figcaption")!.textContent).toContain("demo venue");
  });

  it("names the services a venue connects, in this country, with whether each has been checked for real", async () => {
    const d = await page();
    const int = text(d, "#integrations");
    for (const name of ["Paying online through Billplz", "Email to customers and staff", "WhatsApp messages", "Your own doors and turnstiles", "Public API"]) expect(int).toContain(name.split(" ")[0]);
    expect(int).toContain("MyInvois");
    expect(int.match(/Not yet live-verified/g)!.length).toBe(5);
    // The AI assistant section keeps its anchor and its address, folded under how to connect.
    expect(text(d, "#ai")).toContain("https://book.example.my/api/mcp");
    expect(d.querySelector("#ai details")).not.toBeNull();
  });

  it("answers only what the settings make true: what is counted with tiers, WhatsApp where it is sent", async () => {
    let d = await page();
    let faq = [...d.querySelectorAll("#faq summary")].map((s) => s.textContent);
    expect(faq.some((q) => q!.includes("What counts as a court or room?"))).toBe(false);
    expect(faq.some((q) => q!.includes("Is WhatsApp included?"))).toBe(false);
    expect(text(d, "#faq")).toContain(`The activity catalogue has ${BUILTIN_ACTIVITIES.length} activities`);
    await setPlanTiers(SUGGESTED_TIERS);
    process.env.WHATSAPP_TOKEN = "test-token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "1";
    d = await page();
    faq = [...d.querySelectorAll("#faq summary")].map((s) => s.textContent);
    expect(faq.some((q) => q!.includes("What counts as a court or room?"))).toBe(true);
    expect(faq.some((q) => q!.includes("Is WhatsApp included?"))).toBe(true);
    expect(text(d, "#pricing")).toContain("WhatsApp for every message is optional and paid in advance");
    // Every answer is in the page, closed, and opens with no script.
    expect(d.querySelectorAll("#faq details[open]").length).toBe(0);
  });

  it("leads to the application form, and the explanation keeps the choice in the address", async () => {
    const d = await page();
    const links = [...d.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links.filter((h) => h === "/list-your-venue").length).toBe(2);
    expect(links).toContain("#fit-picker");
    expect(d.querySelector('form#fit-picker[action="/for-venues#fit-result"]')).not.toBeNull();
    // The industry guides are a short list of links, not a second grid of cards.
    expect(d.querySelectorAll('nav[aria-labelledby="fit-guides-h"] a').length).toBe(13);
    expect(d.querySelectorAll('nav[aria-labelledby="fit-guides-h"] img, nav[aria-labelledby="fit-guides-h"] svg').length).toBe(0);
  });
});

describe("the tailored explanation", () => {
  it("opens with the business at a glance, its counts by what each capability takes, and the ways of selling it supports", async () => {
    const d = await page({ types: "gym-and-fitness" });
    const counts = [...d.querySelectorAll('[data-testid="fit-counts"] dd')].map((x) => Number(x.textContent));
    expect(counts.length).toBe(5);
    expect(counts.reduce((a, b) => a + b, 0)).toBeGreaterThan(10);
    const revenue = text(d, "#revenue");
    expect(revenue).toContain("promises no income");
    expect(revenue).toContain(translator("en")("gcap.memberships.title"));
    // Limits are folded, under a heading of their own.
    expect(d.querySelector("details#not h3")!.textContent).toBe("What MySenam does not do");
    expect(text(d, "#know")).not.toContain("fully supported");
  });
});

describe("the picker, as it is used", () => {
  const t = translator("en");
  const box = (value: string) => document.querySelector(`#fit-picker input[type="checkbox"][value="${value}"]`) as HTMLInputElement;

  it("ticks what a chosen kind brings, as included, and gives back what the visitor had ticked when the kind is taken off", () => {
    render(<FitPicker selection={{ types: [], activities: [] }} t={t} />);
    fireEvent.click(box("yoga"));
    expect(box("yoga").checked).toBe(true);
    screen.getByText("Your choice: Yoga.");
    // A gym brings yoga: it stays ticked, as included, and is not sent with the form.
    fireEvent.click(box("gym-and-fitness"));
    expect(box("yoga").checked && box("yoga").disabled).toBe(true);
    expect(box("yoga").hasAttribute("name")).toBe(false);
    expect(box("yoga").closest("label")!.textContent).toContain("Included with Gym or fitness centre");
    expect(box("pilates").checked && box("pilates").disabled).toBe(true);
    screen.getByText("Your choice: Gym or fitness centre.");
    // Submitting keeps the visitor's own yoga in a hidden field, so it survives the gym being taken off later.
    fireEvent.submit(document.getElementById("fit-picker")!);
    expect([...document.querySelectorAll('#fit-picker input[type="hidden"][name="activities"]')].map((i) => (i as HTMLInputElement).value)).toEqual(["yoga"]);
    // Taking the gym off: yoga is the visitor's again, ticked; pilates, which the visitor never ticked, is not.
    fireEvent.click(box("gym-and-fitness"));
    expect(box("yoga").checked).toBe(true);
    expect(box("yoga").disabled).toBe(false);
    expect(box("yoga").getAttribute("name")).toBe("activities");
    expect(box("pilates").checked).toBe(false);
    screen.getByText("Your choice: Yoga.");
  });

  it("starts from the address: a kept choice under a chosen kind comes back when the kind is taken off", () => {
    render(<FitPicker selection={{ types: ["gym-and-fitness"], activities: ["yoga"] }} t={t} />);
    expect(box("yoga").disabled).toBe(true);
    fireEvent.click(box("gym-and-fitness"));
    expect(box("yoga").checked).toBe(true);
    expect(box("pilates").checked).toBe(false);
  });

  it("folds the later kinds away on a phone with a box the form never sends, and never folds a chosen one", () => {
    const html = renderToStaticMarkup(<FitPicker selection={{ types: ["mixed"], activities: [] }} t={t} />);
    const d = dom(html);
    const more = d.querySelector("#fit-more")!;
    expect(more.hasAttribute("name")).toBe(false);
    expect(more.closest("label")!.textContent).toBe("Show all 13 kinds of business");
    const items = [...d.querySelectorAll('input[name="types"]')].map((b) => b.closest("li")!.className);
    expect(items.slice(0, 6).every((c) => !c.includes("max-sm:hidden"))).toBe(true);
    expect(items.slice(6).every((c) => c.includes("max-sm:hidden") && c.includes("max-sm:has-[:checked]:block"))).toBe(true);
  });
});

describe("the fee estimator", () => {
  it("prices a size the way an invoice would", () => {
    render(<FeeEstimator plan={SUGGESTED_TIERS} currency="RM" label="How many courts?" result="{tier}: {price} a month" />);
    const input = screen.getByLabelText("How many courts?");
    fireEvent.change(input, { target: { value: "8" } });
    screen.getByText("Growth: RM39.90 a month");
    fireEvent.change(input, { target: { value: "52" } });
    expect(screen.getByText(/^Arena: RM/).textContent).toBe(`Arena: RM${priceFor(52, SUGGESTED_TIERS)!.fee.toFixed(2)} a month`);
  });
});

it("the offer is one reading for every page that states a price", async () => {
  process.env.MYSENAM_VENUE_FEE = "25";
  expect((await venueOffer()).fromFee).toBe(25);
});

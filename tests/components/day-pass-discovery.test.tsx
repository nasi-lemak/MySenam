// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within, fireEvent } from "@testing-library/react";
import { DropInCards } from "../../src/components/home/HomeDiscovery";
import BuyPass, { passTerms } from "../../src/components/BuyPass";
import { LanguageProvider } from "../../src/components/Language";
import { translator } from "../../src/lib/i18n";
import type { DropInOffer } from "../../src/lib/store";
import type { PassProduct } from "../../src/lib/pass-products";

const t = translator("en");
const day = { productId: 7, name: "Climb today", price: 25, validDays: 1 };
const place: DropInOffer["places"][number] = {
  venue: { id: 4, name: "Climb Gym", area: "PJ", access: "public" },
  sport: "climbing", names: ["Wall"], openMin: 360, closeMin: 1320, price: 10,
  selfCheckIn: true, date: "2026-12-20", dayPass: day, dayPasses: [day],
};
const product: PassProduct = {
  id: 7, venueId: 4, name: day.name, sport: "climbing", coachId: null, coachName: null,
  kind: "session", entries: 1, entryMinutes: null, maxMinutes: null, scope: "participant",
  price: 25, validDays: 1, soldOnline: true, dayPass: true,
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("day-pass discovery (B171)", () => {
  it("shows separate walk-in and day-pass links on home cards without nesting links", () => {
    render(<DropInCards t={t} marketplace={true} places={[place, { ...place, venue: { ...place.venue, id: 5 }, dayPass: undefined, dayPasses: undefined }]} />);
    const offer = screen.getByTestId("home-day-pass-4");
    expect(offer.textContent).toContain("Day pass: Climb today, RM25");
    expect(offer.textContent).toContain("on the day you buy it");
    expect(offer.textContent).toContain("A walk-in is one entry");
    expect(within(offer).getByRole("link").getAttribute("href")).toBe("/venue/4?pass=7&via=marketplace#passes");
    expect(screen.queryByTestId("home-day-pass-5")).toBeNull();
    expect(document.querySelector("a a")).toBeNull();
    expect(document.querySelector('a[href="/venue/4?date=2026-12-20&sport=climbing&via=marketplace#entry"]')).not.toBeNull();
  });

  it("chooses none of several day passes on the home card: the cheapest is named as a starting price and the venue lists them all", () => {
    const weekend = { productId: 8, name: "Kids climb day", price: 15, validDays: 1 };
    render(<DropInCards t={t} marketplace={true} places={[{ ...place, dayPass: weekend, dayPasses: [weekend, day] }]} />);
    const offer = screen.getByTestId("home-day-pass-4");
    expect(offer.textContent).toContain("2 day passes, from RM15");
    expect(offer.textContent).not.toContain("Kids climb day");
    expect(within(offer).getByRole("link", { name: "Compare the day passes" }).getAttribute("href")).toBe("/venue/4?via=marketplace#passes");
  });

  it("keeps venue storefront links independent of marketplace attribution", () => {
    render(<DropInCards t={t} marketplace={false} places={[place]} />);
    expect(within(screen.getByTestId("home-day-pass-4")).getByRole("link").getAttribute("href")).toBe("/venue/4?pass=7#passes");
  });

  it("describes a day pass as entry rather than a booking and returns to the selected offer after sign-in", () => {
    const back = "/venue/4?pass=7&via=marketplace#passes";
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<LanguageProvider locale="en"><BuyPass venueId={4} products={[product]} standing="signIn" featuredId={7} returnHref={back} /></LanguageProvider>);
    const card = screen.getByTestId("pass-product-7");
    expect(card.textContent).toContain("in and out all day");
    expect(passTerms(t, product).join(" ")).not.toContain("pays for one person's place");
    expect(screen.getByRole("link", { name: "Sign in to buy a pass online" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent(back)}`);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps the selected offer through phone setup, and asks who will use it when eligible", () => {
    const back = "/venue/4?pass=7#passes";
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { rerender } = render(<LanguageProvider locale="en"><BuyPass venueId={4} products={[product]} standing="noPhone" returnHref={back} /></LanguageProvider>);
    expect(screen.getByRole("link").getAttribute("href")).toBe(`/account/phone?next=${encodeURIComponent(back)}`);
    rerender(<LanguageProvider locale="en"><BuyPass venueId={4} products={[product]} standing="ok" people={[{ id: 8, name: "Family member" }]} returnHref={back} /></LanguageProvider>);
    fireEvent.click(screen.getByRole("button", { name: /^Buy/ }));
    expect(screen.getByRole("group", { name: "Who will use this day pass?" })).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});

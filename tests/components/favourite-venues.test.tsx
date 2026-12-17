// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { LanguageProvider } from "../../src/components/Language";
import { Announcer, ANNOUNCER_ID } from "../../src/components/ui/Announcer";
import { FavouriteButton, FavouriteSignIn } from "../../src/components/home/FavouriteButton";
import { NextFreeLine, nextFreeHref, nextFreeText } from "../../src/components/home/NextFreeLine";
import { VenueCard } from "../../src/components/home/VenueCard";
import { FavouriteVenues } from "../../src/components/FavouriteVenues";
import { MyVenues } from "../../src/components/MyVenues";
import { translator } from "../../src/lib/i18n";

/**
 * The heart that saves a favourite venue and the next free time on a venue card (components/home/FavouriteButton.tsx,
 * components/home/NextFreeLine.tsx, components/FavouriteVenues.tsx; docs/features/discovery.md#favourite-venues and
 * #the-next-free-time-on-a-card): a toggle with its venue's name and pressed state in four languages, beside the card's
 * link, never in it; one request for a page's hearts and one for its times; the time a tap to the form with it picked,
 * said as today, tomorrow or a weekday, and *View availability* where none was found.
 */

type Reply = { status: number; body: unknown };
let calls: { url: string; method: string }[];
let route: (url: string, method: string) => Reply;

beforeEach(() => {
  calls = [];
  route = () => ({ status: 200, body: {} });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      calls.push({ url: String(url), method });
      const r = route(String(url), method);
      return { ok: r.status < 300, status: r.status, headers: new Headers({ "content-type": "application/json" }), json: async () => r.body, text: async () => JSON.stringify(r.body) };
    })
  );
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => f());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
async function show(node: React.ReactNode, locale: "en" | "ms" | "zh" | "ta" = "en") {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}<Announcer /></LanguageProvider>));
  await settle();
  await settle();
}
const said = () => document.getElementById(ANNOUNCER_ID)?.textContent;

const court = (id: number, sport: string, rate: number) => ({
  venueId: 41,
  activities: [],
  capacity: 1,
  setting: "indoor",
  floodlit: false,
  surface: null,
  aircon: false,
  noun: null,
  perPlayer: false,
  flatRate: false,
  classesOnly: false,
  id,
  name: `R${id}`,
  sport,
  offPeakRate: rate,
  peakRate: rate,
});
const venue = (id: number, courts: unknown[]) => ({ id, name: "Laman Sukan", area: "Ipoh", access: "public", amenities: [], courts }) as never;

describe("the favourite heart", () => {
  it("says which venue it saves, and whether it is saved, in each language", async () => {
    const names = {
      en: ["Save Laman Sukan as a favourite", "Save", "Saved"],
      ms: ["Simpan Laman Sukan sebagai kegemaran", "Simpan", "Disimpan"],
      zh: ["将Laman Sukan加入收藏", "收藏", "已收藏"],
      ta: ["Laman Sukan-ஐ விருப்பமானதாகச் சேமி", "சேமி", "சேமிக்கப்பட்டது"],
    } as const;
    for (const [locale, [label, save, saved]] of Object.entries(names)) {
      await show(
        <>
          <FavouriteButton venueId={11} venueName="Laman Sukan" initial={false} />
          <FavouriteButton venueId={12} venueName="Laman Sukan" initial={true} variant="full" />
          <FavouriteButton venueId={13} venueName="Laman Sukan" initial={false} variant="full" />
        </>,
        locale as keyof typeof names
      );
      const [icon, on, off] = screen.getAllByRole("button");
      expect(icon.getAttribute("aria-label")).toBe(label);
      expect(icon.getAttribute("aria-pressed")).toBe("false");
      expect(on.getAttribute("aria-pressed")).toBe("true");
      expect(on.textContent).toBe(saved);
      expect(off.textContent).toBe(save);
      cleanup();
    }
    // Nothing was asked of the server: the page said what was saved.
    expect(calls).toEqual([]);
  });

  it("saves and takes off with one tap each, says so, and every heart for the venue follows", async () => {
    route = () => ({ status: 200, body: { saved: true } });
    await show(
      <>
        <FavouriteButton venueId={21} venueName="Laman Sukan" initial={false} />
        <FavouriteButton venueId={21} venueName="Laman Sukan" initial={false} variant="full" />
      </>
    );
    const [card, page] = screen.getAllByRole("button");
    await act(async () => void fireEvent.click(card));
    await settle();
    expect(calls).toEqual([{ url: "/api/my/favourites/21", method: "PUT" }]);
    expect(card.getAttribute("aria-pressed")).toBe("true");
    expect(page.getAttribute("aria-pressed")).toBe("true");
    expect(said()).toBe("Laman Sukan is in your favourites.");
    await act(async () => void fireEvent.click(page));
    await settle();
    expect(calls[1]).toEqual({ url: "/api/my/favourites/21", method: "DELETE" });
    expect(card.getAttribute("aria-pressed")).toBe("false");
    expect(said()).toBe("Laman Sukan is no longer in your favourites.");
  });

  it("goes back as it was, and says so, when the server does not take it", async () => {
    route = () => ({ status: 401, body: { error: "Please sign in." } });
    await show(<FavouriteButton venueId={31} venueName="Laman Sukan" initial={false} />);
    const heart = screen.getByRole("button");
    await act(async () => void fireEvent.click(heart));
    await settle();
    expect(heart.getAttribute("aria-pressed")).toBe("false");
    expect(said()).toBe("That did not change. Please try again.");
  });

  it("asks the server once for a page of hearts the page did not know", async () => {
    route = (url) => (url === "/api/my/favourites" ? { status: 200, body: { ids: [52] } } : { status: 200, body: {} });
    await show(
      <>
        <FavouriteButton venueId={51} venueName="One" />
        <FavouriteButton venueId={52} venueName="Two" />
        <FavouriteButton venueId={53} venueName="Three" />
      </>
    );
    expect(calls.filter((c) => c.url === "/api/my/favourites")).toHaveLength(1);
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
  });

  it("is a link to sign in for a guest on a venue's page, back to it after", async () => {
    await show(<FavouriteSignIn venueId={7} venueName="Laman Sukan" />, "ms");
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/login?next=%2Fvenue%2F7");
    expect(link.getAttribute("aria-label")).toBe("Simpan Laman Sukan sebagai kegemaran: log masuk dahulu");
  });
});

describe("a venue card with the heart and the next free time", () => {
  const today = { venueId: 41, sport: "badminton", date: "2027-03-03", startMin: 1110, endMin: 1170, courtId: 2, totalPrice: 18, startsOn: "2027-03-03", days: 0, clockMin: 1110 };

  it("puts both beside the card's link, never inside it, the time a tap to the form with it picked", async () => {
    route = (url) => (url.startsWith("/api/venues/next-free") ? { status: 200, body: { times: { "41": today } } } : { status: 200, body: {} });
    await show(
      <VenueCard t={translator("en")} venue={venue(41, [court(1, "futsal", 80), court(2, "badminton", 12)])} href="/venue/41?near=3.1%2C101.6&source=marketplace" heart={{ saved: false }} nextFree={{}} />
    );
    const link = screen.getByTestId("venue-card-41");
    const heart = screen.getByRole("button", { name: "Save Laman Sukan as a favourite" });
    expect(link.contains(heart)).toBe(false);
    const line = screen.getByTestId("next-free-41");
    expect(link.contains(line)).toBe(false);
    // No activity chosen for the page: the first priced on the card, named.
    expect(calls.filter((c) => c.url.startsWith("/api/venues/next-free"))).toEqual([{ url: "/api/venues/next-free?v=41%3Abadminton&minutes=60", method: "GET" }]);
    const time = within(line).getByRole("link");
    expect(time.textContent?.replace(/\s+/g, " ")).toBe("Laman Sukan: Badminton · Next available today 6:30 PM");
    const href = new URL(time.getAttribute("href")!, "http://x");
    expect(href.pathname).toBe("/venue/41");
    expect(Object.fromEntries(href.searchParams)).toEqual({ near: "3.1,101.6", source: "marketplace", date: "2027-03-03", sport: "badminton", court: "2", start: "1110", minutes: "60" });
  });

  it("says View availability, to the venue's page, where nothing was found; and has no heart for a guest", async () => {
    route = () => ({ status: 200, body: { times: { "42": null } } });
    await show(<VenueCard t={translator("en")} venue={venue(42, [court(1, "badminton", 12)])} href="/venue/42?sport=badminton" sport="badminton" nextFree={{ minutes: 90 }} />);
    expect(calls.map((c) => c.url)).toEqual(["/api/venues/next-free?v=42%3Abadminton&minutes=90"]);
    const view = within(screen.getByTestId("next-free-42")).getByRole("link");
    expect(view.textContent).toBe("Laman Sukan: View availability");
    expect(view.getAttribute("href")).toBe("/venue/42?sport=badminton");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("asks once for every card of a page", async () => {
    route = () => ({ status: 200, body: { times: {} } });
    await show(
      <>
        {[61, 62, 63].map((id) => (
          <NextFreeLine key={id} venueId={id} venueName={`Hall ${id}`} sport="badminton" href={`/venue/${id}`} />
        ))}
      </>
    );
    expect(calls.map((c) => c.url)).toEqual(["/api/venues/next-free?v=61%3Abadminton&v=62%3Abadminton&v=63%3Abadminton&minutes=60"]);
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual(["Hall 61: View availability", "Hall 62: View availability", "Hall 63: View availability"]);
  });

  it("says today, tomorrow or the weekday, in each language", () => {
    const words = {
      en: ["Next available today 6:30 PM", "Next available tomorrow 7:00 AM", "Next available Saturday 9:00 AM"],
      ms: ["Kosong seterusnya hari ini 6:30 PTG", "Kosong seterusnya esok 7:00 PG", "Kosong seterusnya Sabtu 9:00 PG"],
      zh: ["最早可订：今天 下午6:30", "最早可订：明天 上午7:00", "最早可订：星期六 上午9:00"],
      ta: ["அடுத்து கிடைப்பது: இன்று", "அடுத்து கிடைப்பது: நாளை", "அடுத்து கிடைப்பது: சனி"],
    } as const;
    for (const [locale, [a, b, c]] of Object.entries(words)) {
      const t = translator(locale as keyof typeof words);
      expect(nextFreeText(t, { days: 0, clockMin: 1110, startsOn: "2027-03-03" })).toContain(a);
      expect(nextFreeText(t, { days: 1, clockMin: 420, startsOn: "2027-03-04" })).toContain(b);
      expect(nextFreeText(t, { days: 3, clockMin: 540, startsOn: "2027-03-06" })).toContain(c);
    }
    // A start past midnight is the next day's, said so.
    expect(nextFreeText(translator("en"), { days: 1, clockMin: 60, startsOn: "2027-03-04" })).toBe("Next available tomorrow 1:00 AM");
    expect(nextFreeHref("/venue/9", { ...today, venueId: 9, courtId: 5, startMin: 1500, endMin: 1560 })).toBe("/venue/9?date=2027-03-03&sport=badminton&court=5&start=1500&minutes=60");
  });
});

describe("the account's favourite venues", () => {
  it("are compact rows with hearts filled, or a line saying how to add one", async () => {
    route = (url) =>
      url === "/api/my/favourites?detail=1"
        ? { status: 200, body: { venues: [{ id: 71, name: "Saved Hall", area: "Ipoh", access: "public", amenities: [], courts: [court(1, "badminton", 12)] }], covers: {} } }
        : { status: 200, body: { times: {} } };
    await show(<FavouriteVenues />);
    const section = screen.getByTestId("favourite-venues");
    expect(within(section).getByRole("heading").textContent).toBe("Favourite venues");
    expect(within(section).getByRole("button", { name: "Save Saved Hall as a favourite" }).getAttribute("aria-pressed")).toBe("true");
    const link = within(section).getByTestId("venue-card-71");
    expect(link.getAttribute("href")).toBe("/venue/71");
    expect(link.textContent).toContain("Badminton");
    expect(link.contains(within(section).getByRole("button"))).toBe(false);
    expect(within(section).queryByTestId("venue-card-prices")).toBeNull();
    expect(calls.filter(c => c.url.startsWith("/api/venues/next-free"))).toEqual([]);
    cleanup();
    route = () => ({ status: 200, body: { venues: [], covers: {} } });
    await show(<FavouriteVenues />);
    expect(screen.getByTestId("favourite-venues").textContent).toContain("Tap the heart on a venue to keep it here");
  });
});

describe("saved and private venue reads", () => {
  it("does not present a failed favourites read as an empty list and can retry", async () => {
    route = () => ({ status: 503, body: {} });
    await show(<FavouriteVenues />);
    const section = within(screen.getByTestId("favourite-venues"));
    expect(section.getByRole("alert")).toBeTruthy();
    expect(section.queryByText(/Tap the heart/)).toBeNull();
    route = () => ({ status: 200, body: { venues: [], covers: {} } });
    await act(async () => void fireEvent.click(section.getByRole("button", { name: "Try again" })));
    await settle();
    expect(section.queryByRole("alert")).toBeNull();
    expect(section.getByText(/Tap the heart/)).toBeTruthy();
    expect(calls.filter(c => c.url === "/api/my/favourites?detail=1")).toHaveLength(2);
  });

  it("retains a separate private venue link even when no favourites have been saved", async () => {
    route = url => ({ status: 200, body: url === "/api/my/venues" ? { venues: [{ id: 91, name: "Residents Court", area: "PJ" }] } : { venues: [], covers: {} } });
    await show(<><FavouriteVenues /><MyVenues /></>);
    expect(within(screen.getByTestId("favourite-venues")).getByText(/Tap the heart/)).toBeTruthy();
    const section = within(screen.getByTestId("private-venues"));
    expect(section.getByRole("link", { name: /Residents Court/ }).getAttribute("href")).toBe("/venue/91");
    expect(section.queryByRole("button")).toBeNull();
  });

  it("offers retry when the private venues read fails rather than hiding the failure", async () => {
    route = () => ({ status: 503, body: {} });
    await show(<MyVenues />);
    const section = within(screen.getByTestId("private-venues"));
    expect(section.getByRole("alert")).toBeTruthy();
    route = () => ({ status: 200, body: { venues: [{ id: 92, name: "Private Hall", area: "PJ" }] } });
    await act(async () => void fireEvent.click(section.getByRole("button", { name: "Try again" })));
    await settle();
    expect(screen.getByRole("link", { name: /Private Hall/ }).getAttribute("href")).toBe("/venue/92");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

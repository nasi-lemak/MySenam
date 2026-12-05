import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { renderToStaticMarkup } from "react-dom/server";
import { updatePolicy } from "../src/lib/booking-policy";
import { posterSecondLanguage, posterSize } from "../src/lib/checkin-poster";
import { getDb } from "../src/lib/db";
import { createResources } from "../src/lib/resources";
import { createVenue } from "../src/lib/store";
import Poster from "../src/app/checkin/entry/[courtId]/poster/page";

/**
 * The self check-in poster (ADR 0097): the resource's own check-in page as a QR code and an address to type, on A4 or A5,
 * in English and one more language; nothing of anybody's in it; and no code at all where the venue does not let
 * customers check themselves in there.
 */

let venueId: number;
let selfOn: number;
let selfOff: number;
let court: number;

beforeAll(async () => {
  const v = await createVenue({ name: "Poster Gym", area: "Petaling Jaya", address: "1 Jalan Poster", phone: "0355550101", openMin: 0, closeMin: 24 * 60 });
  if (!v.ok) throw new Error(v.error);
  venueId = v.venue.id;
  await getDb().prepare("UPDATE venues SET published_at = datetime('now') WHERE id = ?").run(venueId);
  const made = await createResources({ venueId, sport: "gym", count: 3, offPeakRate: 10, peakRate: 10, capacity: 10 });
  if (!made.ok) throw new Error(made.error);
  [selfOn, selfOff] = made.courts.map((c) => c.id);
  expect((await updatePolicy({ court: selfOn }, { entryMode: true, entrySelfCheckIn: true })).ok).toBe(true);
  expect((await updatePolicy({ court: selfOff }, { entryMode: true, entrySelfCheckIn: false })).ok).toBe(true);
  const single = await createResources({ venueId, sport: "badminton", count: 1, offPeakRate: 10, peakRate: 10, capacity: 1 });
  if (!single.ok) throw new Error(single.error);
  court = single.courts[0].id;
});

const page = async (courtId: number, query: Record<string, string> = {}) =>
  renderToStaticMarkup(await Poster({ params: Promise.resolve({ courtId: String(courtId) }), searchParams: Promise.resolve(query) }));

describe("the self check-in poster", () => {
  it("is the resource's own check-in page, as a code and an address, in English and Malay on A4 by default", async () => {
    const html = await page(selfOn);
    expect(html).toContain(`https://book.example.my/checkin/entry/${selfOn}`);
    expect(html).toContain('data-testid="poster-qr"');
    expect(html).toContain("<svg");
    expect(html).toContain('data-size="a4"');
    expect(html).toContain("size: A4 portrait");
    expect(html).toContain("Poster Gym");
    expect(html).toContain("Check in here");
    expect(html).toContain("Daftar masuk di sini");
    expect(html).toContain("records your own arrival");
  });

  it("prints on A5, and with another language or English alone", async () => {
    const a5 = await page(selfOn, { size: "a5", lang: "zh" });
    expect(a5).toContain('data-size="a5"');
    expect(a5).toContain("size: A5 portrait");
    expect(a5).toContain("在此签到");
    expect(a5).not.toContain("Daftar masuk di sini");
    const tamil = await page(selfOn, { lang: "ta" });
    expect(tamil).toContain("இங்கே வருகையைப் பதிவு செய்யுங்கள்");
    const english = await page(selfOn, { lang: "en" });
    expect(english).toContain("Check in here");
    expect(english).not.toContain("Daftar masuk di sini");
    expect(posterSize("letter")).toBe("a4");
    expect(posterSecondLanguage("xx")).toBe("ms");
    expect(posterSecondLanguage("en")).toBeNull();
  });

  it("carries nothing of anybody's: no booking's token, no key, just the page everybody opens", async () => {
    const html = await page(selfOn);
    const links = [...html.matchAll(/https?:\/\/[^\s"<]+/g)].map((m) => m[0]).filter((u) => !u.startsWith("http://www.w3.org/"));
    expect(new Set(links)).toEqual(new Set([`https://book.example.my/checkin/entry/${selfOn}`]));
    expect(html).not.toMatch(/[a-f0-9]{32}/);
    expect(html).not.toMatch(/token|key=|secret/i);
  });

  it("has no code where the venue does not let customers check themselves in there", async () => {
    const html = await page(selfOff);
    expect(html).toContain('data-testid="poster-self-off"');
    expect(html).toContain("does not let customers check themselves in");
    expect(html).not.toContain('data-testid="poster-qr"');
    expect(html).not.toContain(`/checkin/entry/${selfOff}"`);
  });

  it("is not found for a court that takes no entries, or one that does not exist", async () => {
    await expect(page(court)).rejects.toThrow("NOT_FOUND");
    await expect(page(999999)).rejects.toThrow("NOT_FOUND");
    expect(venueId).toBeGreaterThan(0);
  });
});

import { beforeAll, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { setAccessSettings } from "../src/lib/access";
import { saveCoach } from "../src/lib/coaching";
import { getDb } from "../src/lib/db";
import { createCourt, createVenue, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import BookingBoard from "../src/components/BookingBoard";
import { VenueGallery } from "../src/components/VenueGallery";
import VenuePage from "../src/app/venue/[id]/page";
import { VenueShare } from "../src/components/VenueShare";

/**
 * The venue page (app/venue/[id]): booking comes right after the venue and
 * what changes what can be booked (its closures), and what else it sells or
 * shows (coaches, the gallery) after it; a private venue's sign-in comes back
 * to the day and time it was sent; `court=any` opens the "Any court" row.
 */

type El = ReactElement<{ children?: ReactNode; [key: string]: unknown }>;

/** The page's top-level sections, as written (no component is run). */
function sections(page: El): El[] {
  const out: El[] = [];
  const walk = (node: ReactNode) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (isValidElement(node)) out.push(node as El);
  };
  walk(page.props.children);
  return out;
}

/** The words written into an element, without running any component. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (isValidElement(node)) return textOf((node as El).props.children);
  return "";
}

/** The booking board, as written: in its `#book` wrapper, the place *What you can do here* jumps to. */
function boardIn(s: El): El | null {
  if (s.type === BookingBoard) return s;
  if (s.props.id === "book" && isValidElement(s.props.children) && (s.props.children as El).type === BookingBoard) return s.props.children as El;
  return null;
}

let venueId: number;
let venueName: string;
let privateId: number;
const render = async (id: number, query: Record<string, string> = {}) =>
  (await VenuePage({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve(query) })) as El;

beforeAll(async () => {
  ({ id: venueId, name: venueName } = (await listVenues())[0]);
  const coach = await saveCoach(venueId, { name: "Coach Order Test", sports: ["badminton"], rate: 60, hours: [] });
  if (!coach.ok) throw new Error(coach.error);
  await getDb().prepare("INSERT INTO venue_closures (venue_id, date, reason, safety) VALUES (?, ?, ?, ?)").run(venueId, addDays(todayISO(), 2), "Shut for the order test", false);

  const priv = await createVenue({ name: "Order Condo Courts", area: "Mont Kiara", address: "x", phone: "0312345678" });
  if (!priv.ok) throw new Error("venue");
  privateId = priv.venue.id;
  await createCourt({ venueId: privateId, name: "Court 1", sport: "tennis", offPeakRate: 0, peakRate: 0 });
  await getDb().prepare("UPDATE venues SET published_at = ? WHERE id = ?").run(new Date().toISOString(), privateId);
  await setAccessSettings(privateId, { access: "private" });
});

describe("the venue page's order", () => {
  it("puts the booking board right after the venue and its closures, and coaches and the gallery after it", async () => {
    const list = sections(await render(venueId));
    const at = (test: (s: El) => boolean) => list.findIndex(test);
    const board = at((s) => boardIn(s) !== null);
    const closures = at((s) => textOf(s).includes("Shut for the order test"));
    const coaches = at((s) => textOf(s).includes("Coach Order Test"));
    const gallery = at((s) => s.type === VenueGallery);
    const heading = at((s) => s.type === "div" && textOf(s).includes(venueName));
    expect(board).toBeGreaterThan(-1);
    expect(heading).toBeLessThan(board);
    expect(closures).toBeGreaterThan(-1);
    expect(closures).toBeLessThan(board);
    expect(coaches).toBeGreaterThan(board);
    expect(gallery).toBeGreaterThan(board);
  });
});

/** Every element written in a node, depth first, without running any component. */
function allIn(node: ReactNode): El[] {
  if (Array.isArray(node)) return node.flatMap(allIn);
  if (!isValidElement(node)) return [];
  const el = node as El;
  return [el, ...allIn(el.props.children)];
}

describe("what you can do here", () => {
  it("lists what the venue has, each a jump to its part of the page, and offers sharing its public page", async () => {
    const page = await render(venueId);
    const list = sections(page);
    const doHere = list.find((s) => s.props["data-testid"] === "venue-do-here")!;
    expect(doHere).toBeTruthy();
    const hrefs = allIn(doHere)
      .filter((e) => e.type === "a")
      .map((e) => String(e.props.href));
    // Each activity opens the grid (on it, with several); the coach saved above, its section.
    expect(hrefs.some((h) => h.endsWith("#book"))).toBe(true);
    expect(hrefs).toContain("#coaching");
    // Each jump has somewhere to land.
    const ids = allIn(page.props.children).map((e) => e.props.id);
    expect(ids).toEqual(expect.arrayContaining(["book", "coaching"]));
    // Before the board: it is how somebody finds their part of the page.
    expect(list.indexOf(doHere)).toBeLessThan(list.findIndex((s) => boardIn(s) !== null));
    // Shared: the venue's public page, named with its name.
    const share = allIn(page.props.children).find((e) => e.type === VenueShare)!;
    expect(share.props.url).toBe(`https://book.example.my/venue/${venueId}`);
    expect(String(share.props.text)).toContain(venueName);
  });
});

describe("the address", () => {
  it("reads court=any as the Any court row", async () => {
    const date = addDays(todayISO(), 1);
    const board = sections(await render(venueId, { date, court: "any", start: "600", minutes: "60" })).map(boardIn).find((s) => s !== null)!;
    expect(board.props.initial).toMatchObject({ date, courtId: -1, start: 600, minutes: 60 });
  });

  it("sends a private venue's sign-in back to the day and time it was sent, and nothing else", async () => {
    const date = addDays(todayISO(), 1);
    const page = await render(privateId, { date, court: "3", start: "600", near: "3.1,101.6" });
    const link = sections(page).find((s) => typeof s.props.href === "string")!;
    const next = new URL(String(link.props.href), "http://x").searchParams.get("next")!;
    expect(next).toBe(`/venue/${privateId}?date=${date}&court=3&start=600`);
  });
});

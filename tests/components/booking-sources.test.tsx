// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import { LanguageProvider } from "../../src/components/Language";
import { BookingLinkCard } from "../../src/components/admin/BookingLinkCard";
import { BookingSources } from "../../src/components/admin/BookingSources";
import { PlatformOverview } from "../../src/components/admin/PlatformOverview";
import type { OverviewVenue } from "../../src/lib/platform-overview";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Where each booking came from, on screen (docs/features/reporting.md#where-bookings-came-from): the booking form
 * sends what the page's link said and nothing at the counter; the dashboard's booking link makes a tagged link, QR
 * code and poster; the reports show each channel and the venue's own tags; the platform overview each venue's
 * bookings through MySenam's own search.
 */

const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 409, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });
let posts: Record<string, unknown>[];

const court = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 15, capacity: 1 };
const HOURLY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 240, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const DAY = addDays(todayISO(), 1);

beforeEach(() => {
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const u = String(url);
      if (u.includes("/api/availability"))
        return json({
          availability: [
            {
              court,
              grid: 60,
              unit: 1,
              policy: HOURLY,
              slots: [8, 9].map((hour) => ({ minute: hour * 60, hour, available: true, rate: 15, booked: 0, capacity: 1, blocked: false, className: null })),
              starts: [8, 9].map((h) => ({ minute: h * 60, maxLength: 120 })),
            },
          ],
          closure: null,
          memberRates: false,
        });
      if (u.includes("/api/quote")) return json({ total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] });
      if (u.includes("/api/auth/me")) return json({ user: { name: "Nur Aina", phone: "0123456789", email: "nur@example.my" } });
      if (u.includes("/api/my/people")) return json({ people: [], own: null });
      if (u.includes("/api/my/accounts")) return json({ accounts: [] });
      if (u.includes("/api/my/wallet")) return json({ balance: 0 });
      if (u.includes("/api/my/passes")) return json({ passes: [] });
      if (u.includes("/api/admin/booking-link")) return json({ url: "https://book.example.my/venue/4?via=venue_link" });
      if (u.includes("/api/bookings") && init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return json({ error: "Stop here." }, false);
      }
      return json({});
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the booking form", () => {
  it("sends where the visitor came from, as the page's link said it", async () => {
    render(
      <LanguageProvider locale="en">
        <BookingBoard venueId={1} sports={["badminton"]} dates={[DAY]} source={{ via: "venue_link", tag: "poster-june" }} />
      </LanguageProvider>
    );
    await act(async () => {});
    // The first row is "any court" where there are several; here, one court.
    const buttons = within(screen.getByRole("table")).getAllByRole("button");
    await act(async () => buttons[0].click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: /^Book/ }).closest("form")!));
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ courtId: 1, via: "venue_link", tag: "poster-june" });
  });

  it("sends nothing of the kind where the link said nothing", async () => {
    render(
      <LanguageProvider locale="en">
        <BookingBoard venueId={1} sports={["badminton"]} dates={[DAY]} />
      </LanguageProvider>
    );
    await act(async () => {});
    await act(async () => within(screen.getByRole("table")).getAllByRole("button")[0].click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: /^Book/ }).closest("form")!));
    expect(posts).toHaveLength(1);
    expect(posts[0]).not.toHaveProperty("via");
    expect(posts[0]).not.toHaveProperty("tag");
  });
});

describe("the dashboard's booking link", () => {
  it("makes a tagged link, QR code and poster; a tag that cannot be used is said, and the link stays untagged", async () => {
    render(<BookingLinkCard venueId={4} venueName={null} />);
    await act(async () => {});
    expect(screen.getByTestId("booking-link").textContent).toBe("https://book.example.my/venue/4?via=venue_link");
    const box = screen.getByLabelText("Link for a poster or Instagram: add a tag");
    await act(async () => void fireEvent.change(box, { target: { value: "Poster-June" } }));
    expect(screen.getByTestId("booking-link").textContent).toBe("https://book.example.my/venue/4?via=venue_link&c=poster-june");
    expect(screen.getByRole("img").getAttribute("src")).toBe("/api/venues/4/qr?c=poster-june");
    expect(screen.getByRole("link", { name: "Print QR poster" }).getAttribute("href")).toBe("/venue/4/poster?c=poster-june");
    expect(screen.getByText(/Tagged poster-june/).textContent).toContain("no cookies, no tracking");
    await act(async () => void fireEvent.change(box, { target: { value: "my email@x" } }));
    expect(screen.getByRole("alert").textContent).toContain("That tag cannot be used");
    expect(screen.getByTestId("booking-link").textContent).toBe("https://book.example.my/venue/4?via=venue_link");
  });
});

describe("the report section", () => {
  it("shows each channel's bookings and money, the not recorded by name, and the venue's own tags", () => {
    render(
      <BookingSources
        bySource={[
          { channel: "marketplace", bookings: 4, expected: 80, collected: 60 },
          { channel: "venue_link", bookings: 2, expected: 40, collected: 40 },
          { channel: "unrecorded", bookings: 9, expected: 180, collected: 150 },
        ]}
        byTag={[{ tag: "poster-june", bookings: 2, expected: 40, collected: 40 }]}
      />
    );
    expect(screen.getByRole("heading", { name: "Bookings by where they came from" })).toBeTruthy();
    expect(screen.getByTestId("source-marketplace").textContent).toContain("MySenam search and listings");
    expect(screen.getByTestId("source-marketplace").textContent).toContain("80");
    expect(screen.getByTestId("source-unrecorded").textContent).toContain("Not recorded");
    expect(screen.getByTestId("tag-poster-june").textContent).toContain("poster-june");
    expect(screen.getByText(/No cookies, tracking pixels or third-party scripts/)).toBeTruthy();
  });

  it("says where to make a tagged link when there are none, and shows nothing for a period with no bookings", () => {
    const { container, unmount } = render(<BookingSources bySource={[{ channel: "counter", bookings: 1, expected: 20, collected: 0 }]} byTag={[]} all />);
    expect(screen.getByRole("heading", { name: "By where they came from, all branches" })).toBeTruthy();
    expect(container.textContent).toContain("No booking from a tagged link in this period");
    unmount();
    const empty = render(<BookingSources bySource={[]} byTag={[]} />);
    expect(empty.container.textContent).toBe("");
  });
});

describe("the platform overview", () => {
  it("shows how many of each venue's month came through MySenam's own search", async () => {
    const venue: OverviewVenue = {
      id: 3,
      name: "Busy Hall",
      area: "PJ",
      businessName: null,
      status: "live",
      bookings7: 4,
      bookings30: 20,
      marketplace30: 7,
      lastBookingAt: null,
      staffLastSeen: null,
      openCases: 0,
      quietLive: false,
      staffAway: false,
    };
    vi.stubGlobal("fetch", vi.fn(async () => json({ venues: [venue], quietDays: 14 })));
    render(<PlatformOverview />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Of them, through MySenam search" })).toBeTruthy();
    expect(screen.getByTestId("marketplace-3").textContent).toBe("7");
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { BookingLinkCard } from "../../src/components/admin/BookingLinkCard";
import { bookingButtonHtml, BUTTON_LABEL_MAX, escapeHtml } from "../../src/lib/booking-button";
import { BRAND } from "../../src/lib/brand-colours";

/**
 * The dashboard's booking link for one activity, and the booking button for a venue's own website
 * (docs/features/booking.md#your-booking-link-and-qr-poster): the link, QR code, poster and
 * WhatsApp text follow the activity chosen; the button is a plain link in the brand's colours, its words escaped,
 * opening the booking page in a tab of its own, never a frame.
 */

const json = (body: unknown) => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });
let copied: string[];

beforeEach(() => {
  copied = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      String(url).includes("/api/admin/booking-link")
        ? json({
            url: "https://book.example.my/venue/4?via=venue_link",
            tag: null,
            activities: [
              { sport: "badminton", url: "https://book.example.my/venue/4?sport=badminton&via=venue_link" },
              { sport: "futsal", url: "https://book.example.my/venue/4?sport=futsal&via=venue_link" },
            ],
          })
        : json({})
    )
  );
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => void copied.push(text) }, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a link for one activity", () => {
  it("is offered beside the whole venue's, and the QR code, poster and copy follow it, tagged", async () => {
    render(<BookingLinkCard venueId={4} venueName="Arena" />);
    await act(async () => {});
    expect(screen.getByTestId("booking-link").textContent).toBe("https://book.example.my/venue/4?via=venue_link");
    await act(async () => void fireEvent.change(screen.getByTestId("booking-link-for"), { target: { value: "futsal" } }));
    expect(screen.getByTestId("booking-link").textContent).toBe("https://book.example.my/venue/4?sport=futsal&via=venue_link");
    expect(screen.getByText(/Opens your page on Futsal/)).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("src")).toBe("/api/venues/4/qr?sport=futsal");
    await act(async () => void fireEvent.change(screen.getByLabelText("Link for a poster or Instagram: add a tag"), { target: { value: "futsal-league" } }));
    expect(screen.getByTestId("booking-link").textContent).toBe("https://book.example.my/venue/4?sport=futsal&via=venue_link&c=futsal-league");
    expect(screen.getByRole("link", { name: "Print QR poster" }).getAttribute("href")).toBe("/venue/4/poster?c=futsal-league&sport=futsal");
    expect(decodeURIComponent(screen.getByRole("link", { name: "Share on WhatsApp" }).getAttribute("href")!)).toContain("sport=futsal");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy link" })));
    expect(copied).toEqual(["https://book.example.my/venue/4?sport=futsal&via=venue_link&c=futsal-league"]);
  });
});

describe("the booking button for a website", () => {
  it("is the same link as plain HTML to copy, with the words chosen, and how to add it", async () => {
    render(<BookingLinkCard venueId={4} venueName={null} />);
    await act(async () => {});
    await act(async () => void fireEvent.change(screen.getByTestId("booking-link-for"), { target: { value: "badminton" } }));
    const code = () => (screen.getByTestId("booking-button-code") as HTMLTextAreaElement).value;
    expect(code()).toBe(bookingButtonHtml("https://book.example.my/venue/4?sport=badminton&via=venue_link", "", "Book now"));
    expect(code()).toContain(">Book now</a>");
    await act(async () => void fireEvent.change(screen.getByLabelText("Words on the button"), { target: { value: "Book badminton" } }));
    expect(code()).toContain(">Book badminton</a>");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy code" })));
    expect(copied).toEqual([code()]);
    expect(screen.getByRole("button", { name: "Code copied ✓" })).toBeTruthy();
    const steps = screen.getByTestId("booking-button").textContent!;
    expect(steps).toContain("Custom HTML");
    expect(steps).toContain("cannot be shown inside your website's own page");
  });

  it("is a link opening a tab of its own, in the brand's colours, with nothing in it that runs", () => {
    const html = bookingButtonHtml('https://book.example.my/venue/4?sport=badminton&via=venue_link', '<script>alert("x")</script>', "Book now");
    expect(html.startsWith('<a href="https://book.example.my/venue/4?sport=badminton&amp;via=venue_link" target="_blank" rel="noopener"')).toBe(true);
    expect(html).toContain(`background:${BRAND.primary}`);
    expect(html).toContain(`color:${BRAND.white}`);
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toMatch(/<iframe|onclick|javascript:/i);
    expect(bookingButtonHtml("https://x.my", "   ", "Tempah sekarang")).toContain(">Tempah sekarang</a>");
    expect(bookingButtonHtml("https://x.my", "a".repeat(80), "Book")).toContain(`>${"a".repeat(BUTTON_LABEL_MAX)}</a>`);
    expect(escapeHtml(`"'&<>`)).toBe("&quot;&#39;&amp;&lt;&gt;");
  });
});

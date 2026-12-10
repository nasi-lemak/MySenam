// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { VenueShare } from "../../src/components/VenueShare";
import { LanguageProvider } from "../../src/components/Language";
import { translator } from "../../src/lib/i18n";

/**
 * Sharing a venue's page (docs/features/booking.md#on-the-venue-page): WhatsApp with the message ready, the way
 * tournaments and classes are shared, and Copy link; only the public page, its name, area and activities.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const URL_ = "https://example.test/venue/7";
const text = translator("en", "MySenam")("venue.share.message", { venue: "Laman Sukan", area: "Ipoh", activities: "Badminton, Swimming", url: URL_ });

const show = async () => {
  render(
    <LanguageProvider locale="en">
      <VenueShare text={text} url={URL_} />
    </LanguageProvider>
  );
  await act(async () => {});
};

describe("sharing a venue", () => {
  it("opens WhatsApp with the venue, its area, its activities and its public link, and nothing else", async () => {
    await show();
    expect(text).toBe("Laman Sukan, Ipoh: Badminton, Swimming. Book on MySenam: https://example.test/venue/7");
    const wa = screen.getByTestId("venue-share-whatsapp");
    expect(wa.getAttribute("href")).toBe(`https://wa.me/?text=${encodeURIComponent(text)}`);
    expect(screen.getByRole("group", { name: "Share this venue" })).toBeTruthy();
  });

  it("copies the link, and says so; with no clipboard, says to copy the address instead", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await show();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy link" })));
    expect(writeText).toHaveBeenCalledWith(URL_);
    expect(screen.getAllByText("Link copied").length).toBeGreaterThan(0);
    cleanup();
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("no"))) } });
    await show();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy link" })));
    expect(screen.getAllByText("Could not copy: copy the address from your browser.").length).toBeGreaterThan(0);
  });
});

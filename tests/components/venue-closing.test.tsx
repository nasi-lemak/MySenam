// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { VenueClosedPage, VenueClosingNotice } from "../../src/components/VenueClosing";
import { LanguageProvider } from "../../src/components/Language";

/** What customers see of a venue closing for good (components/VenueClosing.tsx, ADR 0093), in each of the four languages. */
describe("a venue closing for good, as customers see it", () => {
  it("says on its page that it is closing on its date and that bookings already made stand", () => {
    render(
      <LanguageProvider locale="en">
        <VenueClosingNotice venue="Dewan Tutup" date="2026-12-10" />
      </LanguageProvider>
    );
    expect(screen.getByRole("status").textContent).toBe(
      "Dewan Tutup is closing for good on 2026-12-10. It takes no new bookings and sells nothing new; bookings already made up to then stand."
    );
  });

  it("shows a plain closed page once it is marked closed, in the customer's language", () => {
    for (const [locale, title] of [
      ["en", "This venue has closed"],
      ["ms", "Pusat ini telah ditutup"],
      ["zh", "该场馆已停业"],
      ["ta", "இந்த இடம் மூடப்பட்டுவிட்டது"],
    ] as const) {
      const { unmount } = render(
        <LanguageProvider locale={locale}>
          <VenueClosedPage venue="Dewan Tutup" />
        </LanguageProvider>
      );
      expect(screen.getByRole("heading").textContent, locale).toBe(title);
      expect(screen.getByText(/Dewan Tutup/)).toBeTruthy();
      unmount();
    }
  });
});

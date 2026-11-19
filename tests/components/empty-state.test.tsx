// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * A list that came back empty (components/EmptyState.tsx): the mascot in its
 * mood once its artwork exists, the activity's tile until then, what was not
 * found, and where to go instead — the classes page's included.
 */

const art = vi.hoisted(() => ({ MASCOT: { disappointed: null as string | null } }));
vi.mock("@/lib/mascots", () => art);

import { EmptyState } from "../../src/components/EmptyState";
import { LanguageProvider } from "../../src/components/Language";
import ClassesPage from "../../src/app/classes/page";

afterEach(() => {
  cleanup();
  art.MASCOT.disappointed = null;
  vi.unstubAllGlobals();
});

describe("an empty list", () => {
  it("says what was not found and where to go instead, the first way on the main one", () => {
    const back = vi.fn();
    render(
      <EmptyState
        title="No upcoming classes for badminton."
        sport="badminton"
        actions={[
          { label: "See every class", onClick: back },
          { label: "Book a court", href: "/search?sport=badminton" },
        ]}
      />
    );
    expect(screen.getByText("No upcoming classes for badminton.")).toBeTruthy();
    const main = screen.getByRole("button", { name: "See every class" });
    expect(main.className).toMatch(/\bbg-primary\b/);
    fireEvent.click(main);
    expect(back).toHaveBeenCalledOnce();
    const other = screen.getByRole("link", { name: "Book a court" });
    expect(other.getAttribute("href")).toBe("/search?sport=badminton");
    expect(other.className).not.toMatch(/\bbg-primary\b/);
  });

  it("shows the activity's picture until the mascot's artwork exists, then the mascot, as decoration", () => {
    const { unmount } = render(<EmptyState title="Nothing" sport="badminton" />);
    expect(screen.queryByTestId("mascot")).toBeNull();
    expect(screen.getByTestId("empty-state").querySelector("svg")).toBeTruthy();
    unmount();
    art.MASCOT.disappointed = "/mascots/disappointed.svg";
    render(<EmptyState title="Nothing" sport="badminton" />);
    const mascot = screen.getByTestId("mascot");
    expect(mascot.getAttribute("src")).toBe("/mascots/disappointed.svg");
    // The words say it all; the picture is not read out.
    expect(mascot.getAttribute("alt")).toBe("");
  });
});

describe("the classes page with none for a sport", () => {
  it("offers every class instead, and a court for that sport", async () => {
    const yoga = {
      id: 1, date: "2026-11-20", startHour: 9, endHour: 10, name: "Morning yoga", sport: "yoga", who: "anyone",
      instructor: "Siti", venueName: "Arena", venueArea: "Bangsar", venueId: 1, price: 30, capacity: 10, enrolled: 2,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const body = url.startsWith("/api/sports") ? { sports: ["badminton", "yoga"] } : { classes: url.includes("sport=badminton") ? [] : [yoga] };
        return new Response(JSON.stringify(body), { status: 200 });
      })
    );
    render(
      <LanguageProvider locale="en">
        <ClassesPage />
      </LanguageProvider>
    );
    await act(async () => {});
    expect(screen.getByText(/Morning yoga/)).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /Badminton/ })));
    expect(screen.getByText("No upcoming classes for badminton.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Book a court" }).getAttribute("href")).toBe("/search?sport=badminton");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "See every class" })));
    expect(screen.getByText(/Morning yoga/)).toBeTruthy();
    expect(screen.queryByTestId("empty-state")).toBeNull();
  });
});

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

describe("the classes page", () => {
  const yoga = {
    id: 1, date: "2026-11-20", startHour: 9, endHour: 10, name: "Morning yoga", sport: "yoga", who: "anyone",
    instructor: "Siti", venueName: "Arena", venueArea: "Bangsar", venueId: 1, price: 30, capacity: 10, enrolled: 2,
  };
  let asked: string[] = [];
  const page = async (answer: (url: string) => object) => {
    asked = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        // Coaching is asked beside the classes (DSC-24): none here unless a test says.
        if (url.startsWith("/api/coaches")) return new Response(JSON.stringify({ coaches: [], sports: [], areas: [] }), { status: 200 });
        return new Response(JSON.stringify(answer(url)), { status: 200 });
      })
    );
    render(
      <LanguageProvider locale="en">
        <ClassesPage />
      </LanguageProvider>
    );
    await act(async () => {});
  };

  it("offers the activities that have classes, with how many, not every activity a venue has courts for", async () => {
    await page(() => ({ classes: [yoga], sports: [{ sport: "yoga", count: 1 }], areas: [{ area: "Bangsar", count: 1 }] }));
    expect(screen.getByTestId("class-sport-yoga").textContent).toMatch(/Yoga\s*1/);
    expect(screen.queryByTestId("class-sport-badminton")).toBeNull();
    expect(asked.some((u) => u.startsWith("/api/sports"))).toBe(false);
    // One area: nothing to choose between.
    expect(screen.queryByRole("button", { name: "All areas" })).toBeNull();
  });

  it("asks for the day chosen, and the area chosen", async () => {
    await page(() => ({
      classes: [yoga],
      sports: [{ sport: "yoga", count: 2 }],
      areas: [
        { area: "Bangsar", count: 1 },
        { area: "Ipoh", count: 1 },
      ],
    }));
    await act(async () => void fireEvent.click(screen.getByTestId("date-strip").querySelector<HTMLButtonElement>('button[data-date]:not([data-date=""])')!));
    expect(asked.at(-1)).toMatch(/[?&]date=\d{4}-\d{2}-\d{2}/);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Ipoh/ })));
    expect(asked.at(-1)).toContain("area=Ipoh");
  });

  it("with nothing for the choices made, offers every class instead, and a court for that activity", async () => {
    await page((url) => ({
      classes: url.includes("sport=badminton") ? [] : [yoga],
      sports: [
        { sport: "yoga", count: 1 },
        { sport: "badminton", count: 1 },
      ],
      areas: [],
    }));
    expect(screen.getByText(/Morning yoga/)).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByTestId("class-sport-badminton")));
    expect(screen.getByText("No upcoming classes for badminton.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Book a court" }).getAttribute("href")).toBe("/search?sport=badminton");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "See every class" })));
    expect(screen.getByText(/Morning yoga/)).toBeTruthy();
    expect(screen.queryByTestId("empty-state")).toBeNull();
  });

  it("with no class at all on MySenam's own site, invites whoever runs classes to list theirs (ADR 0095)", async () => {
    await page(() => ({ classes: [], sports: [], areas: [], listYourClasses: true }));
    expect(screen.getByText("No upcoming classes.")).toBeTruthy();
    expect(screen.getByText(/Run classes or coaching\?/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "List your classes" }).getAttribute("href")).toBe("/list-your-venue");
  });

  it("on a venue's storefront, or with classes filtered away, invites nobody to list classes", async () => {
    await page(() => ({ classes: [], sports: [], areas: [], listYourClasses: false }));
    expect(screen.getByText("No upcoming classes.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "List your classes" })).toBeNull();
    cleanup();
    await page((url) => ({ classes: url.includes("sport=badminton") ? [] : [yoga], sports: [{ sport: "badminton", count: 1 }], areas: [], listYourClasses: true }));
    await act(async () => void fireEvent.click(screen.getByTestId("class-sport-badminton")));
    expect(screen.queryByRole("link", { name: "List your classes" })).toBeNull();
  });
});

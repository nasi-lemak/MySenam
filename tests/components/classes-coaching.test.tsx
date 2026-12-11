// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import ClassesPage from "../../src/app/classes/page";
import { LanguageProvider } from "../../src/components/Language";
import { translator } from "../../src/lib/i18n";
import { shortDate } from "../../src/lib/region";
import { addDays, todayISO } from "../../src/lib/time";
import type { PublicCoach } from "../../src/lib/coach-finder";

/**
 * Classes and coaching (docs/features/programmes.md#finding-coaching, DSC-24): one destination for both. Each class card
 * says what it is by the activity's own name, when (the day in words), where, its own fee per person and the places left;
 * below the classes, the coaches venues show on their own pages, each with the coach's fee and the court or space said
 * apart from it (B141), with the way to book a lesson there. The activity
 * chips count classes and coaches together, and the choices go to both lists. More coaches than one page are reached
 * with *Show more coaches* (B142); with no class to come but coaches below, the empty state says so for coaching (B143).
 */

const t = translator("en");
const TODAY = todayISO();
const TOMORROW = addDays(TODAY, 1);
const CLASS = { id: 77, venueId: 1, venueName: "Arena", venueArea: "Cheras", courtId: 3, name: "Morning Spin", instructor: "Ravi", sport: "gym", date: TOMORROW, startHour: 9, endHour: 10, startMin: 540, endMin: 600, capacity: 10, enrolled: 4, price: 30, who: "anyone", seriesCode: null };
const coach = (over: Partial<PublicCoach>): PublicCoach => ({
  id: 5, name: "Kumar", bio: "Twenty years on court.", sports: ["tennis"], rate: 80, venueId: 2, venueName: "Court House", venueArea: "Bangsar", venueAssigns: false, ...over,
});

let coaches: PublicCoach[];
let classes: unknown[];
// A second page of coaches (`from=` asked), where there is one (B142).
let morePage: PublicCoach[] | null;
let asked: string[];
beforeEach(() => {
  asked = [];
  classes = [CLASS];
  morePage = null;
  coaches = [coach({}), coach({ id: 6, name: "Mei Ling", sports: ["badminton", "tennis"], rate: 60, venueId: 3, venueName: "Shuttle Hall", venueArea: "Cheras", venueAssigns: true, bio: null })];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = String(url);
      asked.push(u);
      const later = u.startsWith("/api/coaches") && /[?&]from=/.test(u);
      const body = u.startsWith("/api/coaches")
        ? {
            coaches: later ? (morePage ?? []) : coaches,
            total: coaches.length + (morePage?.length ?? 0),
            next: !later && morePage ? coaches.length : null,
            sports: [{ sport: "tennis", count: 2 }, { sport: "badminton", count: 1 }],
            areas: [{ area: "Cheras", count: 1 }, { area: "Bangsar", count: 1 }],
          }
        : u.startsWith("/api/classes")
          ? { classes, sports: [{ sport: "gym", count: 1 }, { sport: "tennis", count: 1 }], areas: [{ area: "Cheras", count: 1 }], listYourClasses: true }
          : u.startsWith("/api/auth/me")
            ? { user: null }
            : {};
      return { ok: true, status: 200, json: async () => body };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const open = async () => {
  render(
    <LanguageProvider locale="en">
      <ClassesPage />
    </LanguageProvider>
  );
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};

describe("classes and coaching", () => {
  it("is one destination: titled for both, with a jump to the coaches saying how many", async () => {
    await open();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Classes and coaching");
    const jump = screen.getByTestId("coaching-jump");
    expect(jump.getAttribute("href")).toBe("#coaching");
    expect(jump.textContent).toContain("2 coaches for one-to-one lessons");
    expect(document.getElementById("coaching")).toBeTruthy();
  });

  it("says on each class card what, when in words, where, its price per person and the places left", async () => {
    await open();
    expect(screen.getByRole("heading", { name: `Tomorrow · ${shortDate(TOMORROW, "en", true)}` })).toBeTruthy();
    const card = screen.getByTestId("class-card");
    expect(card.textContent).toContain("Morning Spin");
    expect(card.textContent).toContain("Gym · with Ravi · Arena (Cheras)");
    // The class's own configured fee, a place for one person at this session: never a court's rate (B141).
    expect(within(card).getByTestId("class-price").textContent).toBe("RM30 a person");
    expect(card.textContent).toContain("6 of 10 left");
    expect(card.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("lists the coaches with only what venue pages show, and a lesson link that books there", async () => {
    await open();
    const cards = within(screen.getByTestId("coach-cards")).getAllByTestId("coach-card");
    expect(cards).toHaveLength(2);
    const kumar = cards[0];
    expect(within(kumar).getByRole("heading", { name: "Kumar" })).toBeTruthy();
    expect(kumar.textContent).toContain("Tennis");
    expect(kumar.textContent).toContain("Court House (Bangsar)");
    // The coach's fee, labelled as theirs, and the court or space said apart from it (B141).
    expect(within(kumar).getByTestId("coach-rate").textContent).toBe("Coach's fee: RM80 an hour");
    expect(within(kumar).getByTestId("coach-court").textContent).toBe("+ court or space hire, at its own price, shown before you book");
    expect(within(kumar).getByTestId("coach-rate").textContent).not.toMatch(/court/);
    expect(kumar.textContent).toContain("Twenty years on court.");
    const book = within(kumar).getByRole("link", { name: "Book a lesson · Kumar" });
    expect(book.getAttribute("href")).toMatch(/^\/venue\/2\/coach\/5\?/);
    expect(book.className).toContain("min-h-11");
    // A venue that gives whichever coach is free: the lesson for the activity, not the coach by name.
    const mei = within(cards[1]).getByRole("link", { name: "Book a Badminton lesson · Mei Ling" });
    expect(mei.getAttribute("href")).toMatch(/^\/venue\/3\/lesson\?sport=badminton/);
  });

  it("counts each activity for its classes and its coaches together, and sends the choice to both", async () => {
    await open();
    const chips = screen.getByRole("group", { name: t("quick.sport") });
    expect(within(chips).getByRole("button", { name: /Tennis/ }).textContent).toContain("3");
    asked = [];
    await act(async () => void fireEvent.click(within(chips).getByRole("button", { name: /Tennis/ })));
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(asked.some((u) => u.startsWith("/api/coaches?") && u.includes("sport=tennis"))).toBe(true);
    expect(asked.some((u) => u.startsWith("/api/classes?") && u.includes("sport=tennis"))).toBe(true);
    // A chosen activity books the lesson for it at a venue that assigns the coach.
    const mei = screen.getAllByTestId("coach-card")[1];
    expect(within(mei).getByRole("link", { name: "Book a Tennis lesson · Mei Ling" }).getAttribute("href")).toMatch(/sport=tennis/);
  });

  it("asks no coach of a class's level or age, which are not a coach's", async () => {
    window.history.replaceState(null, "", "/classes?level=beginner&age=9");
    try {
      await open();
      const coaching = asked.find((u) => u.startsWith("/api/coaches"))!;
      expect(coaching).not.toMatch(/level=|age=/);
      expect(asked.find((u) => u.startsWith("/api/classes"))).toMatch(/level=beginner/);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("offers the next page of coaches under those shown, the jump counting every one that matches (B142)", async () => {
    morePage = [coach({ id: 61, name: "Zul", venueId: 9, venueName: "Last Court", venueArea: "Ampang" })];
    await open();
    expect(screen.getByTestId("coaching-jump").textContent).toContain("3 coaches for one-to-one lessons");
    expect(screen.getAllByTestId("coach-card")).toHaveLength(2);
    asked = [];
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Show more coaches" })));
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(asked.some((u) => u.startsWith("/api/coaches?") && u.includes("from=2"))).toBe(true);
    const cards = screen.getAllByTestId("coach-card");
    expect(cards.map((c) => within(c).getByRole("heading").textContent)).toEqual(["Kumar", "Mei Ling", "Zul"]);
    // None left: no button.
    expect(screen.queryByTestId("coach-more")).toBeNull();
  });

  it("says the court's starting price beside the coach's fee where the venue has one, and the court apart where not (B148)", async () => {
    coaches = [coach({ court: { sport: "tennis", from: 15, varies: true, unit: "whole", noun: "court" } }), coach({ id: 6, name: "Mei Ling", sports: ["badminton"], bio: null })];
    await open();
    const [kumar, mei] = screen.getAllByTestId("coach-card");
    expect(within(kumar).getByTestId("coach-rate").textContent).toBe("Coach's fee: RM80 an hour");
    expect(within(kumar).getByTestId("coach-court").textContent).toBe("+ court or space: from RM15 a court-hour");
    expect(within(mei).getByTestId("coach-court").textContent).toBe("+ court or space hire, at its own price, shown before you book");
  });

  it("shows what the venue says a coach prefers to teach where it said it, and nothing where not (B142)", async () => {
    coaches = [
      coach({
        teaching: {
          languages: ["en", "ms"],
          activities: [{ sport: "tennis", levels: ["beginner", "intermediate"], ageMin: 8, ageMax: 12, formats: ["private", "group"], specialities: "footwork", qualifications: "National coaching level 1" }],
        },
      }),
      coach({ id: 6, name: "Mei Ling", sports: ["badminton"], bio: null }),
    ];
    await open();
    const [kumar, mei] = screen.getAllByTestId("coach-card");
    const said = within(kumar).getByTestId("coach-teaching").textContent;
    expect(said).toContain("Tennis: Beginner, Intermediate · ages 8–12 · one-to-one, groups · Specialities: footwork");
    expect(said).toContain("Qualifications, as the venue states them: National coaching level 1");
    expect(said).toContain("Teaches in English, Bahasa Malaysia");
    expect(said).toContain("anyone may still book a lesson");
    // Nothing said, nothing shown: never "all levels".
    expect(within(mei).queryByTestId("coach-teaching")).toBeNull();
    expect(mei.textContent).not.toMatch(/levels|Teaches/i);
  });

  it("offers no more coaches where every one is shown", async () => {
    await open();
    expect(screen.queryByTestId("coach-more")).toBeNull();
  });

  it("with no class to come but coaches below, says so for coaching, never just that nothing is coming (B143)", async () => {
    classes = [];
    await open();
    const empty = screen.getByTestId("empty-state");
    expect(empty.textContent).toContain("No classes coming up, but the coaches below give lessons.");
    expect(empty.textContent).not.toContain("No upcoming classes");
    expect(within(empty).getByRole("link", { name: "See the coaches" }).getAttribute("href")).toBe("#coaching");
    expect(screen.getAllByTestId("coach-card")).toHaveLength(2);
  });

  it("with neither classes nor coaches, still says no classes are coming", async () => {
    classes = [];
    coaches = [];
    await open();
    expect(screen.getByTestId("empty-state").textContent).toContain("No upcoming classes.");
  });

  it("shows no coaching section and no jump where no venue offers coaching publicly", async () => {
    coaches = [];
    await open();
    expect(screen.queryByTestId("coaching-jump")).toBeNull();
    expect(document.getElementById("coaching")).toBeNull();
  });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateStrip } from "../../src/components/DateStrip";
import { LanguageProvider } from "../../src/components/Language";

/**
 * The days to choose from (components/DateStrip.tsx, ADR 0083): weekday over
 * number, the month only where it changes, the weekend in bold, a line before
 * each new week, how many on each day where known, "any day" kept at the start,
 * and the arrow keys moving between days.
 */

afterEach(cleanup);

// Friday 27 November to Thursday 3 December 2026: a month and a week change inside.
const DATES = ["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"];

function Strip(props: { counts?: Record<string, number>; weekend?: number[]; any?: boolean }) {
  const [value, setValue] = useState(props.any ? "" : DATES[0]);
  return (
    <LanguageProvider locale="en">
      <DateStrip dates={DATES} value={value} onChange={setValue} label="Day" today={DATES[0]} anyLabel={props.any ? "Any day" : undefined} counts={props.counts} weekend={props.weekend} />
      <output data-testid="chosen">{value}</output>
    </LanguageProvider>
  );
}

const day = (date: string) => document.querySelector<HTMLButtonElement>(`button[data-date="${date}"]`)!;

describe("the date strip", () => {
  it("keeps the chosen day in view by scrolling the strip sideways, never the page to a strip below the fold", () => {
    const intoView = vi.fn();
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = intoView;
    try {
      render(<Strip />);
      fireEvent.click(day("2026-12-03"));
      expect(screen.getByTestId("chosen").textContent).toBe("2026-12-03");
      expect(intoView).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it("shows each day's weekday over its number, the month only where it changes, and today by name", () => {
    render(<Strip />);
    expect(day("2026-11-27").textContent).toBe("Today27Nov");
    expect(day("2026-11-28").textContent).toBe("Sat28");
    expect(day("2026-12-01").textContent).toBe("Tue1Dec");
    // Named by what it shows (WCAG 2.5.3: speech control says what it sees); its full date is its description, read after it.
    expect(day("2026-11-28").getAttribute("aria-label")).toBeNull();
    expect(screen.getByRole("button", { name: "Sat28" })).toBe(day("2026-11-28"));
    expect(screen.getByRole("button", { description: "Saturday, 28 November" })).toBe(day("2026-11-28"));
  });

  it("marks the weekend in bold, by the venue's own days where it keeps others, and draws a line before each new week", () => {
    render(<Strip />);
    const weekdayOf = (date: string) => day(date).querySelector("span")!;
    expect(weekdayOf("2026-11-28").className).toMatch(/font-extrabold/);
    expect(weekdayOf("2026-11-29").className).toMatch(/font-extrabold/);
    expect(weekdayOf("2026-11-27").className).not.toMatch(/font-extrabold/);
    // One line, before Monday 30 November.
    const lines = document.querySelectorAll('[data-testid="date-strip"] span[aria-hidden].w-px');
    expect(lines).toHaveLength(1);
    expect(lines[0].nextElementSibling?.getAttribute("data-date")).toBe("2026-11-30");
    cleanup();
    // A venue whose weekend is Friday and Saturday.
    render(<Strip weekend={[5, 6]} />);
    expect(day("2026-11-27").querySelector("span")!.className).toMatch(/font-extrabold/);
    expect(day("2026-11-29").querySelector("span")!.className).not.toMatch(/font-extrabold/);
  });

  it("says how many on each day where it is known; a day with none is greyed, never faded, and can still be chosen", async () => {
    render(<Strip any counts={{ "2026-11-28": 3, "2026-12-01": 1 }} />);
    expect(screen.getByTestId("count-2026-11-28").textContent).toBe("3");
    expect(screen.getByTestId("count-2026-11-27").textContent).toBe("–");
    // Told apart by its ground, its text slate-600 (at least 4.5:1 on slate-50); nothing on the strip takes opacity.
    expect(day("2026-11-27").className).toMatch(/bg-slate-50/);
    expect(day("2026-11-27").className).toMatch(/text-slate-600/);
    expect(day("2026-11-28").className).toMatch(/bg-white/);
    expect(document.querySelector('[data-testid="date-strip"] [class*="opacity"]')).toBeNull();
    expect(day("2026-11-28").getAttribute("title")).toBe("Saturday, 28 November: 3");
    await act(async () => void fireEvent.click(day("2026-11-27")));
    expect(screen.getByTestId("chosen").textContent).toBe("2026-11-27");
    expect(day("2026-11-27").getAttribute("aria-pressed")).toBe("true");
    // Any day, first and pressed until a day is chosen, and back again.
    const any = screen.getByRole("button", { name: "Any day" });
    expect(any.getAttribute("aria-pressed")).toBe("false");
    await act(async () => void fireEvent.click(any));
    expect(screen.getByTestId("chosen").textContent).toBe("");
  });

  it("moves between days with the arrow keys, Home and End", () => {
    render(<Strip />);
    day("2026-11-28").focus();
    fireEvent.keyDown(day("2026-11-28"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(day("2026-11-29"));
    fireEvent.keyDown(day("2026-11-29"), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(day("2026-11-28"));
    fireEvent.keyDown(day("2026-11-28"), { key: "End" });
    expect(document.activeElement).toBe(day("2026-12-03"));
    fireEvent.keyDown(day("2026-12-03"), { key: "Home" });
    expect(document.activeElement).toBe(day("2026-11-27"));
  });
});

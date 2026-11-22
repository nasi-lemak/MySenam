// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { StaffedHoursEditor, type StaffedHours } from "../../src/components/admin/StaffedHoursEditor";
import { LanguageProvider } from "../../src/components/Language";

/**
 * The staffed-hours editor on the venue's settings (docs/features/venue-operations.md, "Resources nobody is standing
 * next to"): always, never, or set times typed to the minute with the dashboard's time inputs; an end at or before the
 * start is the next morning while that fits the business day, else a window across midnight; the summary says the
 * times to the minute; in Malay too.
 */

function Harness({ start, seen, locale }: { start: StaffedHours; seen: StaffedHours[]; locale?: "ms" }) {
  const [value, setValue] = useState(start);
  const editor = (
    <StaffedHoursEditor
      value={value}
      openMin={8 * 60}
      closeMin={23 * 60}
      onChange={(next) => {
        seen.push(next);
        setValue(next);
      }}
      inputClass=""
    />
  );
  return locale ? <LanguageProvider locale={locale}>{editor}</LanguageProvider> : editor;
}

const always: StaffedHours = { staffedFromMin: null, staffedToMin: null, partlyUnstaffed: "code" };
const mode = () => screen.getByLabelText("On the counter") as HTMLSelectElement;
const from = () => screen.getByLabelText("Somebody on the counter from") as HTMLInputElement;
const until = () => screen.getByLabelText("Somebody on the counter until") as HTMLInputElement;
const summary = () => screen.getByTestId("staffed-summary").textContent;

describe("the staffed-hours editor", () => {
  it("starts a window from the venue's hours, and takes times to the minute", () => {
    const seen: StaffedHours[] = [];
    render(<Harness start={always} seen={seen} />);
    expect(mode().value).toBe("always");
    expect(screen.queryByLabelText("Somebody on the counter from")).toBeNull();
    expect(summary()).toBe("Somebody is here whenever you are open.");

    fireEvent.change(mode(), { target: { value: "set" } });
    expect(seen.at(-1)).toMatchObject({ staffedFromMin: 480, staffedToMin: 1380 });
    expect(from().type).toBe("time");
    expect(from().value).toBe("08:00");

    fireEvent.change(from(), { target: { value: "07:30" } });
    fireEvent.change(until(), { target: { value: "22:15" } });
    expect(seen.at(-1)).toMatchObject({ staffedFromMin: 450, staffedToMin: 1335 });
    expect(until().value).toBe("22:15");
    expect(summary()).toBe("Unstaffed outside 7:30 AM–10:15 PM.");
  });

  it("reads an end before the start as the next morning, or as a window across midnight", () => {
    const seen: StaffedHours[] = [];
    render(<Harness start={{ staffedFromMin: 480, staffedToMin: 1320, partlyUnstaffed: "code" }} seen={seen} />);
    // Until 1:30 AM: the same business day, past midnight.
    fireEvent.change(until(), { target: { value: "01:30" } });
    expect(seen.at(-1)).toMatchObject({ staffedFromMin: 480, staffedToMin: 1530 });
    expect(summary()).toBe("Unstaffed outside 8:00 AM–1:30 AM.");
    // A night desk, 21:45 to 05:30: past 4 AM, so a window across midnight.
    fireEvent.change(from(), { target: { value: "21:45" } });
    fireEvent.change(until(), { target: { value: "05:30" } });
    expect(seen.at(-1)).toMatchObject({ staffedFromMin: 1305, staffedToMin: 330 });
    // An end equal to the start is not taken: "never" is chosen as such.
    const count = seen.length;
    fireEvent.change(from(), { target: { value: "05:30" } });
    expect(seen).toHaveLength(count);
  });

  it("says never, and goes back to always", () => {
    const seen: StaffedHours[] = [];
    render(<Harness start={{ staffedFromMin: 540, staffedToMin: 1080, partlyUnstaffed: "counter" }} seen={seen} />);
    expect(mode().value).toBe("set");
    fireEvent.change(mode(), { target: { value: "never" } });
    expect(seen.at(-1)).toEqual({ staffedFromMin: 0, staffedToMin: 0, partlyUnstaffed: "counter" });
    expect(summary()).toBe("Nobody is ever on the counter here.");
    fireEvent.change(mode(), { target: { value: "always" } });
    expect(seen.at(-1)).toEqual({ staffedFromMin: null, staffedToMin: null, partlyUnstaffed: "counter" });
  });

  it("is in the staff member's language", () => {
    render(<Harness start={{ staffedFromMin: 450, staffedToMin: 1335, partlyUnstaffed: "code" }} seen={[]} locale="ms" />);
    expect(screen.getByLabelText("Di kaunter")).toBeTruthy();
    expect(screen.getByLabelText("Ada orang di kaunter dari")).toBeTruthy();
    expect(summary()).toContain("Tanpa kakitangan di luar");
    expect(summary()).toContain("7:30");
  });
});

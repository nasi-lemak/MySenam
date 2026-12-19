// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { CLOCK_ROOM, ClockField, ClockText } from "../../src/components/ClockField";

/**
 * B320 (the journey walk of 19 December 2026): the venue's opening and closing times were cut to "08:00 AN" on a phone,
 * the form's `w-28` too narrow for a 12-hour time and its picker icon. Every time field keeps room for the whole time
 * (`CLOCK_ROOM`, a minimum width, which outweighs the form's own width), whatever class the form gives it.
 */
afterEach(cleanup);

describe("a time field", () => {
  it("keeps room for the whole time beside the form's own width", () => {
    render(
      <>
        <ClockField label="Opens" value={480} onChange={() => {}} className="mt-1 w-28 rounded-md" />
        <ClockText label="Peak from" value="18:00" onChange={() => {}} className="w-24" />
        <ClockField label="Closes" value={1380} onChange={() => {}} />
      </>
    );
    for (const name of ["Opens", "Peak from", "Closes"]) expect(screen.getByLabelText(name).className.split(" "), name).toContain(CLOCK_ROOM);
    expect(screen.getByLabelText("Opens").className).toContain("w-28");
    // Room for "08:00 AM" and the picker: at least 8 rem.
    expect(Number(CLOCK_ROOM.match(/min-w-\[([\d.]+)rem\]/)?.[1])).toBeGreaterThanOrEqual(8);
  });
});

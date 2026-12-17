import { describe, expect, it } from "vitest";
import { displayClockRange, clockRange } from "../src/lib/region";

describe("compact customer-facing time ranges", () => {
  it("uses a spaced en dash and stable AM/PM", () => {
    expect(displayClockRange(19 * 60, 20 * 60)).toBe("7:00 PM – 8:00 PM");
    expect(displayClockRange(9 * 60 + 5, 10 * 60 + 30)).toBe("9:05 AM – 10:30 AM");
  });
  it("handles noon, midnight and venue minutes beyond midnight", () => {
    expect(displayClockRange(11 * 60 + 30, 12 * 60)).toBe("11:30 AM – 12:00 PM");
    expect(displayClockRange(23 * 60, 25 * 60)).toBe("11:00 PM – 1:00 AM");
    expect(displayClockRange(0, 60)).toBe("12:00 AM – 1:00 AM");
  });
  it("preserves the existing localised formatter for messages", () => {
    expect(clockRange(19 * 60, 20 * 60, "ms")).toBe("7:00 PTG–8:00 PTG");
    expect(clockRange(19 * 60, 20 * 60, "ta")).toBe("19:00–20:00");
  });
});

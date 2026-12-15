import { describe, expect, it } from "vitest";
import { FOLLOW_UP_MS, followUpKind, recentSessionEnd } from "@/lib/post-session";

describe("post-session follow-up", () => {
  it("does not promote an unfinished session", () => {
    expect(recentSessionEnd(101, 100)).toBe(false);
    expect(recentSessionEnd(100, 100)).toBe(true);
  });
  it("expires the prompt at 72 hours and rejects invalid times", () => {
    expect(recentSessionEnd(0, FOLLOW_UP_MS - 1)).toBe(true);
    expect(recentSessionEnd(0, FOLLOW_UP_MS)).toBe(false);
    expect(recentSessionEnd(NaN, 100)).toBe(false);
  });
  it("keeps learning separate from generic court rebooking", () => {
    expect(followUpKind({ classId: 1 }, false)).toBe("learning");
    expect(followUpKind({ classId: null, coachId: 2 }, true)).toBe("learning");
  });
  it("distinguishes hosted games from ordinary court bookings", () => {
    expect(followUpKind({ classId: null }, true)).toBe("hosted");
    expect(followUpKind({ classId: null }, false)).toBe("court");
  });
});

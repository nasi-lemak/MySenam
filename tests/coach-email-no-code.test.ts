import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * A coach's emails name the lesson by its day, time, court and participant, never by its booking code: with the booker's number,
 * which a coach may know, a code opens and cancels the booking (S37, as FAM-04 took codes off the coach's page and feed).
 */
const files = ["i18n.ts", "i18n-ms.ts", "i18n-zh.ts", "i18n-ta.ts"].map((f) => fs.readFileSync(path.join(__dirname, "../src/lib", f), "utf8"));
const keys = ["msg.coachNew", "msg.coachCancelled", "fin6.msg.coachMoved"];

describe("a coach's lesson emails carry no booking code", () => {
  it.each(keys)("%s, in every language", (key) => {
    const lines = files.flatMap((text) => text.split("\n").filter((l) => l.trim().startsWith(`"${key}":`)));
    expect(lines.length).toBe(4); // English, Malay, Chinese, Tamil
    for (const line of lines) expect(line).not.toContain("{code}");
  });
});

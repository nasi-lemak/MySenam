import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Staff screens ask in the page's own dialog, never the browser's (docs/development/design-system.md#confirming):
 * `useConfirm` for a yes or no, `useAskText` for a reason or a note. These staff components, from MarketingPanel to
 * WaiverEditor, call neither `confirm()` nor `prompt()` (with or without `window.`); comments are not code and are left out.
 */
const FILES = [
  "MarketingPanel",
  "MembershipCancel",
  "MembershipFlags",
  "MembershipFreezeQueue",
  "MessagesPanel",
  "NoShowMarksPanel",
  "NoticesEditor",
  "OnlinePaymentsPanel",
  "OutagesPanel",
  "ParticipantsPanel",
  "PassProducts",
  "PhotosEditor",
  "RecentPhotosPanel",
  "RepeatBlockPanel",
  "ResourcesEditor",
  "ReviewsPanel",
  "SeriesEndingPanel",
  "StaffAccounts",
  "StorefrontsPanel",
  "SwissPanel",
  "SwissPerformancePanel",
  "SwissTiebreaks",
  "TournamentDay",
  "TournamentsTab",
  "VenuesTab",
  "VouchersPanel",
  "WaitlistJoin",
  "WaiverEditor",
].map((name) => `src/components/admin/${name}.tsx`);

/** The source without its comments, so a comment that mentions confirm() does not count. */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/** A call of the browser's own dialog: `confirm(`, `prompt(`, `window.confirm(`, not a name that only ends that way (`useConfirm(`, `askConfirm(`), a method of something else (`x.confirm(`) or a function's own definition. */
const NATIVE = /(?<![\w.$])(?:window\.)?(confirm|prompt)\s*\(/g;

function nativeCalls(source: string): string[] {
  const found: string[] = [];
  for (const line of code(source).split("\n")) {
    for (const m of line.matchAll(NATIVE)) {
      const before = line.slice(0, m.index);
      // `async function confirm() {` defines a function of the component's own, which happens to share the name.
      if (/\bfunction\s+$/.test(before)) continue;
      found.push(line.trim());
    }
  }
  return found;
}

describe("staff screens M to Z ask in the page's own dialog", () => {
  it.each(FILES)("%s calls neither confirm() nor prompt()", (file) => {
    expect(nativeCalls(readFileSync(path.join(process.cwd(), file), "utf8"))).toEqual([]);
  });

  it("finds the calls it is looking for, and only those", () => {
    expect(nativeCalls('if (!window.confirm("Sure?")) return;\nconst r = prompt("Why?");\nconfirm ("x");')).toHaveLength(3);
    expect(nativeCalls("const [dialog, ask] = useConfirm();\nawait ask({ title });\nasync function confirm() {}\nvoid confirm();\nform.confirm();\n// confirm() was here")).toEqual(["void confirm();"]);
  });
});

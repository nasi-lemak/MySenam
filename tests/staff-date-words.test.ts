import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * Every staff date field that records an entry shows its date in words beside it (`StaffDateWords`), as
 * docs/development/design-system.md#forms says (B131): the browser's own order (12/10/2026) reads the other way round
 * here. A field without it must be named below, with why.
 */
const NOT_AN_ENTRY: Record<string, string> = {
  // Moves the price grid between weeks; the week shown is written out by the grid's own heading.
  "PriceGrid.tsx": "week navigator",
};

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith(".tsx") ? [path.join(dir, e.name)] : []));
}

describe("staff date fields (B131)", () => {
  it("each shows its date in words beside it", () => {
    const missing: string[] = [];
    let fields = 0;
    for (const file of files(path.join(process.cwd(), "src/components/admin"))) {
      const lines = fs.readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (!line.includes('type="date"')) return;
        fields++;
        if (NOT_AN_ENTRY[path.basename(file)]) return;
        if (!lines.slice(Math.max(0, i - 3), i + 10).join("\n").includes("DateWords")) missing.push(`${path.relative(process.cwd(), file)}:${i + 1}`);
      });
    }
    expect(fields).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });
});

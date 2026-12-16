import { describe, expect, it } from "vitest";
import type { AgendaItem } from "@/lib/agenda";
import type { T } from "@/lib/i18n";
import { upcomingPreview } from "@/lib/upcoming-preview";

const t = Object.assign((key: string) => key, { locale: "en" }) as unknown as T;
function item(key: string, kind: AgendaItem["kind"]): AgendaItem {
  return { key, kind, event: null, classTitle: null, coachName: null, court: "Court", venueName: "Venue",
    sport: "badminton", date: "2026-12-20", startMin: 600, endMin: 660, zone: "Asia/Kuala_Lumpur",
    people: [{ key: "me", name: null }], link: "/account#" + key, bookingId: null, hosting: false,
    startsAt: 0, endsAt: 1, clashes: [] };
}
describe("upcoming activity preview", () => {
  const items = [item("court", "court"), item("game", "game"), item("class", "class"), item("lesson", "lesson"), item("match", "match")];
  it("keeps agenda order and caps the home preview at three", () => {
    expect(upcomingPreview(t, items, "all").map((r) => r.key)).toEqual(["court", "game", "class"]);
  });
  it("filters learning before taking the first three", () => {
    expect(upcomingPreview(t, items, "learning").map((r) => r.key)).toEqual(["class", "lesson"]);
  });
  it("preserves clash warnings without exposing participant IDs or booking details", () => {
    const clashing = { ...items[2], clashes: [{ key: "court", people: [{ key: "p42", name: "Child" }] }] };
    const [row] = upcomingPreview(t, [clashing], "learning");
    expect(row.clash).toBe(true);
    expect(row.link).toBe(clashing.link);
    expect(row).not.toHaveProperty("people");
    expect(row).not.toHaveProperty("bookingId");
    expect(row).not.toHaveProperty("clashes");
  });
  it("never fabricates upcoming activities", () => {
    expect(upcomingPreview(t, [], "all")).toEqual([]);
  });
});

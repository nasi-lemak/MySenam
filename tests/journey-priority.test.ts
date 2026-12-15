import { describe, expect, it } from "vitest";
import { additionalJourneyLinks, repeatsArrival, compactPlayDashboard } from "@/lib/journey-priority";
import type { PlayDashboard, PlayItem } from "@/lib/play-dashboard";
import type { PreArrival } from "@/lib/pre-arrival";
import type { PostSession } from "@/lib/post-session";

const next = { row: { link: "/games?game=9" } } as PreArrival;
const item = { kind: "next_game", link: next.row.link, attention: false, dueDate: null, forName: null } as PlayItem;
describe("player journey priority", () => {
  it("suppresses only an exact promoted upcoming action", () => {
    expect(repeatsArrival(item, next)).toBe(true);
    expect(repeatsArrival({ ...item, link: "/games?game=10" }, next)).toBe(false);
    expect(repeatsArrival(item, null)).toBe(false);
  });
  it("keeps attention, deadlines, proposed moves and family rows", () => {
    for (const patch of [{ attention: true }, { dueDate: "2026-12-16" }, { newTime: { date: "2026-12-16", startMin: 1200 } }, { forName: "Child" }, { bothSides: true as const }, { kind: "share_owed" as const }]) {
      expect(repeatsArrival({ ...item, ...patch }, next)).toBe(false);
    }
  });
  it("deduplicates the exact hosted-game follow-up only", () => {
    const dashboard = { items: [item], waiting: [], competitions: [], lastHosted: { gameId: 9 } } as unknown as PlayDashboard;
    expect(compactPlayDashboard(dashboard, next, { againGame: 9 } as PostSession).lastHosted).toBeNull();
    expect(compactPlayDashboard(dashboard, next, { againGame: 10 } as PostSession).lastHosted).toEqual(dashboard.lastHosted);
    expect(dashboard.items).toHaveLength(1);
  });
  it("removes only exact duplicate navigation destinations", () => {
    expect(additionalJourneyLinks([{ href: "/games?sport=tennis" }, { href: "/classes" }, { href: "/classes" }, { href: "/my-booking" }], ["/games?sport=tennis"])).toEqual([{ href: "/classes" }, { href: "/my-booking" }]);
  });
});

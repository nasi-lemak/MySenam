import type { PlayDashboard, PlayItem } from "./play-dashboard";
import type { PreArrival } from "./pre-arrival";
import type { PostSession } from "./post-session";

/** Hide only an exact, already promoted upcoming item, never a task requiring action,
 * a payment/deadline, a pending move or another person's item. */
export function repeatsArrival(item: PlayItem, next: PreArrival | null | undefined): boolean {
  return !!next && !item.attention && !item.newTime && !item.dueDate && !item.forName && !item.bothSides &&
    (item.kind === "next_game" || item.kind === "next_match" || item.kind === "next_fixture") &&
    item.link === next.row.link;
}

export function compactPlayDashboard(dashboard: PlayDashboard, next: PreArrival | null | undefined, recent: PostSession | null | undefined): PlayDashboard {
  return {
    ...dashboard,
    items: dashboard.items.filter(item => !repeatsArrival(item, next)),
    ...(recent?.againGame !== undefined && dashboard.lastHosted?.gameId === recent.againGame ? { lastHosted: null } : {}),
  };
}

/** Empty-state recovery already offers cross-mode links; don't repeat the same ones in the footer. */
export function additionalJourneyLinks<T extends { href: string }>(links: T[], alreadyOffered: readonly string[]): T[] {
  const seen = new Set(alreadyOffered);
  return links.filter(link => {
    if (seen.has(link.href)) return false;
    seen.add(link.href);
    return true;
  });
}

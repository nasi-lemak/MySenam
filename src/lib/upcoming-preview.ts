import type { AgendaItem } from "./agenda";
import { agendaWhat, agendaWhen, agendaWho } from "./agenda-words";
import type { T } from "./i18n";

export type PreviewMode = "all" | "learning";
export interface UpcomingPreviewRow {
  key: string;
  title: string;
  when: string;
  venue: string;
  who: string;
  sport: string | null;
  link: string;
  clash: boolean;
}

/** Keep the source agenda's ordering and clash flags, including clashes outside this preview.
 * Only the fields required by the compact display leave the server. */
export function upcomingPreview(t: T, items: AgendaItem[], mode: PreviewMode): UpcomingPreviewRow[] {
  return items.filter((item) => mode === "all" || item.kind === "class" || item.kind === "lesson")
    .slice(0, 3)
    .map((item) => ({
      key: item.key,
      title: agendaWhat(t, item),
      when: agendaWhen(t, item),
      venue: item.venueName,
      who: agendaWho(t, item.people),
      sport: item.sport,
      link: item.link,
      clash: item.clashes.length > 0,
    }));
}

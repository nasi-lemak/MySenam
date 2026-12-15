import type { AgendaItem, AgendaPerson } from "./agenda";
import { bookingWhat } from "./booking-words";
import type { T } from "./i18n";
import { formatMinute } from "./interval";
import { shortDate } from "./region";
import { addDays, todayISO } from "./time";

/** What it is: the class and room, the lesson and court, the court; an open game; a competition's match, challenge or fixture. */
export function agendaWhat(t: T, item: AgendaItem): string {
  const court = item.court ? ` · ${item.court}` : "";
  switch (item.kind) {
    case "game":
      return `${t(item.hosting ? "agenda.gameHost" : "agenda.gamePlayer")}${court}`;
    case "match":
      return `${t("agenda.match", { event: item.event ?? "" })}${court}`;
    case "challenge":
      return `${t("agenda.challenge", { event: item.event ?? "" })}${court}`;
    case "fixture":
      return `${t("agenda.fixture", { event: item.event ?? "" })}${court}`;
    default: {
      const what = bookingWhat(t, { classTitle: item.classTitle, coachName: item.coachName, courtName: item.court ?? "" } as Parameters<typeof bookingWhat>[1]);
      return item.hosting ? `${what} · ${t("agenda.hostingGame")}` : what;
    }
  }
}

/** The day in words (*Today*, *Tomorrow*, *Sat, 12 Dec*), on the venue's own calendar. */
function dayWords(t: T, date: string, today: string): string {
  if (date === today) return t("search.today");
  if (date === addDays(today, 1)) return t("quick.tomorrow");
  return shortDate(date, t.locale, true);
}

/** When: *Tomorrow, 7:00 PM – 8:00 PM*, in the venue's time. */
export function agendaWhen(t: T, item: Pick<AgendaItem, "date" | "startMin" | "endMin" | "zone">): string {
  return t("agenda.when", { day: dayWords(t, item.date, todayISO(item.zone)), from: formatMinute(item.startMin, t.locale), to: formatMinute(item.endMin, t.locale) });
}

/** For whom: *You*, *For Arjun*, *You and Arjun*. A child's name is this account's to see alone (the agenda is the account's own). */
export function agendaWho(t: T, people: AgendaPerson[]): string {
  const names = people.filter((p) => p.key !== "me").map((p) => p.name ?? "");
  const me = people.some((p) => p.key === "me");
  if (names.length === 0) return t("agenda.you");
  return me ? t("agenda.youAnd", { names: names.join(", ") }) : t("guard.forLine", { name: names.join(", ") });
}


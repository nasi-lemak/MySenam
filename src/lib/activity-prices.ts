import { activity } from "./activity-registry";
import { RESOURCE_NOUNS, type ResourceNoun } from "./activity-catalogue";
import { courtFor, courtSports, sportsOf } from "./court-activities";
import type { Phrase, T } from "./i18n";
import type { Court, Sport } from "./types";

/**
 * What a venue sells, said per activity in the activity's own unit (decision D-3 of the product redesign audit,
 * 10 December 2026; ADR 0096): "Badminton · 6 courts · from RM12 a court-hour", "Swimming · 1 pool · RM4 a person an
 * hour". Never one lowest price across activities: a pool's per-person entry is not a court's hourly rate.
 *
 * Everything comes from the resources themselves (their rates, places and pricing), never from the activity's name
 * (ADR 0086): a resource priced per player is "a player an hour"; one with places priced per place is "a person an
 * hour", or "a boat-hour" where the activity hires out kit (its catalogue model is `hire`); a resource held whole,
 * or with places at one rate for the whole booking, is "a court-hour", in its own noun. Browser-safe.
 */

/** How one activity's price is counted. */
export type PriceUnit = "whole" | "player" | "person";

export interface ActivityPrice {
  sport: Sport;
  /** The lowest rate an hour, off peak, among its resources. */
  from: number;
  /** Whether some time costs more than `from` (peak rates, or resources at different rates): then said "from". */
  varies: boolean;
  unit: PriceUnit;
  /** What one of its resources is called, for "a court-hour" and the count. */
  noun: ResourceNoun;
  /** How many resources it can be booked on. */
  count: number;
}

const isNoun = (n: string | null | undefined): n is ResourceNoun => !!n && (RESOURCE_NOUNS as readonly string[]).includes(n);

/** What one resource is called for a customer: its own noun where set, else its activity's usual one, else "court". */
export function resourceNoun(court: Pick<Court, "sport" | "noun">): ResourceNoun {
  if (isNoun(court.noun)) return court.noun;
  const usual = activity(court.sport).template.noun;
  return isNoun(usual) ? usual : "court";
}

/** How a resource offered for an activity is priced, from its own settings. */
export function priceUnit(court: Pick<Court, "sport" | "capacity" | "perPlayer" | "flatRate">): PriceUnit {
  if (court.perPlayer) return "player";
  if (court.capacity > 1 && !court.flatRate) return activity(court.sport).template.model === "hire" ? "whole" : "person";
  return "whole";
}

/**
 * Each activity a venue's customers can book a time for, in the catalogue's order, with its lowest hourly rate in its
 * unit and how many resources take it. Resources run only as classes are left out (their classes are sold, not the
 * room). Where an activity's resources are priced in different units, the commonest unit is said, at its own lowest.
 */
export function activityPrices(courts: Court[]): ActivityPrice[] {
  const bookable = courts.filter((c) => !c.classesOnly);
  const out: ActivityPrice[] = [];
  for (const sport of sportsOf(bookable)) {
    const offered = bookable.filter((c) => courtSports(c).includes(sport)).map((c) => courtFor(c, sport));
    const units = new Map<PriceUnit, Court[]>();
    for (const c of offered) units.set(priceUnit(c), [...(units.get(priceUnit(c)) ?? []), c]);
    const [unit, same] = [...units.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    const from = Math.min(...same.map((c) => Number(c.offPeakRate)));
    const nouns = new Map<ResourceNoun, number>();
    for (const c of offered) nouns.set(resourceNoun(c), (nouns.get(resourceNoun(c)) ?? 0) + 1);
    out.push({
      sport,
      from,
      varies: same.some((c) => Number(c.offPeakRate) !== from || Number(c.peakRate) > from),
      unit,
      noun: [...nouns.entries()].sort((a, b) => b[1] - a[1])[0][0],
      count: offered.length,
    });
  }
  return out;
}

/** Each kind of resource at a venue with how many: "6 courts · 1 pool". A resource is counted once, by its own noun. */
export function resourceCounts(courts: Pick<Court, "sport" | "noun">[]): { noun: ResourceNoun; count: number }[] {
  const counts = new Map<ResourceNoun, number>();
  for (const c of courts) counts.set(resourceNoun(c), (counts.get(resourceNoun(c)) ?? 0) + 1);
  return [...counts.entries()].map(([noun, count]) => ({ noun, count }));
}

/** "6 courts", "1 pool", in the page's language. */
export function nounCount(t: T, noun: ResourceNoun, n: number): string {
  return t.plural(`nouns.${noun}`, n);
}

/** "6 courts · 1 pool". */
export function resourceLine(t: T, courts: Pick<Court, "sport" | "noun">[]): string {
  return resourceCounts(courts)
    .map((r) => nounCount(t, r.noun, r.count))
    .join(" · ");
}

const PRICE_PHRASE: Record<PriceUnit, [Phrase, Phrase]> = {
  whole: ["price.whole", "price.wholeFrom"],
  player: ["price.player", "price.playerFrom"],
  person: ["price.person", "price.personFrom"],
};

/** "from RM12 a court-hour", "RM4 a person an hour", or "Free". */
export function priceText(t: T, p: Pick<ActivityPrice, "from" | "varies" | "unit" | "noun">): string {
  if (p.from === 0 && !p.varies) return t("price.free");
  const [exact, from] = PRICE_PHRASE[p.unit];
  return t(p.varies ? from : exact, { rate: p.from, noun: t(`noun.${p.noun}` as Phrase) });
}

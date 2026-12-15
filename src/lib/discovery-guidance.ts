/** A suggestion is an explicit filter shortcut, never an eligibility or availability promise. */
export function suggestedLearningSports(history: readonly string[], facets: readonly { sport: string; count: number }[]): string[] {
  const offered = new Set(facets.filter((f) => f.count > 0).map((f) => f.sport));
  return [...new Set(history)].filter((sport) => offered.has(sport)).slice(0, 3);
}

/** Time changes cannot help a known party-size failure or a missing venue. */
export function recoveryChoices(cause: "noVenue" | "party" | null, geographicallyLimited: boolean) {
  return {
    time: cause === null,
    location: cause !== "party" || geographicallyLimited,
    otherActivities: cause !== "party",
  };
}

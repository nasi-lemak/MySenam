import { cookies } from "next/headers";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { PLAY_SPORT_COOKIE, playSportDefault } from "@/lib/sport-preference";
import { sportsOfferedAt } from "@/lib/store";
import { playerPreferences } from "@/lib/player-preferences-read";
import { defaultPreferences } from "@/lib/player-preferences";
import { isMarketplace } from "@/lib/mode";
import { currentStorefront } from "@/lib/storefront";
import GamesClient from "./GamesClient";

export const dynamic = "force-dynamic";

/**
 * Open games (docs/features/matchmaking.md#finding-open-games). The page itself is the client body (GamesClient.tsx);
 * this server part only works out the sport it starts on when the address names none (decision D2, per activity since
 * B122: the person's own recent games and court bookings, then their play of every activity, then the sport they last
 * chose by hand, then all sports, each checked against the sports offered here; lib/sport-preference.ts), so the first view is the right one and nothing switches after it loads. A `?sport=` in the
 * address (`all` included) is the page's own to read, as before.
 */
export default async function GamesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const asked = query.sport;
  // A different shared/hosting task on the same pathname must not retain the previous game or draft.
  const task = JSON.stringify([query.game, query.link, query.booking, query.again, query.groupPlan]);
  let defaultSport = "";
  if (asked === undefined) {
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE)?.value;
    const storefront = await currentStorefront();
    const [user, offered] = await Promise.all([
      token ? getUserByToken(token).catch(() => null) : Promise.resolve(null),
      sportsOfferedAt(storefront?.venueIds),
    ]);
    const preferences = user && isMarketplace() && !storefront ? await playerPreferences(user.id).catch(() => ({ ...defaultPreferences(), enabled: false })) : defaultPreferences();
    defaultSport =
      (await playSportDefault({ viewerId: user?.id ?? null, cookie: jar.get(PLAY_SPORT_COOKIE)?.value ?? null, offered, kind: "games", preferences }).catch(() => null))?.sport ?? "";
  }
  return <GamesClient key={task} defaultSport={defaultSport} />;
}

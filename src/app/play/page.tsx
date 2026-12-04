import Link from "next/link";
import { GlyphTile } from "@/components/Glyph";
import type { Metadata } from "next";
import { findGames } from "@/lib/games";
import { publicLeagues } from "@/lib/leagues";
import { serverT } from "@/lib/locale";
import { playCount } from "@/lib/play-cards";
import { currentStorefront } from "@/lib/storefront";
import { publicTournaments } from "@/lib/tournaments";
import { sportsOfferedAt } from "@/lib/store";
import { OpponentFinder } from "@/components/Opponents";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("play.title") };
}

/**
 * Playing with other people, in one place: a game somebody has a court for,
 * a tournament, a league, and a team with a booked pitch looking for an
 * opponent (`?opponent=ID`, the link a booker shares, opens that one first;
 * components/Opponents.tsx). One menu item instead of four.
 */
export default async function PlayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await serverT();
  const venueIds = (await currentStorefront())?.venueIds;
  const asked = (await searchParams).opponent;
  const sharedId = typeof asked === "string" && /^\d{1,9}$/.test(asked) ? Number(asked) : null;
  const [games, tournaments, leagues, sports] = await Promise.all([
    findGames({ venueIds, limit: 200 }),
    publicTournaments({ venueIds }),
    publicLeagues({ venueIds }),
    sportsOfferedAt(venueIds),
  ]);
  const upcoming = tournaments.filter((x) => x.status === "open" || x.status === "closed" || x.status === "drawn");
  const cards = [
    { href: "/games", glyph: "feature/games", title: t("nav.games"), body: t("games.intro"), count: playCount(t, "games", games.length) },
    { href: "/tournaments", glyph: "feature/tournaments", title: t("nav.tournaments"), body: t("tour.intro"), count: playCount(t, "tournaments", upcoming.length) },
    { href: "/leagues", glyph: "feature/leagues", title: t("nav.leagues"), body: t("leag.intro"), count: playCount(t, "leagues", leagues.length) },
  ];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("play.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("play.intro")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-500 hover:shadow-md"
          >
            <GlyphTile name={c.glyph} tone="racket" size={44} />
            <div className="mt-2 text-lg font-semibold">{c.title}</div>
            <p className="mt-1 flex-1 text-sm text-slate-600">{c.body}</p>
            <div className="mt-3 text-sm font-semibold text-brand-700">{c.count} →</div>
          </Link>
        ))}
      </div>
      <OpponentFinder sharedId={sharedId} sports={sports} />
    </div>
  );
}

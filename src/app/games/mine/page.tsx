import GamesClient from "../GamesClient";

/** The player’s own games and organiser tools, without public discovery. */
export default async function MyGamesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  return <GamesClient key={JSON.stringify(query.game ?? null)} manageOnly />;
}

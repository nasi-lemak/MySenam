import GamesClient from "../GamesClient";

/** The same hosting rules and form, without game discovery or management. */
export default async function HostGamePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const task = JSON.stringify([query.booking, query.sport, query.again, query.groupPlan, query.group]);
  return <GamesClient key={task} hostOnly />;
}

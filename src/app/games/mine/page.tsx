import GamesClient from "../GamesClient";

/** The player’s own games and organiser tools, without public discovery. */
export default function MyGamesPage() {
  return <GamesClient manageOnly />;
}

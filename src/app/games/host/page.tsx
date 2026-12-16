import GamesClient from "../GamesClient";

/** The same hosting rules and form, without game discovery or management. */
export default function HostGamePage() {
  return <GamesClient hostOnly />;
}

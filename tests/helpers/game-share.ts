import { reviewGameShareTerms } from "../../src/lib/game-share-cancellation-consent";
import { startSharePayment } from "../../src/lib/payments";

/** A player paying their share as the games page does: the current terms reviewed, then confirmed. */
export async function payShareReviewed(user: { id: number; name: string; phone: string; email: string }, gameId: number) {
  const terms = await reviewGameShareTerms(user.id, gameId);
  return startSharePayment(user, gameId, { version: terms?.version, confirmed: true });
}

/** A player joining a game as the games page does, with the terms it shows (`joinTermsVersion`). */
export async function joinReviewed(user: { id: number; phone: string }, gameId: number, opts: { link?: string } = {}) {
  const { askToJoin, gameById } = await import("../../src/lib/games");
  return askToJoin(user, gameId, { ...opts, termsVersion: (await gameById(gameId))?.joinTermsVersion });
}

/** A player leaving a game as the games page does, with the withdrawal details it showed them. */
export async function leaveReviewed(userId: number, gameId: number) {
  const { leaveGame, previewGameLeave } = await import("../../src/lib/games");
  return leaveGame(userId, gameId, { version: (await previewGameLeave(userId, gameId))?.version });
}

/** Joining with a friend as the games page does, with the terms it shows. */
export async function joinWithFriendReviewed(user: { id: number; phone: string }, gameId: number, email: unknown) {
  const { joinWithFriend, gameById } = await import("../../src/lib/games");
  return joinWithFriend(user, gameId, email, { termsVersion: (await gameById(gameId))?.joinTermsVersion });
}

/** A roll call's "in after all", as the games page sends it, with the terms it shows. */
export async function backInReviewed(user: { id: number; phone: string }, gameId: number) {
  const [{ backIn }, { gameById }] = await Promise.all([import("../../src/lib/roll-call"), import("../../src/lib/games")]);
  return backIn(user, gameId, { termsVersion: (await gameById(gameId))?.joinTermsVersion });
}

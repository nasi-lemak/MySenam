# ADR 0119: Accepting an invitation sent to your own address is agreement with its sender

- **Status:** current, decided by the integrator on 19 December 2026 from the journey walk of organising games on a phone
  (VG1: a friend invited by email to a private group or a game could not accept until they declared 18+ and ticked *Let
  any host invite me*). Amends [ADR 0016](0016-matchmaking-on-open-games.md) (*being found is opt-in, and for declared
  adults only*) and supersedes the narrower rule for a friend's invitation (B175). What players see is in
  [open games: invitations by email](../../features/matchmaking.md#invitations-links-and-private-games); fixes B293 and
  S72 in [known limitations](../../roadmap/known-limitations.md#fixed-since-the-audit).
- **Context:** an invitation by email is sent to an address the inviter typed, never looked up
  ([no account enumeration](../security.md#no-account-enumeration)), and its link works once, for the account signed in
  with that address. On acceptance the rules on who may be invited were applied as for an invitation by name: a declared
  adult the inviter had come across here, or one who had opted in to being invited by anybody. So a friend asked to a
  group or a game by the person who had their email address, a stranger to them only on MySenam, was refused (*This
  invitation cannot be used… ask whoever invited you to send it again*), and the only way through was to switch on
  *Let any host invite me*, which opens them to every host, the opposite of what they wanted. Only a friend's invitation
  to join a game with them (B175) already counted the friend's own yes.

## Decision

1. **Accepting is agreement with that one sender, for that one game or group.** A declared adult who accepts an
   invitation emailed to their own account's address has agreed to be invited by its sender to that game or group. It
   makes nobody findable, suggestible or invitable by anybody else, and changes none of their settings (*Let any host
   invite me* and *Let hosts find me* stay as they were). What follows from playing or being in a group (having come
   across the other players, being a fellow member) is as for anybody who plays or joins, by ADR 0016. The sender must be
   a declared adult as well, as B175 always required: a child's account, or one that has not said its age, never brings
   somebody into contact through an address it typed; such a link gets the one answer every unusable link gets, which
   says nothing about the sender.
2. **The address must be the account's own, confirmed.** The invitation is matched to the account by a keyed hash of
   the address it was sent to, as before (`usableInvitation`), and the agreement counts only where the account's address
   is confirmed (`users.email_confirmed_at`: made by an emailed link or by Google with an address Google verified, or
   given a password by an emailed reset link). An account whose address is not confirmed is told to confirm it
   (`PLAYER_INVITATION_CONFIRM_EMAIL`) and keeps the invitation.
3. **Adults only, as declared, outside a group.** An account that has not said whether it is 18 or over is asked on the
   invitation page, in place, before accepting (`PLAYER_INVITATION_AGE`); the answer is saved through the player's own
   preferences, as declared and never verified, and the invitation is kept for it. Somebody who has said they are under
   18 is still invited only by a fellow member of a community group both sides agreed to, never by email out of the
   blue, and is told so (`PLAYER_INVITATION_UNDER_18`: ask to join a group, whose members can then invite them). A child
   managed from a guardian's account is unchanged ([ADR 0022](0022-children-managed-from-an-adults-account.md)).
4. **Everything else gets the one answer.** Another address's link, one used, replaced, run out or withdrawn, and a
   block between the two get the same `404 PLAYER_INVITATION_INVALID` as before, so a link tells nobody but its
   recipient anything, and a block is never revealed. The three refusals above are given only to the account the
   invitation was sent to, about itself.
5. **One rule.** The friend's invitation (B175) follows the same rule; its own condition that the inviter be a declared
   adult and its acceptance at an unconfirmed address are gone.

## Consequences

- The inviter still sees nothing about who holds the address or whether they may be invited; the work done and the
  answer are the same whatever the address. Inviting by name (a suggested player, last week's players) is unchanged:
  the rules of ADR 0016 decide it.
- An account made before addresses were confirmed (before migration 0224) confirms it through *Forgot your password?*
  to accept; the page links there and comes back.
- Tested in `tests/player-invitations.test.ts` (*accepting an invitation sent to your own address*),
  `tests/game-pairs.test.ts`, `tests/community.test.ts` and `tests/components/player-invitation-page.test.tsx`.

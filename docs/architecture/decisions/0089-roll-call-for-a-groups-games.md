# ADR 0089: A group's games take a roll call: each member invited, answering in or out

- **Status:** current. The owner asked on 2026-11-21 for features that work together for a group that plays again and
  again: a booking leading to its game, the group asked each time, and each member saying whether they come this
  round. Migration `0353_roll_call.sql`. How it works is in
  [roll call for a group's games](../../features/matchmaking.md#roll-call-for-a-groups-games).
- **Context:** the pieces were built apart ([ADR 0016](0016-matchmaking-on-open-games.md)). A host could open a game on
  their booking, invite a group to it in one go, and make a weekly booking a weekly game that invited last week's
  players; an invited player could say yes or no. But nothing led from a booking to its game; a weekly game knew no
  group, so each week the host invited by hand and a member who missed a week dropped out of the next; and a no left
  no trace the host could see, so "can't come" and "not seen it yet" looked the same. Ordinary invitations also last
  48 hours and a game holds at most three outstanding a place, which suits strangers and cuts a group short.

## Decision

- **A game, or a weekly game, may be tied to one of the host's groups:** an active group the host is a member of.
  Its *roll call* is the ordinary invitation (lib/games.ts `invitePlayer`) to each member but the host, once a game,
  and every check of who may be invited stands: both sides agreed to the group, nobody across a block, adults-only
  games to declared adults, the game's own rules when they answer.
- **In is taking up the host's invitation** (a place if one is free, the waiting list if the game keeps one); **out is
  turning it down**, which stays on the host's roll call as an answer. Until the game starts, somebody who said out may
  say **in after all**, which is taking up the same invitation again and is refused as any join would be (leaving them
  out). In and out never book a court or move money other than a player's share to the venue.
- **A roll call's invitations stand until the game starts** and are neither held back by, nor counted toward, the
  daily limit or the game's outstanding invitations (they are marked, `open_game_players.roll_call`): an invitation
  holds no place and nobody waits on it, and a roll call goes once a game to a group of at most 60 people who each
  agreed to be in it with the host. Only a roll call's invitation may be changed from out to in after all.
- **A one-off game's roll call goes when it is opened; a weekly game's each date's goes once it is six days away**
  (`ROLL_CALL_DAYS`), after the week before, never all weeks at once. The scheduler sends those due, each once, claimed
  so two servers never both send one. The host can change or drop a weekly game's group; dates whose roll call went keep
  theirs.
- **A booking leads to its game:** the confirmation of a booking made signed in, and My Booking for one of the account's
  own courts, offer *Find players or invite your group*, which opens the games page with that booking chosen.
- **A group's name is for its members:** the roll call is shown to the host and to those it invited, never on a listed
  game.
- **Somebody who joins the group late is invited too** (added the same day, at the owner's request for less to do by
  hand): becoming a member invites them to each of the group's games whose roll call has gone and that are still to
  come, by the host while still in the group, through the same checks; whoever already answered keeps their answer.
- **The roll call can be posted where the group talks:** *Share on WhatsApp* gives the host a message with the game's
  own address, which opens it only for those it invited, to answer on their own card, and, for a public group, where to
  ask to join it. It is no new way into the game: a private game's ways in stay its host's invitations and links.

## Consequences

- Somebody in the WhatsApp group who is not a member of the group here cannot answer from the posted address until they
  are one: a public group's message says where to ask; a private group's organiser invites them by email.
- The invitation email is the ordinary one ("… invited you to a game"), saying whose roll call it is and that it stands
  until the game starts, not the 48 hours an ordinary invitation lasts.
- Six days suits a weekly game; a fortnightly booking is not a weekly game, so the question does not arise yet.
- Those who have not answered can be reminded by the host, once a game, by email through the outbox
  (`nudgeRollCall`, migration `0356_series_carry_on.sql`; added 2026-11-21 at the owner's request): the same
  invitation, nothing about who may answer changes. The posted WhatsApp message says how many are in and how many
  places are left, never who, since a group can hold minors.
- A weekly game carried on into the host's next weekly booking keeps its group, so each new date's roll call goes as
  before ([weekly games](../../features/matchmaking.md#weekly-games)).

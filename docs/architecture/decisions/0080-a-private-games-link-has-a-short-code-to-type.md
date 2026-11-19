# ADR 0080: A private game's link has a short code to type, and the code is the same way in as the link

- **Status:** current, decided 2026-11-19 from the owner's report that a private game could not be found or entered by typing a code. Migration
  `0349_game_link_codes.sql` adds `game_links.code_hash`. The rule for players is in
  [invitations, links and private games](../../features/matchmaking.md#invitations-links-and-private-games); the routes are in [the HTTP API](../http-api.md). Builds on
  [ADR 0016](0016-matchmaking-on-open-games.md) (private games are reached only through their host's invitations and links).
- **Context:** a host could share a private game only as a long link. People arranging a game by voice, on a group chat that mangles links, or from a court-side whiteboard asked
  for "a code to type". A private game must still never be listed, searched or guessed.

## Decision

- **One code per link.** Each link the host makes (`createGameLink`) also has an eight-character code, shown as `XXXX-XXXX`, from Crockford's base-32 alphabet (no I, L, O or
  U), drawn from the operating system's random source: 32⁸, about 1.1 × 10¹², codes. The code lasts, and is withdrawn, with its link; there is no separate code to manage.
- **Kept as a hash.** Only `sha256("code:" + code)` is stored, as only the link secret's hash is; the prefix keeps the two kinds of secret apart. The column is unique where set; a
  clash on making one is tried again with a new code.
- **Typed loosely, checked strictly.** Case, spaces and dashes do not matter, and O reads as 0, I and L as 1, so a code read aloud or copied by hand still works. Anything that is
  not eight characters of the alphabet afterwards is not looked up.
- **The same way in as the link.** `gameForViewer` and `askToJoin` accept the code where they accept the link secret: it shows the game and lets the holder ask. It is a way in,
  not the host's yes, exactly as a link is. *Find a game* has a "Join with a code" box that asks `GET /api/games/code` which game the code leads to and opens it with the code.
- **No guessing.** `GET /api/games/code` answers a game only for a live link (not withdrawn, not run out) to a game still open; every other case, malformed, wrong, withdrawn,
  expired or closed, gets the same `404 GAME_CODE_INVALID`. It is rate-limited per address (`gameCode`, ten tries in fifteen minutes), so guessing one of the codes in use is
  hopeless at that rate.
- **Not a search.** There is still no way to list or search private games. A code leads only to the game its host shared it for.

## Consequences

- Links made before migration 0349 have no code; the host makes a new link to get one (recorded in [known limitations](../../roadmap/known-limitations.md)).
- Like the link, a code is a bearer secret until withdrawn or run out: anyone it is passed on to can ask to join, and the host still decides.
- Tests: `tests/matchmaking.test.ts` (the code's form, the hash, loose typing, joining with it, withdrawal, expiry, a closed game, the route's one answer and its rate limit).

/**
 * The arithmetic of a booker's private list of who owes them (lib/share-lists.ts), shared by the server and the account
 * page. Pure: no database, nothing sent. A list is the booker's own note; nothing here is a payment, a debt the venue
 * holds or a record of the venue's (docs/features/payments-and-credit.md#who-owes-you-your-own-list).
 */

/** At most this many friends on one list, the booker not counted: as many as the largest game's share (lib/splits.ts `MAX_PARTS` is 30 ways). */
export const MOST_FRIENDS = 29;
/** A friend's name or nickname, as typed: no longer than this. */
export const NAME_MAX = 40;

/** One friend's line as the booker sees and edits it. */
export interface ShareLine {
  /** Absent for a line not saved yet. */
  id?: number;
  name: string;
  amount: number;
  /** Marked received by the booker: its name and amount are then fixed until the mark is undone. */
  received?: boolean;
}

/** Whole cents (sen), so sums never drift. */
function cents(amount: number): number {
  return Math.round(amount * 100);
}

/**
 * Each friend's equal share of `total` among `friends` friends and the booker: the total divided by everyone, rounded
 * down to the cent (the booker's own part takes the remainder, as *Split the cost* does). RM80 four ways: RM20 each.
 */
export function equalShare(total: number, friends: number): number {
  if (friends <= 0 || total <= 0) return 0;
  return Math.floor(cents(total) / (friends + 1)) / 100;
}

/**
 * *Split equally*: every line not marked received set to the equal share of `total`; a received line keeps its amount,
 * whatever it was (nothing received changes without the booker undoing it first).
 */
export function splitEqually<L extends ShareLine>(total: number, lines: L[]): L[] {
  const each = equalShare(total, lines.length);
  return lines.map((l) => (l.received ? l : { ...l, amount: each }));
}

/** What the lines come to: still to collect (not marked received), received, and the booker's own part of `total`. */
export function shareSums(total: number, lines: Pick<ShareLine, "amount" | "received">[]): { toCollect: number; received: number; yours: number } {
  let open = 0;
  let got = 0;
  for (const l of lines) {
    if (l.received) got += cents(l.amount);
    else open += cents(l.amount);
  }
  return { toCollect: open / 100, received: got / 100, yours: (cents(total) - open - got) / 100 };
}

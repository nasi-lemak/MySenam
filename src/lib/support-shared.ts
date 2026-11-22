/**
 * What a support case can be about, and where it stands (lib/support.ts): shared with the forms and the operator's queue,
 * which must not pull the database in.
 */
export const SUPPORT_TOPICS = ["booking", "payment", "account", "app", "other"] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

/** `open`: the operator's turn. `waiting`: answered, the person's turn. `closed`. */
export const SUPPORT_STATUSES = ["open", "waiting", "closed"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

/** The longest message a case may carry, and the shortest that says anything. */
export const MAX_SUPPORT_MESSAGE = 2000;
export const MIN_SUPPORT_MESSAGE = 10;
/** The longest reply or internal note the operator may write. */
export const MAX_SUPPORT_REPLY = 4000;

/** How a case is named to the person and on the queue: `S-` and its number. */
export function supportRef(id: number): string {
  return `S-${id}`;
}

/**
 * Where answers to a case's emails go (server only): MYSENAM_SUPPORT_EMAIL, when it is an address; else null, and replies
 * would go to the sender (MAIL_FROM), so the emails say to use the form again instead.
 */
export function supportEmail(): string | null {
  const v = process.env.MYSENAM_SUPPORT_EMAIL?.trim();
  return v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}

import type { AccountSummary } from "../../src/lib/account-summary";

/**
 * What `GET /api/my/summary` (lib/account-summary.ts) answers, for a component test of the account hub: a signed-in
 * account with these bookings and nothing else unless given.
 */
export function accountSummaryOf(bookings: unknown[], over: Omit<Partial<AccountSummary>, "user"> & { user?: Partial<AccountSummary["user"]> } = {}): AccountSummary {
  const { user, ...rest } = over;
  return {
    user: { id: 1, name: "Bala", email: "bala@x.my", phone: "0123000111", ...(user ?? {}) } as AccountSummary["user"],
    phone: null,
    gender: null,
    bookings: bookings as AccountSummary["bookings"],
    refunds: [],
    counterRefunds: [],
    hostable: [],
    money: { credit: [], perVenue: false, passes: 0, memberships: 0, receipts: 0 },
    family: { people: 0, toAnswer: 0 },
    agenda: [],
    ...rest,
  };
}

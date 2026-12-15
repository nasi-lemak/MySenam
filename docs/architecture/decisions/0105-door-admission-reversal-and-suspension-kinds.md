# ADR 0105: Staff reverse a door's admission the person could not go through, and a suspension's kind says what its doors do

- **Status:** current, decided 2026-12-15 (the owner's decisions D10 and D11 in the
  [PR integration review](../../audits/pr-integration-2026-12-15.md)); built in migrations
  0461 and 0462. How staff meet it is in
  [reversing a door's admission](../../features/venue-operations.md#reversing-a-doors-admission),
  [recent door events](../../features/venue-operations.md#recent-door-events) and
  [suspended venues](../../features/venue-operations.md#doors-and-turnstiles). Builds on
  [ADR 0090](0090-a-venues-door-asks-mysenam-who-may-enter.md) (a door asks MySenam who may
  enter) and [ADR 0063](0063-a-suspended-venue-tells-its-customers-sells-nothing-new-and-an-overdue-one-can-be-given-time.md)
  (a suspended venue sells nothing new).
- **Context:** a door asking with `record` admits the person on the record (an entry, a
  pass's entry spent, a day pass's day used, a travel visit counted) before they pass. When
  the door then did not open or its answer was lost, staff could only check the entry out,
  which gave nothing back (B178). Separately, every suspension was treated alike: an entry
  resource at a suspended venue refused everybody, while a booking's arrival at a door was
  let in, and nothing distinguished a hold for an unpaid invoice from keys that had leaked.

## Decision 1: a door's admission can be reversed, once, within 15 minutes

- **Who:** the venue's own desk and managers (`denyVenue`), from the door events list. The
  desk runs the door on a shift; every reversal is logged (`entry.reversed`) with who,
  when, the reason (a fixed list) and an optional note (required for *Something else*).
- **What:** only an entry a door made (`channel = 'device'`), within
  `REVERSAL_WINDOW_MINUTES` (15) of its admission. A booking's arrival at a door spends
  nothing, and desk or self check-in entries are checked out as before.
- **What comes back:** exactly what this admission spent, read from the records: a pass's
  entry (a `+1` ledger line with the entry's id, only where this entry's lines are still
  negative), a day pass's day where its `day_used_on` is this admission's local day, or a
  travel visit's day where no other unreversed travel entry that day at the host's business
  counts it. The entry is closed as `out_reason = 'reversed'` and stops counting everywhere
  entries are counted.
- **Refused** where evidence says the person went in or used it: a door's exit for them
  after the admission (`ENTRY_REVERSE_EXITED`), a door letting them through again, or
  another entry for them at the venue since (`ENTRY_REVERSE_USED_AFTER`).
- **Once and safely:** the entry's row is locked (`FOR UPDATE`) in a serializable
  transaction, then the pass's or the travel visits' lock; `entry_reversals.entry_id` is
  unique, so a repeat or a concurrent second reversal answers the first (`already`) and
  gives nothing back again.
- **What it is not:** a reversal is staff's word that the person did not pass, not proof;
  a lost answer is not proof nobody entered; and nothing here touches emergency egress,
  which is always the venue's hardware.

## Decision 2: the door events list for the desk

The venue's door answers (`entry_device_events`) and reversals, newest first, filtered
by kind, door and time, paged, with the person as first name and initial and a booking by
its code; never a credential, phone number or email. Kinds the data does not hold
(a confirmed passage, *outcome unknown*, a gateway's communication failure, equipment
feedback) are not shown and are recorded as a limitation (B191) rather than inferred.

## Decision 3: three kinds of suspension

- **Commercial** (a hold for an unpaid invoice, `suspended_by = 'payment'`) and
  **administrative** (the owner's, the default; every owner suspension recorded before
  migration 0462 reads so): what customers already hold keeps admitting at the door, the
  self check-in and the desk; nothing new is sold (the desk's walk-in entry is refused with
  `NBK_SUSPENDED_NO_SALE`, as counter sales and write keys already were).
- **Security** (the owner's explicit choice, `suspension_kind = 'security'` on the venue
  or its business): nobody is let in by a door (reason `suspended`), the self check-in or
  the desk (`VENUE_SECURITY_SUSPENDED`). Exits still close entries. Revoking a key or
  decommissioning a gateway ([ADR 0106](0106-gateway-scoped-credentials.md)) stops that
  credential alone, at once.
- Lifting a suspension clears its kind and the doors return. The go-live banner and the
  door events list say which kind holds.

## Consequences

- B178 is fixed. The suspension notice customers are emailed (ADR 0063) says what the
  kind does: under a commercial or administrative suspension what they hold still lets them
  in and only stored credit waits; under a security one nobody is let in at the doors or
  desk. A suspension made security after its customers were told is told again, once
  (migration 0515; B192, fixed).
- Occupancy reads, webhooks and the heartbeat behave as before under every kind.

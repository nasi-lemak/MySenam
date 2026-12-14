# Fresh date polling after a disruption

Stacked on same-link recovery. An authenticated organiser may explicitly start a new poll of two or three unique future dates after the linked booking is cancelled or removed. The previous standing-booking and storefront checks apply. A transaction locks the plan, archives only aggregate vote totals and dates, clears active ballots and old proposal/link fields, and increments the recovery and poll revisions. The original shared URL, choices and expiry remain unchanged. Friends must vote again; stale clients cannot vote or close the new poll. Older revision-zero clients remain compatible only before recovery. No new booking, payment, refund, invitation or message is made automatically.

Archives cascade on expiry or owner deletion; prior voter identifiers are deleted when a new round starts. Archives are not currently displayed. Imported calendar entries do not automatically update. A fresh poll is offered directly after a linked booking is disrupted, not after a replacement has already been started.

Verification: regression assertions in group-plans.test.ts; runtime checks still required.

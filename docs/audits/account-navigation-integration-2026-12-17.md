# Account and booking navigation: combined review candidate

This branch consolidates drafts #104–#112 into one candidate based on preview-stack cb3d8dcdea812ee9dc136c9acbf8dfdc77d76b1a. Do not merge the individual drafts in addition to this candidate. They are retained for reference until review.

## Integration decisions

- Personal overview is the default Account view; legacy fragments select their respective sections. Coming up mounts on first selection and remains mounted after visiting.
- My Booking renders owned bookings first, with history expansion state retained, entry pass, restricted family sessions, waitlist and make-ups. No routine panel or Account banner. Use one AccountBooking list state and refresh function for series cancellation and make-up redemption.
- Play owns personal plan navigation; Account retains a quiet shortcut. Home owns proactive routine recommendations. Saved venues retains compact favourites and private access.
- My Booking owns the main route for booking details; Account retains folded fallback actions, urgent payment and moved-lesson notices, history, and refund information.
- Preserve server authorization, existing financial rules and URLs; no migrations.

## Tests and review gaps

The candidate combines the changed/new tests from the drafts (overlapping tests consolidated) and updates known conflicting q8a-customer-flows assertions for the new default and folded actions. Existing individual PR descriptions record original test coverage and uncertainties. No commands were run: npm run verify -- fast, npm run docs:check, typecheck, unit/integration and browser/UAT all unverified. Other component tests/UAT that navigate bare Account or query folded controls may require updates. Check signed-out and other-guardian access, fragment restoration, series cancellation and refunds, make-up redemption, waitlist expiry, saved venues retry, private ledger refresh, very large history and all four languages. The initial server account summary still reads bookings and agenda, and visited views can remain mounted. No deployment or merge.

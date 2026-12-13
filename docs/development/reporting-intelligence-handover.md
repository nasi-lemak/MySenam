# Reporting & venue intelligence — implementation handover

## Release status

Draft PR #1, branch `chatgpt/venue-reporting-intelligence`, originally based on `1fbc78599ae34332b8b48b0f0dcb3cbf421b690a`. Source-level implementation in phases 1–12; not release-certified. Do not merge or deploy solely because code was committed. No automatic financial actions, messaging, migrations, new packages, separate analytics infrastructure, or paid CI runs were introduced. Preserve the approved brand palette, existing product decisions, and all tenant/role boundaries.

## What changed

| Workstream | Main files / behaviour |
| --- | --- |
| Chart integrity | ReportsTab, OccupancyTab, report-visuals; independent booked and collected series, signed zero baseline, partial months, heatmap details |
| Customers | customer-report, customer-retention, CustomerReportPanel, CustomerRetentionPanel; within-period repeat bookings, equal-length completed-period overlap and mature next-month cohorts |
| Capacity | activity-report-math, programme-report, ActivityReportPanel; deduplicated floor hours, shared place-hours, weighted hour utilisation, class places and lesson duration |
| Demand | demand-report, DemandReportPanel; standing promotion uses, recorded discounts, queue states and expiry investigation |
| Opportunities | VenueOpportunities, operational-opportunities, OperationalReview; evidence thresholds, scenario calculator, permitted review links and local snooze |
| Competition and attendance | competition-report, CompetitionAttendancePanel; whole-event results, entry records, check-in evidence and register marks |
| Exports | management-report, management-report-csv, ManagementPrint, existing export routes; aggregate CSV with scope/definitions and print headline summary |
| Layout | ReportDisclosure, ReportsTab, AllBranchesReport; overview plus focused expandable sections, no approved brand colour change |

## Required verification, in order

1. Fetch the latest draft branch and compare it with the current base. Reconcile concurrent base changes without discarding unrelated work.
2. Install using the repository's lockfile and documented development setup. Run `npm run typecheck`, then lint/build and the existing verification scripts. Treat TypeScript, SQL and any failing assertions as blockers, not as tests to delete or loosen.
3. Run all reporting, financial reconciliation, role, export, venue-switch, accounting, competition, attendance, classes and pass regression tests. In particular, run tests added by this branch and the existing reports tests against both the normal test DB and the release PostgreSQL profile. Exercise empty venues, custom sports, linked courts, overnight times, partial months, future dates, currencies and large ranges.
4. Check all new SQL against the actual fully migrated schema and PGlite/PostgreSQL. Verify class sport and enrolment semantics, attendance marks after moves/cancellations, current statuses, test data exclusions, expiry filters, cross-branch promo scopes, first-known phone keys and booking balance reconciliation. Ensure COUNT/SUM casts map to numbers, and no unbounded per-customer queries. Review indexes and EXPLAIN plans on representative data.
5. Check the real rendered staging or isolated local UI on mobile and desktop, including keyboard focus and screen reader labels, closed sections, viewport overflow, localised dates and prices, zero versus unavailable, chart signs/labels, long venue names, loading and errors. Check Xero callback routing and native disclosure state; inspect multi-branch totals and print-to-PDF pagination/isolation. Use only synthetic data and test accounts.
6. Confirm review links land on the correct venue/date/filter and retain existing permissions, including the promotion draft, pricing, waitlists, unpaid bookings, passes, memberships and competitions. Check staff switching, stale responses, direct API access with a different tenant, and exports. Verify no customer names or phone numbers in aggregate CSV; do not weaken audit logs or existing protections.
7. Run the repo's documented release profile `node scripts/verify.mjs release --pg docker` on an appropriate development VM; record the actual exit status, DB backend, test counts and failures. Do not trigger manual-only GitHub Actions without the owner's approval. Do not certify release before checks pass.

## Known limits and remaining original-brief gaps

- Only the source-level review and limited standalone calculations have been verified. Full application compilation, actual SQL execution, full Vitest, browser/print accessibility, and performance benchmarks remain unverified.
- Opportunities use deterministic thresholds, not validated causal effects or guaranteed forecasts. Re-evaluate thresholds with pilot data; the snooze is browser-local, venue/period-specific, not shared across accounts. No automatic pricing or outbound contact.
- Retention counts reflect first-known retained booking records, not identity resolution, actual attendance or permanent churn. The six-month cohort trend is next-calendar-month return only, not a full retention matrix.
- Promotion redemptions released by cancellations are unavailable in current storage. Attribution is descriptive; no incremental lift or campaign ROI is established. Queue statuses are current retained records, may contain setup activity and do not prove lost sales.
- Competition reports describe whole events starting in the selected window; entries are singles/pair/team records, not unique people. Recorded results and administrative outcomes are distinct. Check-ins are booking-level arrival evidence; register marks are declarations, not verified headcounts. Unknown data stays unknown.
- Management CSV provides detailed aggregate rows, but not a full chart pack or statutory financial statement. Print is a headline summary; actual pagination needs verification.
- Progressive disclosure retains child components, so it reduces visual complexity, not network traffic. Revisit loading cost, role-specific defaults, focus, responsive layout and actual rendering before expanding scope.
- Remaining optional depth: richer per-event and attendance drill-down, promotion evaluation only where trustworthy baseline/attribution data exists, longer-horizon cohort comparisons, more opportunity categories/action links, organisation-wide dismissal if explicitly approved, and full printable charts if users need them. Avoid unrelated redesign, duplicated features, unnecessary ML/AI dependency or auto-actions.

## Review instructions

Review independently; do not blindly accept the branch or rewrite working code. Fix correctness and security blockers first, then improve visual quality with actual rendered evidence. Preserve existing workflows and approved decisions. Compare against the original comprehensive data-visualisation specification and identify anything still missing. Report exactly what was tested, results and remaining limitations. Leave the PR draft until the owner authorises merge and release.

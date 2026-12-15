# Post-integration refinement, December 2026

The owner's brief of 15 December 2026, *Post-Integration Refinement, Owner
Decisions and Exceptional Product Experience*, given after the
[integration of the draft pull requests](pr-integration-2026-12-15.md). This
file is the round's tracker: another session resumes from it.

## Where it stands

| | |
| --- | --- |
| Baseline | Release `3cafbeb` (verified `52e3308` plus its record), kept as the branch `claude/baseline-3cafbeb`; its build is published and deployed to staging by the owner |
| Branch | `claude/refinement-dec2026`, from `a58eaa8` (the baseline plus the integration tracker's update) |
| State | Staging walked with the persona accounts; workstreams A to L assigned (below) |
| Next action | Merge each workstream as it finishes, then the adversarial review, the full release check and the report |

The verification words are those of the [integration tracker](pr-integration-2026-12-15.md#what-each-verification-word-means-here):
implemented, reviewed, tests passed, browser verified, staging verified,
provider verified, hardware commissioned, approved, production ready.

## Owner decisions

The owner's direction of 15 December 2026 replaces the defaults the
integration took meanwhile. *As built* means the integration already does it,
and only its documents change to say it is decided.

| # | Direction | Work | Status |
| --- | --- | --- | --- |
| D1 | Explicit friend consent, with the existing safeguarding | As built (B175) | Decided; documents updated |
| D2 | Refuse conflicted same-account challenges and forfeits | As built (B156) | Decided; documents updated |
| D3 | Newly opened hours stay closed during an existing outage | As built (B160) | Decided; documents updated |
| D4 | Staff phone numbers out of request addresses | As built (B153) | Decided; documents updated |
| D5 | Direct pairing through the unified open-game architecture | Workstream F; ADR 0016 amended | In progress |
| D6 | Unused court-hours; better demand privacy, thresholds and redemption | Workstream H | In progress |
| D7 | Conservative offline default; optional commissioned on-only lighting schedule | Workstream B | In progress |
| D8 | Payment-share publishing with disclosure of what link holders see | Workstream G | In progress |
| D9 | Plans last to the day after their last date, with retention rules | Workstream G | In progress |
| D10 | Staff-assisted reversal of a failed physical admission | Workstream A | In progress |
| D11 | Commercial suspension apart from security revocation | Workstream A | In progress |
| D12 | Least-privilege, gateway-specific credentials | Workstream A (server) and B (gateway) | In progress |
| D13 | Seven days' notice for changed renewal benefits, legal check open | Workstream K | In progress |
| D14 | Stronger guest authorisation kept; better secure recovery | Workstream D | In progress |
| D15 | Corrected promo-name migration, with auditable reconciliation | Workstream K | In progress |
| D16 | Reporting definitions, capacity accounting, financial clarity | Workstream C | In progress |
| D17 | Light mode only; no dark theme | As built | Decided; documents updated |
| D18 | Schedule labels fixed, court and time context kept | Workstream I | In progress |
| D19 | Guardian access to a child's counter booking, S38 kept | Workstream D | In progress |

## Workstreams

Each workstream works in its own worktree and branch, runs its own tests and
documents, and is merged into the refinement branch; numbers for migrations
and limitations come from the ranges below so that merges do not collide, and
are made contiguous at merge.

| | Area (brief section) | Migrations | Limitations |
| --- | --- | --- | --- |
| A | Admission reversal, door events, suspension kinds, gateway credentials on the server (§10, §11, §12, §20) | 0461–0469 | B191–B194, S49–S50 |
| B | Edge: offline on-only schedule and restart persistence, slow read-back, interrupted updates, matrix, energy (§19, §21–§24) | — | B195–B198 |
| C | Reporting definitions and answer-first sections (§15, §16) | 0470–0474 | B199–B202 |
| D | Guest recovery and guardian access to children's bookings, B190 (§13) | 0475–0479 | B203–B205, S51–S52 |
| E | First-time counter promotions by a six-digit code and QR, B162 (§4) | 0480–0484 | B206–B208, S53–S54 |
| F | Matchmaking through open games, and alternatives when nothing matches (§5, §6) | 0485–0494 | B209–B212, S55–S56 |
| G | Group plans' next action, verified voting, payment share, retention (§7, §8, D8, D9) | 0495–0499 | B213–B215, S57 |
| H | Fill My Empty Courts by unused court-hours, and its privacy review (§9) | 0500–0504 | B216–B218, S58–S59 |
| I | Accessibility: scrolling container, schedule labels, staff contrast (§17) | — | B219–B220 |
| J | The OpenStreetMap tile warning and map configuration (§3) | — | B221–B222, S60 |
| K | Renewal notice and migration 0413's reconciliation (§14) | 0505–0509 | B223–B224 |
| L | Translation dictionaries by page (§18), after the others merge | — | B225–B226 |

Then: the demonstration (§25), the rendered review of the customer journey
(§26), the classification of every open limitation (§27), the adversarial
review (§28), performance and cost (§29), the full release check (§30) and the
staging and pilot checklist (§31).

## Staging walk of build `3cafbeb`

Walked on 15 December 2026 at `https://staging.mysenam.com` with the persona
accounts, in Chromium, by a script; results below as they come.

## Real-service checks

| Date | Check | Result |
| --- | --- | --- |
| 15 Dec 2026 | `node scripts/verify-integrations.mjs all`, without `--send` | Email partial: DMARC (`p=none`) and SPF for mysenam.com read; SPF names only Proton Mail, so SES mail passes DMARC by DKIM alone, and the key here may not read the SES account or identity to confirm DKIM. Stripe, Billplz, WhatsApp (no phone number id), SMS and off-site storage blocked: their test credentials are not in the environment |

## Findings

Collected as the workstreams report.

## Tests executed

| Date | Commit | What | Result |
| --- | --- | --- | --- |

## Decisions still for the owner

None yet beyond the register above.

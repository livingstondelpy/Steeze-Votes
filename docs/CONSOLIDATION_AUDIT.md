# SteezeVotes — Current Cross-Interface Audit

**Reviewed:** 30 December 2026  
**Target branch:** `main`  
**Production site:** https://steezevotes.vercel.app

This document replaces earlier consolidation snapshots that described a different branch, no live contests, disabled free-vote OTP, and undeployed Google functions. Those statements are historical and must not be used as the current system inventory.

## Current operating settings

| Setting | Live value |
|---|---:|
| Platform live | Yes |
| Default commission | 10% |
| Active/pending-review contest cap | 4 |
| Dispute-review window | 48 hours |
| Organizer payout requests | Disabled |
| Successful transaction records | 6 |
| Payout requests | 0 |

Live data snapshot: 3 contests, 6 organizer records, 6 successful transaction records, and no payout requests. Do not describe those records as a completed end-to-end payment test. No real payout transfer was initiated during this audit.

## Corrections implemented on main

- Added a shared frontend contest-lifecycle helper for open, upcoming, paused, closed and unavailable voting states. Public, organizer and admin surfaces now use the effective voting state rather than relying only on the stored status.
- Enforced the scheduled end instant consistently for free-vote OTP and paid checkout initialization. Voting is blocked when `now >= end_date`.
- Corrected public-results visibility persistence so `show_public_results` updates reach Supabase independently of public listing.
- Aligned platform-setting reads through an explicit allowlist for non-secret controls. Public and organizer interfaces can read the active cap and payout-availability flag without exposing unrestricted platform settings.
- Aligned the frontend active-contest cap fallback with the database default of four. Admin cap changes synchronize the global settings and organizer-level limits.
- Added an Admin-controlled payout-request availability toggle. The organizer interface, request Edge Function, and payout authorization path respect the disabled setting. The live value remains false.
- Removed dispute-panel actions that misleadingly marked escrow as settled or represented a contest suspension as a payout-only action.
- Updated the Paystack transfer webhook and reconciliation function to synchronize the contest payout status and `escrow_released` flag only from verified final transfer outcomes: success marks paid/released; failure or reversal leaves the payout held and escrow unreleased.
- Replaced the hard-coded 10%/90% organizer terms and automatic-after-48-hours payout promise with configurable commission and review/authorization language.
- Historical organizer-share reports now use recorded transaction splits rather than applying the current commission rate retroactively.
- Kept the existing 1.95%/GHS 0.20-minimum fee calculation aligned between the current live checkout and the Paystack initialization/verification functions. A more precise gross-up formula is deferred until the frontend can be deployed together with both server functions; Vercel's daily deployment quota currently blocks that coordinated rollout.
- Fixed organizer logout to terminate the Supabase session before clearing the local organizer state.
- Tightened contestant management: organizers cannot add contestants after a contest goes live, and contestants with recorded votes cannot be deleted through authenticated UI actions.
- Added regression tests for shared lifecycle states, public-results persistence, payout availability, terms alignment, fee calculation, nominee integrity, organizer logout, and zero-commission handling.

## Active server-side payment and identity controls

The current Supabase project has active Edge Functions for Paystack initialization and verification, payout requests and authorization, transfer webhooks and reconciliation, free-vote OTP, and Google organizer flows. The critical Paystack functions are versioned in Supabase and tracked in the repository.

Payout transfers remain protected by provider confirmation, idempotency, amount/currency validation, audit/freeze checks, and reconciliation. Enabling payout requests does not initiate a transfer. No live transfer or live charge was initiated during this review.

## Remaining release gates

1. GitHub Actions run #534 passed for code commit `dc6f589619acaea5ce08959d3d24cc5bf828df7b`; the later commit is documentation-only. Vercel rejected the deployment request for an earlier main commit because the team exceeded its 100-deployments-per-day API limit and returned a 24-hour retry window. Main now contains later code commits that still need a coordinated production deployment after the quota resets. The latest confirmed production deployment is commit `e7f6fae0da161689b5e8a1d88d903804a9d12584`, which owns the `steezevotes.vercel.app` alias. It includes the ballot-level voting-state fix, but later Home/Contests/Organizer/Admin UI changes are not confirmed live. Do not describe the current main head as live until it is deployed and checked.
2. Complete a controlled paid-voting test with confirmed Paystack test credentials, covering checkout amount, fee cover, successful verification, duplicate references, late webhooks, and failed/reversed events. Do not use a real charge without owner approval.
3. Test free-vote SMS OTP end to end, including rate limits, invalid/expired OTPs, duplicate phone numbers, and scheduled contest boundaries.
4. Test the complete Google/Clerk organizer signup, approval, login, logout, and session-restoration journey using non-production test accounts.
5. Exercise admin approval, rejection, pause/resume, freeze/unfreeze, results visibility, active-cap changes, payout enable/disable, and payout authorization on mobile and desktop.
6. Confirm Vercel production monitoring credentials and validate the monitoring panel.
7. Keep `paystack_payouts_enabled = false` until payout test cases and operational sign-off pass. Never certify production readiness from a frontend build alone.
8. Keep the application-level breached-password screening workaround in place. Supabase native leaked-password protection remains a separate Auth configuration capability and is not replaced by the application workaround.

## Verification standard

Report a feature as **implemented**, **deployed**, or **end-to-end tested** according to evidence for that specific state. Do not treat these labels as interchangeable.

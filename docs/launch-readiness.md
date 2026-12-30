# SteezeVotes — Launch Readiness Tracker

**Last reviewed:** 30 December 2026  
**Primary branch:** `main`  
**Production URL:** https://steezevotes.vercel.app

## Current status

**Not yet fully launch-verified.** GitHub Actions run #534 passed for code commit `dc6f589619acaea5ce08959d3d24cc5bf828df7b`; the later commit is documentation-only. Vercel rejected a deployment attempt because the team exceeded its 100-deployments-per-day API limit, with a 24-hour retry window. The latest confirmed production deployment is commit `e7f6fae0da161689b5e8a1d88d903804a9d12584`, which owns the `steezevotes.vercel.app` alias. It includes the ballot-level voting-state fix, but later Home/Contests/Organizer/Admin UI changes are not confirmed live. Main contains newer frontend changes that are built but not confirmed live.

## Current settings and data

- Platform live: enabled.
- Default platform commission: 10%; the value is configurable.
- Active/pending-review contest limit: 4.
- Dispute-review window: 48 hours.
- Organizer payout requests: disabled.
- Live database snapshot: 3 contests, 6 organizer records, 6 successful transaction records, 0 payout requests.

These records are operational data, not evidence that all end-to-end payment flows have passed. No live charge or payout transfer was initiated during the audit.

## Completed in the current consistency pass

- Shared public/organizer/admin voting-state logic for scheduled start/end, pauses, freezes and audit locks.
- Server-side free and paid voting cutoff aligned to the scheduled end instant.
- Separate persistence for public listing and public-results visibility.
- Safe public read policy for non-secret platform settings.
- Active-contest cap fallback and Admin-to-organizer cap synchronization.
- Admin-controlled payout request switch respected by Organizer Studio and the server request function.
- Removal of misleading escrow-settlement and payout-suspension actions.
- Configurable commission language and historical reports based on recorded transaction splits.
- Shared Paystack fee-cover formula across checkout and server verification.
- Organizer logout terminates the Supabase session.
- Contestant addition/deletion controls aligned with organizer terms and database integrity.
- Automated regression coverage for the consistency controls.

## Release gates still open

| Area | Required evidence |
|---|---|
| Latest code deployment | GitHub Actions run #534 passed for the latest code-bearing commit; deploying current main is blocked by Vercel's daily deployment API quota. The current live deployment is older. |
| Paystack checkout | Confirm test mode/credentials, exact expected amount and fee, verification, duplicate handling, late webhook and failure/reversal behavior |
| Payouts | Test authorization and reconciliation in a safe provider-supported setup; keep payout requests disabled until approved |
| Free voting | Real SMS OTP send/verify, expiry, replay protection, rate limits and contest schedule enforcement |
| Organizer authentication | Google/Clerk signup, approval gating, login/logout, invite completion and session restoration |
| Admin workflows | Contest approval/rejection, visibility, pause/resume, freeze/unfreeze, cap changes, audit and payout controls |
| Monitoring | Configure and validate Vercel server-side monitoring credentials |
| Password protection | Keep application-level breached-password screening; native Supabase leaked-password protection remains a separate configuration item |

## Operational safeguards

- Do not run real charges or transfers as a smoke test without explicit owner approval.
- Do not enable organizer payout requests merely because the UI or build is ready.
- Preserve Paystack idempotency, amount/currency validation, webhook signature verification, payout reconciliation, and admin freeze/audit checks.
- A payout is paid only after a verified Paystack transfer-success event; request creation and transfer initiation are not payout completion.
- The 48-hour dispute period is a review window, not a promise of automatic payout at expiry.
- Keep public listing and public-results visibility separate.
- Keep historical financial reporting based on the amounts recorded for each transaction or payout request.

## Definition of done

A workflow is complete only when the interface action, backend enforcement, database state, external provider behavior, and regression tests agree. Record the exact commit, deployment, and evidence for each end-to-end test.

# SteezeVotes — Launch Readiness Tracker

**Last reviewed:** 30 December 2026  
**Primary branch:** `main`  
**Production URL:** https://steezevotes.vercel.app  
**Verified runtime commit:** `6802e20d7c93e269aa5f74d6bf46191e46bb4967`  
**Build and regression evidence:** [GitHub Actions run #565](https://github.com/livingstondelpy/Steeze-Votes/actions/runs/52671954454) — 122/122 tests passed; production build succeeded.

## Current status

**Core settings and schedule consistency fixes are implemented and deployed. Full launch verification remains open** because Paystack test-mode, BMS/mNotify OTP, organizer-auth and mobile/desktop Admin flows still require provider-backed end-to-end checks.

The code-bearing commit `6802e20` reached a READY Vercel production-target deployment (`dpl_32ejnhbqhx4xLL887mqoh4Nbd6cH)); the `steezevotes.vercel.app` alias was confirmed on that deployment. Later documentation-only commits do not change the runtime bundle. Supabase paid-vote verification is ACTIVE at v24 and enforces the updated end-exclusive schedule boundary.

## Confirmed live settings and data

- Platform live: enabled.
- Maintenance mode: off.
- Default platform commission: 10%; configurable from Admin.
- Active/pending contest cap: 4; all 6 organizer records currently have `active_contest_limit=4`.
- Dispute-review window: 48 hours.
- Organizer payout requests: disabled.
- Database snapshot: 3 contests, 6 organizer records, 6 successful transaction rows, 0 payout requests.
- No real Paystack charge or payout transfer was initiated in this review.

## Completed consistency corrections

- **Atomic Admin settings:** A restricted `admin_update_platform_settings(jsonb)` database function validates and writes allowed settings in one transaction; cap keys and all organizer-level limits are updated atomically.
- **Save failure handling:** Local Admin settings are only updated after the RPC returns successfully.
- **Public results:** Public listing and result visibility persist independently.
- **Commission splits:** New verified transactions use the current configured commission rate; recorded transaction splits remain the basis for historical reporting and payout calculations.
- **Dispute messaging and enforcement:** The database uses the configured dispute window with a 48-hour fallback; authorization respects the stored hold/deadline. Expiry does not promise an automatic transfer.
- **Voting cutoff:** Public, organizer, Admin, free OTP, paid initialization and payment verification align around schedule, freezes and audit locks. The scheduled end instant is exclusive.
- **Payout guard:** Payout availability is false and server-enforced; no transfer has been initiated.
- **Data integrity/authentication:** Database nominee protections prevent adding contestants after launch and deleting vote-bearing contestants; organizer logout terminates the Supabase session.
- **Audit and payout state:** Admin actions are audited; Paystack transfer webhook and reconciliation synchronize contest payout/escrow status based on verified final outcomes.
- **Regression coverage:** Run #565 passed 122 tests, covering atomic settings, failed saves, changed commission, payout-disabled guards, freeze/schedule rules, nominee protections, audit logging and payout reconciliation.

## Remaining release gates

| Area | Required evidence before launch sign-off |
|---|---|
| Paystack checkout | Use confirmed test credentials; verify fee/total, successful payment, duplicate reference, late webhook, failure and reversal behaviour |
| Payouts | Test authorization/reconciliation in a provider-supported safe environment; keep requests disabled until approved |
| Free voting | BMS/mNotify OTP send, expiry, replay prevention, rate limits, duplicate phone and schedule cutoff |
| Organizer authentication | Google/Clerk signup, approval gating, invite completion, login/logout and session restoration |
| Cross-interface actions | Test Admin approval/rejection, results visibility, pause/resume, freeze/unfreeze, audit lock, cap update, failed save and denied action on mobile and desktop |
| Monitoring | Confirm Vercel monitoring credentials and validate alerting |
| Password protection | Retain application-level breached-password screening; Supabase native leaked-password protection remains a separate setting |

## Operational safeguards

- Do not run real charges or transfers as a smoke test without explicit owner approval.
- Keep `paystack_payouts_enabled=false` until payout test cases and operational sign-off pass.
- Preserve Paystack idempotency, amount/currency validation, webhook signature verification, payout reconciliation and Admin freeze/audit checks.
- A payout is paid only after a verified Paystack transfer-success event. Request creation and transfer initiation do not mean payout completion.
- The 48-hour dispute period is a review window, not a promise of automatic payout at expiry.
- Keep public listing separate from public-results visibility.
- Use recorded transaction splits for historical financial reporting; never retroactively apply the current commission rate to old transactions.
- Paid-vote checkout applies a SteezeVotes service charge of 3% of the votes subtotal, rounded to the nearest pesewa, with a GHS 0.30 minimum. This is distinct from Paystack's published 1.95% Ghana processing rate; the service charge is intended to cover the provider fee and leave a margin. Validate actual provider fees in Paystack test mode before launch.

## Definition of done

A workflow is complete only when the interface action, server enforcement, database state, provider response and regression tests agree. Record the exact code revision, production deployment and evidence for end-to-end verification.

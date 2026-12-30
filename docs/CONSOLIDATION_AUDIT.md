# SteezeVotes — Current Cross-Interface Audit

**Reviewed:** 30 December 2026  
**Target branch:** `main`  
**Production site:** https://steezevotes.vercel.app  
**Verified runtime code:** `6802e20d7c93e269aa5f74d6bf46191e46bb4967`  
**CI evidence:** [Run #565](https://github.com/livingstondelpy/Steeze-Votes/actions/runs/52671954454) — 122 tests passed, 0 failed; production build succeeded.

This audit distinguishes source implementation, database deployment, production deployment, and end-to-end provider testing. A feature is not considered end-to-end verified solely because its source test passes.

## Current production and database snapshot

| Setting or control | Confirmed value |
|---|---:|
| Platform live | Yes |
| Maintenance mode | Off |
| Default platform commission | 10% |
| Global active/pending contest cap | 4 |
| Dispute-review window | 48 hours |
| Organizer payout requests | Disabled |
| Organizer records | 6 |
| Organizer cap values | All 6 set to 4 |
| Contests | 3 |
| Successful transaction rows | 6 |
| Payout requests | 0 |

The code-bearing commit `6802e20` has a READY Vercel production-target deployment, `dpl_32ejnhbqhx4xLL887mqoh4Nbd6cH`, and the `steezevotes.vercel.app` alias was confirmed on that deployment. The Supabase `verify-paystack-vote` Edge Function is ACTIVE at v24 with the existing `verify_jwt=false` setting. No live Paystack charge or payout transfer was initiated.

## Shared settings and rules

- **Atomic active-contest cap:** Admin settings now call the Admin-only `admin_update_platform_settings(jsonb)` RPC. Commission, cap, payout availability, and maintenance updates use one transaction per save. When the cap changes, both global cap keys and organizer-level `active_contest_limit` values commit together. Database validation rejects invalid values, unknown keys, and non-Admin callers.
- **Failed-save consistency:** The UI only updates local system settings after the database RPC succeeds. A failed RPC leaves displayed local settings unchanged and presents an error.
- **Results visibility:** Public listing and public-results visibility remain separate settings. Approve & Publish updates listing status without overriding results visibility.
- **Commission:** Verified new paid-vote crediting reads the current `default_commission_rate`, records the platform and organizer split on the transaction, and payout calculation uses those recorded splits. Changing the rate does not retroactively recalculate prior transactions. Zero commission remains valid.
- **Processor fee:** The current formula remains 1.95% with a GHS 0.20 minimum and is kept aligned across checkout, initialization and verification. A more precise gross-up fee formula is not implemented and must not be represented as completed.
- **Dispute window:** The database trigger reads `dispute_window_hours` and has a 48-hour fallback; existing hold/deadline values are never shortened. The payout authorization function checks the stored hold/deadline. The 48-hour period is a review window, not a guarantee of automatic payout.
- **Payout controls:** `paystack_payouts_enabled=false` is enforced by the organizer interface and server-side request/authorization functions. Disabled payout requests do not initiate a transfer.
- **Voting schedule:** Public, Organizer Studio, Admin, paid initialization and free-vote OTP use the same effective lifecycle rules for schedules, pauses, admin freezes and audit locks. The scheduled end instant is exclusive: new voting is blocked at `now >= end_date`, and a payment timestamp at or after the end instant is not automatically credited.

## Data integrity and authentication

- Organizers cannot add contestants after a contest goes live.
- Contestants with recorded votes cannot be deleted through authenticated UI actions.
- Database nominee guards remain the final authority even where a stale client UI is present.
- Organizer logout signs out from Supabase before local organizer state is cleared.
- Paystack transfer webhook/reconciliation updates contest payout status and escrow release only from verified final transfer outcomes.
- Admin actions are recorded with the authenticated actor; audit-log failure is surfaced as a warning so operators do not repeat a state-changing action blindly.
- Maintenance mode is enforced server-side for new paid checkout and free-vote OTP requests.

## Regression coverage added or confirmed

Run #565 passed 122/122 tests and the production build. Tests include:
- Atomic Admin settings RPC, Admin authorization and cap synchronization.
- Failed settings save does not optimistically modify local state.
- Current commission applies to new transaction splits while prior recorded splits stay intact.
- Public-results visibility remains separate from public listing.
- Scheduled start/end boundaries, including a payment timestamp exactly at the end instant.
- Shared interface lifecycle and frozen/audit-locked voting.
- Payout-disabled guards for organizer requests and Admin authorization.
- Dispute-window setting, fallback and authorization checks.
- Nominee protections, organizer logout, payout webhook/reconciliation consistency, maintenance enforcement and Admin audit logging.

These are automated regression/contract tests. They do not replace real mobile/desktop workflow testing or provider-backed end-to-end payment and SMS testing.

## Active server-side safeguards

The Supabase project has active Paystack initialization, payment verification, payout request/authorization, transfer webhook/reconciliation, and free-vote OTP functions. The verification function is v24. Previously confirmed payout request and authorization functions are v11 and v12 respectively. The current payout request flag remains disabled.

Provider safeguards include payment reference/amount/currency validation, webhook signature verification, idempotency, contest freeze/audit-lock checks, and payout reconciliation. Enabling payout requests is a separate control and does not itself execute a transfer.

## Remaining release gates

1. Run a controlled Paystack **test-mode** checkout suite with confirmed test credentials: amount/fee preview, verification, duplicate references, late webhook, failure and reversal. No real charge without explicit owner approval.
2. Exercise SMS OTP end to end with BMS/mNotify: real send, expiry, replay protection, rate limits, duplicate phone and schedule cutoff cases.
3. Test Google/Clerk organizer signup, approval, login, logout, invite completion and session restoration using non-production test accounts.
4. Exercise Admin/Organizer/public cross-interface flows on mobile and desktop: approval/rejection, results visibility, pauses, freeze/unfreeze, audit locks, cap changes, failed saves and denied actions.
5. Confirm Vercel runtime monitoring credentials and validate alerting.
6. Keep `paystack_payouts_enabled=false` until provider-backed payout authorization/reconciliation tests and operational sign-off pass.
7. Keep application-level breached-password screening in place; it is distinct from Supabase's native leaked-password-protection configuration.

## Verification standard

Report a feature as **implemented**, **deployed**, or **end-to-end tested** only when the evidence supports that specific state. Record exact code commit, deployment and test run for each release gate.

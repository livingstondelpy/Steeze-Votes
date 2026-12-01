# Steeze Votes — Consolidation Audit

**Audit date:** 1 December 2026  
**Working integration branch:** `integration/steeze-votes-consolidation`  
**Production baseline:** `main` — do not merge this work to production until the release gates below pass.

## Branch decisions

- **PR #4 — Admin portal controls:** retain the merged fixes. The newer payment/organizer branch still includes the mobile drawer scroll treatment, paused-contest controls, async action error handling, and audit-log/settings UI. Admin portal browser acceptance testing is still required.
- **PR #2 and PR #3 — Admin authentication:** keep Supabase-validated admin sessions and the simplified login. The admin “Forgot password?” / recovery UI remains intentionally removed. Password recovery is handled directly in Supabase by the platform owner.
- **PR #1 — Production hardening:** do not merge its Vercel Paystack API routes over the newer Supabase Edge Function payment path. Selectively carry forward the fail-closed Supabase configuration, production no-simulation protections, and database security/schema hardening.
- **PR #5 — Secure Paystack and organizer flow:** use as the feature source for integration, not as a direct production release. It includes server-side Paystack initialization/verification and secure organizer payout Edge Functions.
- **PR #6 — Integration review:** this is the review path into the integration branch. Do not merge to `main` as part of this consolidation pass.

## Security and database changes applied

The forward-only migration `20261201090000_reconcile_production_security_schema.sql` has been committed to the integration branch and applied to the Steeze Votes Supabase project. The live migration history records it as `20261201022509_reconcile_production_security_schema`.

It reconciles application schema fields and platform defaults, retains a single active payout constraint, removes a duplicate free-vote index, restricts privileged RPC execution, restricts direct execution of the organizer signup trigger function, and guards organizer privileged fields (including approval status, active contest limit, and payout verification metadata). It also aligns the active-contest cap trigger and approved-organizer contest policies. Follow-up migrations attach the organizer guard to both INSERT and UPDATE, restrict self-registration to pending profiles with default contest limits and no payout verification metadata, and require approved status for organizer nominee and bundle mutations.

Post-migration checks confirmed:
- The migration is recorded in the live Supabase migration history.
- Organizer privileged-field and payout-status guards are installed.
- Public/authenticated execution is revoked for `cast_free_vote`, `confirm_paystack_vote`, `get_my_votes`, `hash_phone`, and `admin_reveal_voter_phone` as appropriate; the payment RPC is service-role-only.
- The signup trigger function is no longer directly executable by anonymous or authenticated API roles.
- `paystack_payouts_enabled` remains **false** and the payout policy remains `single_admin`.
- The five deployed Paystack/payment/payout Edge Function sources match the corresponding feature-branch source at the time of audit.
- Remaining foreign-key indexes flagged by the Supabase performance advisor have been added; the advisor no longer reports unindexed foreign keys or the duplicate free-vote index.

## Live data snapshot

At the time of this audit, the live database has **2 approved organizer profiles, 0 contests, 0 nominees, and 0 transactions**. The live payment-initialization logs include HTTP 400 responses, and no eligible contest/nominee records currently exist to complete a paid-voting journey. This means the organizer and voting flows still need a controlled test with a test organizer, contest, and nominees. No test records were seeded into production.

## Functional safeguards

- **Free voting:** disabled in production until real server-verified SMS OTP exists. The current local OTP is a development simulation and must not be treated as production verification.
- **Paid voting:** production must not fall back to simulated/local votes when Supabase is misconfigured. Checkout requires the configured Supabase Edge Function; vote credits require server-side Paystack verification and the database RPC.
- **Payouts:** automated transfers remain disabled. A passing frontend build does not authorize live payouts. Validate recipient creation, transfer initiation, signed webhook handling, amount/currency matching, idempotency, failure/reversal reconciliation, and audit logs in an approved test setup before enabling transfers.
- **Organizer access:** pending/suspended organizer sessions must not be restored into the organizer portal; invalid organizer profile lookups sign out rather than leaving an orphan session. Database policies now require approved status to mutate nominees and pricing bundles, and browser storage no longer persists operational voter/financial records in production.
- **Admin password:** no admin recovery UI is to be reintroduced.

## Remaining release gates

1. Finish GitHub Actions validation for the frontend TypeScript/build. The build passed on the latest code-bearing integration commit. The latest Vercel preview check is currently blocked by a Vercel build-rate-limit response; a prior integration preview succeeded. The five deployed Edge Function sources match the feature branch, but full live payment/payout behavior still requires controlled end-to-end tests.
2. Review and reconcile the production-hardening branch's remaining non-payment code changes; avoid bringing its duplicate Vercel payment routes into the selected Edge Function architecture.
3. Confirm Vercel production environment variables are set correctly and are server/client scoped appropriately. Never put a Supabase service-role key or Paystack secret in a `VITE_*` variable.
4. Enable Supabase leaked-password protection in the Auth settings. The current Supabase security advisor reports it disabled.
5. Re-test organizer registration, email confirmation, approval gating, login/logout, contest creation, nominee management, and session restoration with real test accounts.
6. Test paid voting using Paystack test credentials and confirm exactly one successful transaction and one tally increment per reference.
7. Test admin portal actions on mobile and desktop: review/approve contests, pause/resume, approve/suspend/reinstate organizers, settings persistence, anomaly resolution, audit logs, and payout review.
8. Keep free voting and automated payouts disabled until their respective end-to-end verification gates pass.
9. Merge into `main` only after all release gates are signed off. Preserve source branches until the integration is verified.

## Supabase advisor follow-up

The live security advisor still flags `is_admin()` and `owns_contest(uuid)` as callable SECURITY DEFINER helpers by authenticated users. These are currently used by row-level security policies, so revoking them blindly could break policy evaluation. Review whether to move them into a non-exposed schema or retain them with documented policy use. The advisor also reports leaked-password protection disabled; that setting requires a dashboard configuration change. The remaining unindexed foreign-key findings have been addressed by `20261201120000_index_remaining_foreign_keys.sql`. The remaining `is_admin()` / `owns_contest(uuid)` warnings are documented: both are fixed-search-path SECURITY DEFINER helpers used by RLS policies, and revoking them without moving the helpers and rewriting every dependent policy would break access checks.

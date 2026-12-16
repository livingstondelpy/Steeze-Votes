# Steeze Votes — Launch Readiness Tracker

Last updated: 16 December 2026. Scope: `integration/steeze-votes-consolidation` only. No merge into `main` and no production payment/payout function deployment is authorized by this tracker.

## Latest application-code checkpoint

- Application/code-and-review checkpoint: `c2501ec34b8d7cdf1128578247e7ea1c31b5f537`.
- [Build and validate Steeze Votes — PASS](https://github.com/livingstondelpy/Steeze-Votes/actions/runs/49700551027).
- [Integration Validation — PASS](https://github.com/livingstondelpy/Steeze-Votes/actions/runs/49700551162): **35 tests passed, 0 failed**, Deno type check passed, TypeScript/Vite build passed.
- The test suite adds 8-character and 128-character password boundary checks on both client and server screening helpers, alongside payment-record integrity and contest-results tests.
- The app's admin and organizer login paths still use Supabase `signInWithPassword`; no login credentials, Supabase Auth settings, or existing users were changed.
- [Vercel preview — READY](https://steezevotes-i4i95qo1h-livingstondelpys-projects.vercel.app) for checkpoint `c2501ec`.
- The secure signup function and rate-limit migration remain review drafts, not live Supabase changes. This checkpoint does not prove confirmation-email delivery, closed direct-Auth signup bypass, or Paystack provider-ledger reconciliation.

## Workstream status

Production control: the custom domain `steezevotes.vercel.app` currently points to the existing Ready production deployment `dpl_EkeABdXh473ytapvMGWnLH9FJuNG`; the integration preview is separate. No payment/payout function was deployed from GitHub. The temporary production deployment caused by accidental documentation commits was checked, and app source changes are absent from `main`.

| Workstream | Current result | Evidence / blocker |
|---|---|---|
| Password security | IMPLEMENTED ON BRANCH — LIVE ROLLOUT BLOCKED | New organizer signup now relies on server-side leaked-password screening and enforces 8–128 characters. Signup/reset forms also enforce 8–128. Existing login remains on the unchanged Supabase sign-in path. The signup Edge Function and rate-limit migration remain review drafts; public Auth signup setting, confirmation email, and direct REST rejection are unverified. Native leaked-password protection is disabled in the current live project and Supabase docs list it for Pro+. Password-reset leaked-password screening remains client-side and is not Auth-wide enforcement. |
| Payout safety | PATCH PREPARED — HIGH PRIORITY OPEN | The source-fingerprinted patch is in [payout-held-state-patch.md](./payout-held-state-patch.md) for live function versions v5/v7. Live payout functions remain unchanged and no payout was sent. No payout rows exist, so end-to-end state-transition, webhook, and concurrency tests remain open. |
| Payment reconciliation | PARTIAL — DATABASE CHECK CLEAN, PROVIDER COMPARISON OPEN | Read-only check repeated on 16 Dec 2026: 3 successful rows, 26 votes, GH₵26.00 base, GH₵0.85 fee and GH₵26.85 charged. No payout rows exist and the signup rate-limit table is not present in live Supabase. Independent comparison with Paystack's export is still required; database consistency is not provider-ledger proof. |
| Contest results | IMPLEMENTED ON BRANCH — production data unverified | 31-test suite and build passed at the checkpoint above. Result audit requires ended/settled status, checks vote-counter consistency, handles ties, and blocks certificate generation when checks fail. No current production contest was independently audited because live database queries were unavailable. |
| Contest/nominee images | FALLBACK IMPLEMENTED ON BRANCH — one stored upload confirmed | Deterministic branded title-card fallback is wired across organizer previews, contest cards, leaderboard/results views and voting modals. A read-only production query found one nominee photo persisted as a compressed JPEG data URL (~127 KB) and one nominee using an HTTPS image URL; the contest banner uses HTTPS. This confirms a stored upload exists but does not replace a visual preview test of upload, refresh and display. |
| Database function grants | PATCH DRAFTED — REVIEW REQUIRED | Live Supabase scan reported execute grants on a trigger helper and `owns_contest(uuid)`. A branch-only migration and review packet restrict the two where usage/policies permit; `is_admin()` and `recent_paid_votes(uuid)` intentionally remain available to anonymous callers because current RLS/public homepage paths rely on them. Nothing applied to production. |\n| Technical monitoring | PARTIAL | Admin technical panel calls an admin-authenticated read-only API. GitHub Actions uses the public repository API (no token needed but rate-limited). Vercel deployment monitoring requires server-side `VERCEL_MONITOR_TOKEN`, which is not configured. Runtime logs open separately in Vercel rather than being streamed to the panel. The selected 7-day runtime-error query returned no errors at last check. |
| Branch integration | PASS at the checkpoint above | Branch-wide validation and Deno Edge Function type-check passed. Continue running CI after every code change. |
| Merge/launch | NOT READY | Direct Auth bypass is not proven closed, payout safety has not passed end-to-end tests, live payment reconciliation has not run, image uploads need persistence testing, and Vercel monitor credentials are incomplete. |

## Safe verification sequence

1. Send `supabase/functions/secure-organizer-signup/index.ts`, its shared helper and `supabase/migrations/20261215130000_secure_organizer_signup_rate_limits.sql` to Claude for review. Keep the minimum at 8 and maximum at 128 characters; preserve the existing `signInWithPassword` login flow. Do not deploy or apply them before review. Protected payment/payout Edge Functions must continue to use live Supabase source, not stale GitHub copies.
2. Confirm the signup confirmation email/redirect and pending-organizer trigger using a disposable account. Only after that passes, deploy the new signup function, apply its reviewed limiter migration, disable public Auth signups and prove a direct Auth REST signup is rejected while the form still works.
3. Have Claude compare [payout-held-state-patch.md](./payout-held-state-patch.md) with live function versions and test held requests, duplicate/reversal webhooks, provider-confirmed success and concurrent authorization in a safe sandbox. Do not use a real payout.
4. Compare successful platform transaction rows against Paystack's provider ledger for a defined time window; investigate every difference and confirm retry idempotency without double vote credit.
5. Use a disposable ended contest with known votes and a tie to test the results audit/PDF. Verify live contests cannot produce a final certificate.
6. Upload genuine contest and nominee photos in preview, refresh, and confirm persistence in organizer and public screens. Check broken-image fallback and observe database payload size.
7. Add a read-only `VERCEL_MONITOR_TOKEN` through Vercel's server-side environment settings, then verify the admin monitoring panel can show deployment state. Never expose the token to Vite/browser variables.
8. Require green CI for final integration HEAD and inspect the matching Vercel preview. Keep all work on the integration branch until a separate launch review explicitly authorizes merging.

## Release gate

Current launch status: **NOT READY**. The branch has a green automated build/test checkpoint, but open items still require evidence from live Supabase Auth, live payout/payment flows, current database records, image upload persistence and deployment monitoring. Code review, unit tests and UI-only simulations do not prove that live flows passed.

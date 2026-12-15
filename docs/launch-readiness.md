# Steeze Votes — Launch Readiness Tracker

Last updated: 15 December 2026. Scope: `integration/steeze-votes-consolidation` only. No merge into `main` and no production deployment is authorized by this tracker.

## Latest verified application-code checkpoint

- Integration commit: `a7e95cdfad75f302fdc466ecc147e050830f3afb`
- [Integration Validation — PASS](https://github.com/livingstondelpy/Steeze-Votes/actions/runs/49441318255)
- [Build and validate Steeze Votes — PASS](https://github.com/livingstondelpy/Steeze-Votes/actions/runs/49441318315)
- Automated tests: **31 passed, 0 failed** at this checkpoint.
- Validation includes password-screening helper tests, payment-record integrity tests, contest-results tally/ranking tests, Deno type-check of the proposed signup Edge Function, TypeScript and Vite build.
- [Vercel preview — READY](https://steezevotes-enf8afox3-livingstondelpys-projects.vercel.app) for commit `a7e95cd`.
- This validates the integration-branch source at the checkpoint; it does not prove that a draft Supabase function or migration is deployed, or that production records match the Paystack provider ledger.

## Workstream status

Production control: the custom domain `steezevotes.vercel.app` currently points to the existing Ready production deployment `dpl_EkeABdXh473ytapvMGWnLH9FJuNG`; the integration preview is separate. No payment/payout function was deployed from GitHub. The temporary production deployment caused by accidental documentation commits was checked, and app source changes are absent from `main`.

| Workstream | Current result | Evidence / blocker |
|---|---|---|
| Password security | IN PROGRESS — live rollout blocked | Organizer registration helper calls the new server-side screening endpoint on this branch. The Edge Function and rate-limit migration remain review drafts; they are not deployed/applied. Public Auth signup has not been confirmed disabled, and direct Auth REST rejection/email confirmation have not been tested. |
| Payout safety | OPEN — high priority | Read-only live v5/v7 review found `held` missing from active-request and committed-amount checks. No payout-request rows currently exist, so state-transition tests remain unrun. Proposed exact fixes and the sandbox test matrix are documented; no live payout was sent. |
| Payment reconciliation | PARTIAL — database check clean, provider comparison open | Read-only live database check passed for the current 3 successful rows: 26 votes, GH₵26.00 base, GH₵0.85 fee, GH₵26.85 charged; zero duplicate references, arithmetic errors, missing identifiers, broken links or nominee tally mismatches. No independent Paystack export comparison was performed, and this is not a lifetime ledger proof. |
| Contest results | IMPLEMENTED ON BRANCH — production data unverified | 31-test suite and build passed at the checkpoint above. Result audit requires ended/settled status, checks vote-counter consistency, handles ties, and blocks certificate generation when checks fail. No current production contest was independently audited because live database queries were unavailable. |
| Contest/nominee images | FALLBACK IMPLEMENTED ON BRANCH — one stored upload confirmed | Deterministic branded title-card fallback is wired across organizer previews, contest cards, leaderboard/results views and voting modals. A read-only production query found one nominee photo persisted as a compressed JPEG data URL (~127 KB) and one nominee using an HTTPS image URL; the contest banner uses HTTPS. This confirms a stored upload exists but does not replace a visual preview test of upload, refresh and display. |
| Technical monitoring | PARTIAL | Admin technical panel calls an admin-authenticated read-only API. GitHub Actions uses the public repository API (no token needed but rate-limited). Vercel deployment monitoring requires server-side `VERCEL_MONITOR_TOKEN`, which is not configured. Runtime logs open separately in Vercel rather than being streamed to the panel. The selected 7-day runtime-error query returned no errors at last check. |
| Branch integration | PASS at the checkpoint above | Branch-wide validation and Deno Edge Function type-check passed. Continue running CI after every code change. |
| Merge/launch | NOT READY | Direct Auth bypass is not proven closed, payout safety has not passed end-to-end tests, live payment reconciliation has not run, image uploads need persistence testing, and Vercel monitor credentials are incomplete. |

## Safe verification sequence

1. Send `supabase/functions/secure-organizer-signup/index.ts`, its shared helper and `supabase/migrations/20261215130000_secure_organizer_signup_rate_limits.sql` to Claude for review. Do not deploy or apply them before review. Protected payment/payout Edge Functions must continue to use live Supabase source, not stale GitHub copies.
2. Confirm the signup confirmation email/redirect and pending-organizer trigger using a disposable account. Only after that passes, deploy the new signup function, apply its reviewed limiter migration, disable public Auth signups and prove a direct Auth REST signup is rejected while the form still works.
3. Compare the payout-review packet with live function versions and test held requests, duplicate/reversal webhooks, provider-confirmed success and concurrent authorization in a safe sandbox. Do not use a real payout.
4. Compare successful platform transaction rows against Paystack's provider ledger for a defined time window; investigate every difference and confirm retry idempotency without double vote credit.
5. Use a disposable ended contest with known votes and a tie to test the results audit/PDF. Verify live contests cannot produce a final certificate.
6. Upload genuine contest and nominee photos in preview, refresh, and confirm persistence in organizer and public screens. Check broken-image fallback and observe database payload size.
7. Add a read-only `VERCEL_MONITOR_TOKEN` through Vercel's server-side environment settings, then verify the admin monitoring panel can show deployment state. Never expose the token to Vite/browser variables.
8. Require green CI for final integration HEAD and inspect the matching Vercel preview. Keep all work on the integration branch until a separate launch review explicitly authorizes merging.

## Release gate

Current launch status: **NOT READY**. The branch has a green automated build/test checkpoint, but open items still require evidence from live Supabase Auth, live payout/payment flows, current database records, image upload persistence and deployment monitoring. Code review, unit tests and UI-only simulations do not prove that live flows passed.

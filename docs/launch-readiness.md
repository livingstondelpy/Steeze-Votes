# Steeze Votes — Launch Readiness Tracker

Last updated: 15 December 2026. Scope: `integration/steeze-votes-consolidation` only. No merge into `main` and no production deployment is authorized by this tracker.

## Status summary

| Workstream | Current result | Evidence / blocker |
|---|---|---|
| Password security | IN PROGRESS — rollout blocked | Integration branch routes organizer registration to a server-side screening function and adds a rate-limit migration. Edge Function and migration are not deployed/applied; public Auth signups are not confirmed disabled; direct Auth REST rejection and confirmation email are not tested. |
| Payout safety | OPEN — high priority | Live v5/v7 review found `held` omitted from active-request and committed-amount checks. Test matrix documented. No payout tests run against provider; no real payouts were sent. |
| Payment reconciliation | PARTIAL — tooling added, live reconciliation not run | Source review of live verifier v10 and read-only admin audit added. Supabase database queries failed authentication; no provider export was compared to production rows. |
| Contest results | IMPLEMENTED ON BRANCH — CI pending final run | Result audit requires ended/settled status, checks paid/free splits and invalid counters, tie-aware ranks, and blocks certificate generation unless counters pass. No current production contest dataset was verified due database access failure. |
| Contest/nominee images | IMPLEMENTED ON BRANCH — CI pending final run | Deterministic title-card fallback added to organizer/public contest/nominee/voting/results views. Existing compressed-image/data-URL upload path preserved. Real uploads and persistence still require UI testing. |
| Technical monitoring | PARTIAL | Admin tab calls a new admin-authenticated read-only endpoint for GitHub Actions/Vercel deployment state. `GITHUB_MONITOR_TOKEN` and `VERCEL_MONITOR_TOKEN` are not configured in Vercel, so programmatic provider panels will show not configured. Manual dashboard links are available. Vercel reported no runtime errors for the selected 7-day window at last check. |
| Integration build/CI | PENDING FINAL HEAD | Earlier build at commit `cb75cecb` passed. More result, monitoring, and documentation commits followed, so that pass does not certify the latest branch head. |
| Merge/launch | NOT READY | No final review of live signup/payout behavior, current database reconciliations, actual image uploads, or final-head build has passed. Do not merge into `main` yet. |

## Safe verification sequence

1. Review the controlled organizer signup function, its rate-limit migration and email-confirmation path with Claude. Do not deploy or disable public signups until the documented gates pass.
2. Recheck payout safeguards against the exact live function versions. Test held requests, duplicate/reversal webhooks, provider-confirmed success and concurrent authorization in a safe sandbox.
3. Run the local read-only payment audit against fully loaded records, then compare the same time range to Paystack's provider ledger.
4. Use a disposable ended contest with known vote splits and a tie to test the results audit/PDF; ensure live contests cannot generate a final certificate.
5. Upload real contest and nominee images in preview, refresh and verify persistence in organizer and public views. Confirm fallback works for a missing or broken URL.
6. Configure read-only GitHub Actions and Vercel monitor tokens through the provider dashboard, then check the admin panel. Never place tokens in Vite/browser variables.
7. Require a green build/test result for the latest integration commit and inspect Vercel preview before proposing a merge. Keep protected payment/payout Edge Functions sourced from live Supabase; any function changes require Claude review first.

## Release gate

Current launch status: **NOT READY**. The outstanding items are integration evidence, not just implementation. A code review, unit test or UI simulation does not count as proof that a live Supabase, Paystack, email or payout flow passed.

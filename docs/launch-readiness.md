# Steeze Votes — Launch Readiness Tracker

Last reviewed: 27 December 2026. This tracker describes the code snapshot now on `main`, currently aligned with `integration/steeze-votes-consolidation` at commit `cc55e0afd7a6c3ad84651bbb500687c589c6c3f4`.

## Branch and deployment status

- The original `main` tip is preserved at `backup/main-before-integration-cutover-2026-12-27`.
- The current `main` and integration tips were verified identical at the cutover.
- GitHub Actions build run #319 was queued when last checked. Earlier run #318 and Integration Validation #137 passed, but those results alone do not certify the latest push.
- A GitHub status linked to Vercel was present, but a fresh production deployment and the live app behavior still need confirmation.
- The live Supabase `complete-organizer-profile` function is reported by the project owner as version 4 from security-fix commit `cc55e0a`. Do not redeploy an older copy of this function.
- Google OAuth credentials have been entered in Supabase by the owner. The Google sign-in and profile-completion journey has not yet been end-to-end verified. The other Google-related Edge Functions have not been deployed.

## Workstream status

| Workstream | Current assessment | Remaining verification |
|---|---|---|
| Organizer profile completion security | Fix is in the current code snapshot; live version 4 is owner-reported | Confirm behavior against live app without redeploying an older function. Approved, suspended and admin profiles must not be altered by completion flows. |
| Google organizer sign-in | UI and server-side flow are implemented in code | Test existing verified-email account linking, pending/invited account completion, brand-new account gating, mismatch rejection and rate limits. Do not deploy the other Google functions without reviewing exact source and approving deployment. |
| Password security | Client/server screening code and rate-limit migration exist in the repository | Confirm live Auth signup settings, confirmation-email flow, direct Auth REST bypass rejection and migration/function rollout state. |
| Payout safety | Review patch and test plan exist | Validate held-state, duplicate/reversal webhooks, provider confirmation and concurrency in a safe sandbox. No real payout. |
| Payment integrity | Read-only local reconciliation code and tests exist | Run a fresh read-only check and compare a defined transaction window with the Paystack provider export. A local clean scan is not provider reconciliation. |
| Contest results | Tally audit and tests exist | Verify tied ranks, paid/free split consistency and certificate blocking against a disposable ended contest. Do not certify a live contest based only on unit tests. |
| Contest and nominee images | Fallback implementation exists; older notes recorded stored images | Verify upload, persistence after refresh and public rendering in the current deployment. |
| Technical monitoring | Read-only admin monitoring code exists | Confirm required server-side Vercel monitoring credentials and validate the panel. Never expose monitoring secrets in browser variables. |

## Safe release sequence

1. Confirm the current `main` build and the production deployment tied to this exact commit.
2. Test the organizer profile-completion security fix without redeploying an older function.
3. Test Google sign-in in the live app only after confirming which functions are deployed. Review each exact source commit before any Edge Function deployment.
4. Verify signup confirmation, rate limiting and direct Auth signup protections before treating organizer registration as launch-ready.
5. Test payment/payout safety only with provider-supported sandbox cases; reconcile stored payments against the Paystack export for the same time window.
6. Test final contest results and real image uploads with disposable/test data.
7. Record actual evidence and dates for every completed live check.

## Release status

**Not yet launch-verified.** Repository code, successful earlier CI runs, or a Vercel status badge do not prove that every live Supabase, Google OAuth, Paystack, payout, image-upload or monitoring flow works. Keep production data intact and do not redeploy protected Edge Functions from an unverified or older source.

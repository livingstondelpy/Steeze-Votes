# Secure organizer signup — review and rollout packet

## Current status

- The integration branch now routes organizer registration through `supabase.functions.invoke('secure-organizer-signup')`; it no longer calls `supabase.auth.signUp()` in the organizer registration helper.
- The new Supabase Edge Function and rate-limit migration are **review drafts only**. They have not been deployed or applied.
- **The direct Auth bypass is not yet closed in the live project.** Public signup must remain treated as bypassable until the function is reviewed/deployed, the email-confirmation flow is proven, and Supabase's **Allow new users to sign up** setting is disabled.
- Do not merge the integration branch into `main` before the rollout gates pass.

Existing admin and organizer sign-in remains on the unchanged Supabase `signInWithPassword` path. Only new organizer registration is routed through this endpoint. The supported signup and reset forms enforce an 8–128 character range; the server endpoint independently enforces the same range for signup. The reset form still uses client-side breach screening, so this workaround is not Auth-wide password enforcement.

## Proposed controls

1. Server-side password policy: require 8–128 characters and check the Pwned Passwords range API before account creation. Only the first five SHA-1 hash characters leave the function; the complete password and full hash are not sent to the external service. Lookup failure is fail-closed.
2. Abuse controls: an IP bucket is limited to 10 attempts per 15 minutes; an email bucket is limited to 4 attempts per hour. Bucket keys are HMAC-SHA-256 values derived with the server-side service key; raw email/IP values are not stored in the rate-limit table.
3. Server-side account creation: `auth.admin.createUser` retains the organizer metadata expected by the current Auth-to-organizer workflow. The function does not issue a browser session.
4. Confirmation email: Supabase Auth's signup resend operation is requested for the unconfirmed account. This **must be proven against this project**; do not assume this method works with public signups disabled until it has been tested.
5. Approval boundary: a newly created organizer must remain pending until an admin approves it. Email confirmation must not grant organizer permissions or approval.
6. Secret boundary: `SUPABASE_SERVICE_ROLE_KEY` is read only from Supabase's server-side function environment. Never put it in Vercel client variables, JavaScript bundles, or a browser response.

## Required Claude review before deployment

1. Review `supabase/functions/secure-organizer-signup/index.ts`, `supabase/functions/_shared/passwordSecurity.ts`, and `supabase/migrations/20261215130000_secure_organizer_signup_rate_limits.sql` together.
2. Verify the rate-limit RPC runs as `service_role` only; verify the table is inaccessible to `anon`, `authenticated`, and `public`; inspect the client IP header trust model behind Supabase's gateway.
3. Verify `auth.admin.createUser` followed by `auth.resend({ type: "signup" })` sends the right confirmation email/redirect for an unconfirmed admin-created user.
4. Verify the existing database trigger creates the correct pending organizer profile and role when the Auth user is created via the admin API.
5. Review duplicate-email handling, CORS/allowed origins, email delivery failure after account creation, and per-IP/per-email abuse limits. Add CAPTCHA if the observed threat model requires it.
6. Check whether the signup resend endpoint respects the configured email rate limits and confirm the new function cannot be used to mass-create accounts.
7. Confirm all permitted redirects are configured in Supabase Auth URL Configuration, and verify email confirmation, login, forgot-password, and organizer pending-approval behaviors.
8. Only after review, apply the rate-limit migration and deploy `secure-organizer-signup` as a new slug. Do **not** deploy/overwrite `verify-paystack-vote`, `initialize-paystack-vote`, `paystack-transfer-webhook`, or `reconcile-organizer-payout` from GitHub.
9. Test the controlled signup with a disposable email. Then disable **Allow new users to sign up** in Supabase Auth settings and prove a direct Auth REST signup is rejected while the controlled form still works.
10. If any confirmation or role/trigger check fails, roll back the UI branch and fix the flow before disabling or changing the production sign-up path.

## Automated test scope

`npm run test:security` now runs browser-side password checks, server-side password-screening helper tests, and payment-record integrity tests. These tests do **not** prove Supabase Auth settings, the database migration, confirmation-email delivery, or live direct-REST rejection. Those remain gated integration tests.


## Additional static-review hardening

The server-side Pwned Passwords range parser now rejects malformed non-empty responses instead of treating them as a clean no-match. A non-2xx response, timeout, network failure, or malformed response returns an unavailable status and blocks account creation. A valid empty response remains a no-match. Automated tests cover malformed and empty responses.

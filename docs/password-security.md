# Steeze Votes Password Security Workaround

## Current implementation on the integration branch

- The supported organizer-registration helper now invokes a dedicated `secure-organizer-signup` Supabase Edge Function instead of calling `supabase.auth.signUp()` directly.
- The proposed Edge Function checks new passwords on the server using the Pwned Passwords range API. It sends only the first five SHA-1 hash characters to the external service and compares suffixes locally; the full password and complete hash are not sent.
- New passwords must be 8–128 characters. Known breached passwords are rejected. If the breach lookup is unavailable, the endpoint fails closed.
- The proposed rate limiter stores HMAC-SHA-256 bucket keys rather than raw email/IP values and limits IP buckets to 10 attempts per 15 minutes and email buckets to 4 attempts per hour. Its SQL migration grants access only to `service_role`.

The client now enforces an 8–128 character length range for organizer signup and reset forms. The organizer signup helper sends the new-account request to the server without performing a duplicate browser-side breach lookup; the Edge Function performs the authoritative breach screening. The existing admin and organizer login functions remain on Supabase `signInWithPassword` and do not call the new signup endpoint.

## Native Supabase limitation on the current plan

The connected Supabase organization currently reports the **Free** plan, and the live Supabase security scan reports native leaked-password protection as disabled. Supabase's current [password security documentation](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) states that native leaked-password protection is available on Pro and above. Do not represent the custom signup endpoint as a substitute for Auth-wide protection. Before upgrading or changing any Auth password-strength settings, account for the risk that stricter global password requirements can affect existing users with weaker passwords; this branch has intentionally left Auth settings unchanged.

The [Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook) can restrict which accounts are created, but its documented event is a user record and request metadata, not a general plaintext-password validation hook. It does not by itself provide a substitute for native leaked-password checks across every Auth password-update path.

## What is not complete in the live project

**The direct Auth bypass is not yet confirmed closed in production.** The Edge Function source and rate-limit migration are on the integration branch for review; they have not been deployed or applied in Supabase. The app must not be described as protected against direct Auth signup until the reviewed endpoint is deployed, the rate-limit migration is applied, public Auth signups are disabled, and a direct REST signup attempt is rejected.

The email confirmation behavior is an integration risk to prove in this project: the server-created unconfirmed account must receive the correct confirmation email and redirect. Also verify that the existing Auth-to-organizer workflow creates a pending organizer, and that email confirmation does not approve or grant access to the organizer.

The organizer password-reset flow still checks passwords in the client before `supabase.auth.updateUser`. Unless a suitable server-side password-policy enforcement mechanism is separately confirmed, that reset check is also an application-layer guard and can be bypassed by a caller who already holds a valid recovery session. This branch does **not** claim Auth-wide enforcement for password resets.

## Required review and rollout gates

1. Have Claude review `supabase/functions/secure-organizer-signup/index.ts`, `supabase/functions/_shared/passwordSecurity.ts`, `supabase/migrations/20261215130000_secure_organizer_signup_rate_limits.sql`, and `docs/secure-organizer-signup-review.md`.
2. Confirm rate-limit table privileges, IP header trust, abuse controls, duplicate-email responses, and confirmation-email delivery behavior.
3. Apply the rate-limit migration and deploy only the new `secure-organizer-signup` function after approval; deploy it with `verify_jwt = false` only if reviewed, because it must be callable before a user has an authenticated session. Enforce the API key, validation, rate limit, and breach check server-side. Never put `SUPABASE_SERVICE_ROLE_KEY` in the browser or Vercel client variables.
4. Test registration using a disposable email and verify confirmation, redirect, login, forgotten-password flow and pending organizer state.
5. Disable **Allow new users to sign up** in Supabase Auth settings only after the website flow succeeds.
6. Test the public Auth REST signup endpoint directly and confirm it is rejected; test the controlled form again afterward.
7. If any test fails, do not call the bypass closed and do not proceed with rollout.

## Automated validation

Run `npm run test:security` and `npm run build`. Automated tests cover password hashing/range parsing, rate-limit HMAC helper behavior, payment-record arithmetic and duplicate references, and contest results. They do not prove the Supabase Auth setting, migration application, Edge Function deployment, or email confirmation integration.

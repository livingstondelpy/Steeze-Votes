# Secure organizer signup — review packet

## Status

Draft source only. The function has **not** been deployed to Supabase, and public signups have **not** been disabled. Do not describe the bypass as closed until the review and rollout steps below pass.

## Proposed control

- secure-organizer-signup is a controlled server-side registration endpoint.
- It checks password length and queries the Pwned Passwords range API on the server. Only the first five SHA-1 characters leave the runtime; the complete password and hash are never sent to that service.
- It creates the Auth user through auth.admin.createUser with email confirmation required and preserves the existing organizer metadata consumed by the current Auth-to-organizer trigger.
- It requests Supabase's normal signup confirmation email through auth.resend.
- The browser registration flow must call this Edge Function rather than supabase.auth.signUp.
- After deployment and a successful end-to-end email-confirmation test, disable **Allow new users to sign up** in Supabase Auth settings. Direct public Auth signup should then fail while the controlled admin-created path remains available.
- Do not add the service-role key to Vercel or the browser. The function relies on Supabase's server-side function secret.

## Claude review checklist (required before deployment)

1. Confirm auth.admin.createUser followed by auth.resend({ type: "signup" }) sends the configured signup confirmation email for an unconfirmed user even when public signups are disabled.
2. Confirm the existing database trigger creates a pending organizer and role from user_metadata when the user is created through the admin API.
3. Confirm origin/CORS handling matches production and Vercel previews and cannot be used to expose secrets.
4. Review duplicate-email handling, rate limits, signup abuse controls, and the response behavior when user creation succeeds but email sending fails.
5. Confirm verify_jwt = false is appropriate for this pre-authentication endpoint and that password screening, validation and abuse controls remain server-side.
6. Test direct REST calls to Supabase Auth with public signups disabled; they must fail. Test the website registration path; confirmation email, confirmation redirect, pending organizer state, login, and forgot-password must still work.
7. Only after review, wire signUpOrganizer to this function, deploy this function as its own new slug (never overwrite any of the six payment/payout functions), test with a disposable email, then disable public signups.
8. Keep the live payment/payout functions untouched.

## Test command

npm run test:security covers the shared server-side password-screening helper. It does not prove the Auth settings or confirmation email integration by itself.

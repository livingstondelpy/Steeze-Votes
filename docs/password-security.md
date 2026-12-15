# Steeze Votes Password Security Workaround

## What it does

The organizer signup and organizer password-reset flows screen new passwords against Have I Been Pwned's Pwned Passwords range API. The browser calculates the SHA-1 hash locally, sends only the first five hexadecimal characters to the API, and compares the returned suffixes locally. The full password and full hash are not sent to Have I Been Pwned. The request uses the API's `Add-Padding: true` option to reduce information leakage through response size.

New and reset passwords must be at least 12 characters. Passwords found in the breach corpus are rejected. If the lookup fails or times out, the operation is rejected and the user is asked to retry rather than silently approving an unchecked password.

## Paths covered

- Organizer registration through `signUpOrganizer`.
- Organizer password reset through the `OrganizerAuth` reset form before `supabase.auth.updateUser`.

The login flow is unchanged; existing passwords are not rejected simply because they are shorter than the new-password policy.

## Important enforcement limitation

This is an application-layer control, not a replacement for Supabase Auth's integrated Leaked Password Protection. The Supabase Auth signup endpoint remains directly callable by clients, so a determined caller could bypass the app's screening and call Supabase Auth directly. Strict server-side enforcement would require changing the signup architecture so direct public signup cannot bypass a controlled server-side registration path, including preserving email-confirmation behavior and protecting any service-role secret. Do not describe this workaround as complete Auth-level enforcement until that architecture is implemented and tested.

No Supabase payment Edge Functions are changed by this workaround.

## Validation

Run:

```sh
npm run test:security
npm run build
```

The test suite covers SHA-1 hashing, range-response parsing, zero-count padding, short-password rejection, compromised-password rejection, privacy of the external API request, clean-password acceptance, and fail-closed behavior when the service is unavailable.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hmacSha256Hex } from "../_shared/passwordSecurity.ts";
import { getTrustedClientIp, isDuplicateAuthEmail, isTermsAccepted, validOrganizerEmail } from "../_shared/organizerSignupSecurity.ts";

const GENERIC_SUCCESS = {
  success: true,
  message: "If registration can proceed, an invitation email will be sent. Open it to verify your email, set your password, and complete your organizer profile. Accounts that pass registration checks are approved automatically; some submissions may require additional review.",
};
const ALLOWED_DEPLOYMENT_ORIGIN = /^https:\/\/steezevotes(?:-[a-z0-9-]+)?-livingstondelpys-projects\.vercel\.app$/i;
const FIXED_ORIGINS = new Set([
  "https://steezevotes.vercel.app",
  "https://www.steezevotes.vercel.app",
]);

function isAllowedOrigin(origin: string) {
  const configured = Deno.env.get("APP_ORIGIN")?.replace(/\/$/, "");
  return FIXED_ORIGINS.has(origin) || origin === configured || ALLOWED_DEPLOYMENT_ORIGIN.test(origin);
}
function makeHeaders(origin: string | null) {
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json",
  };
  if (origin && isAllowedOrigin(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
function reply(status: number, body: Record<string, unknown>, origin: string | null, retryAfter?: string) {
  const h = makeHeaders(origin);
  if (retryAfter) h["Retry-After"] = retryAfter;
  return new Response(JSON.stringify(body), { status, headers: h });
}
async function hashBucket(secret: string, value: string) {
  return await hmacSha256Hex(secret, value);
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && !isAllowedOrigin(origin)) return reply(403, { error: "Origin is not allowed." }, null);
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: makeHeaders(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > 16_384) return reply(413, { error: "Registration request is too large." }, origin);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return reply(503, { error: "Organizer registration is not configured." }, origin, "10");

  let body: Record<string, unknown>;
  try {
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 16_384) {
      return reply(413, { error: "Registration request is too large." }, origin);
    }
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return reply(400, { error: "Invalid registration request." }, origin);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return reply(400, { error: "Invalid registration request." }, origin);
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!validOrganizerEmail(email)) {
    return reply(400, { error: "Enter a valid email address." }, origin);
  }
  if (!isTermsAccepted(body.agreedToTerms)) {
    return reply(400, { error: "Accept the Organizer Terms & Conditions to request an invitation." }, origin);
  }

  const clientIp = getTrustedClientIp(req.headers);
  if (!clientIp) return reply(503, { error: "We could not safely verify this registration request. Please try again shortly." }, origin, "60");

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const ipKey = `ip:${await hashBucket(serviceKey, clientIp)}`;
  const emailKey = `email:${await hashBucket(serviceKey, email)}`;

  // Detect the narrowly-defined unfinished organizer record before applying the *new
  // registration* throttle. A user recovering this exact record should not burn their
  // new-registration allowance every time a mobile connection drops or the email provider
  // temporarily refuses a message. Email delivery remains separately protected by Supabase Auth.
  const { data: pendingProfile, error: pendingProfileError } = await admin
    .from("organizers")
    .select("id, organization_name, contact_phone, momo_number, status")
    .eq("email", email)
    .maybeSingle();
  const isUnfinishedPendingProfile = !pendingProfileError && Boolean(pendingProfile) &&
    pendingProfile!.status === "pending" &&
    pendingProfile!.organization_name === "Pending email verification" &&
    !pendingProfile!.contact_phone?.trim() && !pendingProfile!.momo_number?.trim();

  if (!isUnfinishedPendingProfile) {
    const { data: rateAllowed, error: rateLimitError } = await admin.rpc("consume_secure_signup_rate_limit", {
      p_ip_key: ipKey,
      p_email_key: emailKey,
    });
    if (rateLimitError) {
      console.error("secure-organizer-signup: rate limit check unavailable", rateLimitError.code ?? "unknown");
      return reply(503, { error: "Registration security checks are temporarily unavailable. No account was created; try again shortly." }, origin, "60");
    }
    if (rateAllowed !== true) {
      return reply(429, { error: "Too many new registration attempts. Please wait before trying again." }, origin, "900");
    }
  }

  // Never accept a password or sensitive organizer metadata before email ownership is proven.
  // Supabase sends an invite link; the verified user sets their password and payout details afterward.
  const redirectTo = `${origin ?? Deno.env.get("APP_ORIGIN") ?? "https://steezevotes.vercel.app"}/organizer?complete=1`;
  const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo,
    data: { account_type: "organizer", organizer_profile_pending: true, organization_name: "Pending email verification", contact_phone: "", momo_number: "", momo_network: "MTN" },
  });

  if (inviteError && !isDuplicateAuthEmail(inviteError)) {
    console.error("secure-organizer-signup: invite failed", inviteError.code ?? inviteError.status ?? "unknown");
    return reply(503, { error: "Could not complete registration. Please try again shortly." }, origin, "10");
  }

  // Recover only an already-confirmed account created by this flow whose placeholder profile
  // proves that registration never completed. Never send a link for an ordinary existing account.
  if (inviteError && isDuplicateAuthEmail(inviteError)) {
    const profile = pendingProfile;
    const isUnfinishedInvite = isUnfinishedPendingProfile && profile;

    if (isUnfinishedInvite && profile) {
      const { data: authResult, error: userError } = await admin.auth.admin.getUserById(profile.id);
      const existingUser = authResult?.user;
      const isPendingOrganizerUser = !userError &&
        existingUser?.email?.toLowerCase() === email &&
        existingUser.user_metadata?.organizer_profile_pending === true;
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

      // Apply the email rate limit only when we are about to send a recovery message,
      // not when a user simply reloads the form or retries a request after a weak connection.
      if (isPendingOrganizerUser && anonKey) {
        const { data: recoveryAllowed, error: recoveryLimitError } = await admin.rpc("consume_secure_signup_rate_limit", {
          p_ip_key: ipKey,
          p_email_key: emailKey,
        });
        if (recoveryLimitError) {
          console.error("secure-organizer-signup: recovery rate limit unavailable", recoveryLimitError.code ?? "unknown");
        } else if (recoveryAllowed !== true) {
          console.warn("secure-organizer-signup: recovery email throttled");
          return reply(202, {
            success: true,
            message: "Your organizer registration is saved. Email sending is temporarily limited. Please wait before requesting another message, then check your inbox and Spam/Junk.",
          }, origin, "900");
        } else {
          const mailClient = createClient(url, anonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { error: linkError } = await mailClient.auth.signInWithOtp({
            email,
            options: { emailRedirectTo: redirectTo, shouldCreateUser: false },
          });
          if (linkError) {
            console.error("secure-organizer-signup: unfinished invite recovery email failed", linkError.status ?? linkError.code ?? "unknown");
          }
        }
      }
    }
  }

  // Keep the same generic response for new, duplicate, and recoverable addresses.
  return reply(202, GENERIC_SUCCESS, origin);
});

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  classifyGoogleOrganizerCompletion,
  PENDING_INVITE_ORGANIZATION_NAME,
  runIfGoogleCompletionAllowed,
  verifyGoogleOrganizerSignupToken,
  type CompletionAuthUser,
  type OrganizerProfileSnapshot,
} from "../_shared/organizerProfileCompletion.ts";

const FIXED_ORIGINS = new Set([
  "https://steezevotes.vercel.app",
  "https://www.steezevotes.vercel.app",
]);
const DEPLOYMENT_ORIGIN = /^https:\/\/steezevotes(?:-[a-z0-9-]+)?-livingstondelpys-projects\.vercel\.app$/i;

function allowed(origin: string | null) {
  if (!origin) return false;
  const configured = Deno.env.get("APP_ORIGIN")?.replace(/\/$/, "");
  return FIXED_ORIGINS.has(origin) || origin === configured || DEPLOYMENT_ORIGIN.test(origin);
}
function headers(origin: string | null) {
  const result: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  if (origin && allowed(origin)) result["Access-Control-Allow-Origin"] = origin;
  return result;
}
function reply(status: number, body: Record<string, unknown>, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}
function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function normalizeGhanaPhone(value: string): string {
  const digits = value.replace(/[^0-9]/g, "");
  if (digits.length === 10 && digits.startsWith("0")) return "233" + digits.slice(1);
  if (digits.length === 12 && digits.startsWith("233")) return digits;
  return digits;
}
function hasConfirmedGoogleIdentity(user: CompletionAuthUser) {
  const providers = Array.isArray(user.app_metadata?.providers) ? user.app_metadata?.providers as unknown[] : [];
  const identities = Array.isArray(user.identities) ? user.identities : [];
  return Boolean(user.email_confirmed_at) && (
    identities.some((identity) => identity.provider === "google") ||
    user.app_metadata?.provider === "google" ||
    providers.includes("google")
  );
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && !allowed(origin)) return reply(403, { error: "Origin is not allowed." }, null);
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: headers(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > 16_384) return reply(413, { error: "Profile request is too large." }, origin);

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > 16_384) {
      return reply(413, { error: "Profile request is too large." }, origin);
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return reply(400, { error: "Invalid profile request." }, origin);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return reply(400, { error: "Invalid profile request." }, origin);
  }

  const organizationName = clean(body.organizationName, 100);
  const contactPhone = clean(body.contactPhone, 32);
  const momoNumber = clean(body.momoNumber, 32);
  const momoNetwork = clean(body.momoNetwork, 12);
  if (organizationName.length < 2 || contactPhone.replace(/\D/g, "").length < 9 ||
      contactPhone.replace(/\D/g, "").length > 15 || momoNumber.replace(/\D/g, "").length < 9 ||
      momoNumber.replace(/\D/g, "").length > 15 ||
      !["MTN", "Telecel", "AT"].includes(momoNetwork) || body.agreedToTerms !== true) {
    return reply(400, { error: "Check the organization name, phone, MoMo network, and terms acceptance." }, origin);
  }

  const authorizationToken = typeof body.authorizationToken === "string" ? body.authorizationToken : "";
  const authHeader = req.headers.get("authorization") ?? "";
  const accessToken = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return reply(401, { error: "Sign in with Google before completing your organizer profile." }, origin);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return reply(503, { error: "Google profile completion is temporarily unavailable." }, origin);

  const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await publicClient.auth.getUser(accessToken);
  const authUser = authData.user;
  if (authError || !authUser || !authUser.email) {
    return reply(401, { error: "Your Google session is invalid or expired. Sign in again." }, origin);
  }

  const user = {
    id: authUser.id,
    email: authUser.email,
    email_confirmed_at: authUser.email_confirmed_at ?? null,
    invited_at: (authUser as typeof authUser & { invited_at?: string | null }).invited_at ?? null,
    user_metadata: (authUser.user_metadata ?? {}) as Record<string, unknown>,
    app_metadata: (authUser.app_metadata ?? {}) as Record<string, unknown>,
    identities: (authUser.identities ?? []) as Array<{ provider?: string | null; identity_data?: Record<string, unknown> | null }>,
  } satisfies CompletionAuthUser;

  if (!hasConfirmedGoogleIdentity(user)) {
    return reply(403, { error: "A verified Google sign-in is required to complete this organizer profile." }, origin);
  }
  if (!(await verifyGoogleOrganizerSignupToken(authorizationToken, user.email, serviceKey))) {
    return reply(403, { error: "Google signup authorization is invalid, expired, or belongs to another email. Start the Google signup flow again." }, origin);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const profileColumns = "id,email,organization_name,contact_phone,momo_number,momo_network,status,active_contest_limit,paystack_recipient_code,momo_verified_at";
  const { data: currentProfile, error: profileError } = await admin
    .from("organizers").select(profileColumns).eq("id", user.id).maybeSingle();
  if (profileError) {
    console.error("complete-google-organizer-profile: profile lookup failed", profileError.code ?? "unknown");
    return reply(503, { error: "Could not verify your organizer profile. Please try again." }, origin);
  }

  const { data: roleRows, error: roleError } = await admin
    .from("user_roles").select("role").eq("user_id", user.id);
  if (roleError) {
    console.error("complete-google-organizer-profile: role lookup failed", roleError.code ?? "unknown");
    return reply(503, { error: "Could not verify account permissions. Please try again." }, origin);
  }
  const roles = (roleRows ?? []).map((row: { role: string }) => row.role);

  // Do not match records by email alone. The Auth UUID must already own the profile,
  // otherwise Supabase identity linking did not resolve safely and the request is rejected.
  const { data: emailRows, error: emailLookupError } = await admin
    .from("organizers").select("id,email").neq("id", user.id);
  if (emailLookupError) {
    console.error("complete-google-organizer-profile: email conflict lookup failed", emailLookupError.code ?? "unknown");
    return reply(503, { error: "Could not verify this account. Please try again." }, origin);
  }
  const conflictingEmailProfile = (emailRows ?? []).some((row: { id: string; email: string | null }) =>
    (row.email ?? "").trim().toLowerCase() === user.email!.trim().toLowerCase()
  );

  const context = {
    user,
    profile: currentProfile as OrganizerProfileSnapshot | null,
    roles,
    conflictingEmailProfile,
  };
  const mode = classifyGoogleOrganizerCompletion(context);
  if (mode === "reject") {
    if (roles.includes("admin")) {
      return reply(403, { error: "Administrator accounts cannot create or complete organizer profiles." }, origin);
    }
    if (currentProfile?.status === "approved" || currentProfile?.status === "suspended") {
      return reply(403, { error: "This organizer account already exists and cannot be overwritten through Google signup. Use Google sign-in instead." }, origin);
    }
    if (conflictingEmailProfile) {
      return reply(409, { error: "An organizer account already uses this email under a different account ID. No account was linked or changed. Sign in to the original account or contact support." }, origin);
    }
    return reply(403, { error: "This account is not eligible to create or complete an organizer profile." }, origin);
  }

  const normalizedPhone = normalizeGhanaPhone(contactPhone);
  if (normalizedPhone.length < 9 || normalizedPhone.length > 15) {
    return reply(400, { error: "Enter a valid contact phone number." }, origin);
  }

  const { data: phoneRows, error: phoneLookupError } = await admin
    .from("organizers").select("id,contact_phone").neq("id", user.id);
  if (phoneLookupError) {
    console.error("complete-google-organizer-profile: phone lookup failed", phoneLookupError.code ?? "unknown");
    return reply(503, { error: "Could not validate this phone number. Please try again." }, origin);
  }
  const phoneAlreadyUsed = (phoneRows ?? []).some((row: { id: string; contact_phone: string | null }) =>
    normalizeGhanaPhone(row.contact_phone ?? "") === normalizedPhone
  );
  if (phoneAlreadyUsed) {
    return reply(409, { error: "This contact phone number is already linked to another organizer. Use a different number." }, origin);
  }

  const profile = {
    email: user.email!.trim().toLowerCase(),
    organization_name: organizationName,
    contact_phone: contactPhone,
    momo_number: momoNumber,
    momo_network: momoNetwork,
    status: "approved",
  };

  const guarded = await runIfGoogleCompletionAllowed(context, async () => {
    const { data: saved, error: saveError } = await admin
      .from("organizers")
      .insert({ id: user.id, ...profile })
      .select("id")
      .maybeSingle();
    if (saveError || !saved) {
      console.error("complete-google-organizer-profile: new profile insert failed", saveError?.code ?? "no_row");
      return { ok: false as const, status: 409, message: "Could not create this organizer profile. If you already have an account, sign in instead." };
    }

    const { error: roleInsertError } = await admin
      .from("user_roles").insert({ user_id: user.id, role: "organizer" });
    if (roleInsertError) {
      // Do not leave a partially initialized new account. Only remove the just-created profile.
      await admin.from("organizers").delete().eq("id", user.id).eq("status", "approved");
      console.error("complete-google-organizer-profile: organizer role insert failed", roleInsertError.code ?? "unknown");
      return { ok: false as const, status: 503, message: "Organizer setup is temporarily unavailable. Please try again." };
    }
    return { ok: true as const, status: 200, message: "Your organizer profile is approved. Sign in with Google to open Organizer Studio." };
  }, async () => {
    const { data: saved, error: saveError } = await admin
      .from("organizers")
      .update(profile)
      .eq("id", user.id)
      .eq("status", "pending")
      .eq("organization_name", PENDING_INVITE_ORGANIZATION_NAME)
      .eq("contact_phone", "")
      .eq("momo_number", "")
      .eq("active_contest_limit", 4)
      .is("paystack_recipient_code", null)
      .is("momo_verified_at", null)
      .select("id")
      .maybeSingle();
    if (saveError || !saved) {
      console.error("complete-google-organizer-profile: guarded invite update failed", saveError?.code ?? "no_eligible_row");
      return { ok: false as const, status: 409, message: "The unfinished invitation is no longer eligible. No existing organizer profile was overwritten." };
    }
    return { ok: true as const, status: 200, message: "Your organizer profile is approved. Sign in with Google to open Organizer Studio." };
  });

  if (!guarded.allowed) return reply(403, { error: guarded.reason }, origin);
  if (!guarded.value.ok) return reply(guarded.value.status, { error: guarded.value.message }, origin);
  return reply(200, { success: true, mode: guarded.mode, message: guarded.value.message }, origin);
});

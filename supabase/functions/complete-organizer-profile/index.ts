import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { screenPassword, passwordPolicyStatus, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES } from "../_shared/passwordSecurity.ts";
import { isGenuineUnfinishedInvite, PENDING_INVITE_ORGANIZATION_NAME, runIfGenuineUnfinishedInvite } from "../_shared/organizerProfileCompletion.ts";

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
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json",
  };
  if (origin && allowed(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
function reply(status: number, body: Record<string, unknown>, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}
function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function normalizeGhanaPhone(value: string): string {
  const digits = value.replace(/[^0-9]/g, "");
  if (digits.length === 10 && digits.startsWith("0")) return `233${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("233")) return digits;
  return digits;
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && !allowed(origin)) return reply(403, { error: "Origin is not allowed." }, null);
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: headers(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return reply(503, { error: "Profile completion is temporarily unavailable." }, origin);

  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return reply(401, { error: "Verify your email and sign in to complete your organizer profile." }, origin);

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > 16_384) return reply(413, { error: "Profile request is too large." }, origin);
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reply(400, { error: "Invalid profile request." }, origin);
    body = parsed as Record<string, unknown>;
  } catch {
    return reply(400, { error: "Invalid profile request." }, origin);
  }

  const password = typeof body.password === "string" ? body.password : "";
  const organizationName = clean(body.organizationName, 100);
  const contactPhone = clean(body.contactPhone, 32);
  const momoNumber = clean(body.momoNumber, 32);
  const momoNetwork = clean(body.momoNetwork, 12);
  const phoneDigits = contactPhone.replace(/\D/g, "");
  const momoDigits = momoNumber.replace(/\D/g, "");
  if (organizationName.length < 2 || phoneDigits.length < 9 || phoneDigits.length > 15 ||
      momoDigits.length < 9 || momoDigits.length > 15 || !["MTN", "Telecel", "AT"].includes(momoNetwork) ||
      body.agreedToTerms !== true) {
    return reply(400, { error: "Check the organization name, phone, MoMo network, and terms acceptance." }, origin);
  }

  const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await publicClient.auth.getUser(token);
  const user = authData.user;
  // A valid authenticated session is required, but a confirmed email alone is not
  // sufficient. The server-side invite marker and untouched trigger-created profile below
  // are the source of truth for completion eligibility.
  if (authError || !user || !user.email) {
    return reply(401, { error: "Verify your email invitation before completing your organizer profile." }, origin);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Load identity, roles and profile before changing the password or any profile field.
  const { data: existing, error: lookupError } = await admin
    .from("organizers")
    .select("id,email,organization_name,contact_phone,momo_number,momo_network,status,active_contest_limit,paystack_recipient_code,momo_verified_at")
    .eq("id", user.id)
    .maybeSingle();
  if (lookupError) {
    console.error("complete-organizer-profile: profile lookup failed", lookupError.code ?? "unknown");
    return reply(503, { error: "Could not verify the organizer invitation. Please try again." }, origin);
  }

  const { data: roleRows, error: roleError } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  if (roleError) {
    console.error("complete-organizer-profile: role lookup failed", roleError.code ?? "unknown");
    return reply(503, { error: "Could not verify account permissions. Please try again." }, origin);
  }
  const roles = (roleRows ?? []).map((row: { role: string }) => row.role);
  const completionUser = {
    id: user.id,
    email: user.email,
    email_confirmed_at: user.email_confirmed_at ?? null,
    invited_at: (user as typeof user & { invited_at?: string | null }).invited_at ?? null,
    user_metadata: (user.user_metadata ?? {}) as Record<string, unknown>,
    app_metadata: (user.app_metadata ?? {}) as Record<string, unknown>,
  };
  const context = {
    user: completionUser,
    profile: existing as import("../_shared/organizerProfileCompletion.ts").OrganizerProfileSnapshot | null,
    roles,
  };

  // Admins, approved/suspended organizers, arbitrary confirmed accounts and changed
  // profiles are rejected here, before updateUserById can change any password.
  if (roles.includes("admin")) {
    return reply(403, { error: "Administrator accounts cannot complete organizer profiles." }, origin);
  }
  if (!isGenuineUnfinishedInvite(context)) {
    return reply(403, { error: "Only a genuine unfinished organizer invitation can complete this profile." }, origin);
  }


  // Reject ineligible accounts before any password mutation or password-screening request.
  const passwordPolicy = passwordPolicyStatus(password);
  if (passwordPolicy === "too_short") return reply(400, { error: "Use a password with at least " + MIN_PASSWORD_LENGTH + " characters." }, origin);
  if (passwordPolicy === "too_long") return reply(400, { error: "Use a password no longer than " + MAX_PASSWORD_BYTES + " UTF-8 bytes." }, origin);
  if (passwordPolicy === "weak") return reply(400, { error: "Use uppercase and lowercase letters, a number, and a symbol." }, origin);
  const passwordStatus = await screenPassword(password);
  if (passwordStatus === "compromised") return reply(400, { error: "This password has appeared in known data breaches. Choose another password." }, origin);
  if (passwordStatus !== "safe") return reply(503, { error: "We could not check this password against the breach database. Your password has not been saved. Try again shortly." }, origin);

  // The database trigger is the final concurrent-request guard. Run all validation before
  // the first mutation and only update the exact untouched placeholder row.
  const normalizedPhone = normalizeGhanaPhone(contactPhone);
  if (normalizedPhone.length < 9 || normalizedPhone.length > 15) {
    return reply(400, { error: "Enter a valid contact phone number." }, origin);
  }

  const { data: phoneRows, error: phoneLookupError } = await admin
    .from("organizers").select("id,contact_phone").neq("id", user.id);
  if (phoneLookupError) {
    console.error("complete-organizer-profile: phone lookup failed", phoneLookupError.code ?? "unknown");
    return reply(503, { error: "Could not validate this phone number. Please try again." }, origin);
  }
  const phoneAlreadyUsed = (phoneRows ?? []).some((row: { id: string; contact_phone: string | null }) =>
    normalizeGhanaPhone(row.contact_phone ?? "") === normalizedPhone
  );
  if (phoneAlreadyUsed) {
    return reply(409, { error: "This contact phone number is already linked to another organizer. Use a different number." }, origin);
  }

  const profile = {
    email: user.email.toLowerCase(),
    organization_name: organizationName,
    contact_phone: contactPhone,
    momo_number: momoNumber,
    momo_network: momoNetwork,
    status: "approved",
  };

  const guardedResult = await runIfGenuineUnfinishedInvite(context, async () => {
    // Re-read Auth, roles and the placeholder immediately before the first mutation to
    // narrow the window for a simultaneous admin approval/suspension or role change.
    const { data: freshAuthResult, error: freshAuthError } = await admin.auth.admin.getUserById(user.id);
    if (freshAuthError || !freshAuthResult?.user) {
      return { ok: false as const, status: 503, message: "Could not re-verify the invitation. Please try again." };
    }
    const freshUserRecord = freshAuthResult.user;
    const freshUser = {
      id: freshUserRecord.id,
      email: freshUserRecord.email,
      email_confirmed_at: freshUserRecord.email_confirmed_at ?? null,
      invited_at: (freshUserRecord as typeof freshUserRecord & { invited_at?: string | null }).invited_at ?? null,
      user_metadata: (freshUserRecord.user_metadata ?? {}) as Record<string, unknown>,
      app_metadata: (freshUserRecord.app_metadata ?? {}) as Record<string, unknown>,
    };
    const { data: freshProfile, error: freshProfileError } = await admin
      .from("organizers")
      .select("id,email,organization_name,contact_phone,momo_number,momo_network,status,active_contest_limit,paystack_recipient_code,momo_verified_at")
      .eq("id", user.id)
      .maybeSingle();
    const { data: freshRoleRows, error: freshRoleError } = await admin
      .from("user_roles").select("role").eq("user_id", user.id);
    if (freshProfileError || freshRoleError) {
      return { ok: false as const, status: 503, message: "Could not re-verify account permissions. Please try again." };
    }
    const freshRoles = (freshRoleRows ?? []).map((row: { role: string }) => row.role);
    if (freshRoles.includes("admin")) {
      return { ok: false as const, status: 403, message: "Administrator accounts cannot complete organizer profiles." };
    }
    const freshContext = {
      user: freshUser,
      profile: freshProfile as import("../_shared/organizerProfileCompletion.ts").OrganizerProfileSnapshot | null,
      roles: freshRoles,
    };
    if (!isGenuineUnfinishedInvite(freshContext)) {
      return { ok: false as const, status: 409, message: "The invitation is no longer eligible for completion. No existing organizer profile was overwritten." };
    }

    const { error: passwordUpdateError } = await admin.auth.admin.updateUserById(user.id, { password });
    if (passwordUpdateError) {
      console.error("complete-organizer-profile: password update failed", passwordUpdateError.code ?? "unknown");
      return { ok: false as const, status: 503, message: "Could not set your password. Please try again." };
    }

    const { data: saved, error: writeError } = await admin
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

    if (writeError || !saved) {
      console.error("complete-organizer-profile: guarded profile save failed", writeError?.code ?? "no_eligible_row");
      return { ok: false as const, status: 409, message: "The invitation is no longer eligible for completion. No organizer profile was overwritten." };
    }
    return { ok: true as const, status: 200, message: "Your organizer account is approved. You can now sign in to Organizer Studio." };
  });

  if (!guardedResult.allowed) {
    return reply(403, { error: guardedResult.reason }, origin);
  }
  if (!guardedResult.value.ok) {
    return reply(guardedResult.value.status, { error: guardedResult.value.message }, origin);
  }
  return reply(200, { success: true, message: guardedResult.value.message }, origin);
});

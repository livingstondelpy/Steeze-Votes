import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { screenPassword, passwordPolicyStatus, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES } from "../_shared/passwordSecurity.ts";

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

  const passwordPolicy = passwordPolicyStatus(password);
  if (passwordPolicy === "too_short") return reply(400, { error: `Use a password with at least ${MIN_PASSWORD_LENGTH} characters.` }, origin);
  if (passwordPolicy === "too_long") return reply(400, { error: `Use a password no longer than ${MAX_PASSWORD_BYTES} UTF-8 bytes.` }, origin);
  if (passwordPolicy === "weak") return reply(400, { error: "Use uppercase and lowercase letters, a number, and a symbol." }, origin);
  const passwordStatus = await screenPassword(password);
  if (passwordStatus === "compromised") return reply(400, { error: "This password has appeared in known data breaches. Choose another password." }, origin);
  if (passwordStatus !== "safe") return reply(503, { error: "We could not check this password against the breach database. Your password has not been saved. Try again shortly." }, origin);

  const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await publicClient.auth.getUser(token);
  const user = authData.user;
  // A valid authenticated session proves the invite link was consumed. Some Supabase
  // invite flows establish that session before email_confirmed_at is populated, so
  // accept only the server-managed invited_at marker plus our invite-flow metadata
  // as the alternative proof. Never accept a generic authenticated account here.
  const verifiedInviteSession = Boolean(
    user?.invited_at && user.user_metadata?.organizer_profile_pending === true
  );
  if (authError || !user || !user.email || (!user.email_confirmed_at && !verifiedInviteSession)) {
    return reply(401, { error: "Verify ownership of your email address before completing your organizer profile." }, origin);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: passwordUpdateError } = await admin.auth.admin.updateUserById(user.id, { password });
  if (passwordUpdateError) {
    console.error("complete-organizer-profile: password update failed", passwordUpdateError.code ?? "unknown");
    return reply(503, { error: "Could not set your password. Please try again." }, origin);
  }

  const { data: existing, error: lookupError } = await admin
    .from("organizers").select("id,status").eq("id", user.id).maybeSingle();
  if (lookupError) {
    console.error("complete-organizer-profile: profile lookup failed", lookupError.code ?? "unknown");
    return reply(503, { error: "Could not save your organizer profile. Please try again." }, origin);
  }

  const normalizedPhone = normalizeGhanaPhone(contactPhone);
  if (normalizedPhone.length < 9 || normalizedPhone.length > 15) {
    return reply(400, { error: "Enter a valid contact phone number." }, origin);
  }

  // Friendly pre-check; a database trigger also enforces this under concurrent requests.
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
  const write = existing
    ? await admin.from("organizers").update(profile).eq("id", user.id).select("id").maybeSingle()
    : await admin.from("organizers").insert({ id: user.id, ...profile }).select("id").maybeSingle();
  if (write.error || !write.data) {
    if (write.error?.code === "23505") {
      return reply(409, { error: "This email or contact phone number is already registered. Sign in to your existing account or use different details." }, origin);
    }
    console.error("complete-organizer-profile: profile save failed", write.error?.code ?? "no_row");
    return reply(503, { error: "Could not save your organizer profile. Please try again." }, origin);
  }
  return reply(200, { success: true, message: "Your organizer account is approved. You can now sign in to Organizer Studio." }, origin);
});

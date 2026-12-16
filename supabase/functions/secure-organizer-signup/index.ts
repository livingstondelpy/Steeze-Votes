import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hmacSha256Hex } from "../_shared/passwordSecurity.ts";

const GENERIC_SUCCESS = {
  success: true,
  message: "If registration can proceed, a confirmation email will be sent. Check your inbox and spam folder. If no email arrives after a few minutes, retry or contact support. Your organizer profile remains pending until an administrator approves it.",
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
function cleanString(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
async function hashBucket(secret: string, value: string) {
  return await hmacSha256Hex(secret, value);
}
function getClientIp(req: Request): string | null {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  // Reverse proxies append their observed client address to this chain; use the last value.
  const forwarded = req.headers.get("x-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean).at(-1);
  const ip = cfIp || realIp || forwarded || "";
  return ip.length > 0 && ip.length <= 128 ? ip : null;
}
function isDuplicateEmail(error: { status?: number; code?: string; message?: string }) {
  return /already registered|already exists|email_exists|user already/i.test(error.message ?? "") || error.code === "email_exists";
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && !isAllowedOrigin(origin)) return reply(403, { error: "Origin is not allowed." }, null);
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: makeHeaders(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > 16_384) return reply(413, { error: "Registration request is too large." }, origin);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return reply(503, { error: "Organizer registration is not configured." }, origin, "10");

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

  const email = cleanString(body.email, 254).toLowerCase();
  const organizationName = cleanString(body.organizationName, 100);
  const contactPhone = cleanString(body.contactPhone, 32);
  const momoNumber = cleanString(body.momoNumber, 32);
  const momoNetwork = cleanString(body.momoNetwork, 12);
  const phoneDigits = contactPhone.replace(/\D/g, "");
  const momoDigits = momoNumber.replace(/\D/g, "");

  if (!validEmail(email)) {
    return reply(400, { error: "Enter a valid email address." }, origin);
  }

  const clientIp = getClientIp(req);
  if (!clientIp) return reply(503, { error: "We could not safely verify this registration request. Please try again shortly." }, origin, "60");

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const ipKey = `ip:${await hashBucket(serviceKey, clientIp)}`;
  const emailKey = `email:${await hashBucket(serviceKey, email)}`;
  const { data: rateAllowed, error: rateLimitError } = await admin.rpc("consume_secure_signup_rate_limit", {
    p_ip_key: ipKey,
    p_email_key: emailKey,
  });
  if (rateLimitError) {
    console.error("secure-organizer-signup: rate limit check unavailable", rateLimitError.code ?? "unknown");
    return reply(503, { error: "Registration security checks are temporarily unavailable. No account was created; try again shortly." }, origin, "60");
  }
  if (rateAllowed !== true) {
    return reply(429, { error: "Too many registration attempts. Please wait before trying again." }, origin, "900");
  }


  const publicAuth = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Never accept a password or sensitive organizer metadata before email ownership is proven.
  // Supabase sends an invite link; the verified user sets their password and payout details afterward.
  const redirectTo = `${origin ?? Deno.env.get("APP_ORIGIN") ?? "https://steezevotes.vercel.app"}/organizer?complete=1`;
  const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo,
    data: { account_type: "organizer", organizer_profile_pending: true },
  });

  if (inviteError && !isDuplicateEmail(inviteError)) {
    console.error("secure-organizer-signup: invite failed", inviteError.code ?? inviteError.status ?? "unknown");
    return reply(503, { error: "Could not complete registration. Please try again shortly." }, origin, "10");
  }

  // Do not resend an invite for duplicate addresses. In particular, never send a confirmation
  // email for an existing unconfirmed account whose password may have been chosen by someone else.
  // Duplicate and new addresses receive the same response to reduce account enumeration.
  return reply(202, GENERIC_SUCCESS, origin);
});

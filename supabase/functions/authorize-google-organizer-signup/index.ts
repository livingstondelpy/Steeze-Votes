import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getTrustedClientIp } from "../_shared/organizerSignupSecurity.ts";
import { authorizeGoogleOrganizerSignup } from "../_shared/organizerProfileCompletion.ts";

const FIXED_ORIGINS = new Set([
  "https://steezevotes.vercel.app",
  "https://www.steezevotes.vercel.app",
]);
const DEPLOYMENT_ORIGIN = /^https:\/\/steezevotes(?:-[a-z0-9-]+)?-livingstondelpys-projects\.vercel\.app$/i;

function isAllowedOrigin(origin: string) {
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
  if (origin && isAllowedOrigin(origin)) result["Access-Control-Allow-Origin"] = origin;
  return result;
}

function reply(status: number, body: Record<string, unknown>, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && !isAllowedOrigin(origin)) return reply(403, { error: "Origin is not allowed." }, null);
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: headers(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." }, origin);

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > 8_192) return reply(413, { error: "Google signup request is too large." }, origin);

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > 8_192) {
      return reply(413, { error: "Google signup request is too large." }, origin);
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return reply(400, { error: "Invalid Google signup request." }, origin);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return reply(400, { error: "Invalid Google signup request." }, origin);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    return reply(503, { error: "Google signup security checks are temporarily unavailable." }, origin);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await authorizeGoogleOrganizerSignup({
    email: typeof body.email === "string" ? body.email : "",
    clientIp: getTrustedClientIp(req.headers),
    agreedToTerms: body.agreedToTerms,
    secret: serviceKey,
    consumeRateLimit: async (pIpKey, pEmailKey) => {
      const { data, error } = await admin.rpc("consume_secure_signup_rate_limit", {
        p_ip_key: pIpKey,
        p_email_key: pEmailKey,
      });
      if (error) {
        console.error("authorize-google-organizer-signup: rate-limit check failed", error.code ?? "unknown");
        throw new Error("Rate-limit service unavailable");
      }
      return data === true;
    },
  });

  if (!result.ok) {
    if (result.reason === "invalid_email" || result.reason === "terms_required") {
      return reply(400, {
        error: result.reason === "invalid_email"
          ? "Enter a valid email address."
          : "Accept the Organizer Terms & Conditions before signing up with Google.",
      }, origin);
    }
    if (result.reason === "rate_limited") {
      return reply(429, { error: "Too many signup attempts. Please wait 15 minutes before trying again." }, origin);
    }
    if (result.reason === "untrusted_ip") {
      return reply(503, { error: "We could not safely verify this signup request. Please try again shortly." }, origin);
    }
    return reply(503, { error: "Google signup security checks are temporarily unavailable. Please try again shortly." }, origin);
  }

  return reply(200, {
    success: true,
    normalizedEmail: result.normalizedEmail,
    authorizationToken: result.authorizationToken,
    expiresInSeconds: 600,
  }, origin);
});

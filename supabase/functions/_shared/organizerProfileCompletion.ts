import { hmacSha256Hex } from "./passwordSecurity.ts";
import { isTermsAccepted, validOrganizerEmail } from "./organizerSignupSecurity.ts";

export const PENDING_INVITE_ORGANIZATION_NAME = "Pending email verification";
export const GOOGLE_SIGNUP_TOKEN_TTL_MS = 10 * 60 * 1000;

export interface CompletionAuthUser {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  invited_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
  identities?: Array<{
    provider?: string | null;
    identity_data?: Record<string, unknown> | null;
  }> | null;
}

export interface OrganizerProfileSnapshot {
  id: string;
  email?: string | null;
  organization_name?: string | null;
  contact_phone?: string | null;
  momo_number?: string | null;
  momo_network?: string | null;
  status?: string | null;
  active_contest_limit?: number | null;
  paystack_recipient_code?: string | null;
  momo_verified_at?: string | null;
}

export interface InviteCompletionContext {
  user: CompletionAuthUser;
  profile: OrganizerProfileSnapshot | null;
  roles: string[];
}

/**
 * Require server-side invite evidence, the organizer role, and the exact untouched
 * placeholder profile created by the auth.users trigger. user_metadata alone is not
 * trusted because an authenticated user can change user_metadata.
 */
export function isGenuineUnfinishedInvite(context: InviteCompletionContext): boolean {
  const { user, profile, roles } = context;
  if (!profile || !user.id || !user.email || !user.invited_at) return false;
  if (roles.includes("admin") || !roles.includes("organizer")) return false;
  if (user.user_metadata?.account_type !== "organizer") return false;
  if (user.user_metadata?.organizer_profile_pending !== true) return false;
  if (profile.id !== user.id || profile.status !== "pending") return false;
  if (profile.email?.trim().toLowerCase() !== user.email.trim().toLowerCase()) return false;
  if (profile.organization_name !== PENDING_INVITE_ORGANIZATION_NAME) return false;
  if ((profile.contact_phone ?? "").trim() !== "" || (profile.momo_number ?? "").trim() !== "") return false;
  if (profile.active_contest_limit !== 4) return false;
  if (profile.paystack_recipient_code != null || profile.momo_verified_at != null) return false;
  return true;
}

export type GuardResult<T> =
  | { allowed: true; value: T }
  | { allowed: false; reason: string };

/** The mutation callback is never invoked unless this is a genuine unfinished invite. */
export async function runIfGenuineUnfinishedInvite<T>(
  context: InviteCompletionContext,
  action: () => Promise<T>,
): Promise<GuardResult<T>> {
  if (context.roles.includes("admin")) {
    return { allowed: false, reason: "Administrator accounts cannot complete organizer profiles." };
  }
  if (!isGenuineUnfinishedInvite(context)) {
    return { allowed: false, reason: "Only a genuine unfinished organizer invitation can complete this profile." };
  }
  return { allowed: true, value: await action() };
}

export type GoogleCompletionMode = "create_new" | "finish_invite" | "reject";

function hasGoogleIdentity(user: CompletionAuthUser): boolean {
  const identities = Array.isArray(user.identities) ? user.identities : [];
  const providers = Array.isArray(user.app_metadata?.providers)
    ? user.app_metadata?.providers as unknown[]
    : [];
  return identities.some((identity) => identity.provider === "google") ||
    user.app_metadata?.provider === "google" ||
    providers.includes("google");
}

/** Email equality alone never links records: another UUID with the same email is rejected. */
export function classifyGoogleOrganizerCompletion(input: {
  user: CompletionAuthUser;
  profile: OrganizerProfileSnapshot | null;
  roles: string[];
  conflictingEmailProfile: boolean;
}): GoogleCompletionMode {
  const { user, profile, roles, conflictingEmailProfile } = input;
  if (!user.id || !user.email || !user.email_confirmed_at || !hasGoogleIdentity(user)) return "reject";
  if (roles.includes("admin") || conflictingEmailProfile) return "reject";

  if (profile) {
    if (profile.status === "approved" || profile.status === "suspended") return "reject";
    return isGenuineUnfinishedInvite({ user, profile, roles }) ? "finish_invite" : "reject";
  }
  if (user.invited_at || user.user_metadata?.organizer_profile_pending === true || roles.length > 0) return "reject";
  return "create_new";
}

function encodeBase64UrlBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64UrlBytes(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

async function signTokenPayload(secret: string, encodedPayload: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encodedPayload)));
}

export async function createGoogleOrganizerSignupToken(
  email: string,
  secret: string,
  now = Date.now(),
  nonce = crypto.randomUUID(),
): Promise<string> {
  const payload = {
    purpose: "steezevotes-google-organizer-signup",
    email: email.trim().toLowerCase(),
    termsAccepted: true,
    expiresAt: now + GOOGLE_SIGNUP_TOKEN_TTL_MS,
    nonce,
  };
  const encodedPayload = encodeBase64UrlBytes(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await signTokenPayload(secret, encodedPayload);
  return encodedPayload + "." + encodeBase64UrlBytes(signature);
}

export async function verifyGoogleOrganizerSignupToken(
  token: string,
  email: string,
  secret: string,
  now = Date.now(),
): Promise<boolean> {
  if (!token || token.length > 4096 || !secret) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encodedPayload, encodedSignature] = parts;
  const suppliedSignature = decodeBase64UrlBytes(encodedSignature);
  if (!suppliedSignature) return false;
  const expectedSignature = await signTokenPayload(secret, encodedPayload);
  if (suppliedSignature.length !== expectedSignature.length) return false;
  let diff = 0;
  for (let i = 0; i < expectedSignature.length; i += 1) diff |= suppliedSignature[i] ^ expectedSignature[i];
  if (diff !== 0) return false;

  const payloadBytes = decodeBase64UrlBytes(encodedPayload);
  if (!payloadBytes) return false;
  try {
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as Record<string, unknown>;
    return payload.purpose === "steezevotes-google-organizer-signup" &&
      payload.termsAccepted === true &&
      typeof payload.expiresAt === "number" &&
      payload.expiresAt > now &&
      payload.expiresAt <= now + GOOGLE_SIGNUP_TOKEN_TTL_MS &&
      typeof payload.nonce === "string" &&
      payload.nonce.length > 0 &&
      typeof payload.email === "string" &&
      payload.email === email.trim().toLowerCase();
  } catch {
    return false;
  }
}

export interface GoogleSignupAuthorizationInput {
  email: string;
  clientIp: string | null;
  agreedToTerms: unknown;
  secret: string;
  now?: number;
  consumeRateLimit: (pIpKey: string, pEmailKey: string) => Promise<boolean>;
}

export type GoogleSignupAuthorizationResult =
  | { ok: true; normalizedEmail: string; authorizationToken: string }
  | { ok: false; reason: "invalid_email" | "terms_required" | "untrusted_ip" | "not_configured" | "rate_limited" | "rate_limit_unavailable" };

/** Shared bucket derivation used by both email invitations and Google signup. */
export async function createOrganizerSignupRateLimitKeys(secret: string, clientIp: string, email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const [ipDigest, emailDigest] = await Promise.all([
    hmacSha256Hex(secret, clientIp),
    hmacSha256Hex(secret, normalizedEmail),
  ]);
  return {
    pIpKey: "ip:" + ipDigest,
    pEmailKey: "email:" + emailDigest,
  };
}

/**
 * Uses the same HMAC bucket names and DB-backed 15-minute limits as invitation signup:
 * max 10 requests per trusted IP and max 3 per normalized email. The signed token ties
 * completion to the email rate-limited before OAuth begins.
 */
export async function authorizeGoogleOrganizerSignup(
  input: GoogleSignupAuthorizationInput,
): Promise<GoogleSignupAuthorizationResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!validOrganizerEmail(normalizedEmail)) return { ok: false, reason: "invalid_email" };
  if (!isTermsAccepted(input.agreedToTerms)) return { ok: false, reason: "terms_required" };
  if (!input.clientIp || input.clientIp.trim().length === 0 || input.clientIp.length > 128) {
    return { ok: false, reason: "untrusted_ip" };
  }
  if (!input.secret) return { ok: false, reason: "not_configured" };

  const keys = await createOrganizerSignupRateLimitKeys(input.secret, input.clientIp, normalizedEmail);

  let allowed: boolean;
  try {
    allowed = await input.consumeRateLimit(keys.pIpKey, keys.pEmailKey);
  } catch {
    return { ok: false, reason: "rate_limit_unavailable" };
  }
  if (!allowed) return { ok: false, reason: "rate_limited" };

  return {
    ok: true,
    normalizedEmail,
    authorizationToken: await createGoogleOrganizerSignupToken(
      normalizedEmail,
      input.secret,
      input.now ?? Date.now(),
    ),
  };
}


export type GoogleGuardResult<T> =
  | { allowed: true; mode: "create_new" | "finish_invite"; value: T }
  | { allowed: false; reason: string };

/** The create/update callbacks are never called for admins or existing approved/suspended profiles. */
export async function runIfGoogleCompletionAllowed<T>(
  input: {
    user: CompletionAuthUser;
    profile: OrganizerProfileSnapshot | null;
    roles: string[];
    conflictingEmailProfile: boolean;
  },
  createNew: () => Promise<T>,
  finishInvite: () => Promise<T>,
): Promise<GoogleGuardResult<T>> {
  const mode = classifyGoogleOrganizerCompletion(input);
  if (mode === "reject") {
    if (input.roles.includes("admin")) {
      return { allowed: false, reason: "Administrator accounts cannot complete organizer profiles." };
    }
    if (input.profile?.status === "approved" || input.profile?.status === "suspended") {
      return { allowed: false, reason: "Existing organizer profiles cannot be completed or overwritten through Google sign-up." };
    }
    return { allowed: false, reason: "This Google account is not eligible to create or complete an organizer profile." };
  }
  return {
    allowed: true,
    mode,
    value: mode === "create_new" ? await createNew() : await finishInvite(),
  };
}

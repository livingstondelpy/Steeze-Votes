import { hmacSha256Hex } from "./passwordSecurity.ts";

/** Pure security helpers for organizer invitation signup; kept runtime-independent for unit tests. */
export function validOrganizerEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function getTrustedClientIp(headers: Headers): string | null {
  // Trust only the platform's Cloudflare-observed address. Forwarded headers can be spoofed by clients.
  const ip = headers.get("cf-connecting-ip")?.trim() ?? "";
  return ip.length > 0 && ip.length <= 128 ? ip : null;
}

export function isDuplicateAuthEmail(error: { status?: number; code?: string; message?: string }): boolean {
  return /already registered|already exists|email_exists|user already/i.test(error.message ?? "") ||
    error.code === "email_exists";
}

export function isTermsAccepted(value: unknown): boolean {
  return value === true;
}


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

/** Pure security helpers for organizer invitation signup; kept runtime-independent for unit tests. */
export function validOrganizerEmail(value: string): boolean {
  return value.length <= 254 && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(value);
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

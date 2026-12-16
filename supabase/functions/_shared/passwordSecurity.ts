/**
 * Server-side password screening for the controlled organizer-registration path.
 * Only the first five SHA-1 characters leave this runtime (Pwned Passwords k-anonymity).
 */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export type PasswordScreenStatus = "safe" | "too_short" | "too_long" | "compromised" | "unavailable";

export async function sha1Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function parsePwnedRangeResponse(sha1Hash: string, body: string): number {
  if (!/^[0-9A-F]{40}$/i.test(sha1Hash)) return 0;
  const expectedSuffix = sha1Hash.slice(5).toUpperCase();
  for (const line of body.split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    if (line.slice(0, separator).trim().toUpperCase() !== expectedSuffix) continue;
    const count = Number(line.slice(separator + 1).trim());
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
  }
  return 0;
}

export async function screenPassword(
  password: string,
  fetcher: typeof fetch = fetch,
): Promise<PasswordScreenStatus> {
  if (password.length < MIN_PASSWORD_LENGTH) return "too_short";
  if (password.length > MAX_PASSWORD_LENGTH) return "too_long";
  try {
    const hash = await sha1Hex(password);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5_000);
    try {
      const response = await fetcher(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
        method: "GET",
        headers: { "Add-Padding": "true" },
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal,
      });
      if (!response.ok) return "unavailable";
      return parsePwnedRangeResponse(hash, await response.text()) > 0 ? "compromised" : "safe";
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return "unavailable";
  }
}

/** HMAC key derivation keeps raw IP addresses and email addresses out of the rate-limit table. */
export async function hmacSha256Hex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

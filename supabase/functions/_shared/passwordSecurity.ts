/**
 * Server-side password screening for the controlled organizer-registration path.
 * Only the first five SHA-1 characters leave this runtime (Pwned Passwords k-anonymity).
 */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72;
export type PasswordScreenStatus = "safe" | "too_short" | "too_long" | "weak" | "compromised" | "unavailable";

export function passwordPolicyStatus(password: string): "safe" | "too_short" | "too_long" | "weak" {
  if (password.length < MIN_PASSWORD_LENGTH) return "too_short";
  if (new TextEncoder().encode(password).byteLength > MAX_PASSWORD_BYTES) return "too_long";
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) return "weak";
  return "safe";
}

export async function sha1Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function parsePwnedRangeResponse(sha1Hash: string, body: string): number | null {
  if (!/^[0-9A-F]{40}$/i.test(sha1Hash)) return null;
  const expectedSuffix = sha1Hash.slice(5).toUpperCase();
  let matchedCount = 0;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator < 0) return null;
    const suffix = line.slice(0, separator).trim().toUpperCase();
    const rawCount = line.slice(separator + 1).trim();
    if (!/^[0-9A-F]{35}$/.test(suffix) || !/^\d+$/.test(rawCount)) return null;
    const count = Number(rawCount);
    if (!Number.isSafeInteger(count)) return null;
    if (suffix === expectedSuffix) matchedCount = count;
  }
  return matchedCount;
}

export async function screenPassword(
  password: string,
  fetcher: typeof fetch = fetch,
): Promise<PasswordScreenStatus> {
  const policy = passwordPolicyStatus(password);
  if (policy !== "safe") return policy;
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
      const count = parsePwnedRangeResponse(hash, await response.text());
      if (count === null) return "unavailable";
      return count > 0 ? "compromised" : "safe";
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

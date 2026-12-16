/**
 * Password screening for Steeze Votes.
 *
 * Pwned Passwords uses k-anonymity: the browser hashes the candidate password
 * locally and sends only the first five SHA-1 characters to the external API.
 * The full password and full hash are never sent to Have I Been Pwned.
 *
 * This helper provides client-side UX checks for the password-reset form.
 * Organizer signup is screened authoritatively by the server-side Edge Function.
 * Direct Supabase Auth API calls remain a separate enforcement boundary; this
 * helper alone is not equivalent to Auth-wide leaked-password protection.
 */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

export type PasswordSecurityStatus =
  | 'safe'
  | 'too_short'
  | 'too_long'
  | 'compromised'
  | 'unavailable';

export interface PasswordSecurityResult {
  status: PasswordSecurityStatus;
}

export async function sha1Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto is unavailable in this browser.');
  }

  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('').toUpperCase();
}

/**
 * Parse a Pwned Passwords range response. Entries with a count of zero are
 * API padding and must not be treated as compromised passwords.
 */
export function getPwnedPasswordCount(sha1Hash: string, responseBody: string): number {
  if (!/^[0-9A-F]{40}$/i.test(sha1Hash)) return 0;

  const expectedSuffix = sha1Hash.slice(5).toUpperCase();
  for (const line of responseBody.split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator < 0) continue;

    const suffix = line.slice(0, separator).trim().toUpperCase();
    if (suffix !== expectedSuffix) continue;

    const count = Number(line.slice(separator + 1).trim());
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
  }

  return 0;
}

export async function checkPasswordSecurity(
  password: string,
  fetcher: typeof fetch = globalThis.fetch
): Promise<PasswordSecurityResult> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { status: 'too_short' };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return { status: 'too_long' };
  }

  try {
    const hash = await sha1Hex(password);
    const prefix = hash.slice(0, 5);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);

    try {
      const response = await fetcher(`https://api.pwnedpasswords.com/range/${prefix}`, {
        method: 'GET',
        headers: { 'Add-Padding': 'true' },
        cache: 'no-store',
        credentials: 'omit',
        signal: controller.signal,
      });

      if (!response.ok) return { status: 'unavailable' };

      const responseBody = await response.text();
      return {
        status: getPwnedPasswordCount(hash, responseBody) > 0 ? 'compromised' : 'safe',
      };
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    // Fail closed: an outage must not silently approve an unchecked password.
    return { status: 'unavailable' };
  }
}

export function passwordSecurityMessage(status: PasswordSecurityStatus): string {
  switch (status) {
    case 'too_short':
      return `Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`;
    case 'too_long':
      return `Use a password no longer than ${MAX_PASSWORD_LENGTH} characters.`;
    case 'compromised':
      return 'This password has appeared in known data breaches. Please choose a different password.';
    case 'unavailable':
      return 'We could not check this password against the breach database. Your password has not been saved. Please try again shortly.';
    case 'safe':
      return '';
  }
}

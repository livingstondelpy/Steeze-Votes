/**
 * Password screening for Steeze Votes.
 * The server-side organizer signup function is authoritative; this helper mirrors
 * policy checks for browser UX and password-reset forms.
 */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72;

export type PasswordSecurityStatus =
  | 'safe'
  | 'too_short'
  | 'too_long'
  | 'weak'
  | 'compromised'
  | 'unavailable';

export interface PasswordSecurityResult { status: PasswordSecurityStatus; }

export function passwordPolicyStatus(password: string): 'safe' | 'too_short' | 'too_long' | 'weak' {
  if (password.length < MIN_PASSWORD_LENGTH) return 'too_short';
  if (new TextEncoder().encode(password).byteLength > MAX_PASSWORD_BYTES) return 'too_long';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) return 'weak';
  return 'safe';
}

export async function sha1Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto is unavailable in this browser.');
  const digest = await globalThis.crypto.subtle.digest('SHA-1', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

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
  const policy = passwordPolicyStatus(password);
  if (policy !== 'safe') return { status: policy };
  try {
    const hash = await sha1Hex(password);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetcher(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
        method: 'GET', headers: { 'Add-Padding': 'true' }, cache: 'no-store',
        credentials: 'omit', signal: controller.signal,
      });
      if (!response.ok) return { status: 'unavailable' };
      return { status: getPwnedPasswordCount(hash, await response.text()) > 0 ? 'compromised' : 'safe' };
    } finally { clearTimeout(timeout); }
  } catch { return { status: 'unavailable' }; }
}

export function passwordSecurityMessage(status: PasswordSecurityStatus): string {
  switch (status) {
    case 'too_short': return `Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`;
    case 'too_long': return `Use a password no longer than ${MAX_PASSWORD_BYTES} UTF-8 bytes.`;
    case 'weak': return 'Use uppercase and lowercase letters, a number, and a symbol.';
    case 'compromised': return 'This password has appeared in known data breaches. Please choose a different password.';
    case 'unavailable': return 'We could not check this password against the breach database. Your password has not been saved. Please try again shortly.';
    case 'safe': return '';
  }
}

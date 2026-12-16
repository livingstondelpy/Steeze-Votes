import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPasswordSecurity,
  getPwnedPasswordCount,
  sha1Hex,
  passwordPolicyStatus,
  MAX_PASSWORD_BYTES,
} from '../src/lib/passwordSecurity';

test('SHA-1 hashing matches the published Pwned Passwords example', async () => {
  assert.equal(
    await sha1Hex('password'),
    '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8'
  );
});

test('range response parser finds the matching hash suffix and count', () => {
  const hash = '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8';
  assert.equal(getPwnedPasswordCount(hash, `${hash.slice(5)}:6\r\nABCDEF:1\r\n`), 6);
});

test('range response parser ignores zero-count padding', () => {
  const hash = '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8';
  assert.equal(getPwnedPasswordCount(hash, `${hash.slice(5)}:0\r\n`), 0);
});

test('eight-character passwords meet the minimum and are screened', async () => {
  let fetchCalled = false;
  const fakeFetch: typeof fetch = async () => {
    fetchCalled = true;
    return new Response('00000000000000000000000000000000000:0\r\n', { status: 200 });
  };

  const result = await checkPasswordSecurity('Abc123!x', fakeFetch);
  assert.equal(result.status, 'safe');
  assert.equal(fetchCalled, true);
});

test('passwords longer than 72 UTF-8 bytes are rejected without a breach lookup', async () => {
  let fetchCalled = false;
  const result = await checkPasswordSecurity('Abc123!x'.repeat(10), async () => {
    fetchCalled = true;
    return new Response('', { status: 200 });
  });
  assert.equal(result.status, 'too_long');
  assert.equal(fetchCalled, false);
});

test('short passwords are rejected without making a breach lookup', async () => {
  let fetchCalled = false;
  const fakeFetch: typeof fetch = async () => {
    fetchCalled = true;
    return new Response('', { status: 200 });
  };

  const result = await checkPasswordSecurity('short', fakeFetch);
  assert.equal(result.status, 'too_short');
  assert.equal(fetchCalled, false);
});

test('compromised password is blocked and only a five-character hash prefix is requested', async () => {
  const password = 'A-long-example-password-123!';
  const hash = await sha1Hex(password);
  let requestedUrl = '';
  let paddingHeader = '';

  const fakeFetch: typeof fetch = async (input, init) => {
    requestedUrl = String(input);
    paddingHeader = new Headers(init?.headers).get('Add-Padding') || '';
    return new Response(`${hash.slice(5)}:12\r\n`, { status: 200 });
  };

  const result = await checkPasswordSecurity(password, fakeFetch);
  assert.equal(result.status, 'compromised');
  assert.equal(
    requestedUrl,
    `https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`
  );
  assert.equal(paddingHeader, 'true');
  assert.equal(requestedUrl.includes(hash.slice(5)), false);
});

test('a password absent from the returned range is allowed', async () => {
  const password = 'A-unique-example-password-456!';
  const hash = await sha1Hex(password);
  const fakeFetch: typeof fetch = async () =>
    new Response(`00000000000000000000000000000000000:0\r\n`, { status: 200 });

  const result = await checkPasswordSecurity(password, fakeFetch);
  assert.equal(result.status, 'safe');
});

test('breach service failures fail closed', async () => {
  const throwingFetch: typeof fetch = async () => {
    throw new Error('network unavailable');
  };
  const result = await checkPasswordSecurity('A-long-example-password-789!', throwingFetch);
  assert.equal(result.status, 'unavailable');
});

test('password policy requires uppercase, lowercase, number, and symbol', () => {
  assert.equal(passwordPolicyStatus('Abc123!x'), 'safe');
  assert.equal(passwordPolicyStatus('abcdefg1!'), 'weak');
  assert.equal(passwordPolicyStatus('ABCDEFG1!'), 'weak');
  assert.equal(passwordPolicyStatus('Abcdefg!'), 'weak');
  assert.equal(passwordPolicyStatus('Abcdefg1'), 'weak');
});

test('password policy uses UTF-8 byte length', () => {
  assert.equal(MAX_PASSWORD_BYTES, 72);
  assert.equal(passwordPolicyStatus('A1!é' + 'a'.repeat(68)), 'too_long');
});

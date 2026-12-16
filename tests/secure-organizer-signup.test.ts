import { test } from "node:test";
import assert from "node:assert/strict";
import { hmacSha256Hex, parsePwnedRangeResponse, screenPassword, sha1Hex, passwordPolicyStatus, MAX_PASSWORD_BYTES } from "../supabase/functions/_shared/passwordSecurity.ts";

test("server helper produces a 40-character SHA-1 digest", async () => {
  assert.equal(await sha1Hex("password"), "5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8");
});

test("parser matches the candidate hash suffix and returns its count", () => {
  const hash = "ABCDE12345678901234567890123456789012345";
  assert.equal(parsePwnedRangeResponse(hash, "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:1\n12345678901234567890123456789012345:17\n"), 17);
});

test("zero-count range padding does not count as a breach", () => {
  const hash = "ABCDE12345678901234567890123456789012345";
  assert.equal(parsePwnedRangeResponse(hash, "12345678901234567890123456789012345:0\n"), 0);
});

test("eight-character passwords meet the minimum and are screened", async () => {
  let called = false;
  const status = await screenPassword("Abc123!x", async () => {
    called = true;
    return new Response("00000000000000000000000000000000000:0\r\n", { status: 200 });
  });
  assert.equal(status, "safe");
  assert.equal(called, true);
});

test("passwords longer than 72 UTF-8 bytes are rejected without a network request", async () => {
  let called = false;
  const status = await screenPassword("Abc123!x".repeat(10), async () => {
    called = true;
    return new Response("");
  });
  assert.equal(status, "too_long");
  assert.equal(called, false);
});

test("short passwords are rejected without making a network request", async () => {
  let called = false;
  const status = await screenPassword("short", async () => { called = true; return new Response(""); });
  assert.equal(status, "too_short");
  assert.equal(called, false);
});

test("compromised password is identified using only a five-character hash prefix", async () => {
  const password = "correct horse battery staple 2026!";
  const hash = await sha1Hex(password);
  let requestedUrl = "";
  let options: RequestInit | undefined;
  const status = await screenPassword(password, async (input, init) => {
    requestedUrl = String(input);
    options = init;
    return new Response(`${hash.slice(5)}:29\nFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:0\n`);
  });
  assert.equal(status, "compromised");
  assert.equal(requestedUrl, `https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
  assert.equal(requestedUrl.includes(hash), false);
  assert.equal(options?.credentials, "omit");
  assert.equal((options?.headers as Record<string, string>)["Add-Padding"], "true");
});

test("a safe password passes when the exact suffix is absent", async () => {
  const status = await screenPassword("Unique safe passphrase 93! purple", async () =>
    new Response("11111111111111111111111111111111111:0\n"));
  assert.equal(status, "safe");
});

test("lookup outages fail closed", async () => {
  const status = await screenPassword("new unique passphrase 93! purple", async () => {
    throw new Error("offline");
  });
  assert.equal(status, "unavailable");
});

test("rate-limit bucket keys use keyed HMAC and do not expose the input", async () => {
  const raw = "203.0.113.42";
  const first = await hmacSha256Hex("server-only-secret", raw);
  const second = await hmacSha256Hex("server-only-secret", raw);
  const rotated = await hmacSha256Hex("different-secret", raw);
  assert.equal(first.length, 64);
  assert.equal(first, second);
  assert.notEqual(first, rotated);
  assert.notEqual(first, raw);
});

test("malformed breach-range responses fail closed", async () => {
  const status = await screenPassword("unique safe password 2026!", async () =>
    new Response("this is not a valid range response", { status: 200 }));
  assert.equal(status, "unavailable");
});

test("empty breach-range response is treated as a valid no-match response", async () => {
  const status = await screenPassword("unique safe password 2026!", async () =>
    new Response("", { status: 200 }));
  assert.equal(status, "safe");
});

test("server password policy requires all four character classes", () => {
  assert.equal(passwordPolicyStatus("Abc123!x"), "safe");
  assert.equal(passwordPolicyStatus("abcdefg1!"), "weak");
  assert.equal(passwordPolicyStatus("ABCDEFG1!"), "weak");
  assert.equal(passwordPolicyStatus("Abcdefg!"), "weak");
  assert.equal(passwordPolicyStatus("Abcdefg1"), "weak");
});

test("server password policy measures UTF-8 bytes, not JavaScript characters", () => {
  assert.equal(passwordPolicyStatus("A1!é" + "a".repeat(67)), "too_long");
  assert.equal(MAX_PASSWORD_BYTES, 72);
});

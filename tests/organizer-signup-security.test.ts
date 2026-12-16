import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getTrustedClientIp,
  isDuplicateAuthEmail,
  isTermsAccepted,
  validOrganizerEmail,
} from "../supabase/functions/_shared/organizerSignupSecurity.ts";

test("organizer email validation rejects malformed and oversized values", () => {
  assert.equal(validOrganizerEmail("organizer@example.com"), true);
  assert.equal(validOrganizerEmail("not-an-email"), false);
  assert.equal(validOrganizerEmail("x".repeat(245) + "@example.com"), false);
});

test("signup rate limiting trusts only the platform-observed client IP", () => {
  assert.equal(getTrustedClientIp(new Headers({ "cf-connecting-ip": "203.0.113.7" })), "203.0.113.7");
  assert.equal(getTrustedClientIp(new Headers({ "x-forwarded-for": "203.0.113.7" })), null);
  assert.equal(getTrustedClientIp(new Headers({ "x-real-ip": "203.0.113.7" })), null);
  assert.equal(getTrustedClientIp(new Headers({ "cf-connecting-ip": " " })), null);
});

test("duplicate-email detection recognizes common Supabase Auth responses", () => {
  assert.equal(isDuplicateAuthEmail({ code: "email_exists" }), true);
  assert.equal(isDuplicateAuthEmail({ message: "User already registered" }), true);
  assert.equal(isDuplicateAuthEmail({ status: 500, message: "service unavailable" }), false);
});

test("terms acceptance must be the boolean true", () => {
  assert.equal(isTermsAccepted(true), true);
  assert.equal(isTermsAccepted("true"), false);
  assert.equal(isTermsAccepted(1), false);
  assert.equal(isTermsAccepted(undefined), false);
});

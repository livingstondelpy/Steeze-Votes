import { test } from "node:test";
import assert from "node:assert/strict";
import { createOrganizerSignupRateLimitKeys } from "../supabase/functions/_shared/organizerSignupSecurity.ts";
import {
  authorizeGoogleOrganizerSignup,
  classifyGoogleOrganizerCompletion,
  isGenuineUnfinishedInvite,
  PENDING_INVITE_ORGANIZATION_NAME,
  runIfGenuineUnfinishedInvite,
  runIfGoogleCompletionAllowed,
  verifyGoogleOrganizerSignupToken,
  type CompletionAuthUser,
  type OrganizerProfileSnapshot,
} from "../supabase/functions/_shared/organizerProfileCompletion.ts";

function inviteUser(overrides: Partial<CompletionAuthUser> = {}): CompletionAuthUser {
  return {
    id: "auth-invite-1",
    email: "host@example.com",
    email_confirmed_at: null,
    invited_at: "2026-12-20T10:00:00.000Z",
    user_metadata: { account_type: "organizer", organizer_profile_pending: true },
    app_metadata: { provider: "email", providers: ["email"] },
    identities: [{ provider: "email" }],
    ...overrides,
  };
}

function inviteProfile(overrides: Partial<OrganizerProfileSnapshot> = {}): OrganizerProfileSnapshot {
  return {
    id: "auth-invite-1",
    email: "host@example.com",
    organization_name: PENDING_INVITE_ORGANIZATION_NAME,
    contact_phone: "",
    momo_number: "",
    momo_network: "MTN",
    status: "pending",
    active_contest_limit: 4,
    paystack_recipient_code: null,
    momo_verified_at: null,
    ...overrides,
  };
}

function googleUser(overrides: Partial<CompletionAuthUser> = {}): CompletionAuthUser {
  return {
    id: "auth-google-1",
    email: "host@example.com",
    email_confirmed_at: "2026-12-27T00:00:00.000Z",
    invited_at: null,
    user_metadata: {},
    app_metadata: { provider: "google", providers: ["google"] },
    identities: [{ provider: "google", identity_data: { email_verified: true } }],
    ...overrides,
  };
}

test("only an untouched invite placeholder with server invite evidence qualifies", () => {
  assert.equal(isGenuineUnfinishedInvite({
    user: inviteUser(),
    profile: inviteProfile(),
    roles: ["organizer"],
  }), true);
});

test("confirmed email alone cannot complete an ordinary account", async () => {
  let mutations = 0;
  const result = await runIfGenuineUnfinishedInvite({
    user: inviteUser({
      invited_at: null,
      email_confirmed_at: "2026-12-27T00:00:00.000Z",
      user_metadata: {},
    }),
    profile: inviteProfile(),
    roles: ["organizer"],
  }, async () => { mutations += 1; });
  assert.equal(result.allowed, false);
  assert.equal(mutations, 0);
});

test("approved organizer is rejected before password or profile mutation", async () => {
  let mutations = 0;
  const result = await runIfGenuineUnfinishedInvite({
    user: inviteUser(),
    profile: inviteProfile({
      status: "approved",
      organization_name: "Existing Events Ltd",
      contact_phone: "0241234567",
      momo_number: "0241234567",
    }),
    roles: ["organizer"],
  }, async () => { mutations += 1; });
  assert.equal(result.allowed, false);
  assert.equal(mutations, 0);
});

test("suspended organizer is rejected before password or profile mutation", async () => {
  let mutations = 0;
  const result = await runIfGenuineUnfinishedInvite({
    user: inviteUser(),
    profile: inviteProfile({ status: "suspended" }),
    roles: ["organizer"],
  }, async () => { mutations += 1; });
  assert.equal(result.allowed, false);
  assert.equal(mutations, 0);
});

test("administrator is rejected before password or profile mutation even with a placeholder row", async () => {
  let mutations = 0;
  const result = await runIfGenuineUnfinishedInvite({
    user: inviteUser(),
    profile: inviteProfile(),
    roles: ["admin", "organizer"],
  }, async () => { mutations += 1; });
  assert.equal(result.allowed, false);
  assert.equal(mutations, 0);
});

test("a non-placeholder pending organizer record cannot be mistaken for an unfinished invite", () => {
  assert.equal(isGenuineUnfinishedInvite({
    user: inviteUser(),
    profile: inviteProfile({ organization_name: "Existing Organization" }),
    roles: ["organizer"],
  }), false);
});

test("Google completion creates only a new verified Google user without conflicting records", () => {
  assert.equal(classifyGoogleOrganizerCompletion({
    user: googleUser(),
    profile: null,
    roles: [],
    conflictingEmailProfile: false,
  }), "create_new");
});

test("Google cannot complete or overwrite an approved organizer", () => {
  assert.equal(classifyGoogleOrganizerCompletion({
    user: googleUser(),
    profile: inviteProfile({ status: "approved", organization_name: "Existing Organization" }),
    roles: ["organizer"],
    conflictingEmailProfile: false,
  }), "reject");
});

test("Google cannot complete or overwrite a suspended organizer", () => {
  assert.equal(classifyGoogleOrganizerCompletion({
    user: googleUser(),
    profile: inviteProfile({ status: "suspended" }),
    roles: ["organizer"],
    conflictingEmailProfile: false,
  }), "reject");
});

test("Google cannot create an organizer profile for an administrator", () => {
  assert.equal(classifyGoogleOrganizerCompletion({
    user: googleUser(),
    profile: null,
    roles: ["admin"],
    conflictingEmailProfile: false,
  }), "reject");
});

test("Google identity linked to the same genuine unfinished invite can finish that invite", () => {
  const user = inviteUser({
    email_confirmed_at: "2026-12-27T00:00:00.000Z",
    app_metadata: { provider: "email", providers: ["email", "google"] },
    identities: [{ provider: "email" }, { provider: "google", identity_data: { email_verified: true } }],
  });
  assert.equal(classifyGoogleOrganizerCompletion({
    user,
    profile: inviteProfile(),
    roles: ["organizer"],
    conflictingEmailProfile: false,
  }), "finish_invite");
});

test("Google identity with the same email but a different Auth UUID cannot claim an invite profile", () => {
  assert.equal(classifyGoogleOrganizerCompletion({
    user: googleUser(),
    profile: null,
    roles: [],
    conflictingEmailProfile: true,
  }), "reject");
});

test("an unconfirmed non-invite account is rejected until Google provides a verified session", () => {
  assert.equal(classifyGoogleOrganizerCompletion({
    user: googleUser({ email_confirmed_at: null, app_metadata: { provider: "email", providers: ["email"] }, identities: [{ provider: "email" }] }),
    profile: null,
    roles: [],
    conflictingEmailProfile: false,
  }), "reject");
});

test("a verified Google identity linked to an unconfirmed email account can create a profile under that same Auth UUID", () => {
  const linked = googleUser({
    id: "preexisting-unconfirmed-auth-id",
    app_metadata: { provider: "email", providers: ["email", "google"] },
    identities: [{ provider: "google", identity_data: { email_verified: true } }],
  });
  assert.equal(classifyGoogleOrganizerCompletion({
    user: linked,
    profile: null,
    roles: [],
    conflictingEmailProfile: false,
  }), "create_new");
});

test("Google signup authorization uses the shared IP/email rate-limit buckets and normalizes email", async () => {
  let keys: string[] = [];
  const result = await authorizeGoogleOrganizerSignup({
    email: " Host@Example.com ",
    clientIp: "203.0.113.10",
    agreedToTerms: true,
    secret: "test-only-server-secret",
    now: 1000,
    consumeRateLimit: async (ipKey, emailKey) => {
      keys = [ipKey, emailKey];
      return true;
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(keys.map((key) => key.split(":")[0]), ["ip", "email"]);
  assert.equal(keys.some((key) => key.includes("203.0.113.10") || key.includes("Host@Example.com")), false);
  const sharedKeys = await createOrganizerSignupRateLimitKeys("test-only-server-secret", "203.0.113.10", "host@example.com");
  assert.deepEqual(keys, [sharedKeys.pIpKey, sharedKeys.pEmailKey]);
  if (!result.ok) return;
  assert.equal(result.normalizedEmail, "host@example.com");
  assert.equal(await verifyGoogleOrganizerSignupToken(result.authorizationToken, "host@example.com", "test-only-server-secret", 2000), true);
  assert.equal(await verifyGoogleOrganizerSignupToken(result.authorizationToken, "different@example.com", "test-only-server-secret", 2000), false);
});

test("Google signup authorization fails closed when the shared rate limiter rejects", async () => {
  const result = await authorizeGoogleOrganizerSignup({
    email: "host@example.com",
    clientIp: "203.0.113.10",
    agreedToTerms: true,
    secret: "test-only-server-secret",
    consumeRateLimit: async () => false,
  });
  assert.deepEqual(result, { ok: false, reason: "rate_limited" });
});

test("Google signup authorization fails closed when the rate-limit service is unavailable", async () => {
  const result = await authorizeGoogleOrganizerSignup({
    email: "host@example.com",
    clientIp: "203.0.113.10",
    agreedToTerms: true,
    secret: "test-only-server-secret",
    consumeRateLimit: async () => { throw new Error("database unavailable"); },
  });
  assert.deepEqual(result, { ok: false, reason: "rate_limit_unavailable" });
});

test("Google signup authorization requires accepted terms, valid email, and trusted client IP", async () => {
  let calls = 0;
  const consumeRateLimit = async () => { calls += 1; return true; };
  const base = {
    clientIp: "203.0.113.10",
    agreedToTerms: true,
    secret: "test-only-server-secret",
    consumeRateLimit,
  };
  assert.deepEqual(await authorizeGoogleOrganizerSignup({ ...base, email: "bad" }), { ok: false, reason: "invalid_email" });
  assert.deepEqual(await authorizeGoogleOrganizerSignup({ ...base, email: "host@example.com", agreedToTerms: false }), { ok: false, reason: "terms_required" });
  assert.deepEqual(await authorizeGoogleOrganizerSignup({ ...base, email: "host@example.com", clientIp: null }), { ok: false, reason: "untrusted_ip" });
  assert.equal(calls, 0);
});

test("Google signup authorization token expires and cannot be altered", async () => {
  const result = await authorizeGoogleOrganizerSignup({
    email: "host@example.com",
    clientIp: "203.0.113.10",
    agreedToTerms: true,
    secret: "test-only-server-secret",
    now: 10_000,
    consumeRateLimit: async () => true,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(await verifyGoogleOrganizerSignupToken(result.authorizationToken, "host@example.com", "test-only-server-secret", 10_001), true);
  assert.equal(await verifyGoogleOrganizerSignupToken(result.authorizationToken, "host@example.com", "test-only-server-secret", 10_000 + 10 * 60 * 1000 + 1), false);
  const [payload, signature] = result.authorizationToken.split(".");
  const changedSignature = (signature[0] === "A" ? "B" : "A") + signature.slice(1);
  const changed = payload + "." + changedSignature;
  assert.equal(await verifyGoogleOrganizerSignupToken(changed, "host@example.com", "test-only-server-secret", 10_001), false);
});


test("Google completion rejects approved, suspended, and admin contexts without invoking any mutation callback", async () => {
  let mutations = 0;
  const createNew = async () => { mutations += 1; };
  const finishInvite = async () => { mutations += 1; };

  const approved = await runIfGoogleCompletionAllowed({
    user: googleUser(),
    profile: inviteProfile({ status: "approved", organization_name: "Existing Org" }),
    roles: ["organizer"],
    conflictingEmailProfile: false,
  }, createNew, finishInvite);
  const suspended = await runIfGoogleCompletionAllowed({
    user: googleUser(),
    profile: inviteProfile({ status: "suspended" }),
    roles: ["organizer"],
    conflictingEmailProfile: false,
  }, createNew, finishInvite);
  const administrator = await runIfGoogleCompletionAllowed({
    user: googleUser(),
    profile: null,
    roles: ["admin"],
    conflictingEmailProfile: false,
  }, createNew, finishInvite);

  assert.equal(approved.allowed, false);
  assert.equal(suspended.allowed, false);
  assert.equal(administrator.allowed, false);
  assert.equal(mutations, 0);
});

test("Google completion rejects a linked email collision before invoking a mutation callback", async () => {
  let mutations = 0;
  const result = await runIfGoogleCompletionAllowed({
    user: googleUser(),
    profile: null,
    roles: [],
    conflictingEmailProfile: true,
  }, async () => { mutations += 1; }, async () => { mutations += 1; });
  assert.equal(result.allowed, false);
  assert.equal(mutations, 0);
});

test("a Google-linked unconfirmed account with a non-placeholder trigger-created profile is rejected without mutations", async () => {
  let mutations = 0;
  const user = googleUser({
    id: "old-email-signup-id",
    invited_at: null,
    user_metadata: { account_type: "organizer" },
    app_metadata: { provider: "email", providers: ["email", "google"] },
    identities: [{ provider: "google", identity_data: { email_verified: true } }],
  });
  const result = await runIfGoogleCompletionAllowed({
    user,
    profile: inviteProfile({ id: "old-email-signup-id", organization_name: "Organizer" }),
    roles: ["organizer"],
    conflictingEmailProfile: false,
  }, async () => { mutations += 1; }, async () => { mutations += 1; });
  assert.equal(result.allowed, false);
  assert.equal(mutations, 0);
});

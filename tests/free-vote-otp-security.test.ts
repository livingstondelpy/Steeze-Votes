import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const store = read("../src/lib/store.ts");
const modal = read("../src/components/voter/FreeVoteModal.tsx");
const lookup = read("../src/components/voter/MyVotesLookup.tsx");
const edge = read("../supabase/functions/free-vote-otp/index.ts");
const migration = read("../supabase/migrations/20261229000100_secure_free_vote_otp_my_votes.sql");

test("free-vote browser flow delegates OTP delivery and verification to the Edge Function", () => {
  assert.match(store, /functions\.invoke\('free-vote-otp'/);
  assert.match(store, /action: 'request_free_vote_otp'/);
  assert.match(store, /action: 'verify_free_vote_otp'/);
  assert.doesNotMatch(store, /simulatedOtp|otpStore/);
  assert.doesNotMatch(modal, /simulatedOtp|Auto-Fill|SMS Test Helper/);
});

test("server uses cryptographic OTP generation and the configured BMS OTP endpoint", () => {
  assert.match(edge, /crypto\.getRandomValues/);
  assert.match(edge, /BMS_API_KEY/);
  assert.match(edge, /BMS_OTP_SENDER_ID/);
  assert.match(edge, /api\.mnotify\.com\/api\/send\/otp/);
  assert.match(edge, /otp_hash/);
  assert.doesNotMatch(edge, /simulatedOtp|console\.log\(.*otp/i);
});

test("OTP verification has expiry, one-use and atomic attempt checks", () => {
  assert.match(migration, /expires_at <= now\(\)/);
  assert.match(migration, /attempts >= 5/);
  assert.match(migration, /for update/i);
  assert.match(edge, /verify_phone_otp_challenge/);
  assert.match(migration, /consumed_at is null/i);
});

test("only the server-side function invokes the free-vote cast RPC", () => {
  assert.match(edge, /rpc\("cast_free_vote"/);
  assert.match(migration, /revoke all on function public\.cast_free_vote\(uuid, uuid, text, uuid, text\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.cast_free_vote\(uuid, uuid, text, uuid, text\) to service_role, postgres/i);
  assert.doesNotMatch(store, /rpc\(['"]cast_free_vote/);
});

test("My Votes uses OTP for phone lookup and exact reference lookup", () => {
  assert.match(lookup, /request_my_votes_otp/);
  assert.match(lookup, /verify_my_votes_otp/);
  assert.match(lookup, /lookup_my_votes_by_phone/);
  assert.match(lookup, /lookup_my_votes_by_reference/);
  assert.doesNotMatch(lookup, /lookupVotesByPhoneOrReceipt/);
  assert.match(migration, /reserve_my_votes_lookup/);
});

test("OTP challenge is persisted before SMS delivery and removed if delivery fails", () => {
  const insertAt = edge.indexOf('from("phone_otp_challenges").insert');
  const sendAt = edge.indexOf("await bmsSendOtp(phone, otp)");
  assert.ok(insertAt >= 0 && sendAt > insertAt, "challenge must exist before sending SMS");
  assert.match(edge, /from\("phone_otp_challenges"\)\.delete\(\)\.eq\("id", challengeId\)/);
});

test("free vote cast preserves production uniqueness and administrative contest locks", () => {
  assert.match(migration, /on conflict \(contest_id, phone_hash\) do nothing/i);
  assert.match(migration, /is_locked_for_audit/);
  assert.match(migration, /admin_frozen/);
  assert.match(migration, /contest_type <> 'free'/);
  assert.match(migration, /status <> 'active'/);
});

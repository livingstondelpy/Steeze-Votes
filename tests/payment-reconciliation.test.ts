import { test } from "node:test";
import assert from "node:assert/strict";
import { auditPaymentIntegrity } from "../src/lib/paymentReconciliation.ts";

const tx = (overrides: Record<string, unknown> = {}) => ({
  id: "tx-1",
  reference: "RCT-001",
  paystackReference: "STZV-001",
  contestId: "contest-1",
  nomineeId: "nominee-1",
  voteCount: 2,
  amountGhs: 10,
  feeGhs: 0.2,
  totalChargedGhs: 10.2,
  organizerRevenueGhs: 9,
  rssCommissionGhs: 1,
  status: "success",
  ...overrides,
});

const nominee = (overrides: Record<string, unknown> = {}) => ({
  id: "nominee-1",
  contestId: "contest-1",
  name: "Nominee",
  voteCount: 2,
  paidVoteCount: 2,
  freeVoteCount: 0,
  ...overrides,
});

test("clean payment and nominee records pass the reconciliation audit", () => {
  const result = auditPaymentIntegrity([tx()], [nominee()]);
  assert.equal(result.successfulTransactionCount, 1);
  assert.equal(result.duplicatePaystackReferences, 0);
  assert.equal(result.arithmeticMismatches, 0);
  assert.equal(result.nomineeTallyMismatches, 0);
  assert.equal(result.issues.length, 0);
});

test("duplicate Paystack references are detected", () => {
  const result = auditPaymentIntegrity([tx(), tx({ id: "tx-2" })], [nominee({ voteCount: 4, paidVoteCount: 4 })]);
  assert.equal(result.duplicatePaystackReferences, 1);
  assert.ok(result.issues.some(issue => issue.code === "duplicate_paystack_reference"));
});

test("inconsistent payment charge arithmetic is detected", () => {
  const result = auditPaymentIntegrity([tx({ totalChargedGhs: 12 })], [nominee()]);
  assert.equal(result.arithmeticMismatches, 1);
});

test("organizer revenue and commission must reconcile to the base amount", () => {
  const result = auditPaymentIntegrity([tx({ organizerRevenueGhs: 8, rssCommissionGhs: 1 })], [nominee()]);
  assert.equal(result.arithmeticMismatches, 1);
});

test("paid and total nominee counts reconcile against successful transactions", () => {
  const result = auditPaymentIntegrity([tx()], [nominee({ voteCount: 4, paidVoteCount: 2, freeVoteCount: 1 })]);
  assert.equal(result.nomineeTallyMismatches, 1);
  assert.ok(result.issues.some(issue => issue.code === "nominee_vote_tallies"));
});

test("the audit refuses lifetime comparison when 1,000-row cap is reached", () => {
  const rows = Array.from({ length: 1000 }, (_, index) => tx({ id: `tx-${index}`, paystackReference: `STZV-${index}` }));
  const result = auditPaymentIntegrity(rows, []);
  assert.equal(result.completeEnoughForNomineeComparison, false);
  assert.ok(result.issues.some(issue => issue.code === "transaction_window_truncated"));
});

test("missing transaction data with nonzero paid votes is marked incomplete rather than mismatched", () => {
  const result = auditPaymentIntegrity([], [nominee()]);
  assert.equal(result.nomineeTallyMismatches, 0);
  assert.ok(result.issues.some(issue => issue.code === "no_transactions_loaded"));
});

test("successful payments with missing contest/nominee IDs are flagged", () => {
  const result = auditPaymentIntegrity([tx({ nomineeId: "" })], []);
  assert.equal(result.missingPaymentIdentifiers, 1);
  assert.ok(result.issues.some(issue => issue.code === "missing_payment_identifiers"));
});

test("successful payments linked to another contest are flagged", () => {
  const result = auditPaymentIntegrity([tx()], [nominee({ contestId: "contest-2" })]);
  assert.equal(result.mismatchedContestLinks, 1);
  assert.ok(result.issues.some(issue => issue.code === "mismatched_contest_links"));
});

test("non-positive base amount and negative fee are flagged", () => {
  const result = auditPaymentIntegrity([tx({ amountGhs: 0, feeGhs: -1 })], [nominee()]);
  assert.ok(result.arithmeticMismatches >= 2);
  assert.ok(result.issues.some(issue => issue.code === "transaction_arithmetic"));
});

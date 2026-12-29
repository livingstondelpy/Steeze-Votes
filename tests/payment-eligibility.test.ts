import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluatePaymentWindow,
  paymentProtectionReviewReason,
} from "../supabase/functions/verify-paystack-vote/payment-eligibility.ts";

test("payment window accepts a payment inside the inclusive voting period", () => {
  const result = evaluatePaymentWindow({
    paidAt: "2026-12-10T12:00:00.000Z",
    startDate: "2026-12-10T12:00:00.000Z",
    endDate: "2026-12-10T13:00:00.000Z",
  });
  assert.equal(result.eligible, true);
});

test("payment window rejects missing timestamps and invalid voting periods", () => {
  assert.equal(evaluatePaymentWindow({
    paidAt: null,
    startDate: "2026-12-10T12:00:00.000Z",
    endDate: "2026-12-10T13:00:00.000Z",
  }).reason, "missing_or_invalid_paid_at");

  assert.equal(evaluatePaymentWindow({
    paidAt: "2026-12-10T12:30:00.000Z",
    startDate: "not-a-date",
    endDate: "2026-12-10T13:00:00.000Z",
  }).reason, "invalid_voting_period");
});

test("payment window rejects payments before start or after deadline", () => {
  const base = {
    startDate: "2026-12-10T12:00:00.000Z",
    endDate: "2026-12-10T13:00:00.000Z",
  };
  assert.equal(evaluatePaymentWindow({ ...base, paidAt: "2026-12-10T11:59:59.000Z" }).reason, "paid_before_start");
  assert.equal(evaluatePaymentWindow({ ...base, paidAt: "2026-12-10T13:00:01.000Z" }).reason, "paid_after_deadline");
});

test("contest payment protection blocks audit locks and admin freezes", () => {
  const base = {
    isLockedForAudit: false,
    adminFrozen: false,
    payoutRequestExists: false,
    escrowReleased: false,
    payoutStatus: "pending",
  };
  assert.equal(paymentProtectionReviewReason({ ...base, isLockedForAudit: true }), "contest_locked_for_audit");
  assert.equal(paymentProtectionReviewReason({ ...base, adminFrozen: true }), "contest_admin_frozen");
});

test("contest payment protection blocks payout requests, released escrow and terminal payout states", () => {
  const base = {
    isLockedForAudit: false,
    adminFrozen: false,
    payoutRequestExists: false,
    escrowReleased: false,
    payoutStatus: "pending",
  };
  assert.equal(paymentProtectionReviewReason({ ...base, payoutRequestExists: true }), "payout_exists_or_already_calculated");
  assert.equal(paymentProtectionReviewReason({ ...base, escrowReleased: true }), "payout_exists_or_already_calculated");
  for (const payoutStatus of ["processing", "paid", "held"]) {
    assert.equal(paymentProtectionReviewReason({ ...base, payoutStatus }), "payout_exists_or_already_calculated");
  }
});

test("an active contest with no payout protection flags remains eligible for review", () => {
  assert.equal(paymentProtectionReviewReason({
    isLockedForAudit: false,
    adminFrozen: false,
    payoutRequestExists: false,
    escrowReleased: false,
    payoutStatus: "pending",
  }), null);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluatePaymentWindow,
  paymentProtectionReviewReason,
  type PaymentWindowDecision,
} from "../supabase/functions/verify-paystack-vote/payment-eligibility.ts";

function reason(result: PaymentWindowDecision): string | undefined {
  return "reason" in result ? result.reason : undefined;
}

test("payment window accepts a payment inside the inclusive voting period", () => {
  const result = evaluatePaymentWindow({
    paidAt: "2026-12-10T12:00:00.000Z",
    startDate: "2026-12-10T12:00:00.000Z",
    endDate: "2026-12-10T13:00:00.000Z",
  });
  assert.equal(result.eligible, true);
});

test("payment window rejects missing timestamps and invalid voting periods", () => {
  assert.equal(reason(evaluatePaymentWindow({
    paidAt: null,
    startDate: "2026-12-10T12:00:00.000Z",
    endDate: "2026-12-10T13:00:00.000Z",
  })), "missing_or_invalid_paid_at");

  assert.equal(reason(evaluatePaymentWindow({
    paidAt: "2026-12-10T12:30:00.000Z",
    startDate: "not-a-date",
    endDate: "2026-12-10T13:00:00.000Z",
  })), "invalid_voting_period");
});

test("payment window rejects payments before start or after deadline", () => {
  const base = {
    startDate: "2026-12-10T12:00:00.000Z",
    endDate: "2026-12-10T13:00:00.000Z",
  };
  assert.equal(reason(evaluatePaymentWindow({ ...base, paidAt: "2026-12-10T11:59:59.000Z" })), "paid_before_start");
  assert.equal(reason(evaluatePaymentWindow({ ...base, paidAt: "2026-12-10T13:00:00.000Z" })), "paid_after_deadline");
  assert.equal(reason(evaluatePaymentWindow({ ...base, paidAt: "2026-12-10T13:00:01.000Z" })), "paid_after_deadline");
});

test("contest payment protection blocks inactive contest states", () => {
  const base = { contestStatus: "active", isLockedForAudit: false, adminFrozen: false, payoutRequestExists: false, escrowReleased: false, payoutStatus: "pending" };
  for (const contestStatus of ["draft", "pending_review", "paused", "disputed", "unknown", null]) {
    assert.equal(paymentProtectionReviewReason({ ...base, contestStatus }), "contest_not_active");
  }
  for (const contestStatus of ["active", "ended", "settled"]) {
    assert.equal(paymentProtectionReviewReason({ ...base, contestStatus }), null);
  }
});

test("contest payment protection blocks audit locks and admin freezes", () => {
  const base = {
    contestStatus: "active",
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
    contestStatus: "active",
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

test("active or ended contests with no payout protection flags remain eligible for on-time payment crediting", () => {
  for (const contestStatus of ["active", "ended", "settled"]) assert.equal(paymentProtectionReviewReason({
    contestStatus,
    isLockedForAudit: false,
    adminFrozen: false,
    payoutRequestExists: false,
    escrowReleased: false,
    payoutStatus: "pending",
  }), null);
});

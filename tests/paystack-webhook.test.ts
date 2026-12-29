import test from "node:test";
import assert from "node:assert/strict";
import {
  callCanonicalVoteVerifier,
  classifyPaystackWebhookEvent,
  hmacSha512,
  isSteezeVotesChargeReference,
  TRANSFER_STATUS_MAP,
  validatePaystackWebhookSignature,
  validatePaystackTransferWebhook,
} from "../supabase/functions/paystack-transfer-webhook/paystack-webhook-utils";
import {
  evaluatePaymentWindow,
  paymentProtectionReviewReason,
} from "../supabase/functions/verify-paystack-vote/payment-eligibility";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("rejects a bad Paystack webhook signature and accepts a correct one", async () => {
  const secret = "test-webhook-secret";
  const rawBody = JSON.stringify({ event: "charge.success", data: { reference: "STZV-" + "a".repeat(32) } });
  const correct = await hmacSha512(secret, rawBody);

  assert.equal(await validatePaystackWebhookSignature(secret, rawBody, correct), true);
  assert.equal(await validatePaystackWebhookSignature(secret, rawBody, "invalid-signature"), false);
  assert.equal(await validatePaystackWebhookSignature(secret, rawBody + " ", correct), false);
  assert.equal(await validatePaystackWebhookSignature(secret, rawBody, ""), false);
});

test("recognizes only well-formed SteezeVotes charge references", () => {
  assert.equal(isSteezeVotesChargeReference("STZV-" + "0a".repeat(16)), true);
  assert.equal(isSteezeVotesChargeReference("STZV-short"), false);
  assert.equal(isSteezeVotesChargeReference("other-" + "a".repeat(32)), false);
});

test("routes charge.success separately while leaving transfer event types classified as transfer", () => {
  assert.equal(classifyPaystackWebhookEvent("charge.success"), "charge_success");
  assert.equal(classifyPaystackWebhookEvent("transfer.success"), "transfer");
  assert.equal(classifyPaystackWebhookEvent("transfer.failed"), "transfer");
  assert.equal(classifyPaystackWebhookEvent("transfer.reversed"), "transfer");
  assert.equal(classifyPaystackWebhookEvent("refund.processed"), "ignore");
});

test("keeps existing transfer status outcomes unchanged", () => {
  assert.equal(TRANSFER_STATUS_MAP["transfer.success"], "paid");
  assert.equal(TRANSFER_STATUS_MAP["transfer.failed"], "held");
  assert.equal(TRANSFER_STATUS_MAP["transfer.reversed"], "held");
});

test("credits based on Paystack paid_at even when verification arrives after contest end", () => {
  const startDate = "2026-12-01T00:00:00.000Z";
  const endDate = "2026-12-10T00:00:00.000Z";
  const paidAt = "2026-12-09T23:58:00.000Z";
  const webhookReceivedAt = "2026-12-20T12:00:00.000Z";

  assert.ok(Date.parse(webhookReceivedAt) > Date.parse(endDate));
  const decision = evaluatePaymentWindow({ paidAt, startDate, endDate });
  assert.equal(decision.eligible, true);
});

test("never credits a payment made before voting begins", () => {
  const decision = evaluatePaymentWindow({
    paidAt: "2026-11-30T23:59:59.999Z",
    startDate: "2026-12-01T00:00:00.000Z",
    endDate: "2026-12-10T00:00:00.000Z",
  });
  assert.equal(decision.eligible, false);
  assert.equal(decision.reason, "paid_before_start");
});

test("never credits a payment made after voting ends", () => {
  const decision = evaluatePaymentWindow({
    paidAt: "2026-12-10T00:00:00.001Z",
    startDate: "2026-12-01T00:00:00.000Z",
    endDate: "2026-12-10T00:00:00.000Z",
  });
  assert.equal(decision.eligible, false);
  assert.equal(decision.reason, "paid_after_deadline");
});

test("missing paid_at never falls back to current time", () => {
  const decision = evaluatePaymentWindow({
    paidAt: undefined,
    startDate: "2026-12-01T00:00:00.000Z",
    endDate: "2026-12-10T00:00:00.000Z",
  });
  assert.equal(decision.eligible, false);
  assert.equal(decision.reason, "missing_or_invalid_paid_at");
});

test("locked, admin-frozen and payout-processed contests require review", () => {
  assert.equal(paymentProtectionReviewReason({
    contestStatus: "active", isLockedForAudit: true, adminFrozen: false, payoutRequestExists: false,
    escrowReleased: false, payoutStatus: "pending",
  }), "contest_locked_for_audit");
  assert.equal(paymentProtectionReviewReason({
    contestStatus: "active", isLockedForAudit: false, adminFrozen: true, payoutRequestExists: false,
    escrowReleased: false, payoutStatus: "pending",
  }), "contest_admin_frozen");
  assert.equal(paymentProtectionReviewReason({
    contestStatus: "active", isLockedForAudit: false, adminFrozen: false, payoutRequestExists: true,
    escrowReleased: false, payoutStatus: "pending",
  }), "payout_exists_or_already_calculated");
  assert.equal(paymentProtectionReviewReason({
    contestStatus: "active", isLockedForAudit: false, adminFrozen: false, payoutRequestExists: false,
    escrowReleased: true, payoutStatus: "pending",
  }), "payout_exists_or_already_calculated");
  assert.equal(paymentProtectionReviewReason({
    contestStatus: "active", isLockedForAudit: false, adminFrozen: false, payoutRequestExists: false,
    escrowReleased: false, payoutStatus: "paid",
  }), "payout_exists_or_already_calculated");
});

test("browser and webhook arriving together share the canonical idempotent verifier", async () => {
  const reference = "STZV-" + "b".repeat(32);
  const inFlight = new Map<string, Promise<{ success: true; alreadyProcessed: boolean }>>();
  let requests = 0;
  let credits = 0;

  const verifierFetch: typeof fetch = async (input, init) => {
    requests += 1;
    assert.equal(String(input), "https://example.supabase.co/functions/v1/verify-paystack-vote");
    assert.equal(JSON.parse(String(init?.body)).reference, reference);

    let execution = inFlight.get(reference);
    if (!execution) {
      execution = (async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        credits += 1;
        return { success: true as const, alreadyProcessed: false };
      })();
      inFlight.set(reference, execution);
    } else {
      await execution;
      return jsonResponse({ success: true, alreadyProcessed: true });
    }

    return jsonResponse(await execution);
  };

  const [browserResult, webhookResult] = await Promise.all([
    callCanonicalVoteVerifier({
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "test-only",
      reference,
      fetcher: verifierFetch,
    }),
    callCanonicalVoteVerifier({
      supabaseUrl: "https://example.supabase.co",
      serviceRoleKey: "test-only",
      reference,
      fetcher: verifierFetch,
    }),
  ]);

  assert.equal(requests, 2);
  assert.equal(credits, 1);
  assert.equal(browserResult.status, 200);
  assert.equal(webhookResult.status, 200);
  assert.equal(browserResult.body.success, true);
  assert.equal(webhookResult.body.success, true);
});

test("a late retry receives a retryable result when canonical verification is unavailable", async () => {
  const result = await callCanonicalVoteVerifier({
    supabaseUrl: "https://example.supabase.co",
    serviceRoleKey: "test-only",
    reference: "STZV-" + "c".repeat(32),
    fetcher: async () => {
      throw new Error("simulated verifier outage");
    },
  });
  assert.equal(result.status, 503);
  assert.equal(result.body.retry, true);
});

test("validates Paystack transfer amount in pesewas, GHS currency, and event status", () => {
  const base = {
    eventType: "transfer.success",
    expectedAmountPesewas: 12500,
    amount: 12500,
    currency: "GHS",
    status: "success",
  };
  assert.equal(validatePaystackTransferWebhook(base), null);
  assert.equal(validatePaystackTransferWebhook({ ...base, amount: 12501 }), "amount_currency_mismatch");
  assert.equal(validatePaystackTransferWebhook({ ...base, amount: 0 }), "amount_currency_mismatch");
  assert.equal(validatePaystackTransferWebhook({ ...base, expectedAmountPesewas: 99 }), "amount_currency_mismatch");
  assert.equal(validatePaystackTransferWebhook({ ...base, expectedAmountPesewas: Number.NaN }), "amount_currency_mismatch");
  assert.equal(validatePaystackTransferWebhook({ ...base, currency: "USD" }), "amount_currency_mismatch");
  assert.equal(validatePaystackTransferWebhook({ ...base, status: "failed" }), "transfer_status_mismatch");
  assert.equal(validatePaystackTransferWebhook({ ...base, eventType: "transfer.failed", status: "failed" }), null);
  assert.equal(validatePaystackTransferWebhook({ ...base, eventType: "transfer.reversed", status: "reversed" }), null);
  assert.equal(validatePaystackTransferWebhook({ ...base, eventType: "charge.success", status: "success" }), "transfer_status_mismatch");
});

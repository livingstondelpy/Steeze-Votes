import test from "node:test";
import assert from "node:assert/strict";
import type { AdminAuditLog } from "../src/types";
import { groupPaymentReviewLogs } from "../src/lib/paymentReview";

function log(
  id: string,
  action: string,
  reference: string,
  createdAt: string,
  details: Record<string, unknown> = {},
): AdminAuditLog {
  return {
    id,
    action,
    targetTable: "transactions",
    createdAt,
    details: { reference, ...details },
  };
}

test("admin payment review groups duplicate actions under one reference", () => {
  const grouped = groupPaymentReviewLogs([
    log("older", "payment.paid_not_credited", "STZV-one", "2026-12-01T10:00:00.000Z", {
      reason: "contest_admin_frozen",
    }),
    log("newer", "payment.webhook_review_required", "STZV-one", "2026-12-01T10:00:02.000Z", {
      reason: "admin review required",
      reviewActions: ["payment.paid_not_credited", "payment.webhook_review_required"],
    }),
    log("other", "payment.paid_not_credited", "STZV-two", "2026-12-01T09:00:00.000Z", {
      reason: "paid_after_deadline",
    }),
    log("ordinary", "admin.contest_updated", "STZV-three", "2026-12-01T08:00:00.000Z"),
  ]);

  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].reference, "STZV-one");
  assert.equal(grouped[0].latest.id, "newer");
  assert.equal(grouped[0].entries.length, 2);
  assert.deepEqual(
    grouped[0].actions.sort(),
    ["payment.paid_not_credited", "payment.webhook_review_required"],
  );
  assert.deepEqual(grouped[0].reasons.sort(), ["admin review required", "contest_admin_frozen"]);
  assert.equal(grouped[1].reference, "STZV-two");
});

test("a review log without a reference stays visible as its own entry", () => {
  const grouped = groupPaymentReviewLogs([
    { id: "unkeyed", action: "payment.paid_not_credited", createdAt: "2026-12-01T10:00:00.000Z" },
  ]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].reference, "unkeyed:unkeyed");
});

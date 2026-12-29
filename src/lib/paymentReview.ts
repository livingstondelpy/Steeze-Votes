import type { AdminAuditLog } from "../types";

const PAYMENT_REVIEW_ACTIONS = new Set([
  "payment.paid_not_credited",
  "payment.webhook_review_required",
]);

export interface PaymentReviewGroup {
  reference: string;
  latest: AdminAuditLog;
  entries: AdminAuditLog[];
  actions: string[];
  reasons: string[];
}

/** One visible admin queue item per provider reference, even during webhook/browser races. */
export function groupPaymentReviewLogs(logs: AdminAuditLog[]): PaymentReviewGroup[] {
  const groups = new Map<string, PaymentReviewGroup>();

  for (const entry of logs) {
    if (!PAYMENT_REVIEW_ACTIONS.has(entry.action)) continue;
    const referenceValue = entry.details?.reference;
    const reference = typeof referenceValue === "string" && referenceValue.trim()
      ? referenceValue.trim()
      : `unkeyed:${entry.id}`;

    const storedActions = Array.isArray(entry.details?.reviewActions)
      ? entry.details.reviewActions.filter((value): value is string => typeof value === "string")
      : [];
    const reasonValue = entry.details?.reason;
    const reason = typeof reasonValue === "string" && reasonValue.trim()
      ? reasonValue.trim()
      : "";

    const existing = groups.get(reference);
    if (existing) {
      existing.entries.push(entry);
      for (const action of [entry.action, ...storedActions]) {
        if (!existing.actions.includes(action)) existing.actions.push(action);
      }
      if (reason && !existing.reasons.includes(reason)) existing.reasons.push(reason);
      if (Date.parse(entry.createdAt) > Date.parse(existing.latest.createdAt)) {
        existing.latest = entry;
      }
    } else {
      groups.set(reference, {
        reference,
        latest: entry,
        entries: [entry],
        actions: [...new Set([entry.action, ...storedActions])],
        reasons: reason ? [reason] : [],
      });
    }
  }

  return [...groups.values()].sort(
    (left, right) => Date.parse(right.latest.createdAt) - Date.parse(left.latest.createdAt),
  );
}

export interface PaymentWindowInput {
  paidAt: string | null | undefined;
  startDate: string | null | undefined;
  endDate: string | null | undefined;
}

export type PaymentWindowDecision =
  | { eligible: true; paidAtMs: number; startMs: number; endMs: number }
  | { eligible: false; reason: string; paidAtMs?: number; startMs?: number; endMs?: number };

/**
 * Payment eligibility is determined only by Paystack's paid_at timestamp.
 * Arrival/verification time must never substitute for a missing paid_at.
 * The start instant is inclusive; the end instant is exclusive to match the voting cutoff at now >= end_date.
 */
export function evaluatePaymentWindow(input: PaymentWindowInput): PaymentWindowDecision {
  const paidAtMs = Date.parse(String(input.paidAt ?? ""));
  const startMs = Date.parse(String(input.startDate ?? ""));
  const endMs = Date.parse(String(input.endDate ?? ""));

  if (!Number.isFinite(paidAtMs)) {
    return { eligible: false, reason: "missing_or_invalid_paid_at" };
  }
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return { eligible: false, reason: "invalid_voting_period", paidAtMs };
  }
  if (paidAtMs < startMs) {
    return { eligible: false, reason: "paid_before_start", paidAtMs, startMs, endMs };
  }
  if (paidAtMs >= endMs) {
    return { eligible: false, reason: "paid_after_deadline", paidAtMs, startMs, endMs };
  }
  return { eligible: true, paidAtMs, startMs, endMs };
}

export interface ContestPaymentProtection {
  contestStatus: string | null | undefined;
  isLockedForAudit: boolean;
  adminFrozen: boolean;
  payoutRequestExists: boolean;
  escrowReleased: boolean;
  payoutStatus: string | null | undefined;
}

/** Return a review reason when a payment cannot safely be added to the vote ledger. */
export function paymentProtectionReviewReason(state: ContestPaymentProtection): string | null {
  // Paystack can notify us after the contest ends. An on-time payment remains eligible
  // unless the contest was paused, disputed, or never opened for voting.
  if (!["active", "ended", "settled"].includes(String(state.contestStatus ?? "").toLowerCase())) return "contest_not_active";
  if (state.isLockedForAudit) return "contest_locked_for_audit";
  if (state.adminFrozen) return "contest_admin_frozen";
  if (
    state.payoutRequestExists ||
    state.escrowReleased ||
    ["processing", "paid", "held"].includes(String(state.payoutStatus ?? "").toLowerCase())
  ) {
    return "payout_exists_or_already_calculated";
  }
  return null;
}

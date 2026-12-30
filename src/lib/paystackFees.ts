/**
 * SteezeVotes service charge for paid-vote checkout.
 * Charge 3% of the vote subtotal, with a GHS 0.30 minimum to protect
 * low-value transactions. This is a platform service charge, not Paystack's
 * provider fee. Keep the same formula in initialization and verification.
 */
export function calculatePaystackFee(amountGhs: number): number {
  const percentageCharge = Math.round(amountGhs * 0.03 * 100) / 100;
  return Math.max(0.30, percentageCharge);
}

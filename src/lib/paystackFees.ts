/**
 * Current Paystack Ghana fee markup used by the live checkout flow.
 * Keep this formula identical in the voter modal, initialization and verification.
 * Any formula change must be rolled out to the frontend and both server functions together.
 */
export function calculatePaystackFee(amountGhs: number): number {
  const fee = +(amountGhs * 0.0195).toFixed(2);
  return Math.max(0.20, fee);
}

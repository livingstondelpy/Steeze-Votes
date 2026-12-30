/**
 * Estimates the customer-facing markup needed to cover Paystack's 1.95% Ghana
 * transaction fee on the final charge. The one-pesewa cushion and upward
 * rounding follow Paystack's published pass-through calculation guidance.
 */
export function calculatePaystackFee(amountGhs: number): number {
  const baseAmount = Math.round(Number(amountGhs) * 100) / 100;
  if (!Number.isFinite(baseAmount) || baseAmount <= 0) return 0;
  const totalCharge = Math.ceil((baseAmount / (1 - 0.0195) + 0.01) * 100) / 100;
  return Math.round((totalCharge - baseAmount) * 100) / 100;
}

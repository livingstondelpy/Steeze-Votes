export interface PaymentIntegrityTransaction {
  id: string;
  reference?: string;
  paystackReference?: string;
  contestId?: string;
  nomineeId?: string;
  voteCount?: number;
  amountGhs?: number;
  feeGhs?: number;
  totalChargedGhs?: number;
  organizerRevenueGhs?: number;
  rssCommissionGhs?: number;
  status: string;
}

export interface PaymentIntegrityNominee {
  id: string;
  contestId?: string;
  name?: string;
  voteCount?: number;
  paidVoteCount?: number;
  freeVoteCount?: number;
}

export interface IntegrityIssue {
  code: string;
  message: string;
  count: number;
}

export interface PaymentIntegrityAudit {
  loadedTransactionCount: number;
  successfulTransactionCount: number;
  successfulVoteCount: number;
  successfulBaseAmountGhs: number;
  successfulChargeAmountGhs: number;
  duplicatePaystackReferences: number;
  arithmeticMismatches: number;
  missingPaymentIdentifiers: number;
  mismatchedContestLinks: number;
  nomineeTallyMismatches: number;
  completeEnoughForNomineeComparison: boolean;
  issues: IntegrityIssue[];
}

const closeEnough = (a: number, b: number) => Math.abs(a - b) <= 0.02;
const toAmount = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export function auditPaymentIntegrity(
  transactions: PaymentIntegrityTransaction[],
  nominees: PaymentIntegrityNominee[],
  transactionLimit = 1000,
): PaymentIntegrityAudit {
  const successful = transactions.filter((transaction) => String(transaction.status).toLowerCase() === "success");
  const referenceCounts = new Map<string, number>();
  for (const transaction of successful) {
    const reference = String(transaction.paystackReference ?? "").trim();
    if (reference) referenceCounts.set(reference, (referenceCounts.get(reference) ?? 0) + 1);
  }
  const duplicatePaystackReferences = [...referenceCounts.values()].filter((count) => count > 1).length;

  let arithmeticMismatches = 0;
  let missingPaymentIdentifiers = 0;
  let mismatchedContestLinks = 0;
  const nomineesById = new Map(nominees.map((nominee) => [nominee.id, nominee]));
  for (const transaction of successful) {
    const amount = toAmount(transaction.amountGhs);
    const fee = toAmount(transaction.feeGhs);
    const total = toAmount(transaction.totalChargedGhs);
    const organizerRevenue = toAmount(transaction.organizerRevenueGhs);
    const commission = toAmount(transaction.rssCommissionGhs);

    // Check only populated historical fields. Older rows may predate total/fee snapshots.
    if (amount <= 0 || fee < 0 || (total > 0 && total < amount)) arithmeticMismatches += 1;
    if (total > 0 && !closeEnough(amount + fee, total)) arithmeticMismatches += 1;
    if ((organizerRevenue > 0 || commission > 0) && !closeEnough(organizerRevenue + commission, amount)) {
      arithmeticMismatches += 1;
    }
    if (!String(transaction.paystackReference ?? "").trim()) arithmeticMismatches += 1;
    if (!Number.isFinite(Number(transaction.voteCount)) || !Number.isSafeInteger(Number(transaction.voteCount)) || toAmount(transaction.voteCount) < 1) arithmeticMismatches += 1;
    if (!String(transaction.contestId ?? "").trim() || !String(transaction.nomineeId ?? "").trim()) {
      missingPaymentIdentifiers += 1;
    } else {
      const nominee = nomineesById.get(String(transaction.nomineeId));
      if (!nominee || (nominee.contestId && nominee.contestId !== transaction.contestId)) mismatchedContestLinks += 1;
    }
  }

  const completeEnoughForNomineeComparison = transactions.length < transactionLimit;
  let nomineeTallyMismatches = 0;
  if (completeEnoughForNomineeComparison && (transactions.length > 0 || nominees.every((n) => toAmount(n.paidVoteCount) === 0))) {
    const paidVotesByNominee = new Map<string, number>();
    for (const transaction of successful) {
      if (!transaction.nomineeId) continue;
      paidVotesByNominee.set(
        transaction.nomineeId,
        (paidVotesByNominee.get(transaction.nomineeId) ?? 0) + toAmount(transaction.voteCount),
      );
    }
    for (const nominee of nominees) {
      const paidCount = toAmount(nominee.paidVoteCount);
      const transactionCount = paidVotesByNominee.get(nominee.id) ?? 0;
      // Skip nominees with no paid votes and no successful paid transactions. Free votes are reconciled separately.
      if (paidCount !== transactionCount) nomineeTallyMismatches += 1;
      const totalCount = toAmount(nominee.voteCount);
      const splitCount = paidCount + toAmount(nominee.freeVoteCount);
      if (totalCount !== splitCount) nomineeTallyMismatches += 1;
    }
  }

  const issues: IntegrityIssue[] = [];
  if (duplicatePaystackReferences) issues.push({
    code: "duplicate_paystack_reference",
    count: duplicatePaystackReferences,
    message: "Successful transactions share a Paystack reference. Review for duplicate processing.",
  });
  if (arithmeticMismatches) issues.push({
    code: "transaction_arithmetic",
    count: arithmeticMismatches,
    message: "Successful transaction rows have missing references, invalid vote counts, or inconsistent charge/revenue totals.",
  });
  if (missingPaymentIdentifiers) issues.push({
    code: "missing_payment_identifiers",
    count: missingPaymentIdentifiers,
    message: "Successful payment rows are missing a contest or nominee ID, so the vote credit cannot be traced to the intended contest and contestant.",
  });
  if (mismatchedContestLinks) issues.push({
    code: "mismatched_contest_links",
    count: mismatchedContestLinks,
    message: "Successful payment rows reference a missing contestant or a contestant from a different contest.",
  });
  if (nomineeTallyMismatches) issues.push({
    code: "nominee_vote_tallies",
    count: nomineeTallyMismatches,
    message: "Nominee paid/free vote totals do not reconcile with the loaded successful transactions or the nominee total.",
  });
  if (!completeEnoughForNomineeComparison) issues.push({
    code: "transaction_window_truncated",
    count: transactions.length,
    message: "The admin view is capped at 1,000 transactions. Nominee-to-transaction comparisons are withheld because older rows may be missing.",
  });
  if (transactions.length === 0 && nominees.some((n) => toAmount(n.paidVoteCount) > 0)) issues.push({
    code: "no_transactions_loaded",
    count: 1,
    message: "Paid vote totals exist but no transaction rows are available for comparison. Confirm transaction query access before treating this as a mismatch.",
  });

  return {
    loadedTransactionCount: transactions.length,
    successfulTransactionCount: successful.length,
    successfulVoteCount: successful.reduce((sum, t) => sum + toAmount(t.voteCount), 0),
    successfulBaseAmountGhs: successful.reduce((sum, t) => sum + toAmount(t.amountGhs), 0),
    successfulChargeAmountGhs: successful.reduce((sum, t) => sum + toAmount(t.totalChargedGhs || t.amountGhs), 0),
    duplicatePaystackReferences,
    arithmeticMismatches,
    missingPaymentIdentifiers,
    mismatchedContestLinks,
    nomineeTallyMismatches,
    completeEnoughForNomineeComparison,
    issues,
  };
}

# Steeze Votes — Payment Integrity and Reconciliation Review

## Purpose

Payment verification validates an individual Paystack reference before vote credit. Provider reconciliation compares Paystack's ledger/export with the platform's stored transactions, receipts, nominee counters and revenue calculations for the same time window. These are different controls.

## Verifier source review

A read-only source review on 15 December 2026 examined live `verify-paystack-vote` version 10. The reviewed implementation checked successful provider status, GHS currency, exact reference match, expected metadata, contest and nominee eligibility, vote quantity and price, amount/fee arithmetic, and duplicate-credit protection through the confirmation RPC. It also recorded an audit event when a confirmed payment could not be credited.

This was a source review, not proof that all historical payments reconcile against Paystack.

## Local reconciliation implementation

The repository includes `src/lib/paymentReconciliation.ts`, admin Technical Setup reporting and unit tests. The local audit checks for:
- duplicate or missing Paystack references;
- invalid vote counts and transaction amounts;
- inconsistencies among base amount, fee, total charge, organizer revenue and commission;
- missing or inconsistent contest/nominee links;
- nominee paid/free vote totals that do not match local transaction records;
- transaction-window truncation.

The audit uses records available to the admin session and is capped at 1,000 transactions. It is read-only and does not query Paystack or modify transaction records. A clean local result must not be described as independent provider reconciliation.

## Historical database snapshot

A read-only Supabase database check recorded on 15–16 December 2026 reported:
- 3 successful transaction rows and 26 vote credits;
- GH₵26.00 base amount, GH₵0.85 fees and GH₵26.85 total charged;
- no duplicate successful references, arithmetic mismatches or nominee paid/free split mismatches in the rows checked;
- no payout request rows at that time.

These values are a **historical snapshot**, not a claim about the current database. Re-run the read-only checks before relying on current totals. No raw voter phone numbers or Paystack references are reproduced here.

## Required acceptance tests

1. Use a provider-supported test-mode contest and disposable test transaction. Do not use a real payment or payout.
2. Compare provider reference, status, currency, amount, fee convention and metadata with the stored receipt/transaction.
3. Confirm one transaction and one vote credit for the reference; retry the same reference and verify no duplicate credit.
4. Test interrupted browser return after provider-confirmed success and confirm the webhook/recovery path safely credits or flags the payment.
5. Test failed, pending, wrong-currency, amount-mismatched, wrong-contest, post-deadline and invalid-metadata cases. Ineligible payments must not receive votes.
6. Compare the platform's successful transactions with Paystack's export for the exact same period. Investigate every difference rather than forcing totals to match.
7. Test confirmed-money/no-credit cases and ensure they are clearly flagged for investigation.

## Current disposition

- Local audit implementation and deterministic tests: present in the current repository snapshot.
- Latest branch CI: confirm the workflow result for the current `main` commit before treating it as passed. Earlier successful runs do not certify later changes.
- Fresh live database reconciliation: not established by this document.
- Independent Paystack ledger reconciliation: not established by this document.
- Payout state transitions and provider behavior: still require safe end-to-end tests.

Do not change live transaction or payout records as part of reconciliation. Keep any production function changes separate, source-verified and explicitly approved.

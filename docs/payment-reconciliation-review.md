# Steeze Votes — Payment Reconciliation Review

## Purpose

Payment verification and payment reconciliation are different controls. The live verifier checks a single Paystack reference before crediting votes. Reconciliation compares the provider's settlement view with the platform's persisted transactions, receipts, nominee counters, and revenue calculations over a defined time window.

## Live verifier source review (15 December 2026)

The live `verify-paystack-vote` function was inspected read-only (v10). It:
- requires a successful Paystack response, GHS currency, and an exact reference match;
- checks the Steeze Votes metadata marker, contest ID, nominee ID, vote count, MoMo network and phone format;
- checks the contest is eligible for paid votes and that the provider payment time fits the contest's start/end rules;
- checks the nominee belongs to the contest and is eligible;
- compares the metadata vote/bundle price against the server-configured contest/tier price and compares provider charged amount against the expected base amount plus fee;
- credits using the `confirm_paystack_vote` database RPC, checks for an existing successful transaction, and looks for a concurrently committed successful row before returning an error;
- writes an audit event for a confirmed payment that could not be credited.

The code-level protections are useful. They do **not** prove that every live Paystack transaction is represented correctly in the database or that all nominee/revenue totals reconcile over the lifetime of a contest.

## Read-only checks added on the integration branch

- `src/lib/paymentReconciliation.ts` checks successful transaction rows for duplicate Paystack references, missing references, non-positive vote counts, arithmetic inconsistencies between base amount/fee/total charged and organizer revenue/commission, and local nominee vote-total splits.
- The admin **Technical Setup** tab shows the row counts, successful amounts/votes and any local inconsistencies.
- The audit uses records already loaded into the admin session and the current query is capped at 1,000 transactions. It shows a truncation warning at the cap and does not call Paystack or modify records.
- Unit tests cover clean records, duplicate references, charge/revenue arithmetic, nominee tally mismatches, truncated transaction windows and missing records.

This is local record consistency, not provider reconciliation. Do not describe a clean local scan as an independent Paystack audit.

## Required end-to-end acceptance test

1. Choose a test-mode paid contest and a disposable test transaction/reference in a provider-supported sandbox. No real payment or live payout is used.
2. Verify the provider's reference, status, currency, amount, fee/charge convention and metadata against the matching transaction/receipt.
3. Confirm exactly one transaction represents the reference and that its credited vote count matches the selected paid bundle/quantity.
4. Confirm the intended nominee's paid vote counter and overall vote count increase by the same quantity exactly once.
5. Call the verifier again with the same reference and confirm it is idempotent: no second transaction and no second vote increment.
6. Exercise a provider-confirmed success whose app return is interrupted; confirm the webhook/reconciliation path credits or safely flags it without requiring the browser to remain open. The owner reports that the close-tab case has passed.
7. Check a failed, pending, wrong-currency, amount-mismatched, wrong-contest, post-deadline and missing/invalid-metadata scenario using safe test fixtures. No vote should be credited for an ineligible/failed payment, and confirmed-money/no-credit cases must be clearly flagged for investigation.
8. Compare the platform's successful transactions against Paystack's provider transaction export for the same time window, including totals and references. Document every difference rather than forcing totals to match.

## Current disposition

- Verifier source checks: REVIEWED.
- Read-only local audit and deterministic unit tests: ADDED TO INTEGRATION BRANCH; CI result pending final branch build.
- Live database row reconciliation: NOT RUN. The Supabase SQL connector returned a database authentication error during this work, so no assertion about current production rows can be made.
- Independent Paystack settlement reconciliation: NOT RUN.
- No live transaction or payout records were modified.


## Live read-only database reconciliation — 15 December 2026

A read-only query ran successfully against Supabase project `rvronfvwssqyrocnxgan`. It did not expose or return voter phone numbers or raw Paystack references and made no writes.

| Check | Current stored result |
|---|---:|
| Successful transaction rows | 3 |
| Vote credits recorded across those rows | 26 |
| Base transaction amount | GH₵26.00 |
| Fees | GH₵0.85 |
| Total charged | GH₵26.85 |
| Duplicate successful Paystack reference groups | 0 |
| Missing Paystack references | 0 |
| Invalid/non-positive vote count | 0 |
| Invalid amount or fee | 0 |
| Base + fee vs charged mismatches | 0 |
| Organizer revenue + RSS commission vs base amount mismatches | 0 |
| Missing contest/nominee IDs | 0 |
| Missing nominee or cross-contest linkage | 0 |
| Nominee paid/free split mismatches | 0 |
| Nominee paid totals vs successful transaction vote totals | 0 |
| Existing payout request rows | 0 |

The stored transaction arithmetic reconciles for the rows currently in the database. The current nominee tally totals also reconcile against successful transaction vote counts. The database currently reports one ended contest and two nominee rows, with 26 votes in total.

**Important limit:** this is a platform-database consistency check. It is not an independent provider reconciliation because the matching Paystack dashboard/export was not queried. Three rows is also only the current retained dataset, not proof of the entire lifetime payment ledger. The current zero payout-request count means there is no payout row on which to validate state transitions, provider confirmation, duplicate events, reversals, or retry handling.

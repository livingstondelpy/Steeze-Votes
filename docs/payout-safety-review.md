# Steeze Votes — Payout Safety Review

## Scope and current production reference

This document records read-only inspection of the live Supabase function sources on 15 December 2026. No live payout was requested and no payout record was changed.

| Live function | Observed version | What was reviewed |
|---|---:|---|
| `request-organizer-payout` | v5 | Existing-request checks and request creation |
| `authorize-organizer-payout` | v7 | Admin authorization, eligibility, claimed processing state, committed amount calculation |
| `reconcile-organizer-payout` | v1 | Provider-confirmed reconciliation and amount/currency comparisons |
| `paystack-transfer-webhook` | v8 | Signature verification, duplicate event protection, terminal states and transfer transitions |

The live versions are authoritative. GitHub's copies may differ, so do not deploy these function files from GitHub. Send proposed diffs and this review to Claude before any change to the live functions.

## Findings from source review

### High priority: a held payout is not consistently counted as an active commitment

- The live `request-organizer-payout` source checks active requests with statuses `pending`, `processing`, and `paid`, but the query reviewed does not include `held`. This creates a path where a held request may not block another request.
- The live `authorize-organizer-payout` source calculates previously committed payouts from `processing` and `paid`, but the query reviewed does not include `held`. A held/reversed request may therefore not reduce the remaining balance during authorization.
- Recommended control: treat `held` as a blocking, unreconciled commitment in both request and authorization paths. Never release the hold automatically. A separate audited admin reconciliation should resolve it only after evidence is reviewed.

### Review before changing the unique index

An existing migration was reported applied directly to Supabase by the platform owner. It creates a unique index on `payout_requests(contest_id)` for statuses `pending`, `processing`, `paid`, and `held`. Including `paid` means a contest cannot create a second payout request after the first is paid. Confirm that the business model intends exactly one final payout per contest before changing that index. Do not loosen the index merely to make retries work; use a controlled retry/reconciliation flow.

### Controls already present in live sources

- Authorization requires an admin role in `user_roles`.
- Payout authorization contains contest-end, dispute-window, audit-lock, organizer/contest-integrity, payout-enabled and live-Paystack-mode checks.
- It claims the payout by a conditional state transition before initiating a transfer.
- Reconciliation checks provider transfer status/amount/currency before marking a request paid and does not treat an expired or delayed response as success.
- The live version 8 webhook includes the owner's close-tab safety net and state-transition safeguards. The user successfully tested paying and closing the tab; that scenario passed in their test. Do not replace this live version with a stale GitHub copy.

These are source findings and previously reported manual tests, not a complete payout acceptance test.

## Required pre-launch test matrix

All payout provider tests require a safe sandbox/test facility. Do not run these by sending real money to an organizer or by changing production payout records.

| Scenario | Required passing behavior | Current result |
|---|---|---|
| Ineligible contest / organizer | Request and authorization rejected with no transfer created | NOT TESTED |
| Destination MoMo missing, invalid or changed | No transfer; destination bound to authorized request and audited | NOT TESTED |
| Amount, currency, fees and net share | Server-calculated values used; client-supplied amounts cannot override | NOT TESTED |
| Two simultaneous payout requests | Only one active claim; second request is rejected safely | NOT TESTED |
| Existing `held` request | New payout blocked and remaining committed balance includes held amount | OPEN CODE FINDING |
| Provider reports failed transfer | Never marked paid; request remains recoverable/held with audit trail | NOT TESTED |
| Provider timeout / no definitive result | Remains processing/pending reconciliation; no retry that could double-pay | NOT TESTED |
| Duplicate success webhook | Only one state transition; no duplicate settlement | NOT TESTED |
| Duplicate failure / reversal webhook | Idempotent handling; paid funds are not silently restored or re-sent | NOT TESTED |
| Reversal after a paid result | Hold for manual reconciliation; balance/ledger correction is explicit and audited | NOT TESTED |
| Provider-confirmed completion | Reconcile only after verified provider success, correct reference, amount and currency | NOT TESTED |
| Close tab after authorization | Callback/webhook recovers state without requiring the browser return | PASS per owner test |
| Repeated admin approval / concurrent authorization | Compare-and-set permits only one transfer creation | NOT TESTED |
| Audit trail and organizer visibility | Request, provider reference, fees, state changes and failure explanation persist | PARTIAL / NOT TESTED |

## Safe next steps

1. Have Claude review this document against the exact live v5/v7/v1/v8 sources, including idempotency and retry semantics.
2. Prepare version-specific diffs for the two `held` gaps, plus tests for the one-payout-per-contest index. Do not copy stale GitHub code wholesale over live functions.
3. Establish a provider-safe sandbox or a disposable non-production Supabase environment to exercise failed, delayed, duplicate and reversal events end-to-end.
4. Reconcile a single payout end-to-end using provider reference, exact amount/currency, current payout row state and audit records before considering this PASS.
5. Keep real payouts disabled during testing. Do not mark this section PASS based on the UI-only payout simulation panel.


The source fingerprints and a compact patch packet are now recorded in [`docs/payout-held-state-patch.md`](./payout-held-state-patch.md). It targets only the live v5/v7 source versions identified above; it does not change the runtime function files or live Supabase functions.

## Exact proposed live-source corrections for Claude review

These are targeted proposed changes, not deployed code. Apply them only after reviewing the live source hashes above and confirming the one-payout-per-contest model.

In live `request-organizer-payout`, change the existing-request status list from:

```ts
.in("status", ["pending", "processing", "paid"])
```

to:

```ts
.in("status", ["pending", "processing", "paid", "held"])
```

This makes a request that is held for investigation block a second request instead of being overlooked.

In live `authorize-organizer-payout`, change the previously committed payout query from:

```ts
.in("status", ["processing", "paid"])
```

to:

```ts
.in("status", ["processing", "paid", "held"])
```

A held request then remains a conservative commitment until an administrator reconciles it. Do not just subtract held amounts or automatically reopen a contest because a transfer is reversed; that needs an explicit ledger adjustment and audit decision.

Before deploying, review these additional points in the exact live code:
- The one-request-per-contest filtered unique index must match the intended final settlement model; do not make paid requests reusable by simply removing `paid` from the unique predicate.
- Validate that every authorization amount is derived on the server from persisted verified revenue, that a recipient cannot change between authorization and provider call, and that the same idempotency reference is used after a timeout.
- Confirm that status transitions are compare-and-set operations and update zero rows on a concurrent/replayed state rather than creating another transfer.
- Confirm the signature and duplicate-event checks in live webhook v8 still include the owner's `charge.success` safety net. Never overwrite it with a stale repository copy.

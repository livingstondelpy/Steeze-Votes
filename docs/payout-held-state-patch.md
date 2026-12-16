# Payout held-state patch — live-source review packet

Updated: 16 December 2026

## Why this file exists

The two fixes below are prepared against the **actual live Supabase function sources**, not the potentially stale GitHub runtime copies. They are a small review patch, not a deployment. Do not copy these function implementations from the repository to Supabase, and do not initiate a production payout as a test.

## Exact live source fingerprints inspected

| Live function | Version | SHA-256 fingerprint returned by Supabase |
|---|---:|---|
| `request-organizer-payout` | 5 | `4e9317b4754a1a27e0c0ea043d7f3f241df922c6640fbe32e5870e28ee1bf02c` |
| `authorize-organizer-payout` | 7 | `3aaa22cdffa3379612a53002e8683284075ef309c56b222445d9910e30fd019a` |

## Patch A — active-request conflict check

In live `request-organizer-payout` v5, the query currently excludes `held`:

```ts
const { data: existing, error: existingError } = await db
  .from("payout_requests")
  .select("id,status")
  .eq("contest_id", contestId)
  .in("status", ["pending", "processing", "paid"])
  .limit(1)
  .maybeSingle();
```

Proposed change:

```ts
.in("status", ["pending", "processing", "paid", "held"])
```

A held request should block a second request until an explicit reconciliation decision is recorded.

## Patch B — available-revenue commitment calculation

In live `authorize-organizer-payout` v7, the existing committed payout query excludes `held`:

```ts
const { data: previous, error: prevError } = await db.from("payout_requests")
  .select("net_payout_ghs,status").eq("contest_id", payout.contest_id).neq("id", payout.id)
  .in("status", ["processing", "paid"]);
```

Proposed change:

```ts
.in("status", ["processing", "paid", "held"])
```

This keeps uncertain or reversed transfers committed against the available balance until they have been investigated. A held amount must not be automatically released or a transfer automatically retried.

## Existing database guard

The live migration history includes `20261206035054_rebuild_payout_duplicate_guard_include_held`. A previous read confirmed the filtered unique index covers `pending`, `processing`, `paid` and `held`. Do not loosen that index without first confirming the business rule for one final payout per contest. It is a second guard against duplicate active requests; it is not a replacement for clear status checks.

## Required tests before any deployment

1. A request with an existing `held` payout is rejected clearly, and no second payout row is created.
2. A held payout is included in committed revenue during authorization calculations.
3. A paid or held payout cannot be initiated a second time.
4. Concurrent authorization allows only one compare-and-set claim and one Paystack transfer reference.
5. Timeout, duplicated callbacks, failure and reversal remain idempotent and never create an automatic second transfer.
6. The owner’s live webhook v8 close-tab safety net and transition guards remain intact.
7. A disposable sandbox is used for integration tests; no production payout is sent and no production payout rows are mutated for testing.

## Current status

**Patch drafted; live functions unchanged.** Claude must review the patch against the same live source versions before it is applied. No function was deployed or overwritten by this change.

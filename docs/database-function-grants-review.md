# Supabase function EXECUTE grants — review packet

Updated: 16 December 2026. Production read-only inspection only; no production changes have been made.

## Observed findings

Supabase's security scan reported four SECURITY DEFINER functions executable by `anon` and `authenticated`:

| Function | Why access is needed | Proposed treatment |
|---|---|---|
| `enforce_dispute_window_on_end()` | Trigger function on `public.contests` before update | Revoke direct EXECUTE from `PUBLIC`, `anon`, and `authenticated`. The trigger itself remains installed. |
| `owns_contest(uuid)` | RLS helper referenced by policies scoped to `authenticated` on nominees, bundles | Remove inherited/PUBLIC and anon access; explicitly retain authenticated and service_role access. |
| `is_admin()` | Existing RLS policies for tables including organizers, contests, transactions, audit logs, settings, and payouts currently use `roles={public}` and call this helper | Keep anon/authenticated execute access for compatibility. Do not revoke until policies are properly re-scoped or rewritten and tested; this function returns only whether the current session is an admin. |
| `recent_paid_votes(uuid)` | Public UI displays the last-hour paid-vote count for contests with `show_public=true` | Keep anon/authenticated execute access for the intended public aggregate endpoint. Review its data-minimization/abuse controls separately; do not simply revoke public access and break the homepage. |

The live trigger `trg_enforce_dispute_window_on_end` is a BEFORE UPDATE, ROW trigger on `public.contests`. The source of `is_admin()` checks `auth.uid()` against `public.user_roles`; `owns_contest(uuid)` checks whether `auth.uid()` owns the requested contest. The policy inspection shows `owns_contest` is only used by authenticated-scoped policies.

## Proposed migration

`supabase/migrations/20261216023500_restrict_nonpublic_function_execution.sql` is a draft on the integration branch. It contains the grant changes above and deliberately retains public execution where current policy or homepage behavior requires it.

## Verification gates

1. Have Claude review the grant changes against current live policies, trigger execution semantics and Supabase's linter.
2. Apply only after review and only after rechecking current function grants/policy definitions; stop if the live schema differs.
3. After applying, validate contest ending still stamps the full dispute window, signed-in organizer nominee/bundle writes remain functional, and anonymous public contest reads and recent paid-vote counts still work.
4. Re-run Supabase security advisors. The `is_admin()` and `recent_paid_votes(uuid)` findings may remain intentionally because those functions are designed to service existing public policies or public aggregate UI. Resolve them only through an alternate reviewed design, not blanket revocation.

**Status: prepared for review, not applied.** No production schema was changed by this task.

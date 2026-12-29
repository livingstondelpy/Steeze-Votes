-- Harden trigger-only functions against direct PostgREST RPC execution.
-- Trigger execution does not require callers to hold EXECUTE on the trigger function.
REVOKE EXECUTE ON FUNCTION public.enforce_dispute_window_on_end() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_unique_organizer_contact_phone() FROM PUBLIC, anon, authenticated;

-- Pin the search path for this immutable helper to remove mutable-search_path lint.
ALTER FUNCTION public.normalize_organizer_phone(text)
  SET search_path = pg_catalog, public, pg_temp;

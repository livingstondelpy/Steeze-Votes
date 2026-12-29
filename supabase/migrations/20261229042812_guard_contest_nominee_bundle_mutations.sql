ALTER TABLE public.contests
  ADD COLUMN IF NOT EXISTS admin_frozen boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.guard_nominee_mutations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_is_admin boolean := false;
  v_contest_id uuid;
  v_is_locked boolean := false;
  v_admin_frozen boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.vote_count := 0;
    NEW.free_vote_count := 0;
    NEW.paid_vote_count := 0;
    NEW.total_amount_ghs := 0;
  END IF;

  IF current_user IN ('postgres', 'service_role') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  v_is_admin := public.is_admin();
  IF v_is_admin THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.contest_id IS DISTINCT FROM OLD.contest_id THEN
      RAISE EXCEPTION 'Non-admins cannot move a nominee to another contest'
        USING ERRCODE = '42501';
    END IF;

    IF ROW(
      NEW.vote_count, NEW.free_vote_count,
      NEW.paid_vote_count, NEW.total_amount_ghs
    ) IS DISTINCT FROM ROW(
      OLD.vote_count, OLD.free_vote_count,
      OLD.paid_vote_count, OLD.total_amount_ghs
    ) THEN
      RAISE EXCEPTION 'Nominee vote totals can only be changed by secure voting operations or admins'
        USING ERRCODE = '42501';
    END IF;

    IF (
      OLD.vote_count > 0 OR OLD.free_vote_count > 0
      OR OLD.paid_vote_count > 0 OR OLD.total_amount_ghs > 0
    ) AND ROW(
      NEW.name, NEW.stage_name, NEW.voting_code
    ) IS DISTINCT FROM ROW(
      OLD.name, OLD.stage_name, OLD.voting_code
    ) THEN
      RAISE EXCEPTION 'Nominee name, stage name and voting code cannot change after voting begins'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_contest_id := OLD.contest_id;
  ELSE
    v_contest_id := NEW.contest_id;
  END IF;

  SELECT c.is_locked_for_audit, c.admin_frozen
    INTO v_is_locked, v_admin_frozen
  FROM public.contests c
  WHERE c.id = v_contest_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contest not found for nominee mutation'
      USING ERRCODE = '42501';
  END IF;

  IF COALESCE(v_is_locked, false) OR COALESCE(v_admin_frozen, false) THEN
    RAISE EXCEPTION 'Organizers cannot change nominees while the contest is locked or frozen'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_nominee_mutations ON public.nominees;
CREATE TRIGGER trg_guard_nominee_mutations
BEFORE INSERT OR UPDATE OR DELETE ON public.nominees
FOR EACH ROW EXECUTE FUNCTION public.guard_nominee_mutations();

CREATE OR REPLACE FUNCTION public.guard_contest_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_is_admin boolean := false;
BEGIN
  IF current_user IN ('postgres', 'service_role') THEN
    RETURN NEW;
  END IF;

  v_is_admin := public.is_admin();

  IF TG_OP = 'INSERT' THEN
    IF v_is_admin THEN RETURN NEW; END IF;

    IF NEW.status::text NOT IN ('draft', 'pending_review') THEN
      RAISE EXCEPTION 'Organizers may only create draft or pending-review contests'
        USING ERRCODE = '42501';
    END IF;

    NEW.featured := false;
    NEW.banner_order := 0;
    NEW.is_locked_for_audit := false;
    NEW.admin_frozen := false;
    NEW.payout_status := 'pending'::public.payout_status;
    NEW.escrow_released := false;
    NEW.dispute_hold_until := NULL;
    NEW.dispute_deadline := NULL;
    NEW.rejection_reason := NULL;
    RETURN NEW;
  END IF;

  IF (
    OLD.status::text IN ('active', 'paused', 'ended', 'disputed', 'settled')
    OR NEW.status::text IN ('active', 'paused', 'ended', 'disputed', 'settled')
  ) AND ROW(
    NEW.price_per_vote, NEW.contest_type, NEW.start_date, NEW.end_date
  ) IS DISTINCT FROM ROW(
    OLD.price_per_vote, OLD.contest_type, OLD.start_date, OLD.end_date
  ) THEN
    RAISE EXCEPTION 'Price, contest type and dates cannot be changed after approval'
      USING ERRCODE = '42501';
  END IF;

  IF v_is_admin THEN
    RETURN NEW;
  END IF;

  IF COALESCE(OLD.is_locked_for_audit, false) OR COALESCE(OLD.admin_frozen, false) THEN
    RAISE EXCEPTION 'This contest is locked for audit or frozen by an administrator'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.organizer_id IS DISTINCT FROM OLD.organizer_id THEN
    RAISE EXCEPTION 'Organizers cannot transfer contest ownership'
      USING ERRCODE = '42501';
  END IF;

  IF ROW(
    NEW.featured, NEW.banner_order, NEW.is_locked_for_audit, NEW.admin_frozen,
    NEW.payout_status, NEW.escrow_released, NEW.dispute_hold_until,
    NEW.dispute_deadline, NEW.rejection_reason
  ) IS DISTINCT FROM ROW(
    OLD.featured, OLD.banner_order, OLD.is_locked_for_audit, OLD.admin_frozen,
    OLD.payout_status, OLD.escrow_released, OLD.dispute_hold_until,
    OLD.dispute_deadline, OLD.rejection_reason
  ) THEN
    RAISE EXCEPTION 'Only admins may change protected contest fields'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status::text = 'draft' AND NEW.status::text = 'pending_review')
      OR (OLD.status::text = 'pending_review' AND NEW.status::text = 'draft')
      OR (OLD.status::text = 'active' AND NEW.status::text IN ('paused', 'ended'))
      OR (OLD.status::text = 'paused' AND NEW.status::text IN ('active', 'ended'))
    ) THEN
      RAISE EXCEPTION 'Organizer status transition is not allowed'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.status::text = 'active'
       AND OLD.status::text <> 'active'
       AND NEW.end_date <= statement_timestamp() THEN
      RAISE EXCEPTION 'An expired contest cannot be resumed by an organizer'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_00_guard_contest_changes ON public.contests;
CREATE TRIGGER trg_00_guard_contest_changes
BEFORE INSERT OR UPDATE ON public.contests
FOR EACH ROW EXECUTE FUNCTION public.guard_contest_changes();

CREATE OR REPLACE FUNCTION public.guard_bundle_tier_mutations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_is_admin boolean := false;
  v_contest_id uuid;
  v_status text;
  v_is_locked boolean := false;
  v_admin_frozen boolean := false;
BEGIN
  IF current_user IN ('postgres', 'service_role') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  v_is_admin := public.is_admin();
  IF v_is_admin THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_contest_id := NEW.contest_id;
  ELSE
    v_contest_id := OLD.contest_id;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.contest_id IS DISTINCT FROM OLD.contest_id THEN
    RAISE EXCEPTION 'Organizers cannot move bundle tiers between contests'
      USING ERRCODE = '42501';
  END IF;

  SELECT c.status::text, c.is_locked_for_audit, c.admin_frozen
    INTO v_status, v_is_locked, v_admin_frozen
  FROM public.contests c
  WHERE c.id = v_contest_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contest not found for bundle change'
      USING ERRCODE = '42501';
  END IF;

  IF COALESCE(v_is_locked, false) OR COALESCE(v_admin_frozen, false) THEN
    RAISE EXCEPTION 'Organizers cannot change bundles while a contest is locked or frozen'
      USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('draft', 'pending_review') THEN
    RAISE EXCEPTION 'Organizers cannot change bundles after contest approval'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_00_guard_bundle_tiers ON public.bundle_tiers;
CREATE TRIGGER trg_00_guard_bundle_tiers
BEFORE INSERT OR UPDATE OR DELETE ON public.bundle_tiers
FOR EACH ROW EXECUTE FUNCTION public.guard_bundle_tier_mutations();

REVOKE ALL ON FUNCTION public.guard_nominee_mutations() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guard_contest_changes() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guard_bundle_tier_mutations() FROM PUBLIC, anon, authenticated, service_role;

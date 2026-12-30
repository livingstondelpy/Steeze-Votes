-- Keep nominee management consistent with organizer terms and preserve recorded vote history.
begin;

CREATE OR REPLACE FUNCTION public.guard_nominee_mutations()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_admin boolean := false;
  v_contest_id uuid;
  v_is_locked boolean := false;
  v_admin_frozen boolean := false;
  v_contest_status text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.vote_count := 0;
    NEW.free_vote_count := 0;
    NEW.paid_vote_count := 0;
    NEW.total_amount_ghs := 0;
  END IF;

  IF TG_OP = 'DELETE'
     AND current_user NOT IN ('postgres', 'service_role')
     AND (
       COALESCE(OLD.vote_count, 0) > 0 OR
       COALESCE(OLD.free_vote_count, 0) > 0 OR
       COALESCE(OLD.paid_vote_count, 0) > 0 OR
       COALESCE(OLD.total_amount_ghs, 0) > 0
     ) THEN
    RAISE EXCEPTION 'A contestant with recorded votes cannot be deleted'
      USING ERRCODE = '42501';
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

  SELECT c.status::text, c.is_locked_for_audit, c.admin_frozen
    INTO v_contest_status, v_is_locked, v_admin_frozen
  FROM public.contests c
  WHERE c.id = v_contest_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contest not found for nominee mutation'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' AND v_contest_status NOT IN ('draft', 'pending_review') THEN
    RAISE EXCEPTION 'New contestants can only be added before a contest goes live'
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

commit;

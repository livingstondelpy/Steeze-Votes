-- Track the configured dispute-window rule in source control.
BEGIN;

CREATE OR REPLACE FUNCTION public.enforce_dispute_window_on_end()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_hours integer;
  v_floor timestamptz;
BEGIN
  IF NEW.status::text IN ('ended', 'settled')
     AND OLD.status::text NOT IN ('ended', 'settled') THEN
    BEGIN
      SELECT (value #>> '{}')::integer INTO v_hours
      FROM public.platform_settings WHERE key = 'dispute_window_hours';
    EXCEPTION WHEN OTHERS THEN
      v_hours := NULL;
    END;
    v_hours := COALESCE(v_hours, 48);
    v_floor := now() + make_interval(hours => v_hours);
    NEW.dispute_hold_until := GREATEST(COALESCE(NEW.dispute_hold_until, v_floor), v_floor);
    NEW.dispute_deadline := GREATEST(COALESCE(NEW.dispute_deadline, v_floor), v_floor);
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_dispute_window_on_end ON public.contests;
CREATE TRIGGER trg_enforce_dispute_window_on_end
BEFORE UPDATE OF status ON public.contests
FOR EACH ROW EXECUTE FUNCTION public.enforce_dispute_window_on_end();

COMMIT;

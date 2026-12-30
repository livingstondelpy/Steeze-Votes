-- Save platform controls and synchronize organizer-level enforcement in one Admin-only transaction.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_update_platform_settings(p_updates jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_invalid_key text;
  v_commission_rate numeric;
  v_cap_numeric numeric;
  v_cap integer;
  v_maintenance boolean;
  v_synced_organizers integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required to update platform settings'
      USING ERRCODE = '42501';
  END IF;

  IF p_updates IS NULL OR jsonb_typeof(p_updates) IS DISTINCT FROM 'object' OR p_updates = '{}'::jsonb THEN
    RAISE EXCEPTION 'At least one valid platform setting is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT entry.key INTO v_invalid_key
  FROM jsonb_object_keys(p_updates) AS entry(key)
  WHERE entry.key <> ALL (ARRAY[
    'default_commission_rate', 'max_active_contests_per_organizer',
    'paystack_payouts_enabled', 'maintenance_mode'
  ])
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Unsupported platform setting: %', v_invalid_key
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('steezevotes_admin_platform_settings'));

  IF p_updates ? 'default_commission_rate' THEN
    IF jsonb_typeof(p_updates->'default_commission_rate') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Commission rate must be a number between 0 and 1' USING ERRCODE = '22023';
    END IF;
    v_commission_rate := (p_updates->>'default_commission_rate')::numeric;
    IF v_commission_rate < 0 OR v_commission_rate > 1 THEN
      RAISE EXCEPTION 'Commission rate must be between 0 and 1' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.platform_settings(key, value)
    VALUES ('default_commission_rate', to_jsonb(v_commission_rate))
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
  END IF;

  IF p_updates ? 'max_active_contests_per_organizer' THEN
    IF jsonb_typeof(p_updates->'max_active_contests_per_organizer') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Active contest cap must be an integer between 1 and 50' USING ERRCODE = '22023';
    END IF;
    v_cap_numeric := (p_updates->>'max_active_contests_per_organizer')::numeric;
    IF v_cap_numeric <> trunc(v_cap_numeric) OR v_cap_numeric < 1 OR v_cap_numeric > 50 THEN
      RAISE EXCEPTION 'Active contest cap must be an integer between 1 and 50' USING ERRCODE = '22023';
    END IF;
    v_cap := v_cap_numeric::integer;

    INSERT INTO public.platform_settings(key, value)
    VALUES ('max_active_contests_per_organizer', to_jsonb(v_cap)),
           ('default_active_contest_cap', to_jsonb(v_cap))
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

    UPDATE public.organizers SET active_contest_limit = v_cap;
    GET DIAGNOSTICS v_synced_organizers = ROW_COUNT;
  END IF;

  IF p_updates ? 'paystack_payouts_enabled' THEN
    IF jsonb_typeof(p_updates->'paystack_payouts_enabled') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Payout availability must be true or false' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.platform_settings(key, value)
    VALUES ('paystack_payouts_enabled', p_updates->'paystack_payouts_enabled')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
  END IF;

  IF p_updates ? 'maintenance_mode' THEN
    IF jsonb_typeof(p_updates->'maintenance_mode') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Maintenance mode must be true or false' USING ERRCODE = '22023';
    END IF;
    v_maintenance := (p_updates->>'maintenance_mode')::boolean;
    INSERT INTO public.platform_settings(key, value)
    VALUES ('maintenance_mode', to_jsonb(v_maintenance)),
           ('platform_live', to_jsonb(NOT v_maintenance))
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
  END IF;

  RETURN jsonb_build_object('success', true, 'organizers_synced', v_synced_organizers);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_platform_settings(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_platform_settings(jsonb) TO authenticated;

COMMIT;

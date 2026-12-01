-- Reconcile production hardening into the repository migration history.
-- Safe to re-run against environments where the equivalent changes were applied manually.
-- No existing contest, vote, transaction, or organizer records are deleted.

ALTER TABLE public.contests ADD COLUMN IF NOT EXISTS slug text;
CREATE UNIQUE INDEX IF NOT EXISTS contests_slug_unique ON public.contests (slug) WHERE slug IS NOT NULL;
ALTER TABLE public.contests ADD COLUMN IF NOT EXISTS terms_and_conditions text;
ALTER TABLE public.contests ADD COLUMN IF NOT EXISTS collect_voter_contacts boolean NOT NULL DEFAULT false;
ALTER TABLE public.contests ADD COLUMN IF NOT EXISTS show_public_results boolean NOT NULL DEFAULT true;
ALTER TABLE public.contests ADD COLUMN IF NOT EXISTS dispute_deadline timestamptz;
ALTER TABLE public.contests ADD COLUMN IF NOT EXISTS rejection_reason text;
ALTER TABLE public.contests ADD COLUMN IF NOT EXISTS is_locked_for_audit boolean NOT NULL DEFAULT false;
ALTER TABLE public.nominees ADD COLUMN IF NOT EXISTS stage_name text;
ALTER TABLE public.bundle_tiers ADD COLUMN IF NOT EXISTS label text;

INSERT INTO public.platform_settings (key, value)
VALUES
  ('default_commission_rate', to_jsonb(0.10::numeric)),
  ('max_active_contests_per_organizer', to_jsonb(4)),
  ('maintenance_mode', to_jsonb(false))
ON CONFLICT (key) DO NOTHING;

CREATE UNIQUE INDEX IF NOT EXISTS payout_requests_one_active_per_contest
  ON public.payout_requests (contest_id)
  WHERE status IN ('pending', 'processing', 'paid');

-- Remove the duplicate of the older unique index on (contest_id, phone_hash).
-- The original unique_contest_voter_free_vote index remains the source of uniqueness.
DROP INDEX IF EXISTS public.free_vote_records_one_phone_per_contest;

CREATE OR REPLACE FUNCTION public.cast_free_vote(
  p_contest_id uuid,
  p_nominee_id uuid,
  p_phone text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_contest_type public.contest_type;
  v_contest_status public.contest_status;
  v_phone_digits text;
  v_phone_hash text;
  v_inserted integer;
BEGIN
  SELECT contest_type, status INTO v_contest_type, v_contest_status
  FROM public.contests WHERE id = p_contest_id;

  IF v_contest_type IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contest not found');
  END IF;
  IF v_contest_type <> 'free' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not a free contest');
  END IF;
  IF v_contest_status <> 'active' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contest is not active');
  END IF;
  v_phone_digits := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  IF length(v_phone_digits) < 9 OR length(v_phone_digits) > 15 THEN
    RETURN jsonb_build_object('success', false, 'error', 'A valid phone number is required');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.nominees
    WHERE id = p_nominee_id AND contest_id = p_contest_id AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Active nominee does not belong to this contest');
  END IF;

  -- Phone possession is not verified here. Public execution remains revoked until
  -- a trusted server-side SMS OTP verifier is implemented.
  v_phone_hash := public.hash_phone(v_phone_digits);
  INSERT INTO public.free_vote_records (contest_id, nominee_id, phone_hash)
  VALUES (p_contest_id, p_nominee_id, v_phone_hash)
  ON CONFLICT (contest_id, phone_hash) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Free vote already used for this contest');
  END IF;

  UPDATE public.nominees
  SET vote_count = vote_count + 1, free_vote_count = free_vote_count + 1
  WHERE id = p_nominee_id AND contest_id = p_contest_id;
  RETURN jsonb_build_object('success', true);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.cast_free_vote(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cast_free_vote(uuid, uuid, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.get_my_votes(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.hash_phone(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_reveal_voter_phone(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reveal_voter_phone(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.confirm_paystack_vote(text, text, uuid, uuid, integer, numeric, numeric, text, public.momo_network) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_paystack_vote(text, text, uuid, uuid, integer, numeric, numeric, text, public.momo_network) TO service_role;

-- The auth trigger may call this function, but API clients must not call it directly.
CREATE OR REPLACE FUNCTION public.handle_new_organizer_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.raw_user_meta_data ->> 'account_type' = 'organizer' THEN
    INSERT INTO public.organizers (
      id, email, organization_name, contact_phone, momo_number, momo_network, status
    )
    VALUES (
      NEW.id,
      COALESCE(NEW.email, ''),
      COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'organization_name', ''), 'Organizer'),
      COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'contact_phone', ''), ''),
      COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'momo_number', ''), NULLIF(NEW.raw_user_meta_data ->> 'contact_phone', ''), ''),
      COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'momo_network', ''), 'MTN')::public.momo_network,
      'pending'::public.organizer_status
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_roles (user_id, role)
    SELECT NEW.id, 'organizer'::public.app_role
    WHERE NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = NEW.id AND ur.role = 'organizer'::public.app_role
    );
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS on_auth_user_created_organizer ON auth.users;
CREATE TRIGGER on_auth_user_created_organizer
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_organizer_user();
REVOKE EXECUTE ON FUNCTION public.handle_new_organizer_user() FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Approved organizers insert own contests" ON public.contests;
CREATE POLICY "Approved organizers insert own contests"
ON public.contests FOR INSERT TO authenticated
WITH CHECK (
  organizer_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.organizers o
    WHERE o.id = auth.uid() AND o.status = 'approved'::public.organizer_status
  )
);

DROP POLICY IF EXISTS "Approved organizers update own contests" ON public.contests;
CREATE POLICY "Approved organizers update own contests"
ON public.contests FOR UPDATE TO authenticated
USING (
  (organizer_id = auth.uid() AND EXISTS (
    SELECT 1 FROM public.organizers o
    WHERE o.id = auth.uid() AND o.status = 'approved'::public.organizer_status
  )) OR public.is_admin()
)
WITH CHECK (
  (organizer_id = auth.uid() AND EXISTS (
    SELECT 1 FROM public.organizers o
    WHERE o.id = auth.uid() AND o.status = 'approved'::public.organizer_status
  )) OR public.is_admin()
);

-- Fix the nil-UUID dependency and keep the global setting as the fallback cap.
CREATE OR REPLACE FUNCTION public.enforce_active_contest_cap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_active_count integer;
  v_cap integer;
  v_global_cap integer;
BEGIN
  IF NEW.status IN ('active', 'pending_review') THEN
    SELECT active_contest_limit INTO v_cap
    FROM public.organizers WHERE id = NEW.organizer_id;

    SELECT CASE
      WHEN value IS NULL THEN NULL
      WHEN jsonb_typeof(value) = 'number' THEN (value #>> '{}')::integer
      ELSE NULLIF(value #>> '{}', '')::integer
    END
    INTO v_global_cap
    FROM public.platform_settings
    WHERE key = 'max_active_contests_per_organizer';

    v_cap := COALESCE(v_cap, v_global_cap, 4);

    SELECT COUNT(*) INTO v_active_count
    FROM public.contests
    WHERE organizer_id = NEW.organizer_id
      AND status IN ('active', 'pending_review')
      AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

    IF v_active_count >= v_cap THEN
      RAISE EXCEPTION 'Organizer has reached their active contest limit of %', v_cap;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_active_contest_cap ON public.contests;
CREATE TRIGGER trg_active_contest_cap
BEFORE INSERT OR UPDATE ON public.contests
FOR EACH ROW EXECUTE FUNCTION public.enforce_active_contest_cap();

-- Critical: profile RLS alone does not protect privileged columns on the owner's row.
CREATE OR REPLACE FUNCTION public.guard_organizer_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND NOT public.is_admin() THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.active_contest_limit IS DISTINCT FROM OLD.active_contest_limit
       OR NEW.paystack_recipient_code IS DISTINCT FROM OLD.paystack_recipient_code
       OR NEW.momo_verified_at IS DISTINCT FROM OLD.momo_verified_at
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Organizer approval, account identity, contest limits and payout verification fields are admin-managed';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_organizer_privileged_fields ON public.organizers;
CREATE TRIGGER guard_organizer_privileged_fields
BEFORE UPDATE ON public.organizers
FOR EACH ROW EXECUTE FUNCTION public.guard_organizer_privileged_fields();

-- Defense in depth: only the service role may write webhook event records.
ALTER TABLE public.paystack_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paystack_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.paystack_webhook_events TO service_role;

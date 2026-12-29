CREATE OR REPLACE FUNCTION public.protect_organizer_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- auth.role() reflects the request JWT role even inside SECURITY DEFINER.
  -- Admin changes are allowed; ordinary organizers cannot alter privileged fields.
  IF COALESCE(auth.role(), '') = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.active_contest_limit IS DISTINCT FROM OLD.active_contest_limit
     OR NEW.paystack_recipient_code IS DISTINCT FROM OLD.paystack_recipient_code
     OR NEW.momo_verified_at IS DISTINCT FROM OLD.momo_verified_at
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'You are not permitted to change organizer approval or payout verification fields'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

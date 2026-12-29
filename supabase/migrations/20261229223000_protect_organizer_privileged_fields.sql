-- Prevent organizers from self-approving or modifying payout verification state.
-- Admin and trusted backend roles retain their existing administrative workflows.
CREATE OR REPLACE FUNCTION public.protect_organizer_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user IN ('postgres', 'service_role') OR public.is_admin() THEN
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

REVOKE ALL ON FUNCTION public.protect_organizer_privileged_fields() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.protect_organizer_privileged_fields() FROM anon;
REVOKE ALL ON FUNCTION public.protect_organizer_privileged_fields() FROM authenticated;

DROP TRIGGER IF EXISTS protect_organizer_privileged_fields ON public.organizers;
CREATE TRIGGER protect_organizer_privileged_fields
BEFORE UPDATE ON public.organizers
FOR EACH ROW
EXECUTE FUNCTION public.protect_organizer_privileged_fields();

-- Prevent organizer self-service updates from changing payout destinations or identity details.
-- Admins and trusted server-side operations retain the existing privileged path.
CREATE OR REPLACE FUNCTION public.guard_organizer_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_auth_admin')
     OR auth.role() = 'service_role'
     OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.id IS DISTINCT FROM auth.uid()
       OR NEW.status IS DISTINCT FROM 'pending'::public.organizer_status
       OR NEW.active_contest_limit IS DISTINCT FROM 4
       OR NEW.paystack_recipient_code IS NOT NULL
       OR NEW.momo_verified_at IS NOT NULL
       OR lower(NEW.email) IS DISTINCT FROM lower(coalesce(auth.jwt() ->> 'email', '')) THEN
      RAISE EXCEPTION 'Organizer self-registration may only create a pending profile with default limits and no payout verification';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.organization_name IS DISTINCT FROM OLD.organization_name
     OR NEW.contact_phone IS DISTINCT FROM OLD.contact_phone
     OR NEW.momo_number IS DISTINCT FROM OLD.momo_number
     OR NEW.momo_network IS DISTINCT FROM OLD.momo_network
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.active_contest_limit IS DISTINCT FROM OLD.active_contest_limit
     OR NEW.paystack_recipient_code IS DISTINCT FROM OLD.paystack_recipient_code
     OR NEW.momo_verified_at IS DISTINCT FROM OLD.momo_verified_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Organizer identity, payout destination, approval, contest limits and payout verification fields are admin-managed';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE UPDATE ON TABLE public.organizers FROM anon;

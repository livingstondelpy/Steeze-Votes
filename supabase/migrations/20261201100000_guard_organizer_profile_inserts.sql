-- Prevent public organizer-profile inserts from self-approving or setting privileged payout fields.
-- The auth.users SECURITY DEFINER signup trigger runs as its owner and remains allowed to create pending profiles.
CREATE OR REPLACE FUNCTION public.guard_organizer_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $function$
BEGIN
  -- The auth signup trigger executes under its SECURITY DEFINER owner (postgres).
  -- The trusted Edge Functions use service_role; authenticated platform admins are checked via user_roles.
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
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.active_contest_limit IS DISTINCT FROM OLD.active_contest_limit
     OR NEW.paystack_recipient_code IS DISTINCT FROM OLD.paystack_recipient_code
     OR NEW.momo_verified_at IS DISTINCT FROM OLD.momo_verified_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Organizer approval, account identity, contest limits and payout verification fields are admin-managed';
  END IF;

  RETURN NEW;
END;
$function$;

DROP POLICY IF EXISTS "Organizer inserts own profile" ON public.organizers;
CREATE POLICY "Organizer inserts own profile"
ON public.organizers
FOR INSERT
TO authenticated
WITH CHECK (
  id = auth.uid()
  AND status = 'pending'::public.organizer_status
  AND active_contest_limit = 4
  AND paystack_recipient_code IS NULL
  AND momo_verified_at IS NULL
  AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

DROP TRIGGER IF EXISTS guard_organizer_privileged_fields ON public.organizers;
CREATE TRIGGER guard_organizer_privileged_fields
BEFORE INSERT OR UPDATE ON public.organizers
FOR EACH ROW EXECUTE FUNCTION public.guard_organizer_privileged_fields();

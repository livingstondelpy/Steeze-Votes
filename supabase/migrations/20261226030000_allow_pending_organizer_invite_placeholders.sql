-- Allow the narrowly scoped placeholder organizer row created by Supabase Auth
-- while an invitee verifies their email and completes their profile.
-- Every non-placeholder profile still requires a valid, unique contact phone.
CREATE OR REPLACE FUNCTION public.enforce_unique_organizer_contact_phone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized text;
BEGIN
  IF coalesce(trim(NEW.contact_phone), '') = ''
     AND NEW.status::text = 'pending'
     AND NEW.organization_name = 'Pending email verification'
     AND coalesce(trim(NEW.momo_number), '') = '' THEN
    RETURN NEW;
  END IF;

  normalized := public.normalize_organizer_phone(NEW.contact_phone);
  IF normalized IS NULL OR length(normalized) < 9 OR length(normalized) > 15 THEN
    RAISE EXCEPTION 'Invalid organizer contact phone number'
      USING ERRCODE = '22023';
  END IF;

  -- Serialize writes for the same canonical phone to close concurrent signup races.
  PERFORM pg_advisory_xact_lock(hashtextextended(normalized, 0));

  IF EXISTS (
    SELECT 1
    FROM public.organizers o
    WHERE o.id <> NEW.id
      AND public.normalize_organizer_phone(o.contact_phone) = normalized
  ) THEN
    RAISE EXCEPTION 'Organizer contact phone number already in use'
      USING ERRCODE = '23505',
            CONSTRAINT = 'organizers_contact_phone_canonical_unique';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.enforce_unique_organizer_contact_phone() IS
  'Enforces unique normalized organizer phones, while allowing only the exact pending email-verification placeholder to temporarily have no phone.';

-- Enforce case-insensitive organizer email uniqueness and canonical phone uniqueness for new writes.
-- Existing duplicate phone records are intentionally not changed automatically; resolve them with the account owner first.
CREATE UNIQUE INDEX IF NOT EXISTS organizers_email_lower_unique
  ON public.organizers (lower(trim(email)));

CREATE OR REPLACE FUNCTION public.normalize_organizer_phone(phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT CASE
    WHEN length(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g')) = 10
      AND left(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 1) = '0'
      THEN '233' || substr(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 2)
    ELSE regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g')
  END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_unique_organizer_contact_phone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized text;
BEGIN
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

DROP TRIGGER IF EXISTS organizers_contact_phone_unique_guard ON public.organizers;
CREATE TRIGGER organizers_contact_phone_unique_guard
BEFORE INSERT OR UPDATE OF contact_phone, id ON public.organizers
FOR EACH ROW
EXECUTE FUNCTION public.enforce_unique_organizer_contact_phone();

COMMENT ON FUNCTION public.normalize_organizer_phone(text) IS
  'Canonicalizes Ghana local 0XXXXXXXXX and international 233XXXXXXXXX organizer phone formats for uniqueness checks.';

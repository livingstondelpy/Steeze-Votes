-- Attach the organizer privileged-field guard to INSERT as well as UPDATE.
-- This closes the self-approval path through direct profile creation.
DROP TRIGGER IF EXISTS guard_organizer_privileged_fields ON public.organizers;
CREATE TRIGGER guard_organizer_privileged_fields
BEFORE INSERT OR UPDATE ON public.organizers
FOR EACH ROW EXECUTE FUNCTION public.guard_organizer_privileged_fields();

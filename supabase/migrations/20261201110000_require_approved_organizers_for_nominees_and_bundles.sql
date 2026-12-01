-- Suspended or pending organizers must not be able to mutate nominees or pricing bundles.
-- Public read policies remain separate and unchanged.
DROP POLICY IF EXISTS "Organizer manages own nominees" ON public.nominees;
CREATE POLICY "Approved organizers manage own nominees"
ON public.nominees
FOR ALL
TO authenticated
USING (
  public.is_admin()
  OR (
    public.owns_contest(contest_id)
    AND EXISTS (
      SELECT 1 FROM public.organizers o
      WHERE o.id = auth.uid()
        AND o.status = 'approved'::public.organizer_status
    )
  )
)
WITH CHECK (
  public.is_admin()
  OR (
    public.owns_contest(contest_id)
    AND EXISTS (
      SELECT 1 FROM public.organizers o
      WHERE o.id = auth.uid()
        AND o.status = 'approved'::public.organizer_status
    )
  )
);

DROP POLICY IF EXISTS "Organizer manages own bundles" ON public.bundle_tiers;
CREATE POLICY "Approved organizers manage own bundles"
ON public.bundle_tiers
FOR ALL
TO authenticated
USING (
  public.is_admin()
  OR (
    public.owns_contest(contest_id)
    AND EXISTS (
      SELECT 1 FROM public.organizers o
      WHERE o.id = auth.uid()
        AND o.status = 'approved'::public.organizer_status
    )
  )
)
WITH CHECK (
  public.is_admin()
  OR (
    public.owns_contest(contest_id)
    AND EXISTS (
      SELECT 1 FROM public.organizers o
      WHERE o.id = auth.uid()
        AND o.status = 'approved'::public.organizer_status
    )
  )
);

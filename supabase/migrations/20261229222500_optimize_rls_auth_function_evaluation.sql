DO $$
DECLARE
  p record;
  policy_sql text;
  using_sql text;
  check_sql text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        coalesce(qual, '') ~* 'auth\.(uid|role|jwt)\s*\('
        OR coalesce(with_check, '') ~* 'auth\.(uid|role|jwt)\s*\('
      )
  LOOP
    using_sql := p.qual;
    check_sql := p.with_check;

    IF using_sql IS NOT NULL THEN
      using_sql := replace(replace(replace(using_sql,
        'auth.uid()', '(select auth.uid())'),
        'auth.role()', '(select auth.role())'),
        'auth.jwt()', '(select auth.jwt())');
    END IF;

    IF check_sql IS NOT NULL THEN
      check_sql := replace(replace(replace(check_sql,
        'auth.uid()', '(select auth.uid())'),
        'auth.role()', '(select auth.role())'),
        'auth.jwt()', '(select auth.jwt())');
    END IF;

    policy_sql := format('ALTER POLICY %I ON %I.%I',
      p.policyname, p.schemaname, p.tablename);

    IF using_sql IS NOT NULL THEN
      policy_sql := policy_sql || format(' USING (%s)', using_sql);
    END IF;

    IF check_sql IS NOT NULL THEN
      policy_sql := policy_sql || format(' WITH CHECK (%s)', check_sql);
    END IF;

    IF using_sql IS DISTINCT FROM p.qual
       OR check_sql IS DISTINCT FROM p.with_check THEN
      EXECUTE policy_sql;
    END IF;
  END LOOP;
END
$$;

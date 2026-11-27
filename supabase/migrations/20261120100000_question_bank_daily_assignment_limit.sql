BEGIN;

CREATE TABLE IF NOT EXISTS public.question_bank_daily_assignment_limits (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  assignment_date date NOT NULL,
  assignments_started integer NOT NULL DEFAULT 0
    CHECK (assignments_started BETWEEN 0 AND 3)
);

ALTER TABLE public.question_bank_daily_assignment_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.question_bank_daily_assignment_limits FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.question_bank_daily_assignment_limits TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_question_bank_daily_assignment(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_count integer;
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'Service access required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.question_bank_daily_assignment_limits (user_id, assignment_date, assignments_started)
  VALUES (p_user_id, today, 1)
  ON CONFLICT (user_id) DO UPDATE
    SET assignment_date = today,
        assignments_started = CASE
          WHEN public.question_bank_daily_assignment_limits.assignment_date = today
            THEN public.question_bank_daily_assignment_limits.assignments_started + 1
          ELSE 1
        END
    WHERE public.question_bank_daily_assignment_limits.assignment_date <> today
      OR public.question_bank_daily_assignment_limits.assignments_started < 3
  RETURNING assignments_started INTO current_count;

  RETURN COALESCE(current_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_question_bank_daily_assignment(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_question_bank_daily_assignment(uuid) TO service_role;

COMMIT;

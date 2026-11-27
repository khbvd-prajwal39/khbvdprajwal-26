BEGIN;

ALTER TABLE public.question_bank_daily_assignment_limits
  DROP CONSTRAINT IF EXISTS question_bank_daily_assignment_limits_assignments_started_check;

ALTER TABLE public.question_bank_daily_assignment_limits
  ADD CONSTRAINT question_bank_daily_assignment_limits_assignments_started_check
  CHECK (assignments_started BETWEEN 0 AND 5);

ALTER TABLE public.question_bank_attempts
  ADD COLUMN IF NOT EXISTS duration_seconds integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.question_bank_attempts'::regclass
      AND conname = 'question_bank_attempts_duration_seconds_check'
  ) THEN
    ALTER TABLE public.question_bank_attempts
      ADD CONSTRAINT question_bank_attempts_duration_seconds_check
      CHECK (duration_seconds IS NULL OR duration_seconds > 0) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.question_bank_attempts'::regclass
      AND conname = 'question_bank_attempts_snapshot_twenty_check'
  ) THEN
    ALTER TABLE public.question_bank_attempts
      ADD CONSTRAINT question_bank_attempts_snapshot_twenty_check
      CHECK (
        CASE
          WHEN pg_catalog.jsonb_typeof(question_snapshot) = 'array'
            THEN pg_catalog.jsonb_array_length(question_snapshot) = 20
          ELSE false
        END
      ) NOT VALID;
  END IF;
END;
$$;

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
      OR public.question_bank_daily_assignment_limits.assignments_started < 5
  RETURNING assignments_started INTO current_count;

  RETURN COALESCE(current_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_question_bank_daily_assignment(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_question_bank_daily_assignment(uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_question_bank_question_year()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  mapped_course_id text;
BEGIN
  SELECT subject.course_id
  INTO mapped_course_id
  FROM public.question_subjects AS subject
  WHERE subject.id = NEW.subject_id;

  IF mapped_course_id IS NULL THEN
    RAISE EXCEPTION 'Question subject does not exist' USING ERRCODE = '23503';
  END IF;

  IF mapped_course_id IN ('puc-pcmb', 'puc-pcm', 'cet', 'neet', 'jee') THEN
    IF NEW.puc_year IS NULL OR NEW.puc_year NOT IN (1, 2) THEN
      RAISE EXCEPTION 'PUC and entrance questions require puc_year 1 or 2' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.puc_year IS NOT NULL THEN
    RAISE EXCEPTION 'puc_year is only allowed for PUC and entrance questions' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_question_bank_question_year() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.enforce_question_subject_course_year()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.question_bank_questions AS question
    WHERE question.subject_id = OLD.id
      AND (
        (NEW.course_id IN ('puc-pcmb', 'puc-pcm', 'cet', 'neet', 'jee')
          AND (question.puc_year IS NULL OR question.puc_year NOT IN (1, 2)))
        OR (NEW.course_id NOT IN ('puc-pcmb', 'puc-pcm', 'cet', 'neet', 'jee')
          AND question.puc_year IS NOT NULL)
      )
  ) THEN
    RAISE EXCEPTION 'Cannot move this subject to a course with incompatible PUC year data' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_question_subject_course_year() FROM PUBLIC;

BEGIN;

-- 1. Set the daily assignment limit to five
ALTER TABLE public.question_bank_daily_assignment_limits
  DROP CONSTRAINT IF EXISTS question_bank_daily_assignment_limits_assignments_started_check;

ALTER TABLE public.question_bank_daily_assignment_limits
  ADD CONSTRAINT question_bank_daily_assignment_limits_assignments_started_check
  CHECK (assignments_started BETWEEN 0 AND 5);

-- 2. Add mock-test duration and validation
ALTER TABLE public.question_bank_attempts
  ADD COLUMN IF NOT EXISTS duration_seconds integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.question_bank_attempts'::regclass
      AND conname = 'question_bank_attempts_duration_seconds_check'
  ) THEN
    ALTER TABLE public.question_bank_attempts
      ADD CONSTRAINT question_bank_attempts_duration_seconds_check
      CHECK (duration_seconds IS NULL OR duration_seconds > 0) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.question_bank_attempts'::regclass
      AND conname = 'question_bank_attempts_snapshot_twenty_check'
  ) THEN
    ALTER TABLE public.question_bank_attempts
      ADD CONSTRAINT question_bank_attempts_snapshot_twenty_check
      CHECK (
        CASE
          WHEN pg_catalog.jsonb_typeof(question_snapshot) = 'array'
          THEN pg_catalog.jsonb_array_length(question_snapshot) = 20
          ELSE false
        END
      ) NOT VALID;
  END IF;
END;
$$;

-- 3. Reserve up to five assignments per day
CREATE OR REPLACE FUNCTION public.reserve_question_bank_daily_assignment(
  p_user_id uuid
)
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
    RAISE EXCEPTION 'Service access required'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.question_bank_daily_assignment_limits
    (user_id, assignment_date, assignments_started)
  VALUES (p_user_id, today, 1)
  ON CONFLICT (user_id) DO UPDATE
    SET assignment_date = today,
        assignments_started = CASE
          WHEN public.question_bank_daily_assignment_limits.assignment_date = today
          THEN public.question_bank_daily_assignment_limits.assignments_started + 1
          ELSE 1
        END
    WHERE public.question_bank_daily_assignment_limits.assignment_date <> today
       OR public.question_bank_daily_assignment_limits.assignments_started < 5
  RETURNING assignments_started INTO current_count;

  RETURN COALESCE(current_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_question_bank_daily_assignment(uuid)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.reserve_question_bank_daily_assignment(uuid)
  TO service_role;

-- 4. Validate question years against their course
CREATE OR REPLACE FUNCTION public.enforce_question_bank_question_year()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  mapped_course_id text;
BEGIN
  SELECT subject.course_id
    INTO mapped_course_id
  FROM public.question_subjects AS subject
  WHERE subject.id = NEW.subject_id;

  IF mapped_course_id IS NULL THEN
    RAISE EXCEPTION 'Question subject does not exist'
      USING ERRCODE = '23503';
  END IF;

  IF mapped_course_id IN ('puc-pcmb', 'puc-pcm', 'cet', 'neet', 'jee') THEN
    IF NEW.puc_year IS NULL OR NEW.puc_year NOT IN (1, 2) THEN
      RAISE EXCEPTION 'PUC and entrance questions require puc_year 1 or 2'
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.puc_year IS NOT NULL THEN
    RAISE EXCEPTION 'puc_year must be NULL for non-PUC questions'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

-- 5. Prevent subject course changes that conflict with existing questions
CREATE OR REPLACE FUNCTION public.enforce_question_subject_course_year()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.question_bank_questions AS question
    WHERE question.subject_id = OLD.id
      AND (
        (
          NEW.course_id IN ('puc-pcmb', 'puc-pcm', 'cet', 'neet', 'jee')
          AND (question.puc_year IS NULL OR question.puc_year NOT IN (1, 2))
        )
        OR
        (
          NEW.course_id NOT IN ('puc-pcmb', 'puc-pcm', 'cet', 'neet', 'jee')
          AND question.puc_year IS NOT NULL
        )
      )
  ) THEN
    RAISE EXCEPTION
      'Cannot move this subject to a course with incompatible PUC year data'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

-- 6. Validate student progress course and year
CREATE OR REPLACE FUNCTION public.enforce_question_bank_course_year()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  mapped_course_id text;
BEGIN
  SELECT subject.course_id
    INTO mapped_course_id
  FROM public.question_subjects AS subject
  WHERE subject.id = NEW.subject_id;

  IF mapped_course_id IS NULL OR mapped_course_id <> NEW.course_id THEN
    RAISE EXCEPTION
      'Question-bank subject does not belong to the selected course'
      USING ERRCODE = '23503';
  END IF;

  IF mapped_course_id IN ('puc-pcmb', 'puc-pcm', 'cet', 'neet', 'jee') THEN
    IF NEW.puc_year IS NULL OR NEW.puc_year NOT IN (1, 2) THEN
      RAISE EXCEPTION 'PUC and entrance progress requires puc_year 1 or 2'
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.puc_year <> 0 THEN
    RAISE EXCEPTION 'Non-PUC progress must use puc_year 0'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

-- 7. Attach question-year validation trigger
DROP TRIGGER IF EXISTS trg_enforce_question_bank_question_year
  ON public.question_bank_questions;

CREATE TRIGGER trg_enforce_question_bank_question_year
BEFORE INSERT OR UPDATE OF subject_id, puc_year
ON public.question_bank_questions
FOR EACH ROW
EXECUTE FUNCTION public.enforce_question_bank_question_year();

-- 8. Attach subject-course validation trigger
DROP TRIGGER IF EXISTS trg_enforce_question_subject_course_year
  ON public.question_subjects;

CREATE TRIGGER trg_enforce_question_subject_course_year
BEFORE UPDATE OF course_id
ON public.question_subjects
FOR EACH ROW
EXECUTE FUNCTION public.enforce_question_subject_course_year();

-- 9. Attach progress validation trigger
DROP TRIGGER IF EXISTS trg_enforce_question_bank_course_year
  ON public.question_bank_progress;

CREATE TRIGGER trg_enforce_question_bank_course_year
BEFORE INSERT OR UPDATE OF subject_id, course_id, puc_year
ON public.question_bank_progress
FOR EACH ROW
EXECUTE FUNCTION public.enforce_question_bank_course_year();

-- 10. Restrict trigger-function execution permissions
REVOKE ALL ON FUNCTION public.enforce_question_bank_question_year()
  FROM PUBLIC;

REVOKE ALL ON FUNCTION public.enforce_question_subject_course_year()
  FROM PUBLIC;

REVOKE ALL ON FUNCTION public.enforce_question_bank_course_year()
  FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.enforce_question_bank_question_year()
  TO service_role;

GRANT EXECUTE ON FUNCTION public.enforce_question_subject_course_year()
  TO service_role;

GRANT EXECUTE ON FUNCTION public.enforce_question_bank_course_year()
  TO service_role;

COMMIT;
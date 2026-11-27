BEGIN;

CREATE TABLE IF NOT EXISTS public.question_courses (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS question_courses_name_normalized_unique
  ON public.question_courses (lower(btrim(name)));

CREATE TABLE IF NOT EXISTS public.question_subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id text NOT NULL REFERENCES public.question_courses(id) ON DELETE RESTRICT,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, name),
  UNIQUE (id, course_id)
);

ALTER TABLE public.question_subjects
  DROP CONSTRAINT IF EXISTS question_subjects_check;
ALTER TABLE public.question_subjects
  DROP CONSTRAINT IF EXISTS question_subjects_catalog_subject_check;
ALTER TABLE public.question_subjects
  ADD CONSTRAINT question_subjects_catalog_subject_check CHECK (
    (course_id NOT IN ('cet', 'neet', 'jee')
      OR name IN ('Physics', 'Chemistry', 'Mathematics', 'Biology'))
    AND (course_id <> 'puc-pcmb'
      OR name IN ('Physics', 'Chemistry', 'Mathematics', 'Biology'))
    AND (course_id <> 'puc-pcm'
      OR name IN ('Physics', 'Chemistry', 'Mathematics'))
  );

CREATE UNIQUE INDEX IF NOT EXISTS question_subjects_course_name_normalized_unique
  ON public.question_subjects (course_id, lower(btrim(name)));

CREATE OR REPLACE FUNCTION public.question_options_valid(option_values jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  option_value jsonb;
BEGIN
  IF option_values IS NULL
    OR pg_catalog.jsonb_typeof(option_values) <> 'array'
    OR pg_catalog.jsonb_array_length(option_values) <> 4 THEN
    RETURN false;
  END IF;

  FOR option_value IN SELECT value FROM pg_catalog.jsonb_array_elements(option_values) AS choices(value) LOOP
    IF pg_catalog.jsonb_typeof(option_value) <> 'string'
      OR pg_catalog.length(pg_catalog.btrim(option_value #>> '{}')) = 0 THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.question_options_valid(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.question_options_valid(jsonb) TO authenticated;

GRANT EXECUTE ON FUNCTION public.question_options_valid(jsonb) TO service_role;

CREATE TABLE IF NOT EXISTS public.question_bank_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES public.question_subjects(id) ON DELETE RESTRICT,
  question_number integer NOT NULL CHECK (question_number > 0),
  topic text NOT NULL CHECK (length(btrim(topic)) > 0),
  question_text text NOT NULL CHECK (length(btrim(question_text)) > 0),
  written_answer text,
  answer_explanation text,
  options jsonb,
  correct_option smallint,
  difficulty text NOT NULL CHECK (difficulty IN ('easy', 'medium', 'difficult')),
  marks numeric NOT NULL CHECK (marks > 0),
  language text NOT NULL DEFAULT 'English' CHECK (length(btrim(language)) > 0),
  question_type text NOT NULL CHECK (question_type IN ('written', 'mcq')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (question_type = 'written'
      AND written_answer IS NOT NULL
      AND length(btrim(written_answer)) > 0
      AND options IS NULL
      AND correct_option IS NULL)
    OR
    (question_type = 'mcq'
      AND written_answer IS NULL
      AND answer_explanation IS NOT NULL
      AND length(btrim(answer_explanation)) > 0
      AND public.question_options_valid(options)
      AND correct_option IS NOT NULL
      AND correct_option BETWEEN 0 AND 3)
  )
);

  CREATE TABLE IF NOT EXISTS public.question_bank_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.question_courses(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL REFERENCES public.question_subjects(id) ON DELETE RESTRICT,
  puc_year integer NOT NULL DEFAULT 0 CHECK (puc_year IN (0, 1, 2)),
  question_snapshot jsonb NOT NULL,
  responses jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_snapshot jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz
);

 ALTER TABLE public.question_bank_questions
  ADD COLUMN IF NOT EXISTS puc_year integer;

ALTER TABLE public.question_bank_questions
  DROP CONSTRAINT IF EXISTS question_bank_questions_puc_year_check;

ALTER TABLE public.question_bank_questions
  ADD CONSTRAINT question_bank_questions_puc_year_check
  CHECK (puc_year IS NULL OR puc_year IN (1, 2));

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.question_bank_questions AS question
    JOIN public.question_subjects AS subject ON subject.id = question.subject_id
    WHERE (subject.course_id IN ('puc-pcmb', 'puc-pcm')
        AND (question.puc_year IS NULL OR question.puc_year NOT IN (1, 2)))
      OR (subject.course_id NOT IN ('puc-pcmb', 'puc-pcm')
        AND question.puc_year IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'Existing questions have a course/PUC-year mismatch; review those rows before applying the year constraint.';
  END IF;
END;
$$;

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

  IF mapped_course_id IN ('puc-pcmb', 'puc-pcm') THEN
    IF NEW.puc_year IS NULL OR NEW.puc_year NOT IN (1, 2) THEN
      RAISE EXCEPTION 'PUC questions require puc_year 1 or 2' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.puc_year IS NOT NULL THEN
    RAISE EXCEPTION 'puc_year is only allowed for PUC questions' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_question_bank_question_year() FROM PUBLIC;

DROP TRIGGER IF EXISTS question_bank_questions_year_guard ON public.question_bank_questions;
CREATE TRIGGER question_bank_questions_year_guard
  BEFORE INSERT OR UPDATE OF subject_id, puc_year
  ON public.question_bank_questions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_question_bank_question_year();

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
        (NEW.course_id IN ('puc-pcmb', 'puc-pcm')
          AND (question.puc_year IS NULL OR question.puc_year NOT IN (1, 2)))
        OR (NEW.course_id NOT IN ('puc-pcmb', 'puc-pcm')
          AND question.puc_year IS NOT NULL)
      )
  ) THEN
    RAISE EXCEPTION 'Cannot move this subject to a course with incompatible PUC year data' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_question_subject_course_year() FROM PUBLIC;

DROP TRIGGER IF EXISTS question_subjects_course_year_guard ON public.question_subjects;
CREATE TRIGGER question_subjects_course_year_guard
  BEFORE UPDATE OF course_id
  ON public.question_subjects
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_question_subject_course_year();

 CREATE UNIQUE INDEX IF NOT EXISTS question_bank_questions_subject_text_unique
  ON public.question_bank_questions (
    subject_id,
    COALESCE(puc_year, 0),
    lower(regexp_replace(btrim(question_text), '\s+', ' ', 'g'))
   );

CREATE UNIQUE INDEX IF NOT EXISTS question_bank_questions_subject_number_non_puc_unique
  ON public.question_bank_questions (subject_id, question_number)
  WHERE puc_year IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS question_bank_questions_subject_year_number_unique
  ON public.question_bank_questions (subject_id, puc_year, question_number)
  WHERE puc_year IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.question_bank_progress (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.question_courses(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL REFERENCES public.question_subjects(id) ON DELETE RESTRICT,
  puc_year integer NOT NULL DEFAULT 0 CHECK (puc_year IN (0, 1, 2)),
  seen_learn_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(seen_learn_ids) = 'array'),
  seen_assignment_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(seen_assignment_ids) = 'array'),
  assignment_responses jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(assignment_responses) = 'object'),
  completed_learn_sets integer NOT NULL DEFAULT 0 CHECK (completed_learn_sets >= 0),
  completed_assignment_sets integer NOT NULL DEFAULT 0 CHECK (completed_assignment_sets >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, subject_id, puc_year)
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.question_bank_attempts AS attempt
    JOIN public.question_subjects AS subject ON subject.id = attempt.subject_id
    WHERE subject.course_id <> attempt.course_id
      OR (subject.course_id IN ('puc-pcmb', 'puc-pcm')
        AND attempt.puc_year NOT IN (1, 2))
      OR (subject.course_id NOT IN ('puc-pcmb', 'puc-pcm')
        AND attempt.puc_year <> 0)
  ) THEN
    RAISE EXCEPTION 'Existing question-bank attempts have a course/subject or PUC-year mismatch; review those rows before applying the course/subject constraints.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.question_bank_progress AS progress
    JOIN public.question_subjects AS subject ON subject.id = progress.subject_id
    WHERE subject.course_id <> progress.course_id
      OR (subject.course_id IN ('puc-pcmb', 'puc-pcm')
        AND progress.puc_year NOT IN (1, 2))
      OR (subject.course_id NOT IN ('puc-pcmb', 'puc-pcm')
        AND progress.puc_year <> 0)
  ) THEN
    RAISE EXCEPTION 'Existing question-bank progress rows have a course/subject or PUC-year mismatch; review those rows before applying the course/subject constraints.';
  END IF;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.question_bank_attempts'::regclass
      AND conname = 'question_bank_attempts_subject_course_fkey'
  ) THEN
    ALTER TABLE public.question_bank_attempts
      ADD CONSTRAINT question_bank_attempts_subject_course_fkey
      FOREIGN KEY (subject_id, course_id)
      REFERENCES public.question_subjects (id, course_id)
      ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.question_bank_progress'::regclass
      AND conname = 'question_bank_progress_subject_course_fkey'
  ) THEN
    ALTER TABLE public.question_bank_progress
      ADD CONSTRAINT question_bank_progress_subject_course_fkey
      FOREIGN KEY (subject_id, course_id)
      REFERENCES public.question_subjects (id, course_id)
      ON DELETE RESTRICT;
  END IF;
END;
$$;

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
    RAISE EXCEPTION 'Question-bank subject does not belong to the selected course' USING ERRCODE = '23503';
  END IF;

  IF mapped_course_id IN ('puc-pcmb', 'puc-pcm') THEN
    IF NEW.puc_year IS NULL OR NEW.puc_year NOT IN (1, 2) THEN
      RAISE EXCEPTION 'PUC question-bank records require puc_year 1 or 2' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.puc_year IS NULL OR NEW.puc_year <> 0 THEN
    RAISE EXCEPTION 'Non-PUC question-bank records must use puc_year 0' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_question_bank_course_year() FROM PUBLIC;

DROP TRIGGER IF EXISTS question_bank_attempts_course_year_guard ON public.question_bank_attempts;
CREATE TRIGGER question_bank_attempts_course_year_guard
  BEFORE INSERT OR UPDATE OF course_id, subject_id, puc_year
  ON public.question_bank_attempts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_question_bank_course_year();

DROP TRIGGER IF EXISTS question_bank_progress_course_year_guard ON public.question_bank_progress;
CREATE TRIGGER question_bank_progress_course_year_guard
  BEFORE INSERT OR UPDATE OF course_id, subject_id, puc_year
  ON public.question_bank_progress
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_question_bank_course_year();

CREATE TABLE IF NOT EXISTS public.member_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_name text NOT NULL,
  started_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > started_at)
);

CREATE INDEX IF NOT EXISTS member_subscriptions_user_dates_idx
  ON public.member_subscriptions (user_id, expires_at DESC);


CREATE TABLE IF NOT EXISTS public.support_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject text NOT NULL CHECK (length(btrim(subject)) > 0),
  mobile_number text,
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_progress', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.support_requests(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_admin boolean NOT NULL DEFAULT false,
  message text NOT NULL CHECK (length(btrim(message)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_presence (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_events (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_events_type_created_idx
  ON public.platform_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS question_bank_questions_subject_difficulty_idx
  ON public.question_bank_questions (subject_id, difficulty, question_type);

CREATE INDEX IF NOT EXISTS question_bank_questions_subject_year_difficulty_idx
  ON public.question_bank_questions (subject_id, puc_year, difficulty, question_type);

CREATE INDEX IF NOT EXISTS question_bank_attempts_user_started_idx
  ON public.question_bank_attempts (user_id, started_at DESC);

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = (SELECT auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

ALTER TABLE public.question_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_bank_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_bank_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_bank_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.question_bank_attempts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.question_bank_attempts TO service_role;
GRANT SELECT ON public.question_bank_progress TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.question_bank_progress TO service_role;
GRANT SELECT ON public.member_subscriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.member_subscriptions TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.support_requests TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.support_requests TO service_role;
GRANT SELECT, INSERT ON public.support_messages TO authenticated;
GRANT SELECT, INSERT ON public.support_messages TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.platform_presence TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.platform_presence TO service_role;
REVOKE ALL ON public.platform_events FROM anon, authenticated;
GRANT SELECT, INSERT ON public.platform_events TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.platform_events_id_seq TO service_role;
GRANT SELECT ON public.question_courses, public.question_subjects TO authenticated;
GRANT INSERT, UPDATE ON public.question_courses, public.question_subjects TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.question_bank_questions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.question_courses, public.question_subjects, public.question_bank_questions TO service_role;

DROP POLICY IF EXISTS question_courses_read_authenticated ON public.question_courses;
CREATE POLICY question_courses_read_authenticated ON public.question_courses
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS question_courses_admin_insert ON public.question_courses;
CREATE POLICY question_courses_admin_insert ON public.question_courses
  FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin());
DROP POLICY IF EXISTS question_courses_admin_update ON public.question_courses;
CREATE POLICY question_courses_admin_update ON public.question_courses
  FOR UPDATE TO authenticated USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS question_subjects_read_authenticated ON public.question_subjects;
CREATE POLICY question_subjects_read_authenticated ON public.question_subjects
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS question_subjects_admin_insert ON public.question_subjects;
CREATE POLICY question_subjects_admin_insert ON public.question_subjects
  FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin());
DROP POLICY IF EXISTS question_subjects_admin_update ON public.question_subjects;
CREATE POLICY question_subjects_admin_update ON public.question_subjects
  FOR UPDATE TO authenticated USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS question_bank_questions_admin_read ON public.question_bank_questions;
CREATE POLICY question_bank_questions_admin_read ON public.question_bank_questions
  FOR SELECT TO authenticated USING (public.is_platform_admin());
DROP POLICY IF EXISTS question_bank_questions_admin_insert ON public.question_bank_questions;
CREATE POLICY question_bank_questions_admin_insert ON public.question_bank_questions
  FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin());
DROP POLICY IF EXISTS question_bank_questions_admin_update ON public.question_bank_questions;
CREATE POLICY question_bank_questions_admin_update ON public.question_bank_questions
  FOR UPDATE TO authenticated USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());
DROP POLICY IF EXISTS question_bank_questions_admin_delete ON public.question_bank_questions;
CREATE POLICY question_bank_questions_admin_delete ON public.question_bank_questions
  FOR DELETE TO authenticated USING (public.is_platform_admin());

DROP POLICY IF EXISTS question_bank_progress_read_own ON public.question_bank_progress;
CREATE POLICY question_bank_progress_read_own ON public.question_bank_progress
  FOR SELECT TO authenticated USING (auth.uid() = user_id);


DROP POLICY IF EXISTS member_subscriptions_read_owner_or_admin ON public.member_subscriptions;
CREATE POLICY member_subscriptions_read_owner_or_admin ON public.member_subscriptions
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS support_requests_read_owner_or_admin ON public.support_requests;

CREATE POLICY support_requests_read_owner_or_admin ON public.support_requests
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE user_id = (SELECT auth.uid())
    )
);

DROP POLICY IF EXISTS support_requests_insert_owner ON public.support_requests;
CREATE POLICY support_requests_insert_owner ON public.support_requests
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS support_requests_update_admin ON public.support_requests;
CREATE POLICY support_requests_update_admin ON public.support_requests
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS support_messages_read_owner_or_admin ON public.support_messages;
CREATE POLICY support_messages_read_owner_or_admin ON public.support_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.support_requests AS request
      WHERE request.id = request_id
        AND request.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS support_messages_insert_owner_or_admin ON public.support_messages;
CREATE POLICY support_messages_insert_owner_or_admin ON public.support_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND (
      (
        is_admin
        AND EXISTS (
          SELECT 1 FROM public.admin_users
          WHERE user_id = (SELECT auth.uid())
        )
      )
      OR (
        NOT is_admin
        AND EXISTS (
          SELECT 1 FROM public.support_requests AS request
          WHERE request.id = request_id
            AND request.user_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS platform_presence_read_owner_or_admin ON public.platform_presence;
CREATE POLICY platform_presence_read_owner_or_admin ON public.platform_presence
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS platform_presence_insert_owner ON public.platform_presence;
CREATE POLICY platform_presence_insert_owner ON public.platform_presence
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS platform_presence_update_owner ON public.platform_presence;
CREATE POLICY platform_presence_update_owner ON public.platform_presence
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE OR REPLACE FUNCTION public.admin_member_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
IF NOT EXISTS (
  SELECT 1 FROM public.admin_users
  WHERE user_id = (SELECT auth.uid())
 ) THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  WITH directory AS (
    SELECT
      member.id,
      COALESCE(
        NULLIF(member.raw_user_meta_data ->> 'full_name', ''),
        member.email,
        member.phone
      ) AS full_name,
      COALESCE(
        NULLIF(member.raw_user_meta_data ->> 'mobile_number', ''),
        member.phone
      ) AS mobile_number,
      member.created_at AS registered_at,
      subscription.plan_name,
      subscription.started_at AS subscription_started_at,
      subscription.expires_at AS subscription_expires_at,
      CASE
        WHEN subscription.expires_at < now() THEN 'expired'
        WHEN subscription.id IS NULL OR NOT subscription.is_active THEN 'inactive'
        ELSE 'active'
      END AS subscription_status
    FROM auth.users AS member
    LEFT JOIN LATERAL (
      SELECT sub.id, sub.plan_name, sub.started_at, sub.expires_at, sub.is_active
      FROM public.member_subscriptions AS sub
      WHERE sub.user_id = member.id
      ORDER BY sub.expires_at DESC, sub.created_at DESC
      LIMIT 1
    ) AS subscription ON true
  )
  SELECT jsonb_build_object(
    'members', COALESCE(jsonb_agg(to_jsonb(directory) ORDER BY registered_at DESC), '[]'::jsonb),
    'total', count(*),
    'active', count(*) FILTER (WHERE subscription_status = 'active'),
    'inactive', count(*) FILTER (WHERE subscription_status = 'inactive'),
    'expired', count(*) FILTER (WHERE subscription_status = 'expired'),
    'by_plan', COALESCE((
      SELECT jsonb_object_agg(plan_name, plan_count)
      FROM (
        SELECT plan_name, count(*) AS plan_count
        FROM directory
        WHERE plan_name IS NOT NULL
        GROUP BY plan_name
      ) AS plans
    ), '{}'::jsonb)
  ) INTO result
  FROM directory;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_member_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_member_summary() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_platform_metrics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT  EXISTS (
  SELECT 1 FROM public.admin_users
  WHERE user_id = (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'checked_at', now(),
    'active_users_5m', (SELECT count(*) FROM public.platform_presence WHERE last_seen_at >= now() - interval '5 minutes'),
    'registered_members', (SELECT count(*) FROM auth.users),
    'new_registrations_24h', (SELECT count(*) FROM auth.users WHERE created_at >= now() - interval '24 hours'),
    'active_subscriptions', (SELECT count(*) FROM public.member_subscriptions WHERE is_active AND expires_at >= now()),
    'learn_sets_24h', (SELECT count(*) FROM public.platform_events WHERE event_type = 'learn_set' AND created_at >= now() - interval '24 hours'),
    'assignment_submissions_24h', (SELECT count(*) FROM public.platform_events WHERE event_type = 'assignment_submitted' AND created_at >= now() - interval '24 hours'),
    'mock_attempts_24h', (SELECT count(*) FROM public.platform_events WHERE event_type = 'mock_started' AND created_at >= now() - interval '24 hours'),
    'support_new', (SELECT count(*) FROM public.support_requests WHERE status = 'new'),
    'application_errors_24h', (SELECT count(*) FROM public.platform_events WHERE event_type = 'application_error' AND created_at >= now() - interval '24 hours')
  ) INTO result;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_platform_metrics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_platform_metrics() TO authenticated;

CREATE OR REPLACE FUNCTION public.question_bank_admin_counts()
RETURNS TABLE (
  course_id text,
  course_name text,
  subject_id uuid,
  subject_name text,
  valid_question_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    course.id,
    course.name,
    subject.id,
    subject.name,
    count(question.id)
  FROM public.question_courses AS course
  JOIN public.question_subjects AS subject ON subject.course_id = course.id
  LEFT JOIN public.question_bank_questions AS question ON question.subject_id = subject.id
  GROUP BY course.id, course.name, subject.id, subject.name
  ORDER BY course.name, subject.name;
END;
$$;

REVOKE ALL ON FUNCTION public.question_bank_admin_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.question_bank_admin_counts() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_import_question_batch(
  p_rows jsonb,
  p_dry_run boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  item record;
  question_row jsonb;
  outcome jsonb;
  outcomes jsonb := '[]'::jsonb;
  seen_question_numbers text[] := ARRAY[]::text[];
  seen_questions text[] := ARRAY[]::text[];
  course_value text;
  subject_value text;
  question_value text;
  normalized_question text;
  question_number_value integer;
  puc_year_value integer;
  subject_uuid uuid;
  inserted_question_id uuid;
  inserted_total integer := 0;
  duplicate_total integer := 0;
  failed_total integer := 0;
  ready_total integer := 0;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  IF p_rows IS NULL OR pg_catalog.jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Question import must be a JSON array' USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_array_length(p_rows) > 5000 THEN
    RAISE EXCEPTION 'A question import batch cannot exceed 5000 rows' USING ERRCODE = '22023';
  END IF;

  FOR item IN
    SELECT incoming.value, incoming.ordinality
    FROM pg_catalog.jsonb_array_elements(p_rows) WITH ORDINALITY AS incoming(value, ordinality)
  LOOP
    question_row := item.value;
    outcome := jsonb_build_object('row', item.ordinality, 'status', 'failed');

    BEGIN
      IF pg_catalog.jsonb_typeof(question_row) <> 'object' THEN
        RAISE EXCEPTION 'Each question must be an object';
      END IF;

      course_value := NULLIF(btrim(question_row ->> 'course_id'), '');
      subject_value := NULLIF(btrim(question_row ->> 'subject'), '');
      question_value := NULLIF(btrim(question_row ->> 'question_text'), '');
      normalized_question := lower(regexp_replace(question_value, '\s+', ' ', 'g'));

      IF course_value IS NULL OR subject_value IS NULL OR question_value IS NULL THEN
        RAISE EXCEPTION 'Course, subject, and question_text are required';
      END IF;

      IF COALESCE(question_row ->> 'question_number', '') !~ '^[1-9][0-9]*$' THEN
        RAISE EXCEPTION 'question_number must be a positive integer';
      END IF;
      question_number_value := (question_row ->> 'question_number')::integer;

      IF NULLIF(btrim(question_row ->> 'topic'), '') IS NULL THEN
        RAISE EXCEPTION 'topic is required';
      END IF;

      IF COALESCE(question_row ->> 'difficulty', '') NOT IN
      ('easy', 'medium', 'difficult') THEN
      RAISE EXCEPTION 'difficulty must be easy, medium, or difficult';
       END IF;

      IF COALESCE(question_row ->> 'marks', '') !~ '^[0-9]+([.][0-9]+)?$'
        OR (question_row ->> 'marks')::numeric <= 0 THEN
        RAISE EXCEPTION 'marks must be a positive number';
      END IF;

      IF NULLIF(btrim(question_row ->> 'language'), '') IS NULL THEN
        RAISE EXCEPTION 'language is required';
      END IF;

      IF COALESCE(question_row ->> 'question_type', '') NOT IN
      ('written', 'mcq') THEN
       RAISE EXCEPTION 'question_type must be written or mcq';
        END IF;

      subject_uuid := NULL;
      SELECT subject.id
      INTO subject_uuid
      FROM public.question_subjects AS subject
      WHERE subject.course_id = course_value
        AND lower(btrim(subject.name)) = lower(subject_value)
      LIMIT 1;

      IF subject_uuid IS NULL THEN
        RAISE EXCEPTION 'Course and subject mapping was not found';
      END IF;

        IF course_value IN ('puc-pcmb', 'puc-pcm') THEN
        IF COALESCE(question_row ->> 'puc_year', '') !~ '^[12]$' THEN
          RAISE EXCEPTION 'PUC questions require puc_year 1 or 2';
        END IF;

        puc_year_value := (question_row ->> 'puc_year')::integer;
         ELSE
        IF question_row ? 'puc_year'
          AND question_row -> 'puc_year' <> 'null'::jsonb THEN
          RAISE EXCEPTION 'puc_year is only allowed for PUC courses';
        END IF;

        puc_year_value := NULL;
        END IF;


      IF question_row ->> 'question_type' = 'written' THEN
        IF NULLIF(btrim(question_row ->> 'written_answer'), '') IS NULL THEN
          RAISE EXCEPTION 'written questions require written_answer';
        END IF;
        IF question_row ? 'options' AND question_row -> 'options' <> 'null'::jsonb THEN
          RAISE EXCEPTION 'written questions cannot include options';
        END IF;
        IF question_row ? 'correct_option' AND question_row -> 'correct_option' <> 'null'::jsonb THEN
          RAISE EXCEPTION 'written questions cannot include correct_option';
        END IF;
      ELSE
        IF NULLIF(btrim(question_row ->> 'answer_explanation'), '') IS NULL THEN
          RAISE EXCEPTION 'MCQ questions require answer_explanation';
        END IF;
        IF NOT public.question_options_valid(question_row -> 'options') THEN
          RAISE EXCEPTION 'MCQ options must contain exactly four non-empty strings';
        END IF;
        IF COALESCE(question_row ->> 'correct_option', '') !~ '^[0-3]$' THEN
          RAISE EXCEPTION 'correct_option must be 0, 1, 2, or 3';
        END IF;
        IF question_row ? 'written_answer' AND question_row -> 'written_answer' <> 'null'::jsonb THEN
          RAISE EXCEPTION 'MCQ questions cannot include written_answer';
        END IF;
      END IF;
       IF array_position(
          seen_questions,
          subject_uuid::text || ':' || COALESCE(puc_year_value, 0)::text || ':' || normalized_question
        ) IS NOT NULL
        OR EXISTS (
          SELECT 1
          FROM public.question_bank_questions AS existing
          WHERE existing.subject_id = subject_uuid
            AND COALESCE(existing.puc_year, 0) = COALESCE(puc_year_value, 0)
            AND lower(regexp_replace(btrim(existing.question_text), '\s+', ' ', 'g')) = normalized_question
        ) THEN
        duplicate_total := duplicate_total + 1;
       outcome := jsonb_build_object(
       'row', item.ordinality,
      'status', 'duplicate',
       'message', 'Question text already exists for this subject and PUC year'
       );
       ELSE

        IF EXISTS (
          SELECT 1
          FROM public.question_bank_questions AS existing
          WHERE existing.subject_id = subject_uuid
            AND COALESCE(existing.puc_year, 0) = COALESCE(puc_year_value, 0)
            AND existing.question_number = question_number_value
        ) THEN
          RAISE EXCEPTION 'question_number already exists for this subject and PUC year';
        END IF;

        IF array_position(
        seen_question_numbers,
        subject_uuid::text || ':' ||
         COALESCE(puc_year_value, 0)::text || ':' ||
        question_number_value::text
        ) IS NOT NULL THEN
        RAISE EXCEPTION 'question_number is duplicated within this import batch for this subject and PUC year';
       END IF;

       seen_question_numbers := pg_catalog.array_append(
       seen_question_numbers,
       subject_uuid::text || ':' ||
       COALESCE(puc_year_value, 0)::text || ':' ||
       question_number_value::text
      );

       seen_questions := pg_catalog.array_append(
       seen_questions,
       subject_uuid::text || ':' ||
      COALESCE(puc_year_value, 0)::text || ':' ||
       normalized_question
       );

        IF p_dry_run THEN
          ready_total := ready_total + 1;
          outcome := jsonb_build_object('row', item.ordinality, 'status', 'valid');
        ELSE
          INSERT INTO public.question_bank_questions (
            subject_id,
            puc_year,
            question_number,
            topic,
            question_text,
            written_answer,
            answer_explanation,
            options,
            correct_option,
            difficulty,
            marks,
            language,
            question_type
            ) VALUES (
            subject_uuid,
            puc_year_value,
            question_number_value,
            btrim(question_row ->> 'topic'),
            question_value,
            NULLIF(btrim(question_row ->> 'written_answer'), ''),
            NULLIF(btrim(question_row ->> 'answer_explanation'), ''),
            CASE WHEN question_row ->> 'question_type' = 'mcq' THEN question_row -> 'options' ELSE NULL END,
            CASE WHEN question_row ->> 'question_type' = 'mcq' THEN (question_row ->> 'correct_option')::smallint ELSE NULL END,
            question_row ->> 'difficulty',
            (question_row ->> 'marks')::numeric,
            btrim(question_row ->> 'language'),
            question_row ->> 'question_type'
          )
          ON CONFLICT DO NOTHING
          RETURNING id INTO inserted_question_id;

          IF inserted_question_id IS NULL THEN
            IF EXISTS (
           SELECT 1 FROM public.question_bank_questions AS existing
            WHERE existing.subject_id = subject_uuid
             AND COALESCE(existing.puc_year, 0) = COALESCE(puc_year_value, 0)
               AND lower(regexp_replace(btrim(existing.question_text), '\s+', ' ', 'g')) = normalized_question
            ) THEN
              duplicate_total := duplicate_total + 1;
              outcome := jsonb_build_object('row', item.ordinality, 'status', 'duplicate', 'message', 'Question text already exists for this subject and PUC year');
            ELSE
              failed_total := failed_total + 1;
              outcome := jsonb_build_object('row', item.ordinality, 'status', 'failed', 'message', 'Question number conflicts with an existing row');
            END IF;
          ELSE
            inserted_total := inserted_total + 1;
            outcome := jsonb_build_object('row', item.ordinality, 'status', 'inserted', 'id', inserted_question_id);
          END IF;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      failed_total := failed_total + 1;
      outcome := jsonb_build_object('row', item.ordinality, 'status', 'failed', 'message', SQLERRM);
    END;

    outcomes := outcomes || jsonb_build_array(outcome);
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', inserted_total,
    'valid', ready_total,
    'duplicates', duplicate_total,
    'failed', failed_total,
    'results', outcomes
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_import_question_batch(jsonb, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_import_question_batch(jsonb, boolean) TO authenticated;

DO $$


INSERT INTO public.question_courses (id, name) VALUES
  ('cet', 'CET'),
  ('neet', 'NEET'),
  ('jee', 'JEE'),
  ('puc-pcmb', 'PUC PCMB'),
  ('puc-pcm', 'PUC PCM'),
  ('degree-it', 'BE / B.Tech IT'),
  ('degree-nonit', 'BE / B.Tech Non-IT'),
  ('business-hr', 'MBA & Business · HR'),
  ('business-operations', 'MBA & Business · Operations'),
  ('business-finance', 'MBA & Business · Finance'),
  ('business-product', 'MBA & Business · Product'),
  ('business-management', 'Business Management'),
  ('diploma', 'Diploma'),
  ('degree', 'Degree (legacy)')
ON CONFLICT DO NOTHING;

INSERT INTO public.question_subjects (course_id, name)
SELECT course_id, subject_name
FROM (VALUES
  ('cet', 'Physics'), ('cet', 'Chemistry'), ('cet', 'Mathematics'), ('cet', 'Biology'),
  ('neet', 'Physics'), ('neet', 'Chemistry'), ('neet', 'Mathematics'), ('neet', 'Biology'),
  ('jee', 'Physics'), ('jee', 'Chemistry'), ('jee', 'Mathematics'), ('jee', 'Biology'),
  ('puc-pcmb', 'Physics'), ('puc-pcmb', 'Chemistry'), ('puc-pcmb', 'Mathematics'), ('puc-pcmb', 'Biology'),
  ('puc-pcm', 'Physics'), ('puc-pcm', 'Chemistry'), ('puc-pcm', 'Mathematics'),
  ('degree-it', 'C'), ('degree-it', 'C++'), ('degree-it', 'Java'), ('degree-it', 'Python'),
  ('degree-it', 'JavaScript'), ('degree-it', 'HTML/CSS'), ('degree-it', 'SQL'),
  ('degree-it', 'Data Structures and Algorithms'), ('degree-it', 'DBMS'),
  ('degree-it', 'Operating Systems'), ('degree-it', 'Computer Networks'), ('degree-it', 'Software Engineering'),
  ('degree-nonit', 'Civil Engineering'), ('degree-nonit', 'Mechanical Engineering'),
  ('degree-nonit', 'Electrical Engineering'), ('degree-nonit', 'Electronics and Communication'),
  ('degree-nonit', 'Chemical Engineering'), ('degree-nonit', 'Production Engineering'), ('degree-nonit', 'Biotechnology'),
  ('business-hr', 'Human Resource Management'), ('business-hr', 'Recruitment and Selection'),
  ('business-hr', 'Training and Development'), ('business-hr', 'Payroll'), ('business-hr', 'Employee Relations'),
  ('business-hr', 'Performance Management'), ('business-hr', 'Labour Laws'), ('business-hr', 'HR Analytics'),
  ('business-operations', 'Operations Management'), ('business-operations', 'Supply Chain Management'),
  ('business-operations', 'Inventory Management'), ('business-operations', 'Quality Management'),
  ('business-operations', 'Logistics'), ('business-operations', 'Production Planning'),
  ('business-operations', 'Process Improvement'), ('business-operations', 'Operations Analytics'),
  ('business-management', 'Principles of Management'), ('business-management', 'Marketing Management'),
  ('business-management', 'Financial Management'), ('business-management', 'Business Strategy'),
  ('business-management', 'Entrepreneurship'), ('business-management', 'Business Communication'),
  ('business-management', 'Business Analytics'), ('business-management', 'Leadership and Decision Making'),
  ('business-finance', 'Financial Accounting'), ('business-finance', 'Corporate Finance'),
  ('business-finance', 'Financial Markets'), ('business-finance', 'Investment Analysis'),
  ('business-finance', 'Financial Management'),
  ('business-product', 'Product Management'), ('business-product', 'Product Strategy'),
  ('business-product', 'Product Analytics'), ('business-product', 'User Research'),
  ('business-product', 'Product Design'),
  ('degree', 'Programming'), ('degree', 'Aptitude'), ('degree', 'DBMS'), ('degree', 'Networking')
) AS catalog(course_id, subject_name)
ON CONFLICT DO NOTHING;

DO $$
BEGIN
  IF to_regclass('public.practice_questions') IS NOT NULL THEN
    EXECUTE $migration$
      INSERT INTO public.question_bank_questions (
        subject_id,
        puc_year,
        question_number,
        topic,
        question_text,
        answer_explanation,
        options,
        correct_option,
        difficulty,
        marks,
        language,
        question_type
      )
     SELECT
     mapped_subject.id,
     CASE
      WHEN legacy.track = 'puc'
       AND (to_jsonb(legacy) ->> 'puc_year') ~ '^[12]$'
       THEN (to_jsonb(legacy) ->> 'puc_year')::integer
       ELSE NULL
      END,
      row_number() OVER (
       PARTITION BY mapped_subject.id,
        CASE
        WHEN legacy.track = 'puc'
          AND (to_jsonb(legacy) ->> 'puc_year') ~ '^[12]$'
        THEN (to_jsonb(legacy) ->> 'puc_year')::integer
        ELSE NULL
        END
        ORDER BY legacy.created_at, legacy.id
       )::integer,
        legacy.topic,
        legacy.question,
        legacy.explanation,
        legacy.options,
        legacy.correct_index::smallint,
        legacy.difficulty,
        1,
        COALESCE(NULLIF(btrim(to_jsonb(legacy) ->> 'language'), ''), 'English'),
        'mcq'
      FROM public.practice_questions AS legacy
      JOIN public.question_subjects AS mapped_subject
        ON mapped_subject.course_id = CASE
          WHEN legacy.track = 'puc'
            AND to_jsonb(legacy) ->> 'puc_group' IN ('pcmb', 'pcm')
            THEN 'puc-' || (to_jsonb(legacy) ->> 'puc_group')
          ELSE legacy.track
        END
        AND mapped_subject.name = legacy.subject
      WHERE legacy.track <> 'sslc'
       AND (
         legacy.track <> 'puc'
          OR (to_jsonb(legacy) ->> 'puc_year') ~ '^[12]$'
          )
        AND legacy.question IS NOT NULL
        AND length(btrim(legacy.question)) > 0
        AND legacy.topic IS NOT NULL
        AND length(btrim(legacy.topic)) > 0
        AND legacy.explanation IS NOT NULL
        AND length(btrim(legacy.explanation)) > 0
        AND legacy.difficulty IN ('easy', 'medium', 'difficult')
        AND legacy.correct_index BETWEEN 0 AND 3
        AND public.question_options_valid(legacy.options)
      ON CONFLICT DO NOTHING
    $migration$;
  END IF;
END;
$$;

COMMIT;

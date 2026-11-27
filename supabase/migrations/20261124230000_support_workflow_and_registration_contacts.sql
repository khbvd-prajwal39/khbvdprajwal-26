BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email_address text,
  ADD COLUMN IF NOT EXISTS mobile_number text;

CREATE OR REPLACE FUNCTION public.create_profile_for_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_terms_accepted_at timestamptz;
BEGIN
  IF NEW.raw_user_meta_data ->> 'terms_accepted' IS DISTINCT FROM 'true'
     OR NULLIF(NEW.raw_user_meta_data ->> 'terms_accepted_at', '') IS NULL THEN
    RAISE EXCEPTION 'Terms and policy acceptance is required to create an account';
  END IF;

  v_terms_accepted_at := (NEW.raw_user_meta_data ->> 'terms_accepted_at')::timestamptz;

  INSERT INTO public.profiles (
    id,
    full_name,
    username,
    email_address,
    mobile_number,
    gender,
    age,
    district,
    state,
    pincode,
    terms_accepted,
    terms_accepted_at
  )
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data ->> 'full_name',
    NEW.raw_user_meta_data ->> 'username',
    NULLIF(NEW.raw_user_meta_data ->> 'email_address', ''),
    NULLIF(NEW.raw_user_meta_data ->> 'mobile_number', ''),
    NEW.raw_user_meta_data ->> 'gender',
    (NEW.raw_user_meta_data ->> 'age')::integer,
    NEW.raw_user_meta_data ->> 'district',
    NEW.raw_user_meta_data ->> 'state',
    NEW.raw_user_meta_data ->> 'pincode',
    true,
    v_terms_accepted_at
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

ALTER TABLE public.support_requests
  ADD COLUMN IF NOT EXISTS submitted_username text,
  ADD COLUMN IF NOT EXISTS submitted_email text,
  ADD COLUMN IF NOT EXISTS problem_description text;

ALTER TABLE public.support_requests
  DROP CONSTRAINT IF EXISTS support_requests_status_check;

ALTER TABLE public.support_requests
  ADD CONSTRAINT support_requests_status_check
  CHECK (status IN ('new', 'in_progress', 'resolved', 'pending', 'under_review', 'unresolved'));

CREATE INDEX IF NOT EXISTS support_requests_user_active_idx
  ON public.support_requests (user_id, created_at DESC)
  WHERE status IN ('new', 'in_progress', 'pending', 'under_review', 'unresolved');

DROP POLICY IF EXISTS support_requests_insert_owner ON public.support_requests;
REVOKE INSERT, UPDATE ON public.support_requests FROM authenticated;
GRANT SELECT ON public.support_requests TO authenticated;

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES public.support_requests(id) ON DELETE CASCADE,
  title text NOT NULL,
  status text NOT NULL CHECK (status IN ('under_review', 'unresolved', 'resolved')),
  status_message text NOT NULL,
  custom_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS user_notifications_user_read_created_idx
  ON public.user_notifications (user_id, read_at, created_at DESC);
CREATE INDEX IF NOT EXISTS user_notifications_request_created_idx
  ON public.user_notifications (request_id, created_at DESC);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_notifications FROM anon, authenticated;
GRANT SELECT ON public.user_notifications TO authenticated;
GRANT UPDATE (read_at) ON public.user_notifications TO authenticated;

DROP POLICY IF EXISTS user_notifications_read_owner_or_admin ON public.user_notifications;
CREATE POLICY user_notifications_read_owner_or_admin ON public.user_notifications
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_platform_admin());

DROP POLICY IF EXISTS user_notifications_update_read_own ON public.user_notifications;
CREATE POLICY user_notifications_update_read_own ON public.user_notifications
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.submit_support_request(
  p_submitted_username text,
  p_submitted_email text,
  p_problem_description text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_request_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to submit a support request'
      USING ERRCODE = '42501';
  END IF;

  IF p_submitted_username IS NULL
     OR char_length(p_submitted_username) NOT BETWEEN 30 AND 100
     OR btrim(p_submitted_username) = '' THEN
    RAISE EXCEPTION 'Username must be between 30 and 100 characters';
  END IF;

  IF p_submitted_email IS NULL
     OR char_length(p_submitted_email) NOT BETWEEN 30 AND 100
     OR p_submitted_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address between 30 and 100 characters';
  END IF;

  IF p_problem_description IS NULL
     OR char_length(p_problem_description) NOT BETWEEN 30 AND 100
     OR btrim(p_problem_description) = '' THEN
    RAISE EXCEPTION 'Problem description must be between 30 and 100 characters';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text));

  IF EXISTS (
    SELECT 1
    FROM public.support_requests
    WHERE user_id = v_user_id
      AND status IN ('new', 'in_progress', 'pending', 'under_review', 'unresolved')
  ) THEN
    RAISE EXCEPTION 'Your previous request is currently active. Please wait until it is resolved before submitting another request.';
  END IF;

  INSERT INTO public.support_requests (
    user_id,
    subject,
    status,
    submitted_username,
    submitted_email,
    problem_description
  )
  VALUES (
    v_user_id,
    'Support request',
    'pending',
    p_submitted_username,
    p_submitted_email,
    p_problem_description
  )
  RETURNING id INTO v_request_id;

  RETURN v_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_support_request(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_support_request(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_support_request_status(
  p_request_id uuid,
  p_status text,
  p_custom_message text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_status_message text;
  v_custom_message text := NULLIF(btrim(p_custom_message), '');
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  v_status_message := CASE p_status
    WHEN 'under_review' THEN 'Your support request is currently under review. Please wait while we check your issue.'
    WHEN 'unresolved' THEN 'Your issue is not resolved yet. Our team is continuing to work on your request.'
    WHEN 'resolved' THEN 'Your support request has been marked as resolved. Please check whether your issue has been fixed.'
    ELSE NULL
  END;

  IF v_status_message IS NULL THEN
    RAISE EXCEPTION 'Choose a valid support request status';
  END IF;

  IF v_custom_message IS NOT NULL AND char_length(v_custom_message) > 2000 THEN
    RAISE EXCEPTION 'Custom messages must be 2000 characters or fewer';
  END IF;

  SELECT request.user_id INTO v_user_id
  FROM public.support_requests AS request
  WHERE request.id = p_request_id
  FOR UPDATE;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Support request was not found';
  END IF;

  UPDATE public.support_requests
  SET status = p_status, updated_at = now()
  WHERE id = p_request_id;

  INSERT INTO public.user_notifications (
    user_id,
    request_id,
    title,
    status,
    status_message,
    custom_message
  )
  VALUES (
    v_user_id,
    p_request_id,
    'Support request update',
    p_status,
    v_status_message,
    v_custom_message
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_support_request_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_support_request_status(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_support_request_details(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'id', request.id,
    'user_id', request.user_id,
    'submitted_username', request.submitted_username,
    'submitted_email', request.submitted_email,
    'problem_description', request.problem_description,
    'status', request.status,
    'created_at', request.created_at,
    'profile', CASE WHEN profile.id IS NULL THEN NULL ELSE jsonb_build_object(
      'full_name', profile.full_name,
      'username', profile.username,
      'email_address', profile.email_address,
      'mobile_number', profile.mobile_number,
      'gender', profile.gender,
      'district', profile.district,
      'state', profile.state,
      'created_at', profile.created_at,
      'subscription_tier', profile.subscription_tier,
      'is_premium', profile.is_premium
    ) END
  )
  INTO v_result
  FROM public.support_requests AS request
  LEFT JOIN public.profiles AS profile ON profile.id = request.user_id
  WHERE request.id = p_request_id;

  IF v_result IS NULL THEN
    RAISE EXCEPTION 'Support request was not found';
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_support_request_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_support_request_details(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_registered_users(p_limit integer, p_offset integer)
RETURNS TABLE (
  id uuid,
  full_name text,
  username text,
  email_address text,
  mobile_number text,
  gender text,
  district text,
  state text,
  registered_at timestamptz,
  subscription_tier text,
  is_premium boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    profile.id,
    profile.full_name,
    profile.username,
    COALESCE(profile.email_address, user_record.raw_user_meta_data ->> 'email_address'),
    COALESCE(
      profile.mobile_number,
      NULLIF(user_record.raw_user_meta_data ->> 'mobile_number', ''),
      user_record.phone
    ),
    profile.gender,
    profile.district,
    profile.state,
    profile.created_at,
    profile.subscription_tier,
    profile.is_premium
  FROM public.profiles AS profile
  LEFT JOIN auth.users AS user_record ON user_record.id = profile.id
  ORDER BY profile.created_at DESC, profile.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_registered_users(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_registered_users(integer, integer) TO authenticated;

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
  IF NOT EXISTS (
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
    'support_new', (SELECT count(*) FROM public.support_requests WHERE status IN ('new', 'pending')),
    'application_errors_24h', (SELECT count(*) FROM public.platform_events WHERE event_type = 'application_error' AND created_at >= now() - interval '24 hours')
  ) INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_platform_metrics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_platform_metrics() TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'support_requests'
    ) THEN
      EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.support_requests';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'user_notifications'
    ) THEN
      EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.user_notifications';
    END IF;
  END IF;
END;
$$;

COMMIT;

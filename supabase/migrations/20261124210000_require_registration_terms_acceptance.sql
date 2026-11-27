BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS terms_accepted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz;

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

COMMIT;

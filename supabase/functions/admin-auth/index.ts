import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const configuredOrigin = Deno.env.get("APP_ORIGIN") ?? "";
const allowedOrigins = [
  configuredOrigin,
  "http://localhost:5173",
  "http://127.0.0.1:5173",
].filter(Boolean);

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  const allowedOrigin = allowedOrigins.includes(origin)
    ? origin
    : configuredOrigin || "http://localhost:5173";

  const headers = {
    ...corsHeaders,
    "Access-Control-Allow-Origin": allowedOrigin,
    "Vary": "Origin",
  };

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }

  if (req.method !== "POST") {
    return Response.json(
      { error: "Method not allowed" },
      { status: 405, headers },
    );
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey =
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ??
      Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey =
      Deno.env.get("SUPABASE_SECRET_KEY") ??
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !anonKey || !serviceKey) {
      return Response.json(
        { error: "Server authentication configuration is missing" },
        { status: 500, headers },
      );
    }

    const body = await req.json();
    const username =
      typeof body.username === "string" ? body.username.trim() : "";
    const password =
      typeof body.password === "string" ? body.password : "";

    if (
      !/^[a-z0-9_.-]{3,64}$/i.test(username) ||
      password.length < 1 ||
      password.length > 1024
    ) {
      return Response.json(
        { error: "Invalid username or password" },
        { status: 400, headers },
      );
    }

    const adminClient = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: profile, error: profileError } = await adminClient
      .from("profiles")
      .select("id, username")
      .ilike("username", username)
      .maybeSingle();

    if (profileError || !profile) {
      return Response.json(
        { error: "Invalid username or password" },
        { status: 401, headers },
      );
    }

    const { data: adminRecord, error: adminError } = await adminClient
      .from("admin_users")
      .select("user_id")
      .eq("user_id", profile.id)
      .maybeSingle();

    if (adminError || !adminRecord) {
      return Response.json(
        { error: "This account is not authorized as an administrator" },
        { status: 403, headers },
      );
    }

    const { data: authUserData, error: authUserError } =
      await adminClient.auth.admin.getUserById(profile.id);

    const email = authUserData.user?.email;

    if (authUserError || !email) {
      return Response.json(
        { error: "Administrator authentication account was not found" },
        { status: 401, headers },
      );
    }

    const { data: loginData, error: loginError } =
      await authClient.auth.signInWithPassword({
        email,
        password,
      });

    if (loginError || !loginData.session) {
      return Response.json(
        { error: "Invalid username or password" },
        { status: 401, headers },
      );
    }

    return Response.json(
      {
        success: true,
        user: loginData.user,
        session: loginData.session,
      },
      { status: 200, headers },
    );
  } catch {
    return Response.json(
      { error: "Unable to process administrator login" },
      { status: 500, headers },
    );
  }
});
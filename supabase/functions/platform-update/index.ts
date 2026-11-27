import { createClient } from 'npm:@supabase/supabase-js@2';

const appOrigin = Deno.env.get('APP_ORIGIN');
const allowedOrigins = new Set([
  appOrigin,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
].filter((origin): origin is string => !!origin));

function headers(origin: string | null) {
  const responseHeaders: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };

  if (origin && allowedOrigins.has(origin)) {
    responseHeaders['Access-Control-Allow-Origin'] = origin;
  } else if (!origin && appOrigin) {
    responseHeaders['Access-Control-Allow-Origin'] = appOrigin;
  }

  return responseHeaders;
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers(origin), 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request) => {
  const origin = request.headers.get('Origin');
  if (request.method === 'OPTIONS') return new Response('ok', { headers: headers(origin) });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, origin);
  if (origin && !allowedOrigins.has(origin)) return json({ error: 'Origin not allowed.' }, 403, origin);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const publishableKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY');
  const secretKey = Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
   if (!supabaseUrl || !publishableKey || !secretKey) {
  return json({ error: 'Update service is not configured.' }, 503, origin);
}

const authorization = request.headers.get('Authorization');

if (!authorization?.startsWith('Bearer ')) {
  return json({ error: 'Authentication required.' }, 401, origin);
}


  const authClient = createClient(supabaseUrl, publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: userData, error: authError } = await authClient.auth.getUser(authorization.slice('Bearer '.length));
  if (authError || !userData.user) return json({ error: 'Authentication required.' }, 401, origin);

  const serviceClient = createClient(supabaseUrl, secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
const { data: admin, error: adminError } = await serviceClient.from('admin_users')
  .select('user_id').eq('user_id', userData.user.id).maybeSingle();
  if (adminError || !admin) return json({ error: 'Administrator access required.' }, 403, origin);

  const webhookUrl = Deno.env.get('PLATFORM_UPDATE_WEBHOOK_URL');
  const webhookToken = Deno.env.get('PLATFORM_UPDATE_WEBHOOK_TOKEN');
  if (!webhookUrl || !webhookToken) {
    return json({ error: 'No server-side update integration is configured. No source code or deployment was changed.' }, 503, origin);
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(webhookUrl);
  } catch {
    return json({ error: 'The configured update integration URL is invalid.' }, 500, origin);
  }
   if (
  parsedUrl.protocol !== 'https:'
  || !parsedUrl.hostname
  || parsedUrl.username
  || parsedUrl.password
  || parsedUrl.search
  || parsedUrl.hash
) {
  return json({ error: 'The update integration URL is invalid or unsafe.' }, 500, origin);
}
let payload: unknown;

try {
  const maxRequestBytes = 8 * 1024;
  const contentLength = Number(request.headers.get('Content-Length'));

  if (Number.isFinite(contentLength) && contentLength > maxRequestBytes) {
    return json({ error: 'Request body is too large.' }, 413, origin);
  }

  if (!request.body) {
    return json({ error: 'A JSON request body is required.' }, 400, origin);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    totalBytes += value.length;

    if (totalBytes > maxRequestBytes) {
      await reader.cancel();
      return json({ error: 'Request body is too large.' }, 413, origin);
    }

    chunks.push(value);
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;

  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }

  payload = JSON.parse(new TextDecoder().decode(combined));
} catch {
  return json({ error: 'A valid JSON request body is required.' }, 400, origin);
}

if (
  payload === null
  || typeof payload !== 'object'
  || Array.isArray(payload)
  || !('action' in payload)
  || payload.action !== 'start'
) {
  return json({ error: 'Unsupported update action.' }, 400, origin);
}
  try {
      const integrationResponse = await fetch(parsedUrl, {
  method: 'POST',
  redirect: 'error',
  headers: {
    Authorization: `Bearer ${webhookToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    event: 'khbvd_platform_update',
    requested_by: userData.user.id,
  }),
  signal: AbortSignal.timeout(15000),
});
    if (!integrationResponse.ok) return json({ error: `Update workflow returned HTTP ${integrationResponse.status}.` }, 502, origin);
      let responseBody: unknown;

try {
  const maxResponseBytes = 16 * 1024;
  const contentLength = Number(integrationResponse.headers.get('Content-Length'));

  if (Number.isFinite(contentLength) && contentLength > maxResponseBytes) {
    return json({ error: 'The update workflow response is too large.' }, 502, origin);
  }

  if (!integrationResponse.body) {
    return json({ error: 'The update workflow returned an empty response.' }, 502, origin);
  }

  const reader = integrationResponse.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    totalBytes += value.length;

    if (totalBytes > maxResponseBytes) {
      await reader.cancel();
      return json({ error: 'The update workflow response is too large.' }, 502, origin);
    }

    chunks.push(value);
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;

  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }

  responseBody = JSON.parse(new TextDecoder().decode(combined));
} catch {
  return json({ error: 'The update workflow returned an invalid response.' }, 502, origin);
}

if (
  responseBody === null
  || typeof responseBody !== 'object'
  || Array.isArray(responseBody)
) {
  return json({ error: 'The update workflow returned an invalid response.' }, 502, origin);
}

const result = responseBody as { verified?: unknown; status?: unknown };

const status = typeof result.status === 'string' && result.status.length <= 300
  ? result.status
  : undefined;

if (result.verified !== true) {
  return json({
    status: status ?? 'Workflow accepted; deployment health is not yet verified.',
  }, 202, origin);
}

return json({
  status: status ?? 'Build and deployment health verified.',
}, 200, origin);
  } catch {
    return json({ error: 'The update workflow could not be reached. No success was reported.' }, 502, origin);
  }
});

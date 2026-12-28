import { readSettings } from './settings.js';

function reply(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

// The browser authenticates directly with Supabase. This route accepts only
// the current user's bearer token and calls exactly one database function.
export async function gateway(request, config, send = fetch) {
  const settings = readSettings(config);
  if (settings.state === 'paused') return reply({ code: 'PAUSED', message: 'Gym access is paused.' }, 403);
  if (settings.state !== 'active')
    return reply({ code: 'SETUP', message: 'Check ' + settings.field + ' in config.js.' }, 503);
  if (request.method === 'GET') return reply(settings);
  if (request.method !== 'POST') return reply({ message: 'Method unavailable.' }, 405);
  if (request.headers.get('x-repflow-project') !== settings.ref)
    return reply({ code: 'CHANGED', message: 'The gym configuration changed. Reload this page.' }, 409);
  const token = request.headers.get('authorization') || '';
  if (!/^Bearer [^\s,]+$/i.test(token)) return reply({ message: 'Please sign in again.' }, 401);
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || ''))
    return reply({ message: 'Expected JSON.' }, 415);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 450000) return reply({ message: 'Request too large.' }, 413);
    body = JSON.parse(raw);
  } catch {
    return reply({ message: 'Invalid request.' }, 400);
  }
  const { action, payload, expected_revision } = body || {};
  if (
    typeof action !== 'string' ||
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    (expected_revision != null && !Number.isSafeInteger(expected_revision))
  )
    return reply({ message: 'Invalid request.' }, 400);
  if (action === 'createGym' || (action === 'settings' && payload.section === 'gym'))
    payload.name = settings.gymName;
  try {
    const result = await send(settings.url + '/rest/v1/rpc/repflow_api', {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
      headers: {
        apikey: settings.key,
        Authorization: token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ action, payload, expected_revision: expected_revision ?? null }),
    });
    const data = await result.json();
    if (!result.ok)
      return reply({ message: data?.message || 'Database request failed.', code: data?.code }, result.status);
    if (data?.gym) data.gym.name = settings.gymName;
    return reply(data);
  } catch {
    return reply({ message: 'Unable to reach the gym database. Check the project settings and retry.' }, 502);
  }
}

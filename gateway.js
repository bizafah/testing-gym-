import { readSettings } from './settings.js';

function reply(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

// The browser never receives a member session token in JSON. Only this
// server reads the HttpOnly cookie. Supabase Auth remains in use for staff/owners.
function memberCookie(request, ref) {
  const local = ['127.0.0.1', 'localhost'].includes(new URL(request.url).hostname);
  const name = (local ? '' : '__Host-') + 'repflow_' + ref;
  const item = (request.headers.get('cookie') || '')
    .split(';')
    .map((s) => s.trim())
    .find((x) => x.startsWith(name + '='));
  const value = item?.slice(name.length + 1);
  return {
    token: /^[0-9a-f]{64}$/.test(value || '') ? value : null,
    set(response, token = '') {
      response.headers.set(
        'Set-Cookie',
        name +
          '=' +
          token +
          '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
          (token ? 43200 : 0) +
          (local ? '' : '; Secure'),
      );
      return response;
    },
  };
}

export async function gateway(request, config, send = fetch) {
  const settings = readSettings(config);
  if (settings.state === 'paused') return reply({ code: 'PAUSED', message: 'Gym access is paused.' }, 403);
  if (settings.state !== 'active')
    return reply({ code: 'SETUP', message: 'Check ' + settings.field + ' in config.js.' }, 503);
  if (request.method === 'GET')
    return reply({ ...settings, memberSession: Boolean(memberCookie(request, settings.ref).token) });
  if (request.method !== 'POST') return reply({ message: 'Method unavailable.' }, 405);
  if (request.headers.get('x-repflow-project') !== settings.ref)
    return reply({ code: 'CHANGED', message: 'The gym configuration changed. Reload this page.' }, 409);
  const token = request.headers.get('authorization') || '';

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
  const member = body?.portal === 'member';
  const cookie = memberCookie(request, settings.ref);
  if (member) {
    const context = request.headers.get('sec-fetch-site');
    if (context && context !== 'same-origin')
      return reply({ message: 'Open the gym website directly.' }, 403);
    if (action === 'logout' && !cookie.token) return cookie.set(reply({ signedOut: true }));
    if (action !== 'login' && !cookie.token)
      return reply({ code: 'MEMBER_SESSION', message: 'Please sign in again.' }, 401);
  } else if (!/^Bearer [^\s,]+$/i.test(token)) return reply({ message: 'Please sign in again.' }, 401);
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
    const endpoint = member ? 'repflow_member_api' : 'repflow_api';
    const args = { action, payload, expected_revision: expected_revision ?? null };
    if (member) {
      args.session_token = action === 'login' ? null : cookie.token;
      if (body.memberContext != null) payload._context = String(body.memberContext);
    }
    const result = await send(settings.url + '/rest/v1/rpc/' + endpoint, {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
      headers: {
        apikey: settings.key,
        ...(member ? {} : { Authorization: token }),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(args),
    });
    const data = await result.json();
    if (!result.ok)
      return reply({ message: data?.message || 'Database request failed.', code: data?.code }, result.status);
    if (data?.gym) data.gym.name = settings.gymName;
    if (member) {
      if (action === 'logout') return cookie.set(reply({ signedOut: true }));
      if (data?.code === 'MEMBER_SESSION') return cookie.set(reply(data, 401));
      if (data?.code === 'MEMBER_LOGIN') return reply(data, 401);
      if (data?.code === 'MEMBER_LIMIT') return reply(data, 429);
      const next = data.sessionToken;
      delete data.sessionToken;
      if (next) {
        if (!/^[a-f0-9]{64}$/.test(next)) return reply({ message: 'Could not start member session.' }, 502);
        return cookie.set(reply(data), next);
      }
    }
    return reply(data);
  } catch {
    return reply({ message: 'Unable to reach the gym database. Check the project settings and retry.' }, 502);
  }
}

// Validate before exposing any project settings or allowing a request.
export function readSettings(config) {
  const gymName = typeof config?.gymName === 'string' ? config.gymName.trim() : '';
  if (config?.activate === false) return { state: 'paused', gymName: gymName.slice(0, 100) };
  if (config?.activate !== true) return { state: 'invalid', field: 'activate' };
  if (!gymName || gymName.length > 100) return { state: 'invalid', field: 'gymName' };
  const url = typeof config.supabaseUrl === 'string' ? config.supabaseUrl.trim().replace(/\/$/, '') : '';
  const ref = url.match(/^https:\/\/([a-z0-9]{8,48})\.supabase\.co$/)?.[1];
  if (!ref) return { state: 'invalid', field: 'supabaseUrl' };
  const key = typeof config.supabaseKey === 'string' ? config.supabaseKey.trim() : '';
  if (!/^sb_publishable_[a-zA-Z0-9_-]{16,}$/.test(key)) return { state: 'invalid', field: 'supabaseKey' };
  return { state: 'active', gymName, url, ref, key };
}

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
export const site = fileURLToPath(new URL('./', import.meta.url));

export async function home(settings) {
  if (settings.state === 'active') {
    const html = await readFile(join(site, 'index.html'), 'utf8');
    return html.replace('https://project-placeholder.supabase.co', settings.url + '/auth/v1/');
  }
  const paused = settings.state === 'paused';
  const template = await readFile(new URL('./notice.html', import.meta.url), 'utf8');
  const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return template
    .replaceAll('TITLE_TEXT', paused ? 'Access paused' : 'Configuration needed')
    .replace(
      'MESSAGE_TEXT',
      paused
        ? 'This gym’s app is temporarily unavailable. Please contact your gym administrator.'
        : 'Update ' + settings.field + ' in config.js and restart or redeploy the app.',
    )
    .replace('GYM_NAME', () => escape(settings.gymName || 'RepFlow'));
}

// Only these client files may be served. Configuration, SQL and tests stay private.
export const assets = [
  'account.css',
  'attendance.css',
  'attendance.js',
  'jsQR.js',
  'JSQR-LICENSE.txt',
  'fonts.css',
  'styles.css',
  'backend.js',
  'charts.js',
  'data.js',
  'database.js',
  'icons.js',
  'layout.js',
  'modules.js',
  'notifications.js',
  'qrcode.js',
  'supabase.js',
  'theme.js',
];

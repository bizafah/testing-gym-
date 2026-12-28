// Vercel runs this automatically. Only the files in dist are published as static assets.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import config from './config.js';
import { home, site } from './pages.js';
import { readSettings } from './settings.js';

const settings = readSettings(config);
const output = fileURLToPath(new URL('./dist/', import.meta.url));
const assets = [
  'account.css',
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
  'theme.js',
  'supabase.js',
];
await rm(output, { recursive: true, force: true });
await mkdir(output);
if (settings.state === 'active') {
  for (const file of assets) await cp(join(site, file), join(output, file));
}
await writeFile(join(output, 'index.html'), await home(settings));
if (settings.state === 'invalid') console.warn('Setup required. Check ' + settings.field + ' in config.js.');
console.log('RepFlow site is ' + settings.state + '.');

// Uses temporary directories. Never edits your config or calls your Supabase project.
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { gateway } from './gateway.js';
import { readSettings } from './settings.js';

const root = fileURLToPath(new URL('./', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'repflow-build-'));
const config = {
  gymName: 'North Gym',
  supabaseUrl: 'https://examplefirstproject1.supabase.co',
  supabaseKey: 'sb_publishable_LOCAL_TEST_PUBLISHABLE',
  activate: true,
};
const url = 'https://example.test/api/gym';
const request = (ref = 'examplefirstproject1', auth = 'Bearer session') =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-repflow-project': ref, authorization: auth },
    body: JSON.stringify({
      action: 'createGym',
      payload: { name: 'Unexpected name' },
      expected_revision: null,
    }),
  });
let calls = 0;
const upstream = async (address, options) => {
  calls++;
  assert.equal(address, config.supabaseUrl + '/rest/v1/rpc/repflow_api');
  assert.equal(options.headers.Authorization, 'Bearer session');
  assert.equal(options.headers.apikey, config.supabaseKey);
  assert.equal(JSON.parse(options.body).payload.name, 'North Gym');
  return Response.json({ gym: { name: 'Original name' } });
};
try {
  for (const part of [
    'package.json',
    'vercel.json',
    'index.html',
    'notice.html',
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
    'gateway.js',
    'pages.js',
    'settings.js',
    'gym.js',
    'build.mjs',
    'start.mjs',
  ])
    await cp(join(root, part), join(work, part));
  for (const bad of [undefined, 0, 'false', null, 'true', 1]) {
    assert.equal(readSettings({ ...config, activate: bad }).state, 'invalid');
  }
  assert.equal(readSettings({ ...config, supabaseKey: 'sb_secret_example' }).state, 'invalid');
  assert.equal(
    readSettings({ ...config, supabaseUrl: 'https://examplefirstproject1.supabase.co.spoof.example' }).state,
    'invalid',
  );
  assert.equal((await gateway(request('differentproject'), config, upstream)).status, 409);
  assert.equal((await gateway(request(undefined, ''), config, upstream)).status, 401);
  assert.equal(calls, 0);
  console.log('PASS invalid keys, URL, activation values, stale projects and missing sessions fail closed');
  const version = JSON.parse(await readFile(join(work, 'vercel.json'), 'utf8'));
  assert.equal(version.buildCommand, 'node build.mjs');
  const dist = join(work, version.outputDirectory);
  for (const activate of [true, false, true]) {
    config.activate = activate;
    await writeFile(join(work, 'config.js'), 'export default ' + JSON.stringify(config) + ';\n');
    execFileSync(process.execPath, ['build.mjs'], { cwd: work });
    const html = await readFile(join(dist, 'index.html'), 'utf8');
    const files = (await readdir(dist)).sort();
    const status = await gateway(new Request(url), config, upstream);
    const result = await gateway(request(), config, upstream);
    assert.match(result.headers.get('cache-control'), /no-store/);
    if (activate) {
      assert.deepEqual(
        files,
        [
          'account.css',
          'backend.js',
          'charts.js',
          'data.js',
          'database.js',
          'fonts.css',
          'icons.js',
          'index.html',
          'layout.js',
          'modules.js',
          'notifications.js',
          'qrcode.js',
          'styles.css',
          'supabase.js',
          'theme.js',
        ],
      );
      assert.match(html, /firstproject1.supabase.co\/auth\/v1\//);
      assert.ok(!html.includes('project-placeholder'));
      assert.equal((await status.json()).gymName, config.gymName);
      assert.equal((await result.json()).gym.name, config.gymName);
    } else {
      assert.deepEqual(files, ['index.html']);
      assert.match(html, /Access paused/);
      assert.doesNotMatch(html, /script|supabase/i);
      assert.equal(status.status, 403);
      assert.equal(result.status, 403);
      assert.equal(calls, 1);
      assert.ok(!(await status.text()).includes(config.supabaseKey));
    }
    // Start a fresh module graph as the platform would for this build.
    const endpoint = pathToFileURL(join(work, 'gym.js')).href;
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        'import api from ' +
          JSON.stringify(endpoint) +
          ';const result=await api.fetch(new Request("https://example.test/api/gym")); if(result.status!==' +
          (activate ? 200 : 403) +
          ') process.exit(1);',
      ],
      { cwd: work },
    );
  }
  assert.equal(calls, 2);
  console.log(
    'PASS enabled, paused and reactivated builds plus API entry point. No assets or forwarded calls during suspension.',
  );
} finally {
  await rm(work, { recursive: true, force: true });
}

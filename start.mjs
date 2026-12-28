// Preview the same site and server-side access check used on Vercel.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import config from './config.js';
import api from './gym.js';
import { readSettings } from './settings.js';
import { home, site } from './pages.js';
const settings = readSettings(config);
const index = await home(settings);
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const url = 'http://127.0.0.1:8000/';
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const path = req.url.split('?')[0];
  try {
    if (path === '/api/gym') {
      const options = { method: req.method, headers: req.headers };
      if (req.method === 'POST') {
        const parts = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 500000) {
            res.writeHead(413);
            res.end();
            return;
          }
          parts.push(chunk);
        }
        options.body = Buffer.concat(parts);
      }
      const response = await api.fetch(new Request(url + 'api/gym', options));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
      return;
    }
    if (['GET', 'HEAD'].includes(req.method)) {
      if (path === '/' || path === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(index);
        return;
      }
      if (
        settings.state === 'active' &&
        /^\/(?:account|fonts|styles)\.css$|^\/(?:backend|charts|data|database|icons|layout|modules|notifications|qrcode|theme|supabase)\.js$/.test(
          path,
        )
      ) {
        const bytes = await readFile(join(site, path.slice(1)));
        res.writeHead(200, { 'Content-Type': types[extname(path)] + '; charset=utf-8' });
        res.end(bytes);
        return;
      }
    }
    res.writeHead(404);
    res.end();
  } catch (error) {
    res.writeHead(error.code === 'ENOENT' ? 404 : 500);
    res.end();
  }
});
server.on('error', (error) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? 'Port 8000 is in use. Stop the previous server with Ctrl+C, then run node start.mjs again.'
      : error.message,
  );
  process.exitCode = 1;
});
server.listen(8000, '127.0.0.1', () => {
  if (settings.state === 'invalid')
    console.log('Check ' + settings.field + ' in config.js, save and restart.');
  console.log('RepFlow (' + settings.state + ') • ' + url);
});

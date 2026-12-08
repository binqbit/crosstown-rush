import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { createService } from '../authority/service.js';
import { createLocalStore } from '../authority/local.js';
import { fail, readJson, reply, withErrors } from './http.js';

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function localIdentity(req, res) {
  let token = /(?:^|;\s*)courier_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
  if (!token) {
    token = randomBytes(32).toString('hex');
    res.setHeader('Set-Cookie', 'courier_session=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000');
  }
  const digest = createHash('sha256').update(token).digest('hex');
  return {userId: 'local-' + digest, username: 'Courier-' + digest.slice(0, 6).toUpperCase()};
}

export function localServer({ directory, database, now, getPrepared }) {
  const base = resolve(directory);
  const store = createLocalStore(database);
  const service = createService(store, {now, getPrepared});
  const server = createServer(withErrors(async (req, res) => {
    const host = req.headers.host ?? '';
    if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)) throw fail(403, 'Local connections only.');
    const origin = 'http://' + host;
    const url = new URL(req.url, origin);
    if (url.origin !== origin) throw fail(400, 'Unknown request origin.');
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'POST' && req.headers.origin && req.headers.origin !== origin) throw fail(403, 'Unknown request origin.');
      const result = await service.handle(req.method, url.pathname + url.search, await readJson(req), localIdentity(req,res));
      return reply(res, 200, result);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw fail(405, 'Method unavailable.');
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { throw fail(400, 'Invalid address.'); }
    const file = resolve(base, '.' + (pathname === '/' ? '/index.html' : pathname));
    const type = contentTypes[extname(file)];
    if (!file.startsWith(base + sep) || !type || file.includes('\0')) throw fail(404, 'File not found.');
    let bytes;
    try { bytes = await readFile(file); } catch (error) {
      if (['ENOENT','ENOTDIR','EISDIR'].includes(error.code)) throw fail(404, 'File not found.');
      throw error;
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': bytes.length,
      'Cache-Control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  }));
  server.on('close', () => store.close?.());
  return {server, service};
}

// Isolated local environment: both Workers and D1 run in Miniflare, the player on a static server.
// Binds to 127.0.0.1 only. Nothing here talks to a Cloudflare account.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import esbuild from 'esbuild';
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';
import { insertSong } from '../shared/domain.js';
import { bundleWorker } from './bundle.mjs';

const here = path.resolve(import.meta.dirname, '..');
const repo = path.resolve(here, '..');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', mp4: 'video/mp4', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', vtt: 'text/vtt; charset=utf-8' };
const typeOf = (file) => TYPES[path.extname(file).slice(1)] || 'application/octet-stream';

function resolveIn(root, pathname) {
  const file = path.resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname));
  return file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}
const bundle = async (entry) => (await esbuild.build({ entryPoints: [path.join(here, entry)], bundle: true, format: 'esm', target: 'es2024', write: false })).outputFiles[0].text;

/** Serves smart-pitch/player over the repository root: the same layout a future merge would publish. */
function playerServer(apiUrl, extraFiles) {
  return http.createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    if (pathname === '/config.js') {
      res.writeHead(200, { 'content-type': TYPES.js, 'cache-control': 'no-store' }).end(`window.INMUSIC_PLAYER = { api: ${JSON.stringify(apiUrl)} };\n`);
      return;
    }
    const shared = /^\/(media|covers)\/|^\/(kmo-sheani\.mp4|style\.css|inmusic-share-logo\.jpg)$/.test(pathname);
    const file = resolveIn(path.join(here, 'player'), pathname) || (shared && resolveIn(repo, pathname)) || (extraFiles && resolveIn(extraFiles, pathname));
    if (!file) { res.writeHead(404).end('not found'); return; }
    const { size } = fs.statSync(file);
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    const headers = { 'content-type': typeOf(file), 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
    if (!range) { res.writeHead(200, { ...headers, 'content-length': size }); fs.createReadStream(file).on('error', () => res.destroy()).pipe(res); return; }
    const start = range[1] ? +range[1] : size - +range[2];
    const end = range[1] && range[2] ? Math.min(+range[2], size - 1) : size - 1;
    if (start > end || start < 0) { res.writeHead(416, { 'content-range': `bytes */${size}` }).end(); return; }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  });
}

async function prepareDatabase(db) {
  const exists = await db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'recipients'").first();
  if (!exists) {
    const sql = fs.readFileSync(path.join(here, 'db/migrations/0001_init.sql'), 'utf8').replace(/--.*$/gm, '');
    await db.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s)));
  }
  const { songs } = JSON.parse(fs.readFileSync(path.join(here, 'player/catalog.json'), 'utf8'));
  await db.batch(songs.map((s, i) => insertSong(db, { ...s, status: 'available', position: i + 1, visible: 1 })));
}

export async function startEnvironment({ ports, persist, adminKey = randomBytes(32).toString('base64url'), environment = 'review', extraFiles }) {
  const url = { player: `http://localhost:${ports.player}`, api: `http://localhost:${ports.api}`, admin: `http://localhost:${ports.admin}` };
  const [apiScript, adminScript] = await Promise.all([bundle('public-api/src/index.js'), bundle('admin/src/index.js')]);
  const worker = (name, script, port, extra) => ({
    name, script, modules: true, compatibilityDate: '2026-12-01', d1Databases: { DB: 'inmusic-pitch' },
    unsafeDirectSockets: [{ host: '127.0.0.1', port }], ...extra,
  });
  const ui = path.join(here, 'admin/ui');
  const options = convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0,
    workers: [
      worker('api', apiScript, ports.api, { bindings: { ALLOWED_ORIGINS: url.player } }),
      worker('admin', adminScript, ports.admin, {
        bindings: { ENVIRONMENT: environment, PLAYER_URL: `${url.player}/`, ADMIN_KEY_HASH: createHash('sha256').update(adminKey).digest('hex') },
        serviceBindings: {
          ASSETS: async (request) => {
            const file = resolveIn(ui, decodeURIComponent(new URL(request.url).pathname));
            return file ? new Response(fs.readFileSync(file), { headers: { 'content-type': typeOf(file) } }) : new Response('not found', { status: 404 });
          },
        },
      }),
    ],
  });
  if (persist) options.resourcePersistencePath = persist;
  const mf = new Miniflare(options);
  await mf.ready;
  const db = await mf.getD1Database('DB', 'admin');
  await prepareDatabase(db);
  const server = playerServer(url.api, extraFiles);
  await new Promise((resolve, reject) => server.once('error', reject).listen(ports.player, '127.0.0.1', resolve));
  const stopApi = () => mf.dispose();
  return { url, adminKey, db, stopApi, async stop() { server.closeAllConnections(); server.close(); await mf.dispose(); } };
}

/** The cloud review layout on this machine: the exact bundles that would be deployed, wired the same way. */
export async function startCloudReplica({ ports }) {
  const url = { player: `http://localhost:${ports.player}`, admin: `http://localhost:${ports.admin}`, media: `http://localhost:${ports.media}/` };
  const keys = { admin: randomBytes(32).toString('base64url'), review: randomBytes(16).toString('base64url') };
  const hash = (value) => createHash('sha256').update(value).digest('hex');
  const [api, player, admin] = await Promise.all(['api', 'player', 'admin'].map(bundleWorker));
  const base = { modules: true, compatibilityDate: '2026-12-01' };
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0,
    workers: [
      { ...base, name: 'api', script: api, d1Databases: { DB: 'inmusic-review' }, bindings: { ALLOWED_ORIGINS: url.player } },
      { ...base, name: 'player', script: player, serviceBindings: { API: 'api' }, bindings: { MEDIA_URL: url.media, REVIEW_KEY_HASH: hash(keys.review) }, unsafeDirectSockets: [{ host: '127.0.0.1', port: ports.player }] },
      { ...base, name: 'admin', script: admin, d1Databases: { DB: 'inmusic-review' }, bindings: { ENVIRONMENT: 'review', PLAYER_URL: `${url.player}/`, MEDIA_URL: url.media, ADMIN_KEY_HASH: hash(keys.admin) }, unsafeDirectSockets: [{ host: '127.0.0.1', port: ports.admin }] },
    ],
  }));
  await mf.ready;
  await prepareDatabase(await mf.getD1Database('DB', 'admin'));
  const media = playerServer('');
  await new Promise((resolve, reject) => media.once('error', reject).listen(ports.media, '127.0.0.1', resolve));
  return { url, keys, async stop() { media.closeAllConnections(); media.close(); await mf.dispose(); } };
}

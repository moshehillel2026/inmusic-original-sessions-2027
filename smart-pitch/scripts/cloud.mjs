// Cloud review on Cloudflare's free plan.
//   node scripts/cloud.mjs plan     read only: shows the account, name clashes and what would be created
//   node scripts/cloud.mjs deploy   creates or updates the four inmusic-review resources, nothing else
//   node scripts/cloud.mjs verify   compares every other Worker and database with the snapshot taken first
// Needs CLOUDFLARE_API_TOKEN, and CLOUDFLARE_ACCOUNT_ID when the token sees more than one account.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SONG_COLUMNS } from '../shared/domain.js';
import { bundleWorker } from './bundle.mjs';

const here = path.resolve(import.meta.dirname, '..');
const local = path.join(here, '.local/cloud');
const NAMES = { api: 'inmusic-review-api', player: 'inmusic-review-player', admin: 'inmusic-review-admin' };
const DATABASE = 'inmusic-review';
const MEDIA_URL = 'https://moshehillel2026.github.io/inmusic-original-sessions-2027/';
const token = process.env.CLOUDFLARE_API_TOKEN || 'placeholder';
const command = process.argv[2];
fs.mkdirSync(local, { recursive: true });

async function cf(route) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${route}`, { headers: { authorization: `Bearer ${token}` } });
  const body = await response.json();
  if (!body.success) throw new Error(`${route}: ${JSON.stringify(body.errors)}`);
  return body.result;
}
async function databases(account) {
  const all = [];
  for (let page = 1; ; page += 1) { const part = await cf(`/accounts/${account}/d1/database?per_page=100&page=${page}`); all.push(...part); if (part.length < 100) return all; }
}
/** Everything in the account that is not ours, with a fingerprint that changes on any edit. */
async function inventory(account) {
  const [scripts, dbs] = await Promise.all([cf(`/accounts/${account}/workers/scripts`), databases(account)]);
  const ours = new Set(Object.values(NAMES));
  return {
    others: { scripts: Object.fromEntries(scripts.filter((s) => !ours.has(s.id)).map((s) => [s.id, `${s.etag} ${s.modified_on}`])), databases: Object.fromEntries(dbs.filter((d) => d.name !== DATABASE).map((d) => [d.uuid, d.name])) },
    ourScripts: scripts.filter((s) => ours.has(s.id)).map((s) => s.id), ourDatabase: dbs.find((d) => d.name === DATABASE), databaseCount: dbs.length,
  };
}
const file = (name) => path.join(local, name);
const save = (name, data) => fs.writeFileSync(file(name), typeof data === 'string' ? data : JSON.stringify(data, null, 2), { mode: 0o600 });
const read = (name) => (fs.existsSync(file(name)) ? JSON.parse(fs.readFileSync(file(name), 'utf8')) : null);
const wrangler = (account, ...args) => execFileSync('npx', ['wrangler', ...args], { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
const hash = (value) => createHash('sha256').update(value).digest('hex');
const sql = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);

if (!['plan', 'deploy', 'verify'].includes(command)) throw new Error('plan | deploy | verify');
const accounts = await cf('/accounts');
const account = process.env.CLOUDFLARE_ACCOUNT_ID || (accounts.length === 1 && accounts[0].id);
if (!account) throw new Error(`Several accounts are visible; set CLOUDFLARE_ACCOUNT_ID: ${accounts.map((a) => `${a.name} ${a.id}`).join(' | ')}`);
const { subdomain } = await cf(`/accounts/${account}/workers/subdomain`);
const url = Object.fromEntries(Object.entries(NAMES).map(([k, n]) => [k, `https://${n}.${subdomain}.workers.dev`]));
const now = await inventory(account);

if (command === 'verify') {
  const before = read('before.json');
  if (!before) throw new Error('no snapshot: run deploy first');
  const differences = ['scripts', 'databases'].flatMap((kind) => [...new Set([...Object.keys(before.others[kind]), ...Object.keys(now.others[kind])])].filter((id) => before.others[kind][id] !== now.others[kind][id]).map((id) => `${kind}:${id}`));
  console.log(JSON.stringify({ otherWorkers: Object.keys(now.others.scripts).length, otherDatabases: Object.keys(now.others.databases).length, differences }));
  process.exit(differences.length ? 1 : 0);
}
console.log(JSON.stringify({ otherWorkers: Object.keys(now.others.scripts).length, otherDatabases: Object.keys(now.others.databases).length, existingInMusicReview: [...now.ourScripts, ...(now.ourDatabase ? [DATABASE] : [])], willUse: { ...NAMES, database: DATABASE }, urls: { player: url.player, admin: url.admin } }, null, 2));

if (command === 'deploy') {
  const mine = read('state.json');
  if ((now.ourScripts.length || now.ourDatabase) && !mine && !process.argv.includes('--adopt')) throw new Error('inmusic-review resources already exist but were not created from this folder. Check them, then rerun with --adopt.');
  if (!read('before.json')) save('before.json', now);
  const state = mine || { adminKey: randomBytes(32).toString('base64url'), reviewKey: randomBytes(16).toString('base64url') };
  save('state.json', state);

  if (!now.ourDatabase) wrangler(account, 'd1', 'create', DATABASE, '--location', 'weur');
  const database = (await databases(account)).find((d) => d.name === DATABASE);
  const d1 = [{ binding: 'DB', database_name: DATABASE, database_id: database.uuid, migrations_dir: path.join(here, 'db/migrations') }];
  const configs = {
    api: { workers_dev: false, d1_databases: d1, vars: { ALLOWED_ORIGINS: url.player } },
    player: { workers_dev: true, services: [{ binding: 'API', service: NAMES.api }], vars: { MEDIA_URL } },
    admin: { workers_dev: true, d1_databases: d1, vars: { ENVIRONMENT: 'review', PLAYER_URL: `${url.player}/`, MEDIA_URL } },
  };
  const secrets = { player: { REVIEW_KEY_HASH: hash(state.reviewKey) }, admin: { ADMIN_KEY_HASH: hash(state.adminKey) } };
  for (const [name, config] of Object.entries(configs)) {
    save(`${name}.js`, await bundleWorker(name));
    // observability off: Cloudflare's request logs would hold addresses the system promises not to keep.
    save(`${name}.json`, { name: NAMES[name], main: `${name}.js`, no_bundle: true, compatibility_date: '2026-12-01', preview_urls: false, observability: { enabled: false }, ...config });
  }
  wrangler(account, 'd1', 'migrations', 'apply', DATABASE, '--remote', '-c', file('api.json'));
  const { songs } = JSON.parse(fs.readFileSync(path.join(here, 'player/catalog.json'), 'utf8'));
  save('seed.sql', songs.map((s, i) => { const row = { ...s, status: 'available', position: i + 1, visible: 1 }; return `INSERT INTO songs (${SONG_COLUMNS.join(',')}) VALUES (${SONG_COLUMNS.map((c) => sql(row[c])).join(',')}) ON CONFLICT(id) DO NOTHING;`; }).join('\n'));
  wrangler(account, 'd1', 'execute', DATABASE, '--remote', '-y', '-c', file('api.json'), '--file', file('seed.sql'));
  for (const name of ['api', 'player', 'admin']) {
    const extra = [];
    if (secrets[name]) { save(`${name}.secrets.json`, secrets[name]); extra.push('--secrets-file', file(`${name}.secrets.json`)); }
    wrangler(account, 'deploy', '-c', file(`${name}.json`), ...extra);
  }
  console.log(`deployed\n  player ${url.player}\n  admin  ${url.admin}\n  keys   ${file('state.json')}`);
}

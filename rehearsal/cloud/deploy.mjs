// node cloud/deploy.mjs [--adopt] [--new-password]
// Creates or updates one Worker and one small database (the singers' song order), both named inmusic-rehearsal, on the existing free Cloudflare account, and proves nothing else changed.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname, NAME = 'inmusic-rehearsal', stateFile = path.join(here, '../private/cloud.json');
const token = process.env.CLOUDFLARE_API_TOKEN || 'placeholder';
const cf = async (route) => {
  const body = await (await fetch(`https://api.cloudflare.com/client/v4${route}`, { headers: { authorization: `Bearer ${token}` } })).json();
  if (!body.success) throw new Error(`${route}: ${JSON.stringify(body.errors)}`);
  return body.result;
};
const accounts = await cf('/accounts'), account = process.env.CLOUDFLARE_ACCOUNT_ID || (accounts.length === 1 && accounts[0].id);
if (!account) throw new Error('Several accounts are visible; set CLOUDFLARE_ACCOUNT_ID');
const databases = () => cf(`/accounts/${account}/d1/database?per_page=100`);
const scripts = () => cf(`/accounts/${account}/workers/scripts`);
const otherDb = (list) => JSON.stringify(list.filter((d) => d.name !== NAME).map((d) => [d.uuid, d.name]).sort());
const others = (list) => JSON.stringify(list.filter((s) => s.id !== NAME).map((s) => [s.id, s.etag, s.modified_on]).sort());

const before = await scripts(), beforeDb = await databases(), mine = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : null;
if ((before.some((s) => s.id === NAME) || beforeDb.some((d) => d.name === NAME)) && !mine && !process.argv.includes('--adopt')) throw new Error(`${NAME} already exists but was not deployed from this folder. Check it, then rerun with --adopt (this sets a new password).`);
const wrangler = (...args) => execFileSync('npx', ['--yes', 'wrangler@4.177.0', ...args], { stdio: 'inherit', env: { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes
const state = mine && !process.argv.includes('--new-password') ? mine
  : { password: Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ABC[randomInt(ABC.length)]).join('')).join('-'), sessionSecret: randomBytes(32).toString('hex') };
fs.writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
const singerId = JSON.parse(fs.readFileSync(path.join(here, '../private/library.json'), 'utf8')).singerId;
const secrets = `${stateFile}.secrets`, config = path.join(here, '../dist/cloud/wrangler.json');
fs.writeFileSync(secrets, JSON.stringify({ SINGERS: JSON.stringify({ [createHash('sha256').update(state.password.replaceAll('-', '')).digest('hex')]: singerId }), SESSION_SECRET: state.sessionSecret }), { mode: 0o600 });
try {
  if (!beforeDb.some((d) => d.name === NAME)) wrangler('d1', 'create', NAME, '--location', 'weur');
  const base = JSON.parse(fs.readFileSync(path.join(here, 'wrangler.json'), 'utf8')), database_id = (await databases()).find((d) => d.name === NAME).uuid;
  fs.writeFileSync(config, JSON.stringify({ ...base, main: path.join(here, 'worker.js'), assets: { ...base.assets, directory: './files' }, d1_databases: [{ binding: 'DB', database_name: NAME, database_id }] }));
  wrangler('d1', 'execute', NAME, '--remote', '-y', '-c', config, '--command', 'CREATE TABLE IF NOT EXISTS song_order (singer TEXT PRIMARY KEY, songs TEXT NOT NULL)');
  wrangler('deploy', '-c', config, '--secrets-file', secrets);
} finally { fs.rmSync(secrets, { force: true }); }
const { subdomain } = await cf(`/accounts/${account}/workers/subdomain`);
console.log(`https://${NAME}.${subdomain}.workers.dev\nother Workers unchanged: ${others(before) === others(await scripts())}; other databases unchanged: ${otherDb(beforeDb) === otherDb(await databases())}`);

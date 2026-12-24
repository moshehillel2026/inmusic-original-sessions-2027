// API rules that a browser scenario cannot reach. Run: npm run test:api
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startEnvironment } from '../scripts/environment.mjs';

const UA = 'Mozilla/5.0 (Linux; Android 14; SM-A165F) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const id = () => crypto.randomUUID();
let env, cookie;

async function admin(path, method = 'GET', body, headers = {}) {
  const r = await fetch(`${env.url.admin}/api/${path}`, { method, redirect: 'manual', headers: { cookie, origin: env.url.admin, ...headers }, body: body && JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, text, body: r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
}
async function pub(path, body, headers = {}) {
  const r = await fetch(env.url.api + path, { method: body ? 'POST' : 'GET', headers: { origin: env.url.player, 'user-agent': UA, ...headers }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json(), headers: r.headers };
}
const person = (over = {}) => ({ name: 'נמען בדיקה', company: '', type: 'singer', phone: '', email: '', notes: '', status: 'not_sent', ...over });
async function newLink(over = {}, who = {}) {
  const r = (await admin('recipients', 'POST', person(who))).body;
  const l = await admin('links', 'POST', { recipient_id: r.id, campaign: 'קמפיין', channel: 'email', ...over });
  assert.equal(l.status, 201, l.text);
  return { recipient: r, link: l.body };
}
const visit = (token, over = {}) => ({ consent: true, sid: id(), vid: id(), token, device: 'mobile', ...over });
const play = (sid, over = {}) => ({ sid, pid: id(), song: 'matana', seq: 1, duration: 200, listened: 3, covered: 3, position: 3, reason: 'playing', ...over });
/** Moves a visit into the past so that longer listening is plausible. */
const age = (sid, seconds) => env.db.prepare('UPDATE sessions SET started_at = started_at - ? WHERE id = ?').bind(seconds * 1000, sid).run();

before(async () => {
  env = await startEnvironment({ ports: { player: 8840, api: 8841, admin: 8842 } });
  const r = await fetch(`${env.url.admin}/api/login`, { method: 'POST', headers: { origin: env.url.admin }, body: JSON.stringify({ key: env.adminKey }) });
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', '__Host-']) assert.ok(set.includes(flag), flag);
  cookie = set.split(';')[0];
});
after(() => env.stop());

test('public answers expose no recipient data', async () => {
  const { link } = await newLink({ message: 'שלום', songs: ['hasod', 'matana'], first_song: 'matana' }, { name: 'שם סודי', phone: '0500000000', notes: 'הערה סודית' });
  const r = await pub(`/v1/link/${link.token}`);
  assert.deepEqual(Object.keys(r.body).sort(), ['message', 'songs', 'state']);
  assert.deepEqual(r.body.songs.map((s) => s.id), ['matana', 'hasod']);
  assert.ok(!/סודי|0500000000|קמפיין/.test(JSON.stringify(r.body)));
  assert.ok(!link.token.includes(link.recipient_id));
  assert.ok(!('status' in r.body.songs[0]));
});

test('revoked, expired and unknown links are closed for reading and measuring', async () => {
  const { link } = await newLink();
  await admin(`links/${link.id}/revoke`, 'POST');
  assert.equal((await pub(`/v1/link/${link.token}`)).status, 410);
  assert.equal((await pub('/v1/session', visit(link.token))).status, 410);
  await admin(`links/${link.id}/restore`, 'POST');
  assert.equal((await pub(`/v1/link/${link.token}`)).status, 200);
  await admin(`links/${link.id}`, 'PUT', { expires_at: Date.now() - 1000 });
  assert.equal((await pub(`/v1/link/${link.token}`)).body.state, 'expired');
  assert.equal((await pub('/v1/link/AAAAAAAAAAAAAAAAAAAAAA')).status, 404);
});

test('no consent, a bot, or a foreign origin records nothing', async () => {
  const count = async () => (await env.db.prepare('SELECT COUNT(*) AS n FROM sessions').first()).n;
  const { link } = await newLink();
  const start = await count();
  assert.equal((await pub('/v1/session', visit(link.token, { consent: undefined }))).status, 403);
  assert.equal((await pub('/v1/session', visit(link.token), { 'user-agent': 'WhatsApp/2.24 A' })).status, 202);
  assert.equal((await pub('/v1/session', visit(link.token), { 'user-agent': 'facebookexternalhit/1.1' })).status, 202);
  assert.equal((await pub('/v1/session', visit(link.token), { origin: 'https://evil.example' })).status, 403);
  await pub(`/v1/link/${link.token}`);
  assert.equal(await count(), start);
});

test('repeated and out-of-order reports never inflate numbers', async () => {
  const { link, recipient } = await newLink();
  const v = visit(link.token);
  await Promise.all([pub('/v1/session', v), pub('/v1/session', v)]);
  await pub('/v1/session', v);
  await age(v.sid, 100);
  const p = play(v.sid, { listened: 40, covered: 40, position: 40 });
  await Promise.all([pub('/v1/play', p), pub('/v1/play', p), pub('/v1/play', p)]);
  await pub('/v1/play', { ...p, listened: 15, covered: 15, position: 15 });
  const { totals } = (await admin(`stats?recipient=${recipient.id}`)).body;
  assert.equal(totals.visits, 1); assert.equal(totals.plays, 1); assert.equal(totals.listens, 1); assert.equal(totals.seconds, 40);
});

test('claimed listening is limited to elapsed time, and bad values are refused', async () => {
  const v = visit(null);
  await pub('/v1/session', v);
  await pub('/v1/play', play(v.sid, { listened: 5000, covered: 200 }));
  const row = await env.db.prepare('SELECT * FROM plays WHERE session_id = ?').bind(v.sid).first();
  assert.ok(row.listened < 10 && row.covered < 12, JSON.stringify(row));
  for (const over of [{ song: 'nope' }, { listened: -1 }, { duration: 0 }, { seq: 'x' }, { reason: 'zzz' }, { sid: id() }]) assert.ok((await pub('/v1/play', play(v.sid, over))).status >= 400, JSON.stringify(over));
});

test('automatic status moves forward only and never overrides a manual one', async () => {
  const status = async (r) => (await admin(`recipients/${r.id}`)).body.recipient.status;
  const { link, recipient } = await newLink({ sent_on: '2026-12-24' });
  assert.equal(await status(recipient), 'sent');
  const v = visit(link.token);
  await pub('/v1/session', v); assert.equal(await status(recipient), 'visited');
  await pub('/v1/play', play(v.sid)); assert.equal(await status(recipient), 'visited', '3 seconds is not a listen');
  await age(v.sid, 60);
  await pub('/v1/play', play(v.sid, { listened: 12, covered: 12 })); assert.equal(await status(recipient), 'listened');
  await admin(`recipients/${recipient.id}`, 'PUT', { status: 'negotiating' });
  const again = visit(link.token);
  await pub('/v1/session', again); assert.equal(await status(recipient), 'negotiating');
});

test('listener and administrator can delete collected data', async () => {
  const { link, recipient } = await newLink({ sent_on: '2026-12-24' });
  const one = visit(link.token), two = visit(link.token);
  for (const v of [one, two]) { await pub('/v1/session', v); await pub('/v1/play', play(v.sid)); }
  await pub('/v1/forget', { vid: one.vid });
  let card = (await admin(`recipients/${recipient.id}`)).body;
  assert.equal(card.sessions.length, 1); assert.equal(card.recipient.status, 'visited');
  await admin(`recipients/${recipient.id}/analytics`, 'DELETE');
  card = (await admin(`recipients/${recipient.id}`)).body;
  assert.equal(card.sessions.length, 0); assert.equal(card.recipient.status, 'sent');
  await admin(`recipients/${recipient.id}`, 'DELETE');
  assert.equal((await pub(`/v1/link/${link.token}`)).status, 404);
  const orphans = await env.db.prepare('SELECT COUNT(*) AS n FROM plays WHERE session_id NOT IN (SELECT id FROM sessions)').first();
  assert.equal(orphans.n, 0);
});

test('CSV is safe to open and matches its header', async () => {
  await admin('recipients', 'POST', person({ name: '=HYPERLINK("http://x")', notes: 'שורה, עם "מרכאות"\nושורה' }));
  const { text } = await admin('export/recipients');
  assert.ok(text.includes(`"'=HYPERLINK(""http://x"")"`), text);
  assert.ok(text.includes('"שורה, עם ""מרכאות""\nושורה"'));
  const plays = (await admin('export/plays')).text.split('\r\n');
  assert.ok(plays.length > 1); assert.ok(plays.every((line) => line.split(',').length === 15));
});

test('every admin route and page needs a login; writes need the right origin', async () => {
  const saved = cookie;
  cookie = '';
  for (const [path, method] of [['me'], ['stats'], ['recipients'], ['links'], ['songs'], ['catalog'], ['export/plays'], ['export/recipients'], ['recipients', 'POST'], ['purge', 'POST'], ['song-order', 'POST'], ['recipients/x', 'DELETE']]) {
    assert.equal((await admin(path, method, method === 'POST' ? {} : undefined)).status, 401, path);
  }
  for (const page of ['/', '/index.html', '/app.js', '/view-recipients.js', '//app.js', '/%61pp.js']) {
    const r = await fetch(env.url.admin + page, { redirect: 'manual' });
    assert.ok([302, 404].includes(r.status), `${page} ${r.status}`);
  }
  cookie = '__Host-inmusic-admin=forged-token-value';
  assert.equal((await admin('stats')).status, 401);
  cookie = saved;
  assert.equal((await admin('purge', 'POST', { days: 0 }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(`${env.url.api}/api/recipients`)).status, 404, 'public API has no admin routes');
});

test('login is throttled for wrong keys without locking the owner out', async () => {
  const tryKey = (key) => fetch(`${env.url.admin}/api/login`, { method: 'POST', headers: { origin: env.url.admin }, body: JSON.stringify({ key }) }).then((r) => r.status);
  const results = [];
  for (let i = 0; i < 12; i += 1) results.push(await tryKey(`wrong-${i}`));
  assert.equal(results[0], 401); assert.equal(results.at(-1), 429);
  assert.equal(await tryKey(env.adminKey), 200);
});

test('catalog: validation, order, hiding, and hidden songs inside a personal link', async () => {
  const song = { id: 'new-song', title: 'חדש', src: 'media/a b.mp4', cover: 'https://example.com/a.jpg', status: 'available', visible: false };
  for (const src of ['javascript:alert(1)', '//evil.example/x', '../secret', 'http://x/y', 'media/../../x']) assert.equal((await admin('songs', 'POST', { ...song, src })).status, 400, src);
  assert.equal((await admin('songs', 'POST', song)).status, 201);
  assert.equal((await admin('songs', 'POST', song)).status, 409);
  const ids = async () => (await pub('/v1/catalog')).body.songs.map((s) => s.id);
  assert.ok(!(await ids()).includes('new-song'));
  const { link } = await newLink({ songs: ['new-song'] });
  assert.deepEqual((await pub(`/v1/link/${link.token}`)).body.songs.map((s) => s.id), ['new-song']);
  await admin('songs/new-song', 'PUT', { visible: true });
  const all = (await admin('songs')).body.map((s) => s.id);
  assert.equal((await admin('song-order', 'POST', { ids: all.slice(1) })).status, 400);
  await admin('song-order', 'POST', { ids: ['new-song', ...all.filter((x) => x !== 'new-song')] });
  assert.equal((await ids())[0], 'new-song');
  assert.equal(JSON.parse((await admin('catalog')).text).songs.length, 7);
});

test('no column can hold an address or browser fingerprint', async () => {
  const { results } = await env.db.prepare("SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'").all();
  assert.ok(results.length > 40);
  assert.deepEqual(results.filter((r) => /^(ip|.*_ip|address|.*agent.*|.*fingerprint.*|referr?er)$/i.test(r.c)), []);
});

test('review data survives a restart', async () => {
  const persist = fs.mkdtempSync(path.join(os.tmpdir(), 'inmusic-data-'));
  const ports = { player: 8843, api: 8844, admin: 8845 };
  let run = await startEnvironment({ ports, persist });
  await run.db.prepare("INSERT INTO recipients (id, name, created_at, updated_at) VALUES ('x', 'נשמר', 1, 1)").run();
  await run.stop();
  run = await startEnvironment({ ports, persist });
  assert.equal((await run.db.prepare("SELECT name FROM recipients WHERE id = 'x'").first())?.name, 'נשמר');
  assert.equal((await run.db.prepare('SELECT COUNT(*) AS n FROM songs').first()).n, 6, 'songs are seeded once');
  await run.stop();
  fs.rmSync(persist, { recursive: true });
});

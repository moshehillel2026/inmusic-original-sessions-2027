// Security, privacy, storage and listening checks against the cloud review, over the network only.
//   node tests/cloud.mjs --local   the same bundles on this machine
//   node tests/cloud.mjs           the deployed review (addresses and keys from .local/cloud/state.json, or the environment)
// `--full-song` plays one production song to its end. Creates test recipients only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const LOCAL = process.argv.includes('--local'), FULL = process.argv.includes('--full-song');
const here = path.resolve(import.meta.dirname, '..');
let target;
if (LOCAL) target = await (await import('../scripts/environment.mjs')).startCloudReplica({ ports: { player: 8870, admin: 8871, media: 8872 } });
else {
  const state = JSON.parse(fs.readFileSync(path.join(here, '.local/cloud/state.json'), 'utf8'));
  target = { url: { player: process.env.REVIEW_PLAYER_URL, admin: process.env.REVIEW_ADMIN_URL }, keys: { admin: state.adminKey, review: state.reviewKey }, stop() {} };
}
const { url, keys } = target;
const stamp = new Date().toISOString().slice(0, 16);
const mobile = { userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A165F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36', viewport: { width: 412, height: 892 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' };
const desktop = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36', viewport: { width: 1440, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' };
const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled', '--autoplay-policy=no-user-gesture-required'], ...(!LOCAL && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}) });
const results = [];
async function check(name, run) { try { results.push({ name, ok: true, evidence: await run() }); } catch (e) { results.push({ name, ok: false, error: e.message }); } }
const get = (u, options) => fetch(u, { redirect: 'manual', ...options });
const position = (page) => page.$eval('#media', (m) => m.currentTime);
const heard = (page, s, timeout = 60_000) => page.waitForFunction((x) => document.getElementById('media').currentTime >= x, s, { timeout });
async function listener(device, link) {
  const context = await browser.newContext(device);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(link);
  await page.fill('[name=key]', keys.review); await page.click('button');
  await page.waitForSelector('.track');
  return { context, page };
}

await check('הנגן וה-API סגורים ללא מפתח', async () => {
  const codes = {};
  for (const p of ['/', '/index.html', '/player.js', '/catalog.json', '/v1/catalog', '/v1/link/AAAAAAAAAAAAAAAAAAAAAA', '/media/matana.mp4']) {
    const r = await get(url.player + p); const body = await r.text(); codes[p] = r.status;
    assert.ok(!/גור אריה|"songs"/.test(body), p);
  }
  assert.ok(Object.values(codes).every((c) => c === 401), JSON.stringify(codes));
  assert.equal((await get(`${url.player}/v1/session`, { method: 'POST', headers: { origin: url.player }, body: '{}' })).status, 401);
  assert.equal((await get(url.player, { headers: { cookie: '__Host-inmusic-review=forged' } })).status, 401);
  return codes;
});
await check('ללא אינדוקס', async () => {
  for (const base of [url.player, url.admin]) assert.match((await get(base)).headers.get('x-robots-tag'), /noindex/);
  assert.match(await (await get(`${url.player}/robots.txt`)).text(), /Disallow: \//);
  return 'X-Robots-Tag בשני האתרים, robots.txt חוסם';
});
await check('מרכז הניהול סגור ללא כניסה', async () => {
  const codes = {};
  for (const p of ['/', '/app.js', '/api/me', '/api/recipients', '/api/stats', '/api/export/recipients', '/api/catalog']) codes[p] = (await get(url.admin + p)).status;
  assert.ok(Object.entries(codes).every(([p, c]) => c === (p.startsWith('/api') ? 401 : 302)), JSON.stringify(codes));
  assert.equal((await get(`${url.admin}/api/login`, { method: 'POST', headers: { origin: url.admin }, body: JSON.stringify({ key: 'wrong' }) })).status, 401);
  assert.equal((await get(`${url.admin}/api/login`, { method: 'POST', headers: { origin: 'https://evil.example' }, body: JSON.stringify({ key: keys.admin }) })).status, 403);
  assert.equal((await get(`${url.admin}/api/login`, { method: 'POST', headers: { origin: url.admin }, body: JSON.stringify({ key: keys.review }) })).status, 401, 'review key must not open the admin centre');
  return codes;
});

const adminContext = await browser.newContext(desktop);
const admin = await adminContext.newPage();
const imageErrors = [];
admin.on('requestfailed', (r) => { if (r.resourceType() === 'image') imageErrors.push(r.url()); });
await admin.goto(url.admin); await admin.fill('#key', keys.admin); await admin.click('button[type=submit]'); await admin.waitForSelector('.kpis');
const api = (p, method = 'GET', body) => admin.evaluate(async ([x, m, b]) => { const r = await fetch(`/api/${x}`, { method: m, body: b && JSON.stringify(b) }); return r.headers.get('content-type').includes('json') ? r.json() : r.text(); }, [p, method, body]);
const make = async (letter, link = {}) => {
  const r = await api('recipients', 'POST', { name: `בדיקת ענן ${letter} ${stamp}`, type: 'other', status: 'not_sent' });
  const l = await api('links', 'POST', { recipient_id: r.id, campaign: `בדיקת ענן ${letter}`, channel: 'other', ...link });
  assert.ok(l.token, JSON.stringify(l));
  return { id: r.id, link: l, url: `${url.player}/?p=${l.token}` };
};
const [a, b, c] = [await make('א׳', { first_song: 'matana', message: 'הודעת בדיקה' }), await make('ב׳', { songs: ['ad-shetehi', 'hasod'] }), await make('ג׳')];
const sessions = async (x) => (await api(`recipients/${x.id}`)).sessions;

await check('קטלוג ותמונות במרכז הניהול', async () => {
  await admin.goto(`${url.admin}/#catalog`); await admin.waitForSelector('.song');
  await admin.waitForFunction(() => [...document.querySelectorAll('.song img')].slice(0, 3).every((i) => i.complete && i.naturalWidth), null, { timeout: 30_000 });
  assert.deepEqual(imageErrors, []);
  return { songs: await admin.$$eval('.song', (s) => s.length) };
});

const measured = {};
const runs = {
  async mobile() {
    const { context, page } = await listener(mobile, a.url);
    assert.equal(await page.textContent('#current-title'), 'המתנה שלי'); assert.equal(await page.textContent('#greeting-text'), 'הודעת בדיקה');
    await page.click('#notice-privacy'); await page.click('#consent-yes'); await page.click('#play'); await heard(page, 14); await page.click('#play');
    measured.matana = await position(page);
    await page.click('[data-id=yesh-regaim]'); await heard(page, 11); await page.click('#play');
    measured.yesh = await position(page);
    await page.waitForTimeout(1500); await page.reload(); await page.waitForTimeout(1500);
    measured.state = await context.storageState(); await context.close();
  },
  async desktop() {
    const { context, page } = await listener(desktop, b.url);
    assert.equal(await page.$$eval('.track', (t) => t.length), 2);
    await page.click('#notice-privacy'); await page.click('#consent-yes'); await page.uncheck('#continuous'); await page.click('#play');
    if (FULL) { await page.waitForFunction(() => document.getElementById('media').ended, null, { timeout: 260_000 }); measured.full = await page.$eval('#media', (m) => m.duration); } else { await heard(page, 12); await page.click('#play'); measured.full = await position(page); }
    await page.waitForTimeout(1500); await context.close();
  },
  async refuses() {
    const { context, page } = await listener(desktop, c.url);
    const sent = []; page.on('request', (r) => { if (r.method() === 'POST') sent.push(r.url()); });
    await page.click('#notice-privacy'); await page.click('#consent-no'); await page.click('#play'); await heard(page, 11);
    measured.sent = sent; await context.close();
  },
};
const failures = (await Promise.allSettled(Object.values(runs).map((r) => r()))).filter((r) => r.status === 'rejected').map((r) => r.reason.message);
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 1.5, `${label}: ${actual} במקום ${expected}`);

await check('האזנה בזמן אמת נרשמת במדויק', async () => {
  assert.deepEqual(failures, []);
  const [visit] = (await sessions(a)).filter((s) => s.plays.length), [other] = await sessions(b);
  assert.deepEqual(visit.plays.map((p) => p.song_id), ['matana', 'yesh-regaim']); assert.equal(visit.device, 'mobile'); assert.equal(other.device, 'desktop');
  close(visit.plays[0].listened, measured.matana, 'matana'); close(visit.plays[1].listened, measured.yesh, 'yesh-regaim'); close(other.plays[0].listened, measured.full, 'ad-shetehi');
  if (FULL) assert.equal(other.plays[0].reason, 'ended');
  assert.equal((await sessions(a)).length, 1, 'refresh is not a visit');
  return { played: [measured.matana, measured.yesh, measured.full], recorded: [...visit.plays, other.plays[0]].map((p) => p.listened), fullSong: FULL };
});
await check('סירוב: מוזיקה ללא רישום', async () => { assert.deepEqual(measured.sent, []); assert.equal((await sessions(c)).length, 0); return { postRequests: 0, visits: 0 }; });
await check('סגירת ההודעה אינה הסכמה, וההודעה אינה חוזרת', async () => {
  const d = await make('ד׳');
  const { context, page } = await listener(mobile, d.url);
  const sent = []; page.on('request', (r) => { if (r.method() === 'POST') sent.push(r.url()); });
  await page.click('#play'); await heard(page, 1); // the notice never blocks the player
  assert.ok(await page.isVisible('#notice')); assert.ok(!(await page.isVisible('#consent')));
  await page.click('#notice-ok'); assert.ok(!(await page.isVisible('#notice')));
  assert.equal(await page.$eval('#media', (m) => m.paused), false);
  await page.click('[data-id=yesh-regaim]'); await heard(page, 2); assert.ok(!(await page.isVisible('#notice')));
  await page.reload(); await page.waitForSelector('.track'); await page.waitForTimeout(500);
  assert.ok(!(await page.isVisible('#notice')));
  assert.equal(await page.evaluate(() => localStorage.getItem('inmusic-consent')), null);
  assert.deepEqual(sent, []); assert.equal((await sessions(d)).length, 0);
  await page.click('#privacy-open'); await page.click('#consent-yes'); await page.click('#play'); await heard(page, 3); await page.click('#play');
  await page.waitForTimeout(1200); const after = await sessions(d); assert.equal(after.length, 1); assert.equal(after[0].plays.length, 1);
  await context.close();
  return { postsBeforeConsent: 0, visitsAfterExplicitConsent: 1 };
});
await check('לוח הבקרה תואם ל-CSV ולכרטיסים', async () => {
  const s = await api(`stats?recipient=${a.id}`); const csv = await api(`export/plays?recipient=${a.id}`);
  assert.equal(s.totals.visits, 1); assert.equal(s.totals.listens, 2); assert.equal(csv.trim().split('\r\n').length, 3);
  close(s.totals.seconds, measured.matana + measured.yesh, 'total');
  return s.totals;
});
await check('שירים חדשים מופיעים בנגן ללא פריסה', async () => {
  const id = `cloud-test-${Date.now()}`;
  const song = await api('songs', 'POST', { id, title: 'יצירת בדיקה בענן', src: 'media/matana.mp4', cover: 'covers/matana.jpg', status: 'available', visible: true });
  assert.equal(song.id, id, JSON.stringify(song));
  const { context, page } = await listener(mobile, url.player);
  await page.click(`[data-id=${id}]`); await heard(page, 2); await context.close();
  await api(`songs/${id}`, 'PUT', { visible: false });
  return { played: true, hiddenAfterTest: true };
});
await check('ביטול קישור ומחיקה על ידי המאזין', async () => {
  const context = await browser.newContext({ ...mobile, storageState: measured.state }); const page = await context.newPage();
  // A slow visit report must not survive a deletion requested right after opening the page.
  await page.route('**/v1/session', async (route) => { await new Promise((done) => setTimeout(done, 1500)); await route.continue(); });
  await page.goto(a.url); await page.click('#privacy-open'); await page.click('#consent-delete');
  await page.waitForFunction(() => document.getElementById('consent-status').textContent.includes('נמחקו')); await page.waitForTimeout(2000); assert.equal((await sessions(a)).length, 0);
  await api(`links/${a.link.id}/revoke`, 'POST'); await page.reload(); await page.waitForSelector('#inactive:not([hidden])'); await context.close();
  return { sessions: 0, revoked: true };
});
await check('יציאה מבטלת את הכניסה בשרת', async () => {
  const cookies = (await adminContext.cookies()).map((k) => `${k.name}=${k.value}`).join('; ');
  assert.equal((await get(`${url.admin}/api/me`, { headers: { cookie: cookies } })).status, 200);
  await api('logout', 'POST');
  assert.equal((await get(`${url.admin}/api/me`, { headers: { cookie: cookies } })).status, 401);
  return 'העוגייה הישנה נדחתה';
});

await browser.close(); await target.stop();
const passed = results.filter((r) => r.ok).length;
fs.writeFileSync(path.join(here, `docs/evidence/cloud${LOCAL ? '-replica' : ''}.json`), JSON.stringify({ ranAt: new Date().toISOString(), target: LOCAL ? 'local replica' : 'cloudflare', passed, total: results.length, results }, null, 2) + '\n');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : `\n     ${r.error}`}`);
process.exit(passed === results.length ? 0 : 1);

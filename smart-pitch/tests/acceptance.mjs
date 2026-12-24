// The 12 acceptance checks, in real browsers playing the real songs. Run: npm run test:acceptance
// Needs Playwright and ffmpeg on the machine. Writes evidence to docs/evidence and docs/screenshots.
// `--full-song` also plays one production song from start to end in real time (about 3.5 minutes).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { startEnvironment } from '../scripts/environment.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const FULL = process.argv.includes('--full-song');
const docs = path.resolve(import.meta.dirname, '../docs');
const shots = path.join(docs, 'screenshots');
fs.mkdirSync(shots, { recursive: true });
fs.mkdirSync(path.join(docs, 'evidence'), { recursive: true });

// A short generated clip stands in for "a new work", and makes a complete real-time listen practical.
const extraFiles = fs.mkdtempSync(path.join(os.tmpdir(), 'inmusic-'));
fs.mkdirSync(path.join(extraFiles, 'media'));
const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
ff('-f', 'lavfi', '-i', 'color=c=0x141c33:s=640x360:d=24', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(extraFiles, 'media/test-song.mp4'));
fs.writeFileSync(path.join(extraFiles, 'media/test-song.vtt'), 'WEBVTT\n\n00:00.000 --> 00:20.000\nכתובית בדיקה\n');

const env = await startEnvironment({ ports: { player: 8850, api: 8851, admin: 8852 }, extraFiles });
const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled', '--autoplay-policy=no-user-gesture-required'] });
const UA = {
  mobile: 'Mozilla/5.0 (Linux; Android 14; SM-A165F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
  desktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
};
const DEVICE = {
  mobile: { userAgent: UA.mobile, viewport: { width: 412, height: 892 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' },
  desktop: { userAgent: UA.desktop, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' },
};
const results = [];
const problems = [];
async function check(number, name, run) {
  try { results.push({ number, name, ok: true, evidence: await run() }); } catch (error) { results.push({ number, name, ok: false, error: error.message }); }
}
const newContext = (device) => browser.newContext(DEVICE[device]);
async function openPage(context, url) {
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${url}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_CONNECTION_REFUSED|status of (401|404|410)/.test(m.text())) problems.push(`${url}: ${m.text()}`); });
  await page.goto(url);
  return page;
}
const near = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} במקום ${expected}`);
const position = (page) => page.$eval('#media', (m) => m.currentTime);
/** Waits until the song really reached `seconds`. */
const heard = (page, seconds, timeout = 60_000) => page.waitForFunction((s) => document.getElementById('media').currentTime >= s, seconds, { timeout });
const api = (page, p) => page.evaluate(async (x) => (await fetch(`/api/${x}`)).json(), p);

// ---------- Administrator signs in and prepares everything through the interface ----------
const adminContext = await newContext('desktop');
await adminContext.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: env.url.admin });
const admin = await openPage(adminContext, env.url.admin);

await check(10, 'חסימת גישה לא מורשית למרכז הניהול', async () => {
  assert.equal(new URL(admin.url()).pathname, '/login.html');
  await admin.screenshot({ type: 'jpeg', quality: 88, path: path.join(shots, 'login-desktop.jpg') });
  const codes = {};
  for (const p of ['/', '/app.js', '/api/recipients', '/api/stats', '/api/export/plays']) codes[p] = (await fetch(env.url.admin + p, { redirect: 'manual' })).status;
  assert.deepEqual(codes, { '/': 302, '/app.js': 302, '/api/recipients': 401, '/api/stats': 401, '/api/export/plays': 401 });
  await admin.fill('#key', 'wrong-key');
  await admin.click('button[type=submit]');
  await admin.waitForFunction(() => document.getElementById('error').textContent);
  assert.equal(await admin.textContent('#error'), 'מפתח הגישה שגוי');
  return { codes, wrongKey: 'נדחה' };
});
await admin.fill('#key', env.adminKey);
await admin.click('button[type=submit]');
await admin.waitForSelector('.kpis');
await admin.evaluate(() => { window.__noReload = true; });

const go = async (hash, selector) => { await admin.evaluate((x) => { location.hash = x; }, hash); await admin.waitForSelector(selector); await admin.waitForFunction(() => !document.querySelector('#view.loading')); };
const dialogDone = () => admin.waitForSelector('#dialog:not([open])', { state: 'attached' });
const submit = async () => { await admin.click('#dialog button[type=submit]'); await dialogDone(); };

await check(11, 'הוספת יצירה חדשה ללא שינוי קוד', async () => {
  await go('catalog', '.song');
  await admin.click('#actions .primary');
  await admin.fill('[name=title]', 'יצירת בדיקה');
  await admin.fill('[name=mood]', 'קליפ בדיקה קצר');
  await admin.fill('[name=id]', 'test-song');
  await admin.fill('[name=src]', 'media/test-song.mp4');
  await admin.fill('[name=cover]', 'covers/hasod.jpg');
  await admin.fill('[name=captions]', 'media/test-song.vtt');
  await admin.fill('[name=seconds]', '0:24');
  await admin.fill('[name=lyrics]', 'מילות בדיקה');
  await submit();
  await admin.waitForFunction(() => document.querySelectorAll('.song').length === 7);
  const context = await newContext('mobile');
  const page = await openPage(context, env.url.player);
  await page.waitForFunction(() => document.querySelectorAll('.track').length === 7);
  await page.click('[data-id=test-song]');
  await heard(page, 1);
  assert.equal(await page.textContent('#song-lyrics'), 'מילות בדיקה');
  assert.equal(await page.$eval('#media', (m) => m.textTracks.length), 1);
  assert.equal(await page.textContent('#count'), '7');
  await context.close();
  return { songsInPlayer: 7, played: 'test-song', captions: true, lyrics: true };
});

const links = {};
await check(1, 'יצירת שלושה נמענים וקישורים שונים', async () => {
  const plan = [
    { key: 'a', name: 'נמען בדיקה א׳', company: 'זמר לבדיקה', type: 'singer', campaign: 'קמפיין א׳: כל הקטלוג', first: 'matana', message: 'שלום, זו הודעת פתיחה לבדיקה.\nהאזנה נעימה!' },
    { key: 'b', name: 'נמען בדיקה ב׳', company: 'אמרגן לבדיקה', type: 'manager', campaign: 'קמפיין ב׳: רשימה מותאמת', songs: ['test-song', 'hasod'], first: 'test-song' },
    { key: 'c', name: 'נמען בדיקה ג׳', company: 'חברת הפקות לבדיקה', type: 'company', campaign: 'קמפיין ג׳: שיר אחד', songs: ['ad-shetehi'] },
  ];
  for (const p of plan) {
    await go('recipients', '#actions .primary');
    await admin.click('#actions .primary');
    await admin.fill('[name=name]', p.name); await admin.fill('[name=company]', p.company); await admin.selectOption('#dialog [name=type]', p.type);
    await submit();
    await admin.waitForFunction((n) => document.getElementById('title').textContent === n, p.name);
    await admin.click('#actions .primary');
    await admin.waitForSelector('[name=campaign]');
    await admin.fill('[name=campaign]', p.campaign);
    if (p.songs) { await admin.selectOption('[name=mode]', 'custom'); for (const s of p.songs) await admin.check(`[name=songs][value=${s}]`); }
    if (p.first) await admin.selectOption('[name=first_song]', p.first);
    if (p.message) await admin.fill('[name=message]', p.message);
    await admin.fill('[name=sent_on]', '2026-12-24');
    if (p.key === 'a') await admin.locator('#dialog form').screenshot({ type: 'jpeg', quality: 88, path: path.join(shots, 'link-form-desktop.jpg') });
    await submit();
    await admin.waitForSelector('.linkbox');
    links[p.key] = await admin.evaluate(() => navigator.clipboard.readText());
    assert.equal(links[p.key], await admin.textContent('.linkbox'));
  }
  const urls = Object.values(links);
  assert.equal(new Set(urls).size, 3);
  for (const u of urls) assert.match(u, /^http:\/\/localhost:8850\/\?p=[\w-]{22}$/);
  return { recipients: 3, links: urls.map((u) => u.replace(/p=(.{4}).+/, 'p=$1…')) };
});

// ---------- Listeners, all at the same time ----------
const truth = {};
const listeners = {
  /** Mobile: partial listen, then two song changes. */
  async a() {
    const context = await newContext('mobile');
    const page = await openPage(context, links.a);
    await page.waitForSelector('#notice:not([hidden])');
    await page.screenshot({ type: 'jpeg', quality: 88, path: path.join(shots, 'player-consent-mobile.jpg') });
    assert.equal(await page.textContent('#current-title'), 'המתנה שלי');
    assert.ok((await page.textContent('#greeting-text')).startsWith('שלום'));
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(width <= 412, `גלישה לרוחב ${width}`);
    await page.click('#notice-privacy'); await page.click('#consent-yes');
    await page.waitForTimeout(400);
    await page.click('#play');
    await heard(page, 14);
    await page.click('#play');
    const first = await position(page);
    await page.screenshot({ type: 'jpeg', quality: 88, path: path.join(shots, 'player-mobile.jpg'), fullPage: true });
    await page.click('[data-id=gur-aryeh]'); await heard(page, 11);
    const second = await position(page);
    await page.click('[data-id=yesh-regaim]'); await heard(page, 3);
    // Jump ahead and play muted: neither may count.
    await page.$eval('#seek', (s) => { s.value = 500; s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change')); });
    await page.waitForFunction(() => !document.getElementById('media').seeking && document.getElementById('media').currentTime > 100);
    await page.click('#mute'); await page.waitForTimeout(4000);
    await page.click('#play');
    truth.a = { matana: first, gurAryeh: second, yeshRegaimMaxHeard: 6 };
    await page.waitForTimeout(500);
    await page.reload(); await page.waitForTimeout(1500); // a refresh is not a second visit
    truth.aState = await context.storageState();
    await context.close();
  },
  /** Desktop: complete listen, then the same song again. */
  async b() {
    const context = await newContext('desktop');
    const page = await openPage(context, links.b);
    await page.waitForSelector('#notice:not([hidden])');
    assert.equal(await page.$$eval('.track', (t) => t.length), 2);
    assert.equal(await page.textContent('[data-works]'), 'שתי יצירות מקוריות');
    await page.click('#notice-privacy'); await page.click('#consent-yes');
    await page.uncheck('#continuous');
    await page.click('#play');
    await page.waitForFunction(() => document.getElementById('media').ended, null, { timeout: 60_000 });
    await page.click('#play');
    await page.waitForFunction(() => { const m = document.getElementById('media'); return !m.ended && m.currentTime >= 12 && m.currentTime < 20; }, null, { timeout: 40_000 });
    await page.click('#play');
    truth.b = { full: 24, repeat: await position(page) };
    await page.waitForTimeout(400);
    await page.screenshot({ type: 'jpeg', quality: 88, path: path.join(shots, 'player-desktop.jpg') });
    await context.close();
  },
  /** Listener who refuses: music plays, nothing is sent or stored. */
  async c() {
    const context = await newContext('desktop');
    const page = await context.newPage();
    const sent = [];
    page.on('request', (r) => { if (r.url().startsWith(env.url.api) && r.method() === 'POST') sent.push(r.url()); });
    await page.goto(links.c);
    await page.waitForSelector('#notice:not([hidden])');
    await page.click('#play'); await heard(page, 3); // before any choice
    await page.click('#notice-privacy'); await page.click('#consent-no'); await heard(page, 12);
    await page.reload(); await page.waitForSelector('.track');
    truth.c = { sent, bannerAgain: await page.isVisible('#notice'), keys: await page.evaluate(() => Object.keys(localStorage)), played: 12 };
    await context.close();
  },
  /** The same personal link opened by somebody else. */
  async forwarded() {
    const context = await newContext('desktop');
    const page = await openPage(context, links.a);
    await page.click('#notice-privacy'); await page.click('#consent-yes'); await page.click('#play'); await heard(page, 11); await page.click('#play');
    truth.forwarded = await position(page);
    await page.waitForTimeout(400);
    await context.close();
  },
  async preview() {
    for (const agent of ['WhatsApp/2.24.20 A', 'facebookexternalhit/1.1', 'TelegramBot (like TwitterBot)']) {
      await fetch(links.c, { headers: { 'user-agent': agent } });
      await fetch(`${env.url.api}/v1/session`, { method: 'POST', headers: { origin: env.url.player, 'user-agent': agent }, body: JSON.stringify({ consent: true, sid: crypto.randomUUID(), vid: crypto.randomUUID(), token: new URL(links.c).searchParams.get('p'), device: 'mobile' }) });
    }
  },
  /** Optional: one production song, start to end, in real time, without a personal link. */
  async full() {
    if (!FULL) return;
    const context = await newContext('desktop');
    const page = await openPage(context, `${env.url.player}/#ad-shetehi`);
    await page.click('#notice-privacy'); await page.click('#consent-yes'); await page.uncheck('#continuous'); await page.click('#play');
    await page.waitForFunction(() => document.getElementById('media').ended, null, { timeout: 240_000 });
    await page.waitForTimeout(500);
    truth.full = await page.$eval('#media', (m) => m.duration);
    await context.close();
  },
};
const runs = await Promise.allSettled(Object.entries(listeners).map(async ([name, run]) => { try { await run(); } catch (e) { throw new Error(`${name}: ${e.message}`); } }));
for (const r of runs) if (r.status === 'rejected') problems.push(r.reason.message);

// A return visit in the same browser, in a new tab session.
{
  const context = await browser.newContext({ ...DEVICE.mobile, storageState: truth.aState });
  const page = await openPage(context, links.a);
  await page.waitForTimeout(1200);
  truth.bannerOnReturn = await page.isVisible('#notice');
  await context.close();
}

// ---------- Compare what happened with what was recorded ----------
const people = await api(admin, 'recipients');
const card = async (letter) => api(admin, `recipients/${people.find((p) => p.name.endsWith(`${letter}׳`)).id}`);
const [a, b, c] = [await card('א'), await card('ב'), await card('ג')];
const first = a.sessions.find((s) => s.device === 'mobile' && s.plays.length);
const find = (song) => first.plays.find((p) => p.song_id === song);

await check(2, 'האזנה חלקית לשיר', () => {
  const p = find('matana');
  near(p.listened, truth.a.matana, 1, 'זמן האזנה'); near(p.last_pos, truth.a.matana, 1, 'נקודת עצירה');
  assert.ok(p.covered / p.duration < 0.1);
  return { playerPosition: truth.a.matana, recordedSeconds: p.listened, stoppedAt: p.last_pos, completion: p.covered / p.duration };
});
await check(3, 'האזנה מלאה לשיר', async () => {
  const p = b.sessions[0].plays[0];
  assert.equal(p.reason, 'ended'); near(p.listened, truth.b.full, 1, 'זמן האזנה'); assert.ok(p.covered / p.duration >= 0.9);
  const out = { song: 'test-song', duration: p.duration, recordedSeconds: p.listened, completion: Math.min(1, p.covered / p.duration) };
  if (FULL) {
    const row = await env.db.prepare("SELECT p.* FROM plays p JOIN sessions s ON s.id = p.session_id WHERE s.link_id IS NULL AND p.song_id = 'ad-shetehi'").first();
    assert.equal(row.reason, 'ended'); near(row.listened, truth.full, 2, 'שיר מלא'); assert.ok(row.covered / row.duration >= 0.98);
    out.productionSong = { song: 'ad-shetehi', duration: truth.full, recordedSeconds: row.listened, completion: Math.min(1, row.covered / row.duration) };
  }
  return out;
});
await check(4, 'האזנה חוזרת', async () => {
  assert.equal(b.sessions.length, 1); assert.equal(b.sessions[0].plays.length, 2);
  near(b.sessions[0].plays[1].listened, truth.b.repeat, 1, 'האזנה שנייה');
  const { totals } = await api(admin, `stats?recipient=${b.recipient.id}`);
  assert.equal(totals.listens, 2); assert.equal(totals.repeats, 1);
  return { listens: totals.listens, repeats: totals.repeats };
});
await check(5, 'מעבר בין מספר שירים', () => {
  assert.deepEqual(first.plays.map((p) => p.song_id), ['matana', 'gur-aryeh', 'yesh-regaim']);
  assert.equal(find('gur-aryeh').reason, 'switched'); near(find('gur-aryeh').listened, truth.a.gurAryeh, 1.5, 'גור אריה');
  assert.ok(find('yesh-regaim').listened < truth.a.yeshRegaimMaxHeard, `דילוג או השתקה נספרו: ${find('yesh-regaim').listened}`);
  return { order: first.plays.map((p) => p.song_id), skipAndMuteNotCounted: find('yesh-regaim').listened };
});
await check(6, 'מובייל ודסקטופ', () => {
  assert.equal(b.sessions[0].device, 'desktop'); assert.equal(first.device, 'mobile');
  return { mobile: '412x892', desktop: '1440x900', horizontalOverflow: false };
});
await check(7, 'קישור שהועבר לאדם נוסף', async () => {
  const browsers = new Set(a.sessions.map((s) => s.browser));
  assert.equal(browsers.size, 2); assert.equal(a.sessions.length, 3); assert.equal(truth.bannerOnReturn, false);
  await go(`recipients/${a.recipient.id}`, '.visit');
  assert.ok((await admin.textContent('.notice')).includes('ייתכן'));
  return { visits: 3, distinctBrowsers: 2, returnVisitSameBrowser: true, refreshNotCounted: true, wording: await admin.textContent('.notice') };
});
await check(8, 'סירוב לאנליטיקס', () => {
  assert.deepEqual(truth.c.sent, []); assert.equal(c.sessions.length, 0); assert.equal(c.recipient.status, 'sent');
  assert.equal(truth.c.bannerAgain, false); assert.deepEqual(truth.c.keys, ['inmusic-consent']);
  return { postRequests: 0, recordedVisits: 0, playedSeconds: truth.c.played, linkPreviewsIgnored: 3 };
});

await go('overview', '.kpis');
await check(12, 'התאמה בין האירועים ללוח הבקרה', async () => {
  const shown = await admin.$$eval('.kpi', (k) => Object.fromEntries(k.map((x) => [x.querySelector('p').textContent, x.querySelector('strong').textContent])));
  const rows = (await env.db.prepare('SELECT listened FROM plays').all()).results;
  const sessions = (await env.db.prepare('SELECT COUNT(*) AS n FROM sessions').first()).n;
  const expected = { visits: 4 + (FULL ? 1 : 0), listens: 5 + (FULL ? 1 : 0), plays: 6 + (FULL ? 1 : 0) };
  assert.equal(sessions, expected.visits); assert.equal(rows.length, expected.plays);
  assert.equal(shown['ביקורים'], String(expected.visits)); assert.equal(shown['האזנות'], String(expected.listens)); assert.equal(shown['קישורים פעילים'], '3');
  const played = truth.a.matana + truth.a.gurAryeh + truth.b.full + truth.b.repeat + truth.forwarded + (truth.full || 0) + find('yesh-regaim').listened;
  const recorded = rows.reduce((sum, r) => sum + r.listened, 0);
  near(recorded, played, 5, 'זמן האזנה כולל');
  const csv = await admin.evaluate(async () => (await fetch('/api/export/plays')).text());
  assert.equal(csv.trim().split('\r\n').length, expected.plays + 1);
  // Filters must agree with the recipient card.
  await admin.selectOption('.filters [name=recipient]', b.recipient.id);
  await admin.waitForFunction(() => document.querySelectorAll('.kpi strong')[2].textContent === '2');
  await admin.selectOption('.filters [name=recipient]', '');
  await admin.waitForFunction((n) => document.querySelectorAll('.kpi strong')[2].textContent === n, String(expected.listens));
  return { shown, playedSeconds: played, recordedSeconds: recorded, csvRows: expected.plays };
});

// ---------- Screens for review ----------
await admin.evaluate(async ([x, y]) => {
  const put = (id, body) => fetch(`/api/recipients/${id}`, { method: 'PUT', body: JSON.stringify(body) });
  await put(x, { followup_on: '2026-12-20', followup_note: 'לבדוק עניין בשיר ״המתנה שלי״' });
  await put(y, { status: 'negotiating', followup_on: '2099-01-05', followup_note: 'פגישת המשך' });
}, [a.recipient.id, b.recipient.id]);
const mobile = await adminContext.newPage();
await mobile.setViewportSize({ width: 412, height: 892 });
for (const [name, hash, selector] of [['overview', 'overview', '.kpis'], ['recipient', `recipients/${a.recipient.id}`, '.visit'], ['recipients', 'recipients', 'tbody tr'], ['links', 'links', '.linkbox'], ['followup', 'followup', '.item'], ['catalog', 'catalog', '.song'], ['privacy', 'privacy', '.card']]) {
  await go(hash, selector);
  await admin.setViewportSize({ width: 1440, height: 900 }); // grow to the page height, so fixed bars sit at the edge
  await admin.waitForTimeout(350);
  await admin.setViewportSize({ width: 1440, height: await admin.evaluate(() => Math.max(900, document.documentElement.scrollHeight)) });
  await admin.screenshot({ type: 'jpeg', quality: 88, path: path.join(shots, `${name}-desktop.jpg`), fullPage: true });
  await mobile.setViewportSize({ width: 412, height: 892 });
  await mobile.goto(`${env.url.admin}/#${hash}`); await mobile.reload(); await mobile.waitForSelector(selector); await mobile.waitForTimeout(350);
  const width = await mobile.evaluate(() => document.documentElement.scrollWidth);
  if (width > 412) problems.push(`${name}: גלישה לרוחב במובייל ${width}`);
  await mobile.setViewportSize({ width: 412, height: await mobile.evaluate(() => Math.max(892, document.documentElement.scrollHeight)) });
  await mobile.screenshot({ type: 'jpeg', quality: 88, path: path.join(shots, `${name}-mobile.jpg`), fullPage: true });
}
if (!(await admin.evaluate(() => window.__noReload))) problems.push('admin page reloaded unexpectedly');

// Cancelled link, then deletion by the listener, then the outage: these change data, so they run last.
await check('13 (נוסף)', 'ביטול קישור ומחיקת נתונים על ידי המאזין', async () => {
  const context = await browser.newContext({ ...DEVICE.mobile, storageState: truth.aState });
  const page = await openPage(context, links.a);
  await page.click('#privacy-open'); await page.click('#consent-delete');
  await page.waitForFunction(() => document.getElementById('consent-status').textContent.includes('נמחקו'));
  await context.close();
  assert.equal((await card('א')).sessions.length, 1, 'רק הביקור מהדפדפן השני נשאר');
  await go('links', '.linkbox');
  await admin.locator('.item', { hasText: 'קמפיין ג׳' }).getByText('ביטול קישור').click();
  await admin.waitForSelector('.pill.bad');
  const other = await newContext('mobile');
  const closed = await openPage(other, links.c);
  await closed.waitForSelector('#inactive:not([hidden])');
  assert.equal(await closed.$$eval('.track', (t) => t.length), 0);
  await closed.screenshot({ type: 'jpeg', quality: 88, path: path.join(shots, 'player-inactive-mobile.jpg') });
  await other.close();
  return { sessionsAfterDeletion: 1, revokedLink: 'חסום' };
});
await check(9, 'השבתת שירות האנליטיקס', async () => {
  const during = await newContext('desktop');
  const playing = await openPage(during, links.b);
  await playing.click('#notice-privacy'); await playing.click('#consent-yes'); await playing.click('#play'); await heard(playing, 2);
  await env.stopApi();
  await heard(playing, 7); // the song goes on after the server disappears
  await playing.click('#next'); await heard(playing, 1);
  const after = await newContext('mobile');
  const page = await openPage(after, links.a);
  await page.waitForFunction(() => document.querySelectorAll('.track').length === 6);
  assert.equal(await page.isVisible('#notice'), false);
  await page.click('[data-id=kmo-sheani]'); await heard(page, 2);
  return { continuedDuringOutage: true, newVisitDuringOutage: 'נגן מלא מתוך catalog.json', songs: 6 };
});

await browser.close();
await env.stop().catch(() => {});
fs.rmSync(extraFiles, { recursive: true });
results.sort((x, y) => parseInt(x.number) - parseInt(y.number));
const report = { ranAt: new Date().toISOString(), fullSong: FULL, passed: results.filter((r) => r.ok).length, total: results.length, unexpectedErrors: problems, results };
fs.writeFileSync(path.join(docs, 'evidence/acceptance.json'), JSON.stringify(report, null, 2) + '\n');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.number}. ${r.name}${r.ok ? '' : `\n     ${r.error}`}`);
if (problems.length) console.log('PROBLEMS\n' + problems.join('\n'));
process.exit(results.every((r) => r.ok) && !problems.length ? 0 : 1);

// Real browser, real song. node tests/acceptance.mjs <offline page | https address> [desktop|laptop|tablet|mobile|landscape ...]
// For the cloud build set REHEARSAL_PASSWORD. The playback and the word times used here are test material, made on the spot.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.join(import.meta.dirname, '..'), target = process.argv[2] || path.join(root, 'dist/InMusic-Rehearsal.html'), cloud = /^https?:/.test(target);
const SIZES = { desktop: [1600, 900], laptop: [1366, 768], tablet: [820, 1180], mobile: [412, 780], landscape: [915, 412] };
const wanted = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(SIZES);
const lib = JSON.parse(fs.readFileSync(path.join(root, 'private/library.json'), 'utf8')).songs.find((s) => s.transcript);
const exported = JSON.parse(fs.readFileSync(path.join(root, 'private', lib.transcript), 'utf8')), segs = exported.segments;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rehearsal-'));
const clip = path.join(root, 'private', lib.video);
execFileSync('ffmpeg', ['-v', 'error', '-i', clip, '-vn', '-af', 'lowpass=f=300', '-t', String(exported.recording.duration), '-c:a', 'aac', `${tmp}/playback.m4a`]);
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=60', '-c:a', 'aac', `${tmp}/other.m4a`]);
const full = structuredClone(exported);
full.segments.forEach((s) => { const w = s.text.split(' '), d = (s.end - s.start) / w.length; if (!s.words.length) s.words = w.map((x, i) => ({ w: x, s: s.start + i * d, e: s.start + (i + 1) * d, p: 1 })); });
const put = (name, change) => { const d = structuredClone(full); change(d); fs.writeFileSync(`${tmp}/${name}.json`, JSON.stringify(d)); };
put('full', () => {}); put('draft', (d) => { d.recording.status = 'in_review'; }); put('foreign', (d) => { d.recording.sha256 = 'x'; });

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
let failed = 0;
async function run(device) {
  const [width, height] = SIZES[device], touch = !['desktop', 'laptop'].includes(device), log = [], errors = [];
  const ok = (name, pass, info = '') => { if (!pass) failed++; log.push(`${pass ? 'PASS' : 'FAIL'} [${device}] ${name}${info === '' ? '' : ` (${info})`}`); };
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch }), p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/status of 401/.test(m.text())) errors.push(m.text()); });
  try {
    await p.goto(cloud ? target : `file://${path.resolve(target)}`);
    if (cloud) {
      ok('closed without a password', await p.locator('#lines').count() === 0 && await p.locator('input[type=password]').count() === 1);
      await p.fill('input[type=password]', process.env.REHEARSAL_PASSWORD); await p.click('button');
    }
    const ready = () => p.waitForFunction(() => document.getElementById('media').readyState >= 2, null, { timeout: 40000 });
    await ready();
    const seek = (t, id = 'media') => p.evaluate(([t, id]) => new Promise((r) => { const m = document.getElementById(id); m.addEventListener('seeked', () => setTimeout(r, 60), { once: true }); m.currentTime = t; }), [t, id]);
    const state = () => p.evaluate(() => {
      const v = document.getElementById('media'), a = document.getElementById('playback'), L = document.getElementById('lines'), q = L.getBoundingClientRect(), rows = [...document.querySelectorAll('.line')], on = document.querySelector('.line.on');
      const seen = (e) => { const r = e.getBoundingClientRect(); return r.top >= q.top - 1 && r.bottom <= q.bottom + 1; };
      return { v: v.currentTime, vp: v.paused, vm: v.muted, a: a.currentTime, ap: a.paused, on: on?.textContent, word: document.querySelector('.word.on')?.textContent, next: document.querySelector('.line.next')?.textContent, seen: !!on && seen(on), ahead: on ? rows.slice(rows.indexOf(on) + 1).filter(seen).length : 0, st: L.scrollTop, sw: document.documentElement.scrollWidth, status: document.getElementById('status').textContent, font: parseFloat(getComputedStyle(L).fontSize) };
    });
    const texts = await p.locator('.line').allTextContents();
    ok('all lines of the approved transcript, in order', texts.length === segs.length && texts.every((t, i) => t === segs[i].text), texts.length);
    ok('library with cover', await p.evaluate(() => [...document.querySelectorAll('.song img')].every((i) => i.naturalWidth > 0)));

    let good = 0;
    for (const s of segs) { await seek((s.start + s.end) / 2); if ((await state()).on === s.text) good++; }
    ok('active line = approved line, for every line', good === segs.length, `${good}/${segs.length}`);
    const words = segs.flatMap((s) => s.words.map((w) => ({ ...w, line: s.text }))); good = 0;
    for (const w of words) { await seek((w.s + w.e) / 2); const s = await state(); if (s.word === w.w && s.on === w.line) good++; }
    ok('active word = approved word, for every timed word', good === words.length, `${good}/${words.length}`);

    await seek(segs[0].start); await p.locator('.song', { hasText: lib.title }).click(); await p.waitForTimeout(1800); let s = await state();
    ok('plays, highlight moves', !s.vp && s.v > segs[0].start + 0.8 && s.on === segs[0].text);
    const lag = await p.evaluate(async (starts) => { const v = document.getElementById('media'); let worst = 0, last = document.querySelector('.word.on')?.textContent; const end = performance.now() + 2500; while (performance.now() < end) { await new Promise(requestAnimationFrame); const now = document.querySelector('.word.on')?.textContent; if (now && now !== last) { const at = starts.filter((x) => x <= v.currentTime).at(-1); worst = Math.max(worst, v.currentTime - at); last = now; } } return Math.round(worst * 1000); }, words.map((w) => w.s));
    ok('word highlight while playing is on time (<= 60 ms)', lag <= 60, `${lag} ms`);
    await p.locator('.player [data-play]').click(); s = await state(); ok('pause', s.vp);

    await seek(70); await p.waitForTimeout(700); s = await state();
    ok('instrumental part: the next line is already marked', !s.on && s.next === segs[12].text);
    await seek(84); await p.waitForTimeout(800); s = await state();
    if (device !== 'landscape') ok('active line and next lines visible', s.seen && s.ahead >= 1, `${s.ahead} ahead`);
    await p.locator('.line').nth(20).click(); await p.waitForTimeout(700); s = await state();
    ok('click on a line moves the player there', Math.abs(s.v - segs[20].start) < 0.05 && s.on === segs[20].text);
    await p.locator('#follow').uncheck(); const st = (await state()).st; await seek(170); await p.waitForTimeout(500);
    ok('automatic scroll can be turned off', (await state()).st === st); await p.locator('#follow').check(); await p.waitForTimeout(800); ok('and on again', (await state()).seen);
    const f0 = (await state()).font; await p.click('#larger'); await p.click('#larger'); const f1 = (await state()).font; await p.click('#smaller'); ok('A+ / A−', f1 === f0 + 4 && (await state()).font === f0 + 2);
    ok('no sideways overflow', (await state()).sw <= width);

    await p.setInputFiles('#playback-file', `${tmp}/other.m4a`); await p.waitForFunction(() => document.querySelector('#status.bad')); ok('a playback of another length is refused', (await state()).ap);
    const modes = () => p.evaluate(() => [...document.querySelectorAll('.player [data-source], #video-toggle')].filter((b) => b.getAttribute('aria-pressed') === 'true' && getComputedStyle(b).backgroundColor === 'rgb(235, 204, 141)').map((b) => b.dataset.source || 'karaoke').join());
    const clipSeen = () => p.evaluate(() => { const v = document.querySelector('.stage'), c = document.getElementById('stage-cover'); return !!v.offsetWidth && getComputedStyle(c).visibility === 'hidden'; });
    await seek(50); await p.click('.player [data-source=original]'); const m1 = [await modes(), await clipSeen(), (await state()).v]; await p.click('#video-toggle'); const m2 = [await modes(), await clipSeen(), (await state()).v];
    ok('modes: original, then karaoke clip; one gold button, same place', m1.join() === 'original,false,50' && m2.join() === 'karaoke,true,50', `${m1} | ${m2}`);
    await seek(84); await p.setInputFiles('#playback-file', `${tmp}/playback.m4a`); await p.waitForFunction(() => document.querySelector('.player [data-source=playback][aria-pressed=true]')); await p.waitForTimeout(400); s = await state();
    ok('playback attached, same place in the song', Math.abs(s.a - 84) < 0.1 && s.vm && s.on === segs[13].text, s.a.toFixed(2));
    ok('modes: only the playback is gold', await modes() === 'playback' && await clipSeen());
    await p.locator('.player [data-play]').click(); await p.waitForTimeout(3500); s = await state();
    ok('karaoke clip follows the playback, without its own sound', !s.ap && !s.vp && s.vm && Math.abs(s.v - s.a) < 0.12, `${Math.round((s.v - s.a) * 1000)} ms`);
    await p.locator('.player [data-source=original]').click(); await p.waitForTimeout(500); s = await state(); ok('back to the original while playing', s.ap && !s.vp && !s.vm && s.v > 87 && s.v < 90 && await modes() === 'original', s.v.toFixed(2));
    const hop = []; for (const b of ['[data-source=playback]', '#video-toggle', '[data-source=playback]', '#video-toggle']) { const was = await p.evaluate(() => { const v = document.getElementById('media'), a = document.getElementById('playback'); return a.paused ? v.currentTime : a.currentTime; }), at = Date.now(); await p.click(`.player ${b}`); await p.waitForTimeout(500); s = await state(); const now = s.ap ? s.v : s.a; hop.push([await modes(), Math.round((now - was) * 1000 - (Date.now() - at)), s.ap ? s.vm : !s.vm]); }
    ok('modes: switching while playing keeps the place', hop.map((h) => h[0]).join() === 'playback,karaoke,playback,karaoke' && hop.every((h) => Math.abs(h[1]) < 350 && !h[2]), hop.map((h) => `${h[1]} ms`).join(', '));

    await p.click('#full'); await p.waitForTimeout(700); s = await state();
    ok('full screen: lyrics, next lines, compact controls', s.seen && s.ahead >= 1 && await p.locator('.mini [data-play]').isVisible() && await p.locator('.mini [data-seek]').evaluate((e) => e.offsetWidth >= 100), `${s.ahead} ahead`);
    ok('full screen fills the screen', await p.evaluate(() => { const r = document.getElementById('lyrics').getBoundingClientRect(); return r.width === innerWidth && r.height === innerHeight; }));
    await p.locator('.mini [data-play]').click(); ok('pause from full screen', (await state()).vp); await p.click('#full'); await p.waitForTimeout(400); ok('leaves full screen', !(await p.locator('.mini').isVisible()));

    await p.setInputFiles('#transcript-file', `${tmp}/draft.json`); await p.waitForFunction(() => document.querySelector('#status.bad')); ok('an unapproved transcript is refused', /מאושר/.test((await state()).status));
    await p.setInputFiles('#transcript-file', `${tmp}/foreign.json`); await p.waitForFunction(() => /אחרת/.test(document.getElementById('status').textContent)); ok('a transcript of another recording is refused', true);
    await p.setInputFiles('#transcript-file', `${tmp}/full.json`); await p.waitForFunction(() => /נטען/.test(document.getElementById('status').textContent));
    ok('a full export switches every line to words', await p.locator('.word').count() === 175 && await p.locator('#timing').isHidden());
    await p.reload(); await ready(); ok('text size is remembered', (await state()).font === f0 + 2);
    if (cloud) {
      const src = await p.evaluate(() => document.getElementById('media').src), get = (h, c = ctx) => c.request.get(src, { headers: h });
      const original = fs.readFileSync(clip), a = await get({ range: 'bytes=2097000-6300000' }), whole = await get({}), tail = await get({ range: 'bytes=-500' });
      ok('byte ranges are exact', a.status() === 206 && original.subarray(2097000, 6300001).equals(await a.body()) && original.subarray(-500).equals(await tail.body()) && original.equals(await whole.body()));
      const guest = await browser.newContext(), g = [await get({}, guest), await guest.request.get(new URL('/page.html', target).href), await guest.request.get(src.replace('/media/', '/') + '.0'), await guest.request.get(target, { headers: { cookie: `__Host-inmusic-rehearsal=singer-1.9999999999999.${'0'.repeat(64)}` } })];
      const bodies = await Promise.all(g.map((r) => r.text()));
      ok('media, page and lyrics are closed without login', g.every((r) => r.status() === 401) && bodies.every((b) => !b.includes(segs[0].text)), g.map((r) => r.status()).join());
      const bad = await guest.request.post(target, { form: { password: 'wrong' }, headers: { origin: new URL(target).origin } }); ok('a wrong password is refused', bad.status() === 401); await guest.close();
    }
  } catch (e) { ok('run completed', false, e.message.split('\n')[0]); }
  ok('no page errors', !errors.length, errors.join(' | ')); await ctx.close(); console.log(log.join('\n'));
}
for (let i = 0; i < wanted.length; i += 2) await Promise.all(wanted.slice(i, i + 2).map(run));
await browser.close(); fs.rmSync(tmp, { recursive: true }); console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);

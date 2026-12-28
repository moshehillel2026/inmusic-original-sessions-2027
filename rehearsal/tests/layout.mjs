// The player card at every width, resized live. node tests/layout.mjs [offline page | address, with REHEARSAL_PASSWORD] [shots dir]
import { createRequire } from 'node:module';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const cloud = /^https?:/.test(process.argv[2]), page = cloud ? process.argv[2] : `file://${path.resolve(process.argv[2] || path.join(import.meta.dirname, '../dist/InMusic-Rehearsal.html'))}`, shots = process.argv[3];
const browser = await chromium.launch(); let failed = 0, checked = 0;
const open = async (p) => { await p.goto(page); if (cloud) { await p.fill('input[type=password]', process.env.REHEARSAL_PASSWORD); await p.click('button'); await p.waitForSelector('.row'); } };
const look = () => {
  const box = (e) => e.getBoundingClientRect(), shown = (e) => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden', bad = [];
  const card = box(document.querySelector('.player')), stage = document.querySelector('.stage'), deck = box(document.querySelector('.deck'));
  const parts = [...document.querySelectorAll('.deck button, .deck input, .deck [data-title], .deck #subtitle, .deck .timebar span')].filter(shown);
  const name = (e) => e.id || e.dataset.source || e.getAttribute('aria-label') || e.className || e.tagName;
  const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  for (const e of [...parts, ...(shown(stage) ? [stage] : [])]) { const r = box(e); if (r.left < card.left + 4 || r.right > card.right - 4 || r.top < card.top + 4 || r.bottom > card.bottom - 4) bad.push(`${name(e)} leaves the card`); }
  if (shown(stage)) for (const e of parts) if (hit(box(e), box(stage))) bad.push(`${name(e)} under the clip`);
  parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => { if (hit(box(a), box(b))) bad.push(`${name(a)} on ${name(b)}`); }));
  const cards = [...document.querySelectorAll('.card')].map(box); cards.forEach((a, i) => cards.slice(i + 1).forEach((b) => { if (hit(a, b)) bad.push('cards overlap'); }));
  for (const e of document.querySelectorAll('.tools > *')) if (box(e).left < box(document.getElementById('lyrics')).left || box(e).right > box(document.getElementById('lyrics')).right) bad.push('lyrics tools leave the card');
  if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll');
  const h = document.querySelector('.deck [data-title]'); if (h.getClientRects().length && box(h).height > parseFloat(getComputedStyle(h).lineHeight) * 1.5) bad.push('title breaks');
  if (box(document.getElementById('lines')).height < 150) bad.push('no room for lyrics');
  for (const t of document.querySelectorAll('.song strong')) if (t.scrollWidth > t.clientWidth) bad.push(`library title cut: ${t.textContent}`);
  return { bad, side: !!shown(stage) && box(stage).top < deck.bottom && deck.top < box(stage).bottom, lyricsBelow: box(document.getElementById('lyrics')).top >= card.bottom };
};
const HEIGHTS = [360, 412, 600, 768, 900, 1180];
await Promise.all(HEIGHTS.map(async (height) => {
  const p = await browser.newPage({ viewport: { width: 1600, height } }); await open(p); await p.waitForFunction(() => document.getElementById('media').readyState >= 1);
  const flips = [];
  for (const mode of ['#video-toggle', '.player [data-source=original]']) {
    await p.setViewportSize({ width: 1600, height }); await p.click(mode); let was = null;
    for (let width = 1600; width >= 320; width -= 20) {
      await p.setViewportSize({ width, height }); const r = await p.evaluate(look); checked++;
      if (!r.lyricsBelow) r.bad.push('lyrics not below');
      if (r.bad.length) { failed++; console.log(`FAIL ${width}x${height} ${mode}: ${[...new Set(r.bad)].join('; ')}`); }
      if (r.side !== was) { flips.push(`${width}:${r.side ? 'side' : 'below'}`); was = r.side; }
    }
  }
  console.log(`height ${height}: ${flips.join(' ')}`);
}));
if (shots) await Promise.all([[1366, 768], [1180, 820], [1024, 768], [900, 1000], [820, 1180], [412, 780], [915, 412], [360, 740]].map(async ([width, height]) => {
  const p = await browser.newPage({ viewport: { width, height } }); await open(p); await p.waitForFunction(() => document.getElementById('media').readyState >= 2);
  await p.click('#video-toggle'); await p.evaluate(() => { document.getElementById('media').currentTime = 25.2; }); await p.waitForTimeout(1500); await p.screenshot({ path: `${shots}/w${width}.png`, fullPage: true });
}));
await browser.close(); console.log(failed ? `${failed} of ${checked} FAILED` : `ALL PASSED (${checked} sizes)`); process.exit(failed ? 1 : 0);

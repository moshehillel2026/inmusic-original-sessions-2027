// The singer's own song order. node tests/order.mjs <http(s) address>, with REHEARSAL_PASSWORD. The order found at the start is put back.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const target = process.argv[2], origin = new URL(target).origin, shots = process.argv[3];
const catalogue = JSON.parse(fs.readFileSync(new URL('../private/library.json', import.meta.url), 'utf8')).songs.map((s) => s.title);
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
let failed = 0; const ok = (n, pass, info = '') => { if (!pass) failed++; console.log(`${pass ? 'PASS' : 'FAIL'} ${n}${info === '' ? '' : ` (${info})`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), errors = [];
async function device(width, height, touch) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch }), p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(target); await p.fill('input[type=password]', process.env.REHEARSAL_PASSWORD); await p.click('button'); await p.waitForSelector('.row');
  return { ctx, p, titles: () => p.locator('.row strong').allTextContents(), saved: () => p.waitForFunction(() => /הסדר נשמר$/.test(document.getElementById('order-status').textContent), null, { timeout: 15000 }) };
}
const pc = await device(1366, 768, false), phone = await device(412, 780, true);
const ids = await pc.p.locator('meta[name=song-order]').getAttribute('content');
const restore = (list) => pc.ctx.request.put(new URL('/order', target).href, { data: list, headers: { origin } });
try {
  await restore([]); await pc.p.reload(); await phone.p.reload();
  ok('starts in catalogue order', same(await pc.titles(), catalogue), catalogue.length);
  const centre = async (d, i) => { const b = await d.p.locator('.handle').nth(i).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

  await pc.p.click('#sort');
  let [x, y] = await centre(pc, 0), [, y2] = await centre(pc, 3);
  await pc.p.mouse.move(x, y); await pc.p.mouse.down(); for (let i = 1; i <= 12; i++) await pc.p.mouse.move(x, y + (y2 + 6 - y) * i / 12);
  if (shots) await pc.p.screenshot({ path: `${shots}/order_pc.png` });
  await pc.p.mouse.up(); await pc.saved();
  const a = [...catalogue.slice(1, 4), catalogue[0], ...catalogue.slice(4)];
  ok('computer: drag with the mouse, saved', same(await pc.titles(), a));
  await pc.p.locator('[data-move="-1"]').nth(3).click(); await pc.saved(); [a[2], a[3]] = [a[3], a[2]];
  await pc.p.locator('[data-move="1"]').nth(0).click(); await pc.saved(); [a[0], a[1]] = [a[1], a[0]];
  ok('up and down buttons', same(await pc.titles(), a));
  await pc.p.locator('.handle').nth(5).focus(); await pc.p.keyboard.press('ArrowUp'); await pc.saved(); [a[4], a[5]] = [a[5], a[4]];
  ok('arrow keys, focus stays on the song', same(await pc.titles(), a) && await pc.p.evaluate((t) => document.activeElement.closest('.row')?.textContent.includes(t), a[4]));
  await pc.p.locator('[data-move="-1"]').nth(0).click({ force: true }); ok('first song cannot go higher', same(await pc.titles(), a));

  await phone.p.reload(); ok('the same order on the phone', same(await phone.titles(), a));
  await phone.p.click('#sort'); await phone.p.waitForTimeout(200);
  [x, y] = await centre(phone, 5); [, y2] = await centre(phone, 1);
  const cdp = await phone.ctx.newCDPSession(phone.p), t = (type, yy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: yy }] });
  await t('touchStart', y); for (let i = 1; i <= 14; i++) { await t('touchMove', y + (y2 - 6 - y) * i / 14); await phone.p.waitForTimeout(16); }
  if (shots) await phone.p.screenshot({ path: `${shots}/order_phone.png` });
  await t('touchEnd'); await phone.saved(); a.splice(1, 0, ...a.splice(5, 1));
  ok('phone: drag with a finger, saved', same(await phone.titles(), a));
  ok('phone: no sideways overflow', await phone.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await phone.p.click('#sort'); await pc.p.reload(); ok('and back on the computer', same(await pc.titles(), a));

  const title = () => pc.p.locator('.player h2').textContent(), ready = () => pc.p.waitForFunction(() => document.getElementById('media').readyState >= 1, null, { timeout: 30000 });
  await ready(); ok('first song of the new order is loaded', await title() === a[0]);
  await pc.p.click('#next'); ok('next follows the new order', await title() === a[1]);
  const end = () => pc.p.evaluate(() => { const v = document.getElementById('media'); v.currentTime = v.duration - 0.6; return v.play(); });
  await ready(); await end(); await pc.p.waitForFunction((t) => document.querySelector('.player h2').textContent === t, a[2], { timeout: 15000 }); await pc.p.waitForTimeout(1200);
  ok('continuous playing goes on to the next song', await pc.p.evaluate(() => !document.getElementById('media').paused));
  await pc.p.uncheck('#continuous'); await ready(); await end(); await pc.p.waitForTimeout(1800); ok('and can be turned off', await title() === a[2]);
  ok('the catalogue itself is unchanged', same(await pc.p.evaluate(() => JSON.parse(document.getElementById('library-data').textContent).songs.map((s) => s.title)), catalogue));

  await pc.ctx.route('**/order', (r) => r.abort()); await pc.p.click('#sort'); await pc.p.locator('[data-move="1"]').nth(0).click(); [a[0], a[1]] = [a[1], a[0]];
  await pc.p.waitForFunction(() => /במכשיר הזה$/.test(document.getElementById('order-status').textContent)); await pc.ctx.unroute('**/order'); await pc.p.reload(); await pc.p.waitForTimeout(1500); await phone.p.reload();
  ok('no connection: kept on the device, sent later', same(await pc.titles(), a) && same(await phone.titles(), a));

  const url = new URL('/order', target).href, guest = await browser.newContext();
  const codes = [await guest.request.put(url, { data: [], headers: { origin } }), await pc.ctx.request.put(url, { data: [], headers: { origin: 'https://example.com' } }), await pc.ctx.request.put(url, { data: ['"><script>'], headers: { origin } })].map((r) => r.status());
  ok('order cannot be changed without login, from another site, or with bad data', same(codes, [401, 403, 400]), codes.join());
} catch (e) { ok('run completed', false, e.message.split('\n')[0]); }
await restore(ids.split(',').filter(Boolean)); ok('no page errors', !errors.length, errors.join(' | '));
await browser.close(); console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);

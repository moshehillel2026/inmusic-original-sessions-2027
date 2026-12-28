// The rehearsal player behind a password. Every file, songs and lyrics included, is served only after login.
import media from '../dist/cloud/media.json';

const COOKIE = '__Host-inmusic-rehearsal', DAYS = 30;
const enc = new TextEncoder();
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (value) => hex(await crypto.subtle.digest('SHA-256', enc.encode(value)));
const plain = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const key = (env) => crypto.subtle.importKey('raw', enc.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

async function newSession(env, singer) {
  const claim = `${singer}.${Date.now() + DAYS * 864e5}`;
  return `${claim}.${hex(await crypto.subtle.sign('HMAC', await key(env), enc.encode(claim)))}`;
}
/** The id of the logged-in singer, or null. */
async function singerOf(request, env) {
  const m = request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-z0-9-]+)\\.(\\d+)\\.([0-9a-f]{64})(?:;|$)`));
  if (!m || +m[2] < Date.now()) return null;
  const valid = await crypto.subtle.verify('HMAC', await key(env), Uint8Array.from(m[3].match(/../g), (x) => parseInt(x, 16)), enc.encode(`${m[1]}.${m[2]}`));
  return valid && Object.values(JSON.parse(env.SINGERS)).includes(m[1]) ? m[1] : null;
}

const login = (wrong) => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="theme-color" content="#080705"><title>כניסה | InMusic Studio</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:radial-gradient(ellipse at 50% 0,#5a401733,transparent 55%),#080705;color:#f6f1e6;font-family:Heebo,Arial,sans-serif}form{width:min(380px,100%);padding:28px;border-radius:16px;border:1px solid #e7cd9233;background:#12100c;display:grid;gap:16px}h1{font-size:23px;margin:0;color:#ebcc8d}p{margin:0;color:#c9bfaa;line-height:1.6}label{display:grid;gap:7px;font-size:15px}input{min-height:50px;padding:8px 14px;border-radius:11px;border:1px solid #e7cd9240;background:#080705;color:inherit;font:inherit;font-size:18px}button{min-height:50px;border:0;border-radius:11px;background:linear-gradient(150deg,#f7e3b4,#c79a4b);color:#1a1307;font:inherit;font-size:17px;font-weight:700;cursor:pointer}:focus-visible{outline:2px solid #ebcc8d;outline-offset:3px}.e{color:#ffb0a0}</style></head><body>
<form method="post" action="/"><h1>InMusic Studio</h1><p>סביבת אימונים פרטית לזמרי הסטודיו.</p><label>סיסמה<input name="password" type="password" autocomplete="current-password" autocapitalize="none" dir="ltr" required autofocus></label>${wrong ? '<p class="e" role="alert">הסיסמה שגויה. נסו שוב.</p>' : ''}<button>כניסה</button></form></body></html>`;

/** Whole files and byte ranges (seeking), put together from the stored parts. */
async function serveMedia(request, env, id) {
  const file = Object.hasOwn(media, id) ? media[id] : null;
  if (!file) return new Response(null, { status: 404 });
  const etag = `"${id}"`, head = { 'content-type': file.type, 'accept-ranges': 'bytes', etag, 'cache-control': 'private, max-age=3600' };
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: head });
  let from = 0, to = file.size - 1, status = 200;
  const range = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    if (range[1]) { from = +range[1]; if (range[2]) to = Math.min(to, +range[2]); } else from = Math.max(0, file.size - +range[2]);
    if (from > to) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${file.size}` } });
    status = 206; head['content-range'] = `bytes ${from}-${to}/${file.size}`;
  }
  head['content-length'] = String(to - from + 1);
  if (request.method === 'HEAD') return new Response(null, { status, headers: head });
  const { readable, writable } = new FixedLengthStream(to - from + 1);
  (async () => {
    for (let i = Math.floor(from / file.chunk); i * file.chunk <= to; i++) {
      const start = i * file.chunk, end = Math.min(start + file.chunk, file.size);
      const part = await env.FILES.fetch(new URL(`/${id}.${i}`, request.url));
      if (!part.ok) throw new Error(`missing part ${i}`);
      if (from <= start && to >= end - 1) await part.body.pipeTo(writable, { preventClose: true });
      else { const w = writable.getWriter(); await w.write(new Uint8Array(await part.arrayBuffer()).subarray(Math.max(0, from - start), to + 1 - start)); w.releaseLock(); }
    }
    await writable.close();
  })().catch((e) => writable.abort(e).catch(() => {})); // the browser closed the request, or a part is missing
  return new Response(readable, { status, headers: head });
}

async function route(request, env) {
  const url = new URL(request.url), html = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n');
  if (request.method === 'POST' && url.pathname === '/' && request.headers.get('origin') === url.origin) {
    const given = plain((await request.formData().catch(() => new FormData())).get('password'));
    const singers = JSON.parse(env.SINGERS), hash = await sha256(given); // { password hash: singer id }
    if (Object.hasOwn(singers, hash)) {
      return new Response(null, { status: 303, headers: { location: '/', 'cache-control': 'no-store', 'set-cookie': `${COOKIE}=${await newSession(env, singers[hash])}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}` } });
    }
    return new Response(login(true), { status: 401, headers: html });
  }
  const singer = await singerOf(request, env);
  if (!singer) return new Response(login(false), { status: 401, headers: html });
  if (request.method === 'PUT' && url.pathname === '/order') {
    if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
    const raw = await request.text(); let ids = null;
    try { ids = raw.length < 20000 ? JSON.parse(raw) : null; } catch { /* refused below */ }
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id))) return new Response(null, { status: 400 });
    await env.DB.prepare('INSERT INTO song_order (singer, songs) VALUES (?1, ?2) ON CONFLICT (singer) DO UPDATE SET songs = ?2').bind(singer, ids.join(',')).run();
    return new Response(null, { status: 204 });
  }
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
  if (url.pathname === '/') {
    const [page, saved] = await Promise.all([env.FILES.fetch(new URL('/page.html', url)).then((r) => r.text()), env.DB.prepare('SELECT songs FROM song_order WHERE singer = ?').bind(singer).first('songs')]);
    return new Response(page.replace('name="song-order" content="offline"', `name="song-order" content="${saved || ''}"`), { headers: html });
  }
  const id = url.pathname.match(/^\/media\/([0-9a-f]{24})$/)?.[1];
  return id ? serveMedia(request, env, id) : new Response(null, { status: 404 });
}

export default {
  async fetch(request, env) {
    const response = await route(request, env), headers = new Headers(response.headers);
    headers.set('x-robots-tag', 'noindex, nofollow, noarchive');
    headers.set('x-content-type-options', 'nosniff');
    headers.set('x-frame-options', 'DENY');
    headers.set('cross-origin-resource-policy', 'same-origin');
    headers.set('referrer-policy', 'same-origin'); // with no-referrer, browsers send the login form's Origin as "null"
    return new Response(response.body, { status: response.status, headers });
  },
};

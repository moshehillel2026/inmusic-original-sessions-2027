// Cloud review only: the trial player behind an access key. The public API has no address of its own;
// it is reached solely through this Worker. Songs and covers are read from the existing public site.
import { sha256 } from '../../shared/http.js';

const COOKIE = '__Host-inmusic-review';
const SONG_FILES = /^\/(media\/|covers\/|kmo-sheani\.mp4$)/;

const gate = (wrong) => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>סביבת סקירה | InMusic Studio</title><style>
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;box-sizing:border-box;background:radial-gradient(ellipse at 50% 0,#1d2f6055,transparent 55%),#05070d;color:#f5f3ec;font-family:Heebo,Arial,sans-serif}form{width:min(380px,100%);box-sizing:border-box;padding:28px;border-radius:22px;border:1px solid #a1b1df29;border-top-color:#e7d4a855;background:linear-gradient(150deg,#222a42,#111828 32%,#0a0e18 88%);display:grid;gap:14px}h1{font-size:23px;margin:0}p{margin:0;color:#b9c1d3;line-height:1.6}label{display:grid;gap:6px;font-size:14px}input{min-height:46px;box-sizing:border-box;padding:8px 12px;border-radius:11px;border:1px solid #a1b1df38;background:#080c16;color:inherit;font:inherit}button{min-height:46px;border-radius:12px;border:1px solid #f6d6a0;background:linear-gradient(145deg,#fff0c5,#c89c55 60%,#8a5e2d);color:#1d1306;font:inherit;font-weight:650}.e{color:#ff9b8f}</style></head><body>
<form method="post"><h1>InMusic Studio, סביבת סקירה</h1><p>העמוד פרטי ומיועד לבדיקה בלבד.</p><label>מפתח סקירה<input name="key" type="password" autocomplete="current-password" dir="ltr" required autofocus></label>${wrong ? '<p class="e" role="alert">המפתח שגוי</p>' : ''}<button>כניסה</button></form></body></html>`;

export function createReview(files) {
  return {
    async fetch(request, env) {
      const response = await route(request, env, files);
      const headers = new Headers(response.headers);
      headers.set('x-robots-tag', 'noindex, nofollow, noarchive');
      headers.set('cache-control', 'no-store');
      headers.set('x-content-type-options', 'nosniff');
      headers.set('x-frame-options', 'DENY');
      // The key form needs same-origin: with no-referrer, browsers send its Origin header as "null".
      headers.set('referrer-policy', response.status === 401 ? 'same-origin' : 'no-referrer');
      return new Response(response.body, { status: response.status, headers });
    },
  };
}

async function route(request, env, files) {
  const url = new URL(request.url);
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n');
  const valid = async (key) => Boolean(env.REVIEW_KEY_HASH && key) && (await sha256(key)) === env.REVIEW_KEY_HASH;
  const key = request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`))?.[1];
  if (!(await valid(key))) {
    let wrong = false;
    if (request.method === 'POST' && url.pathname === '/' && request.headers.get('origin') === url.origin) {
      const given = String((await request.formData().catch(() => new FormData())).get('key') || '').trim();
      // Lax, not Strict: a personal link opened from a messaging app must still find the cookie.
      if (await valid(given)) return new Response(null, { status: 303, headers: { location: url.pathname + url.search, 'set-cookie': `${COOKIE}=${given}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800` } });
      wrong = true;
    }
    return new Response(gate(wrong), { status: 401, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  if (url.pathname.startsWith('/v1/')) return env.API.fetch(request);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
  if (url.pathname === '/config.js') return new Response('window.INMUSIC_PLAYER = { api: location.origin };\n', { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
  if (SONG_FILES.test(url.pathname)) return Response.redirect(new URL(url.pathname.slice(1), env.MEDIA_URL), 302);
  return files.fetch(request);
}

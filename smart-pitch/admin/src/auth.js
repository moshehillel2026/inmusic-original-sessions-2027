// Login with one long random access key. Only its SHA-256 is stored, as a Worker secret.
// The key has 256 bits of entropy, so a fast hash is safe and stays inside the free CPU limit.
import { json, randomToken, readJson } from '../../shared/http.js';
import { HttpError } from '../../shared/validate.js';

const COOKIE = '__Host-inmusic-admin';
const SESSION_MS = 12 * 3600_000;
const MAX_FAILURES_PER_MINUTE = 10;

export async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const cookieToken = (request) => request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`))?.[1];
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

export async function isAuthenticated(request, db) {
  const token = cookieToken(request);
  if (!token) return false;
  return Boolean(await db.prepare('SELECT 1 FROM admin_sessions WHERE token_hash = ? AND expires_at > ?').bind(await sha256(token), Date.now()).first());
}

export async function login(request, env) {
  const { key } = await readJson(request, 1024);
  const now = Date.now();
  if (!env.ADMIN_KEY_HASH) throw new HttpError(503, 'מפתח הניהול לא הוגדר בשרת');
  // Comparing fixed-length hashes; timing reveals nothing usable about the key itself.
  if (typeof key !== 'string' || (await sha256(key.trim())) !== env.ADMIN_KEY_HASH) {
    // The real key always works, so flooding this form cannot lock the owner out.
    const { count } = await env.DB.prepare('SELECT COUNT(*) AS count FROM login_failures WHERE at > ?').bind(now - 60_000).first();
    if (count >= MAX_FAILURES_PER_MINUTE) throw new HttpError(429, 'יותר מדי ניסיונות. נסו שוב בעוד דקה.');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM login_failures WHERE at <= ?').bind(now - 60_000),
      env.DB.prepare('INSERT INTO login_failures (at) VALUES (?)').bind(now),
    ]);
    throw new HttpError(401, 'מפתח הגישה שגוי');
  }
  const token = randomToken(32);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(now),
    env.DB.prepare('INSERT INTO admin_sessions (token_hash, created_at, expires_at) VALUES (?,?,?)').bind(await sha256(token), now, now + SESSION_MS),
  ]);
  return json({ ok: true }, 200, { 'set-cookie': cookie(token, SESSION_MS / 1000) });
}

export async function logout(request, db) {
  const token = cookieToken(request);
  if (token) await db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
}

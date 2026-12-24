// Public API: serves the catalog and personal links, and records consented listening.
// It never returns recipient data. The admin centre is a separate Worker.
import { DEVICES, LISTEN_MIN_SECONDS, PLAY_REASONS, publicSong } from '../../shared/domain.js';
import { json, readJson } from '../../shared/http.js';
import { deleteSessions } from '../../shared/privacy.js';
import { HttpError, isId, numberIn, oneOf } from '../../shared/validate.js';

const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|telegram|headless|lighthouse|curl|wget|python|axios|node-fetch/i;
const HOUR = 3600_000;
const MAX_SESSIONS_PER_LINK_HOUR = 60;
const MAX_SESSIONS_PER_HOUR = 2000;
const MAX_PLAYS_PER_SESSION = 300;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin');
    const allowed = env.ALLOWED_ORIGINS.split(',').includes(origin);
    const cors = allowed ? { 'access-control-allow-origin': origin, vary: 'Origin' } : { vary: 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    try {
      return await route(request, env.DB, allowed, cors);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status, cors);
      console.error(error);
      return json({ error: 'unavailable' }, 500, cors);
    }
  },
};

async function route(request, db, allowed, cors) {
  const { pathname } = new URL(request.url);
  if (request.method === 'GET') {
    if (pathname === '/v1/catalog') return json({ songs: await visibleSongs(db) }, 200, cors);
    const match = pathname.match(/^\/v1\/link\/([\w-]{16,64})$/);
    if (match) return personalLink(db, match[1], cors);
  }
  if (request.method === 'POST') {
    if (!allowed) throw new HttpError(403, 'origin');
    if (BOTS.test(request.headers.get('user-agent') || 'bot')) return json({ ignored: true }, 202, cors);
    const body = await readJson(request, 2048);
    if (pathname === '/v1/session') return startSession(db, body, cors);
    if (pathname === '/v1/play') return recordPlay(db, body, cors);
    if (pathname === '/v1/forget') return forget(db, body, cors);
  }
  throw new HttpError(404, 'not found');
}

async function visibleSongs(db) {
  const { results } = await db.prepare('SELECT * FROM songs WHERE visible = 1 ORDER BY position').all();
  return results.map(publicSong);
}

async function activeLink(db, token) {
  const link = await db.prepare('SELECT * FROM links WHERE token = ?').bind(token).first();
  if (!link) return { state: 'unknown' };
  if (link.revoked_at) return { state: 'revoked' };
  if (link.expires_at && link.expires_at < Date.now()) return { state: 'expired' };
  return { state: 'active', link };
}

async function personalLink(db, token, cors) {
  const { state, link } = await activeLink(db, token);
  if (!link) return json({ state }, state === 'unknown' ? 404 : 410, cors);
  let songs;
  if (link.songs) {
    // A song hidden from the catalog is still served when it was chosen for this link explicitly.
    const ids = JSON.parse(link.songs);
    const { results } = await db.prepare(`SELECT * FROM songs WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
    const byId = new Map(results.map((s) => [s.id, publicSong(s)]));
    songs = ids.map((id) => byId.get(id)).filter(Boolean);
  } else songs = await visibleSongs(db);
  if (link.first_song) songs.sort((a, b) => (b.id === link.first_song) - (a.id === link.first_song));
  return json({ state, songs, message: link.message }, 200, cors);
}

async function startSession(db, body, cors) {
  if (body.consent !== true) throw new HttpError(403, 'consent required');
  if (!isId(body.sid) || !isId(body.vid)) throw new HttpError(400, 'id');
  oneOf(body.device, DEVICES, 'device');
  const now = Date.now();
  let link = null;
  if (body.token != null) {
    if (!isId(body.token)) throw new HttpError(400, 'token');
    ({ link } = await activeLink(db, body.token));
    if (!link) throw new HttpError(410, 'link');
  }
  const known = await db.prepare('SELECT visitor_id FROM sessions WHERE id = ?').bind(body.sid).first();
  if (known) {
    if (known.visitor_id !== body.vid) throw new HttpError(409, 'session');
    await db.prepare('UPDATE sessions SET last_at = ? WHERE id = ?').bind(now, body.sid).run();
    return json({ ok: true }, 200, cors);
  }
  const recent = await db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(link_id IS ?), 0) AS same FROM sessions WHERE started_at > ?')
    .bind(link?.id ?? null, now - HOUR).first();
  if (recent.total >= MAX_SESSIONS_PER_HOUR || (link && recent.same >= MAX_SESSIONS_PER_LINK_HOUR)) throw new HttpError(429, 'busy');

  const statements = [
    db.prepare('INSERT INTO sessions (id, link_id, visitor_id, device, started_at, last_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
      .bind(body.sid, link?.id ?? null, body.vid, body.device, now, now),
  ];
  if (link) statements.push(...advance(db, link, body.sid, 'visited', ['not_sent', 'sent'], now));
  await db.batch(statements);
  return json({ ok: true }, 201, cors);
}

/** Moves an automatic status forward. A status set by hand further along is never overridden. */
function advance(db, link, sessionId, status, from, now) {
  return [
    db.prepare(`INSERT INTO activity (recipient_id, link_id, session_id, kind, detail, at)
      SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM activity WHERE link_id = ? AND kind = ?)`)
      .bind(link.recipient_id, link.id, sessionId, status, link.campaign, now, link.id, status),
    db.prepare(`UPDATE recipients SET status = ?, updated_at = ? WHERE id = ? AND status IN (${from.map(() => '?').join(',')})`)
      .bind(status, now, link.recipient_id, ...from),
  ];
}

async function recordPlay(db, body, cors) {
  if (!isId(body.sid) || !isId(body.pid)) throw new HttpError(400, 'id');
  oneOf(body.reason, PLAY_REASONS, 'reason');
  const seq = numberIn(body.seq, 'seq', 1, 100000);
  const duration = numberIn(body.duration, 'duration', 1, 7200);
  const position = Math.min(numberIn(body.position, 'position', 0, 7200), duration);
  const session = await db.prepare('SELECT * FROM sessions WHERE id = ?').bind(body.sid).first();
  if (!session) throw new HttpError(409, 'session');
  const now = Date.now();
  // The browser cannot claim more listening than the time that really passed.
  const elapsed = (now - session.started_at) / 1000 + 5;
  const listened = Math.min(numberIn(body.listened, 'listened', 0, 86400), elapsed);
  const covered = Math.min(numberIn(body.covered, 'covered', 0, 7200), duration, listened + 2);

  const known = await db.prepare('SELECT session_id, song_id FROM plays WHERE id = ?').bind(body.pid).first();
  if (known && (known.session_id !== body.sid || known.song_id !== body.song)) throw new HttpError(409, 'play');
  if (!known) {
    const check = await db.prepare('SELECT (SELECT COUNT(*) FROM songs WHERE id = ?) AS song, (SELECT COUNT(*) FROM plays WHERE session_id = ?) AS plays')
      .bind(String(body.song), body.sid).first();
    if (!check.song) throw new HttpError(400, 'song');
    if (check.plays >= MAX_PLAYS_PER_SESSION) throw new HttpError(429, 'busy');
  }
  const statements = [
    // Reports are cumulative: a repeated or late report can never add to the numbers twice.
    db.prepare(`INSERT INTO plays (id, session_id, song_id, seq, started_at, updated_at, listened, covered, duration, last_pos, reason)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, listened = excluded.listened,
        covered = MAX(covered, excluded.covered), last_pos = excluded.last_pos, reason = excluded.reason
      WHERE excluded.listened >= plays.listened`)
      .bind(body.pid, body.sid, body.song, seq, now, now, listened, covered, duration, position, body.reason),
    db.prepare('UPDATE sessions SET last_at = ? WHERE id = ?').bind(now, body.sid),
  ];
  if (session.link_id && listened >= LISTEN_MIN_SECONDS) {
    const link = await db.prepare('SELECT * FROM links WHERE id = ?').bind(session.link_id).first();
    if (link) statements.push(...advance(db, link, body.sid, 'listened', ['not_sent', 'sent', 'visited'], now));
  }
  await db.batch(statements);
  return json({ ok: true }, 200, cors);
}

async function forget(db, body, cors) {
  if (!isId(body.vid)) throw new HttpError(400, 'id');
  await db.batch(deleteSessions(db, 'visitor_id = ?', body.vid));
  return json({ ok: true }, 200, cors);
}

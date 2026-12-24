// Private admin centre: login, management API, and the UI files behind the same login.
import { SONG_COLUMNS, insertSong } from '../../shared/domain.js';
import { json, randomToken, readJson } from '../../shared/http.js';
import { deleteSessions } from '../../shared/privacy.js';
import { HttpError, numberIn, text, link as validLink, recipient as validRecipient, song as validSong } from '../../shared/validate.js';
import { isAuthenticated, login, logout } from './auth.js';
import { csvResponse } from './csv.js';
import { exportRows, filters, recipientSessions, stats } from './stats.js';

const PUBLIC_FILES = new Set(['/login.html', '/login.js', '/admin.css', '/logo.webp']);

export default {
  async fetch(request, env) {
    let response;
    try { response = await route(request, env); } catch (error) {
      if (error instanceof HttpError) response = json({ error: error.message }, error.status);
      else { console.error(error); response = json({ error: 'שגיאת שרת' }, 500); }
    }
    const headers = new Headers(response.headers);
    const media = new URL(env.MEDIA_URL || env.PLAYER_URL).origin;
    headers.set('content-security-policy', `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https: ${media}; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
    headers.set('x-content-type-options', 'nosniff');
    headers.set('x-frame-options', 'DENY');
    headers.set('referrer-policy', 'no-referrer');
    headers.set('x-robots-tag', 'noindex, nofollow');
    headers.set('strict-transport-security', 'max-age=31536000');
    headers.set('cache-control', 'no-store');
    return new Response(response.body, { status: response.status, headers });
  },
};

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) throw new HttpError(403, 'מקור הבקשה נדחה');
  if (path === '/api/login' && request.method === 'POST') return login(request, env);
  if (request.method === 'GET' && PUBLIC_FILES.has(path)) return env.ASSETS.fetch(request);
  if (!(await isAuthenticated(request, env.DB))) {
    if (path.startsWith('/api/')) throw new HttpError(401, 'נדרשת כניסה');
    return new Response(null, { status: 302, headers: { location: '/login.html' } });
  }
  if (path === '/') return env.ASSETS.fetch(new URL('/index.html', url));
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
  return api(request, env, url, path.slice(5).split('/'));
}

async function api(request, env, url, [resource, id, action]) {
  const db = env.DB;
  const key = `${request.method} ${resource}${id ? '/:id' : ''}${action ? `/${action}` : ''}`;
  const body = () => readJson(request, 200_000);
  switch (key) {
    case 'POST logout': return logout(request, db);
    case 'GET me': return json({ environment: env.ENVIRONMENT, player_url: env.PLAYER_URL, media_url: env.MEDIA_URL || env.PLAYER_URL });
    case 'GET stats': return json(await stats(db, filters(url)));
    case 'GET export/:id':
      if (!['plays', 'visits', 'recipients'].includes(id)) break;
      return csvResponse(id, await exportRows(db, id, filters(url)));

    case 'GET recipients': return json((await db.prepare('SELECT * FROM recipients ORDER BY updated_at DESC').all()).results);
    case 'POST recipients': return createRecipient(db, await body());
    case 'GET recipients/:id': return recipientCard(db, id);
    case 'PUT recipients/:id': return updateRecipient(db, id, await body());
    case 'DELETE recipients/:id': return deleteRecipient(db, id);
    case 'DELETE recipients/:id/analytics':
      await db.batch(deleteSessions(db, 'link_id IN (SELECT id FROM links WHERE recipient_id = ?)', id));
      return json({ ok: true });
    case 'POST recipients/:id/notes': {
      const { recipient } = await findRecipient(db, id);
      await log(db, recipient.id, null, 'note', text((await body()).text, 'הערה', 1000, { required: true })).run();
      return json({ ok: true }, 201);
    }

    case 'GET links': return json((await db.prepare('SELECT * FROM links ORDER BY created_at DESC').all()).results.map(parseLink));
    case 'POST links': return createLink(db, await body());
    case 'PUT links/:id': return updateLink(db, id, await body());
    case 'POST links/:id/revoke': return setRevoked(db, id, Date.now());
    case 'POST links/:id/restore': return setRevoked(db, id, null);

    case 'GET songs': return json((await db.prepare('SELECT * FROM songs ORDER BY position').all()).results);
    case 'POST songs': return createSong(db, await body());
    case 'PUT songs/:id': return updateSong(db, id, await body());
    case 'POST song-order': return orderSongs(db, await body());
    case 'GET catalog': {
      const { results } = await db.prepare('SELECT * FROM songs WHERE visible = 1 ORDER BY position').all();
      const songs = results.map(({ position, visible, status, ...song }) => song);
      return new Response(JSON.stringify({ version: 1, songs }, null, 2) + '\n', { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="catalog.json"' } });
    }
    case 'POST purge': {
      const days = numberIn((await body()).days, 'ימים', 0, 3650);
      await db.batch(deleteSessions(db, 'started_at <= ?', Date.now() - days * 86400_000));
      return json({ ok: true });
    }
  }
  throw new HttpError(404, 'לא נמצא');
}

const parseLink = (l) => ({ ...l, songs: l.songs && JSON.parse(l.songs) });
const log = (db, recipientId, linkId, kind, detail) =>
  db.prepare('INSERT INTO activity (recipient_id, link_id, kind, detail, at) VALUES (?,?,?,?,?)').bind(recipientId, linkId, kind, detail, Date.now());
const assignments = (data) => Object.keys(data).map((c) => `${c} = ?`).join(', ');

async function findRecipient(db, id) {
  const recipient = await db.prepare('SELECT * FROM recipients WHERE id = ?').bind(id).first();
  if (!recipient) throw new HttpError(404, 'הנמען לא נמצא');
  return { recipient };
}
async function createRecipient(db, body) {
  const data = { id: randomToken(), ...validRecipient(body), created_at: Date.now(), updated_at: Date.now() };
  await db.batch([
    db.prepare(`INSERT INTO recipients (${Object.keys(data).join(',')}) VALUES (${Object.keys(data).map(() => '?').join(',')})`).bind(...Object.values(data)),
    log(db, data.id, null, 'created', ''),
  ]);
  return json(data, 201);
}
async function updateRecipient(db, id, body) {
  const { recipient } = await findRecipient(db, id);
  const data = { ...validRecipient({ ...recipient, ...body }), updated_at: Date.now() };
  const statements = [db.prepare(`UPDATE recipients SET ${assignments(data)} WHERE id = ?`).bind(...Object.values(data), id)];
  if (data.status !== recipient.status) statements.push(log(db, id, null, 'status', data.status));
  if (data.followup_on !== recipient.followup_on) statements.push(log(db, id, null, 'followup', data.followup_on || ''));
  await db.batch(statements);
  return json({ ...recipient, ...data });
}
async function deleteRecipient(db, id) {
  await findRecipient(db, id);
  await db.batch([
    ...deleteSessions(db, 'link_id IN (SELECT id FROM links WHERE recipient_id = ?)', id),
    db.prepare('DELETE FROM links WHERE recipient_id = ?').bind(id),
    db.prepare('DELETE FROM activity WHERE recipient_id = ?').bind(id),
    db.prepare('DELETE FROM recipients WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
}
async function recipientCard(db, id) {
  const { recipient } = await findRecipient(db, id);
  const [links, activity] = await db.batch([
    db.prepare('SELECT * FROM links WHERE recipient_id = ? ORDER BY created_at DESC').bind(id),
    db.prepare('SELECT * FROM activity WHERE recipient_id = ? ORDER BY at DESC, id DESC LIMIT 200').bind(id),
  ]);
  return json({ recipient, links: links.results.map(parseLink), activity: activity.results, sessions: await recipientSessions(db, id) });
}

const songIndex = async (db) => new Map((await db.prepare('SELECT id, visible FROM songs').all()).results.map((s) => [s.id, s]));

/** Marking a link as sent moves the recipient from "not sent" to "sent". */
const markSent = (db, recipientId) => db.prepare("UPDATE recipients SET status = 'sent', updated_at = ? WHERE id = ? AND status = 'not_sent'").bind(Date.now(), recipientId);

async function createLink(db, body) {
  const { recipient } = await findRecipient(db, String(body.recipient_id));
  const data = { id: randomToken(), token: randomToken(), recipient_id: recipient.id, ...validLink(body, await songIndex(db)), created_at: Date.now() };
  const statements = [
    db.prepare(`INSERT INTO links (${Object.keys(data).join(',')}) VALUES (${Object.keys(data).map(() => '?').join(',')})`).bind(...Object.values(data)),
    log(db, recipient.id, data.id, 'link_created', data.campaign),
  ];
  if (data.sent_on) statements.push(log(db, recipient.id, data.id, 'sent', data.campaign), markSent(db, recipient.id));
  await db.batch(statements);
  return json(parseLink(data), 201);
}
async function findLink(db, id) {
  const link = await db.prepare('SELECT * FROM links WHERE id = ?').bind(id).first();
  if (!link) throw new HttpError(404, 'הקישור לא נמצא');
  return link;
}
async function updateLink(db, id, body) {
  const link = await findLink(db, id);
  const data = validLink({ ...parseLink(link), ...body }, await songIndex(db));
  const statements = [db.prepare(`UPDATE links SET ${assignments(data)} WHERE id = ?`).bind(...Object.values(data), id)];
  if (data.sent_on && !link.sent_on) statements.push(log(db, link.recipient_id, id, 'sent', data.campaign), markSent(db, link.recipient_id));
  await db.batch(statements);
  return json(parseLink({ ...link, ...data }));
}
async function setRevoked(db, id, revokedAt) {
  const link = await findLink(db, id);
  await db.batch([
    db.prepare('UPDATE links SET revoked_at = ? WHERE id = ?').bind(revokedAt, id),
    log(db, link.recipient_id, id, revokedAt ? 'link_revoked' : 'link_restored', link.campaign),
  ]);
  return json({ ok: true });
}

async function createSong(db, body) {
  const data = validSong(body);
  if (await db.prepare('SELECT 1 FROM songs WHERE id = ?').bind(data.id).first()) throw new HttpError(409, 'כבר קיימת יצירה עם המזהה הזה');
  const { next } = await db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM songs').first();
  await insertSong(db, { ...data, position: next }).run();
  return json({ ...data, position: next }, 201);
}
async function updateSong(db, id, body) {
  const song = await db.prepare('SELECT * FROM songs WHERE id = ?').bind(id).first();
  if (!song) throw new HttpError(404, 'היצירה לא נמצאה');
  const data = validSong({ ...song, ...body, id });
  const columns = SONG_COLUMNS.filter((c) => c !== 'id' && c !== 'position');
  await db.prepare(`UPDATE songs SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).bind(...columns.map((c) => data[c]), id).run();
  return json({ ...song, ...data });
}
async function orderSongs(db, body) {
  const known = await songIndex(db);
  if (!Array.isArray(body.ids) || body.ids.length !== known.size || new Set(body.ids).size !== known.size || body.ids.some((id) => !known.has(id))) throw new HttpError(400, 'סדר לא תקין');
  await db.batch(body.ids.map((id, i) => db.prepare('UPDATE songs SET position = ? WHERE id = ?').bind(i + 1, id)));
  return json({ ok: true });
}

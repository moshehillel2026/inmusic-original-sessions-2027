import { COMPLETE_RATIO, LISTEN_MIN_SECONDS } from '../../shared/domain.js';

const L = LISTEN_MIN_SECONDS;
const C = COMPLETE_RATIO;
const JOINS = 'LEFT JOIN links l ON l.id = s.link_id LEFT JOIN recipients r ON r.id = l.recipient_id';
const METRICS = `COUNT(*) AS plays, COALESCE(SUM(p.listened >= ${L}),0) AS listens, COALESCE(SUM(p.listened),0) AS seconds,
  COALESCE(SUM(p.listened >= ${L} AND p.covered >= p.duration * ${C}),0) AS completed,
  AVG(CASE WHEN p.listened >= ${L} THEN MIN(1.0, p.covered / p.duration) END) AS completion`;

export function filters(url) {
  const q = url.searchParams;
  const num = (name) => (q.get(name) && Number.isFinite(Number(q.get(name))) ? Number(q.get(name)) : null);
  return { from: num('from'), to: num('to'), song: q.get('song'), recipient: q.get('recipient'), link: q.get('link') };
}

/** WHERE clauses for one filter set, over visits (sessions) and over plays. */
function where(f) {
  const build = (time, isPlay) => {
    const parts = ['1=1'], params = [];
    const add = (sql, value) => { if (value != null && value !== '') { parts.push(sql); params.push(value); } };
    add(`${time} >= ?`, f.from);
    add(`${time} < ?`, f.to);
    add('l.recipient_id = ?', f.recipient);
    add('s.link_id = ?', f.link);
    add(isPlay ? 'p.song_id = ?' : 'EXISTS (SELECT 1 FROM plays x WHERE x.session_id = s.id AND x.song_id = ?)', f.song);
    return { sql: parts.join(' AND '), params };
  };
  return { visits: build('s.started_at', false), plays: build('p.started_at', true) };
}

export async function stats(db, f) {
  const w = where(f);
  const visits = (select, tail = '') => db.prepare(`SELECT ${select} FROM sessions s ${JOINS} WHERE ${w.visits.sql} ${tail}`).bind(...w.visits.params);
  const plays = (select, tail = '', extra = '') => db.prepare(`SELECT ${select} FROM plays p JOIN sessions s ON s.id = p.session_id ${JOINS} ${extra} WHERE ${w.plays.sql} ${tail}`).bind(...w.plays.params);
  const out = await db.batch([
    db.prepare('SELECT COUNT(*) AS active FROM links WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)').bind(Date.now()),
    visits('COUNT(*) AS visits, COUNT(DISTINCT s.visitor_id) AS browsers'),
    plays(`${METRICS}, COUNT(DISTINCT CASE WHEN p.listened >= ${L} THEN s.visitor_id || p.song_id END) AS unique_listens`),
    // Hourly buckets; the browser folds them into days in the viewer's own time zone.
    visits('CAST(s.started_at / 3600000 AS INTEGER) AS hour, COUNT(*) AS visits', 'GROUP BY hour ORDER BY hour'),
    plays(`CAST(p.started_at / 3600000 AS INTEGER) AS hour, SUM(p.listened >= ${L}) AS listens, SUM(p.listened) AS seconds`, 'GROUP BY hour ORDER BY hour'),
    plays(`p.song_id AS id, ${METRICS}`, 'GROUP BY p.song_id ORDER BY listens DESC, seconds DESC'),
    visits('l.recipient_id AS id, s.link_id AS link_id, COUNT(*) AS visits, COUNT(DISTINCT s.visitor_id) AS browsers, MAX(s.last_at) AS last_at', 'GROUP BY s.link_id'),
    plays(`s.link_id AS link_id, ${METRICS}`, 'GROUP BY s.link_id'),
    visits('s.device AS device, COUNT(*) AS visits', 'GROUP BY s.device ORDER BY visits DESC'),
    plays('MIN(9, CAST(p.last_pos / p.duration * 10 AS INTEGER)) AS bucket, COUNT(*) AS plays', `AND p.listened >= ${L} AND p.covered < p.duration * ${C} GROUP BY bucket`),
    plays('b.song_id AS from_id, p.song_id AS to_id, COUNT(*) AS count', 'AND b.song_id <> p.song_id GROUP BY from_id, to_id ORDER BY count DESC LIMIT 8', 'JOIN plays b ON b.session_id = p.session_id AND b.seq = p.seq - 1'),
  ]);
  const [links, visitTotals, playTotals, visitHours, playHours, songs, linkVisits, linkPlays, devices, stops, transitions] = out.map((r) => r.results);
  return {
    totals: { active_links: links[0].active, ...visitTotals[0], ...playTotals[0], repeats: playTotals[0].listens - playTotals[0].unique_listens },
    visitHours, playHours, songs, linkVisits, linkPlays, devices, stops, transitions,
  };
}

export async function recipientSessions(db, recipientId) {
  const [sessions, plays] = await db.batch([
    db.prepare('SELECT s.*, l.campaign FROM sessions s JOIN links l ON l.id = s.link_id WHERE l.recipient_id = ? ORDER BY s.started_at DESC LIMIT 200').bind(recipientId),
    db.prepare('SELECT p.* FROM plays p JOIN sessions s ON s.id = p.session_id JOIN links l ON l.id = s.link_id WHERE l.recipient_id = ? ORDER BY p.started_at DESC, p.seq DESC LIMIT 2000').bind(recipientId),
  ]);
  const bySession = Map.groupBy(plays.results, (p) => p.session_id);
  return sessions.results.map(({ visitor_id, ...s }) => ({ ...s, browser: visitor_id.slice(0, 6), plays: (bySession.get(s.id) || []).reverse() }));
}

export async function exportRows(db, kind, f) {
  const w = where(f);
  if (kind === 'plays') return (await db.prepare(`SELECT p.started_at, r.name, r.company, l.campaign, g.title AS song, s.device, substr(s.visitor_id,1,6) AS browser,
      p.seq, ROUND(p.listened,1) AS listened, ROUND(p.covered,1) AS covered, ROUND(p.duration,1) AS duration,
      ROUND(100.0 * MIN(1.0, p.covered / p.duration),1) AS completion, ROUND(p.last_pos,1) AS last_pos, p.reason,
      CASE WHEN p.listened >= ${L} THEN 'כן' ELSE 'לא' END AS is_listen
    FROM plays p JOIN sessions s ON s.id = p.session_id ${JOINS} LEFT JOIN songs g ON g.id = p.song_id WHERE ${w.plays.sql} ORDER BY p.started_at`).bind(...w.plays.params).all()).results;
  if (kind === 'visits') return (await db.prepare(`SELECT s.started_at, s.last_at, r.name, r.company, l.campaign, s.device, substr(s.visitor_id,1,6) AS browser
    FROM sessions s ${JOINS} WHERE ${w.visits.sql} ORDER BY s.started_at`).bind(...w.visits.params).all()).results;
  return (await db.prepare('SELECT name, company, type, phone, email, status, followup_on, followup_note, notes, created_at FROM recipients ORDER BY name').all()).results;
}

/**
 * Statements that delete the sessions matched by `where`, everything derived
 * from them, and any automatic status that no longer has data behind it.
 */
export function deleteSessions(db, where, ...params) {
  const ids = `SELECT id FROM sessions WHERE ${where}`;
  return [
    db.prepare(`DELETE FROM plays WHERE session_id IN (${ids})`).bind(...params),
    db.prepare(`DELETE FROM activity WHERE session_id IN (${ids})`).bind(...params),
    db.prepare(`DELETE FROM sessions WHERE ${where}`).bind(...params),
    db.prepare(`UPDATE recipients SET status = 'sent' WHERE status IN ('visited','listened')
      AND NOT EXISTS (SELECT 1 FROM sessions s JOIN links l ON l.id = s.link_id WHERE l.recipient_id = recipients.id)`),
  ];
}

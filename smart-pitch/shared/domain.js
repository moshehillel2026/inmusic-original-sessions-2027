// Definitions shared by the public API, the admin centre and the tests.

/** Playback counts as a listen only after this many audible seconds. */
export const LISTEN_MIN_SECONDS = 10;
/** A song counts as completed when this share of it was actually heard. */
export const COMPLETE_RATIO = 0.9;

export const RECIPIENT_TYPES = ['singer', 'manager', 'producer', 'company', 'other'];
export const CHANNELS = ['whatsapp', 'email', 'other'];
export const STATUSES = ['not_sent', 'sent', 'visited', 'listened', 'replied', 'waiting', 'negotiating', 'closed'];
export const SONG_STATUSES = ['available', 'in_production', 'reserved', 'released'];
export const DEVICES = ['mobile', 'tablet', 'desktop'];
export const PLAY_REASONS = ['playing', 'paused', 'switched', 'left', 'ended'];

export const SONG_COLUMNS = ['id', 'title', 'mood', 'genre', 'seconds', 'src', 'fallback', 'cover', 'captions', 'lyrics', 'credits', 'status', 'position', 'visible'];

/** What a listener's browser may see of a song. */
export function publicSong(row) {
  const { id, title, mood, genre, seconds, src, fallback, cover, captions, lyrics, credits } = row;
  return { id, title, mood, genre, seconds, src, fallback, cover, captions, lyrics, credits };
}

export function insertSong(db, song) {
  const marks = SONG_COLUMNS.map(() => '?').join(',');
  return db.prepare(`INSERT INTO songs (${SONG_COLUMNS.join(',')}) VALUES (${marks}) ON CONFLICT(id) DO NOTHING`)
    .bind(...SONG_COLUMNS.map((c) => song[c]));
}

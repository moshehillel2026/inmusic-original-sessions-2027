-- InMusic Studio | Smart Pitch Analytics V1.1
-- Times are epoch milliseconds (server clock). Calendar dates are 'YYYY-MM-DD'.
-- No IP address, user agent or fingerprint column exists anywhere, by design.

CREATE TABLE recipients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'other',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'not_sent',
  followup_on TEXT,
  followup_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE links (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  recipient_id TEXT NOT NULL,
  campaign TEXT NOT NULL,
  songs TEXT,                      -- JSON array of song ids; NULL = whole visible catalog
  first_song TEXT,
  message TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  sent_on TEXT,
  expires_at INTEGER,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX links_recipient ON links(recipient_id);

CREATE TABLE songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  mood TEXT NOT NULL DEFAULT '',
  genre TEXT NOT NULL DEFAULT '',
  seconds REAL,
  src TEXT NOT NULL,
  fallback TEXT,
  cover TEXT NOT NULL,
  captions TEXT,
  lyrics TEXT NOT NULL DEFAULT '',
  credits TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'available',
  position INTEGER NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE sessions (            -- one consented visit
  id TEXT PRIMARY KEY,
  link_id TEXT,                    -- NULL = general audience, no personal link
  visitor_id TEXT NOT NULL,        -- random id kept in the listener's browser
  device TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL
);
CREATE INDEX sessions_link ON sessions(link_id, started_at);
CREATE INDEX sessions_started ON sessions(started_at);
CREATE INDEX sessions_visitor ON sessions(visitor_id);

CREATE TABLE plays (               -- one playback of one song; updated in place, so retries never duplicate
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  song_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  listened REAL NOT NULL DEFAULT 0,   -- audible seconds actually played
  covered REAL NOT NULL DEFAULT 0,    -- distinct seconds of the song heard
  duration REAL NOT NULL,
  last_pos REAL NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT 'playing'
);
CREATE INDEX plays_session ON plays(session_id, seq);
CREATE INDEX plays_started ON plays(started_at);

CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_id TEXT NOT NULL,
  link_id TEXT,
  session_id TEXT,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX activity_recipient ON activity(recipient_id, at);

CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE login_failures (at INTEGER NOT NULL);

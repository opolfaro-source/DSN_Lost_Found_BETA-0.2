PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS roster (
  student_hash TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  classroom TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  student_hash TEXT PRIMARY KEY,
  student_number_cipher TEXT NOT NULL,
  student_number_iv TEXT NOT NULL,
  full_name TEXT NOT NULL,
  classroom TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS student_sessions (
  token_hash TEXT PRIMARY KEY,
  student_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(student_hash) REFERENCES students(student_hash) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_student_sessions_expiry ON student_sessions(expires_at);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry ON admin_sessions(expires_at);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  student_hash TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('lost','found')),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  date TEXT NOT NULL,
  place TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  image_key TEXT NOT NULL DEFAULT '',
  image_bytes INTEGER NOT NULL DEFAULT 0,
  emoji TEXT NOT NULL DEFAULT '📦',
  handover TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL,
  classroom TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  likes_count INTEGER NOT NULL DEFAULT 0,
  resolved INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_posts_feed ON posts(deleted,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_student ON posts(student_hash,created_at DESC);

CREATE TABLE IF NOT EXISTS likes (
  post_id TEXT NOT NULL,
  student_hash TEXT NOT NULL,
  PRIMARY KEY(post_id,student_hash),
  FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  post_owner_hash TEXT NOT NULL,
  sender_hash TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_room TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('claim','lead')),
  text TEXT NOT NULL,
  contact TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(post_id) REFERENCES posts(id)
);
CREATE INDEX IF NOT EXISTS idx_claims_sender ON claims(sender_hash,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_owner ON claims(post_owner_hash,created_at DESC);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  reporter_hash TEXT NOT NULL,
  reason TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  reviewed INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(post_id) REFERENCES posts(id)
);
CREATE INDEX IF NOT EXISTS idx_reports_open ON reports(reviewed,created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(bucket,window_start)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

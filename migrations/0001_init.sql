CREATE TABLE registrations (
  id TEXT PRIMARY KEY,
  task TEXT NOT NULL,
  about TEXT NOT NULL,
  searches TEXT NOT NULL DEFAULT '[]',
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  ended_at INTEGER,
  end_reason TEXT
);
CREATE INDEX registrations_live ON registrations(ended_at, ends_at);
CREATE INDEX registrations_task ON registrations(task);

-- Only mail that matched a registration, or still waits for a description check.
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  thread TEXT NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  snippet TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  needs_check INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX messages_check ON messages(received_at) WHERE needs_check = 1;

CREATE TABLE matches (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  registration TEXT NOT NULL REFERENCES registrations(id),
  task TEXT NOT NULL,
  message TEXT NOT NULL,
  how TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  handed_at INTEGER,
  read_at INTEGER,
  UNIQUE (task, message)
);
CREATE INDEX matches_open ON matches(task) WHERE handed_at IS NULL AND read_at IS NULL;

CREATE TABLE clients (
  token_hash TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

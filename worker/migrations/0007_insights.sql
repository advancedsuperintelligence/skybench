CREATE TABLE IF NOT EXISTS sb_metrics (
  event_id TEXT PRIMARY KEY, stamp INTEGER NOT NULL, browser TEXT NOT NULL,
  visit TEXT NOT NULL, audience TEXT NOT NULL, country TEXT, source TEXT,
  device TEXT, page TEXT, kind TEXT NOT NULL, slug TEXT, seconds INTEGER
);
CREATE INDEX IF NOT EXISTS sb_time ON sb_metrics(stamp);
CREATE INDEX IF NOT EXISTS sb_visit ON sb_metrics(visit,stamp);
CREATE TABLE IF NOT EXISTS sb_access (slot TEXT PRIMARY KEY, digest TEXT NOT NULL, expires INTEGER NOT NULL);

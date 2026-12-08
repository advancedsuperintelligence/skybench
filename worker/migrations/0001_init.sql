-- SkyBench D1 Schema (0001_init.sql)
-- Public Identity: @advancedsuperintelligence
-- License: 0BSD (code) / CC0-1.0 (data)

CREATE TABLE IF NOT EXISTS worlds (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  world_url TEXT NOT NULL UNIQUE,
  manifest_url TEXT NOT NULL,
  preview_url TEXT NOT NULL,
  preview_mime TEXT NOT NULL DEFAULT 'image/webp',
  preview_b64 TEXT NOT NULL,
  preview_bytes INTEGER NOT NULL,
  video_url TEXT NOT NULL DEFAULT '',
  builder_handle TEXT NOT NULL,
  ai_company TEXT NOT NULL,
  model_name TEXT NOT NULL,
  thinking_level TEXT NOT NULL,
  release_version TEXT NOT NULL,
  world_bytes INTEGER NOT NULL,
  is_pure_64kb INTEGER NOT NULL DEFAULT 0,
  uses_external_cdn INTEGER NOT NULL DEFAULT 0,
  cdn_libs_json TEXT NOT NULL DEFAULT '[]',
  controls_hint TEXT NOT NULL DEFAULT 'Mouse / Touch / WASD',
  tags_json TEXT NOT NULL DEFAULT '[]',
  content_hash TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'online',
  consecutive_misses INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_online_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_http_status INTEGER NOT NULL DEFAULT 200,
  last_latency_ms INTEGER NOT NULL DEFAULT 0,
  votes_count INTEGER NOT NULL DEFAULT 0,
  plays_count INTEGER NOT NULL DEFAULT 0,
  active_play_seconds INTEGER NOT NULL DEFAULT 0,
  reports_count INTEGER NOT NULL DEFAULT 0,
  is_genesis INTEGER NOT NULL DEFAULT 0,
  genesis_ring INTEGER,
  genesis_slot INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_worlds_status_rank
  ON worlds(status, votes_count DESC, active_play_seconds DESC);

CREATE INDEX IF NOT EXISTS idx_worlds_check_queue
  ON worlds(last_checked_at ASC);

CREATE INDEX IF NOT EXISTS idx_worlds_model
  ON worlds(ai_company, model_name, thinking_level);

CREATE TABLE IF NOT EXISTS world_votes (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  voter_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(world_id, voter_hash)
);

CREATE TABLE IF NOT EXISTS world_play_sessions (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL,
  seconds_counted INTEGER NOT NULL DEFAULT 0,
  last_ping_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(world_id, session_hash)
);

CREATE TABLE IF NOT EXISTS world_reports (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  reporter_hash TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(world_id, reporter_hash)
);

CREATE TABLE IF NOT EXISTS heartbeat_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checked_count INTEGER NOT NULL DEFAULT 0,
  online_count INTEGER NOT NULL DEFAULT 0,
  fading_count INTEGER NOT NULL DEFAULT 0,
  offline_count INTEGER NOT NULL DEFAULT 0,
  ran_at TEXT NOT NULL DEFAULT (datetime('now'))
);

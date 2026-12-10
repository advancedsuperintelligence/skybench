-- Blind A/B Arena Elo ratings and match history

CREATE TABLE IF NOT EXISTS arena_ratings (
  slug TEXT PRIMARY KEY,
  elo REAL NOT NULL DEFAULT 1500,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  ties INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS arena_matches (
  id TEXT PRIMARY KEY,
  slug_a TEXT NOT NULL,
  slug_b TEXT NOT NULL,
  winner TEXT NOT NULL,
  voter_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_arena_matches_voter_created
  ON arena_matches (voter_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_arena_matches_slugs
  ON arena_matches (slug_a, slug_b, created_at DESC);

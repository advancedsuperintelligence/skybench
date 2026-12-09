-- Human quick URL submissions and Creator Claim/Update/Removal requests

CREATE TABLE IF NOT EXISTS url_submissions (
  id TEXT PRIMARY KEY,
  world_url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  detected_title TEXT NOT NULL DEFAULT '',
  ai_company TEXT NOT NULL DEFAULT 'Other',
  model_name TEXT NOT NULL DEFAULT '',
  builder_handle TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  source_repo_url TEXT NOT NULL DEFAULT '',
  http_status INTEGER NOT NULL DEFAULT 0,
  iframe_allowed INTEGER NOT NULL DEFAULT 1,
  submitter_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_url_submissions_status_created
  ON url_submissions (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_url_submissions_hash_created
  ON url_submissions (submitter_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS creator_claims (
  id TEXT PRIMARY KEY,
  world_slug TEXT NOT NULL,
  claim_type TEXT NOT NULL DEFAULT 'claim',
  creator_handle TEXT NOT NULL,
  proof_contact TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  claimer_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_creator_claims_slug_created
  ON creator_claims (world_slug, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_creator_claims_hash_created
  ON creator_claims (claimer_hash, created_at DESC);

-- SkyBench v2 schema: builder-submitted gameplay screenshots, 100 MB initial download tracking,
-- streaming declarations, engine metadata, disputed screenshot reports, and play-weighted votes.

CREATE TABLE IF NOT EXISTS world_screenshots (
  world_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('hero', 'gameplay', 'thumb')),
  caption TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL,
  mime TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  b64 TEXT NOT NULL,
  PRIMARY KEY (world_id, idx),
  FOREIGN KEY (world_id) REFERENCES worlds(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_world_screenshots_world ON world_screenshots(world_id, idx);

ALTER TABLE worlds ADD COLUMN initial_download_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN streams_more_content INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN streaming_note TEXT NOT NULL DEFAULT '';
ALTER TABLE worlds ADD COLUMN engine TEXT NOT NULL DEFAULT '';
ALTER TABLE worlds ADD COLUMN disputed_reports INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN manifest_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE worlds ADD COLUMN played_votes_count INTEGER NOT NULL DEFAULT 0;

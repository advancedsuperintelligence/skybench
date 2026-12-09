-- SkyBench v2.2: Optional short looping MP4/WebM gameplay preview clip per world
ALTER TABLE worlds ADD COLUMN preview_clip_url TEXT NOT NULL DEFAULT '';

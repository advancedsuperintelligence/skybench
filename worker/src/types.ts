export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  WORLDS_HOST?: Fetcher;
  PUBLIC_ORIGIN?: string;
  WORLDS_HOST_ORIGIN?: string;
  SPONSOR_EMAIL?: string;
  CURATOR_KEY?: string;
}

export type WorldStatus = "online" | "fading" | "offline" | "quarantined";
export type ScreenshotRole = "hero" | "gameplay" | "thumb";

export interface InitialAssetInput {
  url: string;
  bytes: number;
}

export interface VerifiedAssetSummary {
  url: string;
  declared_bytes: number;
  verified_bytes: number;
  head_reported: boolean;
}

export interface ScreenshotInput {
  url: string;
  role: ScreenshotRole;
  caption?: string;
}

export interface ValidatedScreenshot {
  idx: number;
  role: ScreenshotRole;
  caption: string;
  source_url: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  sha256: string;
  b64: string;
}

export interface ScreenshotMeta {
  idx: number;
  role: ScreenshotRole;
  caption: string;
  width: number;
  height: number;
  bytes: number;
  url: string;
}

export interface WorldManifestInput {
  manifest_version?: number;
  slug?: string;
  title: string;
  tagline: string;
  description?: string;
  world_url: string;
  engine?: string;
  initial_assets?: InitialAssetInput[];
  streams_more_content?: boolean;
  streaming_note?: string;
  screenshots?: ScreenshotInput[];
  screenshots_are_real_gameplay?: boolean;
  video_url?: string;
  preview_clip_url?: string;
  builder_handle: string;
  ai_company: string;
  model_name: string;
  thinking_level: string;
  release_version: string;
  controls_hint?: string;
  tags?: string[];
  source_repo_url?: string;
  license_spdx?: string;
}

export interface ValidatedWorldBundle {
  manifest_version: number;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  world_url: string;
  manifest_url: string;
  engine: string;
  initial_download_bytes: number;
  initial_assets_verified: VerifiedAssetSummary[];
  streams_more_content: boolean;
  streaming_note: string;
  screenshots: ValidatedScreenshot[];
  warnings: string[];
  preview_url: string;
  preview_mime: string;
  preview_b64: string;
  preview_bytes: number;
  video_url: string;
  preview_clip_url?: string;
  builder_handle: string;
  ai_company: string;
  model_name: string;
  thinking_level: string;
  release_version: string;
  controls_hint: string;
  tags: string[];
  source_repo_url?: string;
  license_spdx?: string;
  content_hash: string;
  http_status: number;
  latency_ms: number;
}

export interface WorldRow {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  world_url: string;
  manifest_url: string;
  preview_url: string;
  preview_mime: string;
  preview_bytes: number;
  video_url: string;
  preview_clip_url?: string;
  builder_handle: string;
  ai_company: string;
  model_name: string;
  thinking_level: string;
  release_version: string;
  world_bytes: number;
  initial_download_bytes: number;
  streams_more_content: number;
  streaming_note: string;
  engine: string;
  disputed_reports: number;
  manifest_version: number;
  played_votes_count: number;
  controls_hint: string;
  tags_json: string;
  content_hash: string;
  status: WorldStatus;
  consecutive_misses: number;
  last_checked_at: string;
  last_online_at: string;
  last_http_status: number;
  last_latency_ms: number;
  votes_count: number;
  plays_count: number;
  active_play_seconds: number;
  reports_count: number;
  is_genesis: number;
  is_curated: number;
  source_repo_url: string;
  license_spdx: string;
  genesis_ring: number | null;
  genesis_slot: number | null;
  created_at: string;
  updated_at: string;
}

export interface PlacedSkyWorld {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  world_url: string;
  manifest_url: string;
  preview_endpoint: string;
  preview_bytes: number;
  screenshots: ScreenshotMeta[];
  video_url: string;
  preview_clip_url: string;
  builder_handle: string;
  ai_company: string;
  model_name: string;
  model_released_at: string;
  model_release_label: string;
  thinking_level: string;
  release_version: string;
  engine: string;
  initial_download_bytes: number;
  is_featherweight: boolean;
  streams_more_content: boolean;
  streaming_note: string;
  external_launch: boolean;
  external_reason: string;
  disputed: boolean;
  disputed_reports: number;
  controls_hint: string;
  tags: string[];
  status: WorldStatus;
  playable: boolean;
  consecutive_misses: number;
  last_checked_at: string;
  last_online_at: string;
  last_latency_ms: number;
  votes_count: number;
  played_votes_count: number;
  plays_count: number;
  active_play_seconds: number;
  score: number;
  efficiency_score: number;
  rank: number | null;
  ring: number;
  angle_deg: number;
  x: number;
  z: number;
  radius: number;
  cardinal_label: string;
  is_curated: boolean;
  source_repo_url: string;
  license_spdx: string;
  arena_elo: number;
  arena_wins: number;
  arena_losses: number;
  arena_ties: number;
  created_at: string;
}

export interface ArenaRatingRow {
  slug: string;
  elo: number;
  wins: number;
  losses: number;
  ties: number;
  updated_at: string;
}

export interface BlindBattleWorld {
  slug: string;
  title: string;
  tagline: string;
  world_url: string;
  preview_endpoint: string;
  preview_clip_url: string;
  screenshots: ScreenshotMeta[];
  initial_download_bytes: number;
  engine: string;
  controls_hint: string;
}

export interface BattleRevealWorld {
  slug: string;
  title: string;
  ai_company: string;
  model_name: string;
  model_release_label: string;
  thinking_level: string;
  engine: string;
  world_url: string;
  elo_before: number;
  elo_after: number;
  elo_delta: number;
  wins: number;
  losses: number;
  ties: number;
}

export interface ModelLeaderboardEntry {
  ai_company: string;
  model_name: string;
  model_released_at: string;
  model_release_label: string;
  thinking_level: string;
  release_version: string;
  worlds_count: number;
  online_count: number;
  ring1_count: number;
  featherweight_count: number;
  total_votes: number;
  total_plays: number;
  avg_initial_bytes: number;
  avg_score: number;
  efficiency_index: number;
  avg_arena_elo: number;
  arena_matches: number;
}

export interface PlazaStats {
  total_worlds: number;
  online_worlds: number;
  fading_worlds: number;
  proving_worlds: number;
  offline_worlds: number;
  featherweight_worlds: number;
  external_worlds: number;
  total_votes: number;
  total_plays: number;
  distinct_models: number;
  distinct_companies: number;
  last_heartbeat_at: string | null;
}

export interface PlazaSnapshot {
  generated_at: string;
  stats: PlazaStats;
  rings: Array<{ ring: number; label: string; radius: number; capacity: number }>;
  worlds: PlacedSkyWorld[];
  model_leaderboard: ModelLeaderboardEntry[];
}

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

export interface WorldManifestInput {
  slug?: string;
  title: string;
  tagline: string;
  description?: string;
  world_url: string;
  preview_url: string;
  video_url?: string;
  builder_handle: string;
  ai_company: string;
  model_name: string;
  thinking_level: string;
  release_version: string;
  controls_hint?: string;
  tags?: string[];
}

export interface ValidatedWorldBundle {
  slug: string;
  title: string;
  tagline: string;
  description: string;
  world_url: string;
  manifest_url: string;
  preview_url: string;
  preview_mime: string;
  preview_b64: string;
  preview_bytes: number;
  video_url: string;
  builder_handle: string;
  ai_company: string;
  model_name: string;
  thinking_level: string;
  release_version: string;
  world_bytes: number;
  is_pure_64kb: boolean;
  uses_external_cdn: boolean;
  cdn_libs: string[];
  controls_hint: string;
  tags: string[];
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
  builder_handle: string;
  ai_company: string;
  model_name: string;
  thinking_level: string;
  release_version: string;
  world_bytes: number;
  is_pure_64kb: number;
  uses_external_cdn: number;
  cdn_libs_json: string;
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
  video_url: string;
  builder_handle: string;
  ai_company: string;
  model_name: string;
  thinking_level: string;
  release_version: string;
  world_bytes: number;
  is_pure_64kb: boolean;
  uses_external_cdn: boolean;
  cdn_libs: string[];
  controls_hint: string;
  tags: string[];
  status: WorldStatus;
  playable: boolean;
  consecutive_misses: number;
  last_checked_at: string;
  last_online_at: string;
  last_latency_ms: number;
  votes_count: number;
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
  created_at: string;
}

export interface ModelLeaderboardEntry {
  ai_company: string;
  model_name: string;
  thinking_level: string;
  release_version: string;
  worlds_count: number;
  online_count: number;
  ring1_count: number;
  pure_64kb_count: number;
  total_votes: number;
  total_plays: number;
  avg_bytes: number;
  avg_score: number;
  efficiency_index: number;
}

export interface PlazaStats {
  total_worlds: number;
  online_worlds: number;
  fading_worlds: number;
  offline_worlds: number;
  pure_64kb_worlds: number;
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

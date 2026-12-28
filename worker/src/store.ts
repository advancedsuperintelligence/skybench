import type {
  ArenaRatingRow,
  BattleRevealWorld,
  BlindBattleWorld,
  ModelLeaderboardEntry,
  PlacedSkyWorld,
  PlazaSnapshot,
  PlazaStats,
  ScreenshotMeta,
  ScreenshotRole,
  ValidatedWorldBundle,
  WorldRow,
  WorldStatus,
} from "./types";
import { resolveModelRelease } from "./model_dates";
import { checkFrameHeaders, FEATHERWEIGHT_LIMIT_BYTES, FETCH_TIMEOUT_MS, type WorldFetchFn } from "./validator";

export const RING_CONFIGS = [
  { ring: 1, label: "Ring 1: Inner Crown (Top 7)", radius: 25, capacity: 7 },
  { ring: 2, label: "Ring 2: Contenders (Ranks 8 to 14)", radius: 44, capacity: 7 },
  { ring: 3, label: "Ring 3: Rising Horizon (Ranks 15 to 28)", radius: 64, capacity: 14 },
  { ring: 4, label: "Ring 4: Outer Archipelago (Ranks 29 to 49)", radius: 86, capacity: 21 },
];

/** Visual half-width (in world units) of an island portal + terrace for line-of-sight clearance math */
export function islandHalfWidthForRing(ring: number): number {
  if (ring === 1) return 4.0;
  if (ring === 2) return 3.7;
  return 3.5;
}

/** Angular half-width (in degrees) subtended by an island from the central observatory (0, 0) */
export function islandHalfAngleDeg(ring: number, radius: number): number {
  return (Math.atan2(islandHalfWidthForRing(ring), Math.max(1, radius)) * 180) / Math.PI;
}

function angularDistDeg(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return d;
}

export const PROVING_RING_NUM = 50;
export const OFFLINE_RING_NUM = 99;
export const RING1_VOTE_THRESHOLD = 3;
export const DISPUTED_REPORT_THRESHOLD = 3;
export const OFFLINE_MISS_THRESHOLD = 3;
export const HEARTBEAT_BATCH_SIZE = 20;

export function cardinalDirection(angleDeg: number): string {
  const norm = ((angleDeg % 360) + 360) % 360;
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round(norm / 22.5) % 16];
}

export function effectiveInitialBytes(row: Pick<WorldRow, "initial_download_bytes" | "world_bytes">): number {
  return row.initial_download_bytes > 0 ? row.initial_download_bytes : row.world_bytes;
}

export function computeWorldScore(row: WorldRow, nowMs = Date.now()): { score: number; efficiency: number } {
  const createdMs = Date.parse(row.created_at.replace(" ", "T") + (row.created_at.includes("Z") ? "" : "Z")) || nowMs;
  const ageHours = Math.max(0, (nowMs - createdMs) / 3_600_000);
  const freshness = ageHours < 72 ? Math.round(((72 - ageHours) / 72) * 8 * 10) / 10 : 0;
  const playScore = Math.min(row.active_play_seconds, 36_000) / 30;
  // Votes from players who played >= 60s count double
  const voteScore = row.votes_count * 10 + (row.played_votes_count || 0) * 10;
  const fadingPenalty = row.status === "fading" ? -3 : 0;
  const score = Math.max(0, Math.round((voteScore + playScore + freshness + fadingPenalty) * 10) / 10);
  // Informational efficiency: score per 10 MB of initial download
  const bytes = effectiveInitialBytes(row);
  const tenMb = Math.max(0.5, bytes / (10 * 1024 * 1024));
  const efficiency = Math.round(((score + 10) / tenMb) * 100) / 100;
  return { score, efficiency };
}

export function isDisputedWorld(row: Pick<WorldRow, "disputed_reports">): boolean {
  return (row.disputed_reports || 0) >= DISPUTED_REPORT_THRESHOLD;
}

export function isProvingWorld(
  row: Pick<WorldRow, "votes_count" | "is_genesis" | "is_curated" | "disputed_reports">
): boolean {
  if (isDisputedWorld(row)) return true;
  if (row.is_genesis || row.is_curated) return false;
  return row.votes_count < RING1_VOTE_THRESHOLD;
}

/**
 * Computes staggered 2D radial placements for all worlds:
 * - Ranked rings (1..N) for proven, non-disputed online/fading worlds
 * - Proving Rim (ring 50, dim cyan) for new worlds (< 3 upvotes) and disputed worlds
 * - Offline Drift Rim (ring 99) for hosts with >= 3 consecutive missed heartbeats
 */
export function layoutSkyWorlds(
  rows: WorldRow[],
  nowMs = Date.now(),
  screenshotsByWorld?: Map<string, ScreenshotMeta[]>,
  ratingsBySlug?: Map<string, ArenaRatingRow>
): {
  placed: PlacedSkyWorld[];
  rings: Array<{ ring: number; label: string; radius: number; capacity: number }>;
} {
  const activeRows = rows.filter((r) => r.status === "online" || r.status === "fading");
  const offlineRows = rows.filter((r) => r.status === "offline");

  const rankedRows = activeRows.filter((r) => !isProvingWorld(r));
  const provingRows = activeRows.filter((r) => isProvingWorld(r));

  const scoredRanked = rankedRows.map((row) => ({
    row,
    ...computeWorldScore(row, nowMs),
  }));

  scoredRanked.sort((a, b) => {
    // When votes or active play differ, live user engagement determines placement
    if (b.row.votes_count !== a.row.votes_count) return b.row.votes_count - a.row.votes_count;
    if (b.row.active_play_seconds !== a.row.active_play_seconds) {
      return b.row.active_play_seconds - a.row.active_play_seconds;
    }
    // Initial day-1 tiebreak before voting: Curated Spotlights lead Ring 1, then Genesis Ring 2
    if (b.row.is_curated !== a.row.is_curated) return b.row.is_curated - a.row.is_curated;
    const aGen = a.row.genesis_ring ?? 999;
    const bGen = b.row.genesis_ring ?? 999;
    if (aGen !== bGen) return aGen - bGen;
    const aSlot = a.row.genesis_slot ?? 999;
    const bSlot = b.row.genesis_slot ?? 999;
    if (aSlot !== bSlot) return aSlot - bSlot;
    if (b.score !== a.score) return b.score - a.score;
    return effectiveInitialBytes(a.row) - effectiveInitialBytes(b.row);
  });

  // Harmonic sightline-clear slot tables derived from Ring 1's 7-slot (51.43 deg) grid:
  // - Ring 1: k * 51.43 deg (half-angle ~9.1 deg)
  // - Ring 2: exact midpoints (k + 0.5) * 51.43 deg -> 25.7 deg clear of Ring 1 on both sides
  // - Ring 3: asymmetric sightline windows +14.5 deg / +36.9 deg inside each Ring 1 sector -> clear of Ring 1 AND Ring 2
  const r1Step = 360 / RING_CONFIGS[0].capacity;
  const ringSlotAngles = (ring: number, countInRing: number, capacity: number): number[] => {
    const allSlots: number[] = [];
    if (ring === 1) {
      for (let i = 0; i < capacity; i++) allSlots.push((i * r1Step) % 360);
    } else if (ring === 2) {
      for (let i = 0; i < capacity; i++) allSlots.push(((i + 0.5) * r1Step) % 360);
    } else if (ring === 3) {
      const sectors = RING_CONFIGS[0].capacity;
      for (let i = 0; i < sectors; i++) {
        allSlots.push((i * r1Step + 14.5) % 360);
        allSlots.push((i * r1Step + (r1Step - 14.5)) % 360);
      }
    } else {
      const step = 360 / capacity;
      const offset = (ring % 2) * (step / 2);
      for (let i = 0; i < capacity; i++) allSlots.push((i * step + offset) % 360);
    }

    // Spread sparse rings evenly across the precomputed sightline-clear slots
    const chosen: number[] = [];
    const n = Math.min(countInRing, allSlots.length);
    for (let slot = 0; slot < n; slot++) {
      const idx = n === allSlots.length ? slot : Math.floor((slot * allSlots.length) / n);
      chosen.push(Math.round(allSlots[idx] * 10) / 10);
    }
    return chosen;
  };

  // Pick clear sightline angles for outer rims (Proving / Offline) avoiding inner rings
  const pickClearOuterAngles = (
    count: number,
    outerRing: number,
    outerRadius: number,
    innerWorlds: PlacedSkyWorld[]
  ): number[] => {
    if (count <= 0) return [];
    const outerHalf = islandHalfAngleDeg(outerRing, outerRadius);
    const chosen: number[] = [];
    const candidates: Array<{ deg: number; margin: number }> = [];
    for (let d = 0; d < 360; d += 1) {
      let minMargin = 180;
      for (const w of innerWorlds) {
        const innerHalf = islandHalfAngleDeg(w.ring, w.radius);
        const margin = angularDistDeg(d, w.angle_deg) - (innerHalf + outerHalf);
        if (margin < minMargin) minMargin = margin;
      }
      candidates.push({ deg: d, margin: minMargin });
    }
    for (let i = 0; i < count; i++) {
      let bestDeg = (i * (360 / count)) % 360;
      let bestScore = -999;
      for (const c of candidates) {
        let peerMargin = 180;
        for (const prev of chosen) {
          const m = angularDistDeg(c.deg, prev) - outerHalf * 2.2;
          if (m < peerMargin) peerMargin = m;
        }
        const score = Math.min(c.margin, peerMargin);
        if (score > bestScore) {
          bestScore = score;
          bestDeg = c.deg;
        }
      }
      chosen.push(Math.round(bestDeg * 10) / 10);
    }
    return chosen;
  };

  const placed: PlacedSkyWorld[] = [];
  const usedRings: Array<{ ring: number; label: string; radius: number; capacity: number }> = [];

  let cursor = 0;
  let ringIdx = 0;
  let maxActiveRadius = 53;

  while (cursor < scoredRanked.length) {
    const cfg =
      RING_CONFIGS[ringIdx] || {
        ring: ringIdx + 1,
        label: `Ring ${ringIdx + 1}: Deep Sky`,
        radius: 86 + (ringIdx - 3) * 20,
        capacity: 21 + (ringIdx - 3) * 7,
      };
    usedRings.push(cfg);
    maxActiveRadius = Math.max(maxActiveRadius, cfg.radius);

    const remaining = scoredRanked.length - cursor;
    const countInRing = Math.min(cfg.capacity, remaining);
    const angles = ringSlotAngles(cfg.ring, countInRing, cfg.capacity);

    for (let slot = 0; slot < countInRing; slot++, cursor++) {
      const item = scoredRanked[cursor];
      const angleDeg = angles[slot];
      const rad = (angleDeg * Math.PI) / 180;
      const x = Math.round(Math.sin(rad) * cfg.radius * 100) / 100;
      const z = Math.round(-Math.cos(rad) * cfg.radius * 100) / 100;
      placed.push(
        toPlaced(
          item.row,
          item.score,
          item.efficiency,
          cursor + 1,
          cfg.ring,
          angleDeg,
          x,
          z,
          cfg.radius,
          screenshotsByWorld?.get(item.row.id) || [],
          ratingsBySlug?.get(item.row.slug)
        )
      );
    }
    ringIdx++;
  }

  // Always show at least 3 architectural ring guides even if sparse
  for (let i = usedRings.length; i < 3; i++) {
    usedRings.push(RING_CONFIGS[i]);
  }

  let outerRadius = maxActiveRadius;

  // Proving Rim (Ring 50): new worlds (< 3 upvotes) and disputed worlds
  if (provingRows.length > 0) {
    const provingRadius = outerRadius + 18;
    outerRadius = provingRadius;
    usedRings.push({
      ring: PROVING_RING_NUM,
      label: "Proving Rim (New & Disputed Worlds)",
      radius: provingRadius,
      capacity: Math.max(8, provingRows.length),
    });
    const provingAngles = pickClearOuterAngles(provingRows.length, PROVING_RING_NUM, provingRadius, placed);
    provingRows.forEach((row, idx) => {
      const angleDeg = provingAngles[idx];
      const rad = (angleDeg * Math.PI) / 180;
      const x = Math.round(Math.sin(rad) * provingRadius * 100) / 100;
      const z = Math.round(-Math.cos(rad) * provingRadius * 100) / 100;
      const { score, efficiency } = computeWorldScore(row, nowMs);
      placed.push(
        toPlaced(
          row,
          score,
          efficiency,
          null,
          PROVING_RING_NUM,
          angleDeg,
          x,
          z,
          provingRadius,
          screenshotsByWorld?.get(row.id) || [],
          ratingsBySlug?.get(row.slug)
        )
      );
    });
  }

  // Offline Drift Rim (Ring 99)
  if (offlineRows.length > 0) {
    const offlineRadius = outerRadius + 20;
    usedRings.push({
      ring: OFFLINE_RING_NUM,
      label: "Offline Drift Rim (Sleeping Hosts)",
      radius: offlineRadius,
      capacity: Math.max(8, offlineRows.length),
    });
    const offlineAngles = pickClearOuterAngles(offlineRows.length, OFFLINE_RING_NUM, offlineRadius, placed);
    offlineRows.forEach((row, idx) => {
      const angleDeg = offlineAngles[idx];
      const rad = (angleDeg * Math.PI) / 180;
      const x = Math.round(Math.sin(rad) * offlineRadius * 100) / 100;
      const z = Math.round(-Math.cos(rad) * offlineRadius * 100) / 100;
      const { score, efficiency } = computeWorldScore(row, nowMs);
      placed.push(
        toPlaced(
          row,
          score,
          efficiency,
          null,
          OFFLINE_RING_NUM,
          angleDeg,
          x,
          z,
          offlineRadius,
          screenshotsByWorld?.get(row.id) || [],
          ratingsBySlug?.get(row.slug)
        )
      );
    });
  }

  return { placed, rings: usedRings };
}

function safeJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function classifyExternalLaunch(
  row: Pick<WorldRow, "world_url" | "streaming_note" | "initial_download_bytes" | "world_bytes">,
  tags: string[]
): { external_launch: boolean; external_reason: string } {
  const url = String(row.world_url || "");
  const note = String(row.streaming_note || "");
  const lowerTags = tags.map((t) => t.toLowerCase());
  const isClaude = /^https:\/\/(www\.)?claude\.ai\//i.test(url) || lowerTags.includes("claude-artifact");
  const isItch = /\.itch\.io\b/i.test(url) || lowerTags.includes("itch-io");
  const isKnownExternalHost = /^https:\/\/(www\.)?(ovrflo\.studio|spawn\.co)\//i.test(url);
  const isTaggedExternal = lowerTags.includes("external-launch") || /opens in new tab/i.test(note);
  const isHeavy = lowerTags.includes("heavy-download") || effectiveInitialBytes(row) > 100 * 1024 * 1024;

  if (!isClaude && !isItch && !isKnownExternalHost && !isTaggedExternal) {
    return { external_launch: false, external_reason: "" };
  }
  if (isClaude) return { external_launch: true, external_reason: "Claude Artifact" };
  if (isItch) return { external_launch: true, external_reason: "itch.io Host" };
  if (isHeavy) return { external_launch: true, external_reason: "Heavy World (>100 MB)" };
  return { external_launch: true, external_reason: "Host Blocks Iframe" };
}

function toPlaced(
  row: WorldRow,
  score: number,
  efficiency: number,
  rank: number | null,
  ring: number,
  angleDeg: number,
  x: number,
  z: number,
  radius: number,
  screenshots: ScreenshotMeta[],
  rating?: ArenaRatingRow
): PlacedSkyWorld {
  const playable = row.status === "online" || row.status === "fading";
  const initialBytes = effectiveInitialBytes(row);
  const rel = resolveModelRelease(row.ai_company, row.model_name, row.created_at);
  const tags = safeJsonArray(row.tags_json);
  const ext = classifyExternalLaunch(row, tags);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    tagline: row.tagline,
    description: row.description,
    world_url: row.world_url,
    manifest_url: row.manifest_url,
    preview_endpoint: `/api/preview/${encodeURIComponent(row.slug)}?v=${encodeURIComponent(row.content_hash || "1")}`,
    preview_bytes: row.preview_bytes,
    screenshots,
    video_url: row.video_url,
    preview_clip_url: row.preview_clip_url || "",
    builder_handle: row.builder_handle,
    ai_company: row.ai_company,
    model_name: row.model_name,
    model_released_at: rel.released_at,
    model_release_label: rel.label,
    thinking_level: row.thinking_level,
    release_version: row.release_version,
    engine: row.engine || "WebGL / Three.js",
    initial_download_bytes: initialBytes,
    is_featherweight: initialBytes > 0 && initialBytes <= FEATHERWEIGHT_LIMIT_BYTES,
    streams_more_content: Boolean(row.streams_more_content),
    streaming_note: row.streaming_note || "",
    external_launch: ext.external_launch,
    external_reason: ext.external_reason,
    disputed: isDisputedWorld(row),
    disputed_reports: row.disputed_reports || 0,
    controls_hint: row.controls_hint,
    tags,
    status: row.status,
    playable,
    consecutive_misses: row.consecutive_misses,
    last_checked_at: row.last_checked_at,
    last_online_at: row.last_online_at,
    last_latency_ms: row.last_latency_ms,
    votes_count: row.votes_count,
    played_votes_count: row.played_votes_count || 0,
    plays_count: row.plays_count,
    active_play_seconds: row.active_play_seconds,
    score,
    efficiency_score: efficiency,
    rank,
    ring,
    angle_deg: Math.round(angleDeg * 10) / 10,
    x,
    z,
    radius,
    cardinal_label: cardinalDirection(angleDeg),
    is_curated: Boolean(row.is_curated),
    source_repo_url: row.source_repo_url || "",
    license_spdx: row.license_spdx || "",
    arena_elo: Math.round(rating?.elo ?? 1500),
    arena_wins: rating?.wins ?? 0,
    arena_losses: rating?.losses ?? 0,
    arena_ties: rating?.ties ?? 0,
    created_at: row.created_at,
  };
}

export function buildModelLeaderboard(worlds: PlacedSkyWorld[]): ModelLeaderboardEntry[] {
  const groups = new Map<string, PlacedSkyWorld[]>();
  for (const w of worlds) {
    const key = `${w.ai_company}|||${w.model_name}|||${w.thinking_level}|||${w.release_version}`;
    const list = groups.get(key) || [];
    list.push(w);
    groups.set(key, list);
  }

  const out: ModelLeaderboardEntry[] = [];
  for (const list of groups.values()) {
    const first = list[0];
    const online = list.filter((w) => w.playable);
    const totalVotes = list.reduce((s, w) => s + w.votes_count, 0);
    const totalPlays = list.reduce((s, w) => s + w.plays_count, 0);
    const avgBytes = Math.round(list.reduce((s, w) => s + w.initial_download_bytes, 0) / list.length);
    const avgScore = Math.round((list.reduce((s, w) => s + w.score, 0) / list.length) * 10) / 10;
    const eff = Math.round((list.reduce((s, w) => s + w.efficiency_score, 0) / list.length) * 100) / 100;
    const avgElo = Math.round(list.reduce((s, w) => s + (w.arena_elo || 1500), 0) / list.length);
    const arenaMatches = list.reduce(
      (s, w) => s + (w.arena_wins || 0) + (w.arena_losses || 0) + (w.arena_ties || 0),
      0
    );
    out.push({
      ai_company: first.ai_company,
      model_name: first.model_name,
      model_released_at: first.model_released_at,
      model_release_label: first.model_release_label,
      thinking_level: first.thinking_level,
      release_version: first.release_version,
      worlds_count: list.length,
      online_count: online.length,
      ring1_count: list.filter((w) => w.ring === 1).length,
      featherweight_count: list.filter((w) => w.is_featherweight).length,
      total_votes: totalVotes,
      total_plays: totalPlays,
      avg_initial_bytes: avgBytes,
      avg_score: avgScore,
      efficiency_index: eff,
      avg_arena_elo: avgElo,
      arena_matches: arenaMatches,
    });
  }

  out.sort((a, b) => {
    if (b.ring1_count !== a.ring1_count) return b.ring1_count - a.ring1_count;
    if (b.avg_score !== a.avg_score) return b.avg_score - a.avg_score;
    if (b.total_votes !== a.total_votes) return b.total_votes - a.total_votes;
    return b.efficiency_index - a.efficiency_index;
  });
  return out;
}

export async function loadPlazaSnapshot(db: D1Database): Promise<PlazaSnapshot> {
  const [rowsRes, shotsRes, hbRow, ratingsRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, slug, title, tagline, description, world_url, manifest_url, preview_url,
                preview_mime, preview_bytes, video_url, preview_clip_url, builder_handle, ai_company, model_name,
                thinking_level, release_version, world_bytes, initial_download_bytes,
                streams_more_content, streaming_note, engine, disputed_reports, manifest_version,
                played_votes_count, controls_hint, tags_json, content_hash, status, consecutive_misses,
                last_checked_at, last_online_at, last_http_status, last_latency_ms,
                votes_count, plays_count, active_play_seconds, reports_count,
                is_genesis, is_curated, source_repo_url, license_spdx, genesis_ring, genesis_slot, created_at, updated_at
         FROM worlds
         WHERE status != 'quarantined'
         ORDER BY votes_count DESC, created_at ASC`
      )
      .all<WorldRow>(),
    db
      .prepare(
        `SELECT ws.world_id, w.slug, ws.idx, ws.role, ws.caption, ws.width, ws.height, ws.bytes, ws.sha256
         FROM world_screenshots ws
         JOIN worlds w ON w.id = ws.world_id
         WHERE w.status != 'quarantined'
         ORDER BY ws.world_id, ws.idx ASC`
      )
      .all<{
        world_id: string;
        slug: string;
        idx: number;
        role: ScreenshotRole;
        caption: string;
        width: number;
        height: number;
        bytes: number;
        sha256: string;
      }>(),
    db.prepare(`SELECT ran_at FROM heartbeat_runs ORDER BY id DESC LIMIT 1`).first<{ ran_at: string }>(),
    db
      .prepare(`SELECT slug, elo, wins, losses, ties, updated_at FROM arena_ratings`)
      .all<ArenaRatingRow>()
      .catch(() => ({ results: [] as ArenaRatingRow[] })),
  ]);

  const rows = rowsRes.results || [];
  const shotsMap = new Map<string, ScreenshotMeta[]>();
  for (const s of shotsRes.results || []) {
    const arr = shotsMap.get(s.world_id) || [];
    arr.push({
      idx: s.idx,
      role: s.role,
      caption: s.caption,
      width: s.width,
      height: s.height,
      bytes: s.bytes,
      url: `/api/shot/${encodeURIComponent(s.slug)}/${s.idx}?v=${encodeURIComponent(s.sha256.slice(0, 12))}`,
    });
    shotsMap.set(s.world_id, arr);
  }

  const ratingsMap = new Map<string, ArenaRatingRow>();
  for (const r of ratingsRes.results || []) {
    ratingsMap.set(r.slug, r);
  }

  const { placed, rings } = layoutSkyWorlds(rows, Date.now(), shotsMap, ratingsMap);
  const model_leaderboard = buildModelLeaderboard(placed);

  const companies = new Set(placed.map((w) => w.ai_company));
  const stats: PlazaStats = {
    total_worlds: placed.length,
    online_worlds: placed.filter((w) => w.status === "online").length,
    fading_worlds: placed.filter((w) => w.status === "fading").length,
    proving_worlds: placed.filter((w) => w.ring === PROVING_RING_NUM).length,
    offline_worlds: placed.filter((w) => w.status === "offline").length,
    featherweight_worlds: placed.filter((w) => w.is_featherweight).length,
    external_worlds: placed.filter((w) => w.external_launch).length,
    total_votes: placed.reduce((s, w) => s + w.votes_count, 0),
    total_plays: placed.reduce((s, w) => s + w.plays_count, 0),
    distinct_models: model_leaderboard.length,
    distinct_companies: companies.size,
    last_heartbeat_at: hbRow?.ran_at ?? null,
  };

  return {
    generated_at: new Date().toISOString(),
    stats,
    rings,
    worlds: placed,
    model_leaderboard,
  };
}

export async function upsertValidatedWorld(
  db: D1Database,
  bundle: ValidatedWorldBundle,
  meta?: {
    is_genesis?: boolean;
    is_curated?: boolean;
    genesis_ring?: number | null;
    genesis_slot?: number | null;
    force_status?: WorldStatus;
    force_misses?: number;
  }
): Promise<{ id: string; slug: string; created: boolean }> {
  const existing = await db
    .prepare(`SELECT id, slug FROM worlds WHERE slug = ? OR world_url = ? LIMIT 1`)
    .bind(bundle.slug, bundle.world_url)
    .first<{ id: string; slug: string }>();

  const id = existing?.id || `w_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const status: WorldStatus = meta?.force_status || "online";
  const misses = meta?.force_misses ?? 0;

  if (existing) {
    await db
      .prepare(
        `UPDATE worlds SET
           title = ?, tagline = ?, description = ?, world_url = ?, manifest_url = ?,
           preview_url = ?, preview_mime = ?, preview_b64 = ?, preview_bytes = ?, video_url = ?, preview_clip_url = ?,
           builder_handle = ?, ai_company = ?, model_name = ?, thinking_level = ?, release_version = ?,
           world_bytes = ?, is_pure_64kb = 0, uses_external_cdn = 0, cdn_libs_json = '[]',
           initial_download_bytes = ?, streams_more_content = ?, streaming_note = ?, engine = ?,
           manifest_version = 2, disputed_reports = 0,
           controls_hint = ?, tags_json = ?, content_hash = ?,
           status = ?, consecutive_misses = ?, last_checked_at = datetime('now'),
           last_online_at = CASE WHEN ? = 'online' THEN datetime('now') ELSE last_online_at END,
           last_http_status = ?, last_latency_ms = ?,
           is_genesis = COALESCE(?, is_genesis),
           is_curated = COALESCE(?, is_curated),
           source_repo_url = ?,
           license_spdx = ?,
           genesis_ring = COALESCE(?, genesis_ring),
           genesis_slot = COALESCE(?, genesis_slot),
           updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        bundle.title,
        bundle.tagline,
        bundle.description,
        bundle.world_url,
        bundle.manifest_url,
        bundle.preview_url,
        bundle.preview_mime,
        bundle.preview_b64,
        bundle.preview_bytes,
        bundle.video_url,
        bundle.preview_clip_url || "",
        bundle.builder_handle,
        bundle.ai_company,
        bundle.model_name,
        bundle.thinking_level,
        bundle.release_version,
        bundle.initial_download_bytes,
        bundle.initial_download_bytes,
        bundle.streams_more_content ? 1 : 0,
        bundle.streaming_note,
        bundle.engine,
        bundle.controls_hint,
        JSON.stringify(bundle.tags),
        bundle.content_hash,
        status,
        misses,
        status,
        bundle.http_status,
        bundle.latency_ms,
        meta?.is_genesis !== undefined ? (meta.is_genesis ? 1 : 0) : null,
        meta?.is_curated !== undefined ? (meta.is_curated ? 1 : 0) : null,
        bundle.source_repo_url || "",
        bundle.license_spdx || "",
        meta?.genesis_ring ?? null,
        meta?.genesis_slot ?? null,
        id
      )
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO worlds (
           id, slug, title, tagline, description, world_url, manifest_url,
           preview_url, preview_mime, preview_b64, preview_bytes, video_url, preview_clip_url,
           builder_handle, ai_company, model_name, thinking_level, release_version,
           world_bytes, is_pure_64kb, uses_external_cdn, cdn_libs_json,
           initial_download_bytes, streams_more_content, streaming_note, engine,
           manifest_version, disputed_reports, played_votes_count,
           controls_hint, tags_json, content_hash, status, consecutive_misses,
           last_http_status, last_latency_ms, is_genesis, is_curated, source_repo_url, license_spdx, genesis_ring, genesis_slot
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, '[]', ?, ?, ?, ?, 2, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        bundle.slug,
        bundle.title,
        bundle.tagline,
        bundle.description,
        bundle.world_url,
        bundle.manifest_url,
        bundle.preview_url,
        bundle.preview_mime,
        bundle.preview_b64,
        bundle.preview_bytes,
        bundle.video_url,
        bundle.preview_clip_url || "",
        bundle.builder_handle,
        bundle.ai_company,
        bundle.model_name,
        bundle.thinking_level,
        bundle.release_version,
        bundle.initial_download_bytes,
        bundle.initial_download_bytes,
        bundle.streams_more_content ? 1 : 0,
        bundle.streaming_note,
        bundle.engine,
        bundle.controls_hint,
        JSON.stringify(bundle.tags),
        bundle.content_hash,
        status,
        misses,
        bundle.http_status,
        bundle.latency_ms,
        meta?.is_genesis ? 1 : 0,
        meta?.is_curated ? 1 : 0,
        bundle.source_repo_url || "",
        bundle.license_spdx || "",
        meta?.genesis_ring ?? null,
        meta?.genesis_slot ?? null
      )
      .run();
  }

  // Replace stored screenshots atomically
  const stmts: D1PreparedStatement[] = [
    db.prepare(`DELETE FROM world_screenshots WHERE world_id = ?`).bind(id),
    ...bundle.screenshots.map((s) =>
      db
        .prepare(
          `INSERT INTO world_screenshots (world_id, idx, role, caption, source_url, mime, width, height, bytes, sha256, b64)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, s.idx, s.role, s.caption, s.source_url, s.mime, s.width, s.height, s.bytes, s.sha256, s.b64)
    ),
  ];
  await db.batch(stmts);

  return { id, slug: existing?.slug || bundle.slug, created: !existing };
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function loadScreenshotBlob(
  db: D1Database,
  slug: string,
  idx: number
): Promise<{ mime: string; bytes: Uint8Array; hash: string } | null> {
  const row = await db
    .prepare(
      `SELECT ws.mime, ws.b64, ws.sha256
       FROM world_screenshots ws
       JOIN worlds w ON w.id = ws.world_id
       WHERE w.slug = ? AND ws.idx = ?
       LIMIT 1`
    )
    .bind(slug, idx)
    .first<{ mime: string; b64: string; sha256: string }>();
  if (!row || !row.b64) return null;
  return { mime: row.mime || "image/webp", bytes: decodeBase64Bytes(row.b64), hash: row.sha256.slice(0, 16) };
}

export async function loadPreviewBlob(
  db: D1Database,
  slug: string
): Promise<{ mime: string; bytes: Uint8Array; hash: string } | null> {
  // Prefer optional thumb (idx=9), then hero (idx=0), then legacy preview_b64
  const shot = await db
    .prepare(
      `SELECT ws.mime, ws.b64, ws.sha256
       FROM world_screenshots ws
       JOIN worlds w ON w.id = ws.world_id
       WHERE w.slug = ? AND ws.idx IN (9, 0)
       ORDER BY ws.idx DESC
       LIMIT 1`
    )
    .bind(slug)
    .first<{ mime: string; b64: string; sha256: string }>();
  if (shot && shot.b64) {
    return { mime: shot.mime || "image/webp", bytes: decodeBase64Bytes(shot.b64), hash: shot.sha256.slice(0, 16) };
  }
  const row = await db
    .prepare(`SELECT preview_mime, preview_b64, content_hash FROM worlds WHERE slug = ? LIMIT 1`)
    .bind(slug)
    .first<{ preview_mime: string; preview_b64: string; content_hash: string }>();
  if (!row || !row.preview_b64) return null;
  return { mime: row.preview_mime || "image/webp", bytes: decodeBase64Bytes(row.preview_b64), hash: row.content_hash || "1" };
}

export async function recordWorldVote(
  db: D1Database,
  slug: string,
  voterHash: string,
  sessionHash?: string
): Promise<{ ok: boolean; already_voted?: boolean; votes_count?: number; play_weighted?: boolean; error?: string }> {
  const w = await db.prepare(`SELECT id, status, votes_count FROM worlds WHERE slug = ?`).bind(slug).first<{
    id: string;
    status: WorldStatus;
    votes_count: number;
  }>();
  if (!w) return { ok: false, error: "World not found." };
  if (w.status === "offline" || w.status === "quarantined") {
    return { ok: false, error: "Cannot upvote an offline or quarantined world." };
  }
  const existing = await db
    .prepare(`SELECT id FROM world_votes WHERE world_id = ? AND voter_hash = ?`)
    .bind(w.id, voterHash)
    .first();
  if (existing) {
    return { ok: true, already_voted: true, votes_count: w.votes_count };
  }

  let playWeighted = false;
  if (sessionHash) {
    const sess = await db
      .prepare(`SELECT seconds_counted FROM world_play_sessions WHERE world_id = ? AND session_hash = ? LIMIT 1`)
      .bind(w.id, sessionHash)
      .first<{ seconds_counted: number }>();
    if (sess && sess.seconds_counted >= 60) playWeighted = true;
  }

  await db.batch([
    db
      .prepare(`INSERT INTO world_votes (id, world_id, voter_hash) VALUES (?, ?, ?)`)
      .bind(`v_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`, w.id, voterHash),
    db
      .prepare(
        `UPDATE worlds SET
           votes_count = votes_count + 1,
           played_votes_count = played_votes_count + ?,
           updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(playWeighted ? 1 : 0, w.id),
  ]);
  return { ok: true, already_voted: false, votes_count: w.votes_count + 1, play_weighted: playWeighted };
}

export async function recordPlayHeartbeat(
  db: D1Database,
  slug: string,
  sessionHash: string,
  deltaSeconds: number
): Promise<{ ok: boolean; plays_count?: number; active_play_seconds?: number; error?: string }> {
  const w = await db
    .prepare(`SELECT id, status, plays_count, active_play_seconds FROM worlds WHERE slug = ?`)
    .bind(slug)
    .first<{ id: string; status: WorldStatus; plays_count: number; active_play_seconds: number }>();
  if (!w) return { ok: false, error: "World not found." };
  if (w.status === "offline" || w.status === "quarantined") {
    return { ok: false, error: "World is offline." };
  }

  const clamped = Math.max(0, Math.min(30, Math.round(deltaSeconds)));
  const existing = await db
    .prepare(`SELECT id, seconds_counted FROM world_play_sessions WHERE world_id = ? AND session_hash = ?`)
    .bind(w.id, sessionHash)
    .first<{ id: string; seconds_counted: number }>();

  if (!existing) {
    await db.batch([
      db
        .prepare(`INSERT INTO world_play_sessions (id, world_id, session_hash, seconds_counted) VALUES (?, ?, ?, ?)`)
        .bind(`ps_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`, w.id, sessionHash, clamped),
      db
        .prepare(
          `UPDATE worlds SET plays_count = plays_count + 1, active_play_seconds = active_play_seconds + ? WHERE id = ?`
        )
        .bind(clamped, w.id),
    ]);
    return { ok: true, plays_count: w.plays_count + 1, active_play_seconds: w.active_play_seconds + clamped };
  }

  const remaining = Math.max(0, 180 - existing.seconds_counted);
  const add = Math.min(clamped, remaining);
  if (add > 0) {
    await db.batch([
      db
        .prepare(
          `UPDATE world_play_sessions SET seconds_counted = seconds_counted + ?, last_ping_at = datetime('now') WHERE id = ?`
        )
        .bind(add, existing.id),
      db.prepare(`UPDATE worlds SET active_play_seconds = active_play_seconds + ? WHERE id = ?`).bind(add, w.id),
    ]);
  }
  return { ok: true, plays_count: w.plays_count, active_play_seconds: w.active_play_seconds + add };
}

export async function recordWorldReport(
  db: D1Database,
  slug: string,
  reporterHash: string,
  reason: string,
  category?: string
): Promise<{ ok: boolean; reports_count?: number; disputed_reports?: number; error?: string }> {
  const w = await db
    .prepare(`SELECT id, reports_count, disputed_reports FROM worlds WHERE slug = ?`)
    .bind(slug)
    .first<{ id: string; reports_count: number; disputed_reports: number }>();
  if (!w) return { ok: false, error: "World not found." };
  const cleanReason = reason.trim().slice(0, 240) || "Reported by visitor";
  const existing = await db
    .prepare(`SELECT id FROM world_reports WHERE world_id = ? AND reporter_hash = ?`)
    .bind(w.id, reporterHash)
    .first();
  if (existing) {
    return { ok: true, reports_count: w.reports_count, disputed_reports: w.disputed_reports };
  }

  const isScreenshotDispute =
    category === "screenshots" || /screenshot|do not match|fake|mislead/i.test(cleanReason);
  const newCount = w.reports_count + 1;
  const newDisputed = w.disputed_reports + (isScreenshotDispute ? 1 : 0);

  await db.batch([
    db
      .prepare(`INSERT INTO world_reports (id, world_id, reporter_hash, reason) VALUES (?, ?, ?, ?)`)
      .bind(`rep_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`, w.id, reporterHash, cleanReason),
    db
      .prepare(
        `UPDATE worlds SET
           reports_count = ?,
           disputed_reports = ?,
           status = CASE WHEN is_genesis = 0 AND is_curated = 0 AND ? >= 5 THEN 'quarantined' ELSE status END
         WHERE id = ?`
      )
      .bind(newCount, newDisputed, newCount, w.id),
  ]);
  return { ok: true, reports_count: newCount, disputed_reports: newDisputed };
}

export async function pingSingleWorld(
  db: D1Database,
  row: { id: string; slug: string; world_url: string; consecutive_misses: number; status: WorldStatus; streaming_note?: string },
  fetcher: WorldFetchFn = fetch
): Promise<{ slug: string; status: WorldStatus; misses: number; http_status: number; latency_ms: number }> {
  const t0 = Date.now();
  let ok = false;
  let httpStatus = 0;

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), Math.min(4500, FETCH_TIMEOUT_MS));
  try {
    let res = await fetcher(row.world_url, {
      method: "HEAD",
      redirect: "follow",
      signal: ac.signal,
      headers: { "User-Agent": "SkyBenchHeartbeat/2.0" },
    });
    if (res.status === 405 || res.status === 501) {
      res = await fetcher(row.world_url, {
        method: "GET",
        redirect: "follow",
        signal: ac.signal,
        headers: { "User-Agent": "SkyBenchHeartbeat/2.0" },
      });
    }
    httpStatus = res.status;
    if (res.ok) {
      const opensInNewTab =
        /^https:\/\/(www\.)?(claude\.ai|ovrflo\.studio|spawn\.co)\//i.test(row.world_url || "") ||
        /opens in new tab/i.test(row.streaming_note || "");
      const frameErrs = opensInNewTab ? [] : checkFrameHeaders(res.headers);
      ok = frameErrs.length === 0;
    }
  } catch {
    ok = false;
  } finally {
    clearTimeout(timer);
  }

  const latency = Math.max(1, Date.now() - t0);
  const newMisses = ok ? 0 : row.consecutive_misses + 1;
  let newStatus: WorldStatus = "online";
  if (!ok) {
    newStatus = newMisses >= OFFLINE_MISS_THRESHOLD ? "offline" : "fading";
  }

  await db
    .prepare(
      `UPDATE worlds SET
         status = ?,
         consecutive_misses = ?,
         last_checked_at = datetime('now'),
         last_online_at = CASE WHEN ? = 'online' THEN datetime('now') ELSE last_online_at END,
         last_http_status = ?,
         last_latency_ms = ?
       WHERE id = ?`
    )
    .bind(newStatus, newMisses, newStatus, httpStatus, latency, row.id)
    .run();

  return { slug: row.slug, status: newStatus, misses: newMisses, http_status: httpStatus, latency_ms: latency };
}

export async function runStaggeredHeartbeatBatch(
  db: D1Database,
  limit = HEARTBEAT_BATCH_SIZE,
  fetcher: WorldFetchFn = fetch
): Promise<{ checked: number; online: number; fading: number; offline: number }> {
  const candidates = await db
    .prepare(
      `SELECT id, slug, world_url, consecutive_misses, status, streaming_note
       FROM worlds
       WHERE status != 'quarantined'
       ORDER BY last_checked_at ASC
       LIMIT ?`
    )
    .bind(Math.max(1, Math.min(25, limit)))
    .all<{ id: string; slug: string; world_url: string; consecutive_misses: number; status: WorldStatus; streaming_note: string }>();

  const rows = candidates.results || [];
  let online = 0;
  let fading = 0;
  let offline = 0;

  for (let i = 0; i < rows.length; i += 5) {
    const slice = rows.slice(i, i + 5);
    const results = await Promise.all(slice.map((r) => pingSingleWorld(db, r, fetcher)));
    for (const r of results) {
      if (r.status === "online") online++;
      else if (r.status === "fading") fading++;
      else offline++;
    }
  }

  await db
    .prepare(`INSERT INTO heartbeat_runs (checked_count, online_count, fading_count, offline_count) VALUES (?, ?, ?, ?)`)
    .bind(rows.length, online, fading, offline)
    .run();

  return { checked: rows.length, online, fading, offline };
}

export const ARENA_DEFAULT_ELO = 1500;
export const ARENA_ELO_K = 24;

export function computeEloUpdate(
  eloA: number,
  eloB: number,
  winner: "a" | "b" | "tie",
  k = ARENA_ELO_K
): { newEloA: number; newEloB: number; deltaA: number; deltaB: number } {
  const expectedA = 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
  const expectedB = 1 - expectedA;
  const scoreA = winner === "a" ? 1 : winner === "b" ? 0 : 0.5;
  const scoreB = 1 - scoreA;
  const newEloA = Math.round((eloA + k * (scoreA - expectedA)) * 10) / 10;
  const newEloB = Math.round((eloB + k * (scoreB - expectedB)) * 10) / 10;
  const deltaA = Math.round(newEloA) - Math.round(eloA);
  const deltaB = Math.round(newEloB) - Math.round(eloB);
  return { newEloA, newEloB, deltaA, deltaB };
}

export function toBlindBattleWorld(w: PlacedSkyWorld): BlindBattleWorld {
  return {
    slug: w.slug,
    title: w.title,
    tagline: w.tagline,
    world_url: w.world_url,
    preview_endpoint: w.preview_endpoint,
    preview_clip_url: w.preview_clip_url,
    screenshots: w.screenshots,
    initial_download_bytes: w.initial_download_bytes,
    engine: w.engine,
    controls_hint: w.controls_hint,
  };
}

function pickWeighted<T>(items: T[], weightFn: (item: T) => number, rng = Math.random): T {
  let total = 0;
  for (const it of items) total += Math.max(0.01, weightFn(it));
  let r = rng() * total;
  for (const it of items) {
    r -= Math.max(0.01, weightFn(it));
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

export function pickBattlePair(
  worlds: PlacedSkyWorld[],
  excludeSlugs: string[] = [],
  rng = Math.random
): { world_a: BlindBattleWorld; world_b: BlindBattleWorld } | null {
  const playable = worlds.filter((w) => w.playable && !w.external_launch);
  if (playable.length < 2) return null;

  const excl = new Set(excludeSlugs.map((s) => s.toLowerCase()));
  const filtered = playable.filter((w) => !excl.has(w.slug.toLowerCase()));
  const pool = filtered.length >= 2 ? filtered : playable;

  // Bias toward worlds that have looping MP4 preview clips
  const worldA = pickWeighted(pool, (w) => (w.preview_clip_url ? 5 : 1), rng);
  const others = pool.filter((w) => w.slug !== worldA.slug);

  // Bias opponent toward different AI company / model AND having a preview clip
  const worldB = pickWeighted(
    others,
    (w) => {
      let weight = w.preview_clip_url ? 5 : 1;
      if (w.ai_company.toLowerCase() !== worldA.ai_company.toLowerCase()) {
        weight *= 4;
      } else if (w.model_name.toLowerCase() !== worldA.model_name.toLowerCase()) {
        weight *= 2;
      }
      return weight;
    },
    rng
  );

  // Randomize A/B side assignment
  if (rng() < 0.5) {
    return { world_a: toBlindBattleWorld(worldB), world_b: toBlindBattleWorld(worldA) };
  }
  return { world_a: toBlindBattleWorld(worldA), world_b: toBlindBattleWorld(worldB) };
}

export async function recordBattleVote(
  db: D1Database,
  slugA: string,
  slugB: string,
  winner: "a" | "b" | "tie",
  voterHash: string
): Promise<{
  ok: boolean;
  status?: number;
  error?: string;
  match_id?: string;
  winner?: "a" | "b" | "tie";
  world_a?: BattleRevealWorld;
  world_b?: BattleRevealWorld;
}> {
  const cleanA = slugA.trim().toLowerCase();
  const cleanB = slugB.trim().toLowerCase();
  if (!cleanA || !cleanB || cleanA === cleanB) {
    return { ok: false, status: 400, error: "Two distinct worlds are required for a battle vote." };
  }
  if (winner !== "a" && winner !== "b" && winner !== "tie") {
    return { ok: false, status: 400, error: "Winner must be 'a', 'b', or 'tie'." };
  }

  // Rate limit: max 60 battle votes per hour per voter_hash, plus 60s cooldown on identical pair
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const minAgo = new Date(Date.now() - 60_000).toISOString();
  const [recentCount, dupPair] = await Promise.all([
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM arena_matches WHERE voter_hash = ? AND created_at > ?`)
      .bind(voterHash, hourAgo)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT id FROM arena_matches
         WHERE voter_hash = ? AND created_at > ?
           AND ((slug_a = ? AND slug_b = ?) OR (slug_a = ? AND slug_b = ?))
         LIMIT 1`
      )
      .bind(voterHash, minAgo, cleanA, cleanB, cleanB, cleanA)
      .first<{ id: string }>(),
  ]);

  if ((recentCount?.cnt || 0) >= 60) {
    return { ok: false, status: 429, error: "Battle vote rate limit reached (60/hour). Please try again shortly." };
  }
  if (dupPair) {
    return { ok: false, status: 429, error: "You already voted on this exact matchup. Click Next Matchup!" };
  }

  const [wA, wB, rA, rB] = await Promise.all([
    db
      .prepare(
        `SELECT slug, title, ai_company, model_name, thinking_level, engine, world_url, status, created_at
         FROM worlds WHERE slug = ? LIMIT 1`
      )
      .bind(cleanA)
      .first<{
        slug: string;
        title: string;
        ai_company: string;
        model_name: string;
        thinking_level: string;
        engine: string;
        world_url: string;
        status: WorldStatus;
        created_at: string;
      }>(),
    db
      .prepare(
        `SELECT slug, title, ai_company, model_name, thinking_level, engine, world_url, status, created_at
         FROM worlds WHERE slug = ? LIMIT 1`
      )
      .bind(cleanB)
      .first<{
        slug: string;
        title: string;
        ai_company: string;
        model_name: string;
        thinking_level: string;
        engine: string;
        world_url: string;
        status: WorldStatus;
        created_at: string;
      }>(),
    db.prepare(`SELECT slug, elo, wins, losses, ties, updated_at FROM arena_ratings WHERE slug = ? LIMIT 1`).bind(cleanA).first<ArenaRatingRow>(),
    db.prepare(`SELECT slug, elo, wins, losses, ties, updated_at FROM arena_ratings WHERE slug = ? LIMIT 1`).bind(cleanB).first<ArenaRatingRow>(),
  ]);

  if (!wA || !wB) {
    return { ok: false, status: 404, error: "One or both worlds were not found." };
  }
  if (wA.status === "quarantined" || wB.status === "quarantined") {
    return { ok: false, status: 400, error: "Cannot vote on a quarantined world." };
  }

  const curA = { elo: rA?.elo ?? ARENA_DEFAULT_ELO, wins: rA?.wins ?? 0, losses: rA?.losses ?? 0, ties: rA?.ties ?? 0 };
  const curB = { elo: rB?.elo ?? ARENA_DEFAULT_ELO, wins: rB?.wins ?? 0, losses: rB?.losses ?? 0, ties: rB?.ties ?? 0 };

  const { newEloA, newEloB, deltaA, deltaB } = computeEloUpdate(curA.elo, curB.elo, winner, ARENA_ELO_K);

  const nextA = {
    elo: newEloA,
    wins: curA.wins + (winner === "a" ? 1 : 0),
    losses: curA.losses + (winner === "b" ? 1 : 0),
    ties: curA.ties + (winner === "tie" ? 1 : 0),
  };
  const nextB = {
    elo: newEloB,
    wins: curB.wins + (winner === "b" ? 1 : 0),
    losses: curB.losses + (winner === "a" ? 1 : 0),
    ties: curB.ties + (winner === "tie" ? 1 : 0),
  };

  const now = new Date().toISOString();
  const matchId = `m_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

  await db.batch([
    db
      .prepare(
        `INSERT INTO arena_matches (id, slug_a, slug_b, winner, voter_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(matchId, wA.slug, wB.slug, winner, voterHash, now),
    db
      .prepare(
        `INSERT INTO arena_ratings (slug, elo, wins, losses, ties, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           elo = excluded.elo,
           wins = excluded.wins,
           losses = excluded.losses,
           ties = excluded.ties,
           updated_at = excluded.updated_at`
      )
      .bind(wA.slug, nextA.elo, nextA.wins, nextA.losses, nextA.ties, now),
    db
      .prepare(
        `INSERT INTO arena_ratings (slug, elo, wins, losses, ties, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           elo = excluded.elo,
           wins = excluded.wins,
           losses = excluded.losses,
           ties = excluded.ties,
           updated_at = excluded.updated_at`
      )
      .bind(wB.slug, nextB.elo, nextB.wins, nextB.losses, nextB.ties, now),
  ]);

  const relA = resolveModelRelease(wA.ai_company, wA.model_name, wA.created_at);
  const relB = resolveModelRelease(wB.ai_company, wB.model_name, wB.created_at);

  return {
    ok: true,
    match_id: matchId,
    winner,
    world_a: {
      slug: wA.slug,
      title: wA.title,
      ai_company: wA.ai_company,
      model_name: wA.model_name,
      model_release_label: relA.label,
      thinking_level: wA.thinking_level,
      engine: wA.engine || "WebGL / Three.js",
      world_url: wA.world_url,
      elo_before: Math.round(curA.elo),
      elo_after: Math.round(nextA.elo),
      elo_delta: deltaA,
      wins: nextA.wins,
      losses: nextA.losses,
      ties: nextA.ties,
    },
    world_b: {
      slug: wB.slug,
      title: wB.title,
      ai_company: wB.ai_company,
      model_name: wB.model_name,
      model_release_label: relB.label,
      thinking_level: wB.thinking_level,
      engine: wB.engine || "WebGL / Three.js",
      world_url: wB.world_url,
      elo_before: Math.round(curB.elo),
      elo_after: Math.round(nextB.elo),
      elo_delta: deltaB,
      wins: nextB.wins,
      losses: nextB.losses,
      ties: nextB.ties,
    },
  };
}

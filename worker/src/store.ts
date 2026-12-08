import type {
  ModelLeaderboardEntry,
  PlacedSkyWorld,
  PlazaSnapshot,
  PlazaStats,
  ValidatedWorldBundle,
  WorldRow,
  WorldStatus,
} from "./types";
import { checkFrameHeaders, FETCH_TIMEOUT_MS, MAX_WORLD_HTML_BYTES, type WorldFetchFn } from "./validator";

export const RING_CONFIGS = [
  { ring: 1, label: "Ring 1: Inner Crown (Top 4)", radius: 19, capacity: 4 },
  { ring: 2, label: "Ring 2: Contenders (Ranks 5 to 12)", radius: 35, capacity: 8 },
  { ring: 3, label: "Ring 3: Rising Horizon (Ranks 13 to 24)", radius: 53, capacity: 12 },
  { ring: 4, label: "Ring 4: Outer Archipelago (Ranks 25 to 40)", radius: 72, capacity: 16 },
];

export const OFFLINE_RING_NUM = 99;
export const OFFLINE_MISS_THRESHOLD = 3;
export const HEARTBEAT_BATCH_SIZE = 20;

export function cardinalDirection(angleDeg: number): string {
  const norm = ((angleDeg % 360) + 360) % 360;
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round(norm / 22.5) % 16];
}

export function computeWorldScore(row: WorldRow, nowMs = Date.now()): { score: number; efficiency: number } {
  const createdMs = Date.parse(row.created_at.replace(" ", "T") + (row.created_at.includes("Z") ? "" : "Z")) || nowMs;
  const ageHours = Math.max(0, (nowMs - createdMs) / 3_600_000);
  // Newcomer discovery boost fades linearly over 72 hours so fresh worlds get visibility
  const freshness = ageHours < 72 ? Math.round(((72 - ageHours) / 72) * 8 * 10) / 10 : 0;
  const pureBonus = row.is_pure_64kb ? 4 : 0;
  const playScore = Math.min(row.active_play_seconds, 36_000) / 30;
  const voteScore = row.votes_count * 10;
  const fadingPenalty = row.status === "fading" ? -3 : 0;
  const score = Math.max(0, Math.round((voteScore + playScore + pureBonus + freshness + fadingPenalty) * 10) / 10);
  const kb = Math.max(4, row.world_bytes / 1024);
  const efficiency = Math.round(((score + 10) / kb) * 100) / 100;
  return { score, efficiency };
}

/**
 * Computes clean staggered 2D radial placements for all worlds so closer rings
 * always leave clear sightlines to farther rings, and offline worlds drift to the outer rim.
 */
export function layoutSkyWorlds(rows: WorldRow[], nowMs = Date.now()): {
  placed: PlacedSkyWorld[];
  rings: Array<{ ring: number; label: string; radius: number; capacity: number }>;
} {
  const activeRows = rows.filter((r) => r.status === "online" || r.status === "fading");
  const offlineRows = rows.filter((r) => r.status === "offline");

  const scoredActive = activeRows.map((row) => ({
    row,
    ...computeWorldScore(row, nowMs),
  }));

  // Rank descending by blended score, then votes, then pure_64kb, then smaller bytes, then genesis slot
  scoredActive.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.row.votes_count !== a.row.votes_count) return b.row.votes_count - a.row.votes_count;
    // If tied on votes & score (e.g. initial Day-1 seed), preserve intentional cardinal genesis layout
    const aGen = a.row.genesis_ring ?? 999;
    const bGen = b.row.genesis_ring ?? 999;
    if (aGen !== bGen) return aGen - bGen;
    const aSlot = a.row.genesis_slot ?? 999;
    const bSlot = b.row.genesis_slot ?? 999;
    if (aSlot !== bSlot) return aSlot - bSlot;
    if (b.row.is_pure_64kb !== a.row.is_pure_64kb) return b.row.is_pure_64kb - a.row.is_pure_64kb;
    return a.row.world_bytes - b.row.world_bytes;
  });

  // Ring angle tables engineered for clean sightlines through gaps from the central observatory:
  // Ring 1 (4 slots): 0, 90, 180, 270 (exact N, E, S, W)
  // Ring 2 (8 slots): 22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5 (peeking symmetrically beside N/E/S/W)
  // Ring 3 (12 slots): first 4 at 45, 135, 225, 315 (exact diagonal windows!), remaining 8 at 15, 75, 105, 165, 195, 255, 285, 345
  const ringAngles = (ring: number, slotInRing: number, capacity: number): number => {
    if (ring === 1) return [0, 90, 180, 270][slotInRing % 4];
    if (ring === 2) return [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5][slotInRing % 8];
    if (ring === 3) {
      const order = [45, 135, 225, 315, 12, 78, 102, 168, 192, 258, 282, 348];
      return order[slotInRing % 12];
    }
    const step = 360 / capacity;
    const offset = (ring % 2) * (step / 2);
    return (slotInRing * step + offset) % 360;
  };

  const placed: PlacedSkyWorld[] = [];
  const usedRings: Array<{ ring: number; label: string; radius: number; capacity: number }> = [];

  let cursor = 0;
  let ringIdx = 0;
  let maxActiveRadius = 53;

  while (cursor < scoredActive.length) {
    const cfg =
      RING_CONFIGS[ringIdx] || {
        ring: ringIdx + 1,
        label: `Ring ${ringIdx + 1}: Deep Sky`,
        radius: 72 + (ringIdx - 3) * 19,
        capacity: 16 + (ringIdx - 3) * 4,
      };
    usedRings.push(cfg);
    maxActiveRadius = Math.max(maxActiveRadius, cfg.radius);

    for (let slot = 0; slot < cfg.capacity && cursor < scoredActive.length; slot++, cursor++) {
      const item = scoredActive[cursor];
      const angleDeg = ringAngles(cfg.ring, slot, cfg.capacity);
      const rad = (angleDeg * Math.PI) / 180;
      // Convention: 0 deg = North (-Z), 90 deg = East (+X), 180 deg = South (+Z), 270 deg = West (-X)
      const x = Math.round(Math.sin(rad) * cfg.radius * 100) / 100;
      const z = Math.round(-Math.cos(rad) * cfg.radius * 100) / 100;
      placed.push(toPlaced(item.row, item.score, item.efficiency, cursor + 1, cfg.ring, angleDeg, x, z, cfg.radius));
    }
    ringIdx++;
  }

  // Always show at least 3 architectural ring guides even if sparse
  for (let i = usedRings.length; i < 3; i++) {
    usedRings.push(RING_CONFIGS[i]);
  }

  // Place offline worlds gracefully on the dimmed Outer Drift Rim behind all active rings
  const offlineRadius = maxActiveRadius + 22;
  if (offlineRows.length > 0) {
    usedRings.push({
      ring: OFFLINE_RING_NUM,
      label: "Offline Drift Rim (Sleeping Hosts)",
      radius: offlineRadius,
      capacity: Math.max(8, offlineRows.length),
    });
    const step = 360 / Math.max(1, offlineRows.length);
    offlineRows.forEach((row, idx) => {
      const angleDeg = (33 + idx * step) % 360;
      const rad = (angleDeg * Math.PI) / 180;
      const x = Math.round(Math.sin(rad) * offlineRadius * 100) / 100;
      const z = Math.round(-Math.cos(rad) * offlineRadius * 100) / 100;
      const { score, efficiency } = computeWorldScore(row, nowMs);
      placed.push(toPlaced(row, score, efficiency, null, OFFLINE_RING_NUM, angleDeg, x, z, offlineRadius));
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

function toPlaced(
  row: WorldRow,
  score: number,
  efficiency: number,
  rank: number | null,
  ring: number,
  angleDeg: number,
  x: number,
  z: number,
  radius: number
): PlacedSkyWorld {
  const playable = row.status === "online" || row.status === "fading";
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
    video_url: row.video_url,
    builder_handle: row.builder_handle,
    ai_company: row.ai_company,
    model_name: row.model_name,
    thinking_level: row.thinking_level,
    release_version: row.release_version,
    world_bytes: row.world_bytes,
    is_pure_64kb: Boolean(row.is_pure_64kb),
    uses_external_cdn: Boolean(row.uses_external_cdn),
    cdn_libs: safeJsonArray(row.cdn_libs_json),
    controls_hint: row.controls_hint,
    tags: safeJsonArray(row.tags_json),
    status: row.status,
    playable,
    consecutive_misses: row.consecutive_misses,
    last_checked_at: row.last_checked_at,
    last_online_at: row.last_online_at,
    last_latency_ms: row.last_latency_ms,
    votes_count: row.votes_count,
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
    const avgBytes = Math.round(list.reduce((s, w) => s + w.world_bytes, 0) / list.length);
    const avgScore = Math.round((list.reduce((s, w) => s + w.score, 0) / list.length) * 10) / 10;
    const eff = Math.round((list.reduce((s, w) => s + w.efficiency_score, 0) / list.length) * 100) / 100;
    out.push({
      ai_company: first.ai_company,
      model_name: first.model_name,
      thinking_level: first.thinking_level,
      release_version: first.release_version,
      worlds_count: list.length,
      online_count: online.length,
      ring1_count: list.filter((w) => w.ring === 1).length,
      pure_64kb_count: list.filter((w) => w.is_pure_64kb).length,
      total_votes: totalVotes,
      total_plays: totalPlays,
      avg_bytes: avgBytes,
      avg_score: avgScore,
      efficiency_index: eff,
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
  const rowsRes = await db
    .prepare(
      `SELECT id, slug, title, tagline, description, world_url, manifest_url, preview_url,
              preview_mime, preview_bytes, video_url, builder_handle, ai_company, model_name,
              thinking_level, release_version, world_bytes, is_pure_64kb, uses_external_cdn,
              cdn_libs_json, controls_hint, tags_json, content_hash, status, consecutive_misses,
              last_checked_at, last_online_at, last_http_status, last_latency_ms,
              votes_count, plays_count, active_play_seconds, reports_count,
              is_genesis, genesis_ring, genesis_slot, created_at, updated_at
       FROM worlds
       WHERE status != 'quarantined'
       ORDER BY votes_count DESC, created_at ASC`
    )
    .all<WorldRow>();

  const rows = rowsRes.results || [];
  const { placed, rings } = layoutSkyWorlds(rows);
  const model_leaderboard = buildModelLeaderboard(placed);

  const hbRow = await db
    .prepare(`SELECT ran_at FROM heartbeat_runs ORDER BY id DESC LIMIT 1`)
    .first<{ ran_at: string }>();

  const companies = new Set(placed.map((w) => w.ai_company));
  const stats: PlazaStats = {
    total_worlds: placed.length,
    online_worlds: placed.filter((w) => w.status === "online").length,
    fading_worlds: placed.filter((w) => w.status === "fading").length,
    offline_worlds: placed.filter((w) => w.status === "offline").length,
    pure_64kb_worlds: placed.filter((w) => w.is_pure_64kb).length,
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
           preview_url = ?, preview_mime = ?, preview_b64 = ?, preview_bytes = ?, video_url = ?,
           builder_handle = ?, ai_company = ?, model_name = ?, thinking_level = ?, release_version = ?,
           world_bytes = ?, is_pure_64kb = ?, uses_external_cdn = ?, cdn_libs_json = ?,
           controls_hint = ?, tags_json = ?, content_hash = ?,
           status = ?, consecutive_misses = ?, last_checked_at = datetime('now'),
           last_online_at = CASE WHEN ? = 'online' THEN datetime('now') ELSE last_online_at END,
           last_http_status = ?, last_latency_ms = ?, updated_at = datetime('now')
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
        bundle.builder_handle,
        bundle.ai_company,
        bundle.model_name,
        bundle.thinking_level,
        bundle.release_version,
        bundle.world_bytes,
        bundle.is_pure_64kb ? 1 : 0,
        bundle.uses_external_cdn ? 1 : 0,
        JSON.stringify(bundle.cdn_libs),
        bundle.controls_hint,
        JSON.stringify(bundle.tags),
        bundle.content_hash,
        status,
        misses,
        status,
        bundle.http_status,
        bundle.latency_ms,
        id
      )
      .run();
    return { id, slug: existing.slug, created: false };
  }

  await db
    .prepare(
      `INSERT INTO worlds (
         id, slug, title, tagline, description, world_url, manifest_url,
         preview_url, preview_mime, preview_b64, preview_bytes, video_url,
         builder_handle, ai_company, model_name, thinking_level, release_version,
         world_bytes, is_pure_64kb, uses_external_cdn, cdn_libs_json,
         controls_hint, tags_json, content_hash, status, consecutive_misses,
         last_http_status, last_latency_ms, is_genesis, genesis_ring, genesis_slot
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
      bundle.builder_handle,
      bundle.ai_company,
      bundle.model_name,
      bundle.thinking_level,
      bundle.release_version,
      bundle.world_bytes,
      bundle.is_pure_64kb ? 1 : 0,
      bundle.uses_external_cdn ? 1 : 0,
      JSON.stringify(bundle.cdn_libs),
      bundle.controls_hint,
      JSON.stringify(bundle.tags),
      bundle.content_hash,
      status,
      misses,
      bundle.http_status,
      bundle.latency_ms,
      meta?.is_genesis ? 1 : 0,
      meta?.genesis_ring ?? null,
      meta?.genesis_slot ?? null
    )
    .run();

  return { id, slug: bundle.slug, created: true };
}

export async function loadPreviewBlob(
  db: D1Database,
  slug: string
): Promise<{ mime: string; bytes: Uint8Array; hash: string } | null> {
  const row = await db
    .prepare(`SELECT preview_mime, preview_b64, content_hash FROM worlds WHERE slug = ? LIMIT 1`)
    .bind(slug)
    .first<{ preview_mime: string; preview_b64: string; content_hash: string }>();
  if (!row || !row.preview_b64) return null;
  const bin = atob(row.preview_b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime: row.preview_mime || "image/webp", bytes, hash: row.content_hash || "1" };
}

export async function recordWorldVote(
  db: D1Database,
  slug: string,
  voterHash: string
): Promise<{ ok: boolean; already_voted?: boolean; votes_count?: number; error?: string }> {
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
  await db.batch([
    db
      .prepare(`INSERT INTO world_votes (id, world_id, voter_hash) VALUES (?, ?, ?)`)
      .bind(`v_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`, w.id, voterHash),
    db.prepare(`UPDATE worlds SET votes_count = votes_count + 1, updated_at = datetime('now') WHERE id = ?`).bind(w.id),
  ]);
  return { ok: true, already_voted: false, votes_count: w.votes_count + 1 };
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

  // Cap counted seconds per unique session at 180s (3 min) to prevent tab-leaving score inflation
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
  reason: string
): Promise<{ ok: boolean; reports_count?: number; error?: string }> {
  const w = await db
    .prepare(`SELECT id, reports_count FROM worlds WHERE slug = ?`)
    .bind(slug)
    .first<{ id: string; reports_count: number }>();
  if (!w) return { ok: false, error: "World not found." };
  const cleanReason = reason.trim().slice(0, 240) || "Reported by visitor";
  const existing = await db
    .prepare(`SELECT id FROM world_reports WHERE world_id = ? AND reporter_hash = ?`)
    .bind(w.id, reporterHash)
    .first();
  if (existing) return { ok: true, reports_count: w.reports_count };

  const newCount = w.reports_count + 1;
  // Auto-quarantine if 5 distinct reporters flag a non-genesis world
  await db.batch([
    db
      .prepare(`INSERT INTO world_reports (id, world_id, reporter_hash, reason) VALUES (?, ?, ?, ?)`)
      .bind(`rep_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`, w.id, reporterHash, cleanReason),
    db
      .prepare(
        `UPDATE worlds SET reports_count = ?, status = CASE WHEN is_genesis = 0 AND ? >= 5 THEN 'quarantined' ELSE status END WHERE id = ?`
      )
      .bind(newCount, newCount, w.id),
  ]);
  return { ok: true, reports_count: newCount };
}

export async function pingSingleWorld(
  db: D1Database,
  row: { id: string; slug: string; world_url: string; consecutive_misses: number; status: WorldStatus },
  fetcher: WorldFetchFn = fetch
): Promise<{ slug: string; status: WorldStatus; misses: number; http_status: number; latency_ms: number }> {
  const t0 = Date.now();
  let ok = false;
  let httpStatus = 0;

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), Math.min(4500, FETCH_TIMEOUT_MS));
  try {
    // Lightweight HEAD first; fallback to GET if host rejects HEAD with 405
    let res = await fetcher(row.world_url, {
      method: "HEAD",
      redirect: "follow",
      signal: ac.signal,
      headers: { "User-Agent": "SkyBenchHeartbeat/1.0" },
    });
    if (res.status === 405 || res.status === 501) {
      res = await fetcher(row.world_url, {
        method: "GET",
        redirect: "follow",
        signal: ac.signal,
        headers: { "User-Agent": "SkyBenchHeartbeat/1.0" },
      });
    }
    httpStatus = res.status;
    if (res.ok) {
      const frameErrs = checkFrameHeaders(res.headers);
      const cl = Number(res.headers.get("content-length") || "0");
      const sizeOk = cl === 0 || cl <= MAX_WORLD_HTML_BYTES + 2048;
      ok = frameErrs.length === 0 && sizeOk;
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
      `SELECT id, slug, world_url, consecutive_misses, status
       FROM worlds
       WHERE status != 'quarantined'
       ORDER BY last_checked_at ASC
       LIMIT ?`
    )
    .bind(Math.max(1, Math.min(25, limit)))
    .all<{ id: string; slug: string; world_url: string; consecutive_misses: number; status: WorldStatus }>();

  const rows = candidates.results || [];
  let online = 0;
  let fading = 0;
  let offline = 0;

  // Bounded concurrency of 5 to keep Worker CPU and subrequest usage super clean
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

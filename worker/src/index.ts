import { buildMasterLocalAiPrompt, buildSubmitExistingPrompt } from "./prompt_kit";
import { buildLlmsTxt, buildOpenApiJson, handleMcpRequest } from "./protocol";
import {
  loadPlazaSnapshot,
  loadPreviewBlob,
  loadScreenshotBlob,
  pickBattlePair,
  pingSingleWorld,
  recordBattleVote,
  recordPlayHeartbeat,
  recordWorldReport,
  recordWorldVote,
  runStaggeredHeartbeatBatch,
  upsertValidatedWorld,
} from "./store";
import type { Env, WorldManifestInput, WorldStatus } from "./types";
import {
  renderAboutPage,
  renderBattlePage,
  renderCreatePage,
  renderExternalPage,
  renderGridPage,
  renderLeaderboardPage,
  renderPlazaPage,
  renderWorldDetailPage,
} from "./ui";
import { checkFrameHeaders, createWorldFetcher, fetchAndValidateLiveWorld, sha256Hex } from "./validator";

const PLAZA_CACHE_TTL_SEC = 60;

function corsHeaders(extra: Record<string, string> = {}): Headers {
  const h = new Headers(extra);
  h.set("Access-Control-Allow-Origin", "*");
  h.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  h.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Curator-Key");
  return h;
}

function jsonResp(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  const h = corsHeaders({ "Content-Type": "application/json; charset=utf-8", ...extra });
  return new Response(JSON.stringify(data), { status, headers: h });
}

function htmlResp(html: string, status = 200, extra: Record<string, string> = {}): Response {
  const h = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...extra,
  });
  return new Response(html, { status, headers: h });
}

function getOrigin(request: Request, env: Env): string {
  const reqOrigin = new URL(request.url).origin;
  return env.PUBLIC_ORIGIN && !reqOrigin.includes("localhost") && !reqOrigin.includes("127.0.0.1")
    ? env.PUBLIC_ORIGIN.replace(/\/+$/, "")
    : reqOrigin;
}

function getSponsorEmail(env: Env): string {
  return (env.SPONSOR_EMAIL || "advancedsuperintelligence@gmail.com").trim();
}

async function clientHash(request: Request, salt: string): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "anon";
  const ua = (request.headers.get("User-Agent") || "").slice(0, 80);
  return (await sha256Hex(`${salt}|${ip}|${ua}`)).slice(0, 24);
}

function getDefaultCache(): Cache {
  return (caches as unknown as { default: Cache }).default;
}

function plazaCacheKey(origin: string): Request {
  return new Request(`${origin}/__cache/api/plaza/v1`, { method: "GET" });
}

async function getCachedPlazaSnapshot(env: Env, origin: string) {
  const cache = getDefaultCache();
  const key = plazaCacheKey(origin);
  const hit = await cache.match(key);
  if (hit) {
    return (await hit.json()) as Awaited<ReturnType<typeof loadPlazaSnapshot>>;
  }
  const fresh = await loadPlazaSnapshot(env.DB);
  await cache.put(
    key,
    new Response(JSON.stringify(fresh), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${PLAZA_CACHE_TTL_SEC}`,
      },
    })
  );
  return fresh;
}

async function purgePlazaCache(origin: string): Promise<void> {
  try {
    await getDefaultCache().delete(plazaCacheKey(origin));
  } catch {
    // Ignore cache delete errors in dev/test
  }
}

import { insights } from './insights';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    // Serve metadata probes through the same read-only routes as GET.
    const method = request.method === "HEAD" && ["/", "/llms.txt", "/plaza", "/external", "/battle", "/leaderboard", "/create", "/about"].includes(path)
      ? "GET" : request.method.toUpperCase();
    if (path === "/_metrics" || path === "/analytics" || path.startsWith("/analytics/")) {
      return insights(request, env, url).catch(() => new Response(null,{status:503,headers:{'Cache-Control':'no-store'}}));
    }
    const origin = getOrigin(request, env);
    const sponsorEmail = getSponsorEmail(env);

    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    // Static assets (favicon.svg, styles.css, skyplaza.js, grid.js, camera_math.js)
    if (
      method === "GET" &&
      (path === "/favicon.svg" ||
        path === "/styles.css" ||
        path === "/skyplaza.js" ||
        path === "/grid.js" ||
        path === "/camera_math.js" ||
        path === "/robots.txt")
    ) {
      return env.ASSETS.fetch(request);
    }

    // Agent & Protocol Discovery
    if (method === "GET" && path === "/llms.txt") {
      return new Response(buildLlmsTxt(origin, sponsorEmail), {
        headers: corsHeaders({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" }),
      });
    }
    if (method === "GET" && path === "/openapi.json") {
      return jsonResp(buildOpenApiJson(origin), 200, { "Cache-Control": "public, max-age=300" });
    }
    if (method === "POST" && path === "/mcp") {
      return handleMcpRequest(request, env, origin, () => purgePlazaCache(origin));
    }

    // Health
    if (method === "GET" && path === "/api/health") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      return jsonResp({ ok: true, service: "skybench", stats: snap.stats });
    }

    // Plain-text Master Local-AI Prompts
    if (method === "GET" && path === "/api/prompt") {
      return new Response(buildMasterLocalAiPrompt(origin), {
        headers: corsHeaders({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" }),
      });
    }
    if (method === "GET" && path === "/api/submit-existing-prompt") {
      return new Response(buildSubmitExistingPrompt(origin), {
        headers: corsHeaders({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" }),
      });
    }

    // Edge-cached Plaza Snapshot & Leaderboard APIs
    if (method === "GET" && path === "/api/plaza") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      return jsonResp(snap, 200, { "Cache-Control": `public, max-age=${PLAZA_CACHE_TTL_SEC}` });
    }
    if (method === "GET" && path === "/api/leaderboard") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      return jsonResp(
        { generated_at: snap.generated_at, stats: snap.stats, model_leaderboard: snap.model_leaderboard },
        200,
        { "Cache-Control": `public, max-age=${PLAZA_CACHE_TTL_SEC}` }
      );
    }

    // Blind A/B Battle Arena APIs
    if (method === "GET" && path === "/api/battle/pair") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      const excludeRaw = url.searchParams.get("exclude") || "";
      const excludeSlugs = excludeRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const pair = pickBattlePair(snap.worlds, excludeSlugs);
      if (!pair) {
        return jsonResp({ ok: false, error: "Not enough playable worlds for a battle matchup." }, 503);
      }
      return jsonResp({ ok: true, ...pair }, 200, { "Cache-Control": "no-store" });
    }

    if (method === "POST" && path === "/api/battle/vote") {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResp({ ok: false, error: "Request body must be valid JSON." }, 400);
      }
      const slugA = String(body.slug_a || "").trim();
      const slugB = String(body.slug_b || "").trim();
      const winnerRaw = String(body.winner || "").trim().toLowerCase();
      if (winnerRaw !== "a" && winnerRaw !== "b" && winnerRaw !== "tie") {
        return jsonResp({ ok: false, error: "winner must be 'a', 'b', or 'tie'." }, 400);
      }
      const voterHash = await clientHash(request, "battle-v1");
      const res = await recordBattleVote(env.DB, slugA, slugB, winnerRaw, voterHash);
      if (!res.ok) {
        return jsonResp({ ok: false, error: res.error }, res.status || 400);
      }
      await purgePlazaCache(origin);
      return jsonResp(res, 200, { "Cache-Control": "no-store" });
    }

    // Cached Screenshot Endpoint: GET /api/shot/:slug/:idx (edge-cached 24h immutable)
    const shotMatch = path.match(/^\/api\/shot\/([a-z0-9-]+)\/(\d+)$/i);
    if (method === "GET" && shotMatch) {
      const slug = shotMatch[1].toLowerCase();
      const idx = Number(shotMatch[2]);
      const cache = getDefaultCache();
      const cacheHit = await cache.match(request);
      if (cacheHit) return cacheHit;

      const blob = await loadScreenshotBlob(env.DB, slug, idx);
      if (!blob) return jsonResp({ ok: false, error: "Screenshot not found." }, 404);
      const res = new Response(blob.bytes.slice().buffer, {
        status: 200,
        headers: corsHeaders({
          "Content-Type": blob.mime,
          "Cache-Control": "public, max-age=86400, immutable",
          ETag: `"${blob.hash}"`,
        }),
      });
      await cache.put(request, res.clone());
      return res;
    }

    // Cached Preview Alias (returns optional thumb or hero screenshot; keeps old links working)
    const prevMatch = path.match(/^\/api\/preview\/([a-z0-9-]+)$/i);
    if (method === "GET" && prevMatch) {
      const slug = prevMatch[1].toLowerCase();
      const cache = getDefaultCache();
      const cacheHit = await cache.match(request);
      if (cacheHit) return cacheHit;

      const blob = await loadPreviewBlob(env.DB, slug);
      if (!blob) return jsonResp({ ok: false, error: "Preview not found." }, 404);
      const res = new Response(blob.bytes.slice().buffer, {
        status: 200,
        headers: corsHeaders({
          "Content-Type": blob.mime,
          "Cache-Control": "public, max-age=86400, immutable",
          ETag: `"${blob.hash}"`,
        }),
      });
      await cache.put(request, res.clone());
      return res;
    }

    // POST /api/validate (Dry-run deterministic validator for builders & local AIs)
    if (method === "POST" && path === "/api/validate") {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResp({ ok: false, errors: ["Request body must be valid JSON."] }, 400);
      }
      const valKey = request.headers.get("X-Curator-Key") || "";
      const isCuratedDryRun = Boolean(env.CURATOR_KEY && valKey === env.CURATOR_KEY && body.curated_spotlight === true);
      const checked = await fetchAndValidateLiveWorld({
        manifest_url: typeof body.manifest_url === "string" ? body.manifest_url : undefined,
        manifest: body.manifest as WorldManifestInput | undefined,
        fetcher: createWorldFetcher(env),
        allowCrossDomainScreenshots: isCuratedDryRun,
      });
      if (!checked.ok) return jsonResp({ ok: false, errors: checked.errors }, 400);
      const { preview_b64: _omit, screenshots, ...summary } = checked.bundle;
      return jsonResp(
        {
          ok: true,
          dry_run: true,
          validated: {
            ...summary,
            screenshots: screenshots.map(({ b64: _b, ...rest }) => rest),
          },
        },
        200
      );
    }

    // POST /api/register (Validate live host and upsert into SkyBench)
    if (method === "POST" && path === "/api/register") {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResp({ ok: false, errors: ["Request body must be valid JSON."] }, 400);
      }
      const key = request.headers.get("X-Curator-Key") || "";
      const hasCuratorKey = Boolean(env.CURATOR_KEY && key === env.CURATOR_KEY);
      const isCuratedSpotlight = hasCuratorKey && body.curated_spotlight === true;

      const checked = await fetchAndValidateLiveWorld({
        manifest_url: typeof body.manifest_url === "string" ? body.manifest_url : undefined,
        manifest: body.manifest as WorldManifestInput | undefined,
        fetcher: createWorldFetcher(env),
        allowCrossDomainScreenshots: isCuratedSpotlight,
      });
      if (!checked.ok) return jsonResp({ ok: false, errors: checked.errors }, 400);

      // Genesis and curated spotlight placement hints are honored ONLY when accompanied by valid curator key
      let meta:
        | { is_genesis?: boolean; is_curated?: boolean; genesis_ring?: number | null; genesis_slot?: number | null }
        | undefined;
      if (hasCuratorKey && (body.genesis_ring || isCuratedSpotlight)) {
        meta = {
          is_genesis: !isCuratedSpotlight && Boolean(body.genesis_ring),
          is_curated: isCuratedSpotlight ? true : undefined,
          genesis_ring: body.genesis_ring !== undefined ? Number(body.genesis_ring) || null : null,
          genesis_slot: body.genesis_slot !== undefined ? Number(body.genesis_slot) : null,
        };
      }

      const saved = await upsertValidatedWorld(env.DB, checked.bundle, meta);
      await purgePlazaCache(origin);
      const { preview_b64: _omit, screenshots, ...summary } = checked.bundle;
      const storedShots = screenshots.map((s) => ({
        idx: s.idx,
        role: s.role,
        caption: s.caption,
        width: s.width,
        height: s.height,
        bytes: s.bytes,
        url: `${origin}/api/shot/${encodeURIComponent(saved.slug)}/${s.idx}?v=${s.sha256.slice(0, 12)}`,
      }));
      return jsonResp(
        {
          ok: true,
          ...saved,
          world: { ...summary, screenshots: storedShots },
          plaza_url: `${origin}/?world=${encodeURIComponent(saved.slug)}`,
        },
        201
      );
    }

    // POST /api/world/:slug/vote
    const voteMatch = path.match(/^\/api\/world\/([a-z0-9-]+)\/vote$/i);
    if (method === "POST" && voteMatch) {
      const slug = voteMatch[1].toLowerCase();
      const voterHash = await clientHash(request, "vote-v1");
      const sessionHash = await clientHash(request, `play-${new Date().toISOString().slice(0, 10)}`);
      const res = await recordWorldVote(env.DB, slug, voterHash, sessionHash);
      if (!res.ok) return jsonResp(res, 400);
      await purgePlazaCache(origin);
      return jsonResp(res, 200);
    }

    // POST /api/world/:slug/play
    const playMatch = path.match(/^\/api\/world\/([a-z0-9-]+)\/play$/i);
    if (method === "POST" && playMatch) {
      const slug = playMatch[1].toLowerCase();
      let delta = 5;
      try {
        const body = (await request.json()) as { seconds?: number };
        if (typeof body.seconds === "number") delta = body.seconds;
      } catch {
        // Default 5s
      }
      const sessionHash = await clientHash(request, `play-${new Date().toISOString().slice(0, 10)}`);
      const res = await recordPlayHeartbeat(env.DB, slug, sessionHash, delta);
      if (!res.ok) return jsonResp(res, 400);
      return jsonResp(res, 200);
    }

    // POST /api/world/:slug/ping (Live on-demand liveness check)
    const pingMatch = path.match(/^\/api\/world\/([a-z0-9-]+)\/ping$/i);
    if (method === "POST" && pingMatch) {
      const slug = pingMatch[1].toLowerCase();
      const row = await env.DB.prepare(
        `SELECT id, slug, world_url, consecutive_misses, status, streaming_note FROM worlds WHERE slug = ? LIMIT 1`
      )
        .bind(slug)
        .first<{ id: string; slug: string; world_url: string; consecutive_misses: number; status: WorldStatus; streaming_note: string }>();
      if (!row) return jsonResp({ ok: false, error: "World not found." }, 404);
      const hb = await pingSingleWorld(env.DB, row, createWorldFetcher(env));
      await purgePlazaCache(origin);
      return jsonResp({ ok: true, heartbeat: hb }, 200);
    }

    // POST /api/submit-url (Lightweight human quick-submit for indie devs with a live 3D URL)
    if (method === "POST" && path === "/api/submit-url") {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResp({ ok: false, error: "Request body must be valid JSON." }, 400);
      }

      const rawUrl = String(body.world_url || "").trim();
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return jsonResp({ ok: false, error: "Please enter a valid https:// URL to your live 3D demo." }, 400);
      }
      if (parsed.protocol !== "https:") {
        return jsonResp({ ok: false, error: "Demo URL must use https://." }, 400);
      }
      if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0)/i.test(parsed.hostname)) {
        return jsonResp({ ok: false, error: "Demo URL must be a publicly hosted website, not localhost." }, 400);
      }

      const cleanUrl = parsed.toString();
      const titleInput = String(body.title || "").trim().slice(0, 120);
      const aiCompany = String(body.ai_company || "Other").trim().slice(0, 48) || "Other";
      const modelName = String(body.model_name || "").trim().slice(0, 80);
      const builderHandle = String(body.builder_handle || "").trim().slice(0, 80);
      const tagline = String(body.tagline || "").trim().slice(0, 220);
      const sourceRepo = String(body.source_repo_url || "").trim().slice(0, 240);

      // Check if already listed on SkyBench
      const existing = await env.DB.prepare(`SELECT slug, title FROM worlds WHERE world_url = ? LIMIT 1`)
        .bind(cleanUrl)
        .first<{ slug: string; title: string }>();
      if (existing) {
        return jsonResp(
          {
            ok: false,
            already_listed: true,
            slug: existing.slug,
            share_url: `${origin}/w/${encodeURIComponent(existing.slug)}`,
            error: `"${existing.title}" is already live on SkyBench!`,
          },
          409
        );
      }

      // Rate limit: max 5 URL submissions per hour per client
      const submitterHash = await clientHash(request, "submit-url-v1");
      const hourAgo = new Date(Date.now() - 3600_000).toISOString();
      const recent = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM url_submissions WHERE submitter_hash = ? AND created_at > ?`
      )
        .bind(submitterHash, hourAgo)
        .first<{ cnt: number }>();
      if ((recent?.cnt || 0) >= 5) {
        return jsonResp({ ok: false, error: "Rate limit reached (5 submissions per hour). Please try again later." }, 429);
      }

      // Live reachability + title extraction + iframe header check
      let httpStatus = 0;
      let detectedTitle = "";
      let iframeAllowed = true;
      let iframeNote = "";
      try {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 7000);
        const res = await fetch(cleanUrl, {
          method: "GET",
          redirect: "follow",
          signal: ac.signal,
          headers: { "User-Agent": "SkyBench-SubmitCheck/2.0" },
        });
        clearTimeout(timer);
        httpStatus = res.status;
        if (httpStatus < 200 || httpStatus >= 400) {
          return jsonResp(
            { ok: false, error: `Could not reach live demo (HTTP ${httpStatus}). Make sure the URL is publicly accessible.` },
            400
          );
        }
        const frameCheck = checkFrameHeaders(res.headers);
        iframeAllowed = frameCheck.length === 0;
        if (!iframeAllowed) iframeNote = frameCheck[0] || "Host blocks iframe embedding";
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (ct.includes("text/html")) {
          const text = (await res.text()).slice(0, 16384);
          const m = text.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
          if (m && m[1]) {
            detectedTitle = m[1].replace(/\s+/g, " ").trim();
          }
        }
      } catch {
        return jsonResp(
          { ok: false, error: "Could not fetch that URL within 7 seconds. Check that it is live and publicly reachable." },
          400
        );
      }

      const finalTitle = titleInput || detectedTitle || parsed.hostname;
      const now = new Date().toISOString();
      const subId = `sub_${crypto.randomUUID().slice(0, 12)}`;
      await env.DB.prepare(
        `INSERT INTO url_submissions (
          id, world_url, title, detected_title, ai_company, model_name,
          builder_handle, tagline, source_repo_url, http_status, iframe_allowed,
          submitter_hash, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?)`
      )
        .bind(
          subId,
          cleanUrl,
          finalTitle,
          detectedTitle,
          aiCompany,
          modelName,
          builderHandle,
          tagline,
          sourceRepo,
          httpStatus,
          iframeAllowed ? 1 : 0,
          submitterHash,
          now
        )
        .run();

      return jsonResp(
        {
          ok: true,
          id: subId,
          world_url: cleanUrl,
          title: finalTitle,
          detected_title: detectedTitle,
          http_status: httpStatus,
          iframe_allowed: iframeAllowed,
          iframe_note: iframeNote,
          status: "pending_review",
          message:
            "Submitted! Your live URL passed reachability checks and is queued for SkyBench screenshot + video clip capture. Want instant automated publishing? Use Option A on /create with your coding AI.",
        },
        201
      );
    }

    // POST /api/world/:slug/claim (Creator claim, metadata update, or removal request)
    const claimMatch = path.match(/^\/api\/world\/([a-z0-9-]+)\/claim$/i);
    if (method === "POST" && claimMatch) {
      const slug = claimMatch[1].toLowerCase();
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResp({ ok: false, error: "Request body must be valid JSON." }, 400);
      }

      const worldRow = await env.DB.prepare(`SELECT slug, title FROM worlds WHERE slug = ? LIMIT 1`)
        .bind(slug)
        .first<{ slug: string; title: string }>();
      if (!worldRow) return jsonResp({ ok: false, error: "World not found." }, 404);

      const rawType = String(body.claim_type || "claim").toLowerCase();
      const claimType = rawType === "update" || rawType === "remove" ? rawType : "claim";
      const creatorHandle = String(body.creator_handle || "").trim().slice(0, 100);
      const proofContact = String(body.proof_contact || "").trim().slice(0, 240);
      const note = String(body.note || "").trim().slice(0, 500);

      if (!creatorHandle || !proofContact) {
        return jsonResp(
          { ok: false, error: "Please provide both your creator handle and a proof link or contact email." },
          400
        );
      }

      const claimerHash = await clientHash(request, "claim-v1");
      const hourAgo = new Date(Date.now() - 3600_000).toISOString();
      const recent = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM creator_claims WHERE claimer_hash = ? AND created_at > ?`
      )
        .bind(claimerHash, hourAgo)
        .first<{ cnt: number }>();
      if ((recent?.cnt || 0) >= 5) {
        return jsonResp({ ok: false, error: "Rate limit reached. Please try again later." }, 429);
      }

      const claimId = `clm_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO creator_claims (
          id, world_slug, claim_type, creator_handle, proof_contact, note, claimer_hash, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_review', ?)`
      )
        .bind(claimId, slug, claimType, creatorHandle, proofContact, note, claimerHash, now)
        .run();

      return jsonResp(
        {
          ok: true,
          id: claimId,
          world_slug: slug,
          claim_type: claimType,
          status: "pending_review",
          message: `Received ${claimType} request (${claimId}) for "${worldRow.title}". We will verify and update it promptly.`,
        },
        201
      );
    }

    // GET /api/curator/inbox (Curator-only inbox for URL submissions & creator claims)
    if (method === "GET" && path === "/api/curator/inbox") {
      const key = request.headers.get("X-Curator-Key") || "";
      if (!env.CURATOR_KEY || key !== env.CURATOR_KEY) {
        return jsonResp({ ok: false, error: "Unauthorized." }, 401);
      }
      const subs = await env.DB.prepare(
        `SELECT id, world_url, title, detected_title, ai_company, model_name, builder_handle, tagline, source_repo_url, http_status, iframe_allowed, status, created_at
         FROM url_submissions ORDER BY created_at DESC LIMIT 50`
      ).all();
      const claims = await env.DB.prepare(
        `SELECT id, world_slug, claim_type, creator_handle, proof_contact, note, status, created_at
         FROM creator_claims ORDER BY created_at DESC LIMIT 50`
      ).all();
      return jsonResp({
        ok: true,
        url_submissions: subs.results || [],
        creator_claims: claims.results || [],
      });
    }

    // POST /api/world/:slug/report
    const repMatch = path.match(/^\/api\/world\/([a-z0-9-]+)\/report$/i);
    if (method === "POST" && repMatch) {
      const slug = repMatch[1].toLowerCase();
      let reason = "";
      let category = "";
      try {
        const body = (await request.json()) as { reason?: string; category?: string };
        reason = String(body.reason || "");
        category = String(body.category || "");
      } catch {
        reason = "User report";
      }
      const reporterHash = await clientHash(request, "report-v1");
      const res = await recordWorldReport(env.DB, slug, reporterHash, reason, category);
      if (!res.ok) return jsonResp(res, 400);
      await purgePlazaCache(origin);
      return jsonResp(res, 200);
    }

    // Web Pages (2D Grid is default at /; /plaza serves 3D Sky Plaza; /?world= deep links open 3D Plaza)
    if (method === "GET" && path === "/") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      if (url.searchParams.has("world")) {
        return htmlResp(renderPlazaPage(snap, sponsorEmail), 200, { "Cache-Control": "public, max-age=30" });
      }
      return htmlResp(renderGridPage(snap, sponsorEmail), 200, { "Cache-Control": "public, max-age=30" });
    }
    if (method === "GET" && path === "/grid") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      return htmlResp(renderGridPage(snap, sponsorEmail), 200, { "Cache-Control": "public, max-age=30" });
    }
    if (method === "GET" && path === "/plaza") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      return htmlResp(renderPlazaPage(snap, sponsorEmail), 200, { "Cache-Control": "public, max-age=30" });
    }
    if (method === "GET" && path === "/external") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      return htmlResp(renderExternalPage(snap, sponsorEmail), 200, { "Cache-Control": "public, max-age=30" });
    }
    const worldPageMatch = path.match(/^\/w\/([a-z0-9-]+)\/?$/i);
    if (method === "GET" && worldPageMatch) {
      const snap = await getCachedPlazaSnapshot(env, origin);
      const html = renderWorldDetailPage(snap, worldPageMatch[1], origin, sponsorEmail);
      if (!html) return htmlResp("<h1>World not found</h1><p><a href='/'>Back to SkyBench</a></p>", 404);
      return htmlResp(html, 200, { "Cache-Control": "public, max-age=30" });
    }
    if (method === "GET" && path === "/battle") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      return htmlResp(renderBattlePage(snap, sponsorEmail), 200, { "Cache-Control": "public, max-age=30" });
    }
    if (method === "GET" && path === "/leaderboard") {
      const snap = await getCachedPlazaSnapshot(env, origin);
      return htmlResp(renderLeaderboardPage(snap, sponsorEmail), 200, { "Cache-Control": "public, max-age=30" });
    }
    if (method === "GET" && path === "/create") {
      return htmlResp(renderCreatePage(origin, sponsorEmail), 200, { "Cache-Control": "public, max-age=300" });
    }
    if (method === "GET" && path === "/about") {
      return htmlResp(renderAboutPage(origin, sponsorEmail), 200, { "Cache-Control": "public, max-age=300" });
    }

    return jsonResp({ ok: false, error: "Not found." }, 404);
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        const res = await runStaggeredHeartbeatBatch(env.DB, undefined, createWorldFetcher(env));
        console.log(JSON.stringify({ event: "skybench_heartbeat", ...res }));
        if (env.PUBLIC_ORIGIN) {
          await purgePlazaCache(env.PUBLIC_ORIGIN.replace(/\/+$/, ""));
        }
      })()
    );
  },
};

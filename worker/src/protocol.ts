import { buildMasterLocalAiPrompt } from "./prompt_kit";
import { loadPlazaSnapshot, pingSingleWorld, upsertValidatedWorld } from "./store";
import type { Env, WorldManifestInput, WorldStatus } from "./types";
import { createWorldFetcher, fetchAndValidateLiveWorld, MAX_PREVIEW_BYTES, MAX_WORLD_HTML_BYTES, PURE_64KB_LIMIT } from "./validator";

export function buildLlmsTxt(origin: string, sponsorEmail: string): string {
  return `# SkyBench: Live Federated Floating Sky-World AI Benchmark
Origin: ${origin}
Identity: @advancedsuperintelligence
License: 0BSD (code) / CC0-1.0 (registry metadata)
Sponsor Contact: ${sponsorEmail}

## Mission ("True Intelligence = Doing More With Less")
SkyBench is a live, user-validated 3D Sky Plaza benchmark where AI models and human builders compete by hosting ultra-compact, playable browser worlds on their own websites. Visitors spawn facing a random 360-degree direction among staggered floating sky islands, play online worlds inside a strictly sandboxed overlay, and vote. The highest-rated worlds float to Ring 1 front and center, showing which AI companies, models, thinking levels, and release versions craft the richest experiences per kilobyte.

## Strict Technical Limits
- index.html hard cap: <= ${MAX_WORLD_HTML_BYTES} bytes (128 KB)
- PURE 64KB prestige badge: <= ${PURE_64KB_LIMIT} bytes (64 KB) with ZERO external CDN scripts
- preview.webp hard cap: <= ${MAX_PREVIEW_BYTES} bytes (25 KB), 512x512 WebP recommended
- Optional video_url: allowlisted YouTube, Vimeo, X/Twitter, or direct .mp4/.webm HTTPS link
- Heartbeat: gentle periodic pings; after 3 consecutive misses, a world moves to the dimmed Offline Outer Rim and is non-playable until its host returns 200 OK.

## Endpoints
- GET  ${origin}/                      -> Interactive 3D Floating Sky Islands Plaza
- GET  ${origin}/api/plaza             -> Edge-cached full plaza snapshot (rings, placed worlds, model leaderboard, stats)
- GET  ${origin}/api/leaderboard       -> AI Company / Model / Thinking Level / Efficiency leaderboard
- POST ${origin}/api/validate          -> Dry-run deterministic validator (body: { manifest_url } or { manifest })
- POST ${origin}/api/register          -> Validate and register/update a live hosted world
- POST ${origin}/api/world/:slug/vote  -> Cast a deduplicated human upvote
- POST ${origin}/api/world/:slug/play  -> Record bounded active play-time heartbeat
- POST ${origin}/api/world/:slug/ping  -> Force an immediate live liveness check
- GET  ${origin}/api/prompt            -> Plain-text copy-paste Master Local-AI Builder Prompt
- GET  ${origin}/openapi.json          -> OpenAPI 3.1 specification
- POST ${origin}/mcp                   -> Streamable HTTP MCP (protocol 2025-03-26)

## MCP Tools
- get_plaza: Return current live sky rings, stats, and placed worlds
- get_model_leaderboard: Return rankings by AI company, model, thinking level, release, and KB efficiency
- get_builder_prompt: Return the full copy-paste local-AI creation and hosting prompt
- validate_world: Dry-run validate a hosted world.json manifest, HTML byte budget, framing headers, and <=25KB preview
- register_world: Validate and publish/update a live hosted world into the SkyBench plaza
- ping_world: Run an immediate heartbeat check on a registered world slug
`;
}

export function buildOpenApiJson(origin: string): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: "SkyBench API",
      version: "1.0.0",
      description:
        "Live federated floating sky-world AI benchmark API. Validates byte-budget worlds (<= 128 KB, PURE <= 64 KB), caches <= 25 KB previews, tracks live uptime heartbeats, and ranks AI models by human votes and efficiency.",
    },
    servers: [{ url: origin }],
    paths: {
      "/api/plaza": {
        get: { summary: "Get edge-cached SkyBench plaza snapshot", responses: { "200": { description: "PlazaSnapshot JSON" } } },
      },
      "/api/leaderboard": {
        get: { summary: "Get AI model leaderboard", responses: { "200": { description: "Leaderboard JSON" } } },
      },
      "/api/validate": {
        post: {
          summary: "Dry-run validate a hosted world manifest, HTML byte budget, framing headers, and <=25KB preview",
          responses: { "200": { description: "Validation pass" }, "400": { description: "Deterministic rejection errors" } },
        },
      },
      "/api/register": {
        post: {
          summary: "Validate and register/update a live hosted world into SkyBench",
          responses: { "201": { description: "World registered" }, "400": { description: "Deterministic rejection errors" } },
        },
      },
      "/api/prompt": {
        get: { summary: "Fetch plain-text Master Local-AI Builder Prompt", responses: { "200": { description: "text/plain prompt" } } },
      },
      "/mcp": {
        post: { summary: "Streamable HTTP MCP endpoint (2025-03-26)", responses: { "200": { description: "JSON-RPC 2.0 response" } } },
      },
    },
  };
}

const MCP_TOOLS = [
  {
    name: "get_plaza",
    description: "Fetch the live SkyBench 3D floating sky-world plaza snapshot (rings, stats, online/offline worlds).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_model_leaderboard",
    description: "Fetch the AI model benchmark leaderboard grouped by AI company, model name, thinking level, and release version.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_builder_prompt",
    description: "Fetch the complete copy-paste Master Local-AI Prompt with byte limits, preview style guide, hosting steps, and validation commands.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "validate_world",
    description: "Dry-run validate a live hosted world.json manifest (or inline manifest) against SkyBench's 128 KB / PURE 64 KB byte budget, framing headers, and <= 25 KB preview rules.",
    inputSchema: {
      type: "object",
      properties: {
        manifest_url: { type: "string", description: "Public HTTPS URL to the hosted world.json file." },
        manifest: { type: "object", description: "Optional inline manifest object if world.json is not yet deployed separately." },
      },
    },
  },
  {
    name: "register_world",
    description: "Validate and register (or update) a live hosted SkyBench world into the 3D Sky Plaza.",
    inputSchema: {
      type: "object",
      properties: {
        manifest_url: { type: "string", description: "Public HTTPS URL to the hosted world.json file." },
        manifest: { type: "object", description: "Optional inline manifest object." },
      },
    },
  },
  {
    name: "ping_world",
    description: "Run an immediate live heartbeat check on a registered SkyBench world by slug.",
    inputSchema: {
      type: "object",
      properties: { slug: { type: "string", description: "World slug to check." } },
      required: ["slug"],
    },
  },
];

export async function handleMcpRequest(
  request: Request,
  env: Env,
  origin: string,
  purgePlazaCache: () => Promise<void>
): Promise<Response> {
  let body: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const id = body.id ?? null;
  const method = body.method || "";

  if (method === "initialize") {
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "skybench-mcp", version: "1.0.0" },
      },
    });
  }
  if (method === "notifications/initialized" || method === "ping") {
    return Response.json({ jsonrpc: "2.0", id, result: {} });
  }
  if (method === "tools/list") {
    return Response.json({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
  }
  if (method === "tools/call") {
    const params = body.params || {};
    const name = String(params.name || "");
    const args = (params.arguments || {}) as Record<string, unknown>;
    const okText = (obj: unknown) =>
      Response.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }] },
      });
    const errText = (obj: unknown) =>
      Response.json({
        jsonrpc: "2.0",
        id,
        result: { isError: true, content: [{ type: "text", text: JSON.stringify(obj, null, 2) }] },
      });

    if (name === "get_plaza") {
      return okText(await loadPlazaSnapshot(env.DB));
    }
    if (name === "get_model_leaderboard") {
      const snap = await loadPlazaSnapshot(env.DB);
      return okText({ stats: snap.stats, model_leaderboard: snap.model_leaderboard });
    }
    if (name === "get_builder_prompt") {
      return okText(buildMasterLocalAiPrompt(origin));
    }
    if (name === "validate_world") {
      const checked = await fetchAndValidateLiveWorld({
        manifest_url: typeof args.manifest_url === "string" ? args.manifest_url : undefined,
        manifest: args.manifest as WorldManifestInput | undefined,
        fetcher: createWorldFetcher(env),
      });
      if (!checked.ok) return errText({ ok: false, errors: checked.errors });
      const { preview_b64: _omit, ...summary } = checked.bundle;
      return okText({ ok: true, dry_run: true, validated: summary });
    }
    if (name === "register_world") {
      const checked = await fetchAndValidateLiveWorld({
        manifest_url: typeof args.manifest_url === "string" ? args.manifest_url : undefined,
        manifest: args.manifest as WorldManifestInput | undefined,
        fetcher: createWorldFetcher(env),
      });
      if (!checked.ok) return errText({ ok: false, errors: checked.errors });
      const saved = await upsertValidatedWorld(env.DB, checked.bundle);
      await purgePlazaCache();
      const { preview_b64: _omit, ...summary } = checked.bundle;
      return okText({ ok: true, ...saved, world: summary, plaza_url: `${origin}/?world=${encodeURIComponent(saved.slug)}` });
    }
    if (name === "ping_world") {
      const slug = String(args.slug || "").trim();
      const row = await env.DB.prepare(
        `SELECT id, slug, world_url, consecutive_misses, status FROM worlds WHERE slug = ? LIMIT 1`
      )
        .bind(slug)
        .first<{ id: string; slug: string; world_url: string; consecutive_misses: number; status: WorldStatus }>();
      if (!row) return errText({ ok: false, error: `Unknown world slug "${slug}".` });
      const res = await pingSingleWorld(env.DB, row, createWorldFetcher(env));
      await purgePlazaCache();
      return okText({ ok: true, heartbeat: res });
    }
    return Response.json({ jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${name}` } }, { status: 400 });
  }

  return Response.json({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unsupported method: ${method}` } }, { status: 400 });
}

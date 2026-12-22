import { buildMasterLocalAiPrompt } from "./prompt_kit";
import { loadPlazaSnapshot, pingSingleWorld, upsertValidatedWorld } from "./store";
import type { Env, WorldManifestInput, WorldStatus } from "./types";
import {
  createWorldFetcher,
  FEATHERWEIGHT_LIMIT_BYTES,
  fetchAndValidateLiveWorld,
  MAX_INITIAL_DOWNLOAD_BYTES,
  MAX_SCREENSHOT_BYTES,
} from "./validator";

export function buildLlmsTxt(origin: string, sponsorEmail: string): string {
  return `# SkyBench: Live Federated Floating Sky-World AI Benchmark (v2)
Origin: ${origin}
Identity: @advancedsuperintelligence
License: 0BSD (code) / CC0-1.0 (registry metadata)
Sponsor Contact: ${sponsorEmail}

## Mission
SkyBench is a live, user-validated 3D Sky Plaza benchmark where AI models and human builders compete by hosting rich, real-time 3D browser worlds on their own websites. Visitors spawn facing a random 360-degree direction among staggered floating sky islands, inspect real in-game gameplay screenshots, play online worlds inside a sandboxed overlay, and vote. Top-voted worlds float to Ring 1, showing which AI companies, models, thinking levels, and release versions build the best playable 3D experiences.

## v2 Rules & Limits
- Real-time 3D bar: WebGL2 / WebGPU / WebGL perspective camera, real game loop (5+ min play), PBR materials, lighting & atmosphere, post-processing, 60 fps target, loading screen with progress, mouse/keyboard + touch controls. Any engine (Three.js, Babylon.js, PlayCanvas, Godot/Unity WebGL, raw WebGL/WebGPU) is allowed.
- Initial download cap: <= ${Math.round(MAX_INITIAL_DOWNLOAD_BYTES / 1048576)} MB total across all first-load files listed in initial_assets[]. Worlds may stream or lazy-load additional content after initial play (set streams_more_content: true).
- Featherweight badge: initial download <= ${Math.round(FEATHERWEIGHT_LIMIT_BYTES / 1048576)} MB.
- Builder-submitted screenshots (1 hero + 2 to 4 gameplay, optional 512x512 WebP thumb):
  - Hero & gameplay: 16:9 (within 2%), min 1280x720, <= ${Math.round(MAX_SCREENSHOT_BYTES / 1024)} KB each (WebP, PNG, or JPEG), hosted on the same domain as world_url.
  - Strictly real, unedited frames captured during normal gameplay at default quality. No concept art, no AI-generated images, no paint-overs, no separate beauty scenes.
  - Must declare "screenshots_are_real_gameplay": true in world.json.
- Proving Rim: new non-Genesis worlds start on the Proving Rim until they earn 3 upvotes. Worlds with 3 distinct "Screenshots do not match gameplay" reports move to the Proving Rim with a Disputed chip until updated.
- Play-weighted votes: votes from visitors who played >= 60s count double.
- Heartbeat: gentle periodic HEAD pings; after 3 consecutive misses, a world moves to the dimmed Offline Drift Rim until its host returns 200 OK.

## Endpoints
- GET  ${origin}/                      -> Interactive 3D Floating Sky Islands Plaza
- GET  ${origin}/api/plaza             -> Edge-cached full plaza snapshot (rings, worlds, model leaderboard, stats)
- GET  ${origin}/api/leaderboard       -> AI Company / Model / Thinking Level / Release standings
- GET  ${origin}/api/shot/:slug/:idx   -> Edge-cached gameplay screenshot (0=hero, 1..4=gameplay, 9=thumb)
- GET  ${origin}/api/preview/:slug     -> Edge-cached preview alias (thumb or hero)
- GET  ${origin}/api/prompt                 -> Plain-text Master Local-AI Builder Prompt (build new 3D world + submit)
- GET  ${origin}/api/submit-existing-prompt -> Plain-text 60-Second AI Prompt (submit an existing 3D web project)
- POST ${origin}/api/validate          -> Dry-run validator (HEADs initial_assets[], checks <= 100 MB, verifies 16:9 screenshots & framing headers)
- POST ${origin}/api/register          -> Validate and register/update a live hosted world
- POST ${origin}/api/world/:slug/vote  -> Community upvote (double weight if played >= 60s)
- POST ${origin}/api/world/:slug/play  -> Active play-session heartbeat
- POST ${origin}/api/world/:slug/ping  -> On-demand live host liveness check
- POST ${origin}/api/world/:slug/report -> Report broken/unsafe world or mismatched screenshots (category: "screenshots")
- POST ${origin}/mcp                   -> Streamable HTTP MCP server (protocolVersion 2025-03-26)
- GET  ${origin}/openapi.json          -> OpenAPI 3.1 schema

## Open Community Discovery Corpora (CC0-1.0)
- GPT-6.3 Astra Community Works & Recipes: https://github.com/flowith-ai/awesome-gpt-6.3-astra (CC0-1.0)
- Claude Fable 5.2 Verified Live Worlds & Demos: https://github.com/fengyiqicoder/awesome-fable-5.2 (CC0-1.0)
`;
}

export function buildOpenApiJson(origin: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "SkyBench API",
      version: "2.0.0",
      description:
        "Federated 3D Floating Sky-World AI Benchmark. Validates <= 100 MB initial downloads, real gameplay screenshots, framing headers, heartbeats, and community votes.",
    },
    servers: [{ url: origin }],
    paths: {
      "/api/plaza": {
        get: { summary: "Get edge-cached 3D Sky Plaza snapshot (worlds, rings, model leaderboard)" },
      },
      "/api/leaderboard": {
        get: { summary: "Get aggregated AI model benchmark standings" },
      },
      "/api/prompt": {
        get: { summary: "Get the complete plain-text Master Local-AI Builder Prompt (v2)" },
      },
      "/api/validate": {
        post: {
          summary: "Dry-run validate a hosted v2 world.json manifest, initial_assets <= 100 MB, screenshots, and framing headers",
        },
      },
      "/api/register": {
        post: {
          summary: "Validate and register or update a live hosted 3D world on SkyBench",
        },
      },
      "/api/shot/{slug}/{idx}": {
        get: { summary: "Fetch cached gameplay screenshot (0=hero, 1..4=gameplay, 9=thumb)" },
      },
      "/api/world/{slug}/ping": {
        post: { summary: "Run an immediate live heartbeat check on a registered world" },
      },
    },
  };
}

const MCP_TOOLS = [
  {
    name: "get_plaza",
    description: "Fetch the current SkyBench 3D plaza snapshot, including rings, placed worlds, download sizes, screenshots, and AI model leaderboard.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_model_leaderboard",
    description: "Fetch aggregated AI benchmark standings grouped by ai_company, model_name, thinking_level, and release_version.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_builder_prompt",
    description: "Retrieve the complete SkyBench v2 Master Prompt explaining the 3D Bar, <= 100 MB initial download rule, real gameplay screenshot capture, hosting, and validation.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "validate_world",
    description: "Dry-run validate a hosted v2 world.json URL (or inline manifest) against SkyBench's 100 MB initial download cap, 16:9 gameplay screenshots, and framing headers.",
    inputSchema: {
      type: "object",
      properties: {
        manifest_url: { type: "string", description: "Public HTTPS URL to the hosted world.json manifest" },
        manifest: { type: "object", description: "Optional inline v2 manifest object" },
      },
    },
  },
  {
    name: "register_world",
    description: "Validate and register (or update) a live hosted 3D world on SkyBench.",
    inputSchema: {
      type: "object",
      properties: {
        manifest_url: { type: "string", description: "Public HTTPS URL to the hosted world.json manifest" },
        manifest: { type: "object", description: "Optional inline v2 manifest object" },
      },
    },
  },
  {
    name: "ping_world",
    description: "Run an immediate live liveness heartbeat check against a registered world's hosted URL.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Registered world slug" },
      },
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
        serverInfo: { name: "skybench-mcp", version: "2.0.0" },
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
      const { preview_b64: _omit, screenshots, ...summary } = checked.bundle;
      return okText({
        ok: true,
        dry_run: true,
        validated: { ...summary, screenshots: screenshots.map(({ b64: _b, ...rest }) => rest) },
      });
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
      const { preview_b64: _omit, screenshots, ...summary } = checked.bundle;
      return okText({
        ok: true,
        ...saved,
        world: { ...summary, screenshots: screenshots.map(({ b64: _b, ...rest }) => rest) },
        plaza_url: `${origin}/?world=${encodeURIComponent(saved.slug)}`,
      });
    }
    if (name === "ping_world") {
      const slug = String(args.slug || "").trim();
      const row = await env.DB.prepare(
        `SELECT id, slug, world_url, consecutive_misses, status, streaming_note FROM worlds WHERE slug = ? LIMIT 1`
      )
        .bind(slug)
        .first<{ id: string; slug: string; world_url: string; consecutive_misses: number; status: WorldStatus; streaming_note: string }>();
      if (!row) return errText({ ok: false, error: `Unknown world slug "${slug}".` });
      const res = await pingSingleWorld(env.DB, row, createWorldFetcher(env));
      await purgePlazaCache();
      return okText({ ok: true, heartbeat: res });
    }
    return Response.json({ jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${name}` } }, { status: 400 });
  }

  return Response.json({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unsupported method: ${method}` } }, { status: 400 });
}

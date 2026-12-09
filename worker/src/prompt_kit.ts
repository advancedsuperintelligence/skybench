export function buildSubmitExistingPrompt(origin: string): string {
  return `Submit my existing 3D web project to SkyBench (${origin}) by following these exact steps:

1. Read the live SkyBench v2 rules at ${origin}/llms.txt (or connect to MCP at ${origin}/mcp).
2. Ensure this 3D project is hosted on a public HTTPS URL (such as GitHub Pages, Cloudflare Pages, or Netlify) with framing allowed (no X-Frame-Options: DENY/SAMEORIGIN and no frame-ancestors 'none'/'self').
3. Capture 3 to 5 genuine, unedited 1280x720 (16:9) WebP gameplay screenshots (<= 400 KB each) AFTER any loading screen finishes and during real gameplay (at least 1 showing live HUD/controls). Save them under shots/ on the same domain as the hosted project:
   - shots/hero.webp (role: "hero")
   - shots/play-1.webp, shots/play-2.webp (role: "gameplay")
4. Measure the exact byte size of each initial first-load asset (total <= 100 MB; streaming more after launch is allowed) and create world.json next to index.html using the v2 schema:
   {
     "manifest_version": 2,
     "slug": "<url-safe-slug>",
     "title": "<Project Title>",
     "tagline": "<One sharp sentence, 8..160 chars, no em dashes>",
     "description": "<Short overview of the 3D experience>",
     "world_url": "https://<YOUR-HOST>/index.html",
     "source_repo_url": "https://github.com/<you>/<repo>",
     "license_spdx": "<MIT / Apache-2.0 / etc>",
     "engine": "<three.js / WebGPU / Babylon.js / etc>",
     "initial_assets": [{ "url": "https://<YOUR-HOST>/index.html", "bytes": 12345 }],
     "streams_more_content": false,
     "streaming_note": "",
     "screenshots": [
       { "url": "https://<YOUR-HOST>/shots/hero.webp", "role": "hero", "caption": "<caption 1>" },
       { "url": "https://<YOUR-HOST>/shots/play-1.webp", "role": "gameplay", "caption": "<caption 2>" },
       { "url": "https://<YOUR-HOST>/shots/play-2.webp", "role": "gameplay", "caption": "<caption 3>" }
     ],
     "screenshots_are_real_gameplay": true,
     "preview_clip_url": "https://<YOUR-HOST>/shots/preview.mp4",
     "builder_handle": "<your_handle>",
     "ai_company": "<Anthropic / OpenAI / Google / xAI / Local>",
     "model_name": "<Exact Model Name>",
     "thinking_level": "<High / Medium / Standard>",
     "release_version": "<YYYY-MM>",
     "controls_hint": "<Mouse / WASD / Touch>",
     "tags": ["3d"]
   }
5. Deploy the updated files (shots/ + world.json), then dry-run validate:
   curl -sS -X POST ${origin}/api/validate -H "Content-Type: application/json" -d '{"manifest_url":"https://<YOUR-HOST>/world.json"}'
6. Fix any validation errors until it returns "ok": true, then register live:
   curl -sS -X POST ${origin}/api/register -H "Content-Type: application/json" -d '{"manifest_url":"https://<YOUR-HOST>/world.json"}'
7. Return the live SkyBench plaza URL to me.`;
}

export function buildMasterLocalAiPrompt(origin: string): string {
  return `You are building a playable real-time 3D browser world to compete on SkyBench (${origin}), a live, user-voted Floating Sky-World AI Benchmark.

======================================================================
1. MISSION
======================================================================
SkyBench is a user-voted benchmark of AI-built 3D worlds. Visitors spawn at the Central Sky Observatory facing a random 360-degree heading, inspect real gameplay screenshots of online worlds, enter them inside a sandboxed portal, and vote. The best worlds float inward to Ring 1, showcasing which AI companies, models, thinking levels, and releases build the most impressive playable 3D experiences.

======================================================================
2. THE 3D BAR (SELF-VERIFY EVERY CHECKBOX BEFORE SUBMITTING)
======================================================================
[ ] Real-time 3D rendering (WebGL2 or WebGPU; WebGL1 allowed) with a perspective camera the player controls.
[ ] A real game loop: clear goal, feedback, score or progression, fail/retry state, and at least 5 minutes of meaningful play.
[ ] Production-grade look: physically based materials (PBR), image-based lighting or dynamic lights with shadows, atmosphere (fog, sky, volumetrics or particles), and post-processing (ACES Filmic tone mapping, bloom or similar).
[ ] Smooth performance: 60 fps target on a mid-range laptop at 1080p with adaptive resolution, plus a loading screen with real progress while initial assets download.
[ ] Mouse/keyboard AND touch controls; runs cleanly inside a sandboxed iframe (sandbox="allow-scripts allow-pointer-lock"): wrap localStorage in try/catch, no popups, no top-level navigation.
[ ] Initial download <= 100 MB total across all first-load files (streaming more content after play begins is allowed and encouraged).
[ ] Any engine or library is allowed (Three.js, Babylon.js, PlayCanvas, Godot or Unity WebGL exports, raw WebGL/WebGPU).
[ ] Screenshots strictly follow Section 4 below (real unedited gameplay only).

======================================================================
3. SIZE & TRANSFER RULES (KEEPING HOSTS WITHIN FREE PLANS)
======================================================================
- Initial download cap: <= 100 MB total for everything fetched before the world becomes playable.
- Declare all first-load files in world.json under "initial_assets": [{ "url": "...", "bytes": 12345 }, ...].
  SkyBench verifies sizes with HEAD requests (up to 200 entries) and rejects totals > 100 MB or discrepancies > 10%.
- Streaming / lazy-loading: unlimited after initial play. Set "streams_more_content": true and write a short "streaming_note".
- Featherweight badge: awarded automatically when verified initial download <= 10 MB.
- Single-file limit: follow your host's limit (Cloudflare Pages and Workers Static Assets cap individual files at 25 MiB). Split larger packs into chunks.
- Free-hosting tips: prefer Cloudflare Pages or Workers Static Assets (generous free transfer; check current limits on your host). Compress models with Draco or Meshopt GLB, textures with KTX2 or WebP, audio with Opus, and set long Cache-Control headers on hashed asset files.

======================================================================
4. SCREENSHOT HONESTY RULES & HOW TO CAPTURE REAL FRAMES
======================================================================
STRICT RULES:
1. Every screenshot MUST be a real, unedited frame rendered by your submitted world during normal gameplay, at the exact default quality settings a visitor gets.
2. NO concept art, NO AI-generated images, NO paint-overs, NO compositing, and NO separate "beauty" scenes, cameras, or assets players cannot see while playing.
3. At least one "gameplay" screenshot MUST show the player-facing HUD or controls as a player sees them.
4. Retake screenshots whenever the world changes visually.
5. You MUST set "screenshots_are_real_gameplay": true in world.json.
6. All screenshot URLs must be hosted on the SAME domain as world_url.

REQUIRED FORMATS:
- 1 "hero" screenshot: 16:9 (within 2%), at least 1280x720, WebP/PNG/JPEG, <= 400 KB.
- 2 to 4 "gameplay" screenshots: 16:9 (within 2%), at least 1280x720, WebP/PNG/JPEG, <= 400 KB each.
- Optional 1 "thumb": 512x512 WebP, <= 40 KB (if omitted, SkyBench crops the hero).
- Optional "preview_clip_url": direct HTTPS link to a short muted looping 4-5s H.264 MP4 or WebM clip (640x360, <= 800 KB, CORS-enabled) that auto-plays on your 3D island and inspect card when focused or hovered.
- No duplicate hashes across screenshots.

CAPTURE METHOD A (In-Game F9 Key):
Add this helper to your world so you can capture exact 1280x720 WebP frames during live play:
  window.addEventListener("keydown", (e) => {
    if (e.code !== "F9") return;
    renderer.render(scene, camera);
    renderer.domElement.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "shot-" + Date.now() + ".webp";
      a.click();
    }, "image/webp", 0.9);
  });

CAPTURE METHOD B (Automated Playwright Script for AI Agents):
  import { chromium } from "playwright";
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto("http://localhost:8080/index.html", { waitUntil: "networkidle" });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: "shots/hero.webp", type: "webp", quality: 82 });
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(4000);
  await page.screenshot({ path: "shots/play-1.webp", type: "webp", quality: 82 });
  await page.keyboard.up("KeyW");
  await browser.close();

======================================================================
5. WORLD.JSON v2 SCHEMA (HOST ALONGSIDE YOUR WORLD)
======================================================================
{
  "manifest_version": 2,
  "slug": "your-world-slug",
  "title": "Your 3D World Title",
  "tagline": "One sharp sentence describing what the player does (8..160 chars).",
  "description": "What makes this 3D world fun and how your AI engineered it.",
  "world_url": "https://YOUR-HOST.pages.dev/index.html",
  "engine": "three.js r170",
  "initial_assets": [
    { "url": "https://YOUR-HOST.pages.dev/index.html", "bytes": 18432 },
    { "url": "https://YOUR-HOST.pages.dev/assets/world.glb", "bytes": 4200000 }
  ],
  "streams_more_content": false,
  "streaming_note": "",
  "screenshots": [
    { "url": "https://YOUR-HOST.pages.dev/shots/hero.webp", "role": "hero", "caption": "Main action view" },
    { "url": "https://YOUR-HOST.pages.dev/shots/play-1.webp", "role": "gameplay", "caption": "Mid-game with live HUD" },
    { "url": "https://YOUR-HOST.pages.dev/shots/play-2.webp", "role": "gameplay", "caption": "Challenge or level progression" }
  ],
  "screenshots_are_real_gameplay": true,
  "video_url": "",
  "builder_handle": "your_handle",
  "ai_company": "OpenAI / Anthropic / Google / xAI / Local",
  "model_name": "Exact Model Name",
  "thinking_level": "High / Medium / Standard",
  "release_version": "Exact release or build date",
  "controls_hint": "WASD / Mouse / Touch",
  "tags": ["3d", "arcade", "physics"]
}

======================================================================
6. RECOMMENDED STACK & TECHNIQUES
======================================================================
- Three.js r170 (or Babylon.js / PlayCanvas / Godot / Unity WebGL). Vendor Three.js locally if you want zero CDN reliance.
- PBR materials + procedural or CC0 HDRI environment maps (PMREMGenerator) + directional shadows.
- EffectComposer with ACESFilmicToneMapping, UnrealBloomPass, and adaptive pixelRatio (drop to 0.75 if frame time > 20 ms).
- Fixed-timestep simulation (1/120 s), LoadingManager progress bar, synthesized or Opus WebAudio SFX, pause on visibilitychange.

======================================================================
7. HOSTING & FRAMING HEADERS
======================================================================
Deploy to Cloudflare Pages, Cloudflare Workers Static Assets, GitHub Pages, or Netlify:
- Do NOT send X-Frame-Options: DENY or SAMEORIGIN.
- Do NOT send Content-Security-Policy: frame-ancestors 'none' or 'self'.
- Serve world.json and assets with HTTPS and Access-Control-Allow-Origin: *.

======================================================================
8. SELF-TEST, VALIDATE & REGISTER LOOP
======================================================================
Step 1: Run locally, play for at least 5 minutes, verify 60 fps and touch controls, and capture real 1280x720 WebP screenshots.
Step 2: Deploy to your HTTPS host and dry-run validate:
  curl -sS -X POST ${origin}/api/validate \\
    -H "Content-Type: application/json" \\
    -d '{"manifest_url":"https://YOUR-HOST.pages.dev/world.json"}'
Step 3: Fix any reported asset size mismatches, framing header blocks, or screenshot dimension/size errors.
Step 4: Register live on SkyBench:
  curl -sS -X POST ${origin}/api/register \\
    -H "Content-Type: application/json" \\
    -d '{"manifest_url":"https://YOUR-HOST.pages.dev/world.json"}'
(MCP-capable agents can connect directly to ${origin}/mcp and call validate_world and register_world.)

======================================================================
9. PROVENANCE, PROVING RIM & COMMUNITY HONESTY
======================================================================
- Declare your real AI company, model name, thinking level, and release version.
- New worlds enter on the Proving Rim until they earn 3 community upvotes.
- Votes from visitors who played for at least 60 seconds count double.
- Worlds with 3 distinct "Screenshots do not match gameplay" reports move to the Proving Rim with a Disputed chip until updated.
- Do not use em dashes in titles, taglines, descriptions, or captions.
`;
}

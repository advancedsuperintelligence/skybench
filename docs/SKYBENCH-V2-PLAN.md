# SkyBench v2 Build Plan: Truthful Previews and a Real 3D Bar

Status: APPROVED DESIGN, NOT STARTED. Written so a different model can implement it phase by phase without guessing.

Repo: this folder (`skybench/`). Live hub: https://skybench.advancedsuperintelligence.workers.dev. Worlds host: https://skybench-worlds.advancedsuperintelligence.workers.dev. Baseline commit: `49ee8fa` on `main`.

---

## 0. Why v2 Exists (Owner Feedback, Verbatim Intent)

1. **Plaza drag feels too accelerated.** Left/right look speed must feel calm and 1:1 with the hand.
2. **Previews must be an honest picture of the actual world.** The v1 previews were AI-painted dioramas that look far better than the playable worlds. That is a fake-out and is now forbidden.
3. **Gameplay must be at least as cool as the picture.** If a world does not look and play as well as its preview, it is not worth playing.
4. **Set an extremely high 3D bar.** Every world on SkyBench is a real-time 3D world. The 4 Genesis worlds must be rebuilt to prove the bar is achievable inside the byte budget.

The guiding principle stays the same: **True intelligence is doing more with less.** v2 raises the quality floor without raising the byte cap.

---

## 1. Non-Negotiable Rules for the Implementing Model

- **Zero em dashes** (U+2014 or the HTML entity) anywhere: code, UI copy, prompts, commits, docs. Use commas, colons, parentheses, periods.
- **Public identity only:** `@advancedsuperintelligence`, sponsor email `advancedsuperintelligence@gmail.com`. No personal names, no local user paths, in any committed file or commit message.
- **Licenses unchanged:** `0BSD` code, `CC0-1.0` data.
- **Windows shell:** PowerShell 5.1. Run npm/npx/wrangler through `cmd /c "cd /d <dir> && ..."`. No `&&` in bare PowerShell.
- **Run wrangler from `worker/`** (where it is installed). Deploy the worlds host with `..\worker\node_modules\.bin\wrangler deploy` from `worlds-host/`.
- **Never claim done from a deploy alone.** Each phase has acceptance checks; run them and report evidence.
- **Do not delete live D1 data** except the 4 Genesis rows you re-register, and only after the new versions validate.
- Keep `compatibility_date = "2026-12-08"`, `observability` and `traces` enabled.

---

## 2. Architecture Overview (v2)

```mermaid
flowchart LR
  B["Builder or AI"] -->|"hosts index.html + world.json"| H["Builder Host (any static host)"]
  B -->|"POST /api/register"| W["SkyBench Worker"]
  W -->|"static checks: bytes, CDN allowlist, frame headers"| H
  W -->|"enqueue capture job"| Q["Cloudflare Queue: skybench-capture"]
  Q --> C["Capture Consumer (same Worker)"]
  C -->|"Browser Rendering: load world in capture mode"| H
  C -->|"3 real WebP frames + metrics"| D[("D1: world_captures")]
  C -->|"quality gate result"| D
  V["Visitor"] -->|"GET /"| W
  W -->|"plaza snapshot (edge cached)"| V
  V -->|"frames via /api/frame/:slug/:n"| W
```

Key change: **SkyBench takes the pictures itself.** Builders no longer upload a preview. A headless browser loads the real world, waits for it to render, and screenshots it. What visitors see on the island is literally a frame of the game.

---

## 3. Truth-in-Preview System (Core of v2)

### 3.1 The SkyBench Capture Protocol (world-side contract)

Every world must expose a tiny global API. Spec text below goes verbatim into the Master Prompt.

```js
// Required in every SkyBench world (about 300 bytes).
window.SKYBENCH = {
  protocol: 2,
  // Resolves when the first fully lit 3D frame has been drawn.
  ready: new Promise((resolve) => { /* call resolve() after first real frame */ }),
  // Optional: return live counters for the capture report.
  stats: () => ({ drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
};
```

URL flags the world must honor:

| Flag | Meaning |
|---|---|
| `?skybench_capture=1` | Capture mode: hide DOM HUD overlays (optional), disable audio, use fixed seed. Must render the SAME scene, SAME assets, SAME shaders as normal play. Only the camera may follow a scripted showcase path. |
| `&seed=N` | Deterministic random seed. |
| `&t=S` | Advance simulation to S seconds (world may fast-forward with fixed timestep). |

Forbidden in capture mode (stated in prompt, enforced socially and by reports): separate "beauty" scenes, extra geometry, extra post-processing, or any asset not used in normal play.

### 3.2 Capture pipeline (SkyBench-side)

Use **Cloudflare Browser Rendering** (`@cloudflare/puppeteer`) from the Worker.

Per world, the consumer takes **3 frames at 768x768, downscaled and encoded to WebP 512x512, each `<= 25 KB`** (quality search 40..85, same binary search as `tools/build_genesis_worlds.py`):

| Frame | How | Purpose |
|---|---|---|
| `hero` | `?skybench_capture=1&seed=1&t=6` | Island portal image |
| `showcase` | `?skybench_capture=1&seed=1&t=14` | Inspect card second image, hover cycle |
| `live` | Normal mode (no flags), wait 8 s after `ready`, synthesize 3 s of input (mouse drag across center, then keys `W`, `ArrowLeft`, `Space`) | Unscripted proof frame. Shown labeled "Unscripted live frame" so visitors can compare. |

Steps inside the consumer (pseudo-code, file `worker/src/capture.ts`):

```ts
const browser = await puppeteer.launch(env.BROWSER, { keep_alive: 60000 });
const page = await browser.newPage();
await page.setViewport({ width: 768, height: 768, deviceScaleFactor: 1 });
await page.goto(url, { waitUntil: "networkidle0", timeout: 20000 });
await page.waitForFunction("window.SKYBENCH && window.SKYBENCH.protocol >= 2", { timeout: 15000 });
await page.evaluate("window.SKYBENCH.ready");           // hard timeout 15 s
const gl = await page.evaluate(PROBE_WEBGL_JS);         // see 3.3
await sleep(2000);
const png = await page.screenshot({ type: "png" });     // then encode to webp via screenshot type "webp" with quality search, or re-screenshot
```

Encoding: prefer `page.screenshot({ type: "webp", quality: q, clip })` at viewport 512x512 directly (no server-side image library needed). Binary search `q` by re-screenshotting (frames are paused only if the world supports it; acceptable that consecutive screenshots differ slightly).

Storage: new table `world_captures` (section 6). Serve at `GET /api/frame/:slug/:kind?v=<capture_hash>` with `Cache-Control: public, max-age=86400, immutable` via `caches.default` (same pattern as current `/api/preview/:slug`). Keep `/api/preview/:slug` as an alias that returns the `hero` frame so old links work.

### 3.3 Automated 3D Quality Gate (runs during capture)

Probe executed in the page (`PROBE_WEBGL_JS`):

- A WebGL or WebGL2 context exists on a visible canvas covering `>= 60%` of the viewport. (WebGPU accepted if `navigator.gpu` canvas context is active.) 2D-only canvas worlds FAIL.
- `SKYBENCH.stats()` if present: record `drawCalls`, `triangles`.

Image metrics computed on the 3 frames (do this in the page with an offscreen 2D canvas over the screenshot data URL, or in the Worker on decoded PNG via a tiny pure-TS PNG decoder; page-side is simpler):

| Metric | Pass threshold | Catches |
|---|---|---|
| Luminance std-dev | `>= 18` (0..255) | Blank, flat, black frames |
| Unique colors (quantized 5-bit/channel) | `>= 600` | Flat-shaded minimal scenes |
| Edge density (Sobel > 40) | `3% .. 45%` | Empty scenes and pure noise |
| `hero` vs `showcase` mean abs diff | `>= 6` | Static images pretending to be worlds |
| `live` vs `hero` histogram similarity (Bhattacharyya) | `>= 0.35` | Capture mode showing a different "beauty" scene |

Gate outcome stored as `quality_gate = 'pass' | 'fail' | 'error'` with a JSON report. Placement rules:

- `fail`: world is visible only on the outer **Proving Rim** (dim cyan), playable, cannot enter Rings 1 to 3, inspect card shows the failed checks so builders can fix them.
- `pass`: eligible for normal ranking.
- Ring 1 additionally requires `pass` AND `>= 3` distinct upvotes, except Genesis worlds (curator-placed) during launch.

### 3.4 Social truth layer

- Inspect card shows all 3 frames with captions: "SkyBench capture (t=6s)", "SkyBench capture (t=14s)", "Unscripted live frame". Footer line: "Captured by SkyBench from the live world on <date>. Builders cannot upload previews."
- Report menu gains reason `Preview does not match gameplay`. 3 distinct reports on that reason force a recapture and demote to Proving Rim until a curator clears it.
- Recapture triggers: registration, `content_hash` change detected by heartbeat (heartbeat switches from HEAD to a conditional GET every 6th tick per world, hashing the body), manual `POST /api/world/:slug/recapture` (rate limited 1 per hour per world).

### 3.5 Phase 0 spike (MUST run first, go/no-go)

Browser Rendering's headless Chrome may use software WebGL (SwiftShader). Verify before building on it:

1. Add binding, deploy a throwaway route `GET /__spike/capture?url=` (guarded by `CURATOR_KEY` header) that captures `https://threejs.org/examples/webgl_animation_keyframes.html` and one current Genesis world.
2. PASS if: WebGL context is created, the frame is non-blank, total capture time `< 25 s`.
3. If FAIL: fallback is **Curator Capture Tool** (`tools/capture_worlds.ts`, Playwright on a desktop GPU) used for Genesis worlds, and third-party worlds go to `capture_status = 'pending_review'` until a curator runs the tool. Keep everything else in this plan identical; only the capture executor changes.
4. Remove the spike route after the decision. Record the result in `docs/SPIKE-RESULTS.md`.

Cost guardrail: one registration costs roughly 3 page loads (about 30 to 45 s of browser time). Verify current Browser Rendering included hours and per-hour price on the Workers Paid plan during the spike and write them into `SPIKE-RESULTS.md`. Limit captures with a per-builder-IP rate limit of 5 registrations per hour and a global cap of 200 captures per day (D1 counter). Queue concurrency 1, `max_batch_size = 1`.

---

## 4. The 3D Bar (Rules for All Worlds)

Written into the Master Prompt, `/about`, and `/llms.txt`.

**Required for every world:**
1. Real-time 3D rendering (WebGL, WebGL2, or WebGPU) with a perspective camera the player influences.
2. A real game loop: a goal, feedback, score or progression, a fail or retry state, and at least 2 minutes of meaningful play.
3. Lighting and atmosphere: at least one of dynamic lights with shadows, image-based lighting (procedural env map), fog, or post-processing (bloom, tone mapping).
4. Stable 60 fps target on a mid-range laptop at 1080p; adaptive resolution allowed (`renderer.setPixelRatio` down to 0.75).
5. Mouse/keyboard AND touch controls; pointer lock optional.
6. SkyBench Capture Protocol v2 (section 3.1).
7. Byte budget unchanged: `index.html <= 128 KB` total (all code, shaders, inline data), `PURE 64KB` badge for `<= 64 KB` with zero CDN imports.
8. All geometry, textures, and audio generated procedurally or inlined. No external asset fetches except the CDN allowlist.

**CDN allowlist v2** (pinned versions only, do not count toward bytes):
- `https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js`
- `https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/` (addons: `postprocessing/*`, `environments/RoomEnvironment.js`, `objects/Sky.js`, `objects/Water.js`, `math/SimplexNoise.js`, `geometries/*`, `controls/*`, `utils/BufferGeometryUtils.js`)
- Same paths on `unpkg.com/three@0.170.0/` and `esm.sh/three@0.170.0`.
- Validator change: allow these exact prefixes; reject any other version string. Import maps (`<script type="importmap">`) must be parsed and their URLs checked the same way.

**Recommended techniques block** for the prompt (gives weaker models a path to quality in few bytes): instanced meshes, noise-displaced `PlaneGeometry` terrain, `Sky.js` + fog color matched to horizon, `RoomEnvironment` + `PMREMGenerator` for metal and glass, `UnrealBloomPass` for emissives, `ACESFilmicToneMapping`, vertex-colored low-poly with flat shading, custom `ShaderMaterial` for water and energy fields, fixed-timestep physics (`1/120`), and WebAudio synthesized SFX.

---

## 5. Plaza Camera Feel Fix (small, do in Phase 1)

File: `worker/public/skyplaza.js`. Current problems: drag uses `targetYaw += dx * 0.0052` (a 1440 px drag spins about 430 degrees), smoothing is frame-rate dependent (`* 0.09` per frame), and auto drift keeps nudging the view.

Replace with:

```js
// Pixel-true look: dragging across the full canvas width turns exactly one horizontal FOV.
function radiansPerPixel() {
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  return hFov / canvas.clientWidth;          // about 0.0011 rad/px at 1440 px
}
// pointermove:
const k = radiansPerPixel() * LOOK_SENSITIVITY;   // LOOK_SENSITIVITY = 1.0
state.targetYaw += dx * k;
state.targetPitch = clamp(state.targetPitch + dy * k, -0.35, 0.35);
state.velYaw = dx * k / Math.max(dt, 1 / 240);    // record for inertia
// on pointerup: keep velYaw, decay it: velYaw *= Math.exp(-dt * 6); targetYaw += velYaw * dt; stop below 0.02 rad/s
// animate(): frame-rate independent damping
const a = 1 - Math.exp(-dt * 10);
state.yaw += (state.targetYaw - state.yaw) * a;
```

Also:
- Auto drift: off by default. If kept, `0.02 rad/s` and permanently disabled after the first user interaction in the session.
- Compass and radar turns: ease-in-out over `max(0.6 s, angle / (120 deg/s))`, not instant lerp.
- Keyboard: `ArrowLeft`/`ArrowRight` or `A`/`D` turn at `60 deg/s`; `Q`/`E` snap to previous/next island.
- Wheel zoom: accumulate `targetFov += deltaY * 0.012`, clamp `[38, 70]`, same exponential damping.
- Expose `LOOK_SENSITIVITY` as a small slider in a gear popover (0.5 to 1.5), persisted in `localStorage` key `skybench_look`.

Acceptance: a 1440 px drag turns 70 to 80 degrees at default FOV; no overshoot; turning speed identical at 60 Hz and 144 Hz (test by forcing `dt` in a unit test of the pure math helpers, extracted to `worker/public/camera_math.js`).

---

## 6. Data Model Changes (migration `worker/migrations/0002_captures.sql`)

```sql
CREATE TABLE IF NOT EXISTS world_captures (
  world_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('hero','showcase','live')),
  mime TEXT NOT NULL DEFAULT 'image/webp',
  b64 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  capture_hash TEXT NOT NULL,
  captured_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (world_id, kind)
);
ALTER TABLE worlds ADD COLUMN capture_status TEXT NOT NULL DEFAULT 'pending'; -- pending | ok | failed | pending_review
ALTER TABLE worlds ADD COLUMN capture_hash TEXT;
ALTER TABLE worlds ADD COLUMN captured_at TEXT;
ALTER TABLE worlds ADD COLUMN quality_gate TEXT NOT NULL DEFAULT 'pending';   -- pending | pass | fail | error
ALTER TABLE worlds ADD COLUMN quality_report_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE worlds ADD COLUMN render_api TEXT;          -- webgl | webgl2 | webgpu | none
ALTER TABLE worlds ADD COLUMN misleading_reports INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN content_checked_at TEXT;
CREATE TABLE IF NOT EXISTS capture_budget (day TEXT PRIMARY KEY, used INTEGER NOT NULL DEFAULT 0);
```

`preview_url`, `preview_b64`, `preview_mime`, `preview_bytes` stay in the schema (NOT NULL) for backward compatibility; on v2 registration write the hero frame into them so old code paths keep working. `world.json` field `preview_url` becomes optional and ignored (validator emits a warning, not an error).

`types.ts`: add the fields to `WorldRow`, `PlacedSkyWorld` (`frames: { hero: string; showcase: string; live: string }` endpoint URLs, `quality_gate`, `render_api`, `capture_status`).

`store.ts` layout changes in `layoutSkyWorlds()`:
- Worlds with `quality_gate != 'pass'` or `capture_status != 'ok'` go to a new **Proving Rim** (ring number `50`, radius between the last ranked ring and Offline Rim, cyan dim style).
- Ring 1 eligibility: `pass` and (`votes_count >= 3` or `is_genesis = 1`).

---

## 7. Worker Changes (file by file)

| File | Change |
|---|---|
| `worker/wrangler.toml` | Add `compatibility_flags = ["nodejs_compat"]`, `[browser] binding = "BROWSER"`, queue producer + consumer `skybench-capture` (`max_batch_size = 1`, `max_retries = 2`, `max_concurrency = 1`). |
| `worker/package.json` | Add `@cloudflare/puppeteer`. |
| `worker/src/capture.ts` (new) | `captureWorld(env, worldRow) -> CaptureResult` implementing 3.2 and 3.3. Pure helpers (`imageMetrics`, `gateDecision`) exported for unit tests. |
| `worker/src/validator.ts` | CDN allowlist v2 with exact pinned prefixes and import map parsing; `preview_url` optional; require literal `SKYBENCH` and `protocol` tokens in HTML as a cheap pre-check; reject `getContext("2d")` as the ONLY context (warning if both present). |
| `worker/src/store.ts` | Capture persistence (`saveCaptures`, `loadFrame`), Proving Rim layout, Ring 1 eligibility, capture budget counter, misleading-report handling, content-hash heartbeat every 6th tick. |
| `worker/src/index.ts` | `queue()` handler calling `captureWorld`; `/api/register` returns `202 { status: "capturing", poll: "/api/world/:slug/status" }`; new `GET /api/world/:slug/status`, `GET /api/frame/:slug/:kind`, `POST /api/world/:slug/recapture`; `/api/preview/:slug` aliases hero. |
| `worker/src/protocol.ts` | MCP: `register_world` returns capture status; new tool `get_world_status`; `/llms.txt` and `/openapi.json` document the Capture Protocol and 3D Bar. |
| `worker/src/prompt_kit.ts` | Rewrite Master Prompt (section 9). |
| `worker/src/ui.ts` | `/create`: remove preview upload instructions, add live capture status polling with the 3 returned frames and gate report; `/about`: 3D Bar + Truth-in-Preview sections; `/leaderboard` cards use hero frame and show `Captured by SkyBench` chip. |
| `worker/public/skyplaza.js` | Camera fix (section 5); island portal uses hero frame, hover cycles hero, showcase, live every 1.2 s; inspect card 3-frame strip with captions; Proving Rim styling; status chip for `capturing`. |
| `worker/test/verify.test.ts` | Add tests: allowlist v2 (accept pinned addon, reject `three@0.171.0`, reject unpinned import map), `imageMetrics` on synthetic buffers (flat gray fails, noise fails edge cap, gradient plus shapes passes), `gateDecision`, Proving Rim layout, Ring 1 vote threshold, camera math (radians per pixel, dt independence). |

---

## 8. Rebuild the 4 Genesis Worlds (true 3D, honest captures)

All four move from `tools/worlds_ring1.py` (Python string blobs) to real files: `worlds-host/src-worlds/<slug>/index.html` edited directly, then copied to `worlds-host/public/<slug>/` by a new `tools/build_worlds.ts` that checks bytes, em dashes, and writes `world.json` (no `preview_url`). Delete `tools/build_genesis_worlds.py`, `tools/worlds_ring1.py`, and all `preview.webp` files. The AI-painted diorama images are retired completely and must not appear anywhere.

Shared world skeleton (each world, about 2 KB): importmap to pinned three, renderer with ACES tone mapping and sRGB output, adaptive pixel ratio (drop to 0.75 if average frame time `> 20 ms` over 2 s), fixed-timestep loop, `SKYBENCH` protocol object, capture-mode handling, touch controls, pause on `visibilitychange`, title card with controls that fades after first input.

Budget per world: target `<= 48 KB` HTML using three from CDN. (They will NOT carry the PURE badge, which is fine; PURE is reserved for raw-WebGL demoscene entries.)

### 8.1 North: `aether-glider` "Aether Canyon Glider"
- **Scene:** Endless procedural sandstone canyon. Chunked terrain (6 chunks of 128x128 segments, 400 m each) displaced with ridged SimplexNoise, canyon carved by a meandering spline (`x = sin(z*0.004)*60 + sin(z*0.011)*25`). Vertex colors by height and slope (rust, ochre, cream strata bands). `Sky.js` sunset (elevation 4 deg), matching exponential fog, `UnrealBloomPass` (strength 0.6) on sun and rings.
- **Player:** Low-poly delta glider (about 40 tris, metallic white, cyan emissive trim), third-person chase camera with spring damping and FOV kick on boost.
- **Flight model:** speed, lift proportional to speed squared, drag, bank-to-turn, pitch limited to plus or minus 35 deg, stall below 30 kt, thermals (rising columns with dust particles) that add altitude. Terrain collision via heightfield sample = crash with particle burst and retry.
- **Loop:** Golden rings placed along the spline; streak multiplier; boost meter filled by rings; time-attack checkpoints every 1 km; best distance in `localStorage` (guarded, since sandbox may block storage).
- **Capture path:** camera on a scripted chase following the spline at `seed=1`, t=6 right after passing a ring with sun in frame.

### 8.2 East: `orbital-forge` "Orbital Gravity Forge"
- **Scene:** 3D star system in deep space. Star: icosphere with animated fbm shader surface plus additive corona sprite plus bloom. Starfield points (4,000) and a faint nebula skydome shader. Instanced asteroid belt (1,500 instances, per-instance rotation).
- **Interaction:** Orbit camera (custom, about 1 KB). Click-drag on the ecliptic plane to slingshot a planet; live predicted trajectory line (200 integration steps, color shifts red when it will collide or escape).
- **Physics:** N-body with symmetric leapfrog at fixed `dt`, softening, merges conserve momentum and grow radius by cube-root mass; merge spawns an instanced debris burst.
- **Loop:** Levels with goals: "Keep 3 planets in the green habitable band for 60 s", "Capture a moon", "Survive a rogue star flyby". Score and stars per level, 6 levels plus sandbox.
- **Visuals:** Planets get procedural shader surfaces (banded gas giant, cratered rock, ocean world) chosen by mass; ribbon trails via `Line2`-style triangle strips with fading alpha.
- **Capture path:** slow orbiting camera around a 4-planet seeded system with one merge happening near t=14.

### 8.3 South: `neon-synth-isle` "Harmonic Crystal Spire"
- **Scene:** Floating island at night over a cloud sea (`Water.js`-style custom shader on a plane, low cost). Central spire of instanced hexagonal crystals with glass-like `MeshPhysicalMaterial` (transmission off for cost; use env map + emissive core). Three concentric rotating rings of 8 crystal "keys" each (24 notes).
- **Interaction:** Orbit/walk camera around the spire. Click a crystal to play its note (WebAudio: 2 detuned oscillators, lowpass envelope, convolver reverb generated from noise impulse). Step sequencer: the rings act as a 16-step loop visualized by a sweeping light beam; toggled crystals glow and pulse with bloom on each hit.
- **Loop:** "Echo Trials": the spire plays a phrase, the player repeats it; phrases lengthen; 10 trials with scoring. Free compose mode unlocks after trial 3. Scale switcher (pentatonic, dorian, lydian).
- **Audio-reactive visuals:** analyser drives cloud-sea ripple amplitude, spire core light intensity, particle fountains.
- **Capture path:** camera orbits the spire at dusk-to-night while an auto-demo pattern lights crystals (audio disabled in capture mode, visuals still driven by the scheduled pattern).

### 8.4 West: `sky-pinball` "Clockwork Sky Pinball"
- **Scene:** A brass and walnut pinball table built on a floating island in a daylight sky, gears turning under a glass top. PBR metals via `RoomEnvironment` + PMREM; one shadow-casting directional light (1024 shadow map); bloom on lit bumpers and lamps.
- **Physics:** Custom 3D-on-plane pinball: ball as sphere on an inclined plane (6.5 deg), collisions vs. capsules (flippers, rails) and circles (bumpers) with 8 substeps per frame at 120 Hz, restitution per material, flipper angular velocity imparted to ball. Ball spin visualized by rolling texture (procedural).
- **Table features:** 3 pop bumpers, 2 slingshots, a wire ramp (spline tube) that feeds a spinning gear target, 3 drop targets, lane rollovers spelling S-K-Y, multiball lock, tilt.
- **Camera:** classic elevated view with slight follow on the ball; `C` toggles a low dramatic camera.
- **Loop:** 3 balls, score, combo multiplier, missions shown on a small dot-matrix display rendered to a canvas texture.
- **Capture path:** auto-play attract mode (AI flippers) so the ball is mid-table hitting a bumper at t=6.

### 8.5 Genesis acceptance criteria (each world)
- Bytes: HTML `<= 64 KB` (target 48), no external fetches except allowlisted three.
- Desktop Chrome 1080p: 60 fps average on a mid-range laptop GPU (log `renderer.info` and frame time in a debug overlay toggled by `F3`).
- Plays fully with mouse/keyboard and with touch (DevTools mobile emulation).
- Passes the automated 3D Quality Gate.
- Human review: the three captured frames look like the game a player sees in the first minute, and the game is fun for 2+ minutes. Owner signs off before Ring 1 placement.

---

## 9. Master Prompt v2 (outline for `prompt_kit.ts`)

Sections, in order, all present in `/api/prompt`, `/create`, MCP `get_builder_prompt`:
1. Mission: doing more with less, the 3D Bar, truthful previews.
2. Hard limits table (bytes, allowlist v2 exact URLs, no external assets).
3. The 3D Bar checklist (section 4 items 1 to 8) as a checkbox list the AI must self-verify.
4. Capture Protocol v2 with copy-paste snippet and the forbidden-in-capture-mode list.
5. Starter skeleton (the shared world skeleton from section 8, about 60 lines) the AI should extend.
6. Recommended techniques block (section 4).
7. `world.json` schema v2 (no `preview_url`; add `protocol: 2`).
8. Free hosting options (Cloudflare Pages, GitHub Pages, Netlify Drop) with required headers (no `X-Frame-Options: DENY`, allow framing).
9. Self-test loop: open locally with `?skybench_capture=1&seed=1&t=6`, check `SKYBENCH.ready` resolves, then `POST /api/validate`, then `POST /api/register`, then poll `/api/world/:slug/status` until `capture_status=ok`, read gate report, iterate.
10. Honesty clause: declare the real AI company, model, thinking level, and release; misleading previews get demoted.

---

## 10. Phases and Order of Work

| Phase | Scope | Exit check |
|---|---|---|
| 0 | Browser Rendering spike (3.5) | `docs/SPIKE-RESULTS.md` with go/no-go and pricing |
| 1 | Plaza camera fix (5) + unit tests | 1440 px drag = 70 to 80 deg; deployed; browser check |
| 2 | Migration 0002, types, validator allowlist v2, capture.ts, queue, new endpoints, Proving Rim layout, tests | `npm run typecheck`, `npm test` green; spike URL captured via queue end to end |
| 3 | Rebuild `aether-glider` first as the reference world; tune gate thresholds against it and against 2 deliberately bad test worlds (flat 2D canvas, static image) | Good world passes, both bad worlds fail with clear reasons |
| 4 | Rebuild `orbital-forge`, `neon-synth-isle`, `sky-pinball` | Each meets 8.5 |
| 5 | UI updates (/create polling, inspect 3-frame strip, hover cycle, /about, /leaderboard), Master Prompt v2, llms.txt, openapi | Visual QA pass with 0 console errors |
| 6 | Re-register 4 Genesis worlds with curator placement N/E/S/W (requires `CURATOR_KEY` secret: `npx wrangler secret put CURATOR_KEY`), reset votes, deploy both Workers | Live plaza shows real captured frames; owner sign-off |
| 7 | Commit, update README, append dated summary to the owner's private history log (path known to the owner's assistant config, not stored in this repo) | Clean `git status`; hygiene audit passes |

Hygiene audit command (run before every commit):

```powershell
node -e "const fs=require('fs'),p=require('path');const em=new RegExp(String.fromCharCode(0x2014)+'|&m'+'dash;','i');const bad=[];(function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){if(['node_modules','.git','.wrangler'].includes(e.name))continue;const f=p.join(d,e.name);if(e.isDirectory()){w(f);continue}if(/\.(webp|png|jpg)$/i.test(e.name))continue;const t=fs.readFileSync(f,'utf8');if(em.test(t))bad.push('EM '+f);if(/C:\\\\Users\\\\/i.test(t))bad.push('PATH '+f)}})('.');console.log(bad.length?bad.join('\n'):'CLEAN');process.exit(bad.length?1:0)"
```

---

## 11. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Headless WebGL unavailable or too slow | Phase 0 spike; Curator Capture Tool fallback; `pending_review` status |
| Browser Rendering cost spikes | Per-IP and global daily caps, queue concurrency 1, recapture rate limit |
| Worlds detect headless and serve a beauty scene | Unscripted live frame with synthesized input, histogram similarity check, "misleading preview" reports |
| 128 KB too small for high-quality 3D | Three.js plus addons from pinned CDN are free; procedural techniques block; Genesis worlds prove it at about 48 KB |
| Weak models produce flat scenes | Gate thresholds plus Proving Rim keep them off Rings 1 to 3 while still letting them iterate |
| Sandbox blocks `localStorage` | Worlds must wrap storage in try/catch (skeleton does) |

---

## 12. Decisions Taken With Defaults (owner may override)

1. Byte cap stays `128 KB`; three.js core and listed addons from pinned CDN are allowed and not counted.
2. 3D is required for ALL new worlds, not only Ring 1.
3. Builders cannot upload previews at all; SkyBench captures every image.
4. AI-painted concept art is retired entirely.
5. New worlds need a gate pass plus 3 upvotes to reach Ring 1.

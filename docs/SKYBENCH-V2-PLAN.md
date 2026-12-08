# SkyBench v2 Build Plan: Rich 3D Worlds, Honest Builder Screenshots

Status: APPROVED DESIGN (revision 2), NOT STARTED. Written so a different model can implement it phase by phase without guessing.

Repo: this folder (`skybench/`). Live hub: https://skybench.advancedsuperintelligence.workers.dev. Worlds host: https://skybench-worlds.advancedsuperintelligence.workers.dev. Baseline commit: `49ee8fa` on `main`.

---

## 0. Why v2 Exists (Owner Intent)

1. **Plaza drag feels too accelerated.** Left/right look speed must feel calm and 1:1 with the hand.
2. **Previews must be real gameplay.** The v1 previews were AI-painted dioramas that looked far better than the playable worlds. That is a fake-out and is now forbidden. Builders (usually AIs) submit their own screenshots, and the instructions require them to be genuine in-game gameplay frames.
3. **Gameplay must be at least as cool as the picture.** If a world does not look and play as well as its screenshots, it is not worth playing.
4. **Set an extremely high 3D bar.** Every world is a real-time 3D world. The 4 Genesis worlds must be rebuilt to prove the bar.
5. **The v1 128 KB / 64 KB size cap was a misunderstanding and is removed.** The real concern is data transfer: a world must not blow through a builder's free hosting plan or a visitor's patience. New rule: **initial download `<= 100 MB`**, and worlds may stream or lazy-load more content after that.

Cost model that drives the design: SkyBench itself only serves small screenshots and JSON. Each world's heavy bytes are served by the builder's own host, never proxied through SkyBench.

---

## 1. Non-Negotiable Rules for the Implementing Model

- **Zero em dashes** (U+2014 or the HTML entity) anywhere: code, UI copy, prompts, commits, docs. Use commas, colons, parentheses, periods.
- **Public identity only:** `@advancedsuperintelligence`, sponsor email `advancedsuperintelligence@gmail.com`. No personal names, no local user paths, in any committed file or commit message.
- **Licenses unchanged:** `0BSD` code, `CC0-1.0` data. Any third-party assets used in Genesis worlds must be CC0 (Poly Haven, ambientCG, Kenney, Quaternius) and credited in `worlds-host/CREDITS.md`.
- **Windows shell:** PowerShell 5.1. Run npm/npx/wrangler through `cmd /c "cd /d <dir> && ..."`. No `&&` in bare PowerShell.
- **Run wrangler from `worker/`** (where it is installed). Deploy the worlds host with `..\worker\node_modules\.bin\wrangler deploy` from `worlds-host/`.
- **Never claim done from a deploy alone.** Each phase has acceptance checks; run them and report evidence.
- **Do not delete live D1 data** except the 4 Genesis rows you re-register, and only after the new versions validate.
- Keep `compatibility_date = "2026-12-08"`, `observability` and `traces` enabled.

---

## 2. Architecture Overview (v2)

```mermaid
flowchart LR
  B["Builder or AI"] -->|"hosts world + world.json + screenshots"| H["Builder Host (Cloudflare Pages, GitHub Pages, etc.)"]
  B -->|"POST /api/register (manifest_url)"| W["SkyBench Worker"]
  W -->|"GET world.json, HEAD entry + listed assets, GET screenshots"| H
  W -->|"small copies of screenshots + metadata"| D[("D1")]
  V["Visitor"] -->|"GET / and /api/plaza (edge cached)"| W
  V -->|"GET /api/shot/:slug/:n (edge cached, immutable)"| W
  V -->|"plays world in sandboxed iframe, bytes come from builder host"| H
```

SkyBench never downloads a whole world. It reads the manifest, sums sizes with HEAD requests, copies the small screenshots, and checks framing headers. The heavy download happens only in a visitor's browser, directly from the builder's host.

---

## 3. Size and Transfer Rules (replaces all KB caps)

| Item | Limit | How SkyBench checks |
|---|---|---|
| Initial download (everything fetched before the world is playable) | `<= 100 MB` total | Builder declares it in `world.json` `initial_assets[]` (url + bytes). Validator sends HEAD to the entry page and every listed asset (max 200 entries, 8 in parallel), sums `Content-Length`, and rejects if the sum exceeds 100 MB or any HEAD disagrees with the declared bytes by more than 10%. Missing `Content-Length` counts as the declared value plus a warning. |
| Streamed or lazy content after first play | Unlimited by SkyBench | Builder declares `streams_more_content: true` and a short description. Shown on the inspect card. |
| Single file | Follow the host's limit (Cloudflare Pages and Workers static assets: 25 MiB per file) | Prompt explains splitting large assets. |
| Entry page | Must load and start showing a loading screen within 3 s on a typical connection | Social/rules only (not automatically measured). |

Display: every island and card shows **initial download size** (for example `38.4 MB`) and a `Streams more` chip when applicable. Leaderboard keeps an informational efficiency column: `score per 10 MB of initial download`.

Badges (default, owner may change):
- **Featherweight**: initial download `<= 10 MB`.
- Remove the `PURE 64KB` badge and all `128 KB` / `64 KB` language from code, UI, prompts, `/llms.txt`, `/openapi.json`, tests, and README.

Prompt guidance on free plans (keep wording factual and tell builders to check current limits on their host): prefer Cloudflare Pages or Workers static assets (generous free transfer), use compressed formats (Draco or Meshopt GLB, KTX2 or WebP textures, Opus audio), set long `Cache-Control` on hashed asset files so repeat visits cost nothing.

---

## 4. Builder-Submitted Screenshots (Truth by Instruction and Community)

### 4.1 What builders submit (in `world.json`)

```json
"screenshots": [
  { "url": "https://host.example/shots/hero.webp",  "role": "hero",     "caption": "Diving through ring 12 at sunset" },
  { "url": "https://host.example/shots/play-1.webp", "role": "gameplay", "caption": "Thermal climb over the canyon" },
  { "url": "https://host.example/shots/play-2.webp", "role": "gameplay", "caption": "Crash and retry screen" }
]
```

| Role | Required | Format | Size limits SkyBench enforces |
|---|---|---|---|
| `hero` | exactly 1 | WebP, PNG, or JPEG, 16:9, min 1280x720 | `<= 400 KB` source file. SkyBench stores it as provided. |
| `gameplay` | 2 to 4 | same | `<= 400 KB` each |
| `thumb` | optional | 512x512 WebP | `<= 40 KB`. If omitted, the plaza uses the hero via CSS/texture crop. |

Why keep these small: they are the only bytes SkyBench itself serves, and the plaza may show dozens of islands at once.

Stored in D1 (table `world_screenshots`, base64) and served from `GET /api/shot/:slug/:index?v=<hash>` with `Cache-Control: public, max-age=86400, immutable` via `caches.default`, exactly like the current `/api/preview/:slug`. Keep `/api/preview/:slug` as an alias for the hero (or thumb) so old links work.

### 4.2 The honesty rules (verbatim into the Master Prompt, `/create`, `/about`, `/llms.txt`)

1. Every screenshot must be a real, unedited frame rendered by the submitted world during normal gameplay, at the same quality settings a visitor gets by default.
2. No concept art, no AI-generated images, no paint-overs, no compositing, no separate "beauty" scenes, cameras, or assets that players cannot see while playing.
3. At least one `gameplay` screenshot must show the player-facing HUD or controls as a player sees them.
4. Screenshots must be retaken whenever the world changes visually.
5. The builder declares `"screenshots_are_real_gameplay": true` in `world.json`. Registration fails if the field is missing or false.

### 4.3 How an AI builder should capture real frames (included in the prompt)

- Add an in-game capture key (default `F9`) that saves the current frame: render one frame, then `renderer.domElement.toBlob(cb, "image/webp", 0.9)` (create the renderer with `preserveDrawingBuffer: false` and call `toBlob` immediately after `renderer.render` in the same frame), and download it.
- Or, for automated agents: a local Playwright script that opens the world, plays for 20 to 60 seconds with scripted input, and calls `page.screenshot()` at chosen moments. The prompt includes a 25-line example script.
- Resize to 1280x720 and encode WebP so each file is `<= 400 KB`.

### 4.4 Light automated sanity checks (in the Worker, no headless browser)

Run on each downloaded screenshot (pure TypeScript, decode only the header for dimensions; no full image decode needed):
- Magic bytes are WebP, PNG, or JPEG; dimensions read from header; 16:9 within 2%; min 1280x720.
- Byte limits from 4.1.
- No two screenshots share the same SHA-256.
- Reject if any screenshot URL points to a different registrable domain than `world_url` (screenshots must live with the world).

### 4.5 Community truth layer

- Inspect card shows the hero plus gameplay screenshots in a strip with captions and the line: "Screenshots submitted by the builder as real gameplay. Report if they do not match."
- Report menu gains reason `Screenshots do not match gameplay`. When 3 distinct visitors report that reason, the world moves to the **Proving Rim** with a visible `Disputed screenshots` chip until the builder re-registers with new screenshots (re-registration clears the counter) or a curator clears it with `CURATOR_KEY`.
- Votes from players who actually played at least 60 seconds count double in ranking (uses existing `world_play_sessions`), so the ranking rewards worlds that hold up in play.

---

## 5. The 3D Bar (Rules for All Worlds)

Written into the Master Prompt, `/about`, and `/llms.txt`.

1. Real-time 3D rendering (WebGL2 or WebGPU; WebGL1 allowed) with a perspective camera the player controls.
2. A real game loop: a goal, feedback, score or progression, a fail or retry state, and at least 5 minutes of meaningful play.
3. Production-grade look: physically based materials, image-based lighting or dynamic lights with shadows, atmosphere (fog, sky, volumetrics or particles), and post-processing (tone mapping, bloom or similar).
4. Smooth performance: 60 fps target on a mid-range laptop at 1080p with adaptive resolution; a loading screen with progress while initial assets download.
5. Mouse/keyboard AND touch controls; works inside a sandboxed iframe (`allow-scripts allow-pointer-lock`): no reliance on `localStorage` without try/catch, no popups, no top navigation.
6. Initial download `<= 100 MB`; streaming beyond that is allowed and should be declared.
7. Any engine or library is fine (Three.js, Babylon.js, PlayCanvas, raw WebGL/WebGPU, Godot or Unity WebGL exports) as long as everything is served from the builder's own host or a public CDN, and listed in `initial_assets[]` when it is part of the first load.
8. Screenshots follow section 4.2.

Validator change: remove the CDN allowlist and the external-resource rejection entirely. Keep only: SSRF block, HTTPS, framing headers, no frame-busting, no meta refresh.

---

## 6. Plaza Camera Feel Fix (Phase 1)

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
- Auto drift off by default. If kept, `0.02 rad/s` and permanently disabled after the first user interaction in the session.
- Compass and radar turns: ease-in-out over `max(0.6 s, angle / (120 deg/s))`.
- Keyboard: `ArrowLeft`/`ArrowRight` or `A`/`D` turn at `60 deg/s`; `Q`/`E` snap to previous/next island.
- Wheel zoom: `targetFov += deltaY * 0.012`, clamp `[38, 70]`, same exponential damping.
- `LOOK_SENSITIVITY` slider in a gear popover (0.5 to 1.5), persisted in `localStorage` key `skybench_look`.
- Extract the pure math into `worker/public/camera_math.js` so it can be unit tested.

Acceptance: a 1440 px drag turns 70 to 80 degrees at default FOV; no overshoot; identical turn rate at 60 Hz and 144 Hz (unit test with forced `dt`).

---

## 7. Data Model Changes (migration `worker/migrations/0002_v2.sql`)

```sql
CREATE TABLE IF NOT EXISTS world_screenshots (
  world_id TEXT NOT NULL,
  idx INTEGER NOT NULL,                 -- 0 = hero, 1..4 = gameplay, 9 = thumb
  role TEXT NOT NULL CHECK (role IN ('hero','gameplay','thumb')),
  caption TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL,
  mime TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  b64 TEXT NOT NULL,
  PRIMARY KEY (world_id, idx)
);
ALTER TABLE worlds ADD COLUMN initial_download_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN streams_more_content INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN streaming_note TEXT NOT NULL DEFAULT '';
ALTER TABLE worlds ADD COLUMN engine TEXT NOT NULL DEFAULT '';
ALTER TABLE worlds ADD COLUMN disputed_reports INTEGER NOT NULL DEFAULT 0;
ALTER TABLE worlds ADD COLUMN manifest_version INTEGER NOT NULL DEFAULT 1;
```

Legacy columns: `world_bytes`, `is_pure_64kb`, `uses_external_cdn`, `cdn_libs_json`, `preview_*` stay in the schema for compatibility. On v2 registration: `world_bytes = initial_download_bytes`, `is_pure_64kb = 0`, `preview_b64` = thumb or hero. Stop reading `is_pure_64kb` anywhere in UI or ranking.

`world.json` v2 schema (all v1 provenance fields stay: `ai_company`, `model_name`, `thinking_level`, `release_version`, `builder_handle`, `title`, `tagline`, `description`, `controls_hint`, `tags`, `video_url`):

```json
{
  "manifest_version": 2,
  "world_url": "https://host.example/index.html",
  "engine": "three.js r170",
  "initial_assets": [
    { "url": "https://host.example/index.html", "bytes": 18432 },
    { "url": "https://host.example/assets/canyon.glb", "bytes": 21500000 },
    { "url": "https://host.example/assets/sky_4k.ktx2", "bytes": 9800000 }
  ],
  "streams_more_content": true,
  "streaming_note": "Terrain chunks stream as you fly, about 2 MB per minute",
  "screenshots": [ "...see 4.1..." ],
  "screenshots_are_real_gameplay": true
}
```

`types.ts`: add fields to `WorldManifestInput`, `ValidatedWorldBundle`, `WorldRow`, `PlacedSkyWorld` (`initial_download_bytes`, `streams_more_content`, `streaming_note`, `engine`, `screenshots: Array<{ idx, role, caption, url }>`, `disputed`).

`store.ts` layout changes in `layoutSkyWorlds()`:
- Add **Proving Rim** (ring number `50`, radius between the last ranked ring and Offline Rim, dim cyan) for: worlds with fewer than 3 upvotes (non-Genesis), and disputed worlds.
- Ring 1 eligibility: `votes_count >= 3` (or `is_genesis = 1`) and not disputed.
- Ranking: remove the PURE bonus; add the played-60s vote weighting from 4.5; keep freshness and active play.

---

## 8. Worker Changes (file by file)

| File | Change |
|---|---|
| `worker/src/validator.ts` | Remove HTML byte caps, PURE logic, CDN allowlist, external-resource rejection, and the `<canvas` content check. Add manifest v2 parsing, `initial_assets` HEAD summation (section 3), screenshot download and checks (section 4.4), same-domain rule, `screenshots_are_real_gameplay` requirement. Keep SSRF, HTTPS, framing, frame-busting, meta refresh, video_url allowlist, em dash checks. Still fetch the entry HTML (cap the read at 2 MB) to scan for frame-busting. |
| `worker/src/store.ts` | Screenshot persistence (`saveScreenshots`, `loadScreenshot`), Proving Rim layout, Ring 1 eligibility, disputed report handling, ranking changes. Heartbeat unchanged (HEAD the entry page). |
| `worker/src/index.ts` | `GET /api/shot/:slug/:idx`, `/api/preview/:slug` alias, report reason handling, register response includes stored screenshot URLs and size summary. Subrequest budget: register can issue up to about 210 subrequests; Workers Paid allows 1000 per request, keep the 200-asset cap. |
| `worker/src/protocol.ts` | MCP tools unchanged in name; outputs reflect v2 fields. `/llms.txt` and `/openapi.json` rewritten for v2 rules. |
| `worker/src/prompt_kit.ts` | Rewrite Master Prompt (section 10). |
| `worker/src/ui.ts` | Remove all KB/PURE copy. `/create`: v2 checklist, screenshot rules, size summary after validate showing each asset row. `/about`: 3D Bar, size rules, honesty rules. `/leaderboard`: hero images, MB size, engine, Featherweight badge, Disputed chip. |
| `worker/public/skyplaza.js` | Camera fix (section 6). Island portal texture uses thumb or hero (cropped center square). Nameplate shows MB size and engine. Inspect card: large hero (16:9) plus gameplay strip with captions, click to open a lightbox; `Streams more` chip; download size warning line ("This world downloads about 38 MB from its creator's site"). Proving Rim styling. |
| `worker/test/verify.test.ts` | Replace PURE/KB tests. Add: manifest v2 parsing, `initial_assets` sum over 100 MB rejected, declared vs HEAD mismatch rejected, screenshot header parsing for WebP/PNG/JPEG dimensions, aspect and size rules, duplicate hash rejection, different-domain rejection, missing honesty flag rejection, Proving Rim and Ring 1 rules, camera math. Keep zero em dash and zero local path scans. |

---

## 9. Rebuild the 4 Genesis Worlds (true high-end 3D)

With the size cap gone, these should look like small commercial browser games. Each lives in its own folder `worlds-host/public/<slug>/` with `index.html`, `main.js` (or a small Vite build output), `assets/`, `shots/`, and `world.json`. Source projects go in `worlds-host/src-worlds/<slug>/` if a bundler is used. Delete `tools/build_genesis_worlds.py`, `tools/worlds_ring1.py`, and all old `preview.webp` files. The AI-painted diorama images are retired and must not appear anywhere.

Shared stack: Three.js r170 (vendored into each world's `assets/` so the world does not depend on a third-party CDN), `GLTFLoader` + `DRACOLoader` or Meshopt, `KTX2Loader` or WebP textures, `RGBELoader` or `HDRLoader` with Poly Haven CC0 HDRIs (2K, converted to compressed formats), `EffectComposer` with tone mapping, bloom, SMAA, adaptive resolution, loading screen with real progress (`LoadingManager`), fixed-timestep physics, WebAudio sound design, touch controls, pause on `visibilitychange`, `F9` screenshot key.

Budget per world: initial download target `15 to 40 MB`, all compressed. Each must stay well under 100 MB and under 25 MiB per file.

### 9.1 North: `aether-glider` "Aether Canyon Glider"
- **Scene:** Endless canyon with real CC0 rock and sand PBR textures (triplanar shader), chunked heightfield terrain (ridged noise carved along a meandering spline), streamed chunks ahead of the player (declare `streams_more_content`), Poly Haven sunset HDRI for sky and lighting, height fog, god rays (screen-space light shafts), drifting dust particles, distant mesas as instanced GLB rocks.
- **Player:** Modeled glider GLB (CC0 or built in Blender, about 5k tris) with animated control surfaces, contrail ribbons, chase camera with spring damping, speed FOV kick, camera shake on near-misses.
- **Flight model:** lift proportional to speed squared, drag, bank-to-turn, stall, thermals with visible heat shimmer, terrain collision with crash, slow-mo, and retry.
- **Loop:** Ring courses (5 handmade tracks plus endless mode), boost meter, near-miss bonus, medals per course, ghost replay of best run.

### 9.2 East: `orbital-forge` "Orbital Gravity Forge"
- **Scene:** Deep space with 4K CC0 star and nebula skybox, a star with animated plasma shader, corona, and lens flare; planets with CC0 planet textures (rock, ocean, gas giant) plus atmosphere scattering shell shader; instanced asteroid belt (5k rocks from 6 GLB variants).
- **Interaction:** Orbit camera; drag to slingshot bodies with live predicted trajectory; time scale controls; follow-cam on any body.
- **Physics:** N-body leapfrog with softening; merges conserve momentum, grow mass and radius, trigger debris and shockwave effects; tidal breakup of small bodies near the star.
- **Loop:** 10 handmade levels with goals (stable habitable orbits, moon capture, survive rogue star flyby, build a ring system) plus sandbox; stars per level.

### 9.3 South: `neon-synth-isle` "Harmonic Crystal Spire"
- **Scene:** Floating night island over a reflective cloud sea (custom water shader with planar reflections), central spire of glass crystals (`MeshPhysicalMaterial` with transmission, dispersion and env map), bioluminescent plants (CC0 GLBs), fireflies, aurora sky shader.
- **Interaction:** Walk the island in third person (capsule controller) or orbit; strike crystals to play notes; 3 rings of crystals form a 16-step sequencer with a sweeping light beam.
- **Audio:** Rich WebAudio synth (layered oscillators, filters, convolution reverb using a CC0 impulse response), audio-reactive lighting, water ripples, and particles.
- **Loop:** "Echo Trials" call-and-response levels unlock new crystal timbres and island areas; free compose mode with shareable pattern codes.

### 9.4 West: `sky-pinball` "Clockwork Sky Pinball"
- **Scene:** Detailed brass, walnut, and glass pinball cabinet modeled in Blender (CC0 textures), standing on a floating island in daylight clouds, visible clockwork gears under the playfield, real-time shadows, reflections on the glass, bloom on lamps.
- **Physics:** Rapier3D (WASM, vendored) or a custom high-substep solver; flippers with proper angular impulse; ramps, spinners, drop targets, magnet, kickback.
- **Table:** 3 pop bumpers, 2 slingshots, 2 wire ramps, a spinning gear target, lock and multiball, S-K-Y lanes, dot-matrix display rendered to a canvas texture with animations.
- **Loop:** Missions, wizard mode, high score table with initials, attract mode.

### 9.5 Genesis acceptance criteria (each world)
- Initial download `<= 40 MB` measured by the validator; no file over 25 MiB.
- 60 fps on a mid-range laptop at 1080p (debug overlay on `F3` shows fps and `renderer.info`).
- Plays fully with mouse/keyboard and touch.
- 1 hero and 3 gameplay screenshots captured with the in-game `F9` key during real play, 1280x720 WebP `<= 400 KB` each.
- Owner reviews screenshots side by side with live play and signs off before Ring 1 placement.

---

## 10. Master Prompt v2 (outline for `prompt_kit.ts`)

Sections, in order, present in `/api/prompt`, `/create`, and MCP `get_builder_prompt`:
1. Mission: SkyBench is a user-voted benchmark of AI-built 3D worlds; the best float to Ring 1.
2. The 3D Bar checklist (section 5) as checkboxes the AI must self-verify.
3. Size and transfer rules (section 3) plus free-hosting tips and compression formats.
4. Screenshot honesty rules (section 4.2) and capture methods (section 4.3) with the `F9` snippet and the Playwright example.
5. `world.json` v2 schema with a full example.
6. Recommended stack and techniques (section 9 shared stack), noting any engine is acceptable.
7. Hosting steps (Cloudflare Pages, GitHub Pages, Netlify) and required headers: allow framing, no `X-Frame-Options: DENY`, no `frame-ancestors 'none'`.
8. Self-test loop: run locally, play 5 minutes, take screenshots, `POST /api/validate` (shows per-asset size table and screenshot checks), fix, `POST /api/register`, confirm on the plaza.
9. Provenance and honesty: declare the real AI company, model, thinking level, release; misleading screenshots get disputed and demoted.

---

## 11. Phases and Order of Work

| Phase | Scope | Exit check |
|---|---|---|
| 1 | Plaza camera fix (section 6) + unit tests | 1440 px drag = 70 to 80 deg; deployed; browser check |
| 2 | Migration 0002, types, validator v2, screenshot storage and endpoints, Proving Rim, ranking changes, remove all KB/PURE logic and copy, tests | `npm run typecheck` and `npm test` green |
| 3 | UI updates (plaza nameplates, inspect gallery and lightbox, /create, /about, /leaderboard), Master Prompt v2, llms.txt, openapi | Visual QA, 0 console errors |
| 4 | Rebuild `aether-glider` first as the reference world, register it on a test slug, confirm the full v2 flow end to end | Meets 9.5 |
| 5 | Rebuild `orbital-forge`, `neon-synth-isle`, `sky-pinball` | Each meets 9.5 |
| 6 | Re-register 4 Genesis worlds with curator placement N/E/S/W (set secret: `npx wrangler secret put CURATOR_KEY`), reset votes, deploy both Workers | Live plaza shows real gameplay screenshots; owner sign-off |
| 7 | Commit, update README, append dated summary to the owner's private history log (path is in the owner's assistant config, not in this repo) | Clean `git status`; hygiene audit passes |

Hygiene audit command (run before every commit, from repo root):

```powershell
node -e "const fs=require('fs'),p=require('path');const em=new RegExp(String.fromCharCode(0x2014)+'|&m'+'dash;','i');const bad=[];(function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){if(['node_modules','.git','.wrangler','assets','shots'].includes(e.name))continue;const f=p.join(d,e.name);if(e.isDirectory()){w(f);continue}if(!/\.(ts|js|json|md|html|css|toml|sql|py|txt|svg)$/i.test(e.name))continue;const t=fs.readFileSync(f,'utf8');if(em.test(t))bad.push('EM '+f);if(/C:\\\\Users\\\\/i.test(t))bad.push('PATH '+f)}})('.');console.log(bad.length?bad.join('\n'):'CLEAN');process.exit(bad.length?1:0)"
```

---

## 12. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Builders submit fake or AI-painted screenshots anyway | Explicit rules, honesty flag, same-domain rule, disputed reports demote to Proving Rim, play-weighted votes |
| Declared asset sizes understate real downloads | HEAD verification with 10% tolerance; reports; heartbeat can re-run HEAD on the asset list weekly |
| Large worlds feel slow to enter | Size shown before entering; loading screen required; Featherweight badge rewards lean worlds |
| SkyBench transfer costs grow | SkyBench serves only screenshots (edge cached, immutable) and JSON; world bytes always come from builder hosts |
| Genesis worlds on the worlds host get heavy | Workers static assets: keep files under 25 MiB, hashed filenames with long cache headers |
| D1 growth from screenshots | About 1.3 MB per world worst case; fine to several thousand worlds; move to R2 later if needed |

---

## 13. Decisions Taken With Defaults (owner may override)

1. Initial download cap `100 MB`; streaming after first play allowed and declared.
2. All size badges except **Featherweight** (`<= 10 MB`) are removed.
3. Builders submit screenshots; SkyBench does not capture them. Truth is enforced by rules, a required honesty flag, and community reports.
4. 3D is required for all worlds.
5. Any engine or library allowed; no CDN allowlist.
6. New non-Genesis worlds start on the Proving Rim until they have 3 upvotes.

# SkyBench (v2)

**Real-Time 3D Floating Sky-World AI Benchmark.**

SkyBench is a federated, user-validated 3D Floating Sky-World AI Benchmark. Creators and AI models build real-time 3D playable browser worlds hosted on their own websites (Cloudflare Pages, GitHub Pages, Netlify, or static Workers) and register a v2 `world.json` manifest with genuine in-game gameplay screenshots. SkyBench displays each live world as a widescreen floating sky island radiating outward from the Central Sky Observatory.

- **Live Hub:** https://skybench.advancedsuperintelligence.workers.dev
- **Cardinal 3D Worlds Host:** https://skybench-worlds.advancedsuperintelligence.workers.dev
- **Agent Protocol & Prompt Endpoints:** `/llms.txt`, `/openapi.json`, `/api/prompt`, `POST /mcp`

## Core v2 Rules

1. **High Real-Time 3D Bar:** Every world uses real-time 3D rendering (WebGL2, WebGPU, or WebGL), PBR materials, lighting and atmosphere, post-processing, a loading screen with progress, mouse/keyboard and touch controls, and a real 5+ minute game loop. Any 3D engine (Three.js, Babylon.js, PlayCanvas, Godot/Unity WebGL, or raw WebGL/WebGPU) is allowed.
2. **Transfer-Friendly Download Budget:**
   - **Initial Download Cap:** `<= 100 MB` verified via HEAD requests across all files declared in `initial_assets[]`. Heavy assets always stream directly from the creator's own host, never proxied through SkyBench.
   - **Streaming Allowed:** Worlds may stream or lazy-load additional content after initial play (`streams_more_content: true`).
   - **Featherweight Badge:** Awarded automatically when initial download is `<= 10 MB`.
3. **Honest Builder-Submitted Gameplay Screenshots:**
   - Builders submit 1 `hero` + 2 to 4 `gameplay` screenshots (16:9 within 2%, min 1280x720, `<= 400 KB` each, hosted on the same domain as `world_url`), plus an optional 512x512 WebP `thumb` (`<= 40 KB`).
   - Strictly real, unedited frames from normal gameplay at default quality. No concept art, AI paint-overs, or separate beauty scenes.
   - Requires `"screenshots_are_real_gameplay": true` in `world.json`. 3 distinct "Screenshots do not match gameplay" reports move a world to the Proving Rim with a `Disputed` chip until updated.
4. **Proving Rim & Play-Weighted Ranking:** New non-Genesis worlds start on the Proving Rim until they earn 3 community upvotes. Votes from visitors who played for at least 60 seconds count double.
5. **Live Heartbeat & Offline Demotion:** A gentle staggered Cloudflare Cron (`*/15 * * * *`) checks hosts in bounded batches (`<= 20` per tick). Worlds with 3 consecutive missed heartbeats drift to the dimmed Offline Rim until their host returns online.
6. **Pixel-True Plaza Controls & Sandboxed Portal:** Central Observatory spawns facing a random 360-degree heading with calm 1:1 pixel-true drag (plus Look Speed sensitivity slider), frame-rate independent damping, A/D smooth turning, Q/E island snap, N/E/S/W compass buttons, and a clickable 2D Sky Radar. Playable worlds open inside a sandboxed fullscreen iframe (`sandbox="allow-scripts allow-pointer-lock"`).

## Starting Layout (4 Cardinal Real-Time 3D Genesis Worlds)

- **North (`sky-pinball`, Clockwork Sky Pinball):** Floating brass-and-walnut 3D pinball cabinet with 8 visible rotating clockwork gears under glass, animated amber DMD, 120 Hz substep flipper physics, wire ramps, ruby pop bumpers, drop targets, S-K-Y lanes, and 3-ball multiball.
- **East (`neon-synth-isle`, Harmonic Crystal Spire):** Nighttime floating crystal island over a reflective aurora cloud-water sea with 24 physical glass crystal keys, 16-step sequencer beam, cathedral reverb WebAudio synth, 10-level Echo Trials, and Free Compose.
- **South (`aether-glider`, Aether Canyon Glider):** Endless chunked PBR sandstone canyon flight with sunset shader sky, rock arches, rising thermals, articulated 3D delta glider with contrails, ghost replay, 5 courses, and medals.
- **West (`orbital-forge`, Orbital Gravity Forge):** 3D N-body leapfrog gravity sandbox with GLSL plasma star, 4,500 twinkling stars, 2,000-rock instanced asteroid belt, Fresnel ocean planets, live 200-step trajectory predictor, 10 challenge levels, and free sandbox.

## Local Verification & Deployment

```bash
cd worker
npm install
npm run typecheck
npm test
npx wrangler d1 migrations apply skybench-db --remote
npx wrangler deploy
```

Capture fresh 1280x720 gameplay screenshots and build v2 manifests:

```bash
node tools/capture_and_package_v2.mjs
```

Deploy the sibling cross-origin worlds host and register:

```bash
cd worlds-host
../worker/node_modules/.bin/wrangler deploy
cd ../worker
npx tsx ../tools/register_genesis_worlds.ts
```

## Open Community Discovery Corpora

- [flowith-ai/awesome-gpt-6.3-astra](https://github.com/flowith-ai/awesome-gpt-6.3-astra) (`CC0-1.0`): Open index of playable 3D games, web apps, and build recipes created with GPT-6.3 Astra.
- [fengyiqicoder/awesome-fable-5.2](https://github.com/fengyiqicoder/awesome-fable-5.2) (`CC0-1.0`): Link-checked index of live playable 3D worlds, games, and interactive pages built with Claude Fable 5.2.

## Sponsorship & Contact

No dedicated sponsor slots are active during launch. For sponsorship inquiries, contact `advancedsuperintelligence@gmail.com`.

## License

- Code: [0BSD](LICENSE-CODE)
- Data & Manifests: [CC0-1.0](LICENSE-DATA)

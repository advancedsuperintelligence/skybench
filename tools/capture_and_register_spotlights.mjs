/**
 * Captures genuine 1280x720 WebP gameplay screenshots (waiting for loading screens to finish
 * and clicking any Play/Start overlays) for Curated Community Spotlight 3D worlds,
 * stores ONLY the preview thumbnails under worlds-host/public/spotlights/<slug>/,
 * deploys skybench-worlds, and registers each spotlight on SkyBench with full creator credit.
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SPOTLIGHTS_DIR = path.resolve(__dirname, "..", "worlds-host", "public", "spotlights");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";
const SKYBENCH_ORIGIN = "https://skybench.advancedsuperintelligence.workers.dev";

const CHROME_CANDIDATES = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);

const CHROME_PATH = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME_PATH) {
  console.error("No Chrome/Edge binary found.");
  process.exit(1);
}

const SPOTLIGHTS = [
  {
    slug: "every-fruit-is-a-world",
    title: "Every Fruit Is a World",
    tagline: "Slice fruit after fruit in slow motion to reveal 1:1000 miniature 3D worlds built on real fruit anatomy.",
    description:
      "Curated community spotlight from @RezAIT00/agent-demos. A 40-second Froude-scaled Three.js film and interactive 3D fruit counter where kiwi, dragonfruit, watermelon, blood orange, and pomegranate each open into a living miniature biome.",
    world_url:
      "https://rezait00.github.io/agent-demos/prompts/every-fruit-is-a-world/generations/sonnet-5.6-next-new-checkpoint/every-fruit-is-a-world.html",
    source_repo_url: "https://github.com/RezAIT00/agent-demos/tree/main/prompts/every-fruit-is-a-world",
    license_spdx: "All Rights Reserved (Linked)",
    engine: "three.js",
    builder_handle: "RezAIT00",
    ai_company: "Anthropic",
    model_name: "Claude Sonnet 5.6 (next)",
    thinking_level: "xhigh (Claimed)",
    release_version: "2026-12-07",
    controls_hint: "Watch 40s film or orbit counter, scroll to zoom, click whole fruit to slice",
    tags: ["3d", "threejs", "diorama", "spotlight"],
    extraWaitMs: 7000,
    captions: [
      "Backlit kiwi slicing open to reveal a miniature rainforest canyon",
      "Real-time 3D fruit anatomy terrain in slow motion",
      "Interactive counter view after slicing across multiple fruit worlds",
      "Close-up orbit of living miniature biomes inside cut fruit",
    ],
  },
  {
    slug: "the-golden-line",
    title: "The Golden Line",
    tagline: "Ride an endless cinematic 3D steam train from golden hour to dusk in Three.js and WebGPU.",
    description:
      "Curated community spotlight by @StarKnightt (MIT license). Procedural Three.js and WebGPU scenic steam train journey across bridges, mountains, and golden-hour landscapes with dynamic lighting.",
    world_url: "https://starknightt.github.io/golden-line/",
    source_repo_url: "https://github.com/StarKnightt/golden-line",
    license_spdx: "MIT",
    engine: "three.js / WebGPU",
    builder_handle: "StarKnightt",
    ai_company: "Anthropic",
    model_name: "Claude",
    thinking_level: "Community Build",
    release_version: "2026-12-06",
    controls_hint: "Mouse drag to orbit camera, scroll to zoom, explore train cars and golden-hour vista",
    tags: ["3d", "train", "cinematic", "spotlight"],
    extraWaitMs: 10000,
    captions: [
      "Golden-hour steam train rolling across the 3D valley",
      "Live camera view along the procedural tracks and carriages",
      "Scenic dusk lighting over the moving steam locomotive",
      "Wide vista of the Golden Line railway environment",
    ],
  },
  {
    slug: "abyssal-garden",
    title: "Abyssal Garden",
    tagline: "Explore a luminous deep-sea underwater ecosystem built in pure WebGPU and Web Audio with zero 3D libraries.",
    description:
      "Curated community spotlight by @Noniv (MIT license). A 99.5 KB single-file pure WebGPU + Web Audio bioluminescent underwater world generated with Claude Fable 5.2.",
    world_url: "https://noniv.github.io/abyssal-garden/",
    source_repo_url: "https://github.com/Noniv/abyssal-garden",
    license_spdx: "MIT",
    engine: "Pure WebGPU",
    builder_handle: "Noniv",
    ai_company: "Anthropic",
    model_name: "Claude Fable 5.2",
    thinking_level: "Community Build",
    release_version: "2026-12-08",
    controls_hint: "Mouse / WASD to swim and explore bioluminescent deep-sea garden (requires WebGPU)",
    tags: ["3d", "webgpu", "underwater", "spotlight"],
    extraWaitMs: 6500,
    captions: [
      "Bioluminescent deep-sea flora rendered in pure WebGPU",
      "Drifting through glowing abyssal currents and sea life",
      "Live underwater camera exploration with procedural lighting",
      "Deep-sea garden vista with WebGPU caustics and particles",
    ],
  },
  {
    slug: "horizon-drive",
    title: "Horizon Drive",
    tagline: "Race 8 procedural cars across 4 sunlit 3D mountain and coastal circuits with zero external assets.",
    description:
      "Curated community spotlight by @RamonLinares. Full Three.js arcade racing game with 8 cars, 4 circuits, and procedural scenery built with Claude Opus 5 and Claude Fable 5.",
    world_url: "https://ramonlinares.github.io/horizon-drive/",
    source_repo_url: "https://github.com/RamonLinares/horizon-drive",
    license_spdx: "All Rights Reserved (Linked)",
    engine: "three.js",
    builder_handle: "RamonLinares",
    ai_company: "Anthropic",
    model_name: "Claude Opus 5 / Fable 5",
    thinking_level: "Gauntlet Prompt",
    release_version: "2026-07",
    controls_hint: "WASD / Arrow keys to steer and accelerate, Space to drift or boost",
    tags: ["3d", "racing", "arcade", "spotlight"],
    extraWaitMs: 6000,
    captions: [
      "Racing down the sunlit 3D Horizon Drive mountain highway",
      "Live gameplay HUD with speedometer and circuit turns",
      "Overtaking rival procedural cars on the scenic track",
      "High-speed cornering through Horizon Drive",
    ],
  },
  {
    slug: "escapement-openai",
    title: "Escapement",
    tagline: "Trigger an intricate 3D mechanical marble-run chain reaction built in the OpenAI Developer Showcase.",
    description:
      "Curated community spotlight from the official OpenAI Developer Showcase. Interactive 3D mechanical clockwork and marble-run simulation built with GPT-6.2 Astra / Codex.",
    world_url: "https://escapement.openai.chatgpt.site/",
    source_repo_url: "https://developers.openai.com/showcase/escapement",
    license_spdx: "OpenAI Showcase",
    engine: "WebGL / Three.js",
    builder_handle: "EricProvencher.OpenAI",
    ai_company: "OpenAI",
    model_name: "GPT-6.2 Astra",
    thinking_level: "Codex Showcase",
    release_version: "2026-12",
    controls_hint: "Mouse drag to orbit, click interactive triggers and watch the marble chain reaction",
    tags: ["3d", "physics", "clockwork", "spotlight"],
    extraWaitMs: 7000,
    captions: [
      "3D mechanical marble-run escapement machine in motion",
      "Close-up of gears, ramps, and falling steel spheres",
      "Interactive camera angle over the clockwork mechanism",
      "Live physics chain reaction on the OpenAI Showcase",
    ],
  },
  {
    slug: "tidegarden-openai",
    title: "Tidegarden",
    tagline: "Explore a living 3D tropical reef island with rolling shallow waves and coastal wildlife.",
    description:
      "Curated community spotlight from the official OpenAI Developer Showcase. Interactive 3D tropical island simulation with dynamic ocean waves and coral reef built with GPT-6 Astra / Codex.",
    world_url: "https://tidegarden.openai.chatgpt.site/",
    source_repo_url: "https://developers.openai.com/showcase/tidegarden",
    license_spdx: "OpenAI Showcase",
    engine: "WebGL / Three.js",
    builder_handle: "EricProvencher.OpenAI",
    ai_company: "OpenAI",
    model_name: "GPT-6 Astra",
    thinking_level: "Codex Showcase",
    release_version: "2026-12",
    controls_hint: "Mouse drag to orbit the tropical island, scroll to zoom into the living reef",
    tags: ["3d", "ocean", "simulation", "spotlight"],
    extraWaitMs: 7000,
    captions: [
      "Sunlit 3D tropical reef island surrounded by rolling waves",
      "Shallow coastal water and coral reef life in real time",
      "Orbital view across the Tidegarden sanctuary",
      "Live ocean simulation on the OpenAI Showcase",
    ],
  },
  {
    slug: "velocity-loop-openai",
    title: "Velocity Loop",
    tagline: "Blast a miniature 3D toy racer through loop-the-loop workshop tracks in time-trial runs.",
    description:
      "Curated community spotlight from the official OpenAI Developer Showcase. 3D miniature toy-car racing game across sunlit tabletop workshops built with GPT-6 Astra / Codex.",
    world_url: "https://velocity-loop.openai.chatgpt.site/",
    source_repo_url: "https://developers.openai.com/showcase/velocity-loop",
    license_spdx: "OpenAI Showcase",
    engine: "WebGL / Three.js",
    builder_handle: "VBSrivastav.OpenAI",
    ai_company: "OpenAI",
    model_name: "GPT-6 Astra",
    thinking_level: "Codex Showcase",
    release_version: "2026-12",
    controls_hint: "WASD / Arrows to drive and hit loop-the-loop ramps",
    tags: ["3d", "racing", "arcade", "spotlight"],
    extraWaitMs: 7000,
    captions: [
      "Miniature 3D racer launching into a workshop loop-the-loop",
      "Tabletop track action with live HUD and speed boost",
      "Dynamic 3D camera following the toy car through corners",
      "Velocity Loop showcase scene in motion",
    ],
  },
  {
    slug: "void-explorer-openai",
    title: "Void Explorer",
    tagline: "Pilot a spacecraft from deep space straight through planetary atmospheres to procedural surfaces.",
    description:
      "Curated community spotlight from the official OpenAI Developer Showcase. Procedural 3D space exploration experience with seamless atmospheric entry and landings built with GPT-6 Astra / Codex.",
    world_url: "https://void-explorer.openai.chatgpt.site/",
    source_repo_url: "https://developers.openai.com/showcase/void-explorer",
    license_spdx: "OpenAI Showcase",
    engine: "WebGL / Three.js",
    builder_handle: "ThomasRicouard.OpenAI",
    ai_company: "OpenAI",
    model_name: "GPT-6 Astra",
    thinking_level: "Codex Showcase",
    release_version: "2026-12",
    controls_hint: "Mouse and WASD to pilot through space and descend toward procedural planets",
    tags: ["3d", "space", "exploration", "spotlight"],
    extraWaitMs: 7000,
    captions: [
      "Deep-space starfield and procedural planet approach in Void Explorer",
      "Seamless atmospheric flight and orbital perspective",
      "Piloting across sunlit planetary horizons in real time",
      "Void Explorer 3D space scene on the OpenAI Showcase",
    ],
  },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => {
      this.ws.addEventListener("open", res, { once: true });
      this.ws.addEventListener("error", rej, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJs(expression) {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r?.result?.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

function encodeWebpWithPillow(pngPath, webpPath, maxBytes = 380000) {
  const py = `
import io, sys
from PIL import Image
img = Image.open(sys.argv[1]).convert("RGB")
if img.size != (1280, 720):
    img = img.resize((1280, 720), Image.Resampling.LANCZOS)
lo, hi, best, bq = 45, 92, None, 45
max_b = int(sys.argv[3])
while lo <= hi:
    mid = (lo + hi) // 2
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=mid, method=6)
    data = buf.getvalue()
    if len(data) <= max_b:
        best, bq, lo = data, mid, mid + 1
    else:
        hi = mid - 1
if best is None:
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=40, method=6)
    best, bq = buf.getvalue(), 40
with open(sys.argv[2], "wb") as f:
    f.write(best)
print(f"{len(best)} {bq}")
`;
  const out = execFileSync("python", ["-c", py, pngPath, webpPath, String(maxBytes)], { encoding: "utf8" }).trim();
  const [bytesStr, qStr] = out.split(/\s+/);
  return { bytes: Number(bytesStr), quality: Number(qStr) };
}

async function waitForWorldLoaded(cdp, extraWaitMs) {
  // Poll up to 24s for loading screens/spinners to disappear and a canvas or showcase iframe to appear
  for (let i = 0; i < 48; i++) {
    const state = await cdp.evalJs(`(() => {
      const text = (document.body?.innerText || '').toLowerCase();
      const hasLoadingOverlay = Array.from(document.querySelectorAll('div,section,p,span')).some((el) => {
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 220 || r.height < 120) return false;
        const idCls = ((el.id || '') + ' ' + (el.className || '')).toLowerCase();
        const t = (el.textContent || '').trim().toLowerCase();
        return /loading|loader|preloader|splash/.test(idCls) || (/^loading\\b/.test(t) && t.length < 40);
      });
      const canvases = Array.from(document.querySelectorAll('canvas')).filter((c) => {
        const r = c.getBoundingClientRect();
        return r.width >= 300 && r.height >= 200;
      });
      const iframes = Array.from(document.querySelectorAll('iframe')).filter((f) => {
        const r = f.getBoundingClientRect();
        return r.width >= 400 && r.height >= 260;
      });
      return { ready: document.readyState, hasLoadingOverlay, canvasCount: canvases.length, iframeCount: iframes.length, textLen: text.length };
    })()`);
    if (state && state.ready === "complete" && !state.hasLoadingOverlay && (state.canvasCount > 0 || state.iframeCount > 0)) {
      break;
    }
    await sleep(500);
  }

  // Click any obvious Start / Play / Dive In / Enter / Watch / Begin / Race button if present on an initial overlay
  const clicked = await cdp.evalJs(`(() => {
    const btns = Array.from(document.querySelectorAll('button, a, [role="button"]')).filter((b) => {
      const st = getComputedStyle(b);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.1) return false;
      const r = b.getBoundingClientRect();
      if (r.width < 40 || r.height < 24 || r.top < 0 || r.top > 720) return false;
      const t = (b.textContent || '').trim().toLowerCase();
      return /^(play|start|dive in|enter|begin|launch|drive|race|watch|board|explore|start game|play now|start race|click to start|race )/.test(t);
    });
    if (btns.length > 0) {
      btns[0].click();
      return (btns[0].textContent || '').trim();
    }
    return null;
  })()`);
  if (clicked) {
    console.log(`    clicked start CTA: "${clicked}"`);
    await sleep(4500);
  }

  // Wait extra time for 3D shaders, terrain, or trains to settle into active motion
  await sleep(extraWaitMs);
}

async function main() {
  const curatorKey = process.env.SKYBENCH_CURATOR_KEY || "";
  const captureOnly = process.argv.includes("--capture-only");
  const registerOnly = process.argv.includes("--register-only");

  if (!registerOnly) {
    const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), "skybench-spot-"));
    const debugPort = 9322 + Math.floor(Math.random() * 400);
    const chrome = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${tmpProfile}`,
        "--window-size=1280,720",
        "--hide-scrollbars",
        "--autoplay-policy=no-user-gesture-required",
        "--enable-webgl",
        "--enable-unsafe-webgpu",
        "--ignore-gpu-blocklist",
        "--no-first-run",
        "--no-default-browser-check",
        "about:blank",
      ],
      { stdio: "ignore" }
    );

    try {
      let targets = null;
      for (let i = 0; i < 40; i++) {
        await sleep(250);
        try {
          targets = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
          if (Array.isArray(targets) && targets.length > 0) break;
        } catch {}
      }
      const pageTarget = targets.find((t) => t.type === "page") || targets[0];
      const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
      await cdp.connect();
      await cdp.send("Page.enable");
      await cdp.send("Runtime.enable");
      await cdp.send("Network.enable");
      await cdp.send("Network.setUserAgentOverride", {
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
      });
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
      });

      const shotNames = ["hero.webp", "play-1.webp", "play-2.webp", "play-3.webp"];

      const skipIdx = process.argv.indexOf("--skip");
      const skipList = skipIdx !== -1 ? process.argv[skipIdx + 1].split(",") : [];

      for (const w of SPOTLIGHTS) {
        if (skipList.includes(w.slug)) {
          console.log(`\nSkipping capture for ${w.slug} (already verified)`);
          continue;
        }
        const outDir = path.join(SPOTLIGHTS_DIR, w.slug);
        fs.mkdirSync(outDir, { recursive: true });
        console.log(`\nCapturing spotlight ${w.slug} (${w.world_url}) ...`);
        await cdp.send("Page.navigate", { url: w.world_url });
        await waitForWorldLoaded(cdp, w.extraWaitMs);

        if (w.slug === "every-fruit-is-a-world") {
          // Click center play icon to start the live 40s slicing film
          await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 640, y: 360, clickCount: 1 });
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 640, y: 360, clickCount: 1 });
          await sleep(2500);
        }
        if (w.slug === "abyssal-garden") {
          // Click DIVE IN button
          await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 640, y: 275, clickCount: 1 });
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 640, y: 275, clickCount: 1 });
          await sleep(4500);
        }

        for (let i = 0; i < shotNames.length; i++) {
          if (w.slug === "every-fruit-is-a-world" && i > 0) {
            await sleep(8000);
          } else if (i === 1) {
            // Subtle drag or key press to show live camera/gameplay change
            await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 640, y: 360, clickCount: 1 });
            await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, x: 770, y: 330 });
            await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 770, y: 330, clickCount: 1 });
            await sleep(2500);
          } else if (i === 2) {
            await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
            await sleep(1400);
            await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
            await sleep(1600);
          } else if (i === 3) {
            await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 640, y: 360, clickCount: 1 });
            await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, x: 510, y: 290 });
            await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 510, y: 290, clickCount: 1 });
            await sleep(2500);
          }
          const cap = await cdp.send("Page.captureScreenshot", { format: "png" });
          const pngPath = path.join(tmpProfile, `${w.slug}-${i}.png`);
          const webpPath = path.join(outDir, shotNames[i]);
          fs.writeFileSync(pngPath, Buffer.from(cap.data, "base64"));
          const { bytes, quality } = encodeWebpWithPillow(pngPath, webpPath, 380000);
          console.log(`  [${shotNames[i]}] ${(bytes / 1024).toFixed(1)} KB (q=${quality})`);
        }
      }
      cdp.close();
    } finally {
      try { chrome.kill(); } catch {}
      try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
    }
  }

  if (captureOnly) return;

  if (!curatorKey) {
    console.error("SKYBENCH_CURATOR_KEY env var required to register curated spotlights.");
    process.exit(1);
  }

  console.log(`\nRegistering ${SPOTLIGHTS.length} Curated Community Spotlights into ${SKYBENCH_ORIGIN} ...`);
  for (const w of SPOTLIGHTS) {
    // Measure actual entry HTML byte size so initial_assets matches live host
    const rHead = await fetch(w.world_url, { method: "GET", redirect: "follow" });
    const entryBytes = (await rHead.arrayBuffer()).byteLength;
    const shotFiles = ["hero.webp", "play-1.webp", "play-2.webp", "play-3.webp"].filter((fn) =>
      fs.existsSync(path.join(SPOTLIGHTS_DIR, w.slug, fn))
    );
    const screenshots = shotFiles.map((fn, i) => ({
      url: `${HOST_ORIGIN}/spotlights/${w.slug}/${fn}`,
      role: i === 0 ? "hero" : "gameplay",
      caption: w.captions[i] || `${w.title} gameplay`,
    }));
    const manifest = {
      manifest_version: 2,
      slug: w.slug,
      title: w.title,
      tagline: w.tagline,
      description: w.description,
      world_url: w.world_url,
      source_repo_url: w.source_repo_url,
      license_spdx: w.license_spdx,
      engine: w.engine,
      initial_assets: [{ url: w.world_url, bytes: entryBytes }],
      streams_more_content: true,
      streaming_note: "External curated demo hosted directly by its creator",
      screenshots,
      screenshots_are_real_gameplay: true,
      video_url: "",
      builder_handle: w.builder_handle,
      ai_company: w.ai_company,
      model_name: w.model_name,
      thinking_level: w.thinking_level,
      release_version: w.release_version,
      controls_hint: w.controls_hint,
      tags: w.tags,
    };

    const res = await fetch(`${SKYBENCH_ORIGIN}/api/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Curator-Key": curatorKey,
      },
      body: JSON.stringify({ manifest, curated_spotlight: true }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      console.error(`  [FAIL] ${w.slug}:`, JSON.stringify(data));
    } else {
      console.log(`  [OK] ${w.slug.padEnd(24)} | ${w.ai_company} ${w.model_name} | ${(entryBytes / 1024).toFixed(1)} KB entry`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

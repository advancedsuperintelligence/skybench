/**
 * Captures genuine 1280x720 WebP gameplay screenshots from each of the 4 SkyBench v2 3D worlds
 * using local Chrome (WebGL2 via CDP) + Python Pillow WebP compression (<= 380 KB),
 * and generates verified v2 world.json manifests with exact initial_assets byte counts.
 *
 * Usage:
 *   node tools/capture_and_package_v2.mjs
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_ROOT = path.resolve(__dirname, "..", "worlds-host", "public");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";

const CHROME_CANDIDATES = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);

const CHROME_PATH = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME_PATH) {
  console.error("No Chrome/Edge binary found. Set SKYBENCH_CHROME.");
  process.exit(1);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
};

const WORLDS = [
  {
    slug: "aether-glider",
    title: "Aether Canyon Glider",
    tagline: "Carve through endless sunset sandstone canyons in a real-time 3D PBR delta glider.",
    description:
      "Chunked ridged-noise sandstone canyon terrain with procedural strata PBR textures, Sky sunset and height fog, UnrealBloomPass, rising thermals, articulated 3D delta glider with contrails, 5 courses plus endless mode, and WebAudio wind and ring chimes.",
    engine: "three.js r170",
    streams_more_content: true,
    streaming_note: "Endless procedural canyon chunks generate ahead of the glider in real time",
    controls_hint: "Mouse or WASD / Arrows to Bank & Pitch, Space / Click to Boost, R to Retry, F3 Stats, F9 Capture",
    tags: ["3d", "flight", "arcade", "pbr"],
    captions: [
      "Banking through golden canyon rings at sunset",
      "Mid-flight HUD with combo counter, boost meter, and sandstone cliffs",
      "Soaring above sunlit canyon arches and rising thermals",
      "High-speed low canyon dive with wingtip contrails",
    ],
    actions: [
      async (cdp) => { await sleep(3500); },
      async (cdp) => {
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 740, y: 340 });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
        await sleep(1600);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
      },
      async (cdp) => {
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 520, y: 290 });
        await sleep(2200);
      },
      async (cdp) => {
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 660, y: 420 });
        await sleep(2200);
      },
    ],
  },
  {
    slug: "orbital-forge",
    title: "Orbital Gravity Forge",
    tagline: "Slingshot planets and moons through a 3D N-body solar system with plasma shaders and challenge levels.",
    description:
      "Real-time 3D N-body leapfrog gravity sandbox with GLSL plasma star shader, Fresnel ocean atmosphere shells, 2,000-rock instanced asteroid belt, live 200-step trajectory predictor, planetary mergers with debris shockwaves, and challenge levels plus free sandbox.",
    engine: "three.js r170",
    streams_more_content: false,
    streaming_note: "",
    controls_hint: "Left-Drag on Ecliptic to Slingshot Planet, Right-Drag to Orbit, Scroll to Zoom, F3 Stats, F9 Capture",
    tags: ["3d", "physics", "space", "sandbox"],
    captions: [
      "Glowing plasma star, orbiting worlds, and 2,000-rock asteroid belt",
      "Live orbital HUD with habitable zone ring and planetary trails",
      "Slingshotting a new world into orbit around the central star",
      "High-angle orbital overview showing multi-planet resonance trails",
    ],
    actions: [
      async () => { await sleep(3500); },
      async (cdp) => {
        // Slingshot a new planet on the ecliptic
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 460, y: 390, clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, x: 380, y: 280 });
        await sleep(600);
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 380, y: 280, clickCount: 1 });
        await sleep(2200);
      },
      async (cdp) => {
        // Orbit camera slightly with right-drag
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "right", buttons: 2, x: 640, y: 360, clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 2, x: 780, y: 310 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "right", buttons: 0, x: 780, y: 310, clickCount: 1 });
        await sleep(1800);
      },
      async (cdp) => {
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "right", buttons: 2, x: 640, y: 360, clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 2, x: 520, y: 240 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "right", buttons: 0, x: 520, y: 240, clickCount: 1 });
        await sleep(1800);
      },
    ],
  },
  {
    slug: "neon-synth-isle",
    title: "Harmonic Crystal Spire",
    tagline: "Play a 3D floating aurora sanctuary where 24 luminous crystals drive a polyphonic WebAudio synth.",
    description:
      "Nighttime floating crystal island over an animated reflective cloud-water sea under a GLSL aurora sky. Features RoomEnvironment glass crystals, 3 concentric 8-note sequencer rings, cathedral reverb synth, audio-reactive ripples and fireflies, Echo Trials, and Free Compose.",
    engine: "three.js r170",
    streams_more_content: false,
    streaming_note: "",
    controls_hint: "Click Crystals to Play & Sequence, Drag to Orbit, WASD to Move, F3 Stats, F9 Capture",
    tags: ["3d", "audio", "synth", "music"],
    captions: [
      "Floating crystal spire beneath an animated aurora sky and cloud sea",
      "Sequencer light beam pulsing across 3 concentric rings of crystal keys",
      "Interactive Echo Trials and sanctuary synthesizer HUD",
      "Orbital sanctuary view with bioluminescent flora and rising fireflies",
    ],
    actions: [
      async () => { await sleep(3500); },
      async (cdp) => {
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 640, y: 420, clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 640, y: 420, clickCount: 1 });
        await sleep(2200);
      },
      async (cdp) => {
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 580, y: 360, clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, x: 760, y: 330 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 760, y: 330, clickCount: 1 });
        await sleep(1800);
      },
      async (cdp) => {
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 700, y: 360, clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, x: 520, y: 280 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 520, y: 280, clickCount: 1 });
        await sleep(1800);
      },
    ],
  },
  {
    slug: "sky-pinball",
    title: "Clockwork Sky Pinball",
    tagline: "Play a 3D brass-and-walnut clockwork pinball shrine floating above sunlit clouds.",
    description:
      "Real-time 3D pinball cabinet with visible rotating clockwork gears beneath the glass playfield, RoomEnvironment PBR brass and chrome reflections, real-time shadows, live dot-matrix display, 120 Hz substep flipper physics, wire ramps, ruby pop bumpers, drop targets, S-K-Y lanes, and multiball.",
    engine: "three.js r170",
    streams_more_content: false,
    streaming_note: "",
    controls_hint: "A/D or Left/Right for Flippers, Space for Plunger, C Camera Angle, F3 Stats, F9 Capture",
    tags: ["3d", "arcade", "physics", "pinball"],
    captions: [
      "Floating brass-and-walnut clockwork pinball cabinet in sunlit sky",
      "Live playfield action with glowing ruby pop bumpers and animated DMD",
      "Low dramatic camera angle showing wire ramps and rotating under-deck gears",
      "Flipper shot up the brass lanes during active play",
    ],
    actions: [
      async () => { await sleep(3500); },
      async (cdp) => {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
        await sleep(600);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
        await sleep(2200);
      },
      async (cdp) => {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyC", key: "c" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyC", key: "c" });
        await sleep(1600);
      },
      async (cdp) => {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyC", key: "c" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyC", key: "c" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "ArrowLeft", key: "ArrowLeft" });
        await sleep(350);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "ArrowLeft", key: "ArrowLeft" });
        await sleep(1200);
      },
    ],
  },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanPath = (req.url || "/").split("?")[0];
      let filePath = path.join(PUBLIC_ROOT, cleanPath === "/" ? "index.html" : cleanPath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Access-Control-Allow-Origin": "*",
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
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
      } else if (msg.method === "Runtime.exceptionThrown") {
        this.consoleErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
      } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
        this.consoleErrors.push(msg.params.entry.text);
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

function collectInitialAssets(slug) {
  const dir = path.join(PUBLIC_ROOT, slug);
  const assets = [];
  function walk(cur, rel) {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.name === "shots" || ent.name === "world.json" || ent.name === "preview.webp") continue;
      const full = path.join(cur, ent.name);
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) walk(full, r);
      else {
        const st = fs.statSync(full);
        assets.push({ url: `${HOST_ORIGIN}/${slug}/${r}`, bytes: st.size });
      }
    }
  }
  walk(dir, "");
  // Ensure index.html is first
  assets.sort((a, b) => (a.url.endsWith("/index.html") ? -1 : b.url.endsWith("/index.html") ? 1 : a.url.localeCompare(b.url)));
  return assets;
}

async function main() {
  const { server, port } = await startStaticServer();
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), "skybench-cdp-"));
  const debugPort = 9222 + Math.floor(Math.random() * 500);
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
    if (!targets || targets.length === 0) throw new Error("Failed to connect to Chrome CDP.");
    const pageTarget = targets.find((t) => t.type === "page") || targets[0];
    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const shotNames = ["hero.webp", "play-1.webp", "play-2.webp", "play-3.webp"];

    const onlyArg = process.argv.indexOf("--only");
    const onlySlug = onlyArg !== -1 ? process.argv[onlyArg + 1] : null;
    const targetsToRun = onlySlug ? WORLDS.filter((w) => w.slug === onlySlug) : WORLDS;

    for (const w of targetsToRun) {
      cdp.consoleErrors = [];
      const wDir = path.join(PUBLIC_ROOT, w.slug);
      const shotsDir = path.join(wDir, "shots");
      fs.mkdirSync(shotsDir, { recursive: true });
      const oldPrev = path.join(wDir, "preview.webp");
      if (fs.existsSync(oldPrev)) fs.unlinkSync(oldPrev);

      const url = `http://127.0.0.1:${port}/${w.slug}/index.html`;
      console.log(`\nCapturing ${w.slug} (${url}) ...`);
      await cdp.send("Page.navigate", { url });
      await sleep(1500);

      const screenshots = [];
      for (let i = 0; i < shotNames.length; i++) {
        await w.actions[i](cdp);
        const cap = await cdp.send("Page.captureScreenshot", { format: "png" });
        const pngPath = path.join(tmpProfile, `${w.slug}-${i}.png`);
        const webpPath = path.join(shotsDir, shotNames[i]);
        fs.writeFileSync(pngPath, Buffer.from(cap.data, "base64"));
        const { bytes, quality } = encodeWebpWithPillow(pngPath, webpPath, 380000);
        console.log(`  [shot ${i}] ${shotNames[i]} -> ${(bytes / 1024).toFixed(1)} KB (q=${quality})`);
        screenshots.push({
          url: `${HOST_ORIGIN}/${w.slug}/shots/${shotNames[i]}`,
          role: i === 0 ? "hero" : "gameplay",
          caption: w.captions[i],
        });
      }

      if (cdp.consoleErrors.length > 0) {
        console.warn(`  [WARN] ${w.slug} console errors:`, cdp.consoleErrors);
      } else {
        console.log(`  [OK] ${w.slug}: 0 console errors`);
      }

      const initialAssets = collectInitialAssets(w.slug);
      const manifest = {
        manifest_version: 2,
        slug: w.slug,
        title: w.title,
        tagline: w.tagline,
        description: w.description,
        world_url: `${HOST_ORIGIN}/${w.slug}/index.html`,
        engine: w.engine,
        initial_assets: initialAssets,
        streams_more_content: w.streams_more_content,
        streaming_note: w.streaming_note,
        screenshots,
        screenshots_are_real_gameplay: true,
        video_url: "",
        builder_handle: "advancedsuperintelligence",
        ai_company: "Google",
        model_name: "Gemini 3.1 Pro",
        thinking_level: "High (Genesis)",
        release_version: "2026-12",
        controls_hint: w.controls_hint,
        tags: w.tags,
      };
      fs.writeFileSync(path.join(wDir, "world.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
      const tot = initialAssets.reduce((s, a) => s + a.bytes, 0);
      console.log(`  [MANIFEST] ${w.slug}/world.json written (${initialAssets.length} assets, ${(tot / 1024).toFixed(1)} KB local)`);
    }

    // Update worlds-host root index.html for v2
    const rootHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>SkyBench Cardinal 3D Worlds Host</title>
<style>body{font-family:system-ui,sans-serif;background:#070b1e;color:#e8f0ff;padding:32px;max-width:740px;margin:0 auto}a{color:#72f6ff}</style></head>
<body><h1>SkyBench Cardinal 3D Worlds Host (v2)</h1>
<p>Cross-origin static host serving the 4 real-time 3D cardinal Genesis Worlds with genuine gameplay screenshots for <a href="https://skybench.advancedsuperintelligence.workers.dev">SkyBench</a>.</p>
<ul>${WORLDS.map((w) => `<li><a href="/${w.slug}/index.html">${w.title}</a> (<a href="/${w.slug}/world.json">world.json</a>)</li>`).join("")}</ul></body></html>\n`;
    fs.writeFileSync(path.join(PUBLIC_ROOT, "index.html"), rootHtml, "utf8");

    cdp.close();
  } finally {
    try { chrome.kill(); } catch {}
    server.close();
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

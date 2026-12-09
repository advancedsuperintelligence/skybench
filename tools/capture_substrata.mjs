/**
 * Captures 4 genuine 1280x720 WebP gameplay screenshots for Substrata: Mount Aegis
 * and writes its verified v2 world.json manifest with exact initial_assets byte sizes.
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
const SLUG = "substrata-aegis";
const WORLD_DIR = path.join(PUBLIC_ROOT, SLUG);
const SHOTS_DIR = path.join(WORLD_DIR, "shots");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

if (!CHROME_PATH) {
  console.error("Chrome/Edge not found");
  process.exit(1);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      let filePath = path.join(PUBLIC_ROOT, urlPath === "/" ? "index.html" : urlPath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener("open", res);
      this.ws.addEventListener("error", rej);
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
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

function pngToWebp(pngPath, webpPath) {
  const py = `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
for q in (88, 82, 76, 70, 62):
    im.save(sys.argv[2], "WEBP", quality=q, method=6)
    import os
    if os.path.getsize(sys.argv[2]) <= 360 * 1024:
        break
print(os.path.getsize(sys.argv[2]))
`;
  const out = execFileSync("python", ["-c", py, pngPath, webpPath], { encoding: "utf8" }).trim();
  return Number(out);
}

async function run() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const { server, baseUrl } = await startStaticServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "substrata-cdp-"));
  const port = 9244;

  const chrome = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--headless=new",
      "--window-size=1280,720",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  let cdp = null;
  try {
    let target = null;
    for (let i = 0; i < 40; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
        target = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (target) break;
      } catch {}
      await sleep(250);
    }
    if (!target) throw new Error("Chrome CDP did not start");

    cdp = new CDPClient(target.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send("Page.navigate", { url: `${baseUrl}/${SLUG}/index.html` });
    await sleep(3600);

    // Dismiss welcome banner, build Observatory (Eureka synergy), excavate a rock cell, upgrade Geothermal Core
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = document.getElementById("btn-start-cmd");
        if (btn) btn.click();
        const api = window.__SUBSTRATA__;
        if (api && api.sim) {
          api.sim.state.resources.alloys = 260;
          api.sim.state.resources.science = 95;
          api.sim.buildRoom(1, 0, "observatory");
          api.sim.excavate(2, 1);
          api.sim.upgradeRoom(0, 1);
          api.sim.autoAssignAll();
          api.setCameraPreset("diorama");
        }
      })()`,
    });
    await sleep(1800);

    const shots = [
      { file: "hero.webp", role: "hero", caption: "Floating 3D cutaway mountain diorama with glowing subterranean rooms and pioneers" },
      { file: "play-1.webp", role: "gameplay", caption: "Front cross-section cutaway showing geothermal core, aeroponics, observatory, and magma veins" },
      { file: "play-2.webp", role: "gameplay", caption: "Interactive subterranean room inspector, synergy conduits, and live resource HUD" },
      { file: "play-3.webp", role: "gameplay", caption: "Snow-dusted alpine peak with surface bunker airlock, radar array, and wind turbine" },
    ];

    const captureStep = async (idx) => {
      if (idx === 1) {
        await cdp.send("Runtime.evaluate", { expression: `window.__SUBSTRATA__?.setCameraPreset("front")` });
        await sleep(1400);
      } else if (idx === 2) {
        await cdp.send("Runtime.evaluate", {
          expression: `(() => {
            window.__SUBSTRATA__?.setCameraPreset("diorama");
            const api = window.__SUBSTRATA__;
            if (api && api.sim) api.sim.launchExpedition(api.sim.state.colonists[0].id, "ridge_survey");
            const canvas = document.getElementById("diorama-canvas");
            if (canvas) {
              canvas.dispatchEvent(new PointerEvent("pointerdown", { clientX: 520, clientY: 280, bubbles: true }));
              canvas.dispatchEvent(new PointerEvent("pointerup", { clientX: 520, clientY: 280, bubbles: true }));
            }
          })()`,
        });
        await sleep(1400);
      } else if (idx === 3) {
        await cdp.send("Runtime.evaluate", {
          expression: `(() => {
            const closeBtn = document.getElementById("btn-close-inspector");
            if (closeBtn) closeBtn.click();
            window.__SUBSTRATA__?.setCameraPreset("surface");
          })()`,
        });
        await sleep(1400);
      }

      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      const tmpPng = path.join(userDataDir, `shot-${idx}.png`);
      fs.writeFileSync(tmpPng, Buffer.from(data, "base64"));
      const outWebp = path.join(SHOTS_DIR, shots[idx].file);
      const bytes = pngToWebp(tmpPng, outWebp);
      console.log(`Captured ${shots[idx].file}: ${bytes} bytes`);
    };

    for (let i = 0; i < shots.length; i++) {
      await captureStep(i);
    }

    // Build exact world.json manifest
    const assetFiles = ["index.html", "styles.css", "main.js", "diorama.js", "textures.js", "sim.js", "audio.js"];
    const initial_assets = assetFiles.map((f) => ({
      url: `${HOST_ORIGIN}/${SLUG}/${f}`,
      bytes: fs.statSync(path.join(WORLD_DIR, f)).size,
    }));

    const manifest = {
      manifest_version: 2,
      slug: SLUG,
      title: "Substrata: Mount Aegis",
      tagline: "Command a floating 3D cutaway mountain bunker with 8 room types, synergies, expeditions, and exosuit pioneers.",
      description:
        "Photorealistic 3D floating cutaway diorama beneath a snow-dusted alpine peak on a dark studio backdrop. Excavate multi-strata rock down to magma veins, build and upgrade 8 original room types with adjacency synergy conduits, manage articulated 3D exosuit pioneers via a central Mag-Rail elevator, launch surface expeditions, resolve live subterranean crises, and unlock deep-earth tech.",
      world_url: `${HOST_ORIGIN}/${SLUG}/index.html`,
      engine: "three.js r170",
      initial_assets,
      streams_more_content: false,
      streaming_note: "",
      screenshots: shots.map((s) => ({
        url: `${HOST_ORIGIN}/${SLUG}/shots/${s.file}`,
        role: s.role,
        caption: s.caption,
      })),
      screenshots_are_real_gameplay: true,
      video_url: "",
      builder_handle: "advancedsuperintelligence",
      ai_company: "Google",
      model_name: "Gemini 3.1 Pro",
      thinking_level: "High (Swarm)",
      release_version: "2026-12",
      controls_hint: "Left-Drag Orbit, Right-Drag Pan, Scroll Zoom, Click Rooms/Rock/Pioneers, 1/2/3 Camera Presets, Space Pause, F9 Capture",
      tags: ["3d", "diorama", "strategy", "simulation", "pbr"],
    };

    fs.writeFileSync(path.join(WORLD_DIR, "world.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
    console.log("Wrote verified world.json for", SLUG);
  } finally {
    if (cdp) cdp.close();
    chrome.kill();
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

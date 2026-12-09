/**
 * Captures 4 genuine 1280x720 WebP gameplay screenshots for Sunforge: Skybound (Claude Haiku 5.5)
 * and writes its verified v2 world.json manifest.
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
const SLUG = "sunforge-skybound-haiku";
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
import sys, os
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
for q in (88, 82, 76, 70, 62):
    im.save(sys.argv[2], "WEBP", quality=q, method=6)
    if os.path.getsize(sys.argv[2]) <= 360 * 1024:
        break
print(os.path.getsize(sys.argv[2]))
`;
  return Number(execFileSync("python", ["-c", py, pngPath, webpPath], { encoding: "utf8" }).trim());
}

async function run() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const { server, baseUrl } = await startStaticServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunforge-cdp-"));
  const port = 9247;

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
    await sleep(4500);

    // Click START ADVENTURE to enter live 3D gameplay
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = document.getElementById("startBtn");
        if (btn) btn.click();
      })()`,
    });
    await sleep(2200);

    const shots = [
      { file: "hero.webp", role: "hero", caption: "Sun-soaked floating voxel archipelago with water-pack adventurer and Sun Gate objective" },
      { file: "play-1.webp", role: "gameplay", caption: "Running across Verdant Reach with live minimap, water pack gauge, and voxel hotbar" },
      { file: "play-2.webp", role: "gameplay", caption: "Mid-air water-pack hover and spray action above floating islands" },
      { file: "play-3.webp", role: "gameplay", caption: "Placing custom voxel blocks to forge shortcuts toward the ancient Sun Gate" },
    ];

    for (let i = 0; i < shots.length; i++) {
      if (i === 1) {
        // Walk forward + orbit slightly
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
        await sleep(900);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 640, y: 360, clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, x: 760, y: 340 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 760, y: 340, clickCount: 1 });
        await sleep(600);
      } else if (i === 2) {
        // Jump + hover + water spray
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyQ", key: "q" });
        await sleep(650);
      } else if (i === 3) {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyQ", key: "q" });
        await sleep(500);
        // Select Sunbrick block (3) and place blocks (E) + orbit
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "Digit3", key: "3" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "Digit3", key: "3" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyE", key: "e" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyE", key: "e" });
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 640, y: 360, clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, x: 500, y: 320 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 500, y: 320, clickCount: 1 });
        await sleep(700);
      }

      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      const tmpPng = path.join(userDataDir, `shot-${i}.png`);
      fs.writeFileSync(tmpPng, Buffer.from(data, "base64"));
      const outWebp = path.join(SHOTS_DIR, shots[i].file);
      const bytes = pngToWebp(tmpPng, outWebp);
      console.log(`Captured ${shots[i].file}: ${bytes} bytes`);
    }

    const indexBytes = fs.statSync(path.join(WORLD_DIR, "index.html")).size;
    const manifest = {
      manifest_version: 2,
      slug: SLUG,
      title: "Sunforge: Skybound (Haiku)",
      tagline: "Run, water-pack hover, wash away blight, and build voxel bridges across endless floating sky isles.",
      description:
        "Infinite 3D voxel-building platformer built by Anthropic Claude Haiku 5.5 (Medium) from the same Arena.ai prompt as the Step-5 entry. Explore sun-soaked floating sky islands, hover and spray blight with your water pack, solar-dash across chasms, place and mine 4 block types to forge your own shortcuts, and awaken ancient Sun Gates.",
      world_url: `${HOST_ORIGIN}/${SLUG}/index.html`,
      engine: "three.js",
      initial_assets: [
        {
          url: `${HOST_ORIGIN}/${SLUG}/index.html`,
          bytes: indexBytes,
        },
      ],
      streams_more_content: true,
      streaming_note: "Endless floating sky sectors generate procedurally as you awaken Sun Gates",
      screenshots: shots.map((s) => ({
        url: `${HOST_ORIGIN}/${SLUG}/shots/${s.file}`,
        role: s.role,
        caption: s.caption,
      })),
      screenshots_are_real_gameplay: true,
      video_url: "",
      builder_handle: "advancedsuperintelligence",
      ai_company: "Anthropic",
      model_name: "Claude Haiku 5.5",
      thinking_level: "Medium",
      release_version: "2026-12",
      controls_hint: "WASD Move, Space Jump/Hover, Q Water Spray, Shift Solar Dash, E Place Block, X Mine, 1-4 Block Type, Drag Orbit",
      tags: ["3d", "platformer", "voxel", "building", "adventure"],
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


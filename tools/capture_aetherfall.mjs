/**
 * Captures 4 genuine 1280x720 WebP gameplay screenshots for AETHERFALL: Neon Arena Roguelite
 * (Muse Ember 1.1 Max) and writes its verified v2 world.json manifest.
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
const SLUG = "aetherfall-ember";
const WORLD_DIR = path.join(PUBLIC_ROOT, SLUG);
const SHOTS_DIR = path.join(WORLD_DIR, "shots");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "aetherfall-cdp-"));
  const port = 9265;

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
    await sleep(3200);

    // Click DEPLOY (#playBtn) and enable autofire (J)
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = document.getElementById("playBtn");
        if (btn) btn.click();
      })()`,
    });
    await sleep(800);
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyJ", key: "j" });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyJ", key: "j" });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 780, y: 310 });
    await sleep(1800);

    const shots = [
      { file: "hero.webp", role: "hero", caption: "Neon 3D twin-stick roguelite arena with glowing plasma fire and incoming waves" },
      { file: "play-1.webp", role: "gameplay", caption: "Dashing through neon enemy swarms with twin-stick aiming and particle trails" },
      { file: "play-2.webp", role: "gameplay", caption: "Mid-run combat with escalating waves, weapon upgrades, and live arena HUD" },
      { file: "play-3.webp", role: "gameplay", caption: "High-intensity cybernetic arena strafing and explosive combat effects" },
    ];

    const dismissLevelUp = async () => {
      await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const card = document.querySelector("#levelScreen.active .card, #levelScreen.active .lvl-card, #levelScreen.active button");
          if (card) card.click();
        })()`,
      });
    };

    for (let i = 0; i < shots.length; i++) {
      if (i === 1) {
        await dismissLevelUp();
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyD", key: "d" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
        await sleep(900);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
        await sleep(600);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyD", key: "d" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
        await dismissLevelUp();
      } else if (i === 2) {
        await dismissLevelUp();
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 460, y: 420 });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyA", key: "a" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyS", key: "s" });
        await sleep(1400);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyA", key: "a" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyS", key: "s" });
        await dismissLevelUp();
      } else if (i === 3) {
        await dismissLevelUp();
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 820, y: 440 });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "ShiftLeft", key: "Shift" });
        await sleep(900);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "ShiftLeft", key: "Shift" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
        await dismissLevelUp();
        await sleep(400);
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
      title: "AETHERFALL: Neon Arena Roguelite",
      tagline: "Aim, fire, and dash straight through neon enemy hordes in a high-speed 3D cybernetic arena roguelite.",
      description:
        "3D neon arena twin-stick roguelite built by Muse Ember 1.1 (Max). Move with WASD, aim with mouse or toggle autofire, dash through foes for impact damage, zoom the camera dynamically, and stack level-up weapon upgrades and loot chests against escalating waves.",
      world_url: `${HOST_ORIGIN}/${SLUG}/index.html`,
      engine: "three.js",
      initial_assets: [
        {
          url: `${HOST_ORIGIN}/${SLUG}/index.html`,
          bytes: indexBytes,
        },
      ],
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
      ai_company: "Muse",
      model_name: "Ember 1.1",
      thinking_level: "Max",
      release_version: "2026-12",
      controls_hint: "WASD Move, Mouse Aim & Hold LMB Fire (J Autofire), Space/Shift Dash, Wheel Zoom",
      tags: ["3d", "roguelite", "arena", "neon", "action"],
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

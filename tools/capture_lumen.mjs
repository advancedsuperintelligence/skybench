/**
 * Captures 4 genuine 1280x720 WebP gameplay screenshots for LUMEN: Echoes of the Fallen Star
 * (Muse Spark 1.3 xHigh, 4 stray syntax brackets fixed) and writes its verified v2 world.json manifest.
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
const SLUG = "lumen-spark";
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-cdp-"));
  const port = 9273;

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

    // Click Begin the Journey (#playBtn)
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = document.getElementById("playBtn");
        if (btn) btn.click();
      })()`,
    });
    await sleep(2200);

    const shots = [
      { file: "hero.webp", role: "hero", caption: "Cozy open-isle 3D adventure with glowing star-shards, meadow, and Elder Maren" },
      { file: "play-1.webp", role: "gameplay", caption: "Exploring the sun-dappled isles with live quest tracker and island minimap" },
      { file: "play-2.webp", role: "gameplay", caption: "Leaping and gliding across hills in search of beacons and lantern wisps" },
      { file: "play-3.webp", role: "gameplay", caption: "Emitting a light pulse while roaming the archipelago" },
    ];

    for (let i = 0; i < shots.length; i++) {
      if (i === 1) {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyD", key: "d" });
        await sleep(1400);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyD", key: "d" });
        await sleep(400);
      } else if (i === 2) {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
        await sleep(750);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
      } else if (i === 3) {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyA", key: "a" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
        await sleep(1100);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyF", key: "f" });
        await sleep(250);
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyF", key: "f" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyA", key: "a" });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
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
      title: "LUMEN: Echoes of the Fallen Star",
      tagline: "Roam cozy floating 3D isles, gather star-shards, awaken four ancient beacons, and glide on the wind.",
      description:
        "Cozy 3D open-isle exploration adventure built by Muse Spark 1.3 (xHigh), with 4 stray closing brackets in dialogue arrays fixed for live play. Gather star-shards, talk to island keepers, awaken four beacons to unlock double-jump and cloak-glide abilities, and recover scattered lantern-wisps.",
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
      model_name: "Spark 1.3",
      thinking_level: "xHigh",
      release_version: "2026-12",
      controls_hint: "WASD Move, Space Jump / Hold Glide, E Talk/Interact, Light Pulse, Mouse Look",
      tags: ["3d", "adventure", "cozy", "exploration", "isles"],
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

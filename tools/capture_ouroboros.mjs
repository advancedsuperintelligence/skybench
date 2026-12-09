/**
 * Captures 4 genuine 1280x720 WebP gameplay screenshots + a 4s looping 640x360 H.264 MP4 preview clip
 * for OUROBOROS: Infinite Scale Evolution (Google Gemini 4 Neon) and writes world.json.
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
const SLUG = "ouroboros-gemini4";
const WORLD_DIR = path.join(PUBLIC_ROOT, SLUG);
const SHOTS_DIR = path.join(WORLD_DIR, "shots");
const CLIPS_DIR = path.join(PUBLIC_ROOT, "clips");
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
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  const { server, baseUrl } = await startStaticServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ouroboros-cdp-"));
  const port = 9285;

  const chrome = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--headless=new",
      "--window-size=1280,720",
      "--use-gl=angle",
      "--use-angle=d3d11",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  let ws = null;
  try {
    let target = null;
    for (let i = 0; i < 40 && !target; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
        target = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      } catch {}
      await sleep(250);
    }
    if (!target) throw new Error("Chrome CDP did not start");

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener("open", r));
    let id = 0;
    const pending = new Map();
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data.toString());
      if (m.id && pending.has(m.id)) {
        const { res, rej } = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message));
        else res(m.result);
      }
    });
    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const i = ++id;
        pending.set(i, { res, rej });
        ws.send(JSON.stringify({ id: i, method, params }));
      });

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

    await send("Page.navigate", { url: `${baseUrl}/${SLUG}/index.html` });
    await sleep(3200);

    // Click ENTER THE COSMOS (#startBtn)
    await send("Runtime.evaluate", { expression: `document.getElementById("startBtn")?.click()` });
    await sleep(2200);

    const shots = [
      { file: "hero.webp", role: "hero", caption: "Luminous 3D cosmos with scale-shifting organisms and harmonic energy fields" },
      { file: "play-1.webp", role: "gameplay", caption: "Gliding and pulling cosmic particles to fuse and evolve across scales" },
      { file: "play-2.webp", role: "gameplay", caption: "Zooming outward across macro-cosmos strata with active Entropy Rifts" },
      { file: "play-3.webp", role: "gameplay", caption: "Releasing harmonic resonance waves through glowing particle clusters" },
    ];

    for (let i = 0; i < shots.length; i++) {
      if (i === 1) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
        await sleep(1300);
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
      } else if (i === 2) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyE", key: "e" });
        await sleep(1100);
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyE", key: "e" });
        await sleep(400);
      } else if (i === 3) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyF", key: "f" });
        await sleep(350);
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyF", key: "f" });
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyD", key: "d" });
        await sleep(800);
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyD", key: "d" });
      }

      const { data } = await send("Page.captureScreenshot", { format: "png" });
      const tmpPng = path.join(userDataDir, `shot-${i}.png`);
      fs.writeFileSync(tmpPng, Buffer.from(data, "base64"));
      const bytes = pngToWebp(tmpPng, path.join(SHOTS_DIR, shots[i].file));
      console.log(`Captured ${shots[i].file}: ${bytes} bytes`);
    }

    // Capture 4-second looping 640x360 MP4 preview clip
    await send("Emulation.setDeviceMetricsOverride", { width: 640, height: 360, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
    const frameDir = path.join(userDataDir, "clip_frames");
    fs.mkdirSync(frameDir, { recursive: true });
    await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
    await send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
    for (let f = 0; f < 56; f++) {
      if (f === 22) await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyF", key: "f" });
      if (f === 26) await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyF", key: "f" });
      if (f === 32) await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyE", key: "e" });
      if (f === 44) await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyE", key: "e" });
      const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
      fs.writeFileSync(path.join(frameDir, `f_${String(f).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
      await sleep(55);
    }
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });

    const outMp4 = path.join(CLIPS_DIR, `${SLUG}.mp4`);
    execFileSync(
      "ffmpeg",
      ["-y", "-framerate", "15", "-i", path.join(frameDir, "f_%04d.jpg"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26", "-preset", "fast", "-movflags", "+faststart", "-an", outMp4],
      { stdio: "ignore" }
    );
    console.log(`Captured ${SLUG}.mp4: ${Math.round(fs.statSync(outMp4).size / 1024)} KB`);

    const indexBytes = fs.statSync(path.join(WORLD_DIR, "index.html")).size;
    const manifest = {
      manifest_version: 2,
      slug: SLUG,
      title: "OUROBOROS: Infinite Scale Evolution",
      tagline: "Glide, pull, fuse, and zoom infinitely from micro-cosmos to macro-cosmos while closing Entropy Rifts.",
      description:
        "3D infinite-scale cosmic evolution game built by Google Gemini 4 Neon. Glide across luminous cosmic layers, pull and fuse energy clusters, emit harmonic resonance waves, zoom seamlessly between micro and macro scales, and play Harmony or Zen Infinite mode.",
      world_url: `${HOST_ORIGIN}/${SLUG}/index.html`,
      engine: "three.js",
      initial_assets: [{ url: `${HOST_ORIGIN}/${SLUG}/index.html`, bytes: indexBytes }],
      streams_more_content: false,
      streaming_note: "",
      screenshots: shots.map((s) => ({
        url: `${HOST_ORIGIN}/${SLUG}/shots/${s.file}`,
        role: s.role,
        caption: s.caption,
      })),
      screenshots_are_real_gameplay: true,
      preview_clip_url: `${HOST_ORIGIN}/clips/${SLUG}.mp4`,
      video_url: "",
      builder_handle: "advancedsuperintelligence",
      ai_company: "Google",
      model_name: "Gemini 4 Neon",
      thinking_level: "Standard",
      release_version: "2026-12",
      controls_hint: "WASD/Drag Glide, Hold Click/Space Pull & Fuse, F/R-Click Wave, Scroll/Q-E Infinite Zoom",
      tags: ["3d", "cosmos", "evolution", "scale", "sandbox"],
    };

    fs.writeFileSync(path.join(WORLD_DIR, "world.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
    console.log("Wrote verified world.json for", SLUG);
  } finally {
    if (ws) try { ws.close(); } catch {}
    chrome.kill();
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

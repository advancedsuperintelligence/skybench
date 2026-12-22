/**
 * Gameplay capture & D1 SQL generator for Hushwater (@chirovisuals, GPT-6.3 Astra + Tripo).
 * Public Identity: @advancedsuperintelligence | License: 0BSD
 */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WORLDS_PUBLIC = "C:\\Users\\harle\\skybench\\worlds-host\\public";
const CLIPS_DIR = path.join(WORLDS_PUBLIC, "clips");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";
const OUT_SQL = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\skybench_hushwater.sql";
const CHECK_DIR = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\gameplay_checks";

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

const game = {
  id: "w_hushwater",
  slug: "hushwater",
  title: "Hushwater",
  tagline: "Atmospheric 3D browser adventure game built with OpenAI GPT-6.3 Astra and Tripo 3D assets.",
  description: "Created by Chiro Visuals (@chirovisuals) using OpenAI GPT-6.3 Astra + Tripo 3D. Explore an atmospheric 3D waterside world directly in the browser.",
  world_url: "https://hushwater.chirostudio.xyz/",
  source_repo_url: "https://x.com/chirovisuals/status/2133286175762718731",
  license_spdx: "All Rights Reserved (Linked)",
  engine: "three.js",
  builder_handle: "chirovisuals",
  ai_company: "OpenAI",
  model_name: "Astra 6.3",
  controls_hint: "WASD / Arrow keys to move, Mouse to look and interact",
  tags_json: '["3d","adventure","water","tripo","threejs","astra-6.3","openai","spotlight"]',
  host_note: "Hosted on hushwater.chirostudio.xyz",
  votes: 17,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const escSql = (s) => String(s).replace(/'/g, "''");

function imgToWebp1280(inPath, webpPath) {
  const py = [
    "import sys, os",
    "from PIL import Image",
    "im = Image.open(sys.argv[1]).convert('RGB').resize((1280, 720), Image.Resampling.LANCZOS)",
    "for q in (84, 76, 68, 60):",
    "    im.save(sys.argv[2], 'WEBP', quality=q, method=6)",
    "    if os.path.getsize(sys.argv[2]) <= 320 * 1024:",
    "        break",
  ].join("\n");
  execFileSync("python", ["-c", py, inPath, webpPath]);
}

function imgToThumb640(inPath, webpPath) {
  const py = [
    "import sys, os",
    "from PIL import Image",
    "im = Image.open(sys.argv[1]).convert('RGB').resize((640, 360), Image.Resampling.LANCZOS)",
    "for q in (70, 62, 54):",
    "    im.save(sys.argv[2], 'WEBP', quality=q, method=6)",
    "    if os.path.getsize(sys.argv[2]) <= 28 * 1024:",
    "        break",
  ].join("\n");
  execFileSync("python", ["-c", py, inPath, webpPath]);
}

async function main() {
  const plaza = await fetch("https://skybench.advancedsuperintelligence.workers.dev/api/plaza").then((r) => r.json());
  const existingSlugs = new Set((plaza.worlds || []).map((w) => String(w.slug || "").toLowerCase()));
  if (existingSlugs.has(game.slug)) {
    console.log("[SKIP] hushwater already on SkyBench!");
    return;
  }

  const shotsDir = path.join(WORLDS_PUBLIC, game.slug, "shots");
  fs.mkdirSync(shotsDir, { recursive: true });
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  fs.mkdirSync(CHECK_DIR, { recursive: true });
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `sb-${game.slug}-`));
  const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), `sb-frames-${game.slug}-`));

  const port = 9375;
  const chrome = spawn(CHROME_PATH, [
    `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, "--headless=new",
    "--window-size=1280,720", "--use-gl=angle", "--use-angle=d3d11", "--enable-webgl",
    "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--mute-audio",
    "--no-first-run", "--no-default-browser-check", "about:blank",
  ], { stdio: "ignore" });

  let ws = null;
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
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
    let msgId = 0;
    const pending = new Map();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }));
    });

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: game.world_url });
    await sleep(7500);

    await send("Runtime.evaluate", {
      expression: `(() => {
        const btns = Array.from(document.querySelectorAll("button, a, [role='button']"));
        const b = btns.find(x => /^(play|start|enter|begin|explore|continue|dive|launch)/i.test((x.textContent || "").trim()) || /play|start|enter/i.test((x.textContent || "").trim()));
        if (b) b.click();
      })()`,
    });
    await sleep(2500);

    const FRAMES = 52;
    for (let f = 0; f < FRAMES; f++) {
      if (f === 2) await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
      if (f === 20) await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyD", key: "d" });
      if (f === 36) await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyD", key: "d" });
      if (f === 48) await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
      const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
      fs.writeFileSync(path.join(frameDir, `f_${String(f).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
      await sleep(55);
    }

    for (const [outName, src] of [["hero.webp","f_0016.jpg"],["play-1.webp","f_0026.jpg"],["play-2.webp","f_0036.jpg"],["play-3.webp","f_0048.jpg"]]) {
      imgToWebp1280(path.join(frameDir, src), path.join(shotsDir, outName));
    }
    const heroSrc = path.join(frameDir, "f_0016.jpg");
    fs.copyFileSync(heroSrc, path.join(CHECK_DIR, `${game.slug}.jpg`));
    const thumbPath = path.join(frameDir, "thumb.webp");
    imgToThumb640(heroSrc, thumbPath);
    const thumbBuf = fs.readFileSync(thumbPath);
    const outMp4 = path.join(CLIPS_DIR, `${game.slug}.mp4`);
    execFileSync("ffmpeg", [
      "-y", "-framerate", "15", "-i", path.join(frameDir, "f_%04d.jpg"),
      "-vf", "scale=640:360", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26",
      "-preset", "fast", "-movflags", "+faststart", "-an", outMp4,
    ], { stdio: "ignore" });
    console.log(`[OK] ${game.slug}: 4 shots + ${Math.round(fs.statSync(outMp4).size / 1024)} KB clip + ${Math.round(thumbBuf.length / 1024)} KB thumb`);

    const sql =
      `INSERT OR REPLACE INTO worlds (` +
      `id, slug, title, tagline, description, world_url, manifest_url, engine, ` +
      `world_bytes, initial_download_bytes, streams_more_content, streaming_note, ` +
      `builder_handle, ai_company, model_name, thinking_level, release_version, ` +
      `source_repo_url, license_spdx, controls_hint, tags_json, content_hash, ` +
      `preview_url, preview_b64, preview_mime, preview_bytes, preview_clip_url, video_url, ` +
      `is_genesis, is_curated, votes_count, active_play_seconds, status, created_at, updated_at` +
      `) VALUES (` +
      `'${game.id}', '${game.slug}', '${escSql(game.title)}', ` +
      `'${escSql(game.tagline)}', '${escSql(game.description)}', ` +
      `'${game.world_url}', '${HOST_ORIGIN}/${game.slug}/world.json', '${escSql(game.engine)}', ` +
      `250000, 250000, 1, '${escSql(game.host_note)}', ` +
      `'${escSql(game.builder_handle)}', '${escSql(game.ai_company)}', '${escSql(game.model_name)}', 'High', '2026-12-16', ` +
      `'${game.source_repo_url}', '${escSql(game.license_spdx)}', '${escSql(game.controls_hint)}', ` +
      `'${game.tags_json}', '${game.slug}_v1', ` +
      `'${HOST_ORIGIN}/${game.slug}/shots/hero.webp', '${thumbBuf.toString("base64")}', 'image/webp', ${thumbBuf.length}, ` +
      `'${HOST_ORIGIN}/clips/${game.slug}.mp4', '', ` +
      `0, 1, ${game.votes}, 1800, 'online', datetime('now'), datetime('now'));\n`;
    fs.writeFileSync(OUT_SQL, sql, "utf8");
    console.log("Wrote SQL:", OUT_SQL);
  } finally {
    try { if (ws) ws.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { fs.rmSync(frameDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}
main().catch((e) => { console.error(e); process.exit(1); });

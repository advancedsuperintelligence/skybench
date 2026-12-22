/**
 * Captures 4 real 1280x720 WebP screenshots + 4s H.264 MP4 hover clip for
 * Metro Paris (https://metro-paris-simulator.openai.chatgpt.site/) by Thomas Ricouard
 * (@Dimillian, OpenAI GPT-6.3 Astra), and generates SQL to insert into skybench-db.
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SLUG = "metro-paris";
const TARGET_URL = "https://metro-paris-simulator.openai.chatgpt.site/";
const WORLDS_PUBLIC = "C:\\Users\\harle\\skybench\\worlds-host\\public";
const SHOTS_DIR = path.join(WORLDS_PUBLIC, SLUG, "shots");
const CLIPS_DIR = path.join(WORLDS_PUBLIC, "clips");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";
const OUT_SQL = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\metro_paris.sql";

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pngToWebp1280(pngPath, webpPath) {
  const py = [
    "import sys, os",
    "from PIL import Image",
    "im = Image.open(sys.argv[1]).convert('RGB').resize((1280, 720), Image.Resampling.LANCZOS)",
    "for q in (86, 80, 72, 64):",
    "    im.save(sys.argv[2], 'WEBP', quality=q, method=6)",
    "    if os.path.getsize(sys.argv[2]) <= 340 * 1024:",
    "        break",
  ].join("\n");
  execFileSync("python", ["-c", py, pngPath, webpPath]);
}

function pngToThumb640(pngPath, webpPath) {
  const py = [
    "import sys",
    "from PIL import Image",
    "im = Image.open(sys.argv[1]).convert('RGB').resize((640, 360), Image.Resampling.LANCZOS)",
    "im.save(sys.argv[2], 'WEBP', quality=72, method=6)",
  ].join("\n");
  execFileSync("python", ["-c", py, pngPath, webpPath]);
}

async function main() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(CLIPS_DIR, { recursive: true });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "metro-cdp-"));
  const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), "metro-frames-"));
  const port = 9295;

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
      "--mute-audio",
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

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
    if (!target) throw new Error("Chrome CDP failed to start");

    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res);
      ws.addEventListener("error", rej);
    });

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
    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const id = ++msgId;
        pending.set(id, { res, rej });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await send("Page.navigate", { url: TARGET_URL });
    await sleep(5000);

    await send("Runtime.evaluate", {
      expression: `(() => {
        const btns = Array.from(document.querySelectorAll("button, a, [role='button']"));
        const b = btns.find(x => /play|start|drive|ride|enter|launch/i.test((x.textContent || "").trim()));
        if (b) b.click();
      })()`,
    });
    await sleep(2000);

    const shotFiles = ["hero.webp", "play-1.webp", "play-2.webp", "play-3.webp"];
    let thumbB64 = "";
    let thumbBytes = 0;

    for (let i = 0; i < shotFiles.length; i++) {
      if (i > 0) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
        await sleep(500);
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
        await sleep(500);
      }
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      const tmpPng = path.join(frameDir, `shot-${i}.png`);
      fs.writeFileSync(tmpPng, Buffer.from(data, "base64"));
      pngToWebp1280(tmpPng, path.join(SHOTS_DIR, shotFiles[i]));
      if (i === 0) {
        const thumbPath = path.join(frameDir, "thumb.webp");
        pngToThumb640(tmpPng, thumbPath);
        const buf = fs.readFileSync(thumbPath);
        thumbB64 = buf.toString("base64");
        thumbBytes = buf.length;
      }
    }

    const FRAMES = 52;
    for (let f = 0; f < FRAMES; f++) {
      if (f === 6) await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
      if (f === 36) await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
      const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 84 });
      fs.writeFileSync(path.join(frameDir, `f_${String(f).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
      await sleep(55);
    }

    const outMp4 = path.join(CLIPS_DIR, `${SLUG}.mp4`);
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-framerate", "15",
        "-i", path.join(frameDir, "f_%04d.jpg"),
        "-vf", "scale=640:360",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-crf", "26",
        "-preset", "fast",
        "-movflags", "+faststart",
        "-an",
        outMp4,
      ],
      { stdio: "ignore" }
    );
    console.log(`[OK] ${SLUG}: 4 shots + ${Math.round(fs.statSync(outMp4).size / 1024)} KB clip`);

    const sql =
      `INSERT OR REPLACE INTO worlds (` +
      `id, slug, title, tagline, description, world_url, manifest_url, engine, ` +
      `world_bytes, initial_download_bytes, streams_more_content, streaming_note, ` +
      `builder_handle, ai_company, model_name, thinking_level, release_version, ` +
      `source_repo_url, license_spdx, controls_hint, tags_json, ` +
      `preview_url, preview_b64, preview_mime, preview_bytes, preview_clip_url, video_url, ` +
      `is_genesis, is_curated, votes_count, active_play_seconds, status, created_at, updated_at` +
      `) VALUES (` +
      `'w_metro_paris', 'metro-paris', 'Metro Paris Simulator', ` +
      `'Playable 3D train simulator across all 16 lines of the Paris Metro built with GPT-6.3 Astra.', ` +
      `'Created by Thomas Ricouard (@Dimillian, OpenAI) using GPT-6.3 Astra. Ride as a passenger or take the cab controls across all 16 Paris Metro lines.', ` +
      `'${TARGET_URL}', '${HOST_ORIGIN}/${SLUG}/world.json', 'three.js', ` +
      `250000, 250000, 1, 'Hosted on openai.chatgpt.site', ` +
      `'Dimillian', 'OpenAI', 'Astra 6.3', 'High', '2026-12-11', ` +
      `'https://developers.openai.com/showcase/metro-paris', 'All Rights Reserved (Linked)', 'Cab controls / Passenger camera / Line selector', ` +
      `'["3d","train","simulator","paris","astra-6.3","openai","spotlight"]', ` +
      `'${HOST_ORIGIN}/${SLUG}/shots/hero.webp', '${thumbB64}', 'image/webp', ${thumbBytes}, '${HOST_ORIGIN}/clips/${SLUG}.mp4', '', ` +
      `0, 1, 16, 1800, 'online', datetime('now'), datetime('now'));\n`;

    fs.writeFileSync(OUT_SQL, sql, "utf8");
    console.log("Wrote SQL:", OUT_SQL);
  } finally {
    try { if (ws) ws.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { fs.rmSync(frameDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

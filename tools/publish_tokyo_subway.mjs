/**
 * Captures 4 real 1280x720 WebP gameplay screenshots + 4s H.264 MP4 hover clip for
 * Tokyo Subway Simulator (https://tokyo-subway-sim-13r.virtualreality602693.chatgpt.site/)
 * by @Nameiseuforico (OpenAI Astra 6.3), and generates SQL for skybench-db.
 * Public Identity: @advancedsuperintelligence | License: 0BSD
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SLUG = "tokyo-subway-sim";
const TARGET_URL = "https://tokyo-subway-sim-13r.virtualreality602693.chatgpt.site/";
const WORLDS_PUBLIC = "C:\\Users\\harle\\skybench\\worlds-host\\public";
const SHOTS_DIR = path.join(WORLDS_PUBLIC, SLUG, "shots");
const CLIPS_DIR = path.join(WORLDS_PUBLIC, "clips");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";
const OUT_SQL = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\tokyo_subway.sql";
const CHECK_JPG = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\gameplay_checks\\tokyo-subway-sim.jpg";

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(CHECK_JPG), { recursive: true });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-tokyo-"));
  const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-tokyo-frames-"));
  const port = 9325;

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
    await sleep(5500);

    // Click Start / Drive / Play / Departure (English or Japanese)
    for (let attempt = 0; attempt < 2; attempt++) {
      await send("Runtime.evaluate", {
        expression: `(() => {
          const btns = Array.from(document.querySelectorAll("button, a, [role='button']"));
          const b = btns.find(x => {
            const r = x.getBoundingClientRect();
            if (r.width < 30 || r.height < 16) return false;
            const t = (x.textContent || "").trim();
            return /start|play|drive|depart|begin|launch|出発|運転|開始|スタート|プレイ/i.test(t);
          });
          if (b) { b.click(); return (b.textContent || "").trim().slice(0, 40); }
          return "none";
        })()`,
      });
      await sleep(1600);
    }

    // Close doors (Space) and depart Ginza station into the tunnel!
    await send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
    await sleep(2200);

    // Accelerate train (click Power / press W / ArrowUp) and capture 56 moving gameplay frames
    const FRAMES = 56;
    for (let f = 0; f < FRAMES; f++) {
      if (f === 1 || f === 6 || f === 12) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
        await send("Runtime.evaluate", {
          expression: `(() => {
            const b = Array.from(document.querySelectorAll("button")).find(x => /power/i.test(x.textContent || ""));
            if (b) b.click();
          })()`,
        });
      }
      const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
      fs.writeFileSync(path.join(frameDir, `f_${String(f).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
      await sleep(60);
    }

    const picks = [
      ["hero.webp", "f_0024.jpg"],
      ["play-1.webp", "f_0034.jpg"],
      ["play-2.webp", "f_0044.jpg"],
      ["play-3.webp", "f_0052.jpg"],
    ];
    for (const [outName, srcFrame] of picks) {
      imgToWebp1280(path.join(frameDir, srcFrame), path.join(SHOTS_DIR, outName));
    }

    const heroSrc = path.join(frameDir, "f_0024.jpg");
    fs.copyFileSync(heroSrc, CHECK_JPG);

    const thumbPath = path.join(frameDir, "thumb.webp");
    imgToThumb640(heroSrc, thumbPath);
    const thumbBuf = fs.readFileSync(thumbPath);
    const thumbB64 = thumbBuf.toString("base64");
    const thumbBytes = thumbBuf.length;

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
    console.log(`[OK] ${SLUG}: 4 shots + ${Math.round(fs.statSync(outMp4).size / 1024)} KB clip + ${Math.round(thumbBytes / 1024)} KB thumb`);

    const sql =
      `INSERT OR REPLACE INTO worlds (` +
      `id, slug, title, tagline, description, world_url, manifest_url, engine, ` +
      `world_bytes, initial_download_bytes, streams_more_content, streaming_note, ` +
      `builder_handle, ai_company, model_name, thinking_level, release_version, ` +
      `source_repo_url, license_spdx, controls_hint, tags_json, content_hash, ` +
      `preview_url, preview_b64, preview_mime, preview_bytes, preview_clip_url, video_url, ` +
      `is_genesis, is_curated, votes_count, active_play_seconds, status, created_at, updated_at` +
      `) VALUES (` +
      `'w_tokyo_subway_sim', '${SLUG}', 'Tokyo Subway Simulator', ` +
      `'3D Tokyo subway driving simulator built in Persistent mode with OpenAI GPT-6.3 Astra by @Nameiseuforico.', ` +
      `'Created by euforico (@Nameiseuforico) using OpenAI GPT-6.3 Astra Persistent mode. Drive a 3D Tokyo subway train through stations and tunnels right in your browser.', ` +
      `'${TARGET_URL}', '${HOST_ORIGIN}/${SLUG}/world.json', 'three.js', ` +
      `250000, 250000, 1, 'Hosted on virtualreality602693.chatgpt.site', ` +
      `'Nameiseuforico', 'OpenAI', 'Astra 6.3', 'High', '2026-12-11', ` +
      `'${TARGET_URL}', 'All Rights Reserved (Linked)', 'Throttle / Brake controls to drive and stop at Tokyo stations', ` +
      `'["3d","train","subway","tokyo","simulator","astra-6.3","openai","spotlight"]', 'tokyo_subway_v1', ` +
      `'${HOST_ORIGIN}/${SLUG}/shots/hero.webp', '${thumbB64}', 'image/webp', ${thumbBytes}, ` +
      `'${HOST_ORIGIN}/clips/${SLUG}.mp4', '', ` +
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

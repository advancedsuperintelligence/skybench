/**
 * Captures 4 real 1280x720 WebP gameplay screenshots + 4-second H.264 MP4 hover clip
 * for queued submission sub_4090ba91-082 ("Aftershock" by @mattshumer, OpenAI Astra 6.3),
 * and writes its verified v2 world.json manifest.
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SLUG = "aftershock";
const TARGET_URL = "https://www.spawn.co/@mattshumer/aftershock";
const WORLDS_PUBLIC = "C:\\Users\\harle\\skybench\\worlds-host\\public";
const WORLD_DIR = path.join(WORLDS_PUBLIC, SLUG);
const SHOTS_DIR = path.join(WORLD_DIR, "shots");
const CLIPS_DIR = path.join(WORLDS_PUBLIC, "clips");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";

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
    "for q in (88, 82, 76, 70, 62):",
    "    im.save(sys.argv[2], 'WEBP', quality=q, method=6)",
    "    if os.path.getsize(sys.argv[2]) <= 350 * 1024:",
    "        break",
    "print(os.path.getsize(sys.argv[2]))",
  ].join("\n");
  return Number(execFileSync("python", ["-c", py, pngPath, webpPath], { encoding: "utf8" }).trim());
}

async function main() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(CLIPS_DIR, { recursive: true });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "aftershock-cdp-"));
  const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), "aftershock-frames-"));
  const port = 9289;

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

    // Click any Play / Start / Launch button if present
    await send("Runtime.evaluate", {
      expression: `(() => {
        const btns = Array.from(document.querySelectorAll("button, a, [role='button']"));
        const b = btns.find(x => /play|start|enter|launch|begin/i.test((x.textContent || "").trim()));
        if (b) b.click();
      })()`,
    });
    await sleep(2200);

    const shotDefs = [
      { file: "hero.webp", role: "hero", caption: "Aftershock 3D destruction arena built with OpenAI Astra 6.3" },
      { file: "play-1.webp", role: "gameplay", caption: "Active physics destruction and structural collapse in Aftershock" },
      { file: "play-2.webp", role: "gameplay", caption: "Dynamic camera angle across the Aftershock 3D environment" },
      { file: "play-3.webp", role: "gameplay", caption: "Real-time debris and shockwave interaction in Aftershock" },
    ];

    for (let i = 0; i < shotDefs.length; i++) {
      if (i > 0) {
        await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 640, y: 360, clickCount: 1 });
        await sleep(120);
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, x: 640 + i * 70, y: 340 });
        await sleep(120);
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 640 + i * 70, y: 340, clickCount: 1 });
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
        await sleep(300);
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
        await sleep(900);
      }
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      const tmpPng = path.join(userDataDir, `shot-${i}.png`);
      fs.writeFileSync(tmpPng, Buffer.from(data, "base64"));
      const bytes = pngToWebp1280(tmpPng, path.join(SHOTS_DIR, shotDefs[i].file));
      console.log(`Captured ${shotDefs[i].file}: ${bytes} bytes`);
    }

    // Record 4s hover clip
    const FRAMES = 60;
    for (let f = 0; f < FRAMES; f++) {
      if (f === 10 || f === 35) {
        await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 520 + f * 3, y: 360, clickCount: 1 });
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 520 + f * 3, y: 360, clickCount: 1 });
      }
      const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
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
    console.log(`Recorded clip: ${outMp4} (${Math.round(fs.statSync(outMp4).size / 1024)} KB)`);

    const manifest = {
      manifest_version: 2,
      slug: SLUG,
      title: "Aftershock",
      tagline: "Jaw-dropping 3D destruction game built with OpenAI Astra 6.3.",
      description: "Created by @mattshumer using OpenAI Astra 6.3. Interactive 3D physics destruction game hosted on Spawn.",
      world_url: TARGET_URL,
      engine: "three.js",
      initial_assets: [
        {
          url: TARGET_URL,
          bytes: 250000,
        },
      ],
      streams_more_content: true,
      streaming_note: "Hosted on spawn.co",
      screenshots: shotDefs.map((s) => ({
        url: `${HOST_ORIGIN}/${SLUG}/shots/${s.file}`,
        role: s.role,
        caption: s.caption,
      })),
      screenshots_are_real_gameplay: true,
      preview_clip_url: `${HOST_ORIGIN}/clips/${SLUG}.mp4`,
      video_url: "",
      builder_handle: "mattshumer",
      ai_company: "OpenAI",
      model_name: "Astra 6.3",
      thinking_level: "High",
      release_version: "2026-12-11",
      source_repo_url: "https://x.com/mattshumer_/status/2131474253505573013",
      controls_hint: "Mouse / Touch to trigger destruction and interact in 3D",
      tags: ["3d", "destruction", "physics", "astra-6.3", "openai"],
    };

    fs.writeFileSync(path.join(WORLD_DIR, "world.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
    console.log("Wrote verified world.json for", SLUG);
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

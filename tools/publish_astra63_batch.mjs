/**
 * Captures 4 real 1280x720 WebP screenshots + 4s H.264 MP4 hover clip for each
 * of the 4 directly-accessible OpenAI Astra 6.3 demos, and generates SQL to
 * insert them into skybench-db. Also resolves the t.co link for @Andrew_Blumson.
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WORLDS_PUBLIC = "C:\\Users\\harle\\skybench\\worlds-host\\public";
const CLIPS_DIR = path.join(WORLDS_PUBLIC, "clips");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";
const OUT_SQL = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\astra63_batch.sql";

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DEMOS = [
  {
    slug: "koharu-village",
    title: "Koharu Village",
    tagline: "One-shotted 3D village world built with OpenAI GPT-6.3 Astra.",
    description: "Created by @paarangatrai with a single prompt in OpenAI GPT-6.3 Astra. Explore Koharu Village in 3D directly in the browser.",
    world_url: "https://koharu-village.pages.dev",
    builder_handle: "paarangatrai",
    source_repo_url: "https://x.com/paarangatrai/status/2131505196941680846",
    tags: ["3d", "village", "astra-6.3", "openai", "one-shot"],
  },
  {
    slug: "starfall-astra",
    title: "Starfall",
    tagline: "Open-source 3D game one-shotted with OpenAI GPT-6.3 Astra on Patch.",
    description: "Created by @rehan_shei using OpenAI GPT-6.3 Astra. Open-source 3D browser game hosted on patch.gg.",
    world_url: "https://patch.gg/rehan/starfall",
    builder_handle: "rehan_shei",
    source_repo_url: "https://x.com/rehan_shei/status/2131525096200437919",
    tags: ["3d", "open-source", "astra-6.3", "openai", "one-shot"],
  },
  {
    slug: "jozi-rush",
    title: "Jozi Rush",
    tagline: "South African Joburg taxi driving game built with OpenAI GPT-6.3 Astra.",
    description: "Created by @thami_tsa using OpenAI GPT-6.3 Astra. Dodge traffic and red robots in Johannesburg before your passengers hop out.",
    world_url: "https://jozi-rush-by-thami.thami.chatgpt.site",
    builder_handle: "thami_tsa",
    source_repo_url: "https://x.com/thami_tsa/status/2131589720597807214",
    tags: ["3d", "driving", "taxi", "astra-6.3", "openai"],
  },
  {
    slug: "keyboard-skies",
    title: "Keyboard Skies",
    tagline: "High-speed keyboard escape game built with OpenAI Astra 6.3 and fal.",
    description: "Created by @kevin_t_ngo using OpenAI Astra 6.3 and fal. The more you run, the faster you go. Open-source on GitHub Pages.",
    world_url: "https://kevintngo.github.io/keyboard-skies/",
    builder_handle: "kevin_t_ngo",
    source_repo_url: "https://x.com/kevin_t_ngo/status/2131588668800565550",
    tags: ["3d", "runner", "escape", "astra-6.3", "openai", "open-source"],
  },
];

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

async function resolveTco(url) {
  try {
    const res = await fetch(url, { redirect: "follow" });
    return res.url;
  } catch {
    return url;
  }
}

async function main() {
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  const blumsonUrl = await resolveTco("https://t.co/sCpuoLRiQq");
  console.log("Resolved @Andrew_Blumson URL:", blumsonUrl);

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "astra63-cdp-"));
  const port = 9292;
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
  const sqlLines = [];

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

    for (const d of DEMOS) {
      console.log(`\n--- Capturing ${d.slug} (${d.world_url}) ---`);
      const worldDir = path.join(WORLDS_PUBLIC, d.slug);
      const shotsDir = path.join(worldDir, "shots");
      const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), `frames-${d.slug}-`));
      fs.mkdirSync(shotsDir, { recursive: true });

      try {
        await send("Page.navigate", { url: d.world_url });
        await sleep(5000);

        await send("Runtime.evaluate", {
          expression: `(() => {
            const btns = Array.from(document.querySelectorAll("button, a, [role='button']"));
            const b = btns.find(x => /play|start|enter|launch|begin|drive|run/i.test((x.textContent || "").trim()));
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
            await sleep(450);
            await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
            await send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
            await sleep(200);
            await send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
            await sleep(500);
          }
          const { data } = await send("Page.captureScreenshot", { format: "png" });
          const tmpPng = path.join(frameDir, `shot-${i}.png`);
          fs.writeFileSync(tmpPng, Buffer.from(data, "base64"));
          pngToWebp1280(tmpPng, path.join(shotsDir, shotFiles[i]));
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
          if (f === 8) await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
          if (f === 32) await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
          const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 84 });
          fs.writeFileSync(path.join(frameDir, `f_${String(f).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
          await sleep(55);
        }

        const outMp4 = path.join(CLIPS_DIR, `${d.slug}.mp4`);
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
        console.log(`[OK] ${d.slug}: 4 shots + ${Math.round(fs.statSync(outMp4).size / 1024)} KB clip`);

        const esc = (s) => String(s).replace(/'/g, "''");
        sqlLines.push(
          `INSERT OR REPLACE INTO worlds (` +
            `id, slug, title, tagline, description, world_url, manifest_url, engine, ` +
            `world_bytes, initial_download_bytes, streams_more_content, streaming_note, ` +
            `builder_handle, ai_company, model_name, thinking_level, release_version, ` +
            `source_repo_url, license_spdx, controls_hint, tags_json, ` +
            `preview_url, preview_b64, preview_mime, preview_bytes, preview_clip_url, video_url, ` +
            `is_genesis, is_curated, votes_count, status, created_at, updated_at` +
            `) VALUES (` +
            `'w_${d.slug}', '${d.slug}', '${esc(d.title)}', '${esc(d.tagline)}', '${esc(d.description)}', '${esc(d.world_url)}', '${HOST_ORIGIN}/${d.slug}/world.json', 'three.js', ` +
            `250000, 250000, 1, 'External hosted demo', ` +
            `'${esc(d.builder_handle)}', 'OpenAI', 'Astra 6.3', 'High', '2026-12-11', ` +
            `'${esc(d.source_repo_url)}', 'All Rights Reserved (Linked)', 'WASD / Mouse / Space', '${esc(JSON.stringify(d.tags))}', ` +
            `'${HOST_ORIGIN}/${d.slug}/shots/hero.webp', '${thumbB64}', 'image/webp', ${thumbBytes}, '${HOST_ORIGIN}/clips/${d.slug}.mp4', '', ` +
            `0, 1, 5, 'online', datetime('now'), datetime('now'));`
        );
      } catch (err) {
        console.error(`[ERR] ${d.slug}:`, err.message);
      } finally {
        try { fs.rmSync(frameDir, { recursive: true, force: true }); } catch {}
      }
    }

    fs.writeFileSync(OUT_SQL, sqlLines.join("\n") + "\n", "utf8");
    console.log("\nWrote SQL:", OUT_SQL);
  } finally {
    try { if (ws) ws.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

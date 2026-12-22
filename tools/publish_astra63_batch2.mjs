/**
 * Captures 4 real 1280x720 WebP gameplay screenshots + 4s H.264 MP4 hover clips for
 * 4 new GPT-6.3 Astra 3D games and generates SQL for skybench-db.
 * Public Identity: @advancedsuperintelligence | License: 0BSD
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WORLDS_PUBLIC = "C:\\Users\\harle\\skybench\\worlds-host\\public";
const CLIPS_DIR = path.join(WORLDS_PUBLIC, "clips");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";
const OUT_SQL = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\astra63_batch2.sql";
const PREVIEW_CHECK_DIR = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\gameplay_checks";

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

const GAMES = [
  {
    id: "w_blackrain_last_district",
    slug: "blackrain-last-district",
    title: "Blackrain: Last District",
    tagline: "Cyberpunk rain-soaked 3D action world built with OpenAI GPT-6.3 Astra by @TokenGremlin.",
    description: "Created by @TokenGremlin using OpenAI GPT-6.3 Astra (6,800+ likes on X). Explore and fight through a neon rain-slicked 3D cyberpunk district right in the browser.",
    world_url: "https://blackrain-last-district-7gz.tokengremlin.chatgpt.site/",
    builder_handle: "TokenGremlin",
    controls_hint: "WASD to move, mouse to aim/look, click to interact",
    tags_json: '["3d","cyberpunk","action","rain","astra-6.3","openai","spotlight"]',
    host_note: "Hosted on tokengremlin.chatgpt.site",
    votes: 18,
  },
  {
    id: "w_sudestada",
    slug: "sudestada",
    title: "Sudestada",
    tagline: "First-person 3D shooter set in stormy Buenos Aires, built with OpenAI GPT-6.3 Astra by @maxifirtman.",
    description: "Created by Maximiliano Firtman (@maxifirtman) using OpenAI GPT-6.3 Astra. Playable 3D first-person shooter set in atmospheric Buenos Aires streets.",
    world_url: "https://sudestada.firt.chatgpt.site/",
    builder_handle: "maxifirtman",
    controls_hint: "WASD to move, mouse to aim and shoot, Space to jump",
    tags_json: '["3d","fps","shooter","buenos-aires","astra-6.3","openai","spotlight"]',
    host_note: "Hosted on firt.chatgpt.site",
    votes: 16,
  },
  {
    id: "w_astraboy_sky_circuit",
    slug: "astraboy-sky-circuit",
    title: "AstraBoy Sky Circuit",
    tagline: "High-speed 3D aerial sky-circuit racer built with OpenAI GPT-6.3 Astra by @fal.",
    description: "Created by @fal using OpenAI GPT-6.3 Astra. Race through a floating 3D sky circuit with stylized aerial geometry and responsive controls.",
    world_url: "https://astraboy-sky-circuit.vercel.app/",
    builder_handle: "fal",
    controls_hint: "WASD / Arrow keys to steer and boost",
    tags_json: '["3d","racing","flight","sky","astra-6.3","openai","spotlight"]',
    host_note: "Hosted on vercel.app",
    votes: 15,
  },
  {
    id: "w_sunbreak_skate_bay",
    slug: "sunbreak-skate-bay",
    title: "Sunbreak Skate Bay",
    tagline: "Coastal 3D skateboarding sandbox built with OpenAI GPT-6.3 Astra by @meow2149.",
    description: "Created by @meow2149 using OpenAI GPT-6.3 Astra. Carve, grind, and pull tricks across a sunlit 3D coastal skatepark.",
    world_url: "https://sunbreak-skate-bay.toastydish.chatgpt.site/",
    builder_handle: "meow2149",
    controls_hint: "WASD / Arrow keys to skate, Space to ollie and trick",
    tags_json: '["3d","skateboarding","sports","coastal","astra-6.3","openai","spotlight"]',
    host_note: "Hosted on toastydish.chatgpt.site",
    votes: 15,
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const escSql = (s) => String(s).replace(/'/g, "''");

function pngToWebp1280(inPath, webpPath) {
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

async function captureGame(game, port) {
  const shotsDir = path.join(WORLDS_PUBLIC, game.slug, "shots");
  fs.mkdirSync(shotsDir, { recursive: true });
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  fs.mkdirSync(PREVIEW_CHECK_DIR, { recursive: true });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `sb-${game.slug}-`));
  const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), `sb-frames-${game.slug}-`));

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
    if (!target) throw new Error(`Chrome CDP failed for ${game.slug}`);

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

    console.log(`>>> Navigating ${game.slug}: ${game.world_url}`);
    await send("Page.navigate", { url: game.world_url });
    await sleep(5500);

    // Click Start / Play / Begin / Enter / Skate / Race / Deploy button to enter real gameplay
    for (let attempt = 0; attempt < 2; attempt++) {
      await send("Runtime.evaluate", {
        expression: `(() => {
          const btns = Array.from(document.querySelectorAll("button, a, [role='button'], div"));
          const match = btns.find(x => {
            const r = x.getBoundingClientRect();
            if (r.width < 40 || r.height < 18 || r.width > 600) return false;
            const t = (x.textContent || "").trim();
            return /^(play|start|enter|begin|launch|race|skate|drop in|deploy|jugar|iniciar|empezar|new game|free skate|solo|continue|go)/i.test(t) ||
                   /play now|start game|start run|drop in|enter district|start race|click to play|press to start/i.test(t);
          });
          if (match) { match.click(); return (match.textContent || "").trim().slice(0, 40); }
          return "none";
        })()`,
      });
      await sleep(1600);
    }

    // Click center canvas + send Space/Enter in case game listens on canvas click or key
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 640, y: 360, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 640, y: 360, button: "left", clickCount: 1 });
    await sleep(600);
    await send("Input.dispatchKeyEvent", { type: "keyDown", code: "Enter", key: "Enter" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "Enter", key: "Enter" });
    await sleep(1400);

    // Record 56 frames of active gameplay movement (W only, no ArrowUp so FPS cameras stay level!)
    const FRAMES = 56;
    for (let f = 0; f < FRAMES; f++) {
      if (f === 2) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
      }
      if (f === 12) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyF", key: "f" });
        await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 640, y: 360, button: "left", clickCount: 1 });
      }
      if (f === 18) {
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyF", key: "f" });
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 640, y: 360, button: "left", clickCount: 1 });
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyD", key: "d" });
      }
      if (f === 30) {
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyD", key: "d" });
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyA", key: "a" });
      }
      if (f === 44) {
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyA", key: "a" });
      }
      if (f === 52) {
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" });
      }
      const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
      fs.writeFileSync(path.join(frameDir, `f_${String(f).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
      await sleep(55);
    }

    // Pick 4 active mid-gameplay frames for hero.webp, play-1, play-2, play-3
    const picks = [
      ["hero.webp", "f_0016.jpg"],
      ["play-1.webp", "f_0028.jpg"],
      ["play-2.webp", "f_0040.jpg"],
      ["play-3.webp", "f_0050.jpg"],
    ];
    for (const [outName, srcFrame] of picks) {
      pngToWebp1280(path.join(frameDir, srcFrame), path.join(shotsDir, outName));
    }

    // Save preview check JPG so we can visually inspect the exact hero poster
    const heroSrc = path.join(frameDir, "f_0016.jpg");
    fs.copyFileSync(heroSrc, path.join(PREVIEW_CHECK_DIR, `${game.slug}.jpg`));

    const thumbPath = path.join(frameDir, "thumb.webp");
    imgToThumb640(heroSrc, thumbPath);
    const thumbBuf = fs.readFileSync(thumbPath);
    const thumbB64 = thumbBuf.toString("base64");
    const thumbBytes = thumbBuf.length;

    const outMp4 = path.join(CLIPS_DIR, `${game.slug}.mp4`);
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
    const clipKb = Math.round(fs.statSync(outMp4).size / 1024);
    console.log(`[OK] ${game.slug}: 4 gameplay shots + ${clipKb} KB clip + ${Math.round(thumbBytes / 1024)} KB thumb`);

    const contentHash = `${game.slug}_v1`;
    return (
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
      `'${game.world_url}', '${HOST_ORIGIN}/${game.slug}/world.json', 'three.js', ` +
      `250000, 250000, 1, '${escSql(game.host_note)}', ` +
      `'${escSql(game.builder_handle)}', 'OpenAI', 'Astra 6.3', 'High', '2026-12-11', ` +
      `'${game.world_url}', 'All Rights Reserved (Linked)', '${escSql(game.controls_hint)}', ` +
      `'${game.tags_json}', '${contentHash}', ` +
      `'${HOST_ORIGIN}/${game.slug}/shots/hero.webp', '${thumbB64}', 'image/webp', ${thumbBytes}, ` +
      `'${HOST_ORIGIN}/clips/${game.slug}.mp4', '', ` +
      `0, 1, ${game.votes}, 1800, 'online', datetime('now'), datetime('now'));\n`
    );
  } finally {
    try { if (ws) ws.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { fs.rmSync(frameDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  let allSql = "";
  for (let i = 0; i < GAMES.length; i++) {
    allSql += await captureGame(GAMES[i], 9310 + i);
  }
  fs.writeFileSync(OUT_SQL, allSql, "utf8");
  console.log("ALL 4 CAPTURED! SQL written to:", OUT_SQL);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

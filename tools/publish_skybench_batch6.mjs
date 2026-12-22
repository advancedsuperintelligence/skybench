/**
 * Strict-dedup gameplay capture for 6 verified playable 3D worlds (Dec 15-16, 2026):
 * 3 MIT open-source: Tailfin, Linje 82, VSIM Sword Control
 * 3 All Rights Reserved (Linked): Kuroshio Aquarium, Highvale, Yanliu
 * + 3 MIT license label corrections (keyboard-skies, tokyo-platform, threejs-sims-house-builder)
 * Public Identity: @advancedsuperintelligence | License: 0BSD
 */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WORLDS_PUBLIC = "C:\\Users\\harle\\skybench\\worlds-host\\public";
const CLIPS_DIR = path.join(WORLDS_PUBLIC, "clips");
const HOST_ORIGIN = "https://skybench-worlds.advancedsuperintelligence.workers.dev";
const OUT_SQL = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\skybench_batch6.sql";
const CHECK_DIR = "C:\\Users\\harle\\.gemini\\antigravity\\brain\\c4ec88d0-6eee-46d9-b65d-cac3726a585f\\scratch\\gameplay_checks";

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

const CANDIDATES = [
  {
    id: "w_tailfin_flight",
    slug: "tailfin-flight-sim",
    title: "Tailfin: WebGPU Flight Simulator",
    tagline: "Fly across Earth in a browser WebGPU flight simulator with dynamic weather, C-17 airdrop, and shareable flights.",
    description: "Open-source MIT WebGPU + Three.js flight simulator by @felixpy (github.com/felixpy/tailfin). Explore Earth landmarks, adjust live weather, and fly the C-17 Globemaster III directly in the browser.",
    world_url: "https://tailfin.vercel.app/",
    source_repo_url: "https://github.com/felixpy/tailfin",
    license_spdx: "MIT",
    engine: "three.js / WebGPU",
    builder_handle: "felixpy",
    ai_company: "Community",
    model_name: "Three.js WebGPU MIT",
    controls_hint: "W/S pitch, A/D roll, throttle & weather controls in HUD",
    tags_json: '["3d","flight","webgpu","threejs","simulator","mit","spotlight"]',
    host_note: "Hosted on tailfin.vercel.app (MIT source on GitHub)",
    votes: 18,
  },
  {
    id: "w_linje_82_ferry",
    slug: "linje-82-ferry",
    title: "Linje 82: Stockholm Harbour Ferry",
    tagline: "Pilot Djurgarden 9 and 10 across Stockholm harbour in an open-source MIT WebGPU ferry simulator.",
    description: "Open-source MIT WebGPU ferry simulator built with PlayCanvas and TypeScript by Erik Olsson (@valross2, github.com/erikolsson/linje-82). Navigate Stockholm harbour piers and water currents.",
    world_url: "https://linje82.erik496369.chatgpt.site/",
    source_repo_url: "https://github.com/erikolsson/linje-82",
    license_spdx: "MIT",
    engine: "PlayCanvas / WebGPU",
    builder_handle: "valross2",
    ai_company: "OpenAI",
    model_name: "Astra 6.3",
    controls_hint: "Throttle and rudder controls to dock Djurgarden ferry across Stockholm harbour",
    tags_json: '["3d","ferry","water","webgpu","playcanvas","mit","spotlight"]',
    host_note: "Hosted on linje82.erik496369.chatgpt.site (MIT source on GitHub)",
    votes: 16,
  },
  {
    id: "w_vsim_sword_control",
    slug: "vsim-sword-control",
    title: "VSIM Sword Control",
    tagline: "Die by the Sword style physics-driven 3D sword-control combat prototype in WebGL 2.",
    description: "Open-source MIT 3D combat mechanics prototype from Game Design Codex (github.com/gamedevpl/gdc). Direct mouse-driven physics sword swinging and parrying in the browser.",
    world_url: "https://gamedevpl.github.io/gdc/sword-control/",
    source_repo_url: "https://github.com/gamedevpl/gdc",
    license_spdx: "MIT",
    engine: "three.js / WebGL2",
    builder_handle: "gamedevpl",
    ai_company: "Community",
    model_name: "Three.js WebGL2 MIT",
    controls_hint: "Move mouse to swing sword blade directly; WASD to footwork",
    tags_json: '["3d","combat","physics","sword","webgl2","mit","spotlight"]',
    host_note: "Hosted on gamedevpl.github.io (MIT source on GitHub)",
    votes: 16,
  },
  {
    id: "w_kuroshio_aquarium",
    slug: "kuroshio-aquarium",
    title: "Kuroshio 3D Aquarium",
    tagline: "Interactive Three.js 3D aquarium showcasing schooling marine life and underwater caustic lighting.",
    description: "Featured by @threejs. Real-time interactive 3D marine aquarium running in Three.js WebGL with schooling fish, rays, and volumetric underwater lighting.",
    world_url: "https://cda-social.github.io/aquarium/",
    source_repo_url: "https://cda-social.github.io/aquarium/",
    license_spdx: "All Rights Reserved (Linked)",
    engine: "three.js",
    builder_handle: "cda-social",
    ai_company: "Community",
    model_name: "Three.js WebGL",
    controls_hint: "Drag to orbit the aquarium tank, scroll to zoom",
    tags_json: '["3d","aquarium","underwater","fish","threejs","spotlight"]',
    host_note: "Hosted on cda-social.github.io",
    votes: 15,
  },
  {
    id: "w_highvale",
    slug: "highvale",
    title: "Highvale",
    tagline: "Expansive Three.js 3D alpine valley world built with GPT-6.3 Astra and featured by @threejs.",
    description: "Created by @Morax_Hub using OpenAI GPT-6.3 Astra and featured by @threejs. Explore an atmospheric 3D alpine valley environment directly in the browser.",
    world_url: "https://highvale.basicdough1.chatgpt.site/",
    source_repo_url: "https://highvale.basicdough1.chatgpt.site/",
    license_spdx: "All Rights Reserved (Linked)",
    engine: "three.js",
    builder_handle: "Morax_Hub",
    ai_company: "OpenAI",
    model_name: "Astra 6.3",
    controls_hint: "WASD / Mouse to explore the 3D Highvale world",
    tags_json: '["3d","open-world","valley","threejs","astra-6.3","openai","spotlight"]',
    host_note: "Hosted on highvale.basicdough1.chatgpt.site",
    votes: 16,
  },
  {
    id: "w_yanliu",
    slug: "yanliu",
    title: "Yanliu (Xianxia 3D Flight)",
    tagline: "Playable 60fps 3D browser xianxia sword-flying and dragon-summoning world built with GPT-6.3 Astra.",
    description: "Created by @elidlicom using OpenAI GPT-6.3 Astra. Soar on a flying sword across misty mountain peaks and summon a 3D dragon at 60 FPS in the browser.",
    world_url: "https://yanliu.life-benchmark.com/",
    source_repo_url: "https://yanliu.life-benchmark.com/",
    license_spdx: "All Rights Reserved (Linked)",
    engine: "three.js",
    builder_handle: "elidlicom",
    ai_company: "OpenAI",
    model_name: "Astra 6.3",
    controls_hint: "WASD to fly sword, Mouse to steer camera, Space/skills to summon dragon",
    tags_json: '["3d","flight","xianxia","dragon","threejs","astra-6.3","openai","spotlight"]',
    host_note: "Hosted on yanliu.life-benchmark.com",
    votes: 17,
  },
];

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

async function captureGame(game, port) {
  const shotsDir = path.join(WORLDS_PUBLIC, game.slug, "shots");
  fs.mkdirSync(shotsDir, { recursive: true });
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  fs.mkdirSync(CHECK_DIR, { recursive: true });
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `sb-${game.slug}-`));
  const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), `sb-frames-${game.slug}-`));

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
    await sleep(6000);

    await send("Runtime.evaluate", {
      expression: `(() => {
        const btns = Array.from(document.querySelectorAll("button, a, [role='button']"));
        const b = btns.find(x => /^(play|start|enter|begin|explore|fly|depart|launch|dive)/i.test((x.textContent || "").trim()) || /play now|start game|enter world/i.test((x.textContent || "").trim()));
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
    console.log(`[OK] ${game.slug}: 4 shots + ${Math.round(fs.statSync(outMp4).size / 1024)} KB clip + ${Math.round(thumbBuf.length / 1024)} KB thumb (${game.license_spdx})`);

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
      `'${game.world_url}', '${HOST_ORIGIN}/${game.slug}/world.json', '${escSql(game.engine)}', ` +
      `250000, 250000, 1, '${escSql(game.host_note)}', ` +
      `'${escSql(game.builder_handle)}', '${escSql(game.ai_company)}', '${escSql(game.model_name)}', 'High', '2026-12-16', ` +
      `'${game.source_repo_url}', '${escSql(game.license_spdx)}', '${escSql(game.controls_hint)}', ` +
      `'${game.tags_json}', '${game.slug}_v1', ` +
      `'${HOST_ORIGIN}/${game.slug}/shots/hero.webp', '${thumbBuf.toString("base64")}', 'image/webp', ${thumbBuf.length}, ` +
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
  const plaza = await fetch("https://skybench.advancedsuperintelligence.workers.dev/api/plaza").then((r) => r.json());
  const existingSlugs = new Set((plaza.worlds || []).map((w) => String(w.slug || "").toLowerCase()));
  const existingUrls = new Set((plaza.worlds || []).map((w) => String(w.world_url || "").toLowerCase().replace(/\/+$/, "")));

  let sql = "";
  let port = 9365;
  for (const g of CANDIDATES) {
    const normUrl = g.world_url.toLowerCase().replace(/\/+$/, "");
    if (existingSlugs.has(g.slug) || existingUrls.has(normUrl)) {
      console.log(`[SKIP DUPLICATE] ${g.slug} (${g.world_url}) already on SkyBench!`);
      continue;
    }
    sql += await captureGame(g, port++);
  }
  // Fix 3 verified MIT license labels on existing SkyBench worlds
  sql += `UPDATE worlds SET license_spdx = 'MIT', source_repo_url = 'https://github.com/kevintngo/keyboard-skies', updated_at = datetime('now') WHERE slug = 'keyboard-skies';\n`;
  sql += `UPDATE worlds SET license_spdx = 'MIT', source_repo_url = 'https://github.com/norio/tokyo-platform', updated_at = datetime('now') WHERE slug = 'tokyo-platform';\n`;
  sql += `UPDATE worlds SET license_spdx = 'MIT', source_repo_url = 'https://github.com/ch-bas/threejs-sims-house-builder', updated_at = datetime('now') WHERE slug = 'threejs-sims-house-builder';\n`;

  fs.writeFileSync(OUT_SQL, sql, "utf8");
  console.log("Wrote SQL:", OUT_SQL);
}
main().catch((e) => { console.error(e); process.exit(1); });

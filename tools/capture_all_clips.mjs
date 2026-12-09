/**
 * Batch captures real 4-second muted looping H.264 MP4 gameplay clips (640x360, faststart)
 * for all live SkyBench worlds into worlds-host/public/clips/<slug>.mp4.
 *
 * Usage:
 *   node tools/capture_all_clips.mjs [--force] [slug1 slug2 ...]
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CLIPS_DIR = "C:\\Users\\harle\\skybench\\worlds-host\\public\\clips";
fs.mkdirSync(CLIPS_DIR, { recursive: true });

const args = process.argv.slice(2);
const force = args.includes("--force");
const filterSlugs = new Set(args.filter((a) => !a.startsWith("--")));

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Per-world start actions & motion hints so every clip shows real live gameplay (zero loading screens)
const WORLD_HOOKS = {
  "abyssal-garden": {
    waitForJs: `(() => {
      const b = Array.from(document.querySelectorAll("button")).find(x => {
        const s = getComputedStyle(x);
        const r = x.getBoundingClientRect();
        return s.display !== "none" && s.visibility !== "hidden" && parseFloat(s.opacity) > 0.2 && r.width > 20 && r.height > 15;
      });
      return !!b;
    })()`,
    maxWaitMs: 30000,
    startJs: `Array.from(document.querySelectorAll("button")).find(x => {
      const s = getComputedStyle(x);
      return s.display !== "none" && s.visibility !== "hidden" && parseFloat(s.opacity) > 0.2;
    })?.click()`,
    afterStartMs: 3500,
    motion: "orbit",
  },
  "the-golden-line": {
    waitMs: 9500,
    startJs: `Array.from(document.querySelectorAll("button")).find(b => /start|play|begin|ride/i.test(b.textContent || ""))?.click()`,
    afterStartMs: 2500,
    motion: "none",
  },
  "sunforge-skybound": {
    waitMs: 3500,
    startJs: `document.getElementById("startBtn")?.click()`,
    afterStartMs: 1400,
    motion: "wasd",
  },
  "sunforge-skybound-haiku": {
    waitMs: 3500,
    startJs: `document.getElementById("startBtn")?.click()`,
    afterStartMs: 1400,
    motion: "wasd",
  },
  "every-fruit-is-a-world": {
    waitMs: 11000,
    clickCenter: true,
    startJs: `document.querySelector("button#play, button[aria-label='play'], button")?.click()`,
    afterStartMs: 4000,
    motion: "none",
  },
  "the-pilot": {
    waitMs: 15000,
    clickCenter: true,
    startJs: `document.querySelector("button#play, button[aria-label='play'], button")?.click()`,
    afterStartMs: 4500,
    motion: "none",
  },
  "velocity-loop-openai": {
    waitMs: 5000,
    startJs: `Array.from(document.querySelectorAll("button")).find(b => /play|race|start|drive/i.test(b.textContent || ""))?.click()`,
    afterStartMs: 1500,
    motion: "wasd",
  },
  "void-explorer-openai": {
    waitMs: 5000,
    startJs: `Array.from(document.querySelectorAll("button")).find(b => /play|start|explore|launch/i.test(b.textContent || ""))?.click()`,
    afterStartMs: 1500,
    motion: "wasd",
  },
  "escapement-openai": {
    waitMs: 5000,
    startJs: `Array.from(document.querySelectorAll("button")).find(b => /start|play|wind/i.test(b.textContent || ""))?.click()`,
    afterStartMs: 1200,
    motion: "orbit",
  },
  "horizon-drive": {
    viewport: { width: 1280, height: 720 },
    waitForJs: `!!document.querySelector("button.ms-start")`,
    maxWaitMs: 20000,
    startJs: `(() => {
      document.querySelector("button.ms-card")?.click();
      setTimeout(() => document.querySelector("button.ms-start")?.click(), 250);
    })()`,
    afterStartWaitForJs: `(() => {
      const startBtn = document.querySelector("button.ms-start");
      const startVis = startBtn && getComputedStyle(startBtn).display !== "none" && parseFloat(getComputedStyle(startBtn).opacity) > 0.1 && startBtn.getBoundingClientRect().width > 0;
      const boot = document.getElementById("boot");
      const bootVis = boot && getComputedStyle(boot).display !== "none" && parseFloat(getComputedStyle(boot).opacity) > 0.1;
      return !startVis && !bootVis;
    })()`,
    afterStartMaxWaitMs: 20000,
    afterStartMs: 4200,
    motion: "drive",
  },
  "aether-glider": {
    waitMs: 3200,
    startJs: `Array.from(document.querySelectorAll("button")).find(b => /fly|start|play/i.test(b.textContent || ""))?.click()`,
    afterStartMs: 1000,
    motion: "glide",
  },
  "orbital-forge": {
    waitMs: 3200,
    afterStartMs: 800,
    motion: "orbit",
  },
  "neon-synth-isle": {
    waitMs: 3200,
    clickCenter: true,
    afterStartMs: 800,
    motion: "orbit",
  },
  "sky-pinball": {
    waitMs: 3200,
    startJs: `Array.from(document.querySelectorAll("button")).find(b => /launch|play|start/i.test(b.textContent || ""))?.click()`,
    afterStartMs: 800,
    motion: "pinball",
  },
  "substrata-aegis": {
    waitMs: 3500,
    startJs: `(() => {
      Array.from(document.querySelectorAll("button")).find(b => /start command/i.test(b.textContent || ""))?.click();
      window.__SUBSTRATA__?.sim?.setSpeed?.(2);
    })()`,
    afterStartMs: 1200,
    motion: "orbit",
  },
  "voidrush-opus": {
    waitMs: 3000,
    startJs: `document.getElementById("playBtn")?.click()`,
    afterStartMs: 1200,
    motion: "wasd",
  },
  "void-dept-sol61": {
    waitMs: 3000,
    startJs: `document.getElementById("startButton")?.click()`,
    afterStartMs: 1200,
    motion: "wasd",
  },
  "aetherfall-ember": {
    waitMs: 3000,
    startJs: `document.getElementById("playBtn")?.click()`,
    afterStartMs: 1200,
    motion: "wasd",
  },
  "emberwake-opus": {
    waitMs: 3000,
    startJs: `document.getElementById("newBtn")?.click()`,
    afterStartMs: 1400,
    motion: "wasd",
  },
  "lumen-spark": {
    waitMs: 3000,
    startJs: `document.getElementById("playBtn")?.click()`,
    afterStartMs: 1400,
    motion: "wasd",
  },
  "tideforge-the-sundered-reaches": {
    waitMs: 4500,
    startJs: `Array.from(document.querySelectorAll("button")).find(b => /play|start|enter|begin/i.test(b.textContent || ""))?.click()`,
    afterStartMs: 1500,
    motion: "orbit",
  },
};

const plaza = await fetch("https://skybench.advancedsuperintelligence.workers.dev/api/plaza").then((r) => r.json());
const worlds = plaza.worlds.filter((w) => w.playable && (filterSlugs.size === 0 || filterSlugs.has(w.slug)));

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "skybench-clips-"));
const port = 9281;
const chrome = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    "--headless=new",
    "--window-size=640,360",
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

let target = null;
for (let i = 0; i < 40 && !target; i++) {
  try {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
    target = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  } catch {}
  await sleep(250);
}
if (!target) throw new Error("Chrome CDP did not start");

const ws = new WebSocket(target.webSocketDebuggerUrl);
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
await send("Emulation.setDeviceMetricsOverride", { width: 640, height: 360, deviceScaleFactor: 1, mobile: false });

const FRAMES = 56; // ~3.5 to 4.0 seconds at 15 fps -> crisp, small (~250-500 KB)

for (const w of worlds) {
  const outMp4 = path.join(CLIPS_DIR, `${w.slug}.mp4`);
  if (!force && fs.existsSync(outMp4) && fs.statSync(outMp4).size > 20_000) {
    console.log(`[skip] ${w.slug}.mp4 (${fs.statSync(outMp4).size} B)`);
    continue;
  }

  const hook = WORLD_HOOKS[w.slug] || { waitMs: 4000, afterStartMs: 1200, motion: "orbit" };
  const frameDir = path.join(userDataDir, w.slug);
  fs.mkdirSync(frameDir, { recursive: true });

  try {
    const vp = hook.viewport || { width: 640, height: 360 };
    await send("Emulation.setDeviceMetricsOverride", { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: w.world_url });
    if (hook.waitForJs) {
      const deadline = Date.now() + (hook.maxWaitMs || 25000);
      while (Date.now() < deadline) {
        const res = await send("Runtime.evaluate", { expression: hook.waitForJs, returnByValue: true });
        if (res.result?.value) break;
        await sleep(500);
      }
      await sleep(500);
    } else {
      await sleep(hook.waitMs || 4000);
    }

    if (hook.clickCenter) {
      await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 320, y: 180, clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 320, y: 180, clickCount: 1 });
    }
    if (hook.startJs) {
      await send("Runtime.evaluate", { expression: `(() => { try { ${hook.startJs}; } catch(e) {} })()` });
    }
    if (hook.afterStartWaitForJs) {
      await sleep(700);
      const deadline = Date.now() + (hook.afterStartMaxWaitMs || 20000);
      while (Date.now() < deadline) {
        const res = await send("Runtime.evaluate", { expression: hook.afterStartWaitForJs, returnByValue: true });
        if (res.result?.value) break;
        await sleep(500);
      }
    }
    await sleep(hook.afterStartMs || 1200);

    // Start gentle gameplay input during capture
    if (hook.motion === "wasd" || hook.motion === "drive") {
      await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyW", key: "w" });
      if (hook.motion === "drive") {
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "ArrowUp", key: "ArrowUp" });
        // Accelerate up to speed past the start line before frame 0
        await sleep(1600);
      }
    } else if (hook.motion === "pinball") {
      await send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
      await sleep(350);
      await send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " });
    }

    for (let f = 0; f < FRAMES; f++) {
      if (hook.motion === "orbit" && f === 5) {
        await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 320, y: 180, clickCount: 1 });
      }
      if (hook.motion === "orbit" && f > 5 && f < 46) {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, x: 320 + (f - 5) * 3, y: 180 });
      }
      if (hook.motion === "orbit" && f === 46) {
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 440, y: 180, clickCount: 1 });
      }
      if (hook.motion === "wasd" && f === 24) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyD", key: "d" });
      }
      if (hook.motion === "wasd" && f === 42) {
        await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyD", key: "d" });
        await send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " " });
      }
      if (hook.motion === "glide") {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 320 + Math.sin(f * 0.16) * 140, y: 180 + Math.cos(f * 0.12) * 55 });
      }

      const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
      fs.writeFileSync(path.join(frameDir, `f_${String(f).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
      await sleep(55);
    }

    // Release any held keys
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyW", key: "w" }).catch(() => {});
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "ArrowUp", key: "ArrowUp" }).catch(() => {});
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyA", key: "a" }).catch(() => {});
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyD", key: "d" }).catch(() => {});
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " " }).catch(() => {});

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
    console.log(`[ok] ${w.slug}.mp4 (${Math.round(fs.statSync(outMp4).size / 1024)} KB)`);
  } catch (err) {
    console.error(`[err] ${w.slug}: ${err.message}`);
  } finally {
    try { fs.rmSync(frameDir, { recursive: true, force: true }); } catch {}
  }
}

ws.close();
chrome.kill();
try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
console.log("ALL CLIPS FINISHED.");

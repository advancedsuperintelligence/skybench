/**
 * Captures 4 genuine 1280x720 WebP screenshots from @RezAIT00's "The Pilot" (Sonnet 5.6 next)
 * into worlds-host/public/spotlights/the-pilot/shots/.
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEMO_URL = "https://rezait00.github.io/agent-demos/prompts/the-pilot/generations/sonnet-5.6-next-new-checkpoint/the-pilot.html";
const SHOTS_DIR = "C:\\Users\\harle\\skybench\\worlds-host\\public\\spotlights\\the-pilot\\shots";
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const CHROME_PATH = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "pilot-cdp-"));
const port = 9277;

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

let target = null;
for (let i = 0; i < 40 && !target; i++) {
  try {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
    target = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  } catch {}
  await sleep(250);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data.toString());
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

await send("Page.navigate", { url: DEMO_URL });

// Poll until the circular #play button is actually rendered & clickable (after procedural scene build finishes)
for (let i = 0; i < 40; i++) {
  const res = await send("Runtime.evaluate", {
    expression: `(() => {
      const b = document.querySelector("button#play, button[aria-label='play']");
      if (!b) return false;
      const st = getComputedStyle(b);
      return st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity || 1) > 0.5;
    })()`,
  });
  if (res.result?.value === true) break;
  await sleep(500);
}
await sleep(800);

// Click Play button (#play) via real mouse click at center of viewport
await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, x: 640, y: 360, clickCount: 1 });
await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, x: 640, y: 360, clickCount: 1 });
await send("Runtime.evaluate", {
  expression: `(() => {
    const b = document.querySelector("button#play, button[aria-label='play']");
    if (b) b.click();
  })()`,
});

const pyWebp = `
import sys, os
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
for q in (88, 82, 76, 70, 62):
    im.save(sys.argv[2], "WEBP", quality=q, method=6)
    if os.path.getsize(sys.argv[2]) <= 360 * 1024:
        break
print(os.path.getsize(sys.argv[2]))
`;

const timings = [
  { file: "hero.webp", wait: 4000 },
  { file: "play-1.webp", wait: 6000 },
  { file: "play-2.webp", wait: 7000 },
  { file: "play-3.webp", wait: 7000 },
];

for (const t of timings) {
  await sleep(t.wait);
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  const tmp = path.join(userDataDir, t.file + ".png");
  fs.writeFileSync(tmp, Buffer.from(data, "base64"));
  const out = path.join(SHOTS_DIR, t.file);
  const bytes = execFileSync("python", ["-c", pyWebp, tmp, out], { encoding: "utf8" }).trim();
  console.log(`${t.file}: ${bytes} bytes`);
}

ws.close();
chrome.kill();
try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}

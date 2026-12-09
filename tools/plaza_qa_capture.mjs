// Plaza visual QA: captures Light + Dark mode PNGs of the live SkyBench plaza and reports console errors.
// Usage: node tools/plaza_qa_capture.mjs <outDir> [url]
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const outDir = process.argv[2] || ".";
const url = process.argv[3] || "https://skybench.advancedsuperintelligence.workers.dev/";
const CHROME = [
  process.env.SKYBENCH_CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => p && fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "plaza-qa-"));
const port = 9251;
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, "--headless=new",
  "--window-size=1440,900", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl",
  "--ignore-gpu-blocklist", "--no-first-run", "about:blank",
], { stdio: "ignore" });

let target = null;
for (let i = 0; i < 40 && !target; i++) {
  try {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
    target = list.find((t) => t.type === "page");
  } catch {}
  await sleep(250);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data.toString());
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value || a.description).join(" "));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

async function shoot(theme, name, yawDeg) {
  await send("Page.navigate", { url: `${url}?qa=${Date.now()}` });
  await sleep(1200);
  await send("Runtime.evaluate", { expression: `localStorage.setItem('skybench_theme','${theme}'); location.reload();` });
  await sleep(9000);
  if (yawDeg != null) {
    await send("Runtime.evaluate", { expression: `document.querySelector('[data-dir-deg="${yawDeg}"]')?.click()` });
    await sleep(2500);
  }
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(outDir, name), Buffer.from(data, "base64"));
  console.log("saved", name);
}

fs.mkdirSync(outDir, { recursive: true });
await shoot("light", "plaza_light_N.png", 0);
await shoot("dark", "plaza_dark_N.png", 0);
await shoot("light", "plaza_light_S.png", 180);
console.log("console errors:", errors.length ? errors : "none");
ws.close();
chrome.kill();

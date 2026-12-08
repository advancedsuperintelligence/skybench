import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildModelLeaderboard, layoutSkyWorlds, OFFLINE_RING_NUM } from "../src/store";
import type { WorldRow } from "../src/types";
import {
  checkFrameHeaders,
  detectImageMime,
  inspectHtmlPayload,
  isPublicHttpsUrl,
  validateManifestFields,
  validateVideoUrl,
} from "../src/validator";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function run() {
  // 1. SSRF & URL checks
  assert.equal(isPublicHttpsUrl("https://example.pages.dev/index.html").ok, true);
  assert.equal(isPublicHttpsUrl("http://example.pages.dev/index.html").ok, false);
  assert.equal(isPublicHttpsUrl("https://127.0.0.1/index.html").ok, false);
  assert.equal(isPublicHttpsUrl("https://localhost:8787/index.html").ok, false);
  assert.equal(isPublicHttpsUrl("https://192.168.1.5/index.html").ok, false);
  assert.equal(isPublicHttpsUrl("https://10.0.0.1/index.html").ok, false);

  // 2. Video URL allowlist
  assert.equal(validateVideoUrl("").ok, true);
  assert.equal(validateVideoUrl("https://youtu.be/dQw4w9WgXcQ").ok, true);
  assert.equal(validateVideoUrl("https://cdn.example.com/demo.mp4").ok, true);
  assert.equal(validateVideoUrl("https://evil.example.com/redirect").ok, false);

  // 3. Manifest validation & em-dash block
  const goodM = validateManifestFields({
    title: "Aether Glider",
    tagline: "Fly a silver delta glider through sunset canyon rings.",
    world_url: "https://skybench-worlds.advancedsuperintelligence.workers.dev/aether-glider/index.html",
    preview_url: "https://skybench-worlds.advancedsuperintelligence.workers.dev/aether-glider/preview.webp",
    builder_handle: "advancedsuperintelligence",
    ai_company: "Google",
    model_name: "Gemini 3.1 Pro",
    thinking_level: "High",
    release_version: "2026-12",
  });
  assert.equal(goodM.ok, true);

  const badEmDash = validateManifestFields({
    title: "Broken \u2014 Title",
    tagline: "This tagline has an em dash.",
    world_url: "https://example.com/a",
    preview_url: "https://example.com/p.webp",
    builder_handle: "test",
    ai_company: "Google",
    model_name: "Gemini",
    thinking_level: "High",
    release_version: "1.0",
  });
  assert.equal(badEmDash.ok, false);

  // 4. HTML byte cap, PURE 64KB tier, CDN allowlist, frame-busting check
  const pureHtml = `<!DOCTYPE html><html><body><canvas id="c"></canvas><script>${"x".repeat(600)};requestAnimationFrame(()=>{});</script></body></html>`;
  const pureRes = inspectHtmlPayload(pureHtml);
  assert.equal(pureRes.ok, true);
  assert.equal(pureRes.is_pure_64kb, true);
  assert.equal(pureRes.uses_external_cdn, false);

  const cdnHtml = `<!DOCTYPE html><html><body><canvas id="c"></canvas><script type="module">import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";${" ".repeat(450)}requestAnimationFrame(()=>{});</script></body></html>`;
  const cdnRes = inspectHtmlPayload(cdnHtml);
  assert.equal(cdnRes.ok, true);
  assert.equal(cdnRes.is_pure_64kb, false);
  assert.equal(cdnRes.uses_external_cdn, true);

  const badCdnHtml = `<!DOCTYPE html><html><body><canvas></canvas><script src="https://evil.cdn.com/huge.js"></script>${" ".repeat(450)}</body></html>`;
  assert.equal(inspectHtmlPayload(badCdnHtml).ok, false);

  const bloatedHtml = `<!DOCTYPE html><html><body><canvas></canvas>${"a".repeat(135_000)}</body></html>`;
  assert.equal(inspectHtmlPayload(bloatedHtml).ok, false);

  // 5. Frame headers check
  assert.equal(checkFrameHeaders(new Headers({ "X-Frame-Options": "DENY" })).length, 1);
  assert.equal(checkFrameHeaders(new Headers({ "Content-Security-Policy": "frame-ancestors 'none'" })).length, 1);
  assert.equal(checkFrameHeaders(new Headers({ "Content-Security-Policy": "frame-ancestors *" })).length, 0);

  // 6. WebP magic bytes check
  const fakeWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  assert.equal(detectImageMime(fakeWebp), "image/webp");
  assert.equal(detectImageMime(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), null);

  // 7. Radial N/E/S/W + Staggered Ring 2 + Offline Outer Rim layout check
  const mkRow = (i: number, status: "online" | "offline" = "online", votes = 0): WorldRow => ({
    id: `w_${i}`,
    slug: `world-${i}`,
    title: `World ${i}`,
    tagline: "Playable test sky island world.",
    description: "",
    world_url: `https://example.com/w${i}/index.html`,
    manifest_url: `https://example.com/w${i}/world.json`,
    preview_url: `https://example.com/w${i}/preview.webp`,
    preview_mime: "image/webp",
    preview_bytes: 18000,
    video_url: "",
    builder_handle: "tester",
    ai_company: i % 2 === 0 ? "Google" : "Anthropic",
    model_name: i % 2 === 0 ? "Gemini 3.1 Pro" : "Claude Opus 5.5",
    thinking_level: "High",
    release_version: "2026-12",
    world_bytes: 12000,
    is_pure_64kb: 1,
    uses_external_cdn: 0,
    cdn_libs_json: "[]",
    controls_hint: "Mouse",
    tags_json: "[]",
    content_hash: "abc",
    status,
    consecutive_misses: status === "offline" ? 3 : 0,
    last_checked_at: "2026-12-08 12:00:00",
    last_online_at: "2026-12-08 12:00:00",
    last_http_status: status === "offline" ? 503 : 200,
    last_latency_ms: 42,
    votes_count: votes,
    plays_count: 10,
    active_play_seconds: 120,
    reports_count: 0,
    is_genesis: 1,
    genesis_ring: 1,
    genesis_slot: i,
    created_at: "2026-12-08 12:00:00",
    updated_at: "2026-12-08 12:00:00",
  });
  const rows = [
    mkRow(0, "online", 10),
    mkRow(1, "online", 8),
    mkRow(2, "online", 6),
    mkRow(3, "online", 4),
    mkRow(4, "online", 2),
    mkRow(5, "offline", 50),
  ];
  const { placed } = layoutSkyWorlds(rows);
  const r1 = placed.filter((w) => w.ring === 1);
  assert.equal(r1.length, 4);
  assert.deepEqual(
    r1.map((w) => w.cardinal_label),
    ["N", "E", "S", "W"]
  );
  const r2 = placed.filter((w) => w.ring === 2);
  assert.equal(r2.length, 1);
  assert.equal(r2[0].angle_deg, 22.5); // Staggered cleanly in gap between N and E!
  const off = placed.filter((w) => w.ring === OFFLINE_RING_NUM);
  assert.equal(off.length, 1);
  assert.equal(off[0].playable, false);

  const lb = buildModelLeaderboard(placed);
  assert.equal(lb.length, 2);

  // 8. Repo cleanliness check: ZERO em dashes & ZERO local user paths across worker/src and worker/public
  const emDashRe = new RegExp(String.fromCharCode(0x2014) + "|&m" + "dash;", "i");
  const localPathRe = /C:\\Users\\|\/Users\/[a-z0-9._-]+\//i;
  const checkDirs = [path.join(__dirname, "..", "src"), path.join(__dirname, "..", "public")];
  for (const dir of checkDirs) {
    for (const fn of fs.readdirSync(dir)) {
      if (!/\.(ts|js|css|svg)$/.test(fn)) continue;
      const txt = fs.readFileSync(path.join(dir, fn), "utf8");
      assert.equal(emDashRe.test(txt), false, `Found em dash in ${fn}`);
      assert.equal(localPathRe.test(txt), false, `Found local user path in ${fn}`);
    }
  }

  console.log("ALL SKYBENCH VERIFICATION TESTS PASSED (8/8 groups, 0 em dashes, 0 local paths).");
}

run();

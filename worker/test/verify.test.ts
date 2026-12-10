import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeTurnDuration, expDamp, radiansPerPixel, stepInertia } from "../public/camera_math.js";
import {
  buildModelLeaderboard,
  computeEloUpdate,
  islandHalfAngleDeg,
  layoutSkyWorlds,
  OFFLINE_RING_NUM,
  pickBattlePair,
  PROVING_RING_NUM,
} from "../src/store";
import type { WorldRow } from "../src/types";
import {
  checkFrameHeaders,
  fetchAndValidateLiveWorld,
  inspectEntryHtmlSafety,
  isPublicHttpsUrl,
  parseImageHeader,
  registrableDomain,
  validateManifestFields,
  validateScreenshotBuffer,
  validateVideoUrl,
} from "../src/validator";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function makeFakePng(width: number, height: number, totalBytes = 2048): Uint8Array {
  const b = new Uint8Array(totalBytes);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const v = new DataView(b.buffer);
  v.setUint32(16, width, false);
  v.setUint32(20, height, false);
  return b;
}

function makeFakeWebpVp8x(width: number, height: number, totalBytes = 2048, seed = 1): Uint8Array {
  const b = new Uint8Array(totalBytes);
  b.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  b.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  b.set([0x56, 0x50, 0x38, 0x58], 12); // VP8X
  const w1 = width - 1;
  const h1 = height - 1;
  b[24] = w1 & 0xff;
  b[25] = (w1 >> 8) & 0xff;
  b[26] = (w1 >> 16) & 0xff;
  b[27] = h1 & 0xff;
  b[28] = (h1 >> 8) & 0xff;
  b[29] = (h1 >> 16) & 0xff;
  b[32] = seed & 0xff;
  return b;
}

function makeFakeJpeg(width: number, height: number, totalBytes = 2048): Uint8Array {
  const b = new Uint8Array(totalBytes);
  b[0] = 0xff;
  b[1] = 0xd8;
  b[2] = 0xff;
  b[3] = 0xc0; // SOF0
  b[4] = 0x00;
  b[5] = 0x11; // len 17
  b[6] = 8; // precision
  b[7] = (height >> 8) & 0xff;
  b[8] = height & 0xff;
  b[9] = (width >> 8) & 0xff;
  b[10] = width & 0xff;
  return b;
}

function baseManifest(overrides: Record<string, unknown> = {}) {
  return {
    manifest_version: 2,
    slug: "test-glider",
    title: "Test Canyon Glider",
    tagline: "Fly a real-time 3D glider through sunset sandstone canyons.",
    description: "PBR terrain and rings.",
    world_url: "https://demo.pages.dev/index.html",
    engine: "three.js r170",
    initial_assets: [
      { url: "https://demo.pages.dev/index.html", bytes: 4096 },
      { url: "https://demo.pages.dev/assets/terrain.glb", bytes: 12_000_000 },
    ],
    streams_more_content: true,
    streaming_note: "Streams canyon chunks ahead of the player",
    screenshots: [
      { url: "https://demo.pages.dev/shots/hero.webp", role: "hero" as const, caption: "Diving through ring 12" },
      { url: "https://demo.pages.dev/shots/play-1.webp", role: "gameplay" as const, caption: "HUD and speed boost" },
      { url: "https://demo.pages.dev/shots/play-2.webp", role: "gameplay" as const, caption: "Thermal climb" },
    ],
    screenshots_are_real_gameplay: true,
    builder_handle: "advancedsuperintelligence",
    ai_company: "Google",
    model_name: "Gemini 3.1 Pro",
    thinking_level: "High",
    release_version: "2026-12",
    controls_hint: "WASD / Mouse / Touch",
    tags: ["3d", "flight"],
    ...overrides,
  };
}

async function run() {
  // 1. SSRF, URL, and registrable domain checks
  assert.equal(isPublicHttpsUrl("https://example.pages.dev/index.html").ok, true);
  assert.equal(isPublicHttpsUrl("http://example.pages.dev/index.html").ok, false);
  assert.equal(isPublicHttpsUrl("https://127.0.0.1/index.html").ok, false);
  assert.equal(isPublicHttpsUrl("https://localhost:8787/index.html").ok, false);
  assert.equal(isPublicHttpsUrl("https://192.168.1.5/index.html").ok, false);
  assert.equal(registrableDomain("skybench-worlds.advancedsuperintelligence.workers.dev"), "advancedsuperintelligence.workers.dev");
  assert.equal(registrableDomain("a.mygame.pages.dev"), "mygame.pages.dev");
  assert.equal(registrableDomain("cdn.example.com"), "example.com");

  // 2. Video URL allowlist
  assert.equal(validateVideoUrl("").ok, true);
  assert.equal(validateVideoUrl("https://youtu.be/abc123").ok, true);
  assert.equal(validateVideoUrl("https://cdn.example.com/clip.mp4").ok, true);
  assert.equal(validateVideoUrl("https://random-untrusted-site.example/page").ok, false);

  // 3. Manifest v2 parsing, 100 MB cap, same-domain rule, honesty flag, em dash rejection
  assert.equal(validateManifestFields(baseManifest()).ok, true);
  assert.equal(validateManifestFields(baseManifest({ manifest_version: 1 })).ok, false);
  assert.equal(validateManifestFields(baseManifest({ screenshots_are_real_gameplay: false })).ok, false);
  assert.equal(
    validateManifestFields(
      baseManifest({
        initial_assets: [{ url: "https://demo.pages.dev/huge.glb", bytes: 105 * 1024 * 1024 }],
      })
    ).ok,
    false
  );
  assert.equal(
    validateManifestFields(
      baseManifest({
        screenshots: [
          { url: "https://other-host.pages.dev/hero.webp", role: "hero", caption: "Wrong domain" },
          { url: "https://demo.pages.dev/shots/play-1.webp", role: "gameplay", caption: "Play 1" },
          { url: "https://demo.pages.dev/shots/play-2.webp", role: "gameplay", caption: "Play 2" },
        ],
      })
    ).ok,
    false
  );
  assert.equal(
    validateManifestFields(baseManifest({ tagline: "No em dash " + String.fromCharCode(0x2014) + " allowed here" })).ok,
    false
  );

  // 4. Pure-TS image header dimension parsing (WebP, PNG, JPEG) & aspect/size validation
  const png1280 = makeFakePng(1280, 720, 4096);
  const webp1920 = makeFakeWebpVp8x(1920, 1080, 4096, 1);
  const jpg1280 = makeFakeJpeg(1280, 720, 4096);
  assert.deepEqual(parseImageHeader(png1280), { mime: "image/png", width: 1280, height: 720 });
  assert.deepEqual(parseImageHeader(webp1920), { mime: "image/webp", width: 1920, height: 1080 });
  assert.deepEqual(parseImageHeader(jpg1280), { mime: "image/jpeg", width: 1280, height: 720 });
  assert.equal(validateScreenshotBuffer(webp1920, "hero").ok, true);
  assert.equal(validateScreenshotBuffer(makeFakeWebpVp8x(800, 450, 4096), "hero").ok, false); // < 1280x720
  assert.equal(validateScreenshotBuffer(makeFakeWebpVp8x(1280, 1280, 4096), "hero").ok, false); // not 16:9
  assert.equal(validateScreenshotBuffer(makeFakeWebpVp8x(1280, 720, 450 * 1024), "hero").ok, false); // > 400 KB
  assert.equal(validateScreenshotBuffer(makeFakeWebpVp8x(512, 512, 20_000), "thumb").ok, true);
  assert.equal(validateScreenshotBuffer(makeFakePng(512, 512, 20_000), "thumb").ok, false); // thumb must be WebP

  // 5. Live validator mock: HEAD size mismatch, duplicate screenshot hash, and clean pass
  const htmlBody = "<!DOCTYPE html><html><body><canvas></canvas></body></html>";
  const shot0 = makeFakeWebpVp8x(1280, 720, 3000, 10);
  const shot1 = makeFakeWebpVp8x(1280, 720, 3000, 11);
  const shot2 = makeFakeWebpVp8x(1280, 720, 3000, 12);
  const mockFetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    if (url.endsWith("index.html")) {
      return new Response(htmlBody, { status: 200, headers: { "Content-Type": "text/html" } });
    }
    if (url.endsWith("terrain.glb") && init?.method === "HEAD") {
      return new Response(null, { status: 200, headers: { "Content-Length": "12000000" } });
    }
    if (url.endsWith("hero.webp")) return new Response(shot0.slice().buffer, { status: 200 });
    if (url.endsWith("play-1.webp")) return new Response(shot1.slice().buffer, { status: 200 });
    if (url.endsWith("play-2.webp")) return new Response(shot2.slice().buffer, { status: 200 });
    return new Response("Not found", { status: 404 });
  };

  const goodRes = await fetchAndValidateLiveWorld({
    manifest: baseManifest({
      initial_assets: [
        { url: "https://demo.pages.dev/index.html", bytes: htmlBody.length },
        { url: "https://demo.pages.dev/assets/terrain.glb", bytes: 12_000_000 },
      ],
    }),
    fetcher: mockFetcher,
  });
  assert.equal(goodRes.ok, true, goodRes.ok ? "" : goodRes.errors.join("; "));

  // Declared vs HEAD >10% mismatch must fail
  const mismatchRes = await fetchAndValidateLiveWorld({
    manifest: baseManifest({
      initial_assets: [
        { url: "https://demo.pages.dev/index.html", bytes: htmlBody.length },
        { url: "https://demo.pages.dev/assets/terrain.glb", bytes: 2_000_000 },
      ],
    }),
    fetcher: mockFetcher,
  });
  assert.equal(mismatchRes.ok, false);

  // Duplicate screenshot hash must fail
  const dupFetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    if (url.endsWith("play-2.webp")) return new Response(shot1.slice().buffer, { status: 200 });
    return mockFetcher(url, init);
  };
  const dupRes = await fetchAndValidateLiveWorld({
    manifest: baseManifest({
      initial_assets: [
        { url: "https://demo.pages.dev/index.html", bytes: htmlBody.length },
        { url: "https://demo.pages.dev/assets/terrain.glb", bytes: 12_000_000 },
      ],
    }),
    fetcher: dupFetcher,
  });
  assert.equal(dupRes.ok, false);

  // 6. Frame header & entry HTML safety checks
  assert.equal(inspectEntryHtmlSafety("<script>top.location='https://evil.test'</script>").ok, false);
  assert.equal(checkFrameHeaders(new Headers({ "X-Frame-Options": "DENY" })).length, 1);
  assert.equal(checkFrameHeaders(new Headers({ "Content-Security-Policy": "frame-ancestors 'none'" })).length, 1);
  assert.equal(checkFrameHeaders(new Headers({ "Content-Security-Policy": "frame-ancestors *" })).length, 0);

  // 7. Radial staggered layout, Proving Rim (< 3 votes or disputed), Ring 1, and Offline Rim
  const mkRow = (
    slug: string,
    votes: number,
    status: "online" | "offline" = "online",
    extra: Partial<WorldRow> = {}
  ): WorldRow => ({
    id: `w_${slug}`,
    slug,
    title: slug,
    tagline: "Tagline for testing sky plaza placement.",
    description: "",
    world_url: `https://example.pages.dev/${slug}/index.html`,
    manifest_url: `https://example.pages.dev/${slug}/world.json`,
    preview_url: `https://example.pages.dev/${slug}/shots/hero.webp`,
    preview_mime: "image/webp",
    preview_bytes: 50_000,
    video_url: "",
    builder_handle: "tester",
    ai_company: "Google",
    model_name: "Gemini 3.1 Pro",
    thinking_level: "High",
    release_version: "2026-12",
    world_bytes: 18_000_000,
    initial_download_bytes: 18_000_000,
    streams_more_content: 0,
    streaming_note: "",
    engine: "three.js r170",
    disputed_reports: 0,
    manifest_version: 2,
    played_votes_count: 0,
    controls_hint: "Mouse / WASD",
    tags_json: "[]",
    content_hash: "abc123",
    status,
    consecutive_misses: status === "offline" ? 3 : 0,
    last_checked_at: "2026-12-08 12:00:00",
    last_online_at: "2026-12-08 12:00:00",
    last_http_status: 200,
    last_latency_ms: 42,
    votes_count: votes,
    plays_count: 5,
    active_play_seconds: 120,
    reports_count: 0,
    is_genesis: 0,
    is_curated: 0,
    source_repo_url: "",
    license_spdx: "",
    genesis_ring: null,
    genesis_slot: null,
    created_at: "2026-12-08 12:00:00",
    updated_at: "2026-12-08 12:00:00",
    ...extra,
  });

  const rows = [
    mkRow("r1-a", 10, "online", { is_curated: 1 }),
    mkRow("r1-b", 9, "online", { is_curated: 1 }),
    mkRow("r1-c", 8, "online", { is_curated: 1 }),
    mkRow("r1-d", 7, "online", { is_curated: 1 }),
    mkRow("r1-e", 6, "online", { is_curated: 1 }),
    mkRow("r1-f", 5, "online", { is_curated: 1 }),
    mkRow("r1-g", 4, "online", { is_curated: 1 }),
    mkRow("r2-a", 3, "online", { is_genesis: 1, genesis_ring: 2, genesis_slot: 0 }),
    mkRow("new-world", 1, "online"), // < 3 votes -> Proving Rim
    mkRow("disputed-world", 20, "online", { disputed_reports: 3 }), // >= 3 disputed reports -> Proving Rim
    mkRow("sleeping-host", 12, "offline"),
  ];
  const { placed } = layoutSkyWorlds(rows, Date.parse("2026-12-08T13:00:00Z"));
  const r1 = placed.filter((w) => w.ring === 1);
  assert.equal(r1.length, 7);
  assert.equal(r1[0].cardinal_label, "N");
  const r2 = placed.filter((w) => w.ring === 2);
  assert.equal(r2.length, 1);
  assert.equal(r2[0].angle_deg, 25.7);
  const proving = placed.filter((w) => w.ring === PROVING_RING_NUM);
  assert.equal(proving.length, 2);
  assert.equal(proving.some((w) => w.slug === "disputed-world" && w.disputed), true);
  const off = placed.filter((w) => w.ring === OFFLINE_RING_NUM);
  assert.equal(off.length, 1);
  assert.equal(off[0].playable, false);

  // 7a. Strict zero line-of-sight occlusion check across full Ring 1 (7) + Ring 2 (7) + Ring 3 (14)
  const denseRows = Array.from({ length: 28 }, (_, i) =>
    mkRow(`dense-${i}`, 100 - i, "online", { is_curated: i < 7 ? 1 : 0, is_genesis: 1 })
  );
  const denseLayout = layoutSkyWorlds(denseRows, Date.parse("2026-12-08T13:00:00Z")).placed;
  const angDist = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
  for (const outer of denseLayout) {
    for (const inner of denseLayout) {
      if (inner.ring >= outer.ring) continue;
      const minSep = islandHalfAngleDeg(inner.ring, inner.radius) + islandHalfAngleDeg(outer.ring, outer.radius);
      const sep = angDist(inner.angle_deg, outer.angle_deg);
      assert.ok(
        sep > minSep + 1.5,
        `Sightline occluded: Ring ${outer.ring} (${outer.angle_deg} deg) behind Ring ${inner.ring} (${inner.angle_deg} deg): sep=${sep.toFixed(2)} <= min=${minSep.toFixed(2)}`
      );
    }
  }

  const lb = buildModelLeaderboard(placed);
  assert.equal(lb.length, 1);

  // 7b. Curated Community Spotlight: source_repo_url, license_spdx, cross-domain screenshots option, and ranked ring placement
  const curatedManifest = baseManifest({
    source_repo_url: "https://github.com/StarKnightt/golden-line",
    license_spdx: "MIT",
    screenshots: [
      { url: "https://other-host.pages.dev/hero.webp", role: "hero", caption: "Curated hero" },
      { url: "https://other-host.pages.dev/play-1.webp", role: "gameplay", caption: "Curated play 1" },
      { url: "https://other-host.pages.dev/play-2.webp", role: "gameplay", caption: "Curated play 2" },
    ],
  });
  // Strict by default: cross-domain screenshots rejected for normal submissions
  assert.equal(validateManifestFields(curatedManifest).ok, false);
  // Allowed when allowCrossDomainScreenshots is explicitly enabled (curator-key gated)
  const curatedParsed = validateManifestFields(curatedManifest, { allowCrossDomainScreenshots: true });
  assert.equal(curatedParsed.ok, true, curatedParsed.ok ? "" : curatedParsed.errors.join("; "));
  if (curatedParsed.ok) {
    assert.equal(curatedParsed.data.source_repo_url, "https://github.com/StarKnightt/golden-line");
    assert.equal(curatedParsed.data.license_spdx, "MIT");
  }
  // Reject invalid source_repo_url and overly long / em-dash license_spdx
  assert.equal(validateManifestFields(baseManifest({ source_repo_url: "http://github.com/user/repo" })).ok, false);
  assert.equal(validateManifestFields(baseManifest({ source_repo_url: "https://127.0.0.1/repo" })).ok, false);
  assert.equal(validateManifestFields(baseManifest({ license_spdx: "A".repeat(33) })).ok, false);
  assert.equal(
    validateManifestFields(baseManifest({ license_spdx: "MIT" + String.fromCharCode(0x2014) + "Custom" })).ok,
    false
  );

  // Curated world with 0 votes must be eligible for ranked rings immediately (not Proving Rim)
  const curatedRows = [
    mkRow("curated-zero-votes", 0, "online", {
      is_curated: 1,
      source_repo_url: "https://github.com/StarKnightt/golden-line",
      license_spdx: "MIT",
    }),
    mkRow("normal-zero-votes", 0, "online"),
  ];
  const curatedLayout = layoutSkyWorlds(curatedRows, Date.parse("2026-12-08T13:00:00Z"));
  const placedCurated = curatedLayout.placed.find((w) => w.slug === "curated-zero-votes");
  const placedNormal = curatedLayout.placed.find((w) => w.slug === "normal-zero-votes");
  assert.ok(placedCurated);
  assert.equal(placedCurated.ring, 1);
  assert.equal(placedCurated.is_curated, true);
  assert.equal(placedCurated.source_repo_url, "https://github.com/StarKnightt/golden-line");
  assert.equal(placedCurated.license_spdx, "MIT");
  assert.ok(placedNormal);
  assert.equal(placedNormal.ring, PROVING_RING_NUM);
  assert.equal(placedNormal.is_curated, false);

  // 8. Camera math: pixel-true drag (70..80 deg per 1440 px) and 60Hz/144Hz dt independence
  const radPerPx = radiansPerPixel(54, 1440 / 900, 1440);
  const fullDragDeg = (radPerPx * 1440 * 180) / Math.PI;
  assert.ok(fullDragDeg >= 70 && fullDragDeg <= 80, `Expected 70..80 deg, got ${fullDragDeg.toFixed(2)}`);
  let y60 = 0;
  for (let i = 0; i < 60; i++) y60 = expDamp(y60, 1.0, 10, 1 / 60);
  let y144 = 0;
  for (let i = 0; i < 144; i++) y144 = expDamp(y144, 1.0, 10, 1 / 144);
  assert.ok(Math.abs(y60 - y144) < 1e-6);
  assert.ok(computeTurnDuration(Math.PI / 2) >= 0.74);
  const inert = stepInertia(1.0, 0.1, 6, 0.02);
  assert.ok(inert.delta > 0 && inert.nextVel < 1.0);

  // 8b. Blind A/B Arena Elo math & blind pairing (must hide ai_company & model_name)
  const eqWin = computeEloUpdate(1500, 1500, "a", 24);
  assert.equal(eqWin.deltaA, 12);
  assert.equal(eqWin.deltaB, -12);
  assert.equal(eqWin.newEloA, 1512);
  assert.equal(eqWin.newEloB, 1488);
  const eqTie = computeEloUpdate(1500, 1500, "tie", 24);
  assert.equal(eqTie.deltaA, 0);
  assert.equal(eqTie.deltaB, 0);
  const upset = computeEloUpdate(1400, 1600, "a", 24);
  assert.ok(upset.deltaA > 12 && upset.deltaB < -12, `Expected upset delta > 12, got ${upset.deltaA}`);

  const battleRows = [
    mkRow("world-alpha", 10, "online", { ai_company: "Google", model_name: "Gemini 4", preview_clip_url: "https://example.pages.dev/a.mp4" }),
    mkRow("world-beta", 10, "online", { ai_company: "Anthropic", model_name: "Claude Opus", preview_clip_url: "https://example.pages.dev/b.mp4" }),
    mkRow("world-offline", 10, "offline", { ai_company: "OpenAI", model_name: "GPT-6" }),
  ];
  const battlePlaced = layoutSkyWorlds(battleRows, Date.parse("2026-12-08T13:00:00Z")).placed;
  const pair = pickBattlePair(battlePlaced);
  assert.ok(pair);
  assert.notEqual(pair.world_a.slug, pair.world_b.slug);
  assert.ok(pair.world_a.slug !== "world-offline" && pair.world_b.slug !== "world-offline");
  assert.equal("ai_company" in pair.world_a, false);
  assert.equal("model_name" in pair.world_a, false);
  assert.equal("ai_company" in pair.world_b, false);
  assert.equal("model_name" in pair.world_b, false);

  // 9. Repo cleanliness check: ZERO em dashes & ZERO local user paths across worker/src and worker/public
  const emDashRe = new RegExp(String.fromCharCode(0x2014) + "|&m" + "dash;", "i");
  const localPathRe = new RegExp("C:\\\\Us" + "ers\\\\|/Us" + "ers/[a-z0-9._-]+/", "i");
  const checkDirs = [path.join(__dirname, "..", "src"), path.join(__dirname, "..", "public")];
  for (const dir of checkDirs) {
    for (const fn of fs.readdirSync(dir)) {
      if (!/\.(ts|js|css|svg)$/.test(fn)) continue;
      const txt = fs.readFileSync(path.join(dir, fn), "utf8");
      assert.equal(emDashRe.test(txt), false, `Found em dash in ${fn}`);
      assert.equal(localPathRe.test(txt), false, `Found local user path in ${fn}`);
    }
  }

  console.log("ALL SKYBENCH v2 VERIFICATION TESTS PASSED (9/9 groups, 0 em dashes, 0 local paths).");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

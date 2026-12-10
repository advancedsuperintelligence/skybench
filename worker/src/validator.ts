import type {
  Env,
  InitialAssetInput,
  ScreenshotInput,
  ScreenshotRole,
  ValidatedScreenshot,
  ValidatedWorldBundle,
  VerifiedAssetSummary,
  WorldManifestInput,
} from "./types";

export const MAX_INITIAL_DOWNLOAD_BYTES = 100 * 1024 * 1024; // 100 MB initial download cap
export const FEATHERWEIGHT_LIMIT_BYTES = 10 * 1024 * 1024; // 10 MB Featherweight badge
export const MAX_INITIAL_ASSETS = 200;
export const MAX_ENTRY_HTML_READ_BYTES = 2 * 1024 * 1024; // 2 MB cap when scanning entry HTML
export const MAX_MANIFEST_BYTES = 64 * 1024; // 64 KB world.json cap
export const MAX_SCREENSHOT_BYTES = 400 * 1024; // 400 KB per hero/gameplay screenshot
export const MAX_THUMB_BYTES = 40 * 1024; // 40 KB optional 512x512 WebP thumb
export const MIN_SHOT_WIDTH = 1280;
export const MIN_SHOT_HEIGHT = 720;
export const ASPECT_16_9 = 16 / 9;
export const ASPECT_TOLERANCE = 0.02;
export const FETCH_TIMEOUT_MS = 8000;

const ALLOWED_VIDEO_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "youtu.be",
  "m.youtube.com",
  "vimeo.com",
  "player.vimeo.com",
  "x.com",
  "twitter.com",
]);

const EM_DASH_RE = new RegExp(String.fromCharCode(0x2014) + "|&m" + "dash;", "i");

export function hasEmDash(s: string): boolean {
  return EM_DASH_RE.test(s);
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function registrableDomain(hostname: string): string {
  const parts = hostname.toLowerCase().replace(/\.+$/, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  // Handle common multi-part public suffixes used by static hosts
  const last2 = parts.slice(-2).join(".");
  const multiHostSuffixes = new Set([
    "workers.dev",
    "pages.dev",
    "github.io",
    "netlify.app",
    "vercel.app",
    "co.uk",
    "com.au",
    "co.jp",
    "org.uk",
  ]);
  if (multiHostSuffixes.has(last2) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return last2;
}

export function isPublicHttpsUrl(raw: string): { ok: true; url: URL } | { ok: false; error: string } {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, error: `Invalid URL: "${raw}"` };
  }
  if (u.protocol !== "https:") {
    return { ok: false, error: `URL must use https:// (got ${u.protocol})` };
  }
  if (u.username || u.password) {
    return { ok: false, error: "URL must not contain credentials." };
  }
  const host = u.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost") ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^fc|^fd|^fe80:/i.test(host)
  ) {
    return { ok: false, error: `Private or loopback host not allowed: "${host}"` };
  }
  return { ok: true, url: u };
}

export function validatePreviewClipUrl(
  raw: string | undefined
): { ok: true; value: string } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: "" };
  const checked = isPublicHttpsUrl(s);
  if (!checked.ok) return { ok: false, error: `preview_clip_url: ${checked.error}` };
  const isDirectClip = /\.(mp4|webm)(\?.*)?$/i.test(checked.url.pathname);
  if (!isDirectClip) {
    return { ok: false, error: "preview_clip_url must be a direct HTTPS .mp4 or .webm link." };
  }
  return { ok: true, value: checked.url.toString() };
}

export function validateVideoUrl(raw: string | undefined): { ok: true; value: string } | { ok: false; error: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: "" };
  const checked = isPublicHttpsUrl(s);
  if (!checked.ok) return { ok: false, error: `video_url: ${checked.error}` };
  const host = checked.url.hostname.toLowerCase();
  const isDirectMp4 = /\.(mp4|webm)(\?.*)?$/i.test(checked.url.pathname);
  if (!ALLOWED_VIDEO_HOSTS.has(host) && !isDirectMp4) {
    return {
      ok: false,
      error: "video_url must be a YouTube, Vimeo, X/Twitter, or direct .mp4/.webm HTTPS link.",
    };
  }
  return { ok: true, value: checked.url.toString() };
}

export interface ParsedImageHeader {
  mime: "image/webp" | "image/png" | "image/jpeg";
  width: number;
  height: number;
}

/**
 * Pure TypeScript header-only dimension parser for WebP (VP8, VP8L, VP8X), PNG (IHDR), and JPEG (SOF).
 */
export function parseImageHeader(bytes: Uint8Array): ParsedImageHeader | null {
  if (bytes.length < 24) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offsets 16..23 (big-endian)
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) return { mime: "image/png", width, height };
    return null;
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === "VP8X" && bytes.length >= 30) {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      if (width > 0 && height > 0) return { mime: "image/webp", width, height };
    } else if (chunk === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      if (width > 0 && height > 0) return { mime: "image/webp", width, height };
    } else if (chunk === "VP8 " && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      if (width > 0 && height > 0) return { mime: "image/webp", width, height };
    }
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) break;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (offset + 2 > bytes.length) break;
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2 || offset + segLen > bytes.length) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && segLen >= 7) {
        const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
        const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
        if (width > 0 && height > 0) return { mime: "image/jpeg", width, height };
      }
      offset += segLen;
    }
    return null;
  }

  return null;
}

export function detectImageMime(bytes: Uint8Array): string | null {
  return parseImageHeader(bytes)?.mime ?? null;
}

export interface ParsedManifestV2 {
  manifest_version: number;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  world_url: string;
  engine: string;
  initial_assets: InitialAssetInput[];
  streams_more_content: boolean;
  streaming_note: string;
  screenshots: Array<{ url: string; role: ScreenshotRole; caption: string }>;
  screenshots_are_real_gameplay: true;
  video_url: string;
  preview_clip_url?: string;
  builder_handle: string;
  ai_company: string;
  model_name: string;
  thinking_level: string;
  release_version: string;
  controls_hint: string;
  tags: string[];
  source_repo_url: string;
  license_spdx: string;
}

export function validateManifestFields(
  raw: unknown,
  opts?: { allowCrossDomainScreenshots?: boolean }
): { ok: true; data: ParsedManifestV2 } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Manifest must be a JSON object."] };
  }
  const m = raw as Record<string, unknown>;

  const manifestVersion = Number(m.manifest_version ?? 0);
  if (manifestVersion !== 2) {
    errors.push("manifest_version must be 2.");
  }

  const reqStr = (key: string, min: number, max: number): string => {
    const val = String(m[key] ?? "").trim();
    if (val.length < min || val.length > max) {
      errors.push(`${key} must be ${min}..${max} characters (got ${val.length}).`);
    }
    if (hasEmDash(val)) {
      errors.push(`${key} must not contain em dashes (use commas, colons, or periods).`);
    }
    return val;
  };

  const title = reqStr("title", 2, 64);
  const tagline = reqStr("tagline", 8, 160);
  const description = String(m.description ?? "").trim().slice(0, 800);
  if (hasEmDash(description)) errors.push("description must not contain em dashes.");

  const builder_handle = reqStr("builder_handle", 2, 40).replace(/^@+/, "");
  if (!/^[a-zA-Z0-9._-]{2,40}$/.test(builder_handle)) {
    errors.push("builder_handle must use letters, digits, dots, underscores, or hyphens.");
  }

  const ai_company = reqStr("ai_company", 2, 48);
  const model_name = reqStr("model_name", 2, 64);
  const thinking_level = reqStr("thinking_level", 2, 40);
  const release_version = reqStr("release_version", 1, 36);
  const engine = String(m.engine ?? "WebGL / Three.js").trim().slice(0, 64) || "WebGL / Three.js";
  if (hasEmDash(engine)) errors.push("engine must not contain em dashes.");

  const controls_hint = String(m.controls_hint ?? "Mouse / Touch / WASD").trim().slice(0, 120) || "Mouse / Touch / WASD";
  if (hasEmDash(controls_hint)) errors.push("controls_hint must not contain em dashes.");

  const worldUrlStr = String(m.world_url ?? "").trim();
  const wUrl = isPublicHttpsUrl(worldUrlStr);
  if (!wUrl.ok) errors.push(`world_url: ${wUrl.error}`);
  const worldDomain = wUrl.ok ? registrableDomain(wUrl.url.hostname) : "";

  const streams_more_content = Boolean(m.streams_more_content);
  const streaming_note = String(m.streaming_note ?? "").trim().slice(0, 200);
  if (hasEmDash(streaming_note)) errors.push("streaming_note must not contain em dashes.");

  // Honesty declaration required
  if (m.screenshots_are_real_gameplay !== true) {
    errors.push('screenshots_are_real_gameplay must be explicitly set to true (real unedited gameplay frames only).');
  }

  // Validate initial_assets[]
  const initial_assets: InitialAssetInput[] = [];
  if (!Array.isArray(m.initial_assets) || m.initial_assets.length === 0) {
    errors.push("initial_assets must be a non-empty array listing all first-load files (url + bytes).");
  } else if (m.initial_assets.length > MAX_INITIAL_ASSETS) {
    errors.push(`initial_assets cannot exceed ${MAX_INITIAL_ASSETS} entries (got ${m.initial_assets.length}).`);
  } else {
    const seenAssetUrls = new Set<string>();
    let declaredSum = 0;
    for (let i = 0; i < m.initial_assets.length; i++) {
      const a = m.initial_assets[i] as Record<string, unknown>;
      const aUrl = isPublicHttpsUrl(String(a?.url ?? ""));
      const aBytes = Number(a?.bytes);
      if (!aUrl.ok) {
        errors.push(`initial_assets[${i}].url: ${aUrl.error}`);
        continue;
      }
      if (!Number.isFinite(aBytes) || aBytes < 0) {
        errors.push(`initial_assets[${i}].bytes must be a non-negative number.`);
        continue;
      }
      const norm = aUrl.url.toString();
      if (seenAssetUrls.has(norm)) continue;
      seenAssetUrls.add(norm);
      declaredSum += Math.round(aBytes);
      initial_assets.push({ url: norm, bytes: Math.round(aBytes) });
    }
    if (declaredSum > MAX_INITIAL_DOWNLOAD_BYTES) {
      errors.push(
        `Declared initial_assets total ${(declaredSum / 1048576).toFixed(1)} MB exceeds the 100.0 MB initial download limit.`
      );
    }
  }

  // Validate screenshots[] (1 hero, 2..4 gameplay, 0..1 optional thumb, all on same registrable domain)
  const screenshots: Array<{ url: string; role: ScreenshotRole; caption: string }> = [];
  if (!Array.isArray(m.screenshots) || m.screenshots.length < 3) {
    errors.push("screenshots must include 1 hero screenshot and 2 to 4 gameplay screenshots.");
  } else {
    let heroCount = 0;
    let gameplayCount = 0;
    let thumbCount = 0;
    for (let i = 0; i < m.screenshots.length; i++) {
      const s = m.screenshots[i] as ScreenshotInput;
      const role = String(s?.role ?? "").trim() as ScreenshotRole;
      if (role !== "hero" && role !== "gameplay" && role !== "thumb") {
        errors.push(`screenshots[${i}].role must be "hero", "gameplay", or "thumb".`);
        continue;
      }
      const sUrl = isPublicHttpsUrl(String(s?.url ?? ""));
      if (!sUrl.ok) {
        errors.push(`screenshots[${i}].url: ${sUrl.error}`);
        continue;
      }
      if (!opts?.allowCrossDomainScreenshots && worldDomain && registrableDomain(sUrl.url.hostname) !== worldDomain) {
        errors.push(
          `screenshots[${i}].url must be hosted on the same domain as world_url (${worldDomain}, got ${registrableDomain(sUrl.url.hostname)}).`
        );
      }
      const caption = String(s?.caption ?? "").trim().slice(0, 140);
      if (hasEmDash(caption)) errors.push(`screenshots[${i}].caption must not contain em dashes.`);
      if (role === "hero") heroCount++;
      else if (role === "gameplay") gameplayCount++;
      else thumbCount++;
      screenshots.push({ url: sUrl.url.toString(), role, caption });
    }
    if (heroCount !== 1) errors.push(`screenshots must have exactly 1 "hero" entry (got ${heroCount}).`);
    if (gameplayCount < 2 || gameplayCount > 4) {
      errors.push(`screenshots must have 2 to 4 "gameplay" entries (got ${gameplayCount}).`);
    }
    if (thumbCount > 1) errors.push(`screenshots may have at most 1 "thumb" entry (got ${thumbCount}).`);
  }

  const vidCheck = validateVideoUrl(typeof m.video_url === "string" ? m.video_url : "");
  if (!vidCheck.ok) errors.push(vidCheck.error);

  const clipCheck = validatePreviewClipUrl(typeof m.preview_clip_url === "string" ? m.preview_clip_url : "");
  if (!clipCheck.ok) errors.push(clipCheck.error);

  const rawRepoUrl = String(m.source_repo_url ?? "").trim();
  let source_repo_url = "";
  if (rawRepoUrl) {
    const rUrl = isPublicHttpsUrl(rawRepoUrl);
    if (!rUrl.ok) errors.push(`source_repo_url: ${rUrl.error}`);
    else source_repo_url = rUrl.url.toString();
  }

  const license_spdx = String(m.license_spdx ?? "").trim();
  if (license_spdx.length > 32) {
    errors.push(`license_spdx must be at most 32 characters (got ${license_spdx.length}).`);
  }
  if (hasEmDash(license_spdx)) {
    errors.push("license_spdx must not contain em dashes.");
  }

  const rawSlug = String(m.slug ?? "").trim() || slugify(title);
  const slug = slugify(rawSlug);
  if (slug.length < 2) errors.push("slug must be at least 2 URL-safe characters.");

  let tags: string[] = [];
  if (Array.isArray(m.tags)) {
    tags = m.tags
      .map((t) => String(t ?? "").trim().toLowerCase().replace(/[^a-z0-9 -]/g, ""))
      .filter((t) => t.length >= 2 && t.length <= 24)
      .slice(0, 6);
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      manifest_version: 2,
      slug,
      title,
      tagline,
      description,
      world_url: wUrl.ok ? wUrl.url.toString() : worldUrlStr,
      engine,
      initial_assets,
      streams_more_content,
      streaming_note,
      screenshots,
      screenshots_are_real_gameplay: true,
      video_url: vidCheck.ok ? vidCheck.value : "",
      preview_clip_url: clipCheck.ok ? clipCheck.value : "",
      builder_handle,
      ai_company,
      model_name,
      thinking_level,
      release_version,
      controls_hint,
      tags,
      source_repo_url,
      license_spdx,
    },
  };
}

export function inspectEntryHtmlSafety(html: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (/\b(?:top\.location|parent\.location|window\.top\s*=)\b/i.test(html)) {
    errors.push("Entry HTML must not attempt frame-busting (top.location / parent.location).");
  }
  if (/<meta[^>]+http-equiv\s*=\s*["']?refresh/i.test(html)) {
    errors.push("Entry HTML must not contain meta-refresh redirects.");
  }
  return { ok: errors.length === 0, errors };
}

export function checkFrameHeaders(headers: Headers): string[] {
  const errors: string[] = [];
  const xfo = (headers.get("x-frame-options") || "").trim().toUpperCase();
  if (xfo === "DENY" || xfo === "SAMEORIGIN") {
    errors.push(
      `Host sends X-Frame-Options: ${xfo}, which blocks SkyBench's sandboxed portal overlay. Remove X-Frame-Options or allow framing.`
    );
  }
  const csp = headers.get("content-security-policy") || "";
  const faMatch = csp.match(/frame-ancestors\s+([^;]+)/i);
  if (faMatch) {
    const fa = faMatch[1].trim().toLowerCase();
    if (fa === "'none'" || fa === "'self'") {
      errors.push(
        `Host sends Content-Security-Policy: frame-ancestors ${fa}, which blocks SkyBench's portal overlay.`
      );
    }
  }
  return errors;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function sha256Hex(text: string | Uint8Array): Promise<string> {
  const data = typeof text === "string" ? new TextEncoder().encode(text) : text.slice();
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export type WorldFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export function createWorldFetcher(env?: Pick<Env, "WORLDS_HOST" | "WORLDS_HOST_ORIGIN">): WorldFetchFn {
  const hostOrigin = (env?.WORLDS_HOST_ORIGIN || "").replace(/\/+$/, "");
  const binding = env?.WORLDS_HOST;
  return async (url: string, init?: RequestInit): Promise<Response> => {
    if (binding && hostOrigin && url.startsWith(hostOrigin + "/")) {
      return binding.fetch(new Request(url, init));
    }
    return fetch(url, init);
  };
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, fetcher: WorldFetchFn = fetch): Promise<Response> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetcher(url, {
      ...init,
      redirect: "follow",
      signal: ac.signal,
      headers: {
        "User-Agent": "SkyBenchValidator/2.0 (+https://skybench.advancedsuperintelligence.workers.dev)",
        ...(init.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export function validateScreenshotBuffer(
  bytes: Uint8Array,
  role: ScreenshotRole
): { ok: true; header: ParsedImageHeader } | { ok: false; error: string } {
  const maxBytes = role === "thumb" ? MAX_THUMB_BYTES : MAX_SCREENSHOT_BYTES;
  if (bytes.byteLength < 512) {
    return { ok: false, error: `${role} screenshot is too small (${bytes.byteLength} bytes).` };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      error: `${role} screenshot is ${(bytes.byteLength / 1024).toFixed(1)} KB, exceeding the ${(maxBytes / 1024).toFixed(0)} KB cap.`,
    };
  }
  const header = parseImageHeader(bytes);
  if (!header) {
    return { ok: false, error: `${role} screenshot must be a valid WebP, PNG, or JPEG image.` };
  }
  if (role === "thumb") {
    if (header.mime !== "image/webp") {
      return { ok: false, error: `thumb must be WebP (got ${header.mime}).` };
    }
    if (header.width !== 512 || header.height !== 512) {
      return { ok: false, error: `thumb must be 512x512 (got ${header.width}x${header.height}).` };
    }
  } else {
    if (header.width < MIN_SHOT_WIDTH || header.height < MIN_SHOT_HEIGHT) {
      return {
        ok: false,
        error: `${role} screenshot must be at least ${MIN_SHOT_WIDTH}x${MIN_SHOT_HEIGHT} (got ${header.width}x${header.height}).`,
      };
    }
    const aspect = header.width / header.height;
    if (Math.abs(aspect - ASPECT_16_9) / ASPECT_16_9 > ASPECT_TOLERANCE) {
      return {
        ok: false,
        error: `${role} screenshot must be 16:9 within 2% (got ${header.width}x${header.height}, ratio ${aspect.toFixed(3)}).`,
      };
    }
  }
  return { ok: true, header };
}

export async function fetchAndValidateLiveWorld(opts: {
  manifest_url?: string;
  manifest?: WorldManifestInput;
  fetcher?: WorldFetchFn;
  allowCrossDomainScreenshots?: boolean;
}): Promise<{ ok: true; bundle: ValidatedWorldBundle } | { ok: false; errors: string[] }> {
  const fetcher = opts.fetcher || fetch;
  const errors: string[] = [];
  const warnings: string[] = [];
  let rawManifest: unknown = opts.manifest;
  let manifestUrlStr = String(opts.manifest_url ?? "").trim();

  if (manifestUrlStr) {
    const mUrl = isPublicHttpsUrl(manifestUrlStr);
    if (!mUrl.ok) return { ok: false, errors: [`manifest_url: ${mUrl.error}`] };
    manifestUrlStr = mUrl.url.toString();
    try {
      const mRes = await fetchWithTimeout(manifestUrlStr, {}, fetcher);
      if (!mRes.ok) {
        return { ok: false, errors: [`Fetching manifest_url returned HTTP ${mRes.status}.`] };
      }
      const mText = await mRes.text();
      if (new TextEncoder().encode(mText).byteLength > MAX_MANIFEST_BYTES) {
        return { ok: false, errors: [`world.json exceeds ${MAX_MANIFEST_BYTES} bytes.`] };
      }
      rawManifest = JSON.parse(mText);
    } catch (err) {
      return { ok: false, errors: [`Failed to fetch/parse manifest_url: ${(err as Error).message}`] };
    }
  }

  const parsed = validateManifestFields(rawManifest, {
    allowCrossDomainScreenshots: opts.allowCrossDomainScreenshots,
  });
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const m = parsed.data;

  if (!manifestUrlStr) {
    const base = m.world_url.endsWith("/") ? m.world_url : m.world_url.replace(/\/[^/]*$/, "/");
    manifestUrlStr = new URL("world.json", base).toString();
  }

  // 1. Fetch entry HTML (capped at 2 MB) to check framing headers & frame-busting
  const t0 = Date.now();
  let htmlText = "";
  let httpStatus = 0;
  let entryActualBytes = 0;
  try {
    const wRes = await fetchWithTimeout(m.world_url, {}, fetcher);
    httpStatus = wRes.status;
    if (!wRes.ok) {
      errors.push(`world_url returned HTTP ${wRes.status} (world must be online and return 200 OK).`);
    } else {
      errors.push(...checkFrameHeaders(wRes.headers));
      const buf = new Uint8Array(await wRes.arrayBuffer());
      entryActualBytes = buf.byteLength;
      const slice = buf.byteLength > MAX_ENTRY_HTML_READ_BYTES ? buf.subarray(0, MAX_ENTRY_HTML_READ_BYTES) : buf;
      htmlText = new TextDecoder("utf-8", { fatal: false }).decode(slice);
      const safety = inspectEntryHtmlSafety(htmlText);
      if (!safety.ok) errors.push(...safety.errors);
    }
  } catch (err) {
    errors.push(`Failed to reach world_url: ${(err as Error).message}`);
  }
  const latencyMs = Math.max(1, Date.now() - t0);

  // 2. Verify initial_assets[] via HEAD requests (concurrency 8) and sum initial download size
  const verifiedAssets: VerifiedAssetSummary[] = [];
  let totalInitialBytes = 0;
  const assetList = [...m.initial_assets];
  const entryListed = assetList.some((a) => a.url === m.world_url);
  if (!entryListed && entryActualBytes > 0) {
    totalInitialBytes += entryActualBytes;
    verifiedAssets.push({
      url: m.world_url,
      declared_bytes: entryActualBytes,
      verified_bytes: entryActualBytes,
      head_reported: true,
    });
  }

  for (let i = 0; i < assetList.length; i += 8) {
    const batch = assetList.slice(i, i + 8);
    const results = await Promise.all(
      batch.map(async (asset) => {
        if (asset.url === m.world_url && entryActualBytes > 0) {
          const tol = Math.max(1024, asset.bytes * 0.1);
          if (Math.abs(entryActualBytes - asset.bytes) > tol) {
            errors.push(
              `initial_assets size mismatch for ${asset.url}: declared ${asset.bytes} B, host returned ${entryActualBytes} B (>10% difference).`
            );
          }
          return {
            url: asset.url,
            declared_bytes: asset.bytes,
            verified_bytes: entryActualBytes,
            head_reported: true,
          };
        }
        try {
          const hRes = await fetchWithTimeout(asset.url, { method: "HEAD" }, fetcher);
          if (!hRes.ok) {
            errors.push(`initial_assets HEAD ${asset.url} returned HTTP ${hRes.status}.`);
            return { url: asset.url, declared_bytes: asset.bytes, verified_bytes: asset.bytes, head_reported: false };
          }
          const clHeader = hRes.headers.get("content-length");
          if (clHeader && /^\d+$/.test(clHeader.trim())) {
            const actual = Number(clHeader.trim());
            const tol = Math.max(1024, asset.bytes * 0.1);
            if (Math.abs(actual - asset.bytes) > tol) {
              errors.push(
                `initial_assets size mismatch for ${asset.url}: declared ${asset.bytes} B, host Content-Length is ${actual} B (>10% difference).`
              );
            }
            return { url: asset.url, declared_bytes: asset.bytes, verified_bytes: actual, head_reported: true };
          }
          warnings.push(`HEAD ${asset.url} omitted Content-Length; using declared ${asset.bytes} B.`);
          return { url: asset.url, declared_bytes: asset.bytes, verified_bytes: asset.bytes, head_reported: false };
        } catch (err) {
          errors.push(`Failed HEAD for initial asset ${asset.url}: ${(err as Error).message}`);
          return { url: asset.url, declared_bytes: asset.bytes, verified_bytes: asset.bytes, head_reported: false };
        }
      })
    );
    for (const r of results) {
      verifiedAssets.push(r);
      totalInitialBytes += r.verified_bytes;
    }
  }

  if (totalInitialBytes > MAX_INITIAL_DOWNLOAD_BYTES) {
    errors.push(
      `Verified initial download is ${(totalInitialBytes / 1048576).toFixed(1)} MB, exceeding SkyBench's 100.0 MB initial download cap.`
    );
  }

  // 3. Download and validate builder-submitted gameplay screenshots
  const validatedShots: ValidatedScreenshot[] = [];
  const seenHashes = new Set<string>();
  let gameplayIdx = 1;

  for (const s of m.screenshots) {
    try {
      const sRes = await fetchWithTimeout(s.url, {}, fetcher);
      if (!sRes.ok) {
        errors.push(`Screenshot ${s.url} returned HTTP ${sRes.status}.`);
        continue;
      }
      const sBuf = new Uint8Array(await sRes.arrayBuffer());
      const check = validateScreenshotBuffer(sBuf, s.role);
      if (!check.ok) {
        errors.push(`${s.url}: ${check.error}`);
        continue;
      }
      const hash = await sha256Hex(sBuf);
      if (seenHashes.has(hash)) {
        errors.push(`Duplicate screenshot detected (${s.url} matches another submitted screenshot).`);
        continue;
      }
      seenHashes.add(hash);
      const idx = s.role === "hero" ? 0 : s.role === "thumb" ? 9 : gameplayIdx++;
      validatedShots.push({
        idx,
        role: s.role,
        caption: s.caption,
        source_url: s.url,
        mime: check.header.mime,
        width: check.header.width,
        height: check.header.height,
        bytes: sBuf.byteLength,
        sha256: hash,
        b64: bytesToBase64(sBuf),
      });
    } catch (err) {
      errors.push(`Failed to fetch screenshot ${s.url}: ${(err as Error).message}`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  validatedShots.sort((a, b) => a.idx - b.idx);
  const thumbShot = validatedShots.find((s) => s.role === "thumb");
  const heroShot = validatedShots.find((s) => s.role === "hero") || validatedShots[0];
  const previewShot = thumbShot || heroShot;

  const contentHash = (
    await sha256Hex(htmlText + "|" + validatedShots.map((s) => s.sha256).join("|"))
  ).slice(0, 24);

  return {
    ok: true,
    bundle: {
      manifest_version: 2,
      slug: m.slug,
      title: m.title,
      tagline: m.tagline,
      description: m.description,
      world_url: m.world_url,
      manifest_url: manifestUrlStr,
      engine: m.engine,
      initial_download_bytes: totalInitialBytes,
      initial_assets_verified: verifiedAssets,
      streams_more_content: m.streams_more_content,
      streaming_note: m.streaming_note,
      screenshots: validatedShots,
      warnings,
      preview_url: previewShot.source_url,
      preview_mime: previewShot.mime,
      preview_b64: previewShot.b64,
      preview_bytes: previewShot.bytes,
      video_url: m.video_url,
      preview_clip_url: m.preview_clip_url || "",
      builder_handle: m.builder_handle,
      ai_company: m.ai_company,
      model_name: m.model_name,
      thinking_level: m.thinking_level,
      release_version: m.release_version,
      controls_hint: m.controls_hint,
      tags: m.tags,
      source_repo_url: m.source_repo_url,
      license_spdx: m.license_spdx,
      content_hash: contentHash,
      http_status: httpStatus,
      latency_ms: latencyMs,
    },
  };
}

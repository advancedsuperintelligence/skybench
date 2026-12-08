import type { Env, ValidatedWorldBundle, WorldManifestInput } from "./types";

export const MAX_WORLD_HTML_BYTES = 128 * 1024; // 128 KB hard cap (Option A)
export const PURE_64KB_LIMIT = 64 * 1024; // 64 KB zero-external-CDN prestige tier
export const MAX_PREVIEW_BYTES = 25 * 1024; // 25 KB tiny compressed preview cap
export const MAX_MANIFEST_BYTES = 16 * 1024; // 16 KB world.json cap
export const FETCH_TIMEOUT_MS = 6500;

// Tiny pinned CDN allowlist so builders using ChatGPT/Claude can ship Three.js 3D worlds easily
// while keeping zero-dependency <= 64 KB worlds eligible for the coveted PURE 64KB badge.
const ALLOWED_CDN_PREFIXES = [
  "https://cdn.jsdelivr.net/npm/three@",
  "https://unpkg.com/three@",
  "https://esm.sh/three@",
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/",
];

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

export function validateManifestFields(
  raw: unknown
): { ok: true; data: Required<WorldManifestInput> } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Manifest must be a JSON object."] };
  }
  const m = raw as Record<string, unknown>;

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

  const controls_hint = String(m.controls_hint ?? "Mouse / Touch / WASD").trim().slice(0, 90) || "Mouse / Touch / WASD";
  if (hasEmDash(controls_hint)) errors.push("controls_hint must not contain em dashes.");

  const worldUrlStr = String(m.world_url ?? "").trim();
  const wUrl = isPublicHttpsUrl(worldUrlStr);
  if (!wUrl.ok) errors.push(`world_url: ${wUrl.error}`);

  const previewUrlStr = String(m.preview_url ?? "").trim();
  const pUrl = isPublicHttpsUrl(previewUrlStr);
  if (!pUrl.ok) errors.push(`preview_url: ${pUrl.error}`);

  const vidCheck = validateVideoUrl(typeof m.video_url === "string" ? m.video_url : "");
  if (!vidCheck.ok) errors.push(vidCheck.error);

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
      slug,
      title,
      tagline,
      description,
      world_url: wUrl.ok ? wUrl.url.toString() : worldUrlStr,
      preview_url: pUrl.ok ? pUrl.url.toString() : previewUrlStr,
      video_url: vidCheck.ok ? vidCheck.value : "",
      builder_handle,
      ai_company,
      model_name,
      thinking_level,
      release_version,
      controls_hint,
      tags,
    },
  };
}

export function inspectHtmlPayload(html: string): {
  ok: boolean;
  errors: string[];
  world_bytes: number;
  is_pure_64kb: boolean;
  uses_external_cdn: boolean;
  cdn_libs: string[];
} {
  const errors: string[] = [];
  const bytes = new TextEncoder().encode(html).byteLength;

  if (bytes < 400) {
    errors.push(`index.html is too tiny (${bytes} bytes); must be a real playable experience (>= 400 bytes).`);
  }
  if (bytes > MAX_WORLD_HTML_BYTES) {
    errors.push(
      `index.html exceeds SkyBench's 128 KB byte budget (${(bytes / 1024).toFixed(1)} KB > 128.0 KB). Compress and do more with less.`
    );
  }
  if (!/<canvas|<svg|webgl|requestAnimationFrame/i.test(html)) {
    errors.push("index.html must include an interactive visual/playable canvas, SVG, or animation loop.");
  }
  if (/\b(?:top\.location|parent\.location|window\.top\s*=)\b/i.test(html)) {
    errors.push("index.html must not attempt frame-busting (top.location / parent.location).");
  }
  if (/<meta[^>]+http-equiv\s*=\s*["']?refresh/i.test(html)) {
    errors.push("index.html must not contain meta-refresh redirects.");
  }

  // Inspect all external script/link/img/import URLs
  const externalUrls: string[] = [];
  const srcRe = /(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = srcRe.exec(html)) !== null) {
    externalUrls.push(match[1]);
  }
  const importRe = /from\s+["'](https?:\/\/[^"']+)["']/gi;
  while ((match = importRe.exec(html)) !== null) {
    externalUrls.push(match[1]);
  }

  const cdnLibs: string[] = [];
  for (const ext of externalUrls) {
    const allowed = ALLOWED_CDN_PREFIXES.some((prefix) => ext.startsWith(prefix));
    if (allowed) {
      if (!cdnLibs.includes(ext)) cdnLibs.push(ext);
    } else {
      errors.push(
        `External resource not allowed under SkyBench byte budget: "${ext}". Inline assets inside index.html (<= 128 KB) or use only the pinned Three.js CDN allowlist.`
      );
    }
  }

  const uses_external_cdn = cdnLibs.length > 0;
  const is_pure_64kb = !uses_external_cdn && bytes <= PURE_64KB_LIMIT;

  return {
    ok: errors.length === 0,
    errors,
    world_bytes: bytes,
    is_pure_64kb,
    uses_external_cdn,
    cdn_libs: cdnLibs,
  };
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

export function detectImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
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
    return "image/webp";
  }
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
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
        "User-Agent": "SkyBenchValidator/1.0 (+https://skybench.advancedsuperintelligence.workers.dev)",
        ...(init.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAndValidateLiveWorld(opts: {
  manifest_url?: string;
  manifest?: WorldManifestInput;
  fetcher?: WorldFetchFn;
}): Promise<{ ok: true; bundle: ValidatedWorldBundle } | { ok: false; errors: string[] }> {
  const fetcher = opts.fetcher || fetch;
  const errors: string[] = [];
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

  const parsed = validateManifestFields(rawManifest);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const m = parsed.data;

  // Derive default manifest_url if submitted inline
  if (!manifestUrlStr) {
    const base = m.world_url.endsWith("/") ? m.world_url : m.world_url.replace(/\/[^/]*$/, "/");
    manifestUrlStr = new URL("world.json", base).toString();
  }

  // 1. Fetch live world HTML & inspect framing headers + byte budget
  const t0 = Date.now();
  let htmlText = "";
  let httpStatus = 0;
  try {
    const wRes = await fetchWithTimeout(m.world_url, {}, fetcher);
    httpStatus = wRes.status;
    if (!wRes.ok) {
      errors.push(`world_url returned HTTP ${wRes.status} (world must be online and return 200 OK).`);
    } else {
      errors.push(...checkFrameHeaders(wRes.headers));
      const buf = new Uint8Array(await wRes.arrayBuffer());
      if (buf.byteLength > MAX_WORLD_HTML_BYTES + 4096) {
        errors.push(
          `world_url payload is ${(buf.byteLength / 1024).toFixed(1)} KB, exceeding the 128 KB SkyBench limit.`
        );
      } else {
        htmlText = new TextDecoder("utf-8", { fatal: false }).decode(buf);
      }
    }
  } catch (err) {
    errors.push(`Failed to reach world_url: ${(err as Error).message}`);
  }
  const latencyMs = Math.max(1, Date.now() - t0);

  let htmlInspect: ReturnType<typeof inspectHtmlPayload> | null = null;
  if (htmlText) {
    htmlInspect = inspectHtmlPayload(htmlText);
    if (!htmlInspect.ok) errors.push(...htmlInspect.errors);
  }

  // 2. Fetch live preview image & verify <= 25 KB real WebP/PNG/JPG
  let previewMime = "image/webp";
  let previewB64 = "";
  let previewBytes = 0;
  try {
    const pRes = await fetchWithTimeout(m.preview_url, {}, fetcher);
    if (!pRes.ok) {
      errors.push(`preview_url returned HTTP ${pRes.status}.`);
    } else {
      const pBuf = new Uint8Array(await pRes.arrayBuffer());
      previewBytes = pBuf.byteLength;
      if (previewBytes < 200) {
        errors.push(`preview_url image is too small (${previewBytes} bytes).`);
      } else if (previewBytes > MAX_PREVIEW_BYTES) {
        errors.push(
          `preview_url image is ${(previewBytes / 1024).toFixed(1)} KB, exceeding the 25.0 KB SkyBench preview cap. Compress to WebP <= 25 KB.`
        );
      }
      const detected = detectImageMime(pBuf);
      if (!detected) {
        errors.push("preview_url must be a valid WebP (recommended), PNG, or JPEG image.");
      } else {
        previewMime = detected;
        previewB64 = bytesToBase64(pBuf);
      }
    }
  } catch (err) {
    errors.push(`Failed to fetch preview_url: ${(err as Error).message}`);
  }

  if (errors.length > 0 || !htmlInspect) {
    return { ok: false, errors };
  }

  const contentHash = (await sha256Hex(htmlText)).slice(0, 24);
  return {
    ok: true,
    bundle: {
      slug: m.slug,
      title: m.title,
      tagline: m.tagline,
      description: m.description,
      world_url: m.world_url,
      manifest_url: manifestUrlStr,
      preview_url: m.preview_url,
      preview_mime: previewMime,
      preview_b64: previewB64,
      preview_bytes: previewBytes,
      video_url: m.video_url,
      builder_handle: m.builder_handle,
      ai_company: m.ai_company,
      model_name: m.model_name,
      thinking_level: m.thinking_level,
      release_version: m.release_version,
      world_bytes: htmlInspect.world_bytes,
      is_pure_64kb: htmlInspect.is_pure_64kb,
      uses_external_cdn: htmlInspect.uses_external_cdn,
      cdn_libs: htmlInspect.cdn_libs,
      controls_hint: m.controls_hint,
      tags: m.tags,
      content_hash: contentHash,
      http_status: httpStatus,
      latency_ms: latencyMs,
    },
  };
}

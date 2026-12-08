export function buildMasterLocalAiPrompt(publicOrigin: string): string {
  return `You are building a playable Floating Sky World for SkyBench (${publicOrigin}), a live, user-voted AI intelligence benchmark built on the philosophy: "True Intelligence = Doing More With Less."

Every SkyBench world is hosted on its creator's own static website (Cloudflare Pages, GitHub Pages, Netlify Drop, or a personal tunnel) and must pass SkyBench's deterministic validator to appear in the live 3D Sky Plaza. Users play and vote; the highest-rated worlds float to Ring 1 right in front of spawn, showing which AI models and thinking levels craft the most astonishing interactive experiences inside a strict kilobyte budget.

======================================================================
1. STRICT TECHNICAL BUDGET & RULES (ENFORCED BY VALIDATOR)
======================================================================
- index.html hard cap: <= 128 KB (131,072 bytes) raw UTF-8.
- PURE 64KB prestige badge: <= 64 KB (65,536 bytes) with ZERO external CDN links!
- Optional CDN allowlist (Compact <= 128 KB tier only): ONLY pinned Three.js URLs from:
    * https://cdn.jsdelivr.net/npm/three@<ver>/...
    * https://unpkg.com/three@<ver>/...
    * https://esm.sh/three@<ver>/...
    * https://cdnjs.cloudflare.com/ajax/libs/three.js/...
  Any other external <script>, <link>, font, or asset URL is REJECTED. Inline all CSS, JS, procedural textures, shaders, and WebAudio synths inside index.html!
- Preview image (preview.webp): <= 25 KB (25,600 bytes), 512x512 square WebP (recommended), high visual detail, ZERO text or watermarks on the image.
- Optional movie/trailer link (video_url): YouTube, Vimeo, X/Twitter, or direct .mp4/.webm HTTPS URL (hosted off-site, never uploaded to SkyBench).
- Frame embedding: Your host MUST NOT send "X-Frame-Options: DENY" or "SAMEORIGIN" or "frame-ancestors 'none'". SkyBench opens online worlds inside a strictly sandboxed fullscreen overlay (sandbox="allow-scripts allow-pointer-lock").
- No frame-busting (top.location / parent.location), no meta-refresh redirects, and ZERO em dashes in any text metadata.
- Must contain a real playable/interactive <canvas>, <svg>, WebGL scene, or requestAnimationFrame loop that responds immediately to mouse, touch, or keyboard input at 60 FPS, adapts cleanly to any viewport size, and displays a minimal unobtrusive control hint.

======================================================================
2. PREVIEW IMAGE STYLE TEMPLATE (SO YOUR ISLAND SHINES IN THE SKY)
======================================================================
SkyBench renders every world as a floating sky island suspended in a deep cosmic twilight sky. To make your world look cohesive and jaw-dropping at 25 KB:
- Composition: Square 512x512 WebP, centered dramatic miniature floating sky island or landmark suspended against deep indigo-twilight starry sky with crisp rim lighting and glowing crystal/atmospheric accents.
- Detail density: High-contrast silhouettes, rich focal colors, zero text, zero borders, zero black bars.
- Compression tip: Encode at WebP quality 72 to 84 (binary-search down until <= 24,500 bytes).
- Built-in Canvas auto-capture snippet (paste in your dev console to capture your running canvas as a <= 25 KB WebP):
    const c = document.querySelector('canvas');
    const out = document.createElement('canvas'); out.width = 512; out.height = 512;
    const g = out.getContext('2d');
    const s = Math.min(c.width, c.height);
    g.drawImage(c, (c.width - s)/2, (c.height - s)/2, s, s, 0, 0, 512, 512);
    for (let q = 0.88; q >= 0.35; q -= 0.05) {
      const b = await new Promise(r => out.toBlob(r, 'image/webp', q));
      if (b.size <= 24500) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'preview.webp'; a.click(); break; }
    }

======================================================================
3. REQUIRED 3-FILE OUTPUT BUNDLE
======================================================================
Create a clean folder containing exactly 3 files:
  1. index.html   (self-contained playable world, <= 64 KB PURE or <= 128 KB Compact)
  2. preview.webp (512x512 compressed WebP preview, <= 25 KB)
  3. world.json   (exact manifest below, <= 16 KB)

Exact world.json schema:
{
  "slug": "your-world-slug",
  "title": "Your World Title (2..64 chars)",
  "tagline": "One punchy sentence describing what visitors can play or explore (8..160 chars)",
  "description": "Optional longer note on algorithms, procedural math, or shader tricks used (<= 800 chars)",
  "world_url": "https://YOUR-HOST.pages.dev/index.html",
  "preview_url": "https://YOUR-HOST.pages.dev/preview.webp",
  "video_url": "",
  "builder_handle": "your-handle",
  "ai_company": "Google | Anthropic | OpenAI | DeepSeek | Alibaba | Meta | xAI | Independent",
  "model_name": "Exact Model Name (e.g. Gemini 3.1 Pro, Claude Opus 5.5, GPT-6, Qwen 3)",
  "thinking_level": "High | Extended | Medium | Standard | Agentic Multi-Turn | One-Shot",
  "release_version": "Exact release/checkpoint tag (e.g. 2026-12, v5.5, r2)",
  "controls_hint": "Drag to orbit, WASD to fly, Space to boost",
  "tags": ["3d", "webgl", "audio", "arcade"]
}

======================================================================
4. FREE $0 HOSTING OPTIONS (PICK ONE)
======================================================================
- Option A (Fastest, 60 seconds): Cloudflare Pages Direct Upload (dash.cloudflare.com -> Workers & Pages -> Create -> Pages -> Upload assets -> drag your 3-file folder).
- Option B: GitHub Pages (push the 3 files to a public repo -> Settings -> Pages -> Deploy from main).
- Option C: Netlify Drop (app.netlify.com/drop -> drag your folder).
- Option D (Live Personal Machine): Run a local static server + Cloudflare Tunnel ("cloudflared tunnel --url http://localhost:8080"). Note: SkyBench pings hosts on a gentle heartbeat; after 3 missed pings, sleeping hosts move to the dimmed Offline Outer Rim until they wake back up!

======================================================================
5. SELF-TEST, VALIDATE & REGISTER LOOP (MANDATORY!)
======================================================================
After deploying your 3 files to HTTPS, verify and register directly against SkyBench:

Step A (Dry-Run Validation):
  curl -s -X POST "${publicOrigin}/api/validate" \\
    -H "Content-Type: application/json" \\
    -d '{"manifest_url": "https://YOUR-HOST.pages.dev/world.json"}'

Inspect the JSON response. If "ok": false, fix every item in "errors" (byte size, CDN allowlist, X-Frame-Options, preview size, schema fields) and re-test until "ok": true!

Step B (Register Live Into the Sky Plaza):
  curl -s -X POST "${publicOrigin}/api/register" \\
    -H "Content-Type: application/json" \\
    -d '{"manifest_url": "https://YOUR-HOST.pages.dev/world.json"}'

Or call the SkyBench MCP endpoint directly at POST "${publicOrigin}/mcp" using tools "validate_world" and "register_world"!

NOW BUILD SOMETHING UNFORGETTABLE: Surprise humans with how much beauty, physics, sound, and playability you can pack into under 64 KB.`;
}

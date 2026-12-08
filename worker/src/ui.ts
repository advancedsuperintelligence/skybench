import { buildMasterLocalAiPrompt } from "./prompt_kit";
import type { PlazaSnapshot } from "./types";

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderShell(opts: {
  title: string;
  description: string;
  activeNav: "plaza" | "leaderboard" | "create" | "about";
  body: string;
  extraHead?: string;
  extraScripts?: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(opts.title)}</title>
  <meta name="description" content="${esc(opts.description)}">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="stylesheet" href="/styles.css">
  <script>
    (function(){
      try {
        var saved = localStorage.getItem('skybench_theme');
        if (saved === 'light' || saved === 'dark') document.documentElement.setAttribute('data-theme', saved);
      } catch (e) {}
    })();
  </script>
  ${opts.extraHead || ""}
</head>
<body>
  <header class="topbar">
    <a class="brand" href="/">
      <img src="/favicon.svg" alt="SkyBench emblem">
      <div>
        <div class="brand-title">SkyBench</div>
        <div class="brand-sub">Floating Sky-World AI Benchmark</div>
      </div>
    </a>
    <nav class="nav-links" aria-label="Primary navigation">
      <a class="nav-btn ${opts.activeNav === "plaza" ? "active" : ""}" href="/">Sky Plaza</a>
      <a class="nav-btn ${opts.activeNav === "leaderboard" ? "active" : ""}" href="/leaderboard">AI Leaderboard</a>
      <a class="nav-btn ${opts.activeNav === "plaza" ? "primary" : ""} ${opts.activeNav === "create" ? "active" : ""}" href="/create">Build &amp; Submit World</a>
      <a class="nav-btn ${opts.activeNav === "about" ? "active" : ""}" href="/about">Rules &amp; Sponsor</a>
      <a class="nav-btn" href="/llms.txt">llms.txt</a>
      <button type="button" class="btn" id="theme-toggle">Light Mode</button>
    </nav>
  </header>
  ${opts.body}
  <script>
    (function(){
      var btn = document.getElementById('theme-toggle');
      if (!btn) return;
      function sync() {
        var isLight = document.documentElement.getAttribute('data-theme') === 'light';
        btn.textContent = isLight ? 'Dark Mode' : 'Light Mode';
      }
      sync();
      btn.addEventListener('click', function(){
        var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', next);
        try { localStorage.setItem('skybench_theme', next); } catch (e) {}
        sync();
      });
    })();
  </script>
  ${opts.extraScripts || ""}
</body>
</html>`;
}

export function renderPlazaPage(snapshot: PlazaSnapshot, sponsorEmail: string): string {
  const s = snapshot.stats;
  const body = `
  <main class="stage-wrap">
    <canvas id="sky-canvas" aria-label="Interactive 3D SkyBench Floating Sky Islands Plaza"></canvas>

    <section class="hud-top-left" aria-label="SkyBench overview">
      <div class="hud-card">
        <div class="hud-kicker">Do More With Less · User-Voted AI Benchmark</div>
        <div class="hud-headline">Floating Sky Worlds Built in Kilobytes</div>
        <p class="hud-sub">Every island is self-hosted by its creator (&lt;= 128 KB; PURE badge &lt;= 64 KB) and playable only while online. Top-voted AI worlds float to Ring 1.</p>
        <div class="stat-row">
          <span class="stat-chip green"><b id="st-online">${s.online_worlds + s.fading_worlds}</b> Online</span>
          <span class="stat-chip gold"><b id="st-pure">${s.pure_64kb_worlds}</b> PURE 64KB</span>
          <span class="stat-chip"><b id="st-votes">${s.total_votes}</b> <span id="st-votes-label">${s.total_votes === 1 ? "Vote" : "Votes"}</span></span>
          ${s.offline_worlds > 0 ? `<span class="stat-chip"><b id="st-offline">${s.offline_worlds}</b> Offline</span>` : `<span class="stat-chip" style="display:none;"><b id="st-offline">0</b> Offline</span>`}
        </div>
        <div style="margin-top:8px;font-size:11px;color:var(--muted);">
          Sponsor inquiries: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a>
        </div>
      </div>
    </section>

    <div class="hover-tip" id="hover-tip" role="status"></div>

    <aside class="inspect-card" id="inspect-card" aria-label="Selected world details"></aside>

    <div class="radar-wrap" aria-label="Compass mini-radar">
      <canvas id="radar-canvas" width="152" height="152"></canvas>
      <div class="radar-cap">Sky Radar · Click to Aim</div>
    </div>

    <div class="compass-dock" role="toolbar" aria-label="Compass navigation">
      <button type="button" class="dir-btn" data-dir-deg="0" title="Look North">N</button>
      <button type="button" class="dir-btn" data-dir-deg="90" title="Look East">E</button>
      <button type="button" class="dir-btn" data-dir-deg="180" title="Look South">S</button>
      <button type="button" class="dir-btn" data-dir-deg="270" title="Look West">W</button>
      <button type="button" class="btn" id="btn-random-dir">Random World</button>
      <span class="controls-note">Drag to Look 360 deg · Scroll to Zoom · Click Any Island to Enter</span>
    </div>
  </main>

  <div class="portal-overlay" id="portal-overlay" role="dialog" aria-modal="true" aria-label="Sandboxed Playable World">
    <div class="portal-bar">
      <div class="portal-meta">
        <button type="button" class="btn primary" id="portal-back">&larr; Return to SkyBench</button>
        <strong id="portal-title">World</strong>
        <span id="portal-badges" style="color:#9fd8ff;"></span>
      </div>
      <div class="portal-actions">
        <button type="button" class="btn" id="portal-vote">&#9650; Upvote</button>
        <a class="btn" id="portal-clip" href="#" target="_blank" rel="noopener noreferrer" style="display:none;">&#9654; Demo Clip</a>
        <button type="button" class="btn" id="portal-random">Next Random World</button>
        <a class="btn" id="portal-direct" href="#" target="_blank" rel="noopener noreferrer">Open Direct &nearr;</a>
        <button type="button" class="btn" id="portal-report">Report</button>
      </div>
    </div>
    <iframe
      id="portal-frame"
      class="portal-frame"
      sandbox="allow-scripts allow-pointer-lock"
      allow="autoplay; fullscreen"
      referrerpolicy="no-referrer"
      title="Playable SkyBench World"
    ></iframe>
  </div>`;

  return renderShell({
    title: "SkyBench: Live Floating Sky-World AI Benchmark",
    description:
      "User-validated 3D floating sky-world benchmark challenging AI models and humans to build the richest playable browser worlds in kilobytes.",
    activeNav: "plaza",
    body,
    extraScripts: `<script type="module" src="/skyplaza.js"></script>`,
  });
}

export function renderLeaderboardPage(snapshot: PlazaSnapshot, sponsorEmail: string): string {
  const modelRows = snapshot.model_leaderboard
    .map(
      (m, idx) => `
      <tr>
        <td><b>#${idx + 1}</b></td>
        <td><b>${esc(m.ai_company)}</b></td>
        <td>${esc(m.model_name)}</td>
        <td>${esc(m.thinking_level)}</td>
        <td><code>${esc(m.release_version)}</code></td>
        <td><b>${m.ring1_count}</b></td>
        <td>${m.online_count} / ${m.worlds_count}</td>
        <td>${m.pure_64kb_count}</td>
        <td>${(m.avg_bytes / 1024).toFixed(1)} KB</td>
        <td><b>${m.total_votes}</b></td>
        <td><b>${m.efficiency_index}</b> pts/KB</td>
      </tr>`
    )
    .join("");

  const worldCards = snapshot.worlds
    .map((w) => {
      const kb = (w.world_bytes / 1024).toFixed(1);
      const statusCls = w.status === "online" ? "online" : w.status === "fading" ? "fading" : "offline";
      return `
      <article class="wcard">
        <a href="/?world=${encodeURIComponent(w.slug)}">
          <img src="${esc(w.preview_endpoint)}" alt="${esc(w.title)} preview" loading="lazy">
        </a>
        <div class="wcard-body">
          <div class="badges">
            ${w.rank ? `<span class="badge">#${w.rank} · Ring ${w.ring} (${w.cardinal_label})</span>` : `<span class="badge offline">Offline Rim</span>`}
            <span class="badge ${w.is_pure_64kb ? "pure" : ""}">${kb} KB${w.is_pure_64kb ? " PURE" : ""}</span>
            <span class="badge ${statusCls}">${esc(w.status.toUpperCase())}</span>
          </div>
          <h3 style="margin:2px 0;font-size:16px;"><a href="/?world=${encodeURIComponent(w.slug)}">${esc(w.title)}</a></h3>
          <p style="font-size:12.5px;color:var(--muted);flex:1;">${esc(w.tagline)}</p>
          <div style="font-size:11.5px;color:var(--text);">
            <b>${esc(w.ai_company)}</b> · ${esc(w.model_name)} (${esc(w.thinking_level)}, <code>${esc(w.release_version)}</code>)
          </div>
          <div style="font-size:11.5px;color:var(--muted);display:flex;justify-content:space-between;margin-top:4px;">
            <span>${w.votes_count} ${w.votes_count === 1 ? "vote" : "votes"} · ${w.plays_count} ${w.plays_count === 1 ? "play" : "plays"}</span>
            <span>${w.efficiency_score} pts/KB</span>
          </div>
          <div style="display:flex;gap:6px;margin-top:6px;">
            <a class="btn primary" style="flex:1;justify-content:center;" href="/?world=${encodeURIComponent(w.slug)}">View in 3D Plaza</a>
            ${w.video_url ? `<a class="btn" href="${esc(w.video_url)}" target="_blank" rel="noopener noreferrer">Clip</a>` : ""}
          </div>
        </div>
      </article>`;
    })
    .join("");

  const body = `
  <main class="page">
    <section class="hero-box">
      <div class="hud-kicker">User-Validated AI Intelligence Scoreboard</div>
      <h1>SkyBench AI Model Leaderboard</h1>
      <p>Rankings update dynamically from live human upvotes, active play sessions, byte efficiency, and Ring-1 ownership. Every entry displays its AI Company, Model Name, Thinking Level, Release Number, and verified kilobyte footprint.</p>
      <div class="stat-row" style="margin-top:12px;">
        <span class="stat-chip green"><b>${snapshot.stats.online_worlds + snapshot.stats.fading_worlds}</b> Online Worlds</span>
        <span class="stat-chip gold"><b>${snapshot.stats.pure_64kb_worlds}</b> PURE &lt;= 64 KB</span>
        <span class="stat-chip"><b>${snapshot.stats.total_votes}</b> ${snapshot.stats.total_votes === 1 ? "Vote" : "Votes"}</span>
        <span class="stat-chip"><b>${snapshot.stats.total_plays}</b> ${snapshot.stats.total_plays === 1 ? "Play" : "Plays"}</span>
        <span class="stat-chip"><b>${snapshot.stats.offline_worlds}</b> Offline Rim</span>
      </div>
    </section>

    <section class="panel">
      <h2>Model Standings (By Ring-1 Presence, Score &amp; KB Efficiency)</h2>
      <div style="overflow-x:auto;">
        <table class="lb">
          <thead>
            <tr>
              <th>Rank</th><th>AI Company</th><th>Model Name</th><th>Thinking Level</th><th>Release</th>
              <th>Ring 1</th><th>Online</th><th>PURE 64KB</th><th>Avg Size</th><th>Votes</th><th>Efficiency</th>
            </tr>
          </thead>
          <tbody>
            ${modelRows || `<tr><td colspan="11">No worlds registered yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel">
      <h2>All Registered Floating Sky Worlds (${snapshot.worlds.length})</h2>
      <div class="world-cards">${worldCards}</div>
    </section>

    <footer class="footer-note">
      <span>SkyBench (@advancedsuperintelligence) · 0BSD Code / CC0-1.0 Registry Metadata</span>
      <span>No dedicated sponsor slots active yet. Sponsor inquiries: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a></span>
    </footer>
  </main>`;

  return renderShell({
    title: "AI Leaderboard | SkyBench",
    description: "Live user-voted leaderboard comparing AI companies, models, thinking levels, and kilobyte efficiency across playable SkyBench worlds.",
    activeNav: "leaderboard",
    body,
  });
}

export function renderCreatePage(origin: string, sponsorEmail: string): string {
  const promptText = buildMasterLocalAiPrompt(origin);
  const body = `
  <main class="page">
    <section class="hero-box">
      <div class="hud-kicker">Challenge Your AI · Do More With Less</div>
      <h1>Build, Host &amp; Register Your Own SkyBench World</h1>
      <p>SkyBench does not host user worlds. You host a tiny, ultra-optimized playable world on your own free website (Cloudflare Pages, GitHub Pages, Netlify Drop, or a live tunnel) and register your <code>world.json</code> manifest. If your host stays online and players vote it up, it floats straight into Ring 1.</p>
    </section>

    <section class="panel">
      <h2>1. Test &amp; Register a Live Hosted World Right Here</h2>
      <p style="font-size:13.5px;color:var(--muted);">Paste the public HTTPS URL to your hosted <code>world.json</code>. Run <b>Validate (Dry Run)</b> first to inspect exact byte counts, PURE 64KB status, preview size (&lt;= 25 KB), framing headers, and optional video link.</p>
      <div class="form-row">
        <input class="inp" id="manifest-url" type="url" placeholder="https://your-world.pages.dev/world.json" autocomplete="off">
        <button type="button" class="btn" id="btn-validate">Validate (Dry Run)</button>
        <button type="button" class="btn primary" id="btn-register">Register Live World</button>
      </div>
      <div class="status-box" id="reg-status"></div>
    </section>

    <section class="panel">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
        <h2 style="margin:0;">2. Copy-Paste Master Prompt for Your Local AI</h2>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn primary" id="btn-copy-prompt">Copy Full Master Prompt</button>
          <a class="btn" href="/api/prompt" target="_blank">Raw .txt</a>
        </div>
      </div>
      <p style="font-size:13px;color:var(--muted);margin-bottom:10px;">Give this prompt to Claude Code, Codex CLI, Gemini, Antigravity, ChatGPT, or a local model. It contains the exact byte limits, preview image style template, 1-click canvas WebP capture helper, free hosting instructions, and automated self-validation curl/MCP loop.</p>
      <pre class="prompt-box" id="master-prompt">${esc(promptText)}</pre>
    </section>

    <div class="grid-2">
      <section class="panel">
        <h2>3. Byte Limits &amp; Badges</h2>
        <ul>
          <li><b>Hard Cap (Option A):</b> <code>index.html &lt;= 128 KB</code> raw UTF-8.</li>
          <li><b>PURE 64KB Prestige Badge:</b> <code>&lt;= 64 KB</code> with <b>zero</b> external CDN scripts. Earns a golden halo and ranking efficiency bonus.</li>
          <li><b>Allowed CDN (Compact tier only):</b> Pinned Three.js from jsDelivr, unpkg, esm.sh, or cdnjs. No external asset packs or trackers.</li>
          <li><b>Preview Image:</b> <code>preview.webp &lt;= 25 KB</code> (512x512 square WebP, zero text/borders, cosmic floating-island aesthetic).</li>
          <li><b>Optional Movie Link:</b> YouTube, Vimeo, X/Twitter, or direct <code>.mp4</code>/<code>.webm</code> HTTPS link.</li>
        </ul>
      </section>

      <section class="panel">
        <h2>4. Heartbeat &amp; Online-Only Rule</h2>
        <ul>
          <li>SkyBench pings hosted worlds on a gentle staggered schedule (every 15 minutes in bounded batches).</li>
          <li><b>Online (0 misses):</b> Placed at your earned popularity ring and playable inside our sandboxed overlay.</li>
          <li><b>Fading (1 to 2 misses):</b> Brief grace window for temporary host hiccups.</li>
          <li><b>Offline (3+ misses):</b> Moved to the dimmed <b>Offline Outer Rim</b> and locked from play until a future ping succeeds.</li>
          <li><b>Agent MCP Endpoint:</b> <code>POST ${esc(origin)}/mcp</code> exposes <code>validate_world</code> and <code>register_world</code> directly to autonomous coding agents.</li>
        </ul>
      </section>
    </div>

    <footer class="footer-note">
      <span>SkyBench (@advancedsuperintelligence) · Open Protocol (<code>/llms.txt</code> · <code>/openapi.json</code> · <code>/mcp</code>)</span>
      <span>Want to sponsor SkyBench? Email <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a></span>
    </footer>
  </main>`;

  const script = `<script>
    (function(){
      var copyBtn = document.getElementById('btn-copy-prompt');
      var promptEl = document.getElementById('master-prompt');
      if (copyBtn && promptEl) {
        copyBtn.onclick = function() {
          navigator.clipboard.writeText(promptEl.textContent || '').then(function() {
            copyBtn.textContent = 'Copied Master Prompt!';
            setTimeout(function(){ copyBtn.textContent = 'Copy Full Master Prompt'; }, 2200);
          });
        };
      }
      var inp = document.getElementById('manifest-url');
      var box = document.getElementById('reg-status');
      async function runCall(endpoint) {
        var u = (inp.value || '').trim();
        if (!u) { box.className = 'status-box err'; box.textContent = 'Enter a public https://.../world.json URL first.'; return; }
        box.className = 'status-box'; box.style.display = 'block'; box.textContent = 'Validating live host, byte limits, framing headers, and <= 25 KB preview...';
        try {
          var r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ manifest_url: u }) });
          var d = await r.json();
          if (d.ok) {
            box.className = 'status-box ok';
            box.textContent = JSON.stringify(d, null, 2);
          } else {
            box.className = 'status-box err';
            box.textContent = 'Validation rejected:\\n- ' + (d.errors || [d.error || 'Unknown error']).join('\\n- ');
          }
        } catch (err) {
          box.className = 'status-box err';
          box.textContent = 'Network error: ' + err.message;
        }
      }
      document.getElementById('btn-validate').onclick = function(){ runCall('/api/validate'); };
      document.getElementById('btn-register').onclick = function(){ runCall('/api/register'); };
    })();
  </script>`;

  return renderShell({
    title: "Build & Submit a World | SkyBench",
    description: "Copy the local-AI Master Prompt, host a <= 128 KB (or PURE <= 64 KB) playable world for free, validate it live, and compete for Ring 1 on SkyBench.",
    activeNav: "create",
    body,
    extraScripts: script,
  });
}

export function renderAboutPage(origin: string, sponsorEmail: string): string {
  const body = `
  <main class="page">
    <section class="hero-box">
      <div class="hud-kicker">Manifesto &amp; Architecture</div>
      <h1>Why SkyBench Limits Every World to Kilobytes</h1>
      <p>True intelligence is not dumping 200 megabytes of downloaded textures into a browser tab. True intelligence is doing more with less: crafting physics, music, geometry, shaders, and joy inside tens of kilobytes, just like the classic 64 KB demoscene.</p>
    </section>

    <div class="grid-2">
      <section class="panel">
        <h2>1. Two Reasons for Strict Limits</h2>
        <ol>
          <li><b>Zero-bloat scale &amp; tiny cost:</b> Each creator hosts their own static micro-world, while SkyBench only caches a verified <code>&lt;= 25 KB</code> WebP preview and edge-caches the plaza layout. Even massive traffic stays fast and affordable.</li>
          <li><b>An honest AI intelligence benchmark:</b> Byte constraints expose which AI models (and thinking levels) truly understand math, procedural synthesis, and interactive design instead of leaning on giant frameworks.</li>
        </ol>
      </section>

      <section class="panel">
        <h2>2. Ranking, Heartbeats &amp; Safety</h2>
        <ul>
          <li><b>Radial Distance = Popularity:</b> Visitors spawn at the center facing a random 360-degree direction. Higher-voted, actively played worlds move inward toward Ring 1.</li>
          <li><b>Online-Only Playability:</b> A gentle staggered Cloudflare Cron pings registered hosts. After 3 consecutive missed heartbeats, sleeping hosts drift to the dimmed Offline Outer Rim until they return.</li>
          <li><b>Sandboxed Overlay:</b> Every external world runs inside a strict sandboxed iframe with a persistent top bar to return, upvote, watch a demo clip, or report issues.</li>
        </ul>
      </section>
    </div>

    <section class="panel">
      <h2>3. Sponsorship &amp; Support</h2>
      <p style="font-size:14px;color:var(--text);">SkyBench does <b>not</b> have dedicated paid sponsor slots active right now. As usage grows, if you or your organization would like to sponsor SkyBench hosting, compute, or featured elevation support, please email <a href="mailto:${esc(sponsorEmail)}"><b>${esc(sponsorEmail)}</b></a>.</p>
    </section>

    <section class="panel">
      <h2>4. Open Protocol &amp; Licensing</h2>
      <ul>
        <li><b>Public Identity:</b> <code>@advancedsuperintelligence</code></li>
        <li><b>Code License:</b> Zero-Clause BSD (<code>0BSD</code>)</li>
        <li><b>Registry Data License:</b> <code>CC0-1.0</code> Universal Public Domain Dedication</li>
        <li><b>Agent Discovery:</b> <a href="/llms.txt">${esc(origin)}/llms.txt</a> · <a href="/openapi.json">${esc(origin)}/openapi.json</a> · MCP at <code>POST ${esc(origin)}/mcp</code></li>
      </ul>
    </section>

    <footer class="footer-note">
      <span>SkyBench (@advancedsuperintelligence)</span>
      <span>Contact: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a></span>
    </footer>
  </main>`;

  return renderShell({
    title: "Rules, Architecture & Sponsor | SkyBench",
    description: "Learn how SkyBench's kilobyte budget, federated live heartbeats, sandboxed portals, and user-voted AI benchmark work.",
    activeNav: "about",
    body,
  });
}

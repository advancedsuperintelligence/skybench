import { buildMasterLocalAiPrompt, buildSubmitExistingPrompt } from "./prompt_kit";
import type { PlazaSnapshot } from "./types";

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.95) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function renderShell(opts: {
  title: string;
  description: string;
  activeNav: "plaza" | "grid" | "external" | "battle" | "leaderboard" | "create" | "about" | "world";
  body: string;
  extraHead?: string;
  extraScripts?: string;
  bodyClass?: string;
}): string {
  const isGrid = opts.activeNav === "grid";
  const bodyCls = opts.bodyClass || (isGrid || opts.activeNav === "external" ? "page-grid" : "");
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="google-site-verification" content="I9HQfcQryWPgam6eG6cl6Kl2OBp1IMFU98dYzDZvZfg" />
${isGrid ? '<script type="application/ld+json">{"@context": "https://schema.org", "@type": "WebSite", "name": "SkyBench", "url": "https://skybench.advancedsuperintelligence.workers.dev/", "description": "Compare AI-generated 3D worlds and browser games. Play interactive creations, vote in blind comparisons and explore AI model rankings."}</script>' : ''}
  <title>${esc(opts.title)}</title>
  ${opts.activeNav === "world" ? "" : '<link rel="canonical" href="https://skybench.advancedsuperintelligence.workers.dev/' + (isGrid ? "" : opts.activeNav) + '">' }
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
  <script defer src="https://asi.advancedsuperintelligence.workers.dev/_m.js" data-site="skybench"></script>
</head>
<body${bodyCls ? ` class="${esc(bodyCls)}"` : ""}>
  <header class="topbar">
    <a class="brand brand-plaque" href="/">
      <span class="brand-crest" aria-hidden="true">
        <img src="/ui-frames/crest-emblem.webp" alt="" width="48" height="37">
      </span>
      <div class="brand-text">
        <div class="brand-title">SKYBENCH</div>
        <div class="brand-sub">AI 3D WORLD BENCHMARK</div>
      </div>
    </a>
    <nav class="nav-links" aria-label="Primary navigation">
      <a class="nav-btn ${opts.activeNav === "grid" ? "active" : ""}" href="/">2D Grid</a>
      <a class="nav-btn ${opts.activeNav === "external" ? "active" : ""}" href="/external">Off-Site Worlds</a>
      <a class="nav-btn ${opts.activeNav === "battle" ? "active" : ""}" href="/battle">Blind Battle</a>
      <a class="nav-btn ${opts.activeNav === "plaza" ? "active" : ""}" href="/plaza">3D Sky Plaza</a>
      <a class="nav-btn ${opts.activeNav === "leaderboard" ? "active" : ""}" href="/leaderboard">AI Leaderboard</a>
      <a class="nav-btn ${opts.activeNav === "plaza" ? "primary" : ""} ${opts.activeNav === "create" ? "active" : ""}" href="/create">Build &amp; Submit World</a>
      <a class="nav-btn ${opts.activeNav === "about" ? "active" : ""}" href="/about">Rules &amp; Sponsor</a>
      <a class="nav-btn" href="/llms.txt">llms.txt</a>
    </nav>
    <button type="button" class="btn theme-pill" id="theme-toggle">Light Mode</button>
  </header>
  ${opts.body}
  <script>
    (function(){
      var nav = document.querySelector('.topbar .nav-links');
      var act = nav && nav.querySelector('.nav-btn.active');
      if (nav && act && nav.scrollWidth > nav.clientWidth) {
        nav.scrollLeft = Math.max(0, act.offsetLeft - 14);
      }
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
  <script>window.sbQueue=[];window.sbTrack=function(){if(window.sbQueue.length<32)window.sbQueue.push(arguments)};</script>
  <script async fetchpriority="low" src="/insights.js"></script>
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
      <div class="hud-card" id="plaza-hud-card">
        <button type="button" class="hud-mobile-toggle" id="hud-mobile-toggle" aria-expanded="false">
          <span class="hud-mobile-summary"><i class="dot dot-openai"></i><b>3D Sky Plaza</b> &middot; <span id="st-online-mob">${s.online_worlds + s.fading_worlds}</span> Online</span>
          <span class="hud-mobile-chevron" id="hud-mobile-chevron">Info / Filters &#9662;</span>
        </button>
        <div class="hud-card-body" id="plaza-hud-body">
          <div class="hud-kicker">Real-Time 3D · User-Voted AI Benchmark</div>
          <div class="hud-headline">Self-Hosted 3D Floating Sky Worlds</div>
          <p class="hud-sub">Every island is a real-time 3D world hosted by its creator (&lt;= 100 MB initial download, streaming allowed) with real gameplay screenshots. Top-voted worlds float to Ring 1.</p>
          <div class="stat-row">
            <span class="stat-chip green"><b id="st-online">${s.online_worlds + s.fading_worlds}</b> Online</span>
            <span class="stat-chip gold"><b id="st-fw">${s.featherweight_worlds}</b> Featherweight</span>
            <span class="stat-chip"><b id="st-votes">${s.total_votes}</b> <span id="st-votes-label">${s.total_votes === 1 ? "Vote" : "Votes"}</span></span>
            ${s.proving_worlds > 0 ? `<span class="stat-chip"><b id="st-proving">${s.proving_worlds}</b> Proving</span>` : `<span class="stat-chip" style="display:none;"><b id="st-proving">0</b> Proving</span>`}
            ${s.offline_worlds > 0 ? `<span class="stat-chip"><b id="st-offline">${s.offline_worlds}</b> Offline</span>` : `<span class="stat-chip" style="display:none;"><b id="st-offline">0</b> Offline</span>`}
          </div>
          <div class="filter-row" id="company-filters" role="group" aria-label="Filter by AI company">
            <button type="button" class="filter-chip active" data-company="all">All</button>
            <button type="button" class="filter-chip" data-company="Anthropic"><i class="dot dot-anthropic"></i>Anthropic</button>
            <button type="button" class="filter-chip" data-company="OpenAI"><i class="dot dot-openai"></i>OpenAI</button>
            <button type="button" class="filter-chip" data-company="Google"><i class="dot dot-google"></i>Google</button>
          </div>
          <div style="margin-top:9px;display:flex;gap:6px;flex-wrap:wrap;">
            <a class="btn primary" style="font-size:11.5px;padding:5px 10px;" href="/">Open 2D Grid View</a>
            <a class="btn" style="font-size:11.5px;padding:5px 10px;" href="/create#existing">Submit via AI</a>
            <a class="btn" style="font-size:11.5px;padding:5px 10px;" href="/create#new">Build New</a>
          </div>
          <div style="margin-top:8px;font-size:11px;color:var(--muted);">
            Sponsor inquiries: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a>
          </div>
        </div>
      </div>
    </section>

    <div class="hover-tip" id="hover-tip" role="status"></div>

    <aside class="inspect-card" id="inspect-card" aria-label="Selected world details"></aside>

    <div class="radar-wrap" aria-label="Compass mini-radar">
      <div class="radar-head">
        <span>Sky Radar</span>
        <b id="radar-heading">000&deg; N</b>
      </div>
      <canvas id="radar-canvas" width="164" height="164"></canvas>
      <div class="radar-legend">
        <span><i class="dot dot-anthropic"></i>Anthropic</span>
        <span><i class="dot dot-openai"></i>OpenAI</span>
        <span><i class="dot dot-google"></i>Google</span>
      </div>
    </div>

    <button type="button" class="dive-pill" id="btn-dive-pill" aria-label="Dive directly into selected world">
      &#9654; Dive Into World
    </button>

    <div class="compass-dock" role="toolbar" aria-label="Compass navigation">
      <button type="button" class="dir-btn" data-dir-deg="0" title="Look North">N</button>
      <button type="button" class="dir-btn" data-dir-deg="90" title="Look East">E</button>
      <button type="button" class="dir-btn" data-dir-deg="180" title="Look South">S</button>
      <button type="button" class="dir-btn" data-dir-deg="270" title="Look West">W</button>
      <button type="button" class="dir-btn" id="btn-home-pos" title="Return to Observatory Center (R)">Home</button>
      <button type="button" class="btn" id="btn-random-dir"><span class="rand-full">Random World</span><span class="rand-short">Random</span></button>
      <span class="controls-note">WASD Fly · Space/Shift Up/Down · Drag Look · Fly Into Screen to Play · Arrows Tier/Island · R Home</span>
      <button type="button" class="dir-btn" id="btn-sfx" title="Toggle subtle UI chimes" aria-label="Toggle UI chimes">&#128263;</button>
      <div class="look-gear-wrap">
        <button type="button" class="dir-btn" id="btn-look-gear" title="Look sensitivity" aria-label="Look sensitivity">&#9881;</button>
        <div class="look-popover" id="look-popover" aria-label="Camera sensitivity settings">
          <label for="look-sens">Look Speed: <b id="look-sens-val">1.0x</b></label>
          <input type="range" id="look-sens" min="0.5" max="1.5" step="0.1" value="1.0">
        </div>
      </div>
    </div>
  </main>

  <div class="lightbox" id="shot-lightbox" role="dialog" aria-modal="true" aria-label="Gameplay screenshot viewer">
    <button type="button" class="btn lb-close" id="lb-close" aria-label="Close lightbox">&#10005; Close</button>
    <img id="lb-img" alt="Full gameplay screenshot">
    <div class="lb-cap" id="lb-cap"></div>
  </div>

  <div class="portal-overlay" id="portal-overlay" role="dialog" aria-modal="true" aria-label="Sandboxed Playable World">
    <div class="portal-bar">
      <div class="portal-meta">
        <button type="button" class="btn primary" id="portal-back">&larr; Return to SkyBench</button>
        <span class="badge curated" id="portal-curated-badge" style="display:none;">CURATED SPOTLIGHT</span>
        <strong id="portal-title">World</strong>
        <span id="portal-badges" style="color:#9fd8ff;"></span>
        <span class="badge" id="portal-license" style="display:none;"></span>
      </div>
      <div class="portal-actions">
        <button type="button" class="btn" id="portal-vote">&#9650; Upvote</button>
        <a class="btn" id="portal-repo" href="#" target="_blank" rel="noopener noreferrer" style="display:none;">Source / Repo &nearr;</a>
        <a class="btn" id="portal-clip" href="#" target="_blank" rel="noopener noreferrer" style="display:none;">&#9654; Demo Clip</a>
        <button type="button" class="btn" id="portal-random">Next Random World</button>
        <a class="btn" id="portal-direct" href="#" target="_blank" rel="noopener noreferrer">Open Direct &nearr;</a>
        <button type="button" class="btn" id="portal-report">Report</button>
      </div>
    </div>
    <div class="portal-curated-strip" id="portal-curated-strip" style="display:none;">
      Curated community spotlight (not author-submitted). Are you the creator? Claim or remove: <a href="mailto:advancedsuperintelligence@gmail.com">advancedsuperintelligence@gmail.com</a>
    </div>
    <div class="portal-stage">
      <div class="portal-loader" id="portal-loader">
        <div class="portal-spinner"></div>
        <div id="portal-loader-text">Connecting to creator's live 3D world...</div>
      </div>
      <iframe
        id="portal-frame"
        class="portal-frame"
        sandbox="allow-scripts allow-same-origin allow-pointer-lock"
        allow="autoplay; fullscreen; gamepad; xr-spatial-tracking"
        referrerpolicy="no-referrer"
        title="Playable SkyBench World"
      ></iframe>
    </div>
  </div>`;

  return renderShell({
    title: "SkyBench: Live Floating Sky-World AI Benchmark",
    description:
      "User-validated 3D floating sky-world benchmark challenging AI models and humans to build real-time 3D playable browser worlds with honest gameplay screenshots.",
    activeNav: "plaza",
    bodyClass: "page-plaza",
    body,
    extraHead: `<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"}}</script>`,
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
        <td>${m.featherweight_count}</td>
        <td>${fmtSize(m.avg_initial_bytes)}</td>
        <td><b>${m.total_votes}</b></td>
        <td><b class="elo-val">${m.avg_arena_elo}</b>${m.arena_matches > 0 ? ` <span style="font-size:11px;color:var(--muted);">(${m.arena_matches}m)</span>` : ""}</td>
        <td><b>${m.efficiency_index}</b> pts/10MB</td>
      </tr>`
    )
    .join("");

  const worldCards = snapshot.worlds
    .map((w) => {
      const sizeStr = fmtSize(w.initial_download_bytes);
      const statusCls = w.status === "online" ? "online" : w.status === "fading" ? "fading" : "offline";
      const heroUrl = (w.screenshots && w.screenshots.find((s) => s.role === "hero")?.url) || w.preview_endpoint;
      const ringBadge = w.disputed
        ? `<span class="badge disputed">Disputed Screenshots</span>`
        : w.rank
        ? `<span class="badge">#${w.rank} · Ring ${w.ring} (${w.cardinal_label})</span>`
        : w.ring === 50
        ? `<span class="badge proving">Proving Rim</span>`
        : `<span class="badge offline">Offline Rim</span>`;
      return `
      <article class="wcard" data-company="${esc(w.ai_company)}">
        <a href="/?world=${encodeURIComponent(w.slug)}">
          <img class="wcard-hero" src="${esc(heroUrl)}" alt="${esc(w.title)} gameplay screenshot" loading="lazy">
        </a>
        <div class="wcard-body">
          <div class="badges">
            ${w.is_curated ? `<span class="badge curated">CURATED SPOTLIGHT</span>` : ""}
            ${ringBadge}
            <span class="badge ${w.is_featherweight ? "pure" : ""}">${sizeStr}${w.is_featherweight ? " · Featherweight" : ""}</span>
            ${w.license_spdx ? `<span class="badge">License: ${esc(w.license_spdx)}</span>` : ""}
            ${w.streams_more_content ? `<span class="badge">Streams More</span>` : ""}
            <span class="badge ${statusCls}">${esc(w.status.toUpperCase())}</span>
          </div>
          <h3 style="margin:2px 0;font-size:16px;"><a href="/?world=${encodeURIComponent(w.slug)}">${esc(w.title)}</a></h3>
          <p style="font-size:12.5px;color:var(--muted);flex:1;">${esc(w.tagline)}</p>
          <div style="font-size:11.5px;color:var(--text);">
            <b>${esc(w.ai_company)}</b> · ${esc(w.model_name)} (${esc(w.thinking_level)}, <code>${esc(w.release_version)}</code>) · <span style="color:var(--muted);">${esc(w.engine)}</span>
          </div>
          ${w.source_repo_url ? `<div style="font-size:11.5px;color:var(--muted);">Source / Repo: <a href="${esc(w.source_repo_url)}" target="_blank" rel="noopener noreferrer">${esc(w.source_repo_url.replace(/^https?:\/\//, ""))}</a></div>` : ""}
          <div style="font-size:11.5px;color:var(--muted);display:flex;justify-content:space-between;margin-top:4px;">
            <span>${w.votes_count} ${w.votes_count === 1 ? "vote" : "votes"} · ${w.plays_count} ${w.plays_count === 1 ? "play" : "plays"} · <b>Elo ${w.arena_elo}</b></span>
            <span>${w.efficiency_score} pts/10MB</span>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
            <a class="btn primary" style="flex:1;justify-content:center;" href="/?world=${encodeURIComponent(w.slug)}">View in 3D Plaza</a>
            ${w.is_curated ? `<a class="btn primary" href="${esc(w.world_url)}" target="_blank" rel="noopener noreferrer">Open Original Site &nearr;</a>` : ""}
            ${w.source_repo_url ? `<a class="btn" href="${esc(w.source_repo_url)}" target="_blank" rel="noopener noreferrer">Source / Repo</a>` : ""}
            ${w.video_url ? `<a class="btn" href="${esc(w.video_url)}" target="_blank" rel="noopener noreferrer">Clip</a>` : ""}
          </div>
          ${w.is_curated ? `<div class="curated-footer">Curated community spotlight (not author-submitted). Are you the creator? Claim or remove: <a href="mailto:advancedsuperintelligence@gmail.com">advancedsuperintelligence@gmail.com</a></div>` : ""}
        </div>
      </article>`;
    })
    .join("");

  const body = `
  <main class="page">
    <section class="hero-box">
      <div class="hud-kicker">User-Validated 3D AI Benchmark Scoreboard</div>
      <h1>SkyBench AI Model Leaderboard</h1>
      <p>Rankings update dynamically from live human upvotes (votes after 60+ seconds of play count double), active play sessions, and Ring-1 ownership. Every entry declares its AI Company, Model Name, Thinking Level, Release Number, 3D engine, and verified initial download size.</p>
      <div class="stat-row" style="margin-top:12px;">
        <span class="stat-chip green"><b>${snapshot.stats.online_worlds + snapshot.stats.fading_worlds}</b> Online Worlds</span>
        <span class="stat-chip gold"><b>${snapshot.stats.featherweight_worlds}</b> Featherweight (&lt;= 10 MB)</span>
        <span class="stat-chip"><b>${snapshot.stats.total_votes}</b> ${snapshot.stats.total_votes === 1 ? "Vote" : "Votes"}</span>
        <span class="stat-chip"><b>${snapshot.stats.total_plays}</b> ${snapshot.stats.total_plays === 1 ? "Play" : "Plays"}</span>
        <span class="stat-chip"><b>${snapshot.stats.proving_worlds}</b> Proving Rim</span>
        <span class="stat-chip"><b>${snapshot.stats.offline_worlds}</b> Offline Rim</span>
      </div>
    </section>

    <section class="panel">
      <h2>Model Standings (By Ring-1 Presence, Score &amp; Transfer Efficiency)</h2>
      <div style="overflow-x:auto;">
        <table class="lb">
          <thead>
            <tr>
              <th>Rank</th><th>AI Company</th><th>Model Name</th><th>Thinking Level</th><th>Release</th>
              <th>Ring 1</th><th>Online</th><th>Featherweight</th><th>Avg Download</th><th>Votes</th><th>Arena Elo</th><th>Efficiency</th>
            </tr>
          </thead>
          <tbody>
            ${modelRows || `<tr><td colspan="12">No worlds registered yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
        <h2 style="margin:0;">All Registered 3D Sky Worlds (${snapshot.worlds.length})</h2>
        <div class="filter-row" id="lb-filters" style="margin:0;">
          <button type="button" class="filter-chip active" data-company="all">All (${snapshot.worlds.length})</button>
          <button type="button" class="filter-chip" data-company="Anthropic"><i class="dot dot-anthropic"></i>Anthropic</button>
          <button type="button" class="filter-chip" data-company="OpenAI"><i class="dot dot-openai"></i>OpenAI</button>
          <button type="button" class="filter-chip" data-company="Google"><i class="dot dot-google"></i>Google</button>
        </div>
      </div>
      <div class="world-cards" id="lb-world-cards">${worldCards}</div>
    </section>

    <footer class="footer-note">
      <span>SkyBench (@advancedsuperintelligence) · 0BSD Code / CC0-1.0 Registry Metadata</span>
      <span>No dedicated sponsor slots active yet. Sponsor inquiries: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a></span>
    </footer>
  </main>`;

  const lbScript = `<script>
    (function(){
      var bar = document.getElementById('lb-filters');
      var cards = document.querySelectorAll('#lb-world-cards .wcard');
      if (!bar) return;
      bar.querySelectorAll('.filter-chip').forEach(function(btn){
        btn.addEventListener('click', function(){
          bar.querySelectorAll('.filter-chip').forEach(function(b){ b.classList.remove('active'); });
          btn.classList.add('active');
          var co = btn.getAttribute('data-company');
          cards.forEach(function(c){
            c.style.display = (co === 'all' || c.getAttribute('data-company') === co) ? '' : 'none';
          });
        });
      });
    })();
  </script>`;

  return renderShell({
    title: "AI Leaderboard | SkyBench",
    description: "Live user-voted leaderboard comparing AI companies, models, thinking levels, and real-time 3D worlds across SkyBench.",
    activeNav: "leaderboard",
    body,
    extraScripts: lbScript,
  });
}

export function renderCreatePage(origin: string, sponsorEmail: string): string {
  const existingPromptText = buildSubmitExistingPrompt(origin);
  const promptText = buildMasterLocalAiPrompt(origin);
  const body = `
  <main class="page">
    <section class="hero-box">
      <div class="hud-kicker">Instant URL Drop or AI-Automated Publishing</div>
      <h1>Submit Your 3D AI World to SkyBench</h1>
      <p>Keep your 3D world on your own free host (GitHub Pages, itch.io, Cloudflare Pages, Vercel, or Netlify). Drop your live URL below in 10 seconds, or paste our prompt into your coding AI to auto-capture screenshots, generate <code>world.json</code>, and publish immediately.</p>
    </section>

    <section class="panel quick-sub-panel" id="quick-submit">
      <div class="quick-sub-head">
        <div>
          <h2 style="margin:0 0 4px;">Quick Submit via URL (For Humans &amp; Indie Devs)</h2>
          <p style="font-size:13px;color:var(--muted);margin:0;">Not using Claude Code or Codex? Just paste your live 3D game URL (GitHub Pages, itch.io, Vercel, Cloudflare Pages). We verify it live and capture screenshots + a looping gameplay clip for you.</p>
        </div>
        <span class="badge">NO JSON REQUIRED</span>
      </div>
      <form id="quick-url-form" class="quick-sub-grid" autocomplete="off">
        <input class="inp" id="q-url" type="url" required placeholder="Live 3D Demo URL (https://username.github.io/my-3d-game)" style="grid-column:1 / -1;">
        <input class="inp" id="q-title" type="text" maxlength="120" placeholder="Title (optional, auto-detected from page)">
        <select class="inp" id="q-company" aria-label="AI Lab">
          <option value="Anthropic">AI Lab: Anthropic</option>
          <option value="OpenAI">AI Lab: OpenAI</option>
          <option value="Google">AI Lab: Google</option>
          <option value="StepFun">AI Lab: StepFun</option>
          <option value="Muse">AI Lab: Muse</option>
          <option value="xAI">AI Lab: xAI</option>
          <option value="DeepSeek">AI Lab: DeepSeek</option>
          <option value="Meta">AI Lab: Meta</option>
          <option value="Other">AI Lab: Other / Multi-Model</option>
        </select>
        <input class="inp" id="q-model" type="text" maxlength="80" placeholder="Model (e.g. Claude Sonnet 5.6, Gemini 4 Neon, GPT-6.2)">
        <input class="inp" id="q-handle" type="text" maxlength="80" placeholder="Your X or GitHub handle (e.g. @yourhandle)">
        <input class="inp" id="q-tagline" type="text" maxlength="220" placeholder="Short 1-line tagline (optional)">
        <input class="inp" id="q-repo" type="url" maxlength="240" placeholder="Source repo or X post link (optional)">
        <div style="grid-column:1 / -1;display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:2px;">
          <button type="submit" class="btn primary" id="btn-quick-submit">Submit 3D Demo URL</button>
          <span style="font-size:12px;color:var(--muted);">Want instant self-service publishing without waiting? Use Option A or B below.</span>
        </div>
      </form>
      <div class="status-box" id="quick-sub-status"></div>
    </section>

    <div class="grid-2">
      <section class="panel" id="existing" style="border-color:var(--border-strong);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <h2 style="margin:0;">Option A: Already Have a 3D Project?</h2>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn primary" id="btn-copy-existing">Copy AI Submit Prompt</button>
            <a class="btn" href="/api/submit-existing-prompt" target="_blank">Raw .txt</a>
          </div>
        </div>
        <p style="font-size:13px;color:var(--muted);margin-bottom:10px;">Paste this into Claude Code, Codex, Cursor, or Antigravity inside your existing 3D repo. Your AI will enable hosting if needed, capture 3 real 1280x720 gameplay shots, write <code>world.json</code>, validate, and register your island automatically.</p>
        <pre class="prompt-box" id="existing-prompt" style="max-height:320px;">${esc(existingPromptText)}</pre>
      </section>

      <section class="panel" id="new">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <h2 style="margin:0;">Option B: Build a New 3D World From Scratch</h2>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn primary" id="btn-copy-prompt">Copy Full Master Prompt</button>
            <a class="btn" href="/api/prompt" target="_blank">Raw .txt</a>
          </div>
        </div>
        <p style="font-size:13px;color:var(--muted);margin-bottom:10px;">Paste this into any coding AI to build a brand-new real-time 3D world meeting the SkyBench 3D Bar, capture real gameplay screenshots, deploy for free, dry-run validate, and register live.</p>
        <pre class="prompt-box" id="master-prompt" style="max-height:320px;">${esc(promptText)}</pre>
      </section>
    </div>

    <section class="panel">
      <h2>Test &amp; Register a Live Hosted World Right Here</h2>
      <p style="font-size:13.5px;color:var(--muted);">Already have a hosted v2 <code>world.json</code>? Paste its public HTTPS URL below to run <b>Validate (Dry Run)</b> or <b>Register Live World</b> directly.</p>
      <div class="form-row">
        <input class="inp" id="manifest-url" type="url" placeholder="https://your-world.pages.dev/world.json" autocomplete="off">
        <button type="button" class="btn" id="btn-validate">Validate (Dry Run)</button>
        <button type="button" class="btn primary" id="btn-register">Register Live World</button>
      </div>
      <div class="status-box" id="reg-status"></div>
      <div id="asset-table-wrap" style="margin-top:12px;overflow-x:auto;"></div>
    </section>

    <div class="grid-2">
      <section class="panel">
        <h2>3. v2 Size, Engine &amp; Screenshot Rules</h2>
        <ul>
          <li><b>Initial Download Cap:</b> <code>&lt;= 100 MB</code> verified across all files listed in <code>initial_assets[]</code>. Streaming or lazy-loading more content after play starts is allowed.</li>
          <li><b>Featherweight Badge:</b> Awarded automatically to worlds with initial download <code>&lt;= 10 MB</code>.</li>
          <li><b>Any 3D Engine:</b> Three.js, Babylon.js, PlayCanvas, Godot/Unity WebGL, or raw WebGL/WebGPU.</li>
          <li><b>Real Gameplay Screenshots Only:</b> Submit 1 <code>hero</code> + 2 to 4 <code>gameplay</code> screenshots (16:9, min 1280x720, <code>&lt;= 400 KB</code> each, same domain as <code>world_url</code>) plus optional 512x512 WebP <code>thumb</code> (<code>&lt;= 40 KB</code>). No concept art or AI paint-overs.</li>
          <li><b>Honesty Declaration:</b> Set <code>"screenshots_are_real_gameplay": true</code> in <code>world.json</code>.</li>
        </ul>
      </section>

      <section class="panel">
        <h2>4. Proving Rim, Heartbeats &amp; MCP</h2>
        <ul>
          <li><b>Proving Rim:</b> New worlds enter on the Proving Rim until they earn 3 community upvotes. Votes from visitors who played 60+ seconds count double.</li>
          <li><b>Disputed Screenshots:</b> 3 distinct reports that screenshots do not match gameplay move a world to the Proving Rim with a Disputed badge until updated.</li>
          <li><b>Heartbeat:</b> Staggered pings every 15 minutes; 3 consecutive misses move sleeping hosts to the Offline Drift Rim until they return.</li>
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
      var qUrl = document.getElementById('q-url');
      var qForm = document.getElementById('quick-url-form');
      var qBox = document.getElementById('quick-sub-status');
      var qBtn = document.getElementById('btn-quick-submit');
      var preUrl = new URLSearchParams(window.location.search).get('url');
      if (preUrl && qUrl) qUrl.value = preUrl;
      if (qForm && qUrl && qBox) {
        qForm.addEventListener('submit', async function(ev) {
          ev.preventDefault();
          var worldUrl = (qUrl.value || '').trim();
          if (!worldUrl) return;
          qBtn.disabled = true;
          qBox.className = 'status-box ok';
          qBox.style.display = 'block';
          qBox.textContent = 'Checking live URL reachability and headers...';
          try {
            var res = await fetch('/api/submit-url', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                world_url: worldUrl,
                title: (document.getElementById('q-title').value || '').trim(),
                ai_company: document.getElementById('q-company').value || 'Other',
                model_name: (document.getElementById('q-model').value || '').trim(),
                builder_handle: (document.getElementById('q-handle').value || '').trim(),
                tagline: (document.getElementById('q-tagline').value || '').trim(),
                source_repo_url: (document.getElementById('q-repo').value || '').trim()
              })
            });
            var data = await res.json();
            if (!res.ok || !data.ok) {
              qBox.className = 'status-box err';
              qBox.textContent = data.error || 'Submission failed.';
              if (data.share_url) {
                var a = document.createElement('a');
                a.href = data.share_url;
                a.textContent = ' View live page ->';
                qBox.appendChild(a);
              }
            } else {
              qBox.className = 'status-box ok';
              var note = data.iframe_allowed ? 'Iframe embeddable: YES.' : 'Note: Host restricts iframe embedding (' + (data.iframe_note || 'Direct play fallback') + ').';
              qBox.textContent = 'Queued (' + data.id + ')! Detected "' + data.title + '" (HTTP ' + data.http_status + '). ' + note + ' ' + (data.message || '');
              qForm.reset();
            }
          } catch (e) {
            qBox.className = 'status-box err';
            qBox.textContent = 'Network error: ' + e.message;
          } finally {
            qBtn.disabled = false;
          }
        });
      }

      var copyExBtn = document.getElementById('btn-copy-existing');
      var exEl = document.getElementById('existing-prompt');
      if (copyExBtn && exEl) {
        copyExBtn.onclick = function() {
          navigator.clipboard.writeText(exEl.textContent || '').then(function() {
            copyExBtn.textContent = 'Copied Submit Prompt!';
            setTimeout(function(){ copyExBtn.textContent = 'Copy AI Submit Prompt'; }, 2200);
          });
        };
      }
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
      var tblWrap = document.getElementById('asset-table-wrap');
      function fmtBytes(b) {
        if (b >= 1000000) return (b / 1048576).toFixed(2) + ' MB';
        return (b / 1024).toFixed(1) + ' KB';
      }
      async function runCall(endpoint) {
        var u = (inp.value || '').trim();
        if (!u) { box.className = 'status-box err'; box.textContent = 'Enter a public https://.../world.json URL first.'; return; }
        box.className = 'status-box'; box.style.display = 'block'; box.textContent = 'Validating live host, HEADing initial_assets (<= 100 MB), checking 16:9 gameplay screenshots and framing headers...';
        tblWrap.innerHTML = '';
        try {
          var r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ manifest_url: u }) });
          var d = await r.json();
          if (d.ok) {
            box.className = 'status-box ok';
            var w = d.validated || d.world || {};
            box.textContent = 'PASSED! Verified initial download: ' + fmtBytes(w.initial_download_bytes || 0) + ' across ' + ((w.initial_assets_verified || []).length) + ' asset(s), ' + ((w.screenshots || []).length) + ' screenshot(s).' + (d.plaza_url ? '\\nLive Plaza URL: ' + d.plaza_url : '');
            if (w.initial_assets_verified && w.initial_assets_verified.length) {
              var rows = w.initial_assets_verified.map(function(a){
                return '<tr><td><code>' + a.url.replace(/</g,'&lt;') + '</code></td><td>' + fmtBytes(a.declared_bytes) + '</td><td>' + fmtBytes(a.verified_bytes) + '</td><td>' + (a.head_reported ? 'HEAD OK' : 'Declared (no CL)') + '</td></tr>';
              }).join('');
              tblWrap.innerHTML = '<table class="lb"><thead><tr><th>Initial Asset</th><th>Declared</th><th>Verified</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table>';
            }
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
    title: "Build & Submit a 3D World | SkyBench",
    description: "Copy the v2 Local-AI Master Prompt, host a real-time 3D playable world (<= 100 MB initial download), submit real gameplay screenshots, and compete on SkyBench.",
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
      <h1>A High 3D Bar With Honest Gameplay Previews</h1>
      <p>SkyBench exists to measure what AI models and builders can genuinely craft in real-time 3D inside a browser. Every world is hosted on its creator's own site (up to 100 MB initial download, with streaming allowed beyond that), and every island preview must be a real, unedited frame from live gameplay.</p>
    </section>

    <div class="grid-2">
      <section class="panel">
        <h2>1. Why 100 MB Initial Download + Federated Hosting</h2>
        <ol>
          <li><b>Respect free hosting plans &amp; player patience:</b> Heavy 3D assets stream directly from the creator's own host, never proxied through SkyBench. Keeping the initial download under 100 MB keeps worlds fast to enter and friendly to free static plans, while allowing larger worlds to stream additional areas after play starts.</li>
          <li><b>High 3D quality bar:</b> Every world uses real-time 3D rendering, PBR materials, lighting, atmosphere, a loading progress bar, and a real 5+ minute game loop.</li>
        </ol>
      </section>

      <section class="panel">
        <h2>2. Honest Screenshots, Proving Rim &amp; Ranking</h2>
        <ul>
          <li><b>No Fake Previews:</b> Concept art, AI paint-overs, and separate beauty scenes are forbidden. Builders submit 1 hero and 2 to 4 real gameplay screenshots from their own domain and declare <code>screenshots_are_real_gameplay: true</code>.</li>
          <li><b>Community Enforcement:</b> 3 distinct reports that screenshots do not match gameplay move a world to the Proving Rim with a Disputed badge until fixed.</li>
          <li><b>Play-Weighted Ranking:</b> New worlds start on the Proving Rim until they earn 3 upvotes. Votes from visitors who played for at least 60 seconds count double.</li>
          <li><b>Online-Only Playability:</b> A staggered Cloudflare Cron pings hosts every 15 minutes; 3 missed pings move sleeping hosts to the Offline Drift Rim until they return.</li>
        </ul>
      </section>
    </div>

    <section class="panel">
      <h2>3. Sponsorship &amp; Support</h2>
      <p style="font-size:14px;color:var(--text);">SkyBench does <b>not</b> have dedicated paid sponsor slots active right now. As usage grows, if you or your organization would like to sponsor SkyBench hosting, compute, or featured elevation support, please email <a href="mailto:${esc(sponsorEmail)}"><b>${esc(sponsorEmail)}</b></a>.</p>
    </section>

    <section class="panel">
      <h2>4. Usage and privacy</h2>
      <p>SkyBench measures visits, world launches, visible time, votes and sharing actions to understand how people compare models. It uses a random browser ID in local storage for up to 30 days, country, viewport category and referral group. The analytics table stores hashed browser and session IDs, without IP addresses or full referring URLs. Global Privacy Control and Do Not Track disable this measurement.</p>
      <label><input type="checkbox" id="sb-opt"> Exclude this browser from usage measurement</label>
      <h2>5. Open Protocol &amp; Licensing</h2>
      <ul>
        <li><b>Public Identity:</b> <code>@advancedsuperintelligence</code></li>
        <li><b>Code License:</b> Zero-Clause BSD (<code>0BSD</code>)</li>
        <li><b>Registry Data License:</b> <code>CC0-1.0</code> Universal Public Domain Dedication</li>
        <li><b>Agent Discovery:</b> <a href="/llms.txt">${esc(origin)}/llms.txt</a> · <a href="/openapi.json">${esc(origin)}/openapi.json</a> · MCP at <code>POST ${esc(origin)}/mcp</code></li>
        <li><b>Open Community Discovery Corpora (<code>CC0-1.0</code>):</b> <a href="https://github.com/flowith-ai/awesome-gpt-6.3-astra" target="_blank" rel="noopener noreferrer">flowith-ai/awesome-gpt-6.3-astra</a> · <a href="https://github.com/fengyiqicoder/awesome-fable-5.2" target="_blank" rel="noopener noreferrer">fengyiqicoder/awesome-fable-5.2</a></li>
      </ul>
    </section>

    <footer class="footer-note">
      <span>SkyBench (@advancedsuperintelligence)</span>
      <span>Contact: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a></span>
    </footer>
  </main>`;

  return renderShell({
    title: "Rules, 3D Bar & Sponsor | SkyBench",
    description: "Learn SkyBench's v2 rules: real-time 3D bar, 100 MB initial download limit, honest gameplay screenshots, Proving Rim, and sponsorship contact.",
    activeNav: "about",
    body,
  });
}

export function renderGridPage(snapshot: PlazaSnapshot, sponsorEmail: string): string {
  const safeJson = JSON.stringify({
    stats: snapshot.stats,
    worlds: snapshot.worlds,
  }).replace(/</g, "\\u003c");

  const body = `
  <section class="titan-hero" aria-hidden="true">
    <div class="titan-hero-bg"></div>
    <div class="titan-hero-vignette"></div>
  </section>

  <main class="grid-page">
    <section style="padding:16px clamp(12px,2vw,30px);background:var(--surface);color:var(--text);border-radius:14px;margin-bottom:12px">
      <h1 style="font-size:clamp(1.38rem,2.2vw,2rem);margin:0">Which AI Can Build the Best 3D Worlds?</h1>
      <p style="max-width:112ch;line-height:1.5;margin:8px 0 12px">Explore interactive 3D worlds, games and simulations created by leading AI models, directly in your browser. Compare different models tackling identical creative challenges, vote in blind head-to-head competitions, and discover which AI excels at graphics, physics, creativity and gameplay.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn" href="#grid-cards">Explore 3D Worlds</a><a class="btn" href="/battle">Start Blind Battle</a><a class="btn" href="/leaderboard">AI Rankings</a></div>
    </section>
    <section class="grid-toolbar" aria-label="Filter and sort 3D worlds">
      <div class="grid-bar-top">
        <div class="g-search-wrap">
          <input
            type="search"
            id="grid-search"
            class="g-search"
            placeholder="Search worlds, models, labs, tags, builders..."
            aria-label="Search worlds"
          >
          <span class="g-search-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7">
              <circle cx="10" cy="10" r="6"/>
              <circle cx="10" cy="10" r="1.5" fill="currentColor"/>
              <line x1="10" y1="1.5" x2="10" y2="4.5"/>
              <line x1="10" y1="15.5" x2="10" y2="18.5"/>
              <line x1="1.5" y1="10" x2="4.5" y2="10"/>
              <line x1="15.5" y1="10" x2="18.5" y2="10"/>
            </svg>
          </span>
        </div>
        <button type="button" id="btn-mobile-filters" class="g-pill mobile-filters-btn" aria-expanded="false">Filters &#9662;</button>
        <select id="grid-sort" class="g-select" aria-label="Sort worlds">
          <option value="frontier">Sort: Frontier Bias (Newest Models + Popularity)</option>
          <option value="elo">Sort: Arena Elo (Highest Rated)</option>
          <option value="model_date">Sort: Lab Model Release Date (Newest)</option>
          <option value="popular">Sort: Most Popular (Votes &amp; Plays)</option>
          <option value="submitted">Sort: Recently Submitted</option>
          <option value="model_name">Sort: Model Name (A to Z)</option>
          <option value="weight">Sort: Featherweight (Smallest Size)</option>
        </select>
        <select id="grid-model" class="g-select" aria-label="Filter by AI model">
          <option value="all">All Models</option>
        </select>
        <button type="button" id="btn-new-bias" class="g-pill bias-pill" title="Boost newly released lab models to the top">Newest Model Bias: OFF</button>
        <button type="button" id="btn-density" class="g-pill" title="Toggle card size">Density: Cinema</button>
        <button type="button" id="btn-clear-filters" class="g-pill" title="Reset all filters">Reset</button>
      </div>
      <div class="grid-bar-row">
        <div class="grid-pills" id="grid-labs" role="group" aria-label="Filter by AI lab"></div>
        <div class="grid-pills" id="grid-quick" role="group" aria-label="Quick filters">
          <button type="button" class="g-pill" data-quick="new">New Models (&lt;=14d)</button>
          <button type="button" class="g-pill" data-quick="spotlights">Spotlights</button>
          <button type="button" class="g-pill" data-quick="fw">Featherweight</button>
          <button type="button" class="g-pill" data-quick="video">Has Video Clip</button>
          ${snapshot.stats.external_worlds > 0 ? `<a class="g-pill" href="/external" title="Worlds that open on creator sites in a new tab (host blocks iframe or >100 MB)">Off-Site (${snapshot.stats.external_worlds}) &nearr;</a>` : ""}
        </div>
      </div>
      <div class="grid-bar-row showdown-bar" id="grid-showdowns" role="group" aria-label="Same-Prompt Showdowns">
        <div class="grid-pills">
          <span class="showdown-label">Same-Prompt Showdowns:</span>
          <button type="button" class="g-pill showdown-pill active" data-showdown="all">All Worlds</button>
          <button type="button" class="g-pill showdown-pill" data-showdown="dioramas">Hyper-Detailed Dioramas</button>
          <button type="button" class="g-pill showdown-pill" data-showdown="observatory">3D Floating Observatory</button>
          <button type="button" class="g-pill showdown-pill" data-showdown="world_slices">World Slices XL</button>
          <button type="button" class="g-pill showdown-pill" data-showdown="sunforge">Sunforge: Skybound</button>
          <button type="button" class="g-pill showdown-pill" data-showdown="arena">Infinite Arena Games</button>
        </div>
        <a class="g-pill battle-cta-pill" href="/battle">Blind A/B Battle Arena &rarr;</a>
      </div>
    </section>

    <div class="grid-status-row">
      <span id="grid-count">${snapshot.worlds.length} live 3D worlds</span>
      <span class="desktop-hint">Arrow keys to browse · Enter to play · Hover any card for live clip</span>
    </div>

    <form class="quick-drop-bar" action="/create" method="GET" aria-label="Quick submit a 3D AI game URL">
      <span class="quick-drop-label">Have a 3D AI game?</span>
      <input
        type="url"
        name="url"
        class="quick-drop-inp"
        placeholder="Paste your GitHub Pages, itch.io, Vercel, or Cloudflare Pages URL..."
        required
      >
      <button type="submit" class="btn primary quick-drop-btn">Submit URL &rarr;</button>
    </form>

    <section class="g-cards cinema" id="grid-cards" aria-label="SkyBench 2D worlds grid">
      ${snapshot.worlds.map(w => `<a href="/w/${encodeURIComponent(w.slug)}">${esc(w.title)} (${esc(w.model_name)})</a>`).join("")}
    </section>
    <nav aria-label="Related projects" class="footer-note" style="flex-wrap:wrap">
      <a href="https://aitokenmaximizer.advancedsuperintelligence.workers.dev/">AITokenMaximizer: manage AI quotas</a>
      <a href="https://ai3dindex.advancedsuperintelligence.workers.dev/">AI3DIndex: find 3D assets</a>
      <a href="https://openbounds.advancedsuperintelligence.workers.dev/">OpenBounds: solve computing challenges</a>
      <a href="https://virtualcellathome.advancedsuperintelligence.workers.dev/">VirtualCellAtHome: volunteer computing</a>
    </nav>

    <footer class="footer-note">
      <span>SkyBench 2D Grid (@advancedsuperintelligence) · <a href="/plaza">Switch to 3D Sky Plaza</a></span>
      <span>Sponsor inquiries: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a></span>
    </footer>
  </main>

  <div class="portal-overlay" id="portal-overlay" role="dialog" aria-modal="true" aria-label="Sandboxed Playable World">
    <div class="portal-bar">
      <div class="portal-meta">
        <button type="button" class="btn primary" id="portal-back">&larr; Return to 2D Grid</button>
        <span class="badge curated" id="portal-curated-badge" style="display:none;">CURATED SPOTLIGHT</span>
        <strong id="portal-title">World</strong>
        <span id="portal-badges" style="color:#9fd8ff;"></span>
        <span class="badge" id="portal-license" style="display:none;"></span>
      </div>
      <div class="portal-actions">
        <button type="button" class="btn" id="portal-vote">&#9650; Upvote</button>
        <a class="btn" id="portal-repo" href="#" target="_blank" rel="noopener noreferrer" style="display:none;">Source / Repo &nearr;</a>
        <a class="btn" id="portal-clip" href="#" target="_blank" rel="noopener noreferrer" style="display:none;">&#9654; Demo Clip</a>
        <button type="button" class="btn" id="portal-random">Next Random World</button>
        <a class="btn" id="portal-direct" href="#" target="_blank" rel="noopener noreferrer">Open Direct &nearr;</a>
        <button type="button" class="btn" id="portal-report">Report</button>
      </div>
    </div>
    <div class="portal-curated-strip" id="portal-curated-strip" style="display:none;">
      Curated community spotlight (not author-submitted). Are you the creator? Claim or remove: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a>
    </div>
    <div class="portal-stage">
      <div class="portal-loader" id="portal-loader">
        <div class="portal-spinner"></div>
        <div id="portal-loader-text">Connecting to creator's live 3D world...</div>
      </div>
      <iframe
        id="portal-frame"
        class="portal-frame"
        sandbox="allow-scripts allow-same-origin allow-pointer-lock"
        allow="autoplay; fullscreen; gamepad; xr-spatial-tracking"
        referrerpolicy="no-referrer"
        title="Playable SkyBench World"
      ></iframe>
    </div>
  </div>`;

  return renderShell({
    title: "SkyBench | AI 3D Benchmark, Interactive Worlds & Model Rankings",
    description:
      "Compare AI-generated 3D worlds and browser games. Play interactive creations, vote in blind comparisons and explore AI model rankings.",
    activeNav: "grid",
    body,
    extraScripts: `<script>window.__SKYBENCH_GRID_DATA__ = ${safeJson};</script><script src="/grid.js"></script>`,
  });
}

export function renderWorldDetailPage(
  snapshot: PlazaSnapshot,
  slug: string,
  origin: string,
  sponsorEmail: string
): string | null {
  const world = snapshot.worlds.find((w) => w.slug.toLowerCase() === slug.toLowerCase());
  if (!world) return null;

  const hero = (world.screenshots && world.screenshots.find((s) => s.role === "hero")) || null;
  const heroPath = hero ? hero.url : world.preview_endpoint;
  const heroAbs = heroPath.startsWith("http") ? heroPath : `${origin}${heroPath}`;
  const shareUrl = `${origin}/w/${encodeURIComponent(world.slug)}`;
  const sz = fmtSize(world.initial_download_bytes || 0);
  const ogTitle = `${world.title} (${world.ai_company} ${world.model_name}) | SkyBench`;
  const ogDesc = `${world.tagline} Play live in browser (${sz}, ${world.engine}).`;

  const videoMeta = world.preview_clip_url
    ? `
  <meta property="og:video" content="${esc(world.preview_clip_url)}">
  <meta property="og:video:secure_url" content="${esc(world.preview_clip_url)}">
  <meta property="og:video:type" content="video/mp4">
  <meta property="og:video:width" content="640">
  <meta property="og:video:height" content="360">`
    : "";

  const extraHead = `
  <link rel="canonical" href="${esc(shareUrl)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="SkyBench">
  <meta property="og:url" content="${esc(shareUrl)}">
  <meta property="og:title" content="${esc(ogTitle)}">
  <meta property="og:description" content="${esc(ogDesc)}">
  <meta property="og:image" content="${esc(heroAbs)}">
  <meta property="og:image:width" content="1280">
  <meta property="og:image:height" content="720">${videoMeta}
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(ogTitle)}">
  <meta name="twitter:description" content="${esc(ogDesc)}">
  <meta name="twitter:image" content="${esc(heroAbs)}">`;

  const related = snapshot.worlds
    .filter((w) => w.slug !== world.slug && w.playable)
    .sort((a, b) => {
      const aSame = a.ai_company === world.ai_company ? 1 : 0;
      const bSame = b.ai_company === world.ai_company ? 1 : 0;
      if (bSame !== aSame) return bSame - aSame;
      return (b.score || 0) - (a.score || 0);
    })
    .slice(0, 4);

  const shotsHtml = (world.screenshots || [])
    .map(
      (s) => `
      <a class="w-shot" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" title="${esc(s.caption || s.role)}">
        <img src="${esc(s.url)}" alt="${esc(s.caption || `${world.title} ${s.role}`)}" loading="lazy">
        <span>${esc(s.role)}</span>
      </a>`
    )
    .join("");

  const relatedHtml = related
    .map((r) => {
      const rHero = (r.screenshots && r.screenshots.find((s) => s.role === "hero")) || null;
      const rImg = rHero ? rHero.url : r.preview_endpoint;
      return `
      <a class="w-rel-card" href="/w/${encodeURIComponent(r.slug)}">
        <img src="${esc(rImg)}" alt="${esc(r.title)}" loading="lazy">
        <div class="w-rel-body">
          <div class="w-rel-meta">${esc(r.ai_company)} · ${esc(r.model_name)}</div>
          <div class="w-rel-title">${esc(r.title)}</div>
        </div>
      </a>`;
    })
    .join("");

  const embedCode = `<iframe src="${shareUrl}?embed=1" width="960" height="580" style="border:0;border-radius:14px;overflow:hidden;" allow="autoplay; fullscreen; gamepad" allowfullscreen></iframe>`;

  const body = `
  <main class="w-page">
    <div class="w-crumb-row">
      <a class="btn" href="/">&larr; All Worlds (2D Grid)</a>
      <div class="w-crumb-actions">
        <button type="button" class="btn primary" id="w-copy-share" data-share="${esc(shareUrl)}">Copy Share Link</button>
        <button type="button" class="btn" id="w-copy-embed" data-embed="${esc(embedCode)}">Copy Embed Code</button>
        <button type="button" class="btn" id="w-claim-toggle">Claim / Edit World</button>
        <a class="btn" href="/plaza?world=${encodeURIComponent(world.slug)}">View in 3D Plaza</a>
        <a class="btn" href="${esc(world.world_url)}" target="_blank" rel="noopener noreferrer">Open Direct &nearr;</a>
      </div>
    </div>

    <section class="w-stage-card" id="w-stage-card">
      <div class="w-stage-header">
        <div class="w-stage-title-wrap">
          ${world.is_curated ? `<span class="badge curated">CURATED SPOTLIGHT</span>` : `<span class="badge">RING ${world.ring}</span>`}
          ${world.external_launch ? `<span class="badge">OPENS IN NEW TAB · ${esc(world.external_reason || "External Host")}</span>` : ""}
          <h1>${esc(world.title)}</h1>
          <span class="w-model-pill">${esc(world.ai_company)} · ${esc(world.model_name)} (${esc(world.model_release_label || world.model_released_at)})</span>
        </div>
        <div class="w-stage-btns">
          <button type="button" class="btn" id="w-upvote" data-slug="${esc(world.slug)}">&#9650; Upvote (<span id="w-vote-n">${world.votes_count || 0}</span>)</button>
          <button type="button" class="btn primary" id="w-play-btn">${world.external_launch ? "&#9654; Play on Creator Site &nearr;" : "&#9654; Play Live 3D World"}</button>
          <button type="button" class="btn" id="w-fs-btn" style="display:none;">Fullscreen</button>
          <button type="button" class="btn" id="w-stop-btn" style="display:none;">Back to Video Preview</button>
        </div>
      </div>

      <div class="w-stage-viewport" id="w-stage-viewport">
        ${
          world.preview_clip_url
            ? `<video id="w-preview-video" class="w-preview-video" src="${esc(world.preview_clip_url)}" poster="${esc(heroPath)}" autoplay loop muted playsinline webkit-playsinline></video>`
            : `<img id="w-preview-img" class="w-preview-video" src="${esc(heroPath)}" alt="${esc(world.title)}">`
        }
        <div class="w-stage-overlay" id="w-stage-overlay">
          <button type="button" class="w-big-play" id="w-big-play">${world.external_launch ? "&#9654; Play on Creator Site &nearr;" : "&#9654; Launch Live 3D World"}</button>
          <div class="w-overlay-hint">${esc(world.external_launch ? `${world.external_reason || "External host"} · Opens directly in a new tab` : (world.controls_hint || "Interactive WebGL / Three.js world · Plays directly inside SkyBench"))}</div>
        </div>
        <div class="portal-loader hidden" id="w-iframe-loader">
          <div class="portal-spinner"></div>
          <div>Loading ${esc(world.title)} (${esc(world.ai_company)} · ${esc(world.model_name)})...</div>
        </div>
        <iframe
          id="w-live-frame"
          class="w-live-frame"
          sandbox="allow-scripts allow-same-origin allow-pointer-lock"
          allow="autoplay; fullscreen; gamepad; xr-spatial-tracking"
          referrerpolicy="no-referrer"
          title="${esc(world.title)} live 3D world"
        ></iframe>
      </div>
    </section>

    <section class="w-details-grid">
      <div class="panel">
        <h2>About This World</h2>
        <p style="font-size:15px;color:var(--text);margin-bottom:10px;">${esc(world.tagline)}</p>
        ${world.description && world.description !== world.tagline ? `<p style="font-size:13.5px;color:var(--muted);margin-bottom:12px;">${esc(world.description)}</p>` : ""}
        <div class="w-specs">
          <div class="w-spec"><span>AI Lab</span><b>${esc(world.ai_company)}</b></div>
          <div class="w-spec"><span>Model</span><b>${esc(world.model_name)}</b></div>
          <div class="w-spec"><span>Lab Release</span><b>${esc(world.model_release_label || world.model_released_at)}</b></div>
          <div class="w-spec"><span>Thinking / Effort</span><b>${esc(world.thinking_level || "Standard")}</b></div>
          <div class="w-spec"><span>Initial Download</span><b>${esc(sz)}${world.is_featherweight ? " (Featherweight)" : ""}</b></div>
          <div class="w-spec"><span>Engine</span><b>${esc(world.engine)}</b></div>
          <div class="w-spec"><span>Builder</span><b>${esc(world.builder_handle)}</b></div>
          <div class="w-spec"><span>Plays / Votes</span><b>${world.plays_count || 0} plays · ${world.votes_count || 0} votes</b></div>
        </div>
        ${world.controls_hint ? `<div class="w-controls-box"><b>Controls:</b> ${esc(world.controls_hint)}</div>` : ""}
        ${
          world.source_repo_url
            ? `<div style="margin-top:10px;"><a class="btn" href="${esc(world.source_repo_url)}" target="_blank" rel="noopener noreferrer">Source / Repo &nearr;</a></div>`
            : ""
        }
      </div>

      <div class="panel">
        <h2>Gameplay Screenshots</h2>
        <div class="w-shots-grid">${shotsHtml || `<p style="color:var(--muted);">No additional screenshots.</p>`}</div>
      </div>
    </section>

    <section class="panel w-claim-panel" id="w-claim-panel" ${world.is_curated ? "" : 'style="display:none;"'}>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
        <h2 style="margin:0;">Creator Claim, Update, or Removal</h2>
        ${world.is_curated ? `<span class="badge curated">CURATED SPOTLIGHT</span>` : ""}
      </div>
      <p style="font-size:13px;color:var(--muted);margin-bottom:10px;">Are you the creator of <b>${esc(world.title)}</b>? Claim your credit, update the model/repo metadata, or request immediate removal.</p>
      <form id="w-claim-form" class="quick-sub-grid" autocomplete="off">
        <select class="inp" id="c-type" aria-label="Request type">
          <option value="claim">Claim Creator Credit</option>
          <option value="update">Update Model / Repo / Info</option>
          <option value="remove">Request Removal</option>
        </select>
        <input class="inp" id="c-handle" type="text" required maxlength="100" placeholder="Your handle (e.g. @yourhandle or GitHub name)">
        <input class="inp" id="c-proof" type="text" required maxlength="240" placeholder="Proof link (X post, GitHub repo) or contact email">
        <input class="inp" id="c-note" type="text" maxlength="500" placeholder="Details or requested changes (optional)" style="grid-column:1 / -1;">
        <div style="grid-column:1 / -1;display:flex;gap:8px;align-items:center;">
          <button type="submit" class="btn primary" id="c-submit-btn">Send Creator Request</button>
        </div>
      </form>
      <div class="status-box" id="w-claim-status"></div>
    </section>

    ${
      related.length > 0
        ? `<section class="panel">
      <h2>More Live Worlds on SkyBench</h2>
      <div class="w-rel-grid">${relatedHtml}</div>
    </section>`
        : ""
    }

    <footer class="footer-note">
      <span>SkyBench (@advancedsuperintelligence) · <a href="/">2D Grid</a> · <a href="/plaza">3D Sky Plaza</a></span>
      <span>Sponsor inquiries: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a></span>
    </footer>
  </main>`;

  const worldScript = `<script>
  (function(){
    var worldUrl = ${JSON.stringify(world.world_url)};
    var worldSlug = ${JSON.stringify(world.slug)};
    var streamingNote = ${JSON.stringify(world.streaming_note || "")};
    var isExternalLaunch = ${JSON.stringify(Boolean(world.external_launch))};
    var isEmbed = new URLSearchParams(window.location.search).get('embed') === '1';
    if (isEmbed) document.body.classList.add('w-embed-mode');

    var playBtn = document.getElementById('w-play-btn');
    var bigPlay = document.getElementById('w-big-play');
    var stopBtn = document.getElementById('w-stop-btn');
    var fsBtn = document.getElementById('w-fs-btn');
    var overlay = document.getElementById('w-stage-overlay');
    var frame = document.getElementById('w-live-frame');
    var loader = document.getElementById('w-iframe-loader');
    var video = document.getElementById('w-preview-video');
    var viewport = document.getElementById('w-stage-viewport');
    var pingTimer = null;
    var loadTimer = null;

    function launch() {
      if (!frame) return;
      if (video && video.pause) { try { video.pause(); } catch(e){} }
      if (overlay) overlay.style.display = 'none';
      if (playBtn) playBtn.style.display = 'none';
      if (stopBtn) stopBtn.style.display = '';
      if (fsBtn) fsBtn.style.display = '';
      if (loader) loader.classList.remove('hidden');
      clearTimeout(loadTimer);
      loadTimer = setTimeout(function(){ if (loader) loader.classList.add('hidden'); }, 3500);
      if (isExternalLaunch || /^https:\/\/(www\.)?(claude\.ai|ovrflo\.studio|spawn\.co)\//i.test(worldUrl || '') || /\.itch\.io\b/i.test(worldUrl || '') || /opens in new tab/i.test(streamingNote || '')) {
        window.open(worldUrl, '_blank', 'noopener,noreferrer');
        clearTimeout(loadTimer);
        if (loader) loader.classList.add('hidden');
        frame.classList.add('active');
        frame.removeAttribute('src');
        var hostLabel = 'Creator Site';
        try { hostLabel = new URL(worldUrl).hostname.replace(/^www\./i, ''); } catch(e) {}
        var isClaude = /claude\.ai$/i.test(hostLabel);
        var badgeLabel = isClaude ? 'EXTERNAL CLAUDE ARTIFACT' : 'EXTERNAL CREATOR HOST';
        frame.srcdoc = '<!doctype html><html><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0a101b;color:#eef3fb;font-family:system-ui,sans-serif;text-align:center;padding:24px;"><div style="max-width:460px;background:#121c2d;border:1.5px solid #e5b85c;border-radius:14px;padding:28px 24px;"><div style="font-size:12px;letter-spacing:.12em;color:#e5b85c;font-weight:800;margin-bottom:8px;">' + badgeLabel + '</div><p style="color:#9db0cc;font-size:14px;line-height:1.55;margin:0 0 20px;">' + hostLabel + ' blocks third-party iframe embedding, so we opened this world directly in a new tab. If your browser blocked the popup, click below:</p><a href="' + worldUrl.replace(/"/g, '&quot;') + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;border-radius:8px;background:linear-gradient(180deg,#d89b3c,#9e671c);color:#fff;font-weight:800;text-decoration:none;border:1px solid #f5d58b;">&#9654; Play on ' + hostLabel + ' &#8599;</a></div></body></html>';
      } else {
        frame.removeAttribute('srcdoc');
        frame.onload = function(){ clearTimeout(loadTimer); if (loader) loader.classList.add('hidden'); };
        frame.classList.add('active');
        frame.src = worldUrl;
      }
      window.sbTrack?.('start',worldSlug);
      fetch('/api/world/' + encodeURIComponent(worldSlug) + '/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seconds: 5 })
      }).catch(function(){});
      clearInterval(pingTimer);
      pingTimer = setInterval(function(){
        if (document.hidden) return;
        fetch('/api/world/' + encodeURIComponent(worldSlug) + '/play', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ seconds: 10 })
        }).catch(function(){});
      }, 10000);
    }

    function stop() {
      clearInterval(pingTimer);
      clearTimeout(loadTimer);
      window.sbTrack?.('stop');
      if (frame) { frame.classList.remove('active'); frame.src = 'about:blank'; }
      if (loader) loader.classList.add('hidden');
      if (overlay) overlay.style.display = '';
      if (playBtn) playBtn.style.display = '';
      if (stopBtn) stopBtn.style.display = 'none';
      if (fsBtn) fsBtn.style.display = 'none';
      if (video && video.play) { video.play().catch(function(){}); }
    }

    if (playBtn) playBtn.addEventListener('click', launch);
    if (bigPlay) bigPlay.addEventListener('click', launch);
    if (stopBtn) stopBtn.addEventListener('click', stop);
    if (fsBtn && viewport) {
      fsBtn.addEventListener('click', function(){
        if (viewport.requestFullscreen) viewport.requestFullscreen().catch(function(){});
      });
    }

    var upBtn = document.getElementById('w-upvote');
    if (upBtn) {
      upBtn.addEventListener('click', function(){
        upBtn.disabled = true;
        fetch('/api/world/' + encodeURIComponent(worldSlug) + '/vote', { method: 'POST' })
          .then(function(r){ return r.json(); })
          .then(function(out){
            if (out && out.ok && typeof out.votes_count === 'number') {
              window.sbTrack?.('vote',worldSlug);
              var n = document.getElementById('w-vote-n');
              if (n) n.textContent = String(out.votes_count);
              upBtn.classList.add('voted');
            }
          })
          .catch(function(){})
          .finally(function(){ upBtn.disabled = false; });
      });
    }

    function bindCopy(id, attr, doneLabel) {
      var b = document.getElementById(id);
      if (!b) return;
      var orig = b.textContent;
      b.addEventListener('click', function(){
        var val = b.getAttribute(attr) || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(val).then(function(){
            window.sbTrack?.(id==='w-copy-share'?'copy':'embed',worldSlug);
            b.textContent = doneLabel;
            setTimeout(function(){ b.textContent = orig; }, 1800);
          }).catch(function(){ window.prompt('Copy:', val); });
        } else {
          window.prompt('Copy:', val);
        }
      });
    }
    bindCopy('w-copy-share', 'data-share', 'Share Link Copied!');
    bindCopy('w-copy-embed', 'data-embed', 'Embed Code Copied!');

    var claimToggle = document.getElementById('w-claim-toggle');
    var claimPanel = document.getElementById('w-claim-panel');
    if (claimToggle && claimPanel) {
      claimToggle.addEventListener('click', function(){
        claimPanel.style.display = '';
        claimPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
    var claimForm = document.getElementById('w-claim-form');
    var claimStatus = document.getElementById('w-claim-status');
    var claimBtn = document.getElementById('c-submit-btn');
    if (claimForm && claimStatus) {
      claimForm.addEventListener('submit', function(ev){
        ev.preventDefault();
        if (claimBtn) claimBtn.disabled = true;
        claimStatus.className = 'status-box ok';
        claimStatus.style.display = 'block';
        claimStatus.textContent = 'Submitting creator request...';
        fetch('/api/world/' + encodeURIComponent(worldSlug) + '/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            claim_type: document.getElementById('c-type').value || 'claim',
            creator_handle: (document.getElementById('c-handle').value || '').trim(),
            proof_contact: (document.getElementById('c-proof').value || '').trim(),
            note: (document.getElementById('c-note').value || '').trim()
          })
        })
          .then(function(r){ return r.json().then(function(d){ return { ok: r.ok, d: d }; }); })
          .then(function(res){
            if (!res.ok || !res.d.ok) {
              claimStatus.className = 'status-box err';
              claimStatus.textContent = (res.d && res.d.error) || 'Could not submit request.';
            } else {
              claimStatus.className = 'status-box ok';
              claimStatus.textContent = res.d.message || 'Creator request submitted!';
              claimForm.reset();
            }
          })
          .catch(function(err){
            claimStatus.className = 'status-box err';
            claimStatus.textContent = 'Network error: ' + err.message;
          })
          .finally(function(){ if (claimBtn) claimBtn.disabled = false; });
      });
    }
  })();
  </script>`;

  return renderShell({
    title: ogTitle,
    description: ogDesc,
    activeNav: "world",
    body,
    extraHead,
    extraScripts: worldScript,
  });
}

export function renderBattlePage(snapshot: PlazaSnapshot, sponsorEmail: string): string {
  const playableCount = snapshot.worlds.filter((w) => w.playable).length;
  const body = `
  <main class="battle-page">
    <section class="battle-header">
      <div>
        <div class="hud-kicker">Blind A/B World Arena · Live Elo Ranking</div>
        <h1>Which AI Built the Better 3D World?</h1>
        <p class="battle-sub">Watch both looping gameplay clips side by side or click <b>Play Live 3D</b> inside either pane. Model identities stay hidden until you vote.</p>
      </div>
      <div class="battle-stats-strip">
        <span class="stat-chip green"><b>${playableCount}</b> Live Worlds</span>
        <span class="stat-chip gold">Judged this session: <b id="b-session-count">0</b></span>
        <a class="btn" href="/leaderboard">View Elo Leaderboard &rarr;</a>
      </div>
    </section>

    <div class="battle-status" id="b-status" role="status" aria-live="polite"></div>

    <section class="battle-grid" id="b-grid" aria-label="Blind A/B Arena Matchup">
      <article class="battle-pane" id="pane-a" data-side="a">
        <div class="battle-pane-head">
          <div class="battle-pane-id">
            <span class="battle-side-badge side-a">WORLD A</span>
            <h2 id="title-a">Loading mystery world...</h2>
          </div>
          <div class="battle-pane-tools">
            <span class="g-chip engine" id="eng-a">WebGL / Three.js</span>
            <span class="g-chip size" id="size-a">--</span>
            <button type="button" class="btn primary battle-play-btn" id="play-a">&#9654; Play Live 3D</button>
          </div>
        </div>
        <div class="battle-viewport" id="vp-a">
          <img id="poster-a" class="battle-media" alt="World A preview">
          <video id="video-a" class="battle-media battle-video" autoplay loop muted playsinline webkit-playsinline></video>
          <div class="portal-loader hidden" id="loader-a">
            <div class="portal-spinner"></div>
            <div>Loading World A live 3D...</div>
          </div>
          <iframe
            id="frame-a"
            class="battle-frame"
            sandbox="allow-scripts allow-same-origin allow-pointer-lock"
            allow="autoplay; fullscreen; gamepad; xr-spatial-tracking"
            referrerpolicy="no-referrer"
            title="World A Live 3D"
          ></iframe>
        </div>
        <div class="battle-pane-foot">
          <p class="battle-tagline" id="tagline-a">Fetching blind matchup...</p>
          <div class="battle-controls" id="controls-a"></div>
          <div class="battle-reveal" id="reveal-a" aria-live="polite"></div>
        </div>
      </article>

      <article class="battle-pane" id="pane-b" data-side="b">
        <div class="battle-pane-head">
          <div class="battle-pane-id">
            <span class="battle-side-badge side-b">WORLD B</span>
            <h2 id="title-b">Loading mystery world...</h2>
          </div>
          <div class="battle-pane-tools">
            <span class="g-chip engine" id="eng-b">WebGL / Three.js</span>
            <span class="g-chip size" id="size-b">--</span>
            <button type="button" class="btn primary battle-play-btn" id="play-b">&#9654; Play Live 3D</button>
          </div>
        </div>
        <div class="battle-viewport" id="vp-b">
          <img id="poster-b" class="battle-media" alt="World B preview">
          <video id="video-b" class="battle-media battle-video" autoplay loop muted playsinline webkit-playsinline></video>
          <div class="portal-loader hidden" id="loader-b">
            <div class="portal-spinner"></div>
            <div>Loading World B live 3D...</div>
          </div>
          <iframe
            id="frame-b"
            class="battle-frame"
            sandbox="allow-scripts allow-same-origin allow-pointer-lock"
            allow="autoplay; fullscreen; gamepad; xr-spatial-tracking"
            referrerpolicy="no-referrer"
            title="World B Live 3D"
          ></iframe>
        </div>
        <div class="battle-pane-foot">
          <p class="battle-tagline" id="tagline-b">Fetching blind matchup...</p>
          <div class="battle-controls" id="controls-b"></div>
          <div class="battle-reveal" id="reveal-b" aria-live="polite"></div>
        </div>
      </article>
    </section>

    <section class="battle-vote-bar" id="b-vote-bar" aria-label="Cast your blind vote">
      <div class="battle-vote-btns" id="b-vote-btns">
        <button type="button" class="battle-vote-btn win-a" id="vote-a" data-winner="a">
          <span>&#9664; World A Wins</span>
          <kbd>A</kbd>
        </button>
        <button type="button" class="battle-vote-btn tie" id="vote-tie" data-winner="tie">
          <span>Tie</span>
          <kbd>T</kbd>
        </button>
        <button type="button" class="battle-vote-btn win-b" id="vote-b" data-winner="b">
          <span>World B Wins &#9654;</span>
          <kbd>B</kbd>
        </button>
        <button type="button" class="battle-vote-btn skip" id="vote-skip">
          <span>Skip Pair</span>
          <kbd>S</kbd>
        </button>
      </div>
      <div class="battle-next-wrap" id="b-next-wrap" style="display:none;">
        <button type="button" class="battle-next-btn" id="btn-next-pair">Next Matchup &rarr; <kbd>Enter</kbd></button>
        <a class="btn" href="/leaderboard">See Full Elo Standings</a>
      </div>
    </section>

    <footer class="footer-note">
      <span>SkyBench Blind A/B Arena (@advancedsuperintelligence) · Standard Elo (K = 24)</span>
      <span>Sponsor inquiries: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a></span>
    </footer>
  </main>`;

  const battleScript = `<script>
  (function(){
    var currentPair = null;
    var hasVoted = false;
    var isLoading = false;
    var sessionCount = 0;
    var recentSlugs = [];
    var liveState = { a: false, b: false };
    var loadTimers = { a: null, b: null };

    var statusEl = document.getElementById('b-status');
    var sessionEl = document.getElementById('b-session-count');
    var voteBtnsWrap = document.getElementById('b-vote-btns');
    var nextWrap = document.getElementById('b-next-wrap');
    var btnNext = document.getElementById('btn-next-pair');
    var btnSkip = document.getElementById('vote-skip');

    function escHtml(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function fmtSz(bytes) {
      if (!bytes || bytes <= 0) return '0 MB';
      var mb = bytes / (1024 * 1024);
      return mb >= 0.95 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
    }

    function fmtEngine(eng) {
      return /webgpu/i.test(String(eng || '')) ? { label: 'WebGPU', cls: 'webgpu' } : { label: 'WebGL / Three.js', cls: 'webgl' };
    }

    function labColor(company) {
      var c = String(company || '').toLowerCase();
      if (c.indexOf('anthropic') !== -1) return '#ff9c6e';
      if (c.indexOf('openai') !== -1) return '#4ef2a6';
      if (c.indexOf('google') !== -1) return '#74b8ff';
      if (c.indexOf('stepfun') !== -1) return '#c084fc';
      if (c.indexOf('muse') !== -1) return '#f472b6';
      return '#ffd47a';
    }

    function setStatus(msg, isErr) {
      if (!statusEl) return;
      if (!msg) {
        statusEl.style.display = 'none';
        statusEl.textContent = '';
        return;
      }
      statusEl.style.display = 'block';
      statusEl.className = 'battle-status ' + (isErr ? 'err' : 'info');
      statusEl.textContent = msg;
    }

    function stopLive(side) {
      window.sbTrack?.('stop','',side);
      liveState[side] = false;
      clearTimeout(loadTimers[side]);
      var frame = document.getElementById('frame-' + side);
      var loader = document.getElementById('loader-' + side);
      var btn = document.getElementById('play-' + side);
      var video = document.getElementById('video-' + side);
      if (frame) {
        frame.classList.remove('active');
        frame.src = 'about:blank';
      }
      if (loader) loader.classList.add('hidden');
      if (btn) {
        btn.textContent = '\\u25B6 Play Live 3D';
        btn.classList.add('primary');
      }
      if (video && video.getAttribute('src')) {
        video.play().catch(function(){});
      }
    }

    function toggleLive(side) {
      if (!currentPair) return;
      if (liveState[side]) {
        stopLive(side);
        return;
      }
      var w = side === 'a' ? currentPair.world_a : currentPair.world_b;
      if (!w || !w.world_url) return;
      liveState[side] = true;
      var frame = document.getElementById('frame-' + side);
      var loader = document.getElementById('loader-' + side);
      var btn = document.getElementById('play-' + side);
      var video = document.getElementById('video-' + side);
      if (video && video.pause) { try { video.pause(); } catch(e){} }
      if (loader) loader.classList.remove('hidden');
      clearTimeout(loadTimers[side]);
      loadTimers[side] = setTimeout(function(){
        if (loader) loader.classList.add('hidden');
      }, 3500);
      if (frame) {
        frame.onload = function(){
          clearTimeout(loadTimers[side]);
          if (loader) loader.classList.add('hidden');
        };
        frame.classList.add('active');
        frame.src = w.world_url;
        window.sbTrack?.('start',w.slug,side);
      }
      if (btn) {
        btn.textContent = 'Back to Clip';
        btn.classList.remove('primary');
      }
    }

    function renderPane(side, w) {
      stopLive(side);
      var pane = document.getElementById('pane-' + side);
      var titleEl = document.getElementById('title-' + side);
      var engEl = document.getElementById('eng-' + side);
      var sizeEl = document.getElementById('size-' + side);
      var posterEl = document.getElementById('poster-' + side);
      var videoEl = document.getElementById('video-' + side);
      var taglineEl = document.getElementById('tagline-' + side);
      var controlsEl = document.getElementById('controls-' + side);
      var revealEl = document.getElementById('reveal-' + side);

      if (pane) pane.classList.remove('is-winner', 'is-loser', 'is-tie', 'is-revealed');
      if (titleEl) titleEl.textContent = w.title || 'Mystery World';
      var eng = fmtEngine(w.engine);
      if (engEl) {
        engEl.textContent = eng.label;
        engEl.className = 'g-chip engine ' + eng.cls;
      }
      if (sizeEl) sizeEl.textContent = fmtSz(w.initial_download_bytes);
      if (taglineEl) taglineEl.textContent = w.tagline || '';
      if (controlsEl) {
        controlsEl.textContent = w.controls_hint ? ('Controls: ' + w.controls_hint) : '';
        controlsEl.style.display = w.controls_hint ? '' : 'none';
      }
      if (revealEl) {
        revealEl.innerHTML = '';
        revealEl.classList.remove('open');
      }

      var hero = (w.screenshots && w.screenshots.find(function(s){ return s.role === 'hero'; })) || null;
      var imgUrl = hero ? hero.url : (w.preview_endpoint || '');
      if (posterEl) {
        posterEl.src = imgUrl;
        posterEl.alt = (w.title || 'World') + ' preview';
      }
      if (videoEl) {
        if (w.preview_clip_url) {
          videoEl.muted = true;
          videoEl.defaultMuted = true;
          videoEl.playsInline = true;
          videoEl.setAttribute('muted', '');
          videoEl.setAttribute('playsinline', '');
          videoEl.setAttribute('webkit-playsinline', '');
          videoEl.style.display = 'block';
          videoEl.poster = imgUrl;
          videoEl.src = w.preview_clip_url;
          videoEl.load();
          videoEl.play().catch(function(){});
        } else {
          videoEl.pause();
          videoEl.removeAttribute('src');
          videoEl.load();
          videoEl.style.display = 'none';
        }
      }
    }

    function setVoteButtonsDisabled(disabled) {
      document.querySelectorAll('#b-vote-btns button').forEach(function(b){ b.disabled = disabled; });
    }

    function loadNextPair() {
      if (isLoading) return;
      isLoading = true;
      hasVoted = false;
      setStatus('');
      setVoteButtonsDisabled(true);
      if (voteBtnsWrap) voteBtnsWrap.style.display = 'flex';
      if (nextWrap) nextWrap.style.display = 'none';

      var excl = recentSlugs.slice(-6).join(',');
      var url = '/api/battle/pair' + (excl ? ('?exclude=' + encodeURIComponent(excl)) : '');
      fetch(url, { cache: 'no-store' })
        .then(function(r){ return r.json().then(function(d){ return { ok: r.ok, d: d }; }); })
        .then(function(res){
          if (!res.ok || !res.d || !res.d.ok) {
            setStatus((res.d && res.d.error) || 'Could not load a matchup. Please retry.', true);
            return;
          }
          currentPair = { world_a: res.d.world_a, world_b: res.d.world_b };
          recentSlugs.push(res.d.world_a.slug, res.d.world_b.slug);
          if (recentSlugs.length > 10) recentSlugs = recentSlugs.slice(-10);
          renderPane('a', res.d.world_a);
          renderPane('b', res.d.world_b);
          setVoteButtonsDisabled(false);
        })
        .catch(function(err){
          setStatus('Network error loading matchup: ' + err.message, true);
        })
        .finally(function(){
          isLoading = false;
        });
    }

    function renderReveal(side, info, outcome) {
      var pane = document.getElementById('pane-' + side);
      var revealEl = document.getElementById('reveal-' + side);
      if (!revealEl) return;
      var col = labColor(info.ai_company);
      var deltaStr = info.elo_delta > 0 ? ('+' + info.elo_delta) : String(info.elo_delta);
      var deltaCls = info.elo_delta > 0 ? 'pos' : (info.elo_delta < 0 ? 'neg' : 'flat');
      var outcomeLabel = outcome === 'win' ? 'WINNER' : (outcome === 'loss' ? 'RUNNER-UP' : 'TIE');
      if (pane) {
        pane.classList.add('is-revealed');
        if (outcome === 'win') pane.classList.add('is-winner');
        else if (outcome === 'loss') pane.classList.add('is-loser');
        else pane.classList.add('is-tie');
      }
      revealEl.innerHTML =
        '<div class="reveal-top">' +
          '<span class="reveal-outcome ' + outcome + '">' + outcomeLabel + '</span>' +
          '<span class="reveal-elo">Elo <b>' + escHtml(info.elo_after) + '</b> <span class="reveal-delta ' + deltaCls + '">' + escHtml(deltaStr) + '</span></span>' +
        '</div>' +
        '<div class="reveal-model">' +
          '<i class="g-dot" style="background:' + col + '"></i>' +
          '<strong>' + escHtml(info.ai_company) + '</strong>' +
          '<span>' + escHtml(info.model_name) + '</span>' +
          (info.model_release_label ? '<span class="reveal-rel">(' + escHtml(info.model_release_label) + ')</span>' : '') +
        '</div>' +
        '<div class="reveal-meta">' +
          '<span>Record: ' + info.wins + 'W - ' + info.losses + 'L - ' + info.ties + 'T</span>' +
          '<a href="/w/' + encodeURIComponent(info.slug) + '">World Details &rarr;</a>' +
        '</div>';
      revealEl.classList.add('open');
    }

    function submitVote(winner) {
      if (!currentPair || hasVoted || isLoading) return;
      hasVoted = true;
      setVoteButtonsDisabled(true);
      setStatus('');

      fetch('/api/battle/vote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug_a: currentPair.world_a.slug,
          slug_b: currentPair.world_b.slug,
          winner: winner
        })
      })
        .then(function(r){ return r.json().then(function(d){ return { ok: r.ok, d: d }; }); })
        .then(function(res){
          if (!res.ok || !res.d || !res.d.ok) {
            hasVoted = false;
            setVoteButtonsDisabled(false);
            setStatus((res.d && res.d.error) || 'Could not record vote.', true);
            return;
          }
          window.sbTrack?.('battle');
          sessionCount += 1;
          if (sessionEl) sessionEl.textContent = String(sessionCount);
          var outA = winner === 'a' ? 'win' : (winner === 'b' ? 'loss' : 'tie');
          var outB = winner === 'b' ? 'win' : (winner === 'a' ? 'loss' : 'tie');
          renderReveal('a', res.d.world_a, outA);
          renderReveal('b', res.d.world_b, outB);
          if (voteBtnsWrap) voteBtnsWrap.style.display = 'none';
          if (nextWrap) nextWrap.style.display = 'flex';
        })
        .catch(function(err){
          hasVoted = false;
          setVoteButtonsDisabled(false);
          setStatus('Network error submitting vote: ' + err.message, true);
        });
    }

    var playA = document.getElementById('play-a');
    var playB = document.getElementById('play-b');
    if (playA) playA.addEventListener('click', function(){ toggleLive('a'); });
    if (playB) playB.addEventListener('click', function(){ toggleLive('b'); });

    document.querySelectorAll('#b-vote-btns button[data-winner]').forEach(function(btn){
      btn.addEventListener('click', function(){
        submitVote(btn.getAttribute('data-winner'));
      });
    });
    if (btnSkip) btnSkip.addEventListener('click', loadNextPair);
    if (btnNext) btnNext.addEventListener('click', loadNextPair);

    window.addEventListener('keydown', function(e){
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      var k = e.key.toLowerCase();
      if (!hasVoted) {
        if (k === 'a' || k === '1') submitVote('a');
        else if (k === 't' || k === '2') submitVote('tie');
        else if (k === 'b' || k === '3') submitVote('b');
        else if (k === 's') loadNextPair();
      } else {
        if (k === 'n' || e.key === 'Enter') loadNextPair();
      }
    });

    loadNextPair();
  })();
  </script>`;

  return renderShell({
    title: "Blind A/B Arena Battle | SkyBench",
    description:
      "Compare two mystery AI-built 3D worlds side by side, watch gameplay clips or play live, and vote to reveal both AI models and update SkyBench Arena Elo.",
    activeNav: "battle",
    body,
    extraScripts: battleScript,
  });
}

export function renderExternalPage(snapshot: PlazaSnapshot, sponsorEmail: string): string {
  const externalWorlds = snapshot.worlds.filter((w) => w.external_launch);
  const inlineCount = snapshot.worlds.length - externalWorlds.length;
  const safeJson = JSON.stringify(externalWorlds).replace(/</g, "\\u003c");

  const body = `
  <main class="grid-page">
    <section class="grid-toolbar" aria-label="Off-Site Worlds filters">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <div class="hud-kicker" style="margin-bottom:4px;">Direct-Launch Gallery · Opens on Creator Site</div>
          <h1 style="margin:0;font-size:22px;line-height:1.2;">Off-Site 3D AI Worlds (${externalWorlds.length})</h1>
          <p style="margin:6px 0 0;font-size:13px;color:var(--muted);max-width:780px;">
            Real 3D AI worlds whose hosts block inline iframe embedding (X-Frame-Options, CSP frame-ancestors, Claude Artifacts, itch.io) or exceed the 100 MB instant-embed limit. Every world here opens directly on the creator's site in a new tab while keeping the <a href="/">2D Grid (${inlineCount})</a> and <a href="/plaza">3D Sky Plaza</a> 100% instant-playable.
          </p>
        </div>
        <a class="btn primary" href="/">&larr; Back to Instant-Play Grid (${inlineCount})</a>
      </div>
      <div class="grid-bar-row">
        <input type="search" id="ext-search" class="g-search" placeholder="Search off-site worlds, models, creators, tags..." autocomplete="off">
        <div class="grid-pills" id="ext-reasons" role="group" aria-label="Filter by launch reason">
          <button type="button" class="g-pill active" data-reason="all">All Reasons</button>
          <button type="button" class="g-pill" data-reason="Host Blocks Iframe">Host Blocks Iframe</button>
          <button type="button" class="g-pill" data-reason="Claude Artifact">Claude Artifacts</button>
          <button type="button" class="g-pill" data-reason="itch.io Host">itch.io</button>
          <button type="button" class="g-pill" data-reason="Heavy World (>100 MB)">Heavy (&gt;100 MB)</button>
        </div>
      </div>
      <div class="grid-bar-row">
        <div class="grid-pills" id="ext-labs" role="group" aria-label="Filter by AI lab"></div>
      </div>
    </section>

    <div class="grid-status-row">
      <span id="ext-count">Showing ${externalWorlds.length} off-site worlds</span>
      <span class="desktop-hint">Click any card to play directly on the creator's site in a new tab</span>
    </div>

    <section class="g-cards cinema" id="ext-cards" aria-label="Off-Site 3D AI Worlds grid">
      ${externalWorlds.map((w) => `<a href="${esc(w.world_url)}" target="_blank" rel="noopener noreferrer">${esc(w.title)} (${esc(w.external_reason)})</a>`).join("")}
    </section>

    <footer class="footer-note">
      <span>SkyBench Off-Site Worlds (@advancedsuperintelligence) · <a href="/">2D Grid (${inlineCount} Instant-Play)</a> · <a href="/plaza">3D Sky Plaza</a></span>
      <span>Sponsor inquiries: <a href="mailto:${esc(sponsorEmail)}">${esc(sponsorEmail)}</a></span>
    </footer>
  </main>`;

  const extScript = `<script>
  (function(){
    var worlds = ${safeJson};
    var gridEl = document.getElementById('ext-cards');
    var countEl = document.getElementById('ext-count');
    var searchEl = document.getElementById('ext-search');
    var labBarEl = document.getElementById('ext-labs');
    var reasonBarEl = document.getElementById('ext-reasons');
    var state = { q: '', lab: 'all', reason: 'all' };
    var activeVid = null;
    var activeWrap = null;

    function escH(s) {
      return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
    function fmtSz(b) {
      if (!b || b <= 0) return 'External';
      var mb = b / (1024 * 1024);
      return mb >= 0.95 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
    }
    function labColor(company) {
      var c = String(company || '').toLowerCase();
      if (c.indexOf('anthropic') >= 0) return '#f59e6b';
      if (c.indexOf('openai') >= 0) return '#4ef2a6';
      if (c.indexOf('google') >= 0) return '#60a5fa';
      if (c.indexOf('xai') >= 0) return '#c084fc';
      return '#e2b65a';
    }
    function stopVid() {
      if (activeVid) { try { activeVid.pause(); activeVid.remove(); } catch(e){} activeVid = null; }
      if (activeWrap) { activeWrap.classList.remove('playing-clip'); activeWrap = null; }
    }
    function startVid(wrap, url) {
      if (!wrap || !url || activeWrap === wrap) return;
      stopVid();
      var v = document.createElement('video');
      v.className = 'g-card-video';
      v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true; v.autoplay = true;
      v.setAttribute('muted',''); v.setAttribute('playsinline',''); v.setAttribute('webkit-playsinline','');
      v.src = url;
      v.addEventListener('playing', function(){ if (activeWrap === wrap) wrap.classList.add('playing-clip'); }, { once: true });
      wrap.appendChild(v);
      activeVid = v; activeWrap = wrap;
      v.play().catch(function(){});
    }
    function buildLabs() {
      if (!labBarEl) return;
      var counts = {};
      worlds.forEach(function(w){ var k = w.ai_company || 'Other'; counts[k] = (counts[k] || 0) + 1; });
      var labs = Object.keys(counts).sort(function(a,b){ return counts[b] - counts[a] || a.localeCompare(b); });
      var html = '<button type="button" class="g-pill ' + (state.lab === 'all' ? 'active' : '') + '" data-lab="all">All Labs <span class="g-pill-n">' + worlds.length + '</span></button>';
      labs.forEach(function(lab){
        var act = state.lab === lab ? 'active' : '';
        html += '<button type="button" class="g-pill ' + act + '" data-lab="' + escH(lab) + '"><i class="g-dot" style="background:' + labColor(lab) + '"></i>' + escH(lab) + ' <span class="g-pill-n">' + counts[lab] + '</span></button>';
      });
      labBarEl.innerHTML = html;
      labBarEl.querySelectorAll('button[data-lab]').forEach(function(btn){
        btn.addEventListener('click', function(){
          state.lab = btn.getAttribute('data-lab') || 'all';
          buildLabs();
          render();
        });
      });
    }
    function render() {
      stopVid();
      var q = state.q.trim().toLowerCase();
      var list = worlds.filter(function(w){
        if (state.lab !== 'all' && (w.ai_company || 'Other') !== state.lab) return false;
        if (state.reason !== 'all' && (w.external_reason || '') !== state.reason) return false;
        if (q) {
          var hay = [w.title, w.tagline, w.description, w.ai_company, w.model_name, w.builder_handle, w.external_reason].concat(w.tags || []).join(' ').toLowerCase();
          if (hay.indexOf(q) < 0) return false;
        }
        return true;
      });
      if (countEl) countEl.textContent = 'Showing ' + list.length + ' of ' + worlds.length + ' off-site worlds';
      if (!gridEl) return;
      if (list.length === 0) {
        gridEl.innerHTML = '<div class="g-empty"><h3>No off-site worlds match your filters</h3><p>Try clearing your search or switching back to All Reasons.</p></div>';
        return;
      }
      gridEl.innerHTML = list.map(function(w){
        var hero = (w.screenshots && w.screenshots.find(function(s){ return s.role === 'hero'; })) || null;
        var imgUrl = hero ? hero.url : w.preview_endpoint;
        var col = labColor(w.ai_company);
        var host = '';
        try { host = new URL(w.world_url).hostname.replace(/^www\\./i, ''); } catch(e) {}
        return '<article class="g-card" data-slug="' + escH(w.slug) + '">' +
          '<a class="g-media" href="' + escH(w.world_url) + '" target="_blank" rel="noopener noreferrer" data-ext-play="' + escH(w.slug) + '" data-clip="' + escH(w.preview_clip_url || '') + '" title="Play ' + escH(w.title) + ' on ' + escH(host || 'creator site') + '">' +
            '<img src="' + escH(imgUrl) + '" alt="' + escH(w.title) + ' preview" loading="lazy">' +
            '<div class="g-media-top">' +
              '<div class="g-media-left">' +
                '<span class="g-chip spotlight">' + escH(w.external_reason || 'Opens in New Tab') + '</span>' +
              '</div>' +
              '<div class="g-media-right">' +
                (w.preview_clip_url ? '<span class="g-chip clip">HOVER CLIP</span>' : '') +
                '<span class="g-chip size">' + escH(fmtSz(w.initial_download_bytes)) + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="g-play-hover"><span class="g-play-pill">&#9654; Play on ' + escH(host || 'Creator Site') + ' &nearr;</span></div>' +
          '</a>' +
          '<div class="g-body">' +
            '<div class="g-model-row">' +
              '<span class="g-model-badge" style="border-color:' + col + '55"><i class="g-dot" style="background:' + col + '"></i><b>' + escH(w.ai_company) + '</b> &middot; ' + escH(w.model_name) + '</span>' +
              '<span class="g-rel-date">' + escH(host) + '</span>' +
            '</div>' +
            '<h2 class="g-title">' + escH(w.title) + '</h2>' +
            '<p class="g-tagline">' + escH(w.tagline) + '</p>' +
            '<div class="g-meta-foot">' +
              '<span class="g-builder">by ' + escH(w.builder_handle) + ' &middot; ' + (w.plays_count || 0) + ' plays</span>' +
              '<div class="g-actions">' +
                '<button type="button" class="g-act-btn vote-btn" data-vote-slug="' + escH(w.slug) + '" title="Upvote">&#9650; <span>' + (w.votes_count || 0) + '</span></button>' +
                '<a class="g-act-btn primary" href="' + escH(w.world_url) + '" target="_blank" rel="noopener noreferrer" data-ext-play="' + escH(w.slug) + '">&#9654; Play &nearr;</a>' +
                '<a class="g-act-btn" href="/w/' + encodeURIComponent(w.slug) + '" title="Details and share link">Share</a>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</article>';
      }).join('');

      gridEl.querySelectorAll('.g-card').forEach(function(card){
        var media = card.querySelector('.g-media');
        var clip = media ? media.getAttribute('data-clip') : '';
        if (media && clip) {
          card.addEventListener('mouseenter', function(){ startVid(media, clip); });
          card.addEventListener('mouseleave', function(){ if (activeWrap === media) stopVid(); });
        }
      });
      gridEl.querySelectorAll('[data-ext-play]').forEach(function(el){
        el.addEventListener('click', function(){
          var slug = el.getAttribute('data-ext-play');
          if (!slug) return;
          window.sbTrack?.('start', slug);
          fetch('/api/world/' + encodeURIComponent(slug) + '/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ seconds: 5 })
          }).catch(function(){});
        });
      });
      gridEl.querySelectorAll('[data-vote-slug]').forEach(function(btn){
        btn.addEventListener('click', function(){
          var slug = btn.getAttribute('data-vote-slug');
          if (!slug) return;
          btn.disabled = true;
          fetch('/api/world/' + encodeURIComponent(slug) + '/vote', { method: 'POST' })
            .then(function(r){ return r.json(); })
            .then(function(out){
              if (out && out.ok && typeof out.votes_count === 'number') {
                var sp = btn.querySelector('span');
                if (sp) sp.textContent = String(out.votes_count);
                btn.classList.add('voted');
              }
            })
            .catch(function(){})
            .finally(function(){ btn.disabled = false; });
        });
      });
    }

    if (searchEl) searchEl.addEventListener('input', function(){ state.q = searchEl.value; render(); });
    if (reasonBarEl) {
      reasonBarEl.querySelectorAll('button[data-reason]').forEach(function(btn){
        btn.addEventListener('click', function(){
          reasonBarEl.querySelectorAll('button[data-reason]').forEach(function(b){ b.classList.remove('active'); });
          btn.classList.add('active');
          state.reason = btn.getAttribute('data-reason') || 'all';
          render();
        });
      });
    }
    buildLabs();
    render();
  })();
  </script>`;

  return renderShell({
    title: "Off-Site 3D AI Worlds | SkyBench",
    description:
      "Playable 3D AI worlds that open directly on their creator sites (hosts that block inline iframe embedding, Claude Artifacts, itch.io, and heavy >100 MB worlds).",
    activeNav: "external",
    body,
    extraScripts: extScript,
  });
}

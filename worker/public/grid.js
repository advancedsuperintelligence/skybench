/**
 * SkyBench 2D Full-Screen Grid View Controller
 * Filters, sorts (with Newest-Model Frontier Bias), plays hover looping MP4 previews,
 * and launches sandboxed 3D worlds in-place.
 *
 * Public Identity: @advancedsuperintelligence
 * License: 0BSD
 */

(function () {
  const data = window.__SKYBENCH_GRID_DATA__ || { worlds: [], stats: {} };
  const rawWorlds = Array.isArray(data.worlds) ? data.worlds.slice() : [];
  let allWorlds = rawWorlds.filter((w) => !w.external_launch);

  const gridEl = document.getElementById("grid-cards");
  const countEl = document.getElementById("grid-count");
  const searchEl = document.getElementById("grid-search");
  const sortEl = document.getElementById("grid-sort");
  const modelEl = document.getElementById("grid-model");
  const labBarEl = document.getElementById("grid-labs");
  const quickBarEl = document.getElementById("grid-quick");
  const showdownBarEl = document.getElementById("grid-showdowns");
  const biasBtn = document.getElementById("btn-new-bias");
  const densityBtn = document.getElementById("btn-density");
  const clearBtn = document.getElementById("btn-clear-filters");
  const mobileFiltersBtn = document.getElementById("btn-mobile-filters");
  const toolbarEl = document.querySelector(".grid-toolbar");

  // Portal modal elements
  const portalOverlay = document.getElementById("portal-overlay");
  const portalFrame = document.getElementById("portal-frame");
  const portalLoader = document.getElementById("portal-loader");
  const portalLoaderText = document.getElementById("portal-loader-text");
  const portalTitle = document.getElementById("portal-title");
  const portalBadges = document.getElementById("portal-badges");
  const portalLicense = document.getElementById("portal-license");
  const portalCuratedBadge = document.getElementById("portal-curated-badge");
  const portalCuratedStrip = document.getElementById("portal-curated-strip");
  const portalRepo = document.getElementById("portal-repo");
  const portalClip = document.getElementById("portal-clip");
  const portalDirect = document.getElementById("portal-direct");
  const portalVote = document.getElementById("portal-vote");
  const portalBack = document.getElementById("portal-back");
  const portalRandom = document.getElementById("portal-random");
  const portalReport = document.getElementById("portal-report");

  const SHOWDOWNS = {
    dioramas: {
      label: "Hyper-Detailed Dioramas",
      slugs: [
        "kiri-no-mori-gemini4",
        "kiri-no-mori-glm54",
        "kiri-no-mori-gemini4-neon",
        "eldermere-opus",
      ],
    },
    observatory: {
      label: "3D Floating Observatory",
      slugs: [
        "observatory-opus56",
        "observatory-sonnet56",
        "observatory-orchestrator56",
      ],
    },
    world_slices: {
      label: "World Slices XL",
      slugs: [
        "world-slices-gemini-neon",
        "world-slices-sonnet56",
      ],
    },
    sunforge: {
      label: "Sunforge: Skybound",
      slugs: ["sunforge-skybound", "sunforge-skybound-haiku"],
    },
    arena: {
      label: "Infinite Arena Games",
      slugs: [
        "voidrush-opus",
        "void-dept-sol61",
        "aetherfall-ember",
        "emberwake-opus",
        "lumen-spark",
        "ouroboros-gemini4",
      ],
    },
  };

  const params = new URLSearchParams(window.location.search);
  const state = {
    q: params.get("q") || "",
    lab: params.get("lab") || "all",
    model: params.get("model") || "all",
    showdown: params.get("showdown") || "all",
    sort: params.get("sort") || "frontier",
    newModelBias: params.get("bias") === "on",
    onlyNewModels: params.get("new") === "1",
    onlySpotlights: params.get("spotlights") === "1",
    onlyFeatherweight: params.get("fw") === "1",
    onlyVideo: params.get("video") === "1",
    density: localStorage.getItem("skybench_grid_density") || "cinema",
  };

  let activePortalWorld = null;
  let playPingTimer = null;
  let loaderTimeout = null;
  let activeHoverVideo = null;
  let activeHoverWrap = null;
  let selectedSlug = null;
  let hoveredSlug = null;

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtSize(bytes) {
    if (!bytes || bytes <= 0) return "0 MB";
    const mb = bytes / (1024 * 1024);
    if (mb >= 0.95) return `${mb.toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  function formatEngineChip(engine) {
    if (/webgpu/i.test(String(engine || ""))) {
      return { label: "WebGPU", cls: "webgpu" };
    }
    return { label: "WebGL / Three.js", cls: "webgl" };
  }

  function labColor(company) {
    const c = String(company || "").toLowerCase();
    if (c.includes("anthropic")) return "#f59e6b";
    if (c.includes("openai")) return "#4ef2a6";
    if (c.includes("google")) return "#60a5fa";
    if (c.includes("stepfun")) return "#c084fc";
    if (c.includes("muse")) return "#f472b6";
    if (c.includes("minimax")) return "#facc15";
    if (c.includes("zhipu")) return "#38bdf8";
    if (c.includes("stealth")) return "#a78bfa";
    return "#e2b65a";
  }

  function parseIsoDateMs(iso) {
    if (!iso) return 0;
    const t = Date.parse(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
    return Number.isFinite(t) ? t : 0;
  }

  // Compute reference "now" as max(Date.now(), newest model release date) so recency math stays stable
  function getRefNowMs() {
    let maxMs = Date.now();
    for (const w of allWorlds) {
      const m = parseIsoDateMs(w.model_released_at);
      if (m > maxMs) maxMs = m;
    }
    return maxMs;
  }

  function daysSinceModelRelease(w, refNowMs) {
    const ms = parseIsoDateMs(w.model_released_at);
    if (!ms) return 365;
    return Math.max(0, (refNowMs - ms) / 86_400_000);
  }

  function isNewModel(w, refNowMs) {
    return daysSinceModelRelease(w, refNowMs) <= 14;
  }

  function popularityScore(w) {
    return (
      (w.score || 0) * 1.4 +
      (w.votes_count || 0) * 6 +
      (w.plays_count || 0) * 1.2 +
      (w.is_curated ? 12 : 0) +
      (w.ring === 1 ? 8 : w.ring === 2 ? 4 : 0)
    );
  }

  function frontierBiasScore(w, refNowMs) {
    const days = daysSinceModelRelease(w, refNowMs);
    // Strong smooth recency curve: 0 days => +140, 7 days => +95, 14 days => +65, 30 days => +28, 90+ days => ~2
    const recencyBoost = 140 * Math.exp(-days / 18);
    const pop = popularityScore(w);
    return (state.newModelBias ? recencyBoost : 0) + pop;
  }

  function syncUrl() {
    const p = new URLSearchParams();
    if (state.sort !== "frontier") p.set("sort", state.sort);
    if (state.newModelBias) p.set("bias", "on");
    if (state.lab !== "all") p.set("lab", state.lab);
    if (state.model !== "all") p.set("model", state.model);
    if (state.showdown !== "all") p.set("showdown", state.showdown);
    if (state.q.trim()) p.set("q", state.q.trim());
    if (state.onlyNewModels) p.set("new", "1");
    if (state.onlySpotlights) p.set("spotlights", "1");
    if (state.onlyFeatherweight) p.set("fw", "1");
    if (state.onlyVideo) p.set("video", "1");
    const qs = p.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    try {
      window.history.replaceState(null, "", nextUrl);
    } catch {}
  }

  function buildLabPills() {
    if (!labBarEl) return;
    const counts = new Map();
    for (const w of allWorlds) {
      const c = w.ai_company || "Other";
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    const labs = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    let html = `<button type="button" class="g-pill ${state.lab === "all" ? "active" : ""}" data-lab="all">All Labs <span class="g-pill-n">${allWorlds.length}</span></button>`;
    for (const [lab, cnt] of labs) {
      const col = labColor(lab);
      const act = state.lab.toLowerCase() === lab.toLowerCase() ? "active" : "";
      html += `<button type="button" class="g-pill ${act}" data-lab="${esc(lab)}"><i class="g-dot" style="background:${col}"></i>${esc(lab)} <span class="g-pill-n">${cnt}</span></button>`;
    }
    labBarEl.innerHTML = html;
    labBarEl.querySelectorAll("button[data-lab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.lab = btn.getAttribute("data-lab") || "all";
        if (state.lab !== "all" && state.model !== "all") {
          const match = allWorlds.some(
            (w) =>
              w.ai_company.toLowerCase() === state.lab.toLowerCase() &&
              `${w.ai_company}::${w.model_name}` === state.model
          );
          if (!match) state.model = "all";
        }
        buildLabPills();
        buildModelSelect();
        renderGrid();
      });
    });
  }

  function buildModelSelect() {
    if (!modelEl) return;
    const map = new Map();
    for (const w of allWorlds) {
      if (state.lab !== "all" && w.ai_company.toLowerCase() !== state.lab.toLowerCase()) continue;
      const key = `${w.ai_company}::${w.model_name}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          key,
          lab: w.ai_company,
          model: w.model_name,
          released_at: w.model_released_at || "",
          label: w.model_release_label || "",
          count: 1,
        });
      }
    }
    const items = Array.from(map.values()).sort((a, b) => {
      const diff = parseIsoDateMs(b.released_at) - parseIsoDateMs(a.released_at);
      if (diff !== 0) return diff;
      return a.model.localeCompare(b.model);
    });
    let html = `<option value="all">All Models (${items.length})</option>`;
    for (const it of items) {
      const sel = state.model === it.key ? "selected" : "";
      const rel = it.label ? ` · ${it.label}` : "";
      html += `<option value="${esc(it.key)}" ${sel}>${esc(it.lab)} · ${esc(it.model)}${esc(rel)} (${it.count})</option>`;
    }
    modelEl.innerHTML = html;
  }

  function syncQuickChips() {
    if (biasBtn) {
      biasBtn.classList.toggle("active", state.newModelBias);
      biasBtn.textContent = state.newModelBias ? "Newest Model Bias: ON" : "Newest Model Bias: OFF";
      biasBtn.style.display = state.sort === "frontier" ? "" : "none";
    }
    if (densityBtn) {
      densityBtn.textContent = state.density === "cinema" ? "Density: Cinema" : "Density: Compact";
    }
    if (gridEl) {
      gridEl.classList.toggle("cinema", state.density === "cinema");
    }
    if (quickBarEl) {
      quickBarEl.querySelectorAll("button[data-quick]").forEach((b) => {
        const k = b.getAttribute("data-quick");
        const on =
          (k === "new" && state.onlyNewModels) ||
          (k === "spotlights" && state.onlySpotlights) ||
          (k === "fw" && state.onlyFeatherweight) ||
          (k === "video" && state.onlyVideo);
        b.classList.toggle("active", on);
      });
    }
    if (showdownBarEl) {
      showdownBarEl.querySelectorAll("button[data-showdown]").forEach((b) => {
        const k = b.getAttribute("data-showdown") || "all";
        b.classList.toggle("active", state.showdown === k);
      });
    }
    if (mobileFiltersBtn && toolbarEl) {
      let activeCount = 0;
      if (state.sort !== "frontier") activeCount++;
      if (state.model !== "all") activeCount++;
      if (state.showdown !== "all") activeCount++;
      if (state.newModelBias) activeCount++;
      if (state.onlyNewModels) activeCount++;
      if (state.onlySpotlights) activeCount++;
      if (state.onlyFeatherweight) activeCount++;
      if (state.onlyVideo) activeCount++;
      const isOpen = toolbarEl.classList.contains("mobile-filters-open");
      const countTxt = activeCount > 0 ? ` (${activeCount})` : "";
      mobileFiltersBtn.innerHTML = `Filters${countTxt} ${isOpen ? "&#9652;" : "&#9662;"}`;
      mobileFiltersBtn.classList.toggle("active", isOpen || activeCount > 0);
      mobileFiltersBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
    }
  }

  function stopGridVideo() {
    if (activeHoverVideo) {
      try {
        activeHoverVideo.pause();
        activeHoverVideo.removeAttribute("src");
        activeHoverVideo.load();
      } catch {}
      activeHoverVideo.remove();
      activeHoverVideo = null;
    }
    if (activeHoverWrap) {
      activeHoverWrap.classList.remove("playing-clip");
      const oldCard = activeHoverWrap.closest(".g-card");
      if (oldCard) {
        oldCard.classList.remove("is-playing-video");
        const chip = oldCard.querySelector(".g-chip.clip");
        if (chip) chip.textContent = "HOVER CLIP";
      }
      activeHoverWrap = null;
    }
  }

  function startGridVideo(wrap, clipUrl) {
    if (!clipUrl || !wrap) return;
    if (activeHoverWrap === wrap) return;
    stopGridVideo();
    const vid = document.createElement("video");
    vid.className = "g-card-video";
    vid.muted = true;
    vid.defaultMuted = true;
    vid.loop = true;
    vid.playsInline = true;
    vid.autoplay = true;
    vid.preload = "auto";
    vid.setAttribute("muted", "");
    vid.setAttribute("playsinline", "");
    vid.setAttribute("webkit-playsinline", "");
    vid.src = clipUrl;
    const markPlaying = () => {
      if (activeHoverWrap === wrap) {
        wrap.classList.add("playing-clip");
        const card = wrap.closest(".g-card");
        if (card) {
          card.classList.add("is-playing-video");
          const chip = card.querySelector(".g-chip.clip");
          if (chip) chip.textContent = "PLAYING";
        }
      }
    };
    vid.addEventListener("playing", markPlaying, { once: true });
    vid.addEventListener("loadeddata", markPlaying, { once: true });
    wrap.appendChild(vid);
    activeHoverVideo = vid;
    activeHoverWrap = wrap;
    vid.play().catch(() => {});
  }

  function syncSelectedCardClass() {
    if (!gridEl) return;
    gridEl.querySelectorAll(".g-card").forEach((card) => {
      const slug = card.getAttribute("data-slug");
      card.classList.toggle("selected", Boolean(selectedSlug && slug === selectedSlug));
    });
  }

  function syncGridVideo() {
    syncSelectedCardClass();
    if (activePortalWorld || !gridEl) {
      stopGridVideo();
      return;
    }
    const hoverCard = hoveredSlug ? gridEl.querySelector(`.g-card[data-slug="${CSS.escape(hoveredSlug)}"]`) : null;
    const hoverWrap = hoverCard ? hoverCard.querySelector(".g-media") : null;
    const hoverClip = hoverWrap ? hoverWrap.getAttribute("data-clip") : "";

    const selCard = selectedSlug ? gridEl.querySelector(`.g-card[data-slug="${CSS.escape(selectedSlug)}"]`) : null;
    const selWrap = selCard ? selCard.querySelector(".g-media") : null;
    const selClip = selWrap ? selWrap.getAttribute("data-clip") : "";

    if (hoverWrap && hoverClip) {
      startGridVideo(hoverWrap, hoverClip);
    } else if (selWrap && selClip) {
      startGridVideo(selWrap, selClip);
    } else {
      stopGridVideo();
    }
  }

  function getFilteredAndSorted() {
    const refNowMs = getRefNowMs();
    const q = state.q.trim().toLowerCase();
    const activeShowdown = state.showdown !== "all" ? SHOWDOWNS[state.showdown] || null : null;
    const list = allWorlds.filter((w) => {
      if (activeShowdown && !activeShowdown.slugs.includes(w.slug)) return false;
      if (state.lab !== "all" && (w.ai_company || "").toLowerCase() !== state.lab.toLowerCase()) return false;
      if (state.model !== "all" && `${w.ai_company}::${w.model_name}` !== state.model) return false;
      if (state.onlyNewModels && !isNewModel(w, refNowMs)) return false;
      if (state.onlySpotlights && !w.is_curated) return false;
      if (state.onlyFeatherweight && !w.is_featherweight) return false;
      if (state.onlyVideo && !w.preview_clip_url) return false;
      if (q) {
        const hay = [
          w.title,
          w.tagline,
          w.description,
          w.ai_company,
          w.model_name,
          w.builder_handle,
          w.model_release_label,
          ...(w.tags || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      // Keep playable worlds ahead of offline worlds
      if (a.playable !== b.playable) return a.playable ? -1 : 1;

      if (state.sort === "frontier") {
        const diff = frontierBiasScore(b, refNowMs) - frontierBiasScore(a, refNowMs);
        if (Math.abs(diff) > 0.01) return diff;
        return parseIsoDateMs(b.model_released_at) - parseIsoDateMs(a.model_released_at);
      }
      if (state.sort === "elo") {
        const diff = (b.arena_elo || 1500) - (a.arena_elo || 1500);
        if (diff !== 0) return diff;
        return popularityScore(b) - popularityScore(a);
      }
      if (state.sort === "model_date") {
        const diff = parseIsoDateMs(b.model_released_at) - parseIsoDateMs(a.model_released_at);
        if (diff !== 0) return diff;
        return popularityScore(b) - popularityScore(a);
      }
      if (state.sort === "popular") {
        const diff = popularityScore(b) - popularityScore(a);
        if (Math.abs(diff) > 0.01) return diff;
        return (b.votes_count || 0) - (a.votes_count || 0);
      }
      if (state.sort === "submitted") {
        return parseIsoDateMs(b.created_at) - parseIsoDateMs(a.created_at);
      }
      if (state.sort === "model_name") {
        const c = (a.ai_company || "").localeCompare(b.ai_company || "");
        if (c !== 0) return c;
        const m = (a.model_name || "").localeCompare(b.model_name || "");
        if (m !== 0) return m;
        return popularityScore(b) - popularityScore(a);
      }
      if (state.sort === "weight") {
        return (a.initial_download_bytes || 9e9) - (b.initial_download_bytes || 9e9);
      }
      return 0;
    });

    return { list, refNowMs };
  }

  function renderGrid() {
    syncUrl();
    syncQuickChips();
    stopGridVideo();
    hoveredSlug = null;

    const { list, refNowMs } = getFilteredAndSorted();
    if (countEl) {
      const sortLabel = sortEl && sortEl.selectedOptions[0] ? sortEl.selectedOptions[0].textContent : "";
      countEl.textContent = `Showing ${list.length} of ${allWorlds.length} live worlds · ${sortLabel}`;
    }

    if (!gridEl) return;
    if (list.length === 0) {
      selectedSlug = null;
      gridEl.innerHTML = `<div class="g-empty"><h3>No worlds match your current filters</h3><p>Try clearing a filter or switching back to All Labs.</p></div>`;
      return;
    }

    // Always select the first visible card with a clip so the #1 item on screen is always playing
    const firstWithClip = list.find((w) => w.preview_clip_url) || list[0];
    selectedSlug = firstWithClip.slug;

    const html = list
      .map((w) => {
        const hero = (w.screenshots && w.screenshots.find((s) => s.role === "hero")) || null;
        const imgUrl = hero ? hero.url : w.preview_endpoint;
        const col = labColor(w.ai_company);
        const fresh = isNewModel(w, refNowMs);
        const sz = fmtSize(w.initial_download_bytes || 0);
        const ringTag = w.is_curated
          ? `<span class="g-chip spotlight">Spotlight</span>`
          : w.ring <= 3
          ? `<span class="g-chip">Ring ${w.ring}</span>`
          : "";
        const freshTag = fresh ? `<span class="g-chip new-model">NEW MODEL</span>` : "";
        const clipTag = w.preview_clip_url ? `<span class="g-chip clip">HOVER CLIP</span>` : "";
        const eng = formatEngineChip(w.engine);
        const engineTag = `<span class="g-chip engine ${eng.cls}">${esc(eng.label)}</span>`;
        const eloText = (w.arena_wins || 0) + (w.arena_losses || 0) + (w.arena_ties || 0) > 0 ? ` · Elo ${w.arena_elo || 1500}` : "";

        return `
        <article class="g-card" data-slug="${esc(w.slug)}">
          <div class="g-media" data-play-slug="${esc(w.slug)}" data-clip="${esc(w.preview_clip_url || "")}" title="Click to play ${esc(w.title)}">
            <img src="${esc(imgUrl)}" alt="${esc(w.title)} gameplay preview" loading="lazy">
            <div class="g-media-top">
              <div class="g-media-left">
                ${freshTag}
                ${ringTag}
                ${engineTag}
              </div>
              <div class="g-media-right">
                ${clipTag}
                <span class="g-chip size">${esc(sz)}</span>
              </div>
            </div>
            <div class="g-play-hover">
              <span class="g-play-pill">&#9654; Play World</span>
            </div>
          </div>
          <div class="g-body">
            <div class="g-model-row">
              <span class="g-model-badge" style="border-color:${col}55">
                <i class="g-dot" style="background:${col}"></i>
                <b>${esc(w.ai_company)}</b> · ${esc(w.model_name)}
              </span>
              <span class="g-rel-date" title="Lab model release date">${esc(w.model_release_label || w.model_released_at)}</span>
            </div>
            <h2 class="g-title">${esc(w.title)}</h2>
            <p class="g-tagline">${esc(w.tagline)}</p>
            <div class="g-meta-foot">
              <span class="g-builder">by ${esc(w.builder_handle)} · ${w.plays_count || 0} plays${eloText}</span>
              <div class="g-actions">
                <button type="button" class="g-act-btn vote-btn" data-vote-slug="${esc(w.slug)}" title="Upvote this world">&#9650; <span>${w.votes_count || 0}</span></button>
                <button type="button" class="g-act-btn primary" data-play-slug="${esc(w.slug)}">&#9654; Play</button>
                <a class="g-act-btn" href="/w/${encodeURIComponent(w.slug)}" title="Open embeddable share page with video preview">Share</a>
                <a class="g-act-btn" href="/plaza?world=${encodeURIComponent(w.slug)}" title="Open in 3D Sky Plaza">3D</a>
                <a class="g-act-btn" href="${esc(w.world_url)}" target="_blank" rel="noopener noreferrer" title="Open direct in new tab">&nearr;</a>
              </div>
            </div>
          </div>
        </article>`;
      })
      .join("");

    gridEl.innerHTML = html;

    // Bind hover video previews + click-to-select + play + upvote
    gridEl.querySelectorAll(".g-card").forEach((card) => {
      const slug = card.getAttribute("data-slug");
      card.addEventListener("mouseenter", () => {
        hoveredSlug = slug;
        syncGridVideo();
      });
      card.addEventListener("mouseleave", () => {
        if (hoveredSlug === slug) {
          hoveredSlug = null;
          syncGridVideo();
        }
      });
      const bodyEl = card.querySelector(".g-body");
      if (bodyEl) {
        bodyEl.addEventListener("click", (ev) => {
          if (ev.target && ev.target.closest("button, a")) return;
          selectedSlug = slug;
          syncGridVideo();
        });
      }
    });

    gridEl.querySelectorAll("[data-play-slug]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        ev.preventDefault();
        const slug = el.getAttribute("data-play-slug");
        if (slug) selectedSlug = slug;
        const w = allWorlds.find((x) => x.slug === slug);
        if (w) openWorldPortal(w);
      });
    });

    gridEl.querySelectorAll("[data-vote-slug]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const slug = btn.getAttribute("data-vote-slug");
        await handleVote(slug, btn);
      });
    });

    // Immediately start playing the selected card's video (first item on screen by default)
    syncGridVideo();
  }

  async function handleVote(slug, btnEl) {
    if (!slug) return;
    if (btnEl) btnEl.disabled = true;
    try {
      const res = await fetch(`/api/world/${encodeURIComponent(slug)}/vote`, { method: "POST" });
      const out = await res.json();
      if (out && out.ok) {
        window.sbTrack?.('vote',slug);
        const w = allWorlds.find((x) => x.slug === slug);
        if (w && typeof out.votes_count === "number") w.votes_count = out.votes_count;
        if (btnEl) {
          const sp = btnEl.querySelector("span");
          if (sp && typeof out.votes_count === "number") sp.textContent = String(out.votes_count);
          btnEl.classList.add("voted");
        }
        if (activePortalWorld && activePortalWorld.slug === slug && portalVote && typeof out.votes_count === "number") {
          portalVote.textContent = `\u25B2 Upvoted (${out.votes_count})`;
        }
      }
    } catch {
      // Ignore transient network errors
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  // ---------- Full-Screen Sandboxed Portal Overlay ----------
  function openWorldPortal(w) {
    if (!w || !portalOverlay || !portalFrame) return;
    stopGridVideo();
    activePortalWorld = w;
    portalTitle.textContent = w.title;
    portalBadges.textContent = `${w.ai_company} · ${w.model_name} (${w.model_release_label || w.model_released_at})`;
    if (portalLicense) {
      if (w.license_spdx) {
        portalLicense.textContent = w.license_spdx;
        portalLicense.style.display = "";
      } else {
        portalLicense.style.display = "none";
      }
    }
    if (portalCuratedBadge) portalCuratedBadge.style.display = w.is_curated ? "" : "none";
    if (portalCuratedStrip) portalCuratedStrip.style.display = w.is_curated ? "" : "none";
    if (portalRepo) {
      if (w.source_repo_url) {
        portalRepo.href = w.source_repo_url;
        portalRepo.style.display = "";
      } else {
        portalRepo.style.display = "none";
      }
    }
    if (portalClip) {
      if (w.video_url) {
        portalClip.href = w.video_url;
        portalClip.style.display = "";
      } else {
        portalClip.style.display = "none";
      }
    }
    if (portalDirect) portalDirect.href = w.world_url;
    if (portalVote) portalVote.textContent = `\u25B2 Upvote (${w.votes_count || 0})`;

    if (portalLoader) {
      portalLoader.classList.remove("hidden");
      if (portalLoaderText) portalLoaderText.textContent = `Loading ${w.title} (${w.ai_company} · ${w.model_name})...`;
    }
    clearTimeout(loaderTimeout);
    loaderTimeout = setTimeout(() => {
      if (portalLoader) portalLoader.classList.add("hidden");
    }, 3500);

    const isExternalOnly =
      /^https:\/\/(www\.)?(claude\.ai|ovrflo\.studio|spawn\.co)\//i.test(w.world_url || "") ||
      /opens in new tab/i.test(w.streaming_note || "");
    if (isExternalOnly) {
      window.open(w.world_url, "_blank", "noopener,noreferrer");
      clearTimeout(loaderTimeout);
      if (portalLoader) portalLoader.classList.add("hidden");
      const safeTitle = String(w.title || "World").replace(/[<>&"]/g, "");
      const safeUrl = String(w.world_url || "").replace(/"/g, "&quot;");
      let hostLabel = "Creator Site";
      try {
        hostLabel = new URL(w.world_url).hostname.replace(/^www\./i, "");
      } catch {}
      const badgeLabel = /claude\.ai$/i.test(hostLabel) ? "EXTERNAL CLAUDE ARTIFACT" : "EXTERNAL CREATOR HOST";
      portalFrame.removeAttribute("src");
      portalFrame.srcdoc = `<!doctype html><html><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0a101b;color:#eef3fb;font-family:system-ui,sans-serif;text-align:center;padding:24px;"><div style="max-width:460px;background:#121c2d;border:1.5px solid #e5b85c;border-radius:14px;padding:28px 24px;box-shadow:0 20px 50px rgba(0,0,0,.6);"><div style="font-size:12px;letter-spacing:.12em;color:#e5b85c;font-weight:800;margin-bottom:8px;">${badgeLabel}</div><h2 style="margin:0 0 10px;font-size:24px;">${safeTitle}</h2><p style="color:#9db0cc;font-size:14px;line-height:1.55;margin:0 0 20px;">${hostLabel} blocks third-party iframe embedding, so we opened this world directly in a new tab. If your browser blocked the popup, click below:</p><a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;border-radius:8px;background:linear-gradient(180deg,#d89b3c,#9e671c);color:#fff;font-weight:800;text-decoration:none;border:1px solid #f5d58b;">&#9654; Play ${safeTitle} on ${hostLabel} &#8599;</a></div></body></html>`;
    } else {
      portalFrame.removeAttribute("srcdoc");
      portalFrame.onload = () => {
        clearTimeout(loaderTimeout);
        if (portalLoader) portalLoader.classList.add("hidden");
      };
      portalFrame.src = w.world_url;
    }
    window.sbTrack?.('start',w.slug);
    portalOverlay.classList.add("open");
    document.body.style.overflow = "hidden";

    clearInterval(playPingTimer);
    fetch(`/api/world/${encodeURIComponent(w.slug)}/play`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seconds: 5 }),
    }).catch(() => {});
    playPingTimer = setInterval(() => {
      if (!activePortalWorld || document.hidden) return;
      fetch(`/api/world/${encodeURIComponent(activePortalWorld.slug)}/play`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seconds: 10 }),
      }).catch(() => {});
    }, 10000);
  }

  function closeWorldPortal() {
    window.sbTrack?.('stop');
    activePortalWorld = null;
    clearInterval(playPingTimer);
    clearTimeout(loaderTimeout);
    if (portalOverlay) portalOverlay.classList.remove("open");
    if (portalFrame) portalFrame.src = "about:blank";
    document.body.style.overflow = "";
    syncGridVideo();
  }

  if (portalBack) portalBack.addEventListener("click", closeWorldPortal);
  if (portalVote) {
    portalVote.addEventListener("click", () => {
      if (activePortalWorld) handleVote(activePortalWorld.slug, portalVote);
    });
  }
  if (portalRandom) {
    portalRandom.addEventListener("click", () => {
      const pool = allWorlds.filter((w) => w.playable && (!activePortalWorld || w.slug !== activePortalWorld.slug));
      if (pool.length) openWorldPortal(pool[Math.floor(Math.random() * pool.length)]);
    });
  }
  if (portalReport) {
    portalReport.addEventListener("click", async () => {
      if (!activePortalWorld) return;
      const reason = window.prompt(`Report an issue with "${activePortalWorld.title}":`, "Broken or unresponsive world");
      if (!reason) return;
      await fetch(`/api/world/${encodeURIComponent(activePortalWorld.slug)}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      }).catch(() => {});
      window.alert("Thank you. Your report has been logged.");
    });
  }
  function getGridColumnCount(cards) {
    if (!cards || cards.length <= 1) return 1;
    const top0 = cards[0].getBoundingClientRect().top;
    let cols = 1;
    for (let i = 1; i < cards.length; i++) {
      if (Math.abs(cards[i].getBoundingClientRect().top - top0) < 14) cols++;
      else break;
    }
    return Math.max(1, cols);
  }

  function moveGridSelection(key) {
    if (!gridEl) return;
    const cards = Array.from(gridEl.querySelectorAll(".g-card"));
    if (cards.length === 0) return;
    let idx = selectedSlug ? cards.findIndex((c) => c.getAttribute("data-slug") === selectedSlug) : 0;
    if (idx < 0) idx = 0;

    let nextIdx = idx;
    if (key === "ArrowRight") {
      nextIdx = (idx + 1) % cards.length;
    } else if (key === "ArrowLeft") {
      nextIdx = (idx - 1 + cards.length) % cards.length;
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      const cols = getGridColumnCount(cards);
      if (key === "ArrowDown") {
        if (idx + cols < cards.length) nextIdx = idx + cols;
        else nextIdx = idx % cols;
      } else {
        if (idx - cols >= 0) nextIdx = idx - cols;
        else {
          const col = idx % cols;
          let lastInCol = col;
          while (lastInCol + cols < cards.length) lastInCol += cols;
          nextIdx = Math.min(lastInCol, cards.length - 1);
        }
      }
    }

    const nextCard = cards[nextIdx];
    if (!nextCard) return;
    selectedSlug = nextCard.getAttribute("data-slug");
    hoveredSlug = null;
    syncGridVideo();
    nextCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && activePortalWorld) {
      closeWorldPortal();
      return;
    }
    if (activePortalWorld) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;

    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      moveGridSelection(e.key);
      return;
    }
    if (e.key === "Enter" && selectedSlug) {
      const w = allWorlds.find((x) => x.slug === selectedSlug);
      if (w && w.playable) {
        e.preventDefault();
        openWorldPortal(w);
      }
    }
  });

  // ---------- Wire Controls ----------
  if (searchEl) {
    searchEl.value = state.q;
    searchEl.addEventListener("input", () => {
      state.q = searchEl.value;
      renderGrid();
    });
  }
  if (sortEl) {
    sortEl.value = state.sort;
    sortEl.addEventListener("change", () => {
      state.sort = sortEl.value;
      renderGrid();
    });
  }
  if (modelEl) {
    modelEl.addEventListener("change", () => {
      state.model = modelEl.value;
      renderGrid();
    });
  }
  if (biasBtn) {
    biasBtn.addEventListener("click", () => {
      state.newModelBias = !state.newModelBias;
      renderGrid();
    });
  }
  if (densityBtn) {
    densityBtn.addEventListener("click", () => {
      state.density = state.density === "compact" ? "cinema" : "compact";
      try {
        localStorage.setItem("skybench_grid_density", state.density);
      } catch {}
      syncQuickChips();
    });
  }
  if (quickBarEl) {
    quickBarEl.querySelectorAll("button[data-quick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-quick");
        if (k === "new") state.onlyNewModels = !state.onlyNewModels;
        if (k === "spotlights") state.onlySpotlights = !state.onlySpotlights;
        if (k === "fw") state.onlyFeatherweight = !state.onlyFeatherweight;
        if (k === "video") state.onlyVideo = !state.onlyVideo;
        renderGrid();
      });
    });
  }
  if (showdownBarEl) {
    showdownBarEl.querySelectorAll("button[data-showdown]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-showdown") || "all";
        state.showdown = state.showdown === k && k !== "all" ? "all" : k;
        renderGrid();
      });
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      state.q = "";
      state.lab = "all";
      state.model = "all";
      state.showdown = "all";
      state.sort = "frontier";
      state.newModelBias = false;
      state.onlyNewModels = false;
      state.onlySpotlights = false;
      state.onlyFeatherweight = false;
      state.onlyVideo = false;
      if (searchEl) searchEl.value = "";
      if (sortEl) sortEl.value = "frontier";
      buildLabPills();
      buildModelSelect();
      renderGrid();
    });
  }

  if (mobileFiltersBtn && toolbarEl) {
    const hasInitialExtraFilters =
      state.sort !== "frontier" ||
      state.model !== "all" ||
      state.showdown !== "all" ||
      state.newModelBias ||
      state.onlyNewModels ||
      state.onlySpotlights ||
      state.onlyFeatherweight ||
      state.onlyVideo;
    if (hasInitialExtraFilters) {
      toolbarEl.classList.add("mobile-filters-open");
    }
    mobileFiltersBtn.addEventListener("click", () => {
      toolbarEl.classList.toggle("mobile-filters-open");
      syncQuickChips();
    });
  }

  buildLabPills();
  buildModelSelect();
  renderGrid();
})();

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

const canvas = document.getElementById("sky-canvas");
const radarCanvas = document.getElementById("radar-canvas");
const radarCtx = radarCanvas ? radarCanvas.getContext("2d") : null;
const hoverTip = document.getElementById("hover-tip");
const inspectCard = document.getElementById("inspect-card");
const portalOverlay = document.getElementById("portal-overlay");
const portalFrame = document.getElementById("portal-frame");

let plaza = null;
let selectedWorld = null;
let activePortalWorld = null;
let playPingTimer = null;

// Camera sits on Central Sky Observatory facing a random 360-degree heading
const state = {
  yaw: 0,
  targetYaw: 0,
  pitch: -0.05,
  targetPitch: -0.05,
  fov: 58,
  targetFov: 58,
  dragging: false,
  moved: false,
  lastX: 0,
  lastY: 0,
  autoDrift: true,
};

function isLightMode() {
  return document.documentElement.getAttribute("data-theme") === "light";
}

// ---------- Three.js Scene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.2, 420);
camera.position.set(0, 2.6, 0);

// Lights
const hemiLight = new THREE.HemisphereLight(0xbbe0ff, 0x2c3668, 1.55);
scene.add(hemiLight);
const keyLight = new THREE.DirectionalLight(0xffe4b0, 1.7);
keyLight.position.set(22, 34, 18);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x64ecff, 1.05);
rimLight.position.set(-28, 12, -24);
scene.add(rimLight);
const underBounce = new THREE.DirectionalLight(0x74b4ff, 0.95);
underBounce.position.set(0, -24, 6);
scene.add(underBounce);

// Sky dome shader (cosmic indigo twilight in Dark Mode, serene sky azure in Light Mode)
const skyUniforms = {
  uTop: { value: new THREE.Color(0x05081a) },
  uMid: { value: new THREE.Color(0x131d46) },
  uHorizon: { value: new THREE.Color(0x282756) },
};
const skyGeo = new THREE.SphereGeometry(220, 32, 20);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: skyUniforms,
  vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform vec3 uTop, uMid, uHorizon;
    varying vec3 vPos;
    void main(){
      float h = normalize(vPos).y;
      vec3 c = h > 0.0
        ? mix(uHorizon, mix(uMid, uTop, smoothstep(0.08, 0.72, h)), smoothstep(0.0, 0.4, h))
        : mix(uHorizon, uTop * 0.75, smoothstep(0.0, -0.55, h));
      gl_FragColor = vec4(c, 1.0);
    }
  `,
});
scene.add(new THREE.Mesh(skyGeo, skyMat));

// Starfield
const starCount = 1100;
const starPos = new Float32Array(starCount * 3);
for (let i = 0; i < starCount; i++) {
  const th = Math.random() * Math.PI * 2;
  const ph = Math.acos(2 * Math.random() - 1);
  const r = 135 + Math.random() * 65;
  starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
  starPos[i * 3 + 1] = r * Math.cos(ph);
  starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
const starMat = new THREE.PointsMaterial({ color: 0xeef5ff, size: 0.75, transparent: true, opacity: 0.85 });
const starField = new THREE.Points(starGeo, starMat);
scene.add(starField);

// Ambient drifting cloud wisps far below the floating islands
const cloudGroup = new THREE.Group();
const cloudMat = new THREE.MeshBasicMaterial({ color: 0x2a3b75, transparent: true, opacity: 0.16, depthWrite: false });
for (let i = 0; i < 36; i++) {
  const cg = new THREE.CircleGeometry(7 + Math.random() * 14, 14);
  const cm = new THREE.Mesh(cg, cloudMat);
  cm.rotation.x = -Math.PI / 2;
  const a = Math.random() * Math.PI * 2;
  const rad = 14 + Math.random() * 95;
  cm.position.set(Math.cos(a) * rad, -9 - Math.random() * 10, Math.sin(a) * rad);
  cloudGroup.add(cm);
}
scene.add(cloudGroup);

// Central Observatory Platform right beneath camera
const obsGroup = new THREE.Group();
const obsDisc = new THREE.Mesh(
  new THREE.CylinderGeometry(4.2, 3.2, 0.8, 32),
  new THREE.MeshStandardMaterial({ color: 0x161d3a, metalness: 0.45, roughness: 0.5 })
);
obsDisc.position.y = -1.6;
obsGroup.add(obsDisc);
const obsRim = new THREE.Mesh(
  new THREE.TorusGeometry(4.25, 0.08, 12, 48),
  new THREE.MeshBasicMaterial({ color: 0xffd47a })
);
obsRim.rotation.x = Math.PI / 2;
obsRim.position.y = -1.18;
obsGroup.add(obsRim);
scene.add(obsGroup);

// Groups for dynamic ring guides and islands
const ringGroup = new THREE.Group();
const islandGroup = new THREE.Group();
scene.add(ringGroup);
scene.add(islandGroup);

const clickableMeshes = [];
const islandEntries = [];
const texLoader = new THREE.TextureLoader();

function applyThemeToScene() {
  if (isLightMode()) {
    skyUniforms.uTop.value.set(0x3a7bd5);
    skyUniforms.uMid.value.set(0x7cc0f7);
    skyUniforms.uHorizon.value.set(0xffe7c2);
    starMat.opacity = 0.12;
    cloudMat.color.set(0xffffff);
    cloudMat.opacity = 0.28;
  } else {
    skyUniforms.uTop.value.set(0x05081a);
    skyUniforms.uMid.value.set(0x131d46);
    skyUniforms.uHorizon.value.set(0x282756);
    starMat.opacity = 0.85;
    cloudMat.color.set(0x2a3b75);
    cloudMat.opacity = 0.16;
  }
}

function makeLabelTexture(world) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 148;
  const g = c.getContext("2d");

  g.fillStyle = world.playable ? "rgba(9, 14, 34, 0.88)" : "rgba(24, 28, 42, 0.82)";
  g.strokeStyle = world.playable ? (world.is_pure_64kb ? "#ffd47a" : "#6ef4ff") : "#64748b";
  g.lineWidth = 4;
  roundRect(g, 6, 6, 500, 136, 20);
  g.fill();
  g.stroke();

  // Status dot + ring/direction tag
  const statusCol =
    world.status === "online" ? "#4ef2a6" : world.status === "fading" ? "#ffb85c" : "#8090b0";
  g.fillStyle = statusCol;
  g.beginPath();
  g.arc(34, 38, 8, 0, Math.PI * 2);
  g.fill();

  const kb = (world.world_bytes / 1024).toFixed(1) + " KB";
  const topMeta = world.playable
    ? `RING ${world.ring} · ${world.cardinal_label} · ${kb}${world.is_pure_64kb ? " · PURE 64KB" : ""}`
    : `OFFLINE DRIFT RIM · ${kb}`;
  g.fillStyle = world.playable ? "#ffd47a" : "#9aa8c7";
  g.font = "700 20px system-ui, -apple-system, sans-serif";
  g.fillText(topMeta, 52, 45);

  // Title
  g.fillStyle = "#ffffff";
  g.font = "800 32px system-ui, -apple-system, sans-serif";
  const title = world.title.length > 26 ? world.title.slice(0, 25) + "..." : world.title;
  g.fillText(title, 26, 88);

  // AI Provenance line
  g.fillStyle = "#9fd8ff";
  g.font = "600 21px system-ui, -apple-system, sans-serif";
  const prov = `${world.ai_company} · ${world.model_name} (${world.thinking_level})`;
  g.fillText(prov.length > 42 ? prov.slice(0, 41) + "..." : prov, 26, 122);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function buildRingGuides(rings) {
  while (ringGroup.children.length) ringGroup.remove(ringGroup.children[0]);

  for (const r of rings) {
    const isOff = r.ring === 99;
    const col = r.ring === 1 ? 0xffd47a : r.ring === 2 ? 0x6ef4ff : isOff ? 0x5c6b8c : 0x8b9be0;
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(r.radius, r.ring === 1 ? 0.085 : 0.055, 10, 96),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: isOff ? 0.22 : r.ring === 1 ? 0.55 : 0.3 })
    );
    torus.rotation.x = Math.PI / 2;
    torus.position.y = -1.6;
    ringGroup.add(torus);
  }

  // Subtle N / E / S / W radial sky spokes
  const maxR = Math.max(60, ...rings.map((r) => r.radius));
  const spokeMat = new THREE.LineBasicMaterial({ color: 0x7694cc, transparent: true, opacity: 0.22 });
  for (const deg of [0, 90, 180, 270]) {
    const rad = (deg * Math.PI) / 180;
    const pts = [
      new THREE.Vector3(Math.sin(rad) * 4.5, -1.58, -Math.cos(rad) * 4.5),
      new THREE.Vector3(Math.sin(rad) * maxR, -1.58, -Math.cos(rad) * maxR),
    ];
    ringGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), spokeMat));
  }
}

function createSkyIsland(world) {
  const g = new THREE.Group();
  const baseY = 0;
  g.position.set(world.x, baseY, world.z);
  // Face the central observatory so the preview portal is always dead-on from spawn
  g.lookAt(0, baseY, 0);

  const scale = world.ring === 1 ? 1.08 : world.ring === 2 ? 1.0 : 0.94;
  g.scale.setScalar(scale);

  // 1. Floating faceted rock island underside
  const rockGeo = new THREE.ConeGeometry(3.25, 3.8, 7, 1);
  rockGeo.rotateX(Math.PI);
  const rockMat = new THREE.MeshStandardMaterial({
    color: world.playable ? 0x435488 : 0x22283c,
    emissive: world.playable ? 0x101a38 : 0x060812,
    emissiveIntensity: 0.55,
    roughness: 0.78,
    metalness: 0.18,
    flatShading: true,
  });
  const rock = new THREE.Mesh(rockGeo, rockMat);
  rock.position.y = -2.1;
  g.add(rock);

  // Island top turf / crystalline deck
  const deckGeo = new THREE.CylinderGeometry(3.35, 3.15, 0.36, 7);
  const deckMat = new THREE.MeshStandardMaterial({
    color: world.playable ? 0x2b417a : 0x1f263a,
    emissive: world.playable ? 0x0d1c42 : 0x050812,
    emissiveIntensity: 0.4,
    roughness: 0.5,
    metalness: 0.32,
    flatShading: true,
  });
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.y = -0.18;
  g.add(deck);

  // Glowing crystal shards beneath the floating island
  const crystalCol = world.playable ? (world.is_pure_64kb ? 0x6ef4ff : 0x9b8cff) : 0x485670;
  const crysMat = new THREE.MeshBasicMaterial({ color: crystalCol, transparent: true, opacity: world.playable ? 0.85 : 0.35 });
  for (let i = 0; i < 4; i++) {
    const ca = (i / 4) * Math.PI * 2 + 0.4;
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), crysMat);
    shard.scale.set(0.65, 1.9, 0.65);
    shard.position.set(Math.cos(ca) * 1.4, -2.5 - (i % 2) * 0.5, Math.sin(ca) * 1.4);
    g.add(shard);
  }

  // Orbiting glowing halo ring around island deck
  const haloCol = world.playable ? (world.is_pure_64kb ? 0xffd47a : 0x6ef4ff) : 0x52607d;
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(3.6, 0.06, 10, 40),
    new THREE.MeshBasicMaterial({ color: haloCol, transparent: true, opacity: world.playable ? 0.8 : 0.25 })
  );
  halo.rotation.x = Math.PI / 2;
  halo.position.y = -0.05;
  g.add(halo);

  // 2. Ornate Portal Monolith Frame holding the crisp <=25KB 512x512 WebP world preview
  const frameMat = new THREE.MeshStandardMaterial({
    color: world.playable ? (world.is_pure_64kb ? 0xd9a84e : 0x4fb8d6) : 0x444e66,
    metalness: 0.65,
    roughness: 0.3,
  });
  const frameOuter = new THREE.Mesh(new THREE.BoxGeometry(5.15, 5.15, 0.28), frameMat);
  frameOuter.position.set(0, 2.75, 0);
  g.add(frameOuter);

  const prevMat = new THREE.MeshBasicMaterial({
    color: world.playable ? 0xffffff : 0x7685a3,
    transparent: !world.playable,
    opacity: world.playable ? 1.0 : 0.55,
  });
  texLoader.load(world.preview_endpoint, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    prevMat.map = tex;
    prevMat.needsUpdate = true;
  });

  const prevPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.78, 4.78), prevMat);
  prevPlane.position.set(0, 2.75, 0.16);
  prevPlane.userData.world = world;
  g.add(prevPlane);

  // Back face of portal also shows preview so walking/gliding past looks solid from behind
  const prevBack = new THREE.Mesh(new THREE.PlaneGeometry(4.78, 4.78), prevMat);
  prevBack.position.set(0, 2.75, -0.16);
  prevBack.rotation.y = Math.PI;
  prevBack.userData.world = world;
  g.add(prevBack);

  // 3. Crisp floating nameplate banner above portal
  const labelTex = makeLabelTexture(world);
  const labelPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 1.62),
    new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, side: THREE.DoubleSide })
  );
  labelPlane.position.set(0, 6.32, 0.1);
  labelPlane.userData.world = world;
  g.add(labelPlane);

  // Make rock and frame clickable too
  frameOuter.userData.world = world;
  rock.userData.world = world;
  clickableMeshes.push(prevPlane, prevBack, frameOuter, labelPlane, rock);

  islandGroup.add(g);
  islandEntries.push({
    world,
    group: g,
    halo,
    baseY,
    phase: Math.random() * Math.PI * 2,
  });
}

function populatePlaza(data) {
  plaza = data;
  while (islandGroup.children.length) islandGroup.remove(islandGroup.children[0]);
  clickableMeshes.length = 0;
  islandEntries.length = 0;

  buildRingGuides(data.rings || []);
  for (const w of data.worlds || []) {
    createSkyIsland(w);
  }

  // Update live HUD stats
  const s = data.stats;
  const setTxt = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  setTxt("st-online", `${s.online_worlds + s.fading_worlds}`);
  setTxt("st-pure", `${s.pure_64kb_worlds}`);
  setTxt("st-votes", `${s.total_votes}`);
  setTxt("st-votes-label", s.total_votes === 1 ? "Vote" : "Votes");
  setTxt("st-offline", `${s.offline_worlds}`);

  // Deep link ?world=<slug> OR pick a random 360-degree starting compass direction
  const qWorld = new URLSearchParams(window.location.search).get("world");
  const deep = qWorld && data.worlds.find((w) => w.slug === qWorld);
  if (deep) {
    focusWorld(deep, true);
  } else {
    // Pick a random 360-degree compass heading (jittered slightly near a random online island so first frame is immediately vivid!)
    const online = data.worlds.filter((w) => w.playable);
    if (online.length > 0) {
      const pick = online[Math.floor(Math.random() * online.length)];
      const jitter = (Math.random() - 0.5) * 28; // random view angle showing island + neighboring horizon
      const deg = (pick.angle_deg + jitter + 360) % 360;
      state.yaw = state.targetYaw = (-deg * Math.PI) / 180;
    } else {
      state.yaw = state.targetYaw = Math.random() * Math.PI * 2;
    }
  }
}

function angleDegToYaw(angleDeg) {
  // Convention: angle_deg=0 -> North (-Z, yaw=0), 90 -> East (+X, yaw=-PI/2), 180 -> South (+Z, yaw=-PI), 270 -> West (-X, yaw=-3PI/2)
  return (-angleDeg * Math.PI) / 180;
}

function shortestYawTarget(current, desired) {
  let diff = ((desired - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff;
}

function lookAtAngleDeg(deg) {
  state.autoDrift = false;
  state.targetYaw = shortestYawTarget(state.yaw, angleDegToYaw(deg));
  state.targetPitch = -0.02;
}

function focusWorld(world, openCard = true) {
  selectedWorld = world;
  lookAtAngleDeg(world.angle_deg);
  state.targetFov = world.ring === 1 ? 52 : 44;
  if (openCard) renderInspectCard(world);
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtVotesPlays(v, p) {
  return `${v} ${v === 1 ? "vote" : "votes"} · ${p} ${p === 1 ? "play" : "plays"}`;
}

function renderInspectCard(w) {
  if (!inspectCard) return;
  const kb = (w.world_bytes / 1024).toFixed(1);
  const pkb = (w.preview_bytes / 1024).toFixed(1);
  const statusBadge =
    w.status === "online"
      ? `<span class="badge online">ONLINE · ${w.last_latency_ms}ms</span>`
      : w.status === "fading"
      ? `<span class="badge fading">FADING (${w.consecutive_misses} miss)</span>`
      : `<span class="badge offline">OFFLINE (${w.consecutive_misses} misses)</span>`;

  const tierBadge = w.is_pure_64kb
    ? `<span class="badge pure">PURE 64KB · ${kb} KB</span>`
    : `<span class="badge">COMPACT · ${kb} KB</span>`;

  const rankBadge = w.rank
    ? `<span class="badge">#${w.rank} · Ring ${w.ring} (${w.cardinal_label})</span>`
    : `<span class="badge offline">Outer Drift Rim</span>`;

  inspectCard.innerHTML = `
    <div class="inspect-head">
      <div>
        <div class="hud-kicker">${escapeHtml(w.ai_company)} · ${escapeHtml(w.model_name)}</div>
        <h2 style="font-size:18px;margin-top:2px;">${escapeHtml(w.title)}</h2>
      </div>
      <button class="btn" id="close-inspect" aria-label="Close">✕</button>
    </div>
    <div class="badges">${rankBadge}${tierBadge}${statusBadge}</div>
    <img class="inspect-img" src="${escapeHtml(w.preview_endpoint)}" alt="${escapeHtml(w.title)} preview">
    <p style="font-size:13px;color:var(--text);margin-bottom:6px;">${escapeHtml(w.tagline)}</p>
    ${w.description ? `<p style="font-size:12px;color:var(--muted);margin-bottom:8px;">${escapeHtml(w.description)}</p>` : ""}
    <div class="prov-grid">
      <div><span>AI Company</span><b>${escapeHtml(w.ai_company)}</b></div>
      <div><span>Model Name</span><b>${escapeHtml(w.model_name)}</b></div>
      <div><span>Thinking Level</span><b>${escapeHtml(w.thinking_level)}</b></div>
      <div><span>Release</span><b>${escapeHtml(w.release_version)}</b></div>
      <div><span>Builder</span><b>@${escapeHtml(w.builder_handle)}</b></div>
      <div><span>Byte Budget</span><b>${kb} KB (${pkb} KB img)</b></div>
      <div><span>Votes / Plays</span><b id="ic-vp">${fmtVotesPlays(w.votes_count, w.plays_count)}</b></div>
      <div><span>Efficiency</span><b>${w.efficiency_score} pts/KB</b></div>
    </div>
    <div style="font-size:11.5px;color:var(--muted);margin-bottom:8px;"><b>Controls:</b> ${escapeHtml(w.controls_hint)}</div>
    <div class="inspect-actions">
      <button class="btn primary" id="btn-enter" ${w.playable ? "" : "disabled"}>
        ${w.playable ? "Enter Playable World" : "Host Offline (Unplayable)"}
      </button>
      <button class="btn" id="btn-vote" ${w.playable ? "" : "disabled"}>▲ Upvote (${w.votes_count})</button>
    </div>
    <div class="inspect-actions">
      ${w.video_url ? `<a class="btn" href="${escapeHtml(w.video_url)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo Clip</a>` : ""}
      <button class="btn" id="btn-ping">Ping Host</button>
      <a class="btn" href="${escapeHtml(w.world_url)}" target="_blank" rel="noopener noreferrer">↗ Host URL</a>
    </div>
    <div id="ping-msg" style="font-size:11.5px;color:var(--muted);margin-top:8px;"></div>
  `;
  inspectCard.classList.add("open");

  document.getElementById("close-inspect").onclick = () => {
    inspectCard.classList.remove("open");
    state.targetFov = 58;
  };
  document.getElementById("btn-enter").onclick = () => {
    if (w.playable) openPortalOverlay(w);
  };
  document.getElementById("btn-vote").onclick = () => voteWorld(w);
  document.getElementById("btn-ping").onclick = () => pingNow(w);
}

async function voteWorld(w) {
  const res = await fetch(`/api/world/${encodeURIComponent(w.slug)}/vote`, { method: "POST" }).then((r) => r.json()).catch(() => ({ ok: false }));
  if (res.ok) {
    const prev = w.votes_count;
    w.votes_count = res.votes_count;
    const bv = document.getElementById("btn-vote");
    if (bv) bv.textContent = res.already_voted ? `✓ Upvoted (${w.votes_count})` : `✓ Upvoted! (${w.votes_count})`;
    const pv = document.getElementById("portal-vote");
    if (pv) pv.textContent = `▲ Upvote (${w.votes_count})`;
    const vp = document.getElementById("ic-vp");
    if (vp) vp.textContent = fmtVotesPlays(w.votes_count, w.plays_count);
    if (plaza && plaza.stats && w.votes_count > prev) {
      plaza.stats.total_votes += w.votes_count - prev;
      const sv = document.getElementById("st-votes");
      if (sv) sv.textContent = `${plaza.stats.total_votes}`;
      const sl = document.getElementById("st-votes-label");
      if (sl) sl.textContent = plaza.stats.total_votes === 1 ? "Vote" : "Votes";
    }
  }
}

async function pingNow(w) {
  const msg = document.getElementById("ping-msg");
  if (msg) msg.textContent = "Pinging hosted machine...";
  const res = await fetch(`/api/world/${encodeURIComponent(w.slug)}/ping`, { method: "POST" }).then((r) => r.json()).catch(() => ({ ok: false }));
  if (res.ok && res.heartbeat) {
    const h = res.heartbeat;
    if (msg) msg.textContent = `Live heartbeat: ${h.status.toUpperCase()} (HTTP ${h.http_status}, ${h.latency_ms}ms, misses: ${h.misses})`;
    await refreshPlaza(false);
    const updated = plaza?.worlds.find((x) => x.slug === w.slug);
    if (updated) renderInspectCard(updated);
  } else if (msg) {
    msg.textContent = "Heartbeat request failed.";
  }
}

function openPortalOverlay(w) {
  activePortalWorld = w;
  const kb = (w.world_bytes / 1024).toFixed(1);
  document.getElementById("portal-title").textContent = w.title;
  document.getElementById("portal-badges").textContent = `${kb} KB${w.is_pure_64kb ? " PURE" : ""} · ${w.ai_company} ${w.model_name} (${w.thinking_level})`;
  document.getElementById("portal-vote").textContent = `▲ Upvote (${w.votes_count})`;
  const clipEl = document.getElementById("portal-clip");
  if (w.video_url) {
    clipEl.href = w.video_url;
    clipEl.style.display = "inline-flex";
  } else {
    clipEl.style.display = "none";
  }
  document.getElementById("portal-direct").href = w.world_url;

  portalFrame.src = w.world_url;
  portalOverlay.classList.add("open");

  // Record initial play + polite 15s active play heartbeat while visible
  fetch(`/api/world/${encodeURIComponent(w.slug)}/play`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds: 5 }),
  }).catch(() => {});

  clearInterval(playPingTimer);
  playPingTimer = setInterval(() => {
    if (!activePortalWorld || document.hidden) return;
    fetch(`/api/world/${encodeURIComponent(activePortalWorld.slug)}/play`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seconds: 15 }),
    }).catch(() => {});
  }, 15000);
}

function closePortalOverlay() {
  clearInterval(playPingTimer);
  activePortalWorld = null;
  portalOverlay.classList.remove("open");
  portalFrame.src = "about:blank";
}

document.getElementById("portal-back").onclick = closePortalOverlay;
document.getElementById("portal-vote").onclick = () => {
  if (activePortalWorld) voteWorld(activePortalWorld);
};
document.getElementById("portal-random").onclick = () => {
  if (!plaza) return;
  const online = plaza.worlds.filter((w) => w.playable && (!activePortalWorld || w.slug !== activePortalWorld.slug));
  if (online.length > 0) openPortalOverlay(online[Math.floor(Math.random() * online.length)]);
};
document.getElementById("portal-report").onclick = async () => {
  if (!activePortalWorld) return;
  const reason = prompt("Report issue with this hosted world (broken, spam, unsafe):");
  if (!reason) return;
  await fetch(`/api/world/${encodeURIComponent(activePortalWorld.slug)}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  }).catch(() => {});
  alert("Report logged for review. Thank you.");
};

// Compass quick-turn buttons
document.querySelectorAll("[data-dir-deg]").forEach((btn) => {
  btn.addEventListener("click", () => lookAtAngleDeg(Number(btn.getAttribute("data-dir-deg"))));
});
const randDirBtn = document.getElementById("btn-random-dir");
if (randDirBtn) {
  randDirBtn.onclick = () => {
    if (!plaza) return;
    const online = plaza.worlds.filter((w) => w.playable);
    if (online.length > 0) {
      const pick = online[Math.floor(Math.random() * online.length)];
      focusWorld(pick, true);
    } else {
      lookAtAngleDeg(Math.random() * 360);
    }
  };
}

// Pointer drag-to-orbit + raycast click-to-inspect
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function hitTest(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(clickableMeshes, false);
  return hits.length > 0 ? hits[0].object.userData.world : null;
}

canvas.addEventListener("pointerdown", (e) => {
  state.dragging = true;
  state.moved = false;
  state.autoDrift = false;
  state.lastX = e.clientX;
  state.lastY = e.clientY;
});

window.addEventListener("pointermove", (e) => {
  if (state.dragging) {
    const dx = e.clientX - state.lastX;
    const dy = e.clientY - state.lastY;
    if (Math.hypot(dx, dy) > 4) state.moved = true;
    state.targetYaw += dx * 0.0052;
    state.targetPitch = Math.max(-0.42, Math.min(0.42, state.targetPitch + dy * 0.0038));
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    hoverTip.style.display = "none";
    return;
  }
  const hovered = hitTest(e.clientX, e.clientY);
  if (hovered) {
    canvas.style.cursor = "pointer";
    hoverTip.innerHTML = `<strong>${escapeHtml(hovered.title)}</strong>${(hovered.world_bytes / 1024).toFixed(1)} KB · ${escapeHtml(hovered.ai_company)} ${escapeHtml(hovered.model_name)} · Click to inspect`;
    hoverTip.style.left = Math.min(window.innerWidth - 260, e.clientX + 14) + "px";
    hoverTip.style.top = Math.max(66, e.clientY - 12) + "px";
    hoverTip.style.display = "block";
  } else {
    canvas.style.cursor = "grab";
    hoverTip.style.display = "none";
  }
});

window.addEventListener("pointerup", (e) => {
  if (!state.dragging) return;
  state.dragging = false;
  if (!state.moved && e.target === canvas) {
    const w = hitTest(e.clientX, e.clientY);
    if (w) focusWorld(w, true);
  }
});

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    state.targetFov = Math.max(34, Math.min(76, state.targetFov + e.deltaY * 0.03));
  },
  { passive: false }
);

// Keyboard arrows / Esc
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape") {
    if (portalOverlay.classList.contains("open")) closePortalOverlay();
    else inspectCard.classList.remove("open");
  }
  if (portalOverlay.classList.contains("open")) return;
  if (e.code === "ArrowLeft" || e.code === "KeyA") {
    state.autoDrift = false;
    state.targetYaw += 0.18;
  }
  if (e.code === "ArrowRight" || e.code === "KeyD") {
    state.autoDrift = false;
    state.targetYaw -= 0.18;
  }
});

// 2D Mini-Radar renderer + click-to-turn
function drawRadar() {
  if (!radarCtx || !plaza) return;
  const W = radarCanvas.width;
  const H = radarCanvas.height;
  const cx = W * 0.5;
  const cy = H * 0.5;
  const maxR = Math.max(55, ...plaza.rings.map((r) => r.radius));
  const sc = (W * 0.43) / maxR;

  radarCtx.clearRect(0, 0, W, H);
  radarCtx.fillStyle = isLightMode() ? "rgba(232,242,255,0.9)" : "rgba(6,10,24,0.92)";
  radarCtx.fillRect(0, 0, W, H);

  // Rings
  for (const r of plaza.rings) {
    radarCtx.strokeStyle =
      r.ring === 1
        ? "rgba(255,212,122,0.55)"
        : r.ring === 99
        ? "rgba(122,136,168,0.35)"
        : "rgba(110,244,255,0.28)";
    radarCtx.lineWidth = r.ring === 1 ? 1.5 : 1;
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, r.radius * sc, 0, Math.PI * 2);
    radarCtx.stroke();
  }

  // Camera view cone
  const headingRad = -state.yaw - Math.PI / 2;
  const halfFov = ((camera.fov * Math.PI) / 180) * 0.55;
  radarCtx.fillStyle = "rgba(110,244,255,0.18)";
  radarCtx.beginPath();
  radarCtx.moveTo(cx, cy);
  radarCtx.arc(cx, cy, W * 0.44, headingRad - halfFov, headingRad + halfFov);
  radarCtx.closePath();
  radarCtx.fill();

  // Cardinal labels
  radarCtx.fillStyle = isLightMode() ? "#33476e" : "#9eb0d6";
  radarCtx.font = "700 10px system-ui";
  radarCtx.textAlign = "center";
  radarCtx.fillText("N", cx, 12);
  radarCtx.fillText("S", cx, H - 4);
  radarCtx.fillText("E", W - 8, cy + 3);
  radarCtx.fillText("W", 9, cy + 3);

  // Island blips
  for (const w of plaza.worlds) {
    const px = cx + w.x * sc;
    const py = cy + w.z * sc;
    const isSel = selectedWorld && selectedWorld.slug === w.slug;
    radarCtx.fillStyle =
      w.status === "online" ? (w.is_pure_64kb ? "#ffd47a" : "#6ef4ff") : w.status === "fading" ? "#ffb85c" : "#64748b";
    radarCtx.beginPath();
    radarCtx.arc(px, py, isSel ? 5.5 : 3.8, 0, Math.PI * 2);
    radarCtx.fill();
    if (isSel) {
      radarCtx.strokeStyle = "#ffffff";
      radarCtx.lineWidth = 1.5;
      radarCtx.stroke();
    }
  }
  // Center observatory dot
  radarCtx.fillStyle = "#ffffff";
  radarCtx.beginPath();
  radarCtx.arc(cx, cy, 2.8, 0, Math.PI * 2);
  radarCtx.fill();
}

if (radarCanvas) {
  radarCanvas.addEventListener("pointerdown", (e) => {
    if (!plaza) return;
    const rect = radarCanvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * radarCanvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * radarCanvas.height;
    const cx = radarCanvas.width * 0.5;
    const cy = radarCanvas.height * 0.5;
    const maxR = Math.max(55, ...plaza.rings.map((r) => r.radius));
    const sc = (radarCanvas.width * 0.43) / maxR;
    let best = null;
    let bestD = 18;
    for (const w of plaza.worlds) {
      const d = Math.hypot(x - (cx + w.x * sc), y - (cy + w.z * sc));
      if (d < bestD) {
        bestD = d;
        best = w;
      }
    }
    if (best) focusWorld(best, true);
    else {
      const ang = (Math.atan2(x - cx, -(y - cy)) * 180) / Math.PI;
      lookAtAngleDeg((ang + 360) % 360);
    }
  });
}

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

// Watch theme toggle updates
const observer = new MutationObserver(applyThemeToScene);
observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
applyThemeToScene();

async function refreshPlaza(resetCamera = true) {
  const data = await fetch("/api/plaza").then((r) => r.json());
  if (resetCamera || !plaza) {
    populatePlaza(data);
  } else {
    const prevYaw = state.yaw;
    populatePlaza(data);
    state.yaw = state.targetYaw = prevYaw;
  }
}

refreshPlaza(true);

// Animation loop
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();

  if (state.autoDrift && !state.dragging) {
    state.targetYaw -= 0.00045;
  }
  state.yaw += (state.targetYaw - state.yaw) * 0.09;
  state.pitch += (state.targetPitch - state.pitch) * 0.09;
  state.fov += (state.targetFov - state.fov) * 0.1;
  if (Math.abs(camera.fov - state.fov) > 0.05) {
    camera.fov = state.fov;
    camera.updateProjectionMatrix();
  }

  camera.rotation.order = "YXZ";
  camera.rotation.y = state.yaw;
  camera.rotation.x = state.pitch;

  // Gentle floating bob on sky islands
  for (const item of islandEntries) {
    item.group.position.y = item.baseY + Math.sin(t * 1.15 + item.phase) * 0.24;
    item.halo.rotation.z = t * 0.35;
  }
  starField.rotation.y = t * 0.004;

  renderer.render(scene, camera);
  drawRadar();
}
animate();

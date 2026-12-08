import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { clamp, computeTurnDuration, easeInOutCubic, expDamp, radiansPerPixel, stepInertia } from "./camera_math.js";

const canvas = document.getElementById("sky-canvas");
const radarCanvas = document.getElementById("radar-canvas");
const radarCtx = radarCanvas ? radarCanvas.getContext("2d") : null;
const hoverTip = document.getElementById("hover-tip");
const inspectCard = document.getElementById("inspect-card");
const divePill = document.getElementById("btn-dive-pill");
const portalOverlay = document.getElementById("portal-overlay");
const portalFrame = document.getElementById("portal-frame");

let plaza = null;
let selectedWorld = null;
let activePortalWorld = null;
let playPingTimer = null;

// Camera sits on Central Sky Observatory facing a random 360-degree heading
let lookSensitivity = 1.0;
try {
  const savedLook = parseFloat(localStorage.getItem("skybench_look") || "1.0");
  if (!Number.isNaN(savedLook)) lookSensitivity = clamp(savedLook, 0.5, 1.5);
} catch {
  // Ignore storage errors
}

const state = {
  yaw: 0,
  targetYaw: 0,
  pitch: -0.04,
  targetPitch: -0.04,
  fov: 54,
  targetFov: 54,
  dragging: false,
  moved: false,
  lastX: 0,
  lastY: 0,
  lastMoveTime: 0,
  velYaw: 0,
  turnAnim: null,
  keys: { left: false, right: false },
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
const camera = new THREE.PerspectiveCamera(54, 1, 0.2, 420);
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

function fmtSize(bytes) {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.95) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function makeLabelTexture(world) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 148;
  const g = c.getContext("2d");

  const isProving = world.ring === 50;
  g.fillStyle = world.playable ? "rgba(9, 14, 34, 0.88)" : "rgba(24, 28, 42, 0.82)";
  g.strokeStyle = !world.playable ? "#64748b" : world.disputed ? "#ff6b8b" : isProving ? "#6ef4ff" : world.is_featherweight ? "#ffd47a" : "#6ef4ff";
  g.lineWidth = 4;
  roundRect(g, 6, 6, 500, 136, 20);
  g.fill();
  g.stroke();

  const statusCol =
    world.status === "online" ? (world.disputed ? "#ff6b8b" : "#4ef2a6") : world.status === "fading" ? "#ffb85c" : "#8090b0";
  g.fillStyle = statusCol;
  g.beginPath();
  g.arc(34, 38, 8, 0, Math.PI * 2);
  g.fill();

  const sz = fmtSize(world.initial_download_bytes || world.world_bytes || 0);
  const eng = (world.engine || "3D WebGL").slice(0, 18);
  const topMeta = !world.playable
    ? `OFFLINE DRIFT RIM · ${sz}`
    : world.disputed
    ? `DISPUTED · PROVING RIM · ${sz}`
    : isProving
    ? `PROVING RIM · ${sz} · ${eng}`
    : world.is_curated
    ? `SPOTLIGHT · RING ${world.ring} · ${world.cardinal_label} · ${sz}`
    : `RING ${world.ring} · ${world.cardinal_label} · ${sz} · ${eng}`;
  g.fillStyle = world.playable ? (isProving ? "#6ef4ff" : "#ffd47a") : "#9aa8c7";
  g.font = "700 19px system-ui, -apple-system, sans-serif";
  g.fillText(topMeta, 52, 45);

  g.fillStyle = "#ffffff";
  g.font = "800 32px system-ui, -apple-system, sans-serif";
  const title = world.title.length > 26 ? world.title.slice(0, 25) + "..." : world.title;
  g.fillText(title, 26, 88);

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
    const isProv = r.ring === 50;
    const col = r.ring === 1 ? 0xffd47a : r.ring === 2 ? 0x6ef4ff : isProv ? 0x3ec8e8 : isOff ? 0x5c6b8c : 0x8b9be0;
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(r.radius, r.ring === 1 ? 0.085 : 0.055, 10, 96),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: isOff ? 0.22 : isProv ? 0.28 : r.ring === 1 ? 0.55 : 0.3 })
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

let playBtnTexCache = null;
function getPlayButtonTexture() {
  if (playBtnTexCache) return playBtnTexCache;
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 96;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 320, 96);
  grad.addColorStop(0, "#ffd47a");
  grad.addColorStop(1, "#6ef4ff");
  g.fillStyle = grad;
  roundRect(g, 6, 6, 308, 84, 42);
  g.fill();
  g.strokeStyle = "#ffffff";
  g.lineWidth = 4;
  g.stroke();
  g.fillStyle = "#071022";
  g.font = "900 36px system-ui, -apple-system, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("\u25B6  PLAY NOW", 160, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  playBtnTexCache = tex;
  return tex;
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
  const isProving = world.ring === 50;
  const crystalCol = !world.playable ? 0x485670 : isProving ? 0x3ec8e8 : world.is_featherweight ? 0x6ef4ff : 0x9b8cff;
  const crysMat = new THREE.MeshBasicMaterial({ color: crystalCol, transparent: true, opacity: world.playable ? (isProving ? 0.5 : 0.85) : 0.35 });
  for (let i = 0; i < 4; i++) {
    const ca = (i / 4) * Math.PI * 2 + 0.4;
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), crysMat);
    shard.scale.set(0.65, 1.9, 0.65);
    shard.position.set(Math.cos(ca) * 1.4, -2.5 - (i % 2) * 0.5, Math.sin(ca) * 1.4);
    g.add(shard);
  }

  // Orbiting glowing halo ring around island deck
  const haloCol = !world.playable ? 0x52607d : world.disputed ? 0xff6b8b : isProving ? 0x3ec8e8 : world.is_featherweight ? 0xffd47a : 0x6ef4ff;
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(3.6, 0.06, 10, 40),
    new THREE.MeshBasicMaterial({ color: haloCol, transparent: true, opacity: world.playable ? (isProving ? 0.45 : 0.8) : 0.25 })
  );
  halo.rotation.x = Math.PI / 2;
  halo.position.y = -0.05;
  g.add(halo);

  // 2. Ornate Widescreen 16:9 Portal Frame holding the real gameplay hero screenshot
  const frameMat = new THREE.MeshStandardMaterial({
    color: !world.playable ? 0x444e66 : isProving ? 0x3888a8 : world.is_featherweight ? 0xd9a84e : 0x4fb8d6,
    metalness: 0.65,
    roughness: 0.3,
  });
  const frameOuter = new THREE.Mesh(new THREE.BoxGeometry(6.35, 3.75, 0.28), frameMat);
  frameOuter.position.set(0, 2.25, 0);
  g.add(frameOuter);

  const prevMat = new THREE.MeshBasicMaterial({
    color: world.playable ? 0xffffff : 0x7685a3,
    transparent: !world.playable,
    opacity: world.playable ? 1.0 : 0.55,
  });
  const heroShot = (world.screenshots && world.screenshots.find((s) => s.role === "hero")) || null;
  const portalImgUrl = heroShot ? heroShot.url : world.preview_endpoint;
  texLoader.load(portalImgUrl, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    prevMat.map = tex;
    prevMat.needsUpdate = true;
  });

  const prevPlane = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 3.38), prevMat);
  prevPlane.position.set(0, 2.25, 0.16);
  prevPlane.userData.world = world;
  g.add(prevPlane);

  const prevBack = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 3.38), prevMat);
  prevBack.position.set(0, 2.25, -0.16);
  prevBack.rotation.y = Math.PI;
  prevBack.userData.world = world;
  g.add(prevBack);

  // 3. Crisp floating nameplate banner above portal
  const labelTex = makeLabelTexture(world);
  const labelPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(5.8, 1.68),
    new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, side: THREE.DoubleSide })
  );
  labelPlane.position.set(0, 5.18, 0.1);
  labelPlane.userData.world = world;
  g.add(labelPlane);

  // 4. Direct 1-click 3D "PLAY NOW" badge floating right in front of the island deck
  let playBtnMesh = null;
  if (world.playable) {
    playBtnMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.65, 0.8),
      new THREE.MeshBasicMaterial({ map: getPlayButtonTexture(), transparent: true, side: THREE.DoubleSide })
    );
    playBtnMesh.position.set(0, 0.15, 1.45);
    playBtnMesh.userData.world = world;
    playBtnMesh.userData.action = "play";
    g.add(playBtnMesh);
    clickableMeshes.push(playBtnMesh);
  }

  // Make rock and frame clickable too
  frameOuter.userData.world = world;
  rock.userData.world = world;
  clickableMeshes.push(prevPlane, prevBack, frameOuter, labelPlane, rock);

  islandGroup.add(g);
  islandEntries.push({
    world,
    group: g,
    halo,
    playBtnMesh,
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
  setTxt("st-fw", `${s.featherweight_worlds}`);
  setTxt("st-votes", `${s.total_votes}`);
  setTxt("st-votes-label", s.total_votes === 1 ? "Vote" : "Votes");
  setTxt("st-proving", `${s.proving_worlds}`);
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
  const desired = shortestYawTarget(state.yaw, angleDegToYaw(deg));
  const diff = desired - state.yaw;
  state.velYaw = 0;
  state.turnAnim = {
    startYaw: state.yaw,
    endYaw: desired,
    startPitch: state.pitch,
    endPitch: -0.02,
    elapsed: 0,
    duration: computeTurnDuration(diff),
  };
  state.targetYaw = desired;
  state.targetPitch = -0.02;
}

function syncDivePill(w) {
  if (!divePill) return;
  if (!w) {
    divePill.classList.remove("open");
    return;
  }
  divePill.disabled = !w.playable;
  divePill.textContent = w.playable ? `\u25B6 Dive Into ${w.title}` : `${w.title} (Host Offline)`;
  divePill.classList.add("open");
}

if (divePill) {
  divePill.onclick = () => {
    if (selectedWorld && selectedWorld.playable) openPortalOverlay(selectedWorld);
  };
}

function focusWorld(world, openCard = true) {
  selectedWorld = world;
  lookAtAngleDeg(world.angle_deg);
  state.targetFov = world.ring === 1 ? 50 : 44;
  syncDivePill(world);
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

const shotLightbox = document.getElementById("shot-lightbox");
const lbImg = document.getElementById("lb-img");
const lbCap = document.getElementById("lb-cap");
const lbClose = document.getElementById("lb-close");
function openLightbox(url, caption) {
  if (!shotLightbox || !lbImg || !lbCap) return;
  lbImg.src = url;
  lbCap.textContent = caption || "Builder-submitted gameplay screenshot";
  shotLightbox.classList.add("open");
}
if (lbClose && shotLightbox) {
  lbClose.onclick = () => shotLightbox.classList.remove("open");
  shotLightbox.addEventListener("click", (e) => {
    if (e.target === shotLightbox) shotLightbox.classList.remove("open");
  });
}

function renderInspectCard(w) {
  if (!inspectCard) return;
  const sizeStr = fmtSize(w.initial_download_bytes || w.world_bytes || 0);
  const statusBadge =
    w.status === "online"
      ? `<span class="badge online">ONLINE · ${w.last_latency_ms}ms</span>`
      : w.status === "fading"
      ? `<span class="badge fading">FADING (${w.consecutive_misses} miss)</span>`
      : `<span class="badge offline">OFFLINE (${w.consecutive_misses} misses)</span>`;

  const sizeBadge = w.is_featherweight
    ? `<span class="badge pure">FEATHERWEIGHT · ${sizeStr}</span>`
    : `<span class="badge">${sizeStr}</span>`;

  const rankBadge = w.disputed
    ? `<span class="badge disputed">DISPUTED SCREENSHOTS</span>`
    : w.rank
    ? `<span class="badge">#${w.rank} · Ring ${w.ring} (${w.cardinal_label})</span>`
    : w.ring === 50
    ? `<span class="badge proving">Proving Rim</span>`
    : `<span class="badge offline">Outer Drift Rim</span>`;

  const shots = Array.isArray(w.screenshots) ? w.screenshots : [];
  const heroShot = shots.find((s) => s.role === "hero") || { url: w.preview_endpoint, caption: w.title };
  const gameplayShots = shots.filter((s) => s.role === "gameplay");
  const stripHtml = gameplayShots.length
    ? `<div class="shot-strip">${gameplayShots
        .map(
          (s, i) =>
            `<img class="shot-thumb" data-shot-idx="${i}" src="${escapeHtml(s.url)}" alt="${escapeHtml(s.caption || "Gameplay screenshot")}" title="${escapeHtml(s.caption || "Click to enlarge")}">`
        )
        .join("")}</div>`
    : "";

  const curatedBadge = w.is_curated ? `<span class="badge curated">CURATED SPOTLIGHT</span>` : "";
  const licenseBadge = w.license_spdx ? `<span class="badge">License: ${escapeHtml(w.license_spdx)}</span>` : "";
  const shotNoteText = w.is_curated
    ? `Screenshots captured from live gameplay on the creator's hosted demo.`
    : `Screenshots submitted by the builder as real gameplay.`;
  const curatedFooterHtml = w.is_curated
    ? `<div class="curated-footer">Curated community spotlight (not author-submitted). Are you the creator? Claim or remove: <a href="mailto:advancedsuperintelligence@gmail.com">advancedsuperintelligence@gmail.com</a></div>`
    : "";

  inspectCard.innerHTML = `
    <div class="inspect-head">
      <div>
        <div class="hud-kicker">${escapeHtml(w.ai_company)} · ${escapeHtml(w.model_name)}</div>
        <h2 style="font-size:18px;margin-top:2px;">${escapeHtml(w.title)}</h2>
      </div>
      <button class="btn" id="close-inspect" aria-label="Close">&#10005;</button>
    </div>
    <div class="badges">
      ${curatedBadge}${rankBadge}${sizeBadge}${licenseBadge}${w.streams_more_content ? `<span class="badge">Streams More</span>` : ""}${statusBadge}
    </div>
    <img class="inspect-img" id="ic-hero-img" src="${escapeHtml(heroShot.url)}" alt="${escapeHtml(heroShot.caption || w.title)}" title="Click to enlarge">
    <div class="inspect-actions" style="margin:6px 0 8px;">
      <button class="btn primary" id="btn-enter" ${w.playable ? "" : "disabled"}>
        ${w.playable ? "&#9654; Dive Into Playable World" : "Host Offline (Unplayable)"}
      </button>
      <button class="btn" id="btn-vote" ${w.playable ? "" : "disabled"}>&#9650; Upvote (${w.votes_count})</button>
    </div>
    ${stripHtml}
    <div class="shot-note">${shotNoteText} <a href="#" id="ic-report-mismatch">Report if they do not match</a>.</div>
    <p style="font-size:12.5px;color:var(--text);margin-bottom:6px;">${escapeHtml(w.tagline)}</p>
    <div class="prov-grid">
      <div><span>AI Company</span><b>${escapeHtml(w.ai_company)}</b></div>
      <div><span>Model Name</span><b>${escapeHtml(w.model_name)}</b></div>
      <div><span>Thinking Level</span><b>${escapeHtml(w.thinking_level)}</b></div>
      <div><span>Release</span><b>${escapeHtml(w.release_version)}</b></div>
      <div><span>Engine</span><b>${escapeHtml(w.engine || "WebGL")}</b></div>
      <div><span>${w.is_curated ? "Creator" : "Builder"}</span><b>@${escapeHtml(w.builder_handle)}</b></div>
      <div><span>Votes / Plays</span><b id="ic-vp">${fmtVotesPlays(w.votes_count, w.plays_count)}</b></div>
      <div><span>Efficiency</span><b>${w.efficiency_score} pts/10MB</b></div>
      ${w.source_repo_url ? `<div><span>Source / Repo</span><b><a href="${escapeHtml(w.source_repo_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w.source_repo_url.replace(/^https?:\/\//, ""))}</a></b></div>` : ""}
      ${w.license_spdx ? `<div><span>License</span><b>${escapeHtml(w.license_spdx)}</b></div>` : ""}
    </div>
    <div class="dl-note">This world downloads about <b>${sizeStr}</b> from its creator's site.${w.streams_more_content && w.streaming_note ? ` ${escapeHtml(w.streaming_note)}` : ""}</div>
    <div style="font-size:11.5px;color:var(--muted);margin-bottom:8px;"><b>Controls:</b> ${escapeHtml(w.controls_hint)}</div>
    <div class="inspect-actions">
      ${w.is_curated ? `<a class="btn primary" href="${escapeHtml(w.world_url)}" target="_blank" rel="noopener noreferrer">&#8599; Open Original Site</a>` : `<a class="btn" href="${escapeHtml(w.world_url)}" target="_blank" rel="noopener noreferrer">&#8599; Host URL</a>`}
      ${w.source_repo_url ? `<a class="btn" href="${escapeHtml(w.source_repo_url)}" target="_blank" rel="noopener noreferrer">Source / Repo &#8599;</a>` : ""}
      ${w.video_url ? `<a class="btn" href="${escapeHtml(w.video_url)}" target="_blank" rel="noopener noreferrer">&#9654; Watch Demo Clip</a>` : ""}
      <button class="btn" id="btn-ping">Ping Host</button>
    </div>
    ${curatedFooterHtml}
    <div id="ping-msg" style="font-size:11.5px;color:var(--muted);margin-top:8px;"></div>
  `;
  inspectCard.classList.add("open");

  const heroEl = document.getElementById("ic-hero-img");
  if (heroEl) heroEl.onclick = () => openLightbox(heroShot.url, heroShot.caption || w.title);
  inspectCard.querySelectorAll(".shot-thumb").forEach((el) => {
    const idx = Number(el.getAttribute("data-shot-idx"));
    const s = gameplayShots[idx];
    if (s) el.addEventListener("click", () => openLightbox(s.url, s.caption || `${w.title} gameplay`));
  });
  const mismatchLink = document.getElementById("ic-report-mismatch");
  if (mismatchLink) {
    mismatchLink.onclick = async (e) => {
      e.preventDefault();
      if (!confirm("Report that this world's screenshots do not match actual gameplay?")) return;
      await fetch(`/api/world/${encodeURIComponent(w.slug)}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "screenshots", reason: "Screenshots do not match gameplay" }),
      }).catch(() => {});
      alert("Screenshot mismatch report logged. Thank you.");
    };
  }

  document.getElementById("close-inspect").onclick = () => {
    inspectCard.classList.remove("open");
    syncDivePill(null);
    state.targetFov = 54;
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
  const sz = fmtSize(w.initial_download_bytes || w.world_bytes || 0);
  document.getElementById("portal-title").textContent = w.title;
  document.getElementById("portal-badges").textContent = `${sz} · ${w.engine || "3D WebGL"} · ${w.ai_company} ${w.model_name} (${w.thinking_level})`;
  document.getElementById("portal-vote").textContent = `▲ Upvote (${w.votes_count})`;
  const curBadgeEl = document.getElementById("portal-curated-badge");
  if (curBadgeEl) curBadgeEl.style.display = w.is_curated ? "inline-flex" : "none";
  const curStripEl = document.getElementById("portal-curated-strip");
  if (curStripEl) curStripEl.style.display = w.is_curated ? "block" : "none";
  const licEl = document.getElementById("portal-license");
  if (licEl) {
    if (w.license_spdx) {
      licEl.textContent = `License: ${w.license_spdx}`;
      licEl.style.display = "inline-flex";
    } else {
      licEl.style.display = "none";
    }
  }
  const repoEl = document.getElementById("portal-repo");
  if (repoEl) {
    if (w.source_repo_url) {
      repoEl.href = w.source_repo_url;
      repoEl.style.display = "inline-flex";
    } else {
      repoEl.style.display = "none";
    }
  }
  const clipEl = document.getElementById("portal-clip");
  if (w.video_url) {
    clipEl.href = w.video_url;
    clipEl.style.display = "inline-flex";
  } else {
    clipEl.style.display = "none";
  }
  const directEl = document.getElementById("portal-direct");
  if (directEl) {
    directEl.href = w.world_url;
    directEl.textContent = w.is_curated ? "Open Original Site ↗" : "Open Direct ↗";
    directEl.classList.toggle("primary", Boolean(w.is_curated));
  }

  // Safety guard: never load a same-origin URL inside allow-same-origin sandbox
  try {
    if (new URL(w.world_url, window.location.href).origin === window.location.origin) {
      alert("Blocked: external worlds must be hosted on a separate origin.");
      return;
    }
  } catch {
    return;
  }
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
  const reason = prompt(
    'Report issue with this hosted world:\nType "screenshots" if screenshots do not match gameplay, or describe the issue (broken, spam, unsafe):'
  );
  if (!reason) return;
  const isMismatch = /screenshot/i.test(reason);
  await fetch(`/api/world/${encodeURIComponent(activePortalWorld.slug)}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      category: isMismatch ? "screenshots" : "general",
      reason: isMismatch ? "Screenshots do not match gameplay" : reason,
    }),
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

// Look sensitivity gear popover
const gearBtn = document.getElementById("btn-look-gear");
const lookPop = document.getElementById("look-popover");
const lookSlider = document.getElementById("look-sens");
const lookVal = document.getElementById("look-sens-val");
if (lookSlider && lookVal) {
  lookSlider.value = lookSensitivity.toFixed(1);
  lookVal.textContent = `${lookSensitivity.toFixed(1)}x`;
  lookSlider.addEventListener("input", () => {
    lookSensitivity = clamp(parseFloat(lookSlider.value) || 1.0, 0.5, 1.5);
    lookVal.textContent = `${lookSensitivity.toFixed(1)}x`;
    try {
      localStorage.setItem("skybench_look", lookSensitivity.toFixed(1));
    } catch {
      // Ignore storage errors
    }
  });
}
if (gearBtn && lookPop) {
  gearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    lookPop.classList.toggle("open");
  });
  window.addEventListener("pointerdown", (e) => {
    if (lookPop.classList.contains("open") && !lookPop.contains(e.target) && e.target !== gearBtn) {
      lookPop.classList.remove("open");
    }
  });
}

// Pointer drag-to-orbit + raycast click-to-inspect
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

let hoveredPlayMesh = null;

function hitTestDetailed(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(clickableMeshes, false);
  if (hits.length === 0) return null;
  return {
    world: hits[0].object.userData.world,
    action: hits[0].object.userData.action || "inspect",
    object: hits[0].object,
  };
}

function hitTest(clientX, clientY) {
  const h = hitTestDetailed(clientX, clientY);
  return h ? h.world : null;
}

canvas.addEventListener("pointerdown", (e) => {
  state.dragging = true;
  state.moved = false;
  state.turnAnim = null;
  state.velYaw = 0;
  state.lastX = e.clientX;
  state.lastY = e.clientY;
  state.lastMoveTime = performance.now();
});

window.addEventListener("pointermove", (e) => {
  if (state.dragging) {
    const now = performance.now();
    const dt = Math.max((now - state.lastMoveTime) / 1000, 1 / 240);
    const dx = e.clientX - state.lastX;
    const dy = e.clientY - state.lastY;
    if (Math.hypot(dx, dy) > 4) state.moved = true;
    const k = radiansPerPixel(camera.fov, camera.aspect, canvas.clientWidth || window.innerWidth) * lookSensitivity;
    state.targetYaw += dx * k;
    state.targetPitch = clamp(state.targetPitch + dy * k, -0.35, 0.35);
    state.velYaw = clamp((dx * k) / dt, -3.5, 3.5);
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    state.lastMoveTime = now;
    hoverTip.style.display = "none";
    return;
  }
  const hit = hitTestDetailed(e.clientX, e.clientY);
  if (hoveredPlayMesh && (!hit || hit.object !== hoveredPlayMesh)) {
    hoveredPlayMesh.scale.setScalar(1.0);
    hoveredPlayMesh = null;
  }
  if (hit && hit.world) {
    const hovered = hit.world;
    canvas.style.cursor = "pointer";
    if (hit.action === "play") {
      hoveredPlayMesh = hit.object;
      hoveredPlayMesh.scale.setScalar(1.12);
      hoverTip.innerHTML = `<strong>\u25B6 Dive Into ${escapeHtml(hovered.title)}</strong>Click to launch immediately`;
    } else {
      hoverTip.innerHTML = `<strong>${escapeHtml(hovered.title)}</strong>${fmtSize(hovered.initial_download_bytes || hovered.world_bytes || 0)} · ${escapeHtml(hovered.ai_company)} ${escapeHtml(hovered.model_name)} · Click to inspect · Double-click to dive in`;
    }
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
  if (performance.now() - state.lastMoveTime > 90) state.velYaw = 0;
  if (!state.moved && e.target === canvas) {
    const hit = hitTestDetailed(e.clientX, e.clientY);
    if (hit && hit.world) {
      if (hit.action === "play" && hit.world.playable) {
        focusWorld(hit.world, false);
        openPortalOverlay(hit.world);
      } else {
        focusWorld(hit.world, true);
      }
    }
  }
});

canvas.addEventListener("dblclick", (e) => {
  const w = hitTest(e.clientX, e.clientY);
  if (w && w.playable) {
    focusWorld(w, false);
    openPortalOverlay(w);
  }
});

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    state.targetFov = clamp(state.targetFov + e.deltaY * 0.012, 38, 70);
  },
  { passive: false }
);

function snapNeighborIsland(step) {
  if (!plaza || !plaza.worlds || plaza.worlds.length === 0) return;
  const sorted = [...plaza.worlds].sort((a, b) => a.angle_deg - b.angle_deg);
  let idx = selectedWorld ? sorted.findIndex((w) => w.slug === selectedWorld.slug) : -1;
  if (idx === -1) {
    const curDeg = (((-state.yaw * 180) / Math.PI) % 360 + 360) % 360;
    let bestD = 999;
    sorted.forEach((w, i) => {
      const d = Math.abs((((w.angle_deg - curDeg + 540) % 360) - 180));
      if (d < bestD) {
        bestD = d;
        idx = i;
      }
    });
  }
  const next = sorted[(idx + step + sorted.length) % sorted.length];
  if (next) focusWorld(next, true);
}

// Keyboard: A/D or Arrows turn smoothly at 60 deg/s, Q/E snap prev/next island, Esc closes
window.addEventListener("keydown", (e) => {
  if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.code === "Escape") {
    if (portalOverlay.classList.contains("open")) closePortalOverlay();
    else inspectCard.classList.remove("open");
    return;
  }
  if (portalOverlay.classList.contains("open")) return;
  if (e.code === "ArrowLeft" || e.code === "KeyA") {
    state.turnAnim = null;
    state.velYaw = 0;
    state.keys.left = true;
  }
  if (e.code === "ArrowRight" || e.code === "KeyD") {
    state.turnAnim = null;
    state.velYaw = 0;
    state.keys.right = true;
  }
  if (e.code === "KeyQ" && !e.repeat) snapNeighborIsland(-1);
  if (e.code === "KeyE" && !e.repeat) snapNeighborIsland(1);
});

window.addEventListener("keyup", (e) => {
  if (e.code === "ArrowLeft" || e.code === "KeyA") state.keys.left = false;
  if (e.code === "ArrowRight" || e.code === "KeyD") state.keys.right = false;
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
      w.status !== "online"
        ? w.status === "fading"
          ? "#ffb85c"
          : "#64748b"
        : w.disputed
        ? "#ff6b8b"
        : w.ring === 50
        ? "#3ec8e8"
        : w.is_featherweight
        ? "#ffd47a"
        : "#6ef4ff";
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
let totalElapsed = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  totalElapsed += dt;
  const t = totalElapsed;

  // Continuous keyboard turn at 60 deg/s
  const keySpeed = (60 * Math.PI) / 180;
  if (state.keys.left) state.targetYaw += keySpeed * dt;
  if (state.keys.right) state.targetYaw -= keySpeed * dt;

  if (state.turnAnim) {
    state.turnAnim.elapsed += dt;
    const p = clamp(state.turnAnim.elapsed / state.turnAnim.duration, 0, 1);
    const e = easeInOutCubic(p);
    state.yaw = state.turnAnim.startYaw + (state.turnAnim.endYaw - state.turnAnim.startYaw) * e;
    state.pitch = state.turnAnim.startPitch + (state.turnAnim.endPitch - state.turnAnim.startPitch) * e;
    state.targetYaw = state.yaw;
    state.targetPitch = state.pitch;
    if (p >= 1) state.turnAnim = null;
  } else {
    if (!state.dragging && state.velYaw !== 0) {
      const step = stepInertia(state.velYaw, dt, 6, 0.02);
      state.targetYaw += step.delta;
      state.velYaw = step.nextVel;
    }
    state.yaw = expDamp(state.yaw, state.targetYaw, 10, dt);
    state.pitch = expDamp(state.pitch, state.targetPitch, 10, dt);
  }

  state.fov = expDamp(state.fov, state.targetFov, 10, dt);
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

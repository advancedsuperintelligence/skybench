import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { clamp, computeTurnDuration, easeInOutCubic, expDamp, radiansPerPixel, stepInertia } from "./camera_math.js";

const canvas = document.getElementById("sky-canvas");
const radarCanvas = document.getElementById("radar-canvas");
const radarCtx = radarCanvas ? radarCanvas.getContext("2d") : null;
const radarHeadingEl = document.getElementById("radar-heading");
const hoverTip = document.getElementById("hover-tip");
const inspectCard = document.getElementById("inspect-card");
const divePill = document.getElementById("btn-dive-pill");
const portalOverlay = document.getElementById("portal-overlay");
const portalFrame = document.getElementById("portal-frame");
const portalLoader = document.getElementById("portal-loader");
const portalLoaderText = document.getElementById("portal-loader-text");

let plaza = null;
let selectedWorld = null;
let hoveredWorldSlug = null;
let activePortalWorld = null;
let activeCompanyFilter = "all";
let playPingTimer = null;
let loaderTimeout = null;
let sfxEnabled = false;
let audioCtx = null;

function playSkyChime(freq = 523.25, duration = 0.22, gainVal = 0.045) {
  if (!sfxEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.02, now + duration);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore audio errors
  }
}

const sfxBtn = document.getElementById("btn-sfx");
if (sfxBtn) {
  sfxBtn.addEventListener("click", () => {
    sfxEnabled = !sfxEnabled;
    sfxBtn.innerHTML = sfxEnabled ? "&#128266;" : "&#128263;";
    sfxBtn.classList.toggle("active", sfxEnabled);
    if (sfxEnabled) playSkyChime(659.25, 0.28, 0.05);
  });
}

function companyAccentHex(company) {
  const c = String(company || "").toLowerCase();
  if (c.includes("anthropic")) return "#ff9c6e";
  if (c.includes("openai")) return "#4ef2a6";
  if (c.includes("google")) return "#74b8ff";
  return "#ffd47a";
}

function companyAccentInt(company) {
  const c = String(company || "").toLowerCase();
  if (c.includes("anthropic")) return 0xff9c6e;
  if (c.includes("openai")) return 0x4ef2a6;
  if (c.includes("google")) return 0x74b8ff;
  return 0xffd47a;
}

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
  pitch: -0.03,
  targetPitch: -0.03,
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

// ===== SCENE START =====
// Visual overhaul v3 (see docs/PLAZA-VISUAL-OVERHAUL.md). Islands never move; only clouds and waterfalls drift.

// ---------- Renderer: MSAA HDR composer, ACES, soft shadows ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
const fog = new THREE.Fog(0xd6ebf8, 70, 340);
scene.fog = fog;

const camera = new THREE.PerspectiveCamera(54, 1, 0.2, 1000);
camera.position.set(0, 5.4, 0);
let arrivalElapsed = 0;

const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = new RoomEnvironment();
scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
scene.environmentIntensity = 0.35;
roomEnv.dispose();
pmrem.dispose();

// MSAA render target so every edge is anti-aliased through the post chain
const msaaTarget = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
  type: THREE.HalfFloatType,
  samples: 4,
});
const composer = new EffectComposer(renderer, msaaTarget);
const renderPass = new RenderPass(scene, camera);
// High threshold: only the sun/moon disc and lantern bulbs bloom; screenshots never bloom or shimmer
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.42, 0.62, 1.35);
const outputPass = new OutputPass();
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);

// ---------- Theme palettes ----------
const DAY = {
  zenith: 0x1652c4, horizon: 0xb4d6f2, band: 0xe2f1fb, celestial: 0xfff1d0,
  sunDir: new THREE.Vector3(0.45, 0.42, -0.79).normalize(),
  cloudLit: 0xffffff, cloudShadow: 0x8fa6d4, cloudDeep: 0x7893c6,
  puff: 0xffffff, puffOpacity: 0.95, hdrBoost: 1.32,
  hemiSky: 0xcfe4ff, hemiGround: 0xc9d4e4, hemiI: 1.15,
  key: 0xfff0d8, keyI: 2.7, exposure: 0.96,
  lanternI: 0.5, lanternGlow: 0.0, mist: 0.32, waterfall: 0xe8f6ff, halo: 0.26,
};
const NIGHT = {
  zenith: 0x050a1c, horizon: 0x1c2f58, band: 0x3b3f7c, celestial: 0xc8d8ff,
  sunDir: new THREE.Vector3(-0.48, 0.46, -0.75).normalize(),
  cloudLit: 0x7189b8, cloudShadow: 0x27365f, cloudDeep: 0x141e3e,
  puff: 0x8ea4cc, puffOpacity: 0.62, hdrBoost: 1.0,
  hemiSky: 0x5574b4, hemiGround: 0x1b2744, hemiI: 0.8,
  key: 0xb8ccff, keyI: 1.0, exposure: 1.12,
  lanternI: 3.2, lanternGlow: 0.75, mist: 0.16, waterfall: 0x9fb6e0, halo: 0.48,
};

// ---------- Lights ----------
const hemiLight = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemiI);
scene.add(hemiLight);
const keyLight = new THREE.DirectionalLight(DAY.key, DAY.keyI);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(4096, 4096);
keyLight.shadow.camera.near = 20;
keyLight.shadow.camera.far = 260;
keyLight.shadow.camera.left = -72;
keyLight.shadow.camera.right = 72;
keyLight.shadow.camera.top = 72;
keyLight.shadow.camera.bottom = -72;
keyLight.shadow.bias = -0.0003;
keyLight.shadow.normalBias = 0.04;
scene.add(keyLight);
scene.add(keyLight.target);
const fillLight = new THREE.DirectionalLight(0x9cc2ff, 0.45);
fillLight.position.set(-60, 20, 50);
scene.add(fillLight);

// ---------- Small helpers ----------
function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function smoothstepJS(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fmtSize(bytes) {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.95) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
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

function canvasTex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

function makeSoftGlowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.35, "rgba(255,255,255,0.45)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  return canvasTex(c);
}

function makeCloudPuffTexture(seed) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d");
  const rnd = seededRand(seed);
  for (let i = 0; i < 26; i++) {
    const t = i / 25;
    const x = 90 + rnd() * 332;
    const baseY = 170 - Math.sin(((x - 90) / 332) * Math.PI) * (60 + rnd() * 30);
    const y = baseY + rnd() * 30;
    const r = 34 + rnd() * 52 * (1 - t * 0.3);
    const gr = g.createRadialGradient(x, y - r * 0.25, r * 0.1, x, y, r);
    gr.addColorStop(0, "rgba(255,255,255,0.95)");
    gr.addColorStop(0.6, "rgba(255,255,255,0.55)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // Soft blue-grey shading on the underside of each puff
  g.globalCompositeOperation = "source-atop";
  const sh = g.createLinearGradient(0, 80, 0, 230);
  sh.addColorStop(0, "rgba(255,255,255,0)");
  sh.addColorStop(1, "rgba(120,140,178,0.55)");
  g.fillStyle = sh;
  g.fillRect(0, 0, 512, 256);
  g.globalCompositeOperation = "source-over";
  return canvasTex(c);
}

function makeWaterfallTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 256;
  const g = c.getContext("2d");
  const rnd = seededRand(777);
  g.fillStyle = "rgba(255,255,255,0.35)";
  g.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * 64;
    const y = rnd() * 256;
    const h = 20 + rnd() * 70;
    g.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.5})`;
    g.fillRect(x, y, 1 + rnd() * 2.5, h);
    g.fillRect(x, y - 256, 1 + rnd() * 2.5, h);
  }
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const softGlowTex = makeSoftGlowTexture();
const puffTextures = [makeCloudPuffTexture(11), makeCloudPuffTexture(29), makeCloudPuffTexture(53)];
const waterfallTex = makeWaterfallTexture();

// ---------- Sky dome: day / moonlit night sky with sun or moon disc ----------
const skyUniforms = {
  uZenith: { value: new THREE.Color(DAY.zenith) },
  uHorizon: { value: new THREE.Color(DAY.horizon) },
  uBand: { value: new THREE.Color(DAY.band) },
  uCelestial: { value: new THREE.Color(DAY.celestial) },
  uSunDir: { value: DAY.sunDir.clone() },
  uNight: { value: 0 },
  uTime: { value: 0 },
};
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: skyUniforms,
  vertexShader: `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_Position = p.xyww;
    }
  `,
  fragmentShader: `
    uniform vec3 uZenith, uHorizon, uBand, uCelestial, uSunDir;
    uniform float uNight, uTime;
    varying vec3 vDir;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vnoise(vec2 p) {
      vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    void main() {
      vec3 d = normalize(vDir);
      float h = d.y;
      float hp = max(h, 0.0);
      vec3 col = mix(uHorizon, uZenith, pow(smoothstep(0.0, 1.0, hp), 0.38));
      col = mix(col, uBand, exp(-abs(h) * 14.0) * 0.55);
      if (h < 0.0) col = uHorizon;

      // Soft high cirrus streaks (very low contrast, slow)
      if (h > 0.03) {
        vec2 uv = d.xz / (h + 0.25);
        float c = vnoise(uv * vec2(1.2, 4.0) + vec2(uTime * 0.004, 0.0)) * 0.6 + vnoise(uv * vec2(2.6, 8.0) - vec2(uTime * 0.006, 0.0)) * 0.4;
        float ci = smoothstep(0.58, 0.85, c) * smoothstep(0.03, 0.25, h) * smoothstep(0.9, 0.4, h);
        vec3 cc = uNight > 0.5 ? vec3(0.22, 0.28, 0.45) : vec3(1.0);
        col = mix(col, cc, ci * (uNight > 0.5 ? 0.16 : 0.2));
      }

      float sd = max(dot(d, normalize(uSunDir)), 0.0);
      col += uCelestial * (pow(sd, 6.0) * (uNight > 0.5 ? 0.12 : 0.22) + pow(sd, 48.0) * 0.45);
      float disc = smoothstep(0.99925, 0.99962, sd);
      if (uNight > 0.5) {
        float mare = vnoise(d.xy * 180.0 + d.z * 60.0) * 0.6 + vnoise(d.xy * 420.0) * 0.4;
        vec3 moon = mix(vec3(0.78, 0.84, 0.95), vec3(1.0, 0.99, 0.96), smoothstep(0.3, 0.7, mare)) * 2.2;
        col = mix(col, moon, disc);
      } else {
        col = mix(col, uCelestial * 7.0, disc);
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(800, 64, 32), skyMat);
skyDome.renderOrder = -10;
skyDome.frustumCulled = false;
scene.add(skyDome);

// ---------- Static night stars (pixel-sized points, upper sky only, no twinkle) ----------
function makeStarLayer(count, sizePx, seed, minB, maxB) {
  const rnd = seededRand(seed);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const tints = [new THREE.Color(0xf4f8ff), new THREE.Color(0xdde8ff), new THREE.Color(0xfff0dc)];
  for (let i = 0; i < count; i++) {
    const th = rnd() * Math.PI * 2;
    const elev = 0.12 + Math.pow(rnd(), 0.8) * (Math.PI * 0.49 - 0.12);
    const r = 700;
    pos[i * 3] = r * Math.cos(elev) * Math.cos(th);
    pos[i * 3 + 1] = r * Math.sin(elev);
    pos[i * 3 + 2] = r * Math.cos(elev) * Math.sin(th);
    const fade = smoothstepJS(0.12, 0.45, elev);
    const b = (minB + rnd() * (maxB - minB)) * fade;
    const tc = tints[i % tints.length];
    col[i * 3] = tc.r * b;
    col[i * 3 + 1] = tc.g * b;
    col[i * 3 + 2] = tc.b * b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ vertexColors: true, size: sizePx, sizeAttenuation: false, depthWrite: false, fog: false });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}
const starGroup = new THREE.Group();
starGroup.add(makeStarLayer(1400, 1.4, 101, 0.25, 0.7));
starGroup.add(makeStarLayer(160, 2.4, 202, 0.7, 1.2));
scene.add(starGroup);

// ---------- Sea of clouds: lit fbm shader plane far below the islands ----------
const cloudSeaUniforms = {
  uTime: { value: 0 },
  uSunDir: { value: DAY.sunDir.clone() },
  uLit: { value: new THREE.Color(DAY.cloudLit) },
  uShadow: { value: new THREE.Color(DAY.cloudShadow) },
  uDeep: { value: new THREE.Color(DAY.cloudDeep) },
  uFogColor: { value: new THREE.Color(DAY.horizon) },
};
const cloudSeaMat = new THREE.ShaderMaterial({
  uniforms: cloudSeaUniforms,
  fog: false,
  vertexShader: `
    varying vec3 vWorld;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform float uTime;
    uniform vec3 uSunDir, uLit, uShadow, uDeep, uFogColor;
    varying vec3 vWorld;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vnoise(vec2 p) {
      vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    float fbm(vec2 p, float detail) {
      float v = 0.0; float a = 0.5;
      mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 6; i++) {
        float w = i < 2 ? 1.0 : detail;
        v += a * (w * vnoise(p) + (1.0 - w) * 0.5);
        p = r * p * 2.03;
        a *= 0.5;
      }
      return v;
    }
    void main() {
      float dist = length(vWorld.xz - cameraPosition.xz);
      // Fade fine octaves with distance so nothing shimmers when the camera turns
      float detail = 1.0 - smoothstep(60.0, 220.0, dist);
      vec2 p = vWorld.xz * 0.016 + vec2(uTime * 0.0045, uTime * 0.002);
      float n = fbm(p, detail);
      vec2 toSun = normalize(uSunDir.xz + vec2(1e-4)) * 0.05;
      float nl = fbm(p + toSun, detail);
      float dens = smoothstep(0.40, 0.66, n);
      float lightTerm = clamp((n - nl) * 6.0 + 0.62, 0.0, 1.0);
      vec3 base = mix(uShadow, uLit, lightTerm);
      base = mix(base, uLit, smoothstep(0.62, 0.8, n) * 0.35);
      vec3 col = mix(uDeep, base, dens);
      col = mix(col, uFogColor, smoothstep(110.0, 520.0, dist));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
const cloudSea = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800, 1, 1), cloudSeaMat);
cloudSea.rotation.x = -Math.PI / 2;
cloudSea.position.y = -17;
cloudSea.frustumCulled = false;
scene.add(cloudSea);

// ---------- Billboard cumulus puffs drifting between and beyond the rings ----------
const puffMats = puffTextures.map(
  (t) => new THREE.SpriteMaterial({ map: t, color: DAY.puff, transparent: true, opacity: DAY.puffOpacity, depthWrite: false, fog: true })
);
const puffGroup = new THREE.Group();
{
  const rnd = seededRand(4242);
  for (let i = 0; i < 64; i++) {
    const a = rnd() * Math.PI * 2;
    const near = i < 26;
    const rad = near ? 22 + rnd() * 46 : 78 + rnd() * 150;
    // Near puffs sit below the island undersides so they never block a sightline
    const y = near ? -9 - rnd() * 6 : -8 + rnd() * 16;
    const w = near ? 14 + rnd() * 16 : 30 + rnd() * 46;
    const sp = new THREE.Sprite(puffMats[i % puffMats.length]);
    sp.scale.set(w, w * 0.5, 1);
    sp.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
    puffGroup.add(sp);
  }
}
scene.add(puffGroup);

// ---------- Floating island geometry (grassy dome top, tapered faceted rock underside) ----------
const _tmpCol = new THREE.Color();
const ISLAND_COLORS = {
  grassA: new THREE.Color(0x6fae4f),
  grassB: new THREE.Color(0x8cc45e),
  dirt: new THREE.Color(0x7a5636),
  rockTop: new THREE.Color(0x9a8b78),
  rockMid: new THREE.Color(0x7c6f63),
  rockLow: new THREE.Color(0x4d4643),
};

function islandProfile(seed) {
  return (ang) =>
    1 + 0.11 * Math.sin(ang * 3 + seed * 1.3) + 0.06 * Math.sin(ang * 7 + seed * 2.1) + 0.035 * Math.sin(ang * 13 + seed * 3.7);
}

function makeIslandGeometry(seed, radius = 4.3, depth = 5.4, detail = 7, offline = false) {
  let geo = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  geo = mergeVertices(geo);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const prof = islandProfile(seed);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const rn = prof(ang);
    let nx;
    let ny;
    let nz;
    if (y >= 0) {
      nx = x * radius * rn;
      nz = z * radius * rn;
      ny = y * 0.38 + 0.05 * Math.sin(x * 4.1 + seed) * Math.cos(z * 3.3 + seed * 0.7) * y;
    } else {
      const t = -y;
      const jag = 0.14 * Math.sin(ang * 5 + t * 6 + seed) + 0.09 * Math.sin(ang * 11 - t * 9 + seed * 1.7);
      const flare = 1 + jag * smoothstepJS(0.05, 0.6, t);
      nx = x * radius * rn * (1 - 0.18 * t) * flare;
      nz = z * radius * rn * (1 - 0.18 * t) * flare;
      const drip = Math.pow(Math.max(0, Math.sin(ang * 4 + seed * 2.3)), 6) * t * 1.3;
      ny = -Math.pow(t, 0.85) * depth * (1 + 0.12 * Math.sin(ang * 3 + seed)) - drip;
    }
    pos.setXYZ(i, nx, ny, nz);

    if (y > 0.1) {
      const g = 0.5 + 0.5 * Math.sin(x * 5.3 + seed) * Math.cos(z * 4.7 - seed);
      _tmpCol.copy(ISLAND_COLORS.grassA).lerp(ISLAND_COLORS.grassB, g);
    } else if (y > -0.02) {
      _tmpCol.copy(ISLAND_COLORS.dirt).lerp(ISLAND_COLORS.grassA, smoothstepJS(-0.02, 0.1, y));
    } else {
      const t = -y;
      _tmpCol.copy(ISLAND_COLORS.rockTop).lerp(ISLAND_COLORS.rockMid, smoothstepJS(0.0, 0.55, t)).lerp(ISLAND_COLORS.rockLow, smoothstepJS(0.5, 1.0, t));
      const strata = 1 + 0.07 * Math.sin(ny * 5.5 + seed);
      _tmpCol.multiplyScalar(strata);
      if (t < 0.12) _tmpCol.lerp(ISLAND_COLORS.dirt, 1 - t / 0.12);
    }
    if (offline) _tmpCol.lerp(new THREE.Color(0x6a7080), 0.65);
    cols[i * 3] = _tmpCol.r;
    cols[i * 3 + 1] = _tmpCol.g;
    cols[i * 3 + 2] = _tmpCol.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

function islandTopHeight(r, radius) {
  const f = clamp(r / (radius * 0.97), 0, 1);
  return 0.38 * Math.sqrt(Math.max(0, 1 - f * f));
}

// ---------- Shared materials & geometries ----------
const islandMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0, flatShading: true });
const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe9e1d2, roughness: 0.82, metalness: 0.02 });
const stoneDarkMat = new THREE.MeshStandardMaterial({ color: 0xbfb4a2, roughness: 0.88, metalness: 0.02 });
const brassMat = new THREE.MeshStandardMaterial({ color: 0xd8b16a, roughness: 0.3, metalness: 0.92 });
const steelMat = new THREE.MeshStandardMaterial({ color: 0xb7c6da, roughness: 0.32, metalness: 0.88 });
const offlineMetalMat = new THREE.MeshStandardMaterial({ color: 0x7a8294, roughness: 0.6, metalness: 0.5 });
const screenBackMat = new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: 0.55, metalness: 0.2 });
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a30, roughness: 0.9, flatShading: true });
const leafMats = [
  new THREE.MeshStandardMaterial({ color: 0x3f8a3e, roughness: 0.85, flatShading: true }),
  new THREE.MeshStandardMaterial({ color: 0x5aa049, roughness: 0.85, flatShading: true }),
  new THREE.MeshStandardMaterial({ color: 0x2f7444, roughness: 0.85, flatShading: true }),
];
const boulderMat = new THREE.MeshStandardMaterial({ color: 0x9a9289, roughness: 0.92, flatShading: true });
const mossMat = new THREE.MeshStandardMaterial({ color: 0x4f7d3c, roughness: 0.9, flatShading: true });
const lanternMat = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffb45c, emissiveIntensity: DAY.lanternI, roughness: 0.3 });
const lanternGlowMat = new THREE.SpriteMaterial({ map: softGlowTex, color: 0xffc070, transparent: true, opacity: DAY.lanternGlow, depthWrite: false, blending: THREE.AdditiveBlending });
const mistMat = new THREE.SpriteMaterial({ map: softGlowTex, color: 0xffffff, transparent: true, opacity: DAY.mist, depthWrite: false, fog: true });
const waterfallMat = new THREE.MeshBasicMaterial({ map: waterfallTex, color: DAY.waterfall, transparent: true, vertexColors: true, depthWrite: false, side: THREE.DoubleSide, fog: true });

const trunkGeo = new THREE.CylinderGeometry(0.07, 0.11, 0.7, 6);
const pineGeo = new THREE.ConeGeometry(0.55, 1.3, 7);
const pineGeo2 = new THREE.ConeGeometry(0.42, 1.0, 7);
const roundTreeGeo = new THREE.IcosahedronGeometry(0.62, 0);
const boulderGeo = new THREE.DodecahedronGeometry(0.32, 0);
const mossGeo = new THREE.ConeGeometry(0.07, 1.0, 4);
mossGeo.rotateX(Math.PI);
mossGeo.translate(0, -0.5, 0); // hang entirely below the rim
const lanternPostGeo = new THREE.CylinderGeometry(0.05, 0.07, 0.9, 8);
const lanternBulbGeo = new THREE.SphereGeometry(0.11, 14, 10);

const waterfallGeo = (() => {
  const g = new THREE.PlaneGeometry(0.6, 8, 1, 10);
  const p = g.attributes.position;
  const c = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const f = (4 - p.getY(i)) / 8; // 0 at top, 1 at bottom
    c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = 1;
    c[i * 4 + 3] = 0.85 * (1 - Math.pow(f, 1.6));
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 4));
  g.translate(0, -4, 0);
  return g;
})();

function addTree(parent, rnd, x, z, y) {
  const t = new THREE.Group();
  const s = 0.75 + rnd() * 0.6;
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.position.y = 0.35;
  trunk.castShadow = true;
  t.add(trunk);
  const leaf = leafMats[Math.floor(rnd() * leafMats.length)];
  if (rnd() < 0.55) {
    const c1 = new THREE.Mesh(pineGeo, leaf);
    c1.position.y = 1.15;
    const c2 = new THREE.Mesh(pineGeo2, leaf);
    c2.position.y = 1.75;
    c1.castShadow = c2.castShadow = true;
    t.add(c1, c2);
  } else {
    const b = new THREE.Mesh(roundTreeGeo, leaf);
    b.position.y = 1.15;
    b.scale.set(1, 0.9, 1);
    b.castShadow = true;
    t.add(b);
  }
  t.position.set(x, y, z);
  t.scale.setScalar(s);
  t.rotation.y = rnd() * Math.PI * 2;
  parent.add(t);
}

function addLantern(parent, x, z, y) {
  const post = new THREE.Mesh(lanternPostGeo, stoneDarkMat);
  post.position.set(x, y + 0.45, z);
  post.castShadow = true;
  const bulb = new THREE.Mesh(lanternBulbGeo, lanternMat);
  bulb.position.set(x, y + 0.98, z);
  const glow = new THREE.Sprite(lanternGlowMat);
  glow.position.set(x, y + 0.98, z);
  glow.scale.set(1.6, 1.6, 1);
  parent.add(post, bulb, glow);
}

// Decorates an island with trees, boulders, hanging moss, mist, and an optional waterfall
function decorateIsland(g, seed, radius, withWaterfall) {
  const rnd = seededRand(seed * 7919 + 13);
  const prof = islandProfile(seed);
  const spots = [];
  for (let i = 0; i < 60 && spots.length < 8; i++) {
    const ang = rnd() * Math.PI * 2;
    const rr = (0.42 + rnd() * 0.38) * radius * prof(ang);
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    // Keep the front walkway and portal footprint clear (portal spans x -3.4..3.4 at z ~0)
    if (z > -0.9 && Math.abs(x) < 3.6) continue;
    if (spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 1.2)) continue;
    spots.push([x, z]);
  }
  for (const [x, z] of spots) addTree(g, rnd, x, z, islandTopHeight(Math.hypot(x, z) / prof(Math.atan2(z, x)), radius) - 0.05);

  for (let i = 0; i < 3; i++) {
    const ang = rnd() * Math.PI * 2;
    const rr = (0.5 + rnd() * 0.3) * radius * prof(ang);
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    if (z > -0.9 && Math.abs(x) < 3.6) continue;
    const b = new THREE.Mesh(boulderGeo, boulderMat);
    b.position.set(x, islandTopHeight(Math.hypot(x, z), radius) + 0.05, z);
    b.scale.set(1 + rnd(), 0.7 + rnd() * 0.5, 1 + rnd());
    b.rotation.set(rnd(), rnd() * 6, rnd());
    b.castShadow = true;
    g.add(b);
  }

  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2 + rnd() * 0.4;
    const rr = radius * prof(ang) * 0.93;
    const m = new THREE.Mesh(mossGeo, mossMat);
    m.position.set(Math.cos(ang) * rr, -0.02, Math.sin(ang) * rr);
    m.scale.set(1, 0.6 + rnd() * 1.1, 1);
    g.add(m);
  }

  const mist = new THREE.Sprite(mistMat);
  mist.position.set(0, -3.4, 0);
  mist.scale.set(radius * 2.6, radius * 1.1, 1);
  g.add(mist);

  if (withWaterfall) {
    const ang = rnd() < 0.5 ? 0.55 : Math.PI - 0.55; // front-left or front-right rim
    const rr = radius * prof(ang) * 0.985;
    const wf = new THREE.Mesh(waterfallGeo, waterfallMat);
    wf.position.set(Math.cos(ang) * rr, 0.08, Math.sin(ang) * rr);
    wf.rotation.y = Math.atan2(Math.cos(ang), Math.sin(ang)); // plane normal points radially outward
    g.add(wf);
    const splash = new THREE.Sprite(mistMat);
    splash.position.set(Math.cos(ang) * rr, -7.6, Math.sin(ang) * rr);
    splash.scale.set(2.4, 1.4, 1);
    g.add(splash);
  }
}

// ---------- Central Observatory island (camera platform) ----------
function makeCompassRoseTexture() {
  const size = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const cx = size / 2;
  const gr = g.createRadialGradient(cx, cx, 40, cx, cx, 512);
  gr.addColorStop(0, "#f1ebde");
  gr.addColorStop(0.8, "#ddd4c3");
  gr.addColorStop(1, "#c8bea9");
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  for (const r of [120, 250, 380, 470]) {
    g.strokeStyle = "rgba(170, 128, 58, 0.75)";
    g.lineWidth = r === 470 ? 10 : 4;
    g.beginPath();
    g.arc(cx, cx, r, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 9 === 0;
    g.strokeStyle = major ? "rgba(170,128,58,0.95)" : "rgba(120,104,80,0.45)";
    g.lineWidth = major ? 5 : 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * (major ? 400 : 425), cx + Math.sin(a) * (major ? 400 : 425));
    g.lineTo(cx + Math.cos(a) * 455, cx + Math.sin(a) * 455);
    g.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const len = i % 2 === 0 ? 360 : 240;
    g.fillStyle = i % 2 === 0 ? "rgba(176,132,58,0.9)" : "rgba(130,112,84,0.55)";
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * len, cx + Math.sin(a) * len);
    g.lineTo(cx + Math.cos(a + 0.12) * 60, cx + Math.sin(a + 0.12) * 60);
    g.lineTo(cx, cx);
    g.lineTo(cx + Math.cos(a - 0.12) * 60, cx + Math.sin(a - 0.12) * 60);
    g.closePath();
    g.fill();
  }
  return canvasTex(c);
}

const obsGroup = new THREE.Group();
{
  const obsIsland = new THREE.Mesh(makeIslandGeometry(97, 5.8, 7.2, 7), islandMat);
  obsIsland.position.y = -2.15;
  obsIsland.receiveShadow = true;
  obsGroup.add(obsIsland);
  const deck = new THREE.Mesh(
    new THREE.CylinderGeometry(5.0, 5.15, 0.4, 72),
    new THREE.MeshStandardMaterial({ map: makeCompassRoseTexture(), roughness: 0.75, metalness: 0.05 })
  );
  deck.position.y = -1.55;
  deck.receiveShadow = true;
  obsGroup.add(deck);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(5.08, 0.07, 12, 96), brassMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -1.34;
  obsGroup.add(rim);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.62, 10), stoneMat);
    post.position.set(Math.cos(a) * 4.85, -1.04, Math.sin(a) * 4.85);
    post.castShadow = true;
    obsGroup.add(post);
  }
  const rail = new THREE.Mesh(new THREE.TorusGeometry(4.85, 0.045, 10, 120), brassMat);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = -0.72;
  obsGroup.add(rail);
}
scene.add(obsGroup);

// ---------- Distant silhouette islands for depth (softened by fog) ----------
const distantGroup = new THREE.Group();
{
  const rnd = seededRand(31337);
  const distantMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rnd() * 0.25;
    const rad = 150 + rnd() * 120;
    const R = 3 + rnd() * 7;
    const m = new THREE.Mesh(makeIslandGeometry(500 + i, R, R * 1.3, 3), distantMat);
    m.position.set(Math.cos(a) * rad, -6 + rnd() * 22, Math.sin(a) * rad);
    m.rotation.y = rnd() * Math.PI * 2;
    distantGroup.add(m);
  }
}
scene.add(distantGroup);

// ---------- Living 3D Stylized Sky Bird Flocks (depth & gentle motion) ----------
const birdGroup = new THREE.Group();
const birdBodyMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fc, roughness: 0.7, metalness: 0.05 });
const birdWingMat = new THREE.MeshStandardMaterial({ color: 0xd4dfee, roughness: 0.72, metalness: 0.05, side: THREE.DoubleSide });
const birdBodyGeo = new THREE.ConeGeometry(0.09, 0.52, 5);
birdBodyGeo.rotateX(Math.PI / 2);
const birdWingGeo = new THREE.PlaneGeometry(0.46, 0.22);
birdWingGeo.translate(0.23, 0, 0);
const skyBirds = [];
{
  const rnd = seededRand(8080);
  const flockDefs = [
    { radius: 34, yBase: 10.5, speed: 0.14, count: 7, dir: 1, ecc: 1.18 },
    { radius: 56, yBase: 15.0, speed: 0.10, count: 6, dir: -1, ecc: 0.88 },
    { radius: 22, yBase: -3.2, speed: 0.17, count: 5, dir: 1, ecc: 1.08 },
  ];
  for (let f = 0; f < flockDefs.length; f++) {
    const fl = flockDefs[f];
    const baseAngle = f * 2.1;
    for (let b = 0; b < fl.count; b++) {
      const bird = new THREE.Group();
      const body = new THREE.Mesh(birdBodyGeo, birdBodyMat);
      bird.add(body);
      const wingL = new THREE.Mesh(birdWingGeo, birdWingMat);
      const wingR = new THREE.Mesh(birdWingGeo, birdWingMat);
      wingR.scale.x = -1;
      bird.add(wingL, wingR);
      const sc = 0.85 + rnd() * 0.45;
      bird.scale.setScalar(sc);
      birdGroup.add(bird);
      skyBirds.push({
        group: bird,
        wingL,
        wingR,
        radius: fl.radius + (b - fl.count / 2) * 1.1 + (rnd() - 0.5) * 1.6,
        yBase: fl.yBase + (rnd() - 0.5) * 2.2,
        speed: fl.speed * (0.96 + rnd() * 0.08),
        dir: fl.dir,
        ecc: fl.ecc,
        phase: baseAngle + b * 0.13 + (rnd() - 0.5) * 0.06,
        flapRate: 4.8 + rnd() * 1.6,
        flapPhase: rnd() * Math.PI * 2,
      });
    }
  }
}
scene.add(birdGroup);

// ---------- Shared Single-Video Preview Engine (Focus + Hover on 3D Portals) ----------
const previewVideo = document.createElement("video");
previewVideo.muted = true;
previewVideo.loop = true;
previewVideo.playsInline = true;
previewVideo.crossOrigin = "anonymous";
previewVideo.preload = "auto";
const previewVideoTex = new THREE.VideoTexture(previewVideo);
previewVideoTex.colorSpace = THREE.SRGBColorSpace;
previewVideoTex.minFilter = THREE.LinearFilter;
previewVideoTex.magFilter = THREE.LinearFilter;
let activeVideoSlug = null;
let activeVideoUrl = "";
let previewVideoReady = false;
previewVideo.addEventListener("loadeddata", () => {
  previewVideoReady = true;
});
previewVideo.addEventListener("playing", () => {
  previewVideoReady = true;
});
previewVideo.addEventListener("error", () => {
  previewVideoReady = false;
});

function syncActivePreviewVideo() {
  if (activePortalWorld) {
    if (!previewVideo.paused) previewVideo.pause();
    return;
  }
  const hoverItem = hoveredWorldSlug ? islandEntries.find((it) => it.world.slug === hoveredWorldSlug) : null;
  const focusItem = selectedWorld ? islandEntries.find((it) => it.world.slug === selectedWorld.slug) : null;
  const targetItem =
    (hoverItem && hoverItem.world.preview_clip_url && hoverItem.world.playable ? hoverItem : null) ||
    (focusItem && focusItem.world.preview_clip_url && focusItem.world.playable ? focusItem : null);

  const desiredSlug = targetItem ? targetItem.world.slug : null;
  const desiredUrl = targetItem ? targetItem.world.preview_clip_url : "";

  if (desiredSlug !== activeVideoSlug || desiredUrl !== activeVideoUrl) {
    activeVideoSlug = desiredSlug;
    activeVideoUrl = desiredUrl;
    previewVideoReady = false;
    if (desiredUrl) {
      previewVideo.src = desiredUrl;
      previewVideo.currentTime = 0;
      previewVideo.play().catch(() => {});
    } else {
      previewVideo.pause();
      previewVideo.removeAttribute("src");
    }
  } else if (desiredUrl && previewVideo.paused && !document.hidden) {
    previewVideo.play().catch(() => {});
  }

  for (const it of islandEntries) {
    const showVid = Boolean(
      activeVideoSlug &&
      it.world.slug === activeVideoSlug &&
      previewVideoReady &&
      previewVideo.readyState >= 2
    );
    const wantedMap = showVid ? previewVideoTex : it.staticTex || null;
    if (it.prevMat && it.prevMat.map !== wantedMap) {
      it.prevMat.map = wantedMap;
      it.prevMat.needsUpdate = true;
    }
  }
}

// Groups for dynamic islands (ringGroup kept for compatibility; ring lines intentionally removed)
const ringGroup = new THREE.Group();
const islandGroup = new THREE.Group();
scene.add(ringGroup);
scene.add(islandGroup);

const clickableMeshes = [];
const islandEntries = [];
const texLoader = new THREE.TextureLoader();
let themeHaloBase = DAY.halo;

function applyThemeToScene() {
  const P = isLightMode() ? DAY : NIGHT;
  const night = !isLightMode();
  skyUniforms.uZenith.value.set(P.zenith);
  skyUniforms.uHorizon.value.set(P.horizon);
  skyUniforms.uBand.value.set(P.band);
  skyUniforms.uCelestial.value.set(P.celestial);
  skyUniforms.uSunDir.value.copy(P.sunDir);
  skyUniforms.uNight.value = night ? 1 : 0;
  starGroup.visible = night;

  fog.color.set(P.horizon);
  cloudSeaUniforms.uSunDir.value.copy(P.sunDir);
  cloudSeaUniforms.uLit.value.set(P.cloudLit).multiplyScalar(P.hdrBoost);
  cloudSeaUniforms.uShadow.value.set(P.cloudShadow);
  cloudSeaUniforms.uDeep.value.set(P.cloudDeep);
  cloudSeaUniforms.uFogColor.value.set(P.horizon);
  for (const m of puffMats) {
    m.color.set(P.puff).multiplyScalar(P.hdrBoost);
    m.opacity = P.puffOpacity;
  }

  hemiLight.color.set(P.hemiSky);
  hemiLight.groundColor.set(P.hemiGround);
  hemiLight.intensity = P.hemiI;
  keyLight.color.set(P.key);
  keyLight.intensity = P.keyI;
  keyLight.position.copy(P.sunDir).multiplyScalar(140);
  fillLight.intensity = night ? 0.25 : 0.45;
  scene.environmentIntensity = night ? 0.22 : 0.35;
  renderer.toneMappingExposure = P.exposure;

  lanternMat.emissiveIntensity = P.lanternI;
  lanternGlowMat.opacity = P.lanternGlow;
  mistMat.opacity = P.mist;
  waterfallMat.color.set(P.waterfall);
  birdBodyMat.color.set(night ? 0xa9bce0 : 0xf4f7fc);
  birdWingMat.color.set(night ? 0x6f85b0 : 0xd0dced);
  themeHaloBase = P.halo;
}

// Crisp high-DPI nameplate (1024x224)
function makeLabelTexture(world) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 224;
  const g = c.getContext("2d");
  const isProving = world.ring === 50;
  const accent = world.playable ? companyAccentHex(world.ai_company) : "#7a8699";

  g.shadowColor = "rgba(0,0,0,0.35)";
  g.shadowBlur = 18;
  g.shadowOffsetY = 6;
  g.fillStyle = world.playable ? "rgba(12, 18, 32, 0.86)" : "rgba(34, 38, 48, 0.82)";
  roundRect(g, 16, 12, 992, 196, 38);
  g.fill();
  g.shadowColor = "transparent";
  g.strokeStyle = world.disputed ? "#ff6b8b" : "rgba(255,255,255,0.16)";
  g.lineWidth = 3;
  g.stroke();

  g.fillStyle = accent;
  g.beginPath();
  g.arc(70, 70, 13, 0, Math.PI * 2);
  g.fill();

  const sz = fmtSize(world.initial_download_bytes || world.world_bytes || 0);
  const kicker = !world.playable
    ? `OFFLINE · ${sz}`
    : world.disputed
    ? `DISPUTED · PROVING RIM · ${sz}`
    : isProving
    ? `PROVING RIM · ${sz}`
    : world.is_curated
    ? `SPOTLIGHT · RING ${world.ring} · ${sz}`
    : `RING ${world.ring} · ${world.cardinal_label} · ${sz}`;
  g.fillStyle = "rgba(226, 232, 245, 0.72)";
  g.font = "700 30px system-ui, -apple-system, 'Segoe UI', sans-serif";
  g.fillText(kicker.split("").join(String.fromCharCode(8202)), 100, 81);

  g.fillStyle = "#ffffff";
  g.font = "800 64px system-ui, -apple-system, 'Segoe UI', sans-serif";
  const title = world.title.length > 24 ? world.title.slice(0, 23) + "..." : world.title;
  g.fillText(title, 52, 150);

  g.fillStyle = accent;
  g.font = "600 32px system-ui, -apple-system, 'Segoe UI', sans-serif";
  const prov = `${world.ai_company} · ${world.model_name}`;
  g.fillText(prov.length > 48 ? prov.slice(0, 47) + "..." : prov, 54, 192);

  return canvasTex(c);
}

function buildRingGuides() {
  // Ring torus lines intentionally removed in v3: they cut a hard line across the horizon.
  while (ringGroup.children.length) ringGroup.remove(ringGroup.children[0]);
}

let playBtnTexCache = null;
function getPlayButtonTexture() {
  if (playBtnTexCache) return playBtnTexCache;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 136;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 136);
  grad.addColorStop(0, "#ffd88a");
  grad.addColorStop(1, "#f0a845");
  g.fillStyle = grad;
  roundRect(g, 10, 10, 492, 116, 58);
  g.fill();
  g.strokeStyle = "rgba(255, 250, 235, 0.95)";
  g.lineWidth = 4;
  g.stroke();
  g.fillStyle = "#1a1408";
  g.font = "900 50px system-ui, -apple-system, 'Segoe UI', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("\u25B6  PLAY NOW", 256, 70);
  playBtnTexCache = canvasTex(c);
  return playBtnTexCache;
}

function createSkyIsland(world, index = 0) {
  const g = new THREE.Group();
  const baseY = world.ring === 1 ? 0.0 : world.ring === 2 ? 1.4 : 2.6;
  g.position.set(world.x, baseY, world.z);
  g.lookAt(0, baseY, 0); // local +Z faces the observatory
  const scale = world.ring === 1 ? 1.08 : world.ring === 2 ? 1.0 : 0.94;
  g.scale.setScalar(scale);

  const seed = index + 1 + (world.slug ? world.slug.length * 17 : 0);
  const R = 4.6;
  const rock = new THREE.Mesh(makeIslandGeometry(seed, R, 4.3, 7, !world.playable), islandMat);
  rock.receiveShadow = true;
  rock.castShadow = true;
  g.add(rock);
  decorateIsland(g, seed, R, world.playable && index % 3 === 0);

  const isProving = world.ring === 50;
  const coCol = companyAccentInt(world.ai_company);
  const metal = !world.playable ? offlineMetalMat : world.ring === 1 ? brassMat : steelMat;
  const topY = islandTopHeight(0, R);

  // Stone plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.42, 1.25), stoneMat);
  plinth.position.set(0, topY + 0.13, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);
  const step = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.2, 0.6), stoneDarkMat);
  step.position.set(0, topY, 0.9);
  step.receiveShadow = true;
  g.add(step);

  // Slim metal frame around a 16:9 screen
  const sw = 6.0;
  const sh = 3.38;
  const cy = topY + 0.34 + 0.14 + sh / 2;
  const back = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.1, sh + 0.1, 0.14), screenBackMat);
  back.position.set(0, cy, 0);
  back.castShadow = true;
  g.add(back);
  const bar = (w, h, x, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.26), metal);
    m.position.set(x, y, 0);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  const top = bar(sw + 0.36, 0.16, 0, cy + sh / 2 + 0.08);
  const bottom = bar(sw + 0.36, 0.16, 0, cy - sh / 2 - 0.08);
  bar(0.16, sh + 0.32, -sw / 2 - 0.1, cy);
  bar(0.16, sh + 0.32, sw / 2 + 0.1, cy);
  const crown = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.7, 0.08, 0.4), metal);
  crown.position.set(0, cy + sh / 2 + 0.2, 0);
  g.add(crown);

  // Screen (front at z +0.09, back at z -0.09; clear of the 0.14-deep backing panel faces at +/-0.07)
  const prevMat = new THREE.MeshBasicMaterial({
    color: world.playable ? 0xffffff : 0x7685a3,
    transparent: !world.playable,
    opacity: world.playable ? 1.0 : 0.55,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  if (world.playable) prevMat.color.setScalar(1.18);
  const entry = {
    world,
    group: g,
    accentMat: null,
    prevMat,
    staticTex: null,
    playBtnMesh: null,
    baseY,
    baseAccentOpacity: 1.0,
  };
  const heroShot = (world.screenshots && world.screenshots.find((s) => s.role === "hero")) || null;
  texLoader.load(heroShot ? heroShot.url : world.preview_endpoint, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    entry.staticTex = tex;
    if (prevMat.map !== previewVideoTex) {
      prevMat.map = tex;
      prevMat.needsUpdate = true;
    }
  });
  const prevPlane = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), prevMat);
  prevPlane.position.set(0, cy, 0.09);
  prevPlane.userData.world = world;
  g.add(prevPlane);
  const prevBack = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), prevMat);
  prevBack.position.set(0, cy, -0.09);
  prevBack.rotation.y = Math.PI;
  prevBack.userData.world = world;
  g.add(prevBack);

  // Portal colored halos and flanking lantern lights removed so screen displays stay crisp and unobstructed.

  // Nameplate
  const labelPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 1.225),
    new THREE.MeshBasicMaterial({ map: makeLabelTexture(world), transparent: true, side: THREE.DoubleSide, toneMapped: false })
  );
  labelPlane.position.set(0, cy + sh / 2 + 1.0, 0.05);
  labelPlane.userData.world = world;
  g.add(labelPlane);

  // 1-click PLAY NOW on the front step
  let playBtnMesh = null;
  if (world.playable) {
    playBtnMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.45, 0.65),
      new THREE.MeshBasicMaterial({ map: getPlayButtonTexture(), transparent: true, side: THREE.DoubleSide, toneMapped: false })
    );
    playBtnMesh.position.set(0, topY + 0.62, 1.3);
    playBtnMesh.rotation.x = -0.18;
    playBtnMesh.userData.world = world;
    playBtnMesh.userData.action = "play";
    g.add(playBtnMesh);
    clickableMeshes.push(playBtnMesh);
  }

  back.userData.world = world;
  top.userData.world = world;
  bottom.userData.world = world;
  rock.userData.world = world;
  plinth.userData.world = world;
  clickableMeshes.push(prevPlane, prevBack, back, top, bottom, labelPlane, rock, plinth);

  entry.playBtnMesh = playBtnMesh;
  islandGroup.add(g);
  islandEntries.push(entry);
}

// Per-frame scene effects: clouds, waterfalls, and 3D sky bird flocks; islands stay perfectly still
function updateSceneFx(dt, t) {
  skyUniforms.uTime.value = t;
  cloudSeaUniforms.uTime.value = t;
  puffGroup.rotation.y = t * 0.0018;
  waterfallTex.offset.y = (waterfallTex.offset.y + dt * 0.55) % 1;

  for (const b of skyBirds) {
    const a = b.phase + t * b.speed * b.dir;
    const x = Math.cos(a) * b.radius * b.ecc;
    const z = Math.sin(a) * b.radius;
    const y = b.yBase + Math.sin(a * 2.0 + b.flapPhase) * 0.9;
    const dx = -Math.sin(a) * b.radius * b.ecc * b.dir;
    const dz = Math.cos(a) * b.radius * b.dir;
    b.group.position.set(x, y, z);
    b.group.rotation.y = Math.atan2(dx, dz);
    b.group.rotation.z = -0.22 * b.dir;
    // Alternate graceful flaps with brief soaring glides
    const glide = Math.sin(t * 0.55 + b.flapPhase) > -0.35 ? 1.0 : 0.12;
    const flap = Math.sin(t * b.flapRate + b.flapPhase) * 0.58 * glide;
    b.wingL.rotation.z = flap;
    b.wingR.rotation.z = -flap;
  }

  syncActivePreviewVideo();
}
// ===== SCENE END =====

function populatePlaza(data) {
  plaza = data;
  while (islandGroup.children.length) islandGroup.remove(islandGroup.children[0]);
  clickableMeshes.length = 0;
  islandEntries.length = 0;

  buildRingGuides(data.rings || []);
  (data.worlds || []).forEach((w, idx) => {
    createSkyIsland(w, idx);
  });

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
    const online = data.worlds.filter((w) => w.playable);
    if (online.length > 0) {
      const pick = online[Math.floor(Math.random() * online.length)];
      selectedWorld = pick;
      const jitter = (Math.random() - 0.5) * 18;
      const deg = (pick.angle_deg + jitter + 360) % 360;
      state.yaw = state.targetYaw = (-deg * Math.PI) / 180;
    } else {
      state.yaw = state.targetYaw = Math.random() * Math.PI * 2;
    }
  }
}

function angleDegToYaw(angleDeg) {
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
  playSkyChime(587.33, 0.18, 0.035);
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
    ${
      w.preview_clip_url
        ? `<video class="inspect-img" id="ic-hero-img" src="${escapeHtml(w.preview_clip_url)}" poster="${escapeHtml(heroShot.url)}" autoplay loop muted playsinline title="Click to view full-res screenshot"></video>`
        : `<img class="inspect-img" id="ic-hero-img" src="${escapeHtml(heroShot.url)}" alt="${escapeHtml(heroShot.caption || w.title)}" title="Click to enlarge">`
    }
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
  if (portalLoader && portalLoaderText) {
    portalLoaderText.textContent = `Connecting to ${w.title} (${w.ai_company} ${w.model_name})...`;
    portalLoader.classList.remove("hidden");
    clearTimeout(loaderTimeout);
    loaderTimeout = setTimeout(() => portalLoader.classList.add("hidden"), 3200);
  }
  playSkyChime(783.99, 0.28, 0.045);
  portalFrame.onload = () => {
    if (portalLoader) portalLoader.classList.add("hidden");
  };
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

// AI Company filter chips in top-left HUD
const companyFilterBar = document.getElementById("company-filters");
if (companyFilterBar) {
  companyFilterBar.querySelectorAll(".filter-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      companyFilterBar.querySelectorAll(".filter-chip").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeCompanyFilter = btn.getAttribute("data-company") || "all";
      for (const item of islandEntries) {
        const match = activeCompanyFilter === "all" || item.world.ai_company === activeCompanyFilter;
        item.group.scale.setScalar(match ? (item.world.ring === 1 ? 1.08 : 1.0) : 0.72);
        item.baseAccentOpacity = match ? (item.world.playable ? 0.56 : 0.18) : 0.12;
      }
      if (activeCompanyFilter !== "all" && plaza) {
        const firstMatch = plaza.worlds.find((w) => w.ai_company === activeCompanyFilter && w.playable);
        if (firstMatch) focusWorld(firstMatch, true);
      }
    });
  });
}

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
    hoveredWorldSlug = hovered.slug;
    canvas.style.cursor = "pointer";
    if (hit.action === "play") {
      hoveredPlayMesh = hit.object;
      hoveredPlayMesh.scale.setScalar(1.1);
      hoverTip.innerHTML = `<strong>\u25B6 Dive Into ${escapeHtml(hovered.title)}</strong>Click to launch immediately`;
    } else {
      hoverTip.innerHTML = `<strong>${escapeHtml(hovered.title)}</strong>${fmtSize(hovered.initial_download_bytes || hovered.world_bytes || 0)} · ${escapeHtml(hovered.ai_company)} ${escapeHtml(hovered.model_name)} · Click to inspect · Double-click to dive in`;
    }
    hoverTip.style.left = Math.min(window.innerWidth - 260, e.clientX + 14) + "px";
    hoverTip.style.top = Math.max(66, e.clientY - 12) + "px";
    hoverTip.style.display = "block";
  } else {
    hoveredWorldSlug = null;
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

function snapRingIsland(ringStep) {
  if (!plaza || !plaza.worlds || plaza.worlds.length === 0) return;
  const rings = Array.from(new Set(plaza.worlds.map((w) => w.ring))).sort((a, b) => a - b);
  if (rings.length === 0) return;
  const curRing = selectedWorld ? selectedWorld.ring : rings[0];
  const curDeg = selectedWorld
    ? selectedWorld.angle_deg
    : (((-state.yaw * 180) / Math.PI) % 360 + 360) % 360;
  const rIdx = Math.max(0, rings.indexOf(curRing));
  const targetRing = rings[(rIdx + ringStep + rings.length) % rings.length];
  const candidates = plaza.worlds.filter((w) => w.ring === targetRing);
  if (candidates.length === 0) return;
  let best = candidates[0];
  let bestD = 999;
  for (const w of candidates) {
    const d = Math.abs(((w.angle_deg - curDeg + 540) % 360) - 180);
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  if (best) focusWorld(best, true);
}

// Keyboard: Arrow keys step selected island (Left/Right around ring, Up/Down between rings), A/D smooth turn, Q/E prev/next, Enter plays, Esc closes
window.addEventListener("keydown", (e) => {
  if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.code === "Escape") {
    if (portalOverlay.classList.contains("open")) closePortalOverlay();
    else inspectCard.classList.remove("open");
    return;
  }
  if (portalOverlay.classList.contains("open")) return;
  if (e.code === "KeyA") {
    state.turnAnim = null;
    state.velYaw = 0;
    state.keys.left = true;
  }
  if (e.code === "KeyD") {
    state.turnAnim = null;
    state.velYaw = 0;
    state.keys.right = true;
  }
  if (e.code === "ArrowLeft") {
    e.preventDefault();
    snapNeighborIsland(-1);
  }
  if (e.code === "ArrowRight") {
    e.preventDefault();
    snapNeighborIsland(1);
  }
  if (e.code === "ArrowUp") {
    e.preventDefault();
    snapRingIsland(1);
  }
  if (e.code === "ArrowDown") {
    e.preventDefault();
    snapRingIsland(-1);
  }
  if (e.code === "Enter" && selectedWorld && selectedWorld.playable && !e.repeat) {
    e.preventDefault();
    openPortalOverlay(selectedWorld);
  }
  if (e.code === "KeyQ" && !e.repeat) snapNeighborIsland(-1);
  if (e.code === "KeyE" && !e.repeat) snapNeighborIsland(1);
});

window.addEventListener("keyup", (e) => {
  if (e.code === "KeyA") state.keys.left = false;
  if (e.code === "KeyD") state.keys.right = false;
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
  radarCtx.fillStyle = isLightMode() ? "rgba(232,242,255,0.9)" : "rgba(10,18,36,0.92)";
  radarCtx.fillRect(0, 0, W, H);

  for (const r of plaza.rings) {
    radarCtx.strokeStyle =
      r.ring === 1
        ? "rgba(224,186,112,0.58)"
        : r.ring === 99
        ? "rgba(122,136,168,0.35)"
        : "rgba(142,174,212,0.3)";
    radarCtx.lineWidth = r.ring === 1 ? 1.5 : 1;
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, r.radius * sc, 0, Math.PI * 2);
    radarCtx.stroke();
  }

  const headingRad = -state.yaw - Math.PI / 2;
  const halfFov = ((camera.fov * Math.PI) / 180) * 0.55;
  radarCtx.fillStyle = isLightMode() ? "rgba(11,126,168,0.16)" : "rgba(142,188,236,0.18)";
  radarCtx.beginPath();
  radarCtx.moveTo(cx, cy);
  radarCtx.arc(cx, cy, W * 0.44, headingRad - halfFov, headingRad + halfFov);
  radarCtx.closePath();
  radarCtx.fill();

  radarCtx.fillStyle = isLightMode() ? "#33476e" : "#9eb0d6";
  radarCtx.font = "700 10px system-ui";
  radarCtx.textAlign = "center";
  radarCtx.fillText("N", cx, 12);
  radarCtx.fillText("S", cx, H - 4);
  radarCtx.fillText("E", W - 8, cy + 3);
  radarCtx.fillText("W", 9, cy + 3);

  const degNow = Math.round((((-state.yaw * 180) / Math.PI) % 360 + 360) % 360);
  const dirs16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  if (radarHeadingEl) {
    radarHeadingEl.textContent = `${String(degNow).padStart(3, "0")}\u00B0 ${dirs16[Math.round(degNow / 22.5) % 16]}`;
  }
  document.querySelectorAll("[data-dir-deg]").forEach((btn) => {
    const d = Number(btn.getAttribute("data-dir-deg"));
    const diff = Math.abs((((degNow - d + 540) % 360) - 180));
    btn.classList.toggle("active", diff < 28);
  });

  for (const w of plaza.worlds) {
    const px = cx + w.x * sc;
    const py = cy + w.z * sc;
    const isSel = selectedWorld && selectedWorld.slug === w.slug;
    const match = activeCompanyFilter === "all" || w.ai_company === activeCompanyFilter;
    radarCtx.globalAlpha = match ? 1.0 : 0.25;
    radarCtx.fillStyle =
      w.status !== "online"
        ? w.status === "fading"
          ? "#ffb85c"
          : "#64748b"
        : w.disputed
        ? "#ff6b8b"
        : companyAccentHex(w.ai_company);
    radarCtx.beginPath();
    radarCtx.arc(px, py, isSel ? 5.8 : 4.1, 0, Math.PI * 2);
    radarCtx.fill();
    if (isSel) {
      radarCtx.strokeStyle = isLightMode() ? "#0f1c38" : "#ffffff";
      radarCtx.lineWidth = 1.6;
      radarCtx.stroke();
    }
  }
  radarCtx.globalAlpha = 1.0;
  radarCtx.fillStyle = isLightMode() ? "#0f1c38" : "#ffffff";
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
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);
  bloomPass.resolution.set(w, h);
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

// Animation loop (rock-steady islands, gentle atmospheric cloud drift only)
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

  // Smooth cinematic arrival glide into the Central Observatory on load
  if (arrivalElapsed < 1.2) {
    arrivalElapsed += dt;
    const ap = easeInOutCubic(clamp(arrivalElapsed / 1.2, 0, 1));
    camera.position.y = 5.4 + (2.55 - 5.4) * ap;
  }

  skyUniforms.uTime.value = t;
  updateSceneFx(dt, t);

  composer.render();
  drawRadar();
}
animate();

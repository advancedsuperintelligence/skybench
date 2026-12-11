import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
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
  return "#f3cd74";
}

function companyAccentInt(company) {
  const c = String(company || "").toLowerCase();
  if (c.includes("anthropic")) return 0xff9c6e;
  if (c.includes("openai")) return 0x4ef2a6;
  if (c.includes("google")) return 0x74b8ff;
  return 0xf3cd74;
}

// Camera sits on Central Sky Observatory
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
  pitch: -0.02,
  targetPitch: -0.02,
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

// ===== SCENE START: TITAN PROTOCOL GOLDEN-HOUR COASTAL SHIPYARD =====

// Native MSAA + ACESFilmicToneMapping (no flickering EffectComposer)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
const fog = new THREE.Fog(0xd8a978, 95, 430);
scene.fog = fog;

const camera = new THREE.PerspectiveCamera(54, 1, 0.2, 1200);
camera.position.set(0, 5.2, 0);
let arrivalElapsed = 0;

// Clean metallic PBR environment for Titan titanium, cranes, and armored island frames
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = new RoomEnvironment();
scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
scene.environmentIntensity = 0.55;
roomEnv.dispose();
pmrem.dispose();

// ---------- Theme Palettes: Golden-Hour Sunset (dark) & Coastal Daylight (light) ----------
const SUNSET = {
  zenith: 0x3b5374,
  midSky: 0x9b867d,
  horizon: 0xf4bc7a,
  band: 0xffe2a2,
  sunColor: 0xfff0c4,
  sunDir: new THREE.Vector3(0.62, 0.21, -0.76).normalize(),
  fogColor: 0xd9ad82,
  fogNear: 95,
  fogFar: 430,
  hemiSky: 0xffddb0,
  hemiGround: 0x3b485a,
  hemiI: 1.05,
  key: 0xffce86,
  keyI: 2.85,
  fill: 0x7ba4d0,
  fillI: 0.65,
  rim: 0xffb85c,
  rimI: 1.85,
  envI: 0.58,
  exposure: 1.04,
  waterDeep: 0x1b303f,
  waterShallow: 0x334d5b,
  waterReflect: 0xf6c382,
  cloudColor: 0xf6d5b2,
  cloudOpacity: 0.72,
  mistColor: 0xf2dac0,
  mistOpacity: 0.28,
  waterfallColor: 0xf5ece2,
  lampGlow: 0.85,
};

const DAYLIGHT = {
  zenith: 0x2666c4,
  midSky: 0x80b6e8,
  horizon: 0xdcecf8,
  band: 0xf5faff,
  sunColor: 0xfff6dc,
  sunDir: new THREE.Vector3(0.52, 0.48, -0.71).normalize(),
  fogColor: 0xcfe2f2,
  fogNear: 115,
  fogFar: 460,
  hemiSky: 0xd8ecff,
  hemiGround: 0x7a8fa6,
  hemiI: 1.2,
  key: 0xfff2d8,
  keyI: 2.75,
  fill: 0x9ec5ef,
  fillI: 0.55,
  rim: 0xffe9bf,
  rimI: 0.9,
  envI: 0.48,
  exposure: 0.98,
  waterDeep: 0x154d75,
  waterShallow: 0x2a7aa3,
  waterReflect: 0xcbe5f8,
  cloudColor: 0xffffff,
  cloudOpacity: 0.88,
  mistColor: 0xffffff,
  mistOpacity: 0.34,
  waterfallColor: 0xeaf6ff,
  lampGlow: 0.15,
};

// ---------- Lights ----------
const hemiLight = new THREE.HemisphereLight(SUNSET.hemiSky, SUNSET.hemiGround, SUNSET.hemiI);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(SUNSET.key, SUNSET.keyI);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 20;
keyLight.shadow.camera.far = 280;
keyLight.shadow.camera.left = -90;
keyLight.shadow.camera.right = 90;
keyLight.shadow.camera.top = 90;
keyLight.shadow.camera.bottom = -90;
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.04;
scene.add(keyLight);
scene.add(keyLight.target);

const fillLight = new THREE.DirectionalLight(SUNSET.fill, SUNSET.fillI);
fillLight.position.set(-70, 28, 60);
scene.add(fillLight);

// Warm golden rim light illuminating the Colossus Titan's titanium shoulders and chest
const titanRimLight = new THREE.DirectionalLight(SUNSET.rim, SUNSET.rimI);
titanRimLight.position.set(125, 42, -145);
scene.add(titanRimLight);

// ---------- Deterministic Helpers & Procedural Textures ----------
function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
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

function chamferRect(ctx, x, y, w, h, c) {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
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
  gr.addColorStop(0.32, "rgba(255,244,210,0.52)");
  gr.addColorStop(0.7, "rgba(255,205,130,0.14)");
  gr.addColorStop(1, "rgba(255,180,90,0)");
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
  for (let i = 0; i < 28; i++) {
    const t = i / 27;
    const x = 86 + rnd() * 340;
    const baseY = 172 - Math.sin(((x - 86) / 340) * Math.PI) * (58 + rnd() * 34);
    const y = baseY + rnd() * 28;
    const r = 34 + rnd() * 54 * (1 - t * 0.28);
    const gr = g.createRadialGradient(x, y - r * 0.22, r * 0.1, x, y, r);
    gr.addColorStop(0, "rgba(255,252,245,0.92)");
    gr.addColorStop(0.55, "rgba(255,235,212,0.48)");
    gr.addColorStop(1, "rgba(255,220,185,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = "source-atop";
  const sh = g.createLinearGradient(0, 80, 0, 235);
  sh.addColorStop(0, "rgba(255,245,225,0)");
  sh.addColorStop(1, "rgba(92,98,122,0.52)");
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
  g.fillStyle = "rgba(240,248,255,0.34)";
  g.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 78; i++) {
    const x = rnd() * 64;
    const y = rnd() * 256;
    const h = 22 + rnd() * 76;
    g.fillStyle = `rgba(255,255,255,${0.32 + rnd() * 0.54})`;
    g.fillRect(x, y, 1 + rnd() * 2.4, h);
    g.fillRect(x, y - 256, 1 + rnd() * 2.4, h);
  }
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeThrusterFlameTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, "rgba(255,255,242,1.0)");
  grad.addColorStop(0.22, "rgba(255,220,130,0.92)");
  grad.addColorStop(0.58, "rgba(255,136,42,0.56)");
  grad.addColorStop(0.86, "rgba(220,76,18,0.16)");
  grad.addColorStop(1.0, "rgba(180,48,10,0.0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 256);
  return canvasTex(c);
}

const softGlowTex = makeSoftGlowTexture();
const puffTextures = [makeCloudPuffTexture(11), makeCloudPuffTexture(29), makeCloudPuffTexture(53)];
const waterfallTex = makeWaterfallTexture();
const thrusterFlameTex = makeThrusterFlameTexture();

// ---------- GLB Material Sanitizer ----------
// Blender's glTF exporter can set emissiveIntensity=1 on non-emissive metals.
// Zero out emissiveIntensity unless material name contains emissive/glow/core or emissive RGB sum > 0.05.
function sanitizeGltfMaterials(root, castShadow = true, receiveShadow = true) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = castShadow;
    obj.receiveShadow = receiveShadow;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      const name = String(mat.name || "").toLowerCase();
      const em = mat.emissive;
      const emSum = em ? em.r + em.g + em.b : 0;
      const keepEmissive = /emissive|glow|core/.test(name) || emSum > 0.05;
      if (!keepEmissive) {
        if ("emissiveIntensity" in mat) mat.emissiveIntensity = 0;
        if (em) em.setRGB(0, 0, 0);
      }
    }
  });
}

// ---------- Golden-Hour Sunset / Coastal Daylight Sky Dome ----------
const skyUniforms = {
  uZenith: { value: new THREE.Color(SUNSET.zenith) },
  uMidSky: { value: new THREE.Color(SUNSET.midSky) },
  uHorizon: { value: new THREE.Color(SUNSET.horizon) },
  uBand: { value: new THREE.Color(SUNSET.band) },
  uSunColor: { value: new THREE.Color(SUNSET.sunColor) },
  uSunDir: { value: SUNSET.sunDir.clone() },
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
    uniform vec3 uZenith, uMidSky, uHorizon, uBand, uSunColor, uSunDir;
    uniform float uTime;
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
      vec3 col = mix(uHorizon, uMidSky, smoothstep(0.0, 0.28, hp));
      col = mix(col, uZenith, pow(smoothstep(0.18, 0.95, hp), 0.72));
      col = mix(col, uBand, exp(-abs(h - 0.01) * 14.0) * 0.58);
      if (h < 0.0) {
        col = mix(uHorizon, uZenith * 0.45, smoothstep(0.0, -0.35, h));
      }

      // Soft painted sunset cloud strata in the upper sky
      if (h > 0.02) {
        vec2 uv = d.xz / (h + 0.22);
        float c1 = vnoise(uv * vec2(0.9, 2.2) + vec2(uTime * 0.003, 0.0));
        float c2 = vnoise(uv * vec2(2.1, 4.8) - vec2(uTime * 0.004, uTime * 0.001));
        float c = c1 * 0.62 + c2 * 0.38;
        float mask = smoothstep(0.52, 0.82, c) * smoothstep(0.02, 0.16, h) * smoothstep(0.85, 0.32, h);
        float sunLit = pow(max(dot(d, normalize(uSunDir)), 0.0), 2.5);
        vec3 cloudCol = mix(uMidSky * 1.15, uSunColor * 1.12, 0.42 + 0.58 * sunLit);
        col = mix(col, cloudCol, mask * 0.34);
      }

      float sd = max(dot(d, normalize(uSunDir)), 0.0);
      col += uSunColor * (pow(sd, 5.0) * 0.28 + pow(sd, 36.0) * 0.55);
      float disc = smoothstep(0.9991, 0.99955, sd);
      col = mix(col, uSunColor * 2.4, disc);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});

const skyDome = new THREE.Mesh(new THREE.SphereGeometry(950, 48, 28), skyMat);
skyDome.renderOrder = -10;
skyDome.frustumCulled = false;
scene.add(skyDome);

// ---------- Sparkling Animated Sunset Ocean Water (Y = -22) ----------
const WATER_Y = -22.0;
const waterUniforms = {
  uTime: { value: 0 },
  uSunDir: { value: SUNSET.sunDir.clone() },
  uSunColor: { value: new THREE.Color(SUNSET.sunColor) },
  uDeep: { value: new THREE.Color(SUNSET.waterDeep) },
  uShallow: { value: new THREE.Color(SUNSET.waterShallow) },
  uReflect: { value: new THREE.Color(SUNSET.waterReflect) },
  uFogColor: { value: new THREE.Color(SUNSET.fogColor) },
};

const waterMat = new THREE.ShaderMaterial({
  uniforms: waterUniforms,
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
    uniform vec3 uSunDir, uSunColor, uDeep, uShallow, uReflect, uFogColor;
    varying vec3 vWorld;

    float wave(vec2 p, vec2 dir, float freq, float speed) {
      return sin(dot(p, dir) * freq + uTime * speed);
    }

    void main() {
      vec2 p = vWorld.xz;
      float dist = length(vWorld.xz - cameraPosition.xz);
      float detailFade = 1.0 - smoothstep(70.0, 320.0, dist);

      // Multi-directional harbor swell & golden ripples
      float h1 = wave(p, vec2(0.82, 0.57), 0.24, 1.35);
      float h2 = wave(p, vec2(-0.46, 0.88), 0.37, 1.75);
      float h3 = wave(p, vec2(0.95, -0.31), 0.72, 2.2) * detailFade;
      float h4 = wave(p, vec2(-0.74, -0.67), 1.18, 2.8) * detailFade;

      vec3 n = normalize(vec3(
        (h1 * 0.055 + h3 * 0.045 - h4 * 0.03),
        1.0,
        (h2 * 0.055 - h3 * 0.03 + h4 * 0.04)
      ));

      vec3 V = normalize(cameraPosition - vWorld);
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);

      float fresnel = pow(1.0 - max(dot(n, V), 0.0), 3.4);
      vec3 baseCol = mix(uDeep, uShallow, clamp(0.35 + 0.35 * (h1 * 0.5 + 0.5), 0.0, 1.0));
      vec3 col = mix(baseCol, uReflect, clamp(fresnel * 0.82 + 0.14, 0.0, 0.92));

      // Shimmering golden sunset specular trail
      float specBroad = pow(max(dot(n, H), 0.0), 28.0) * 0.55;
      float specTight = pow(max(dot(n, H), 0.0), 190.0) * 1.95;
      col += uSunColor * (specBroad + specTight);

      // Distance atmospheric haze blend
      col = mix(col, uFogColor, smoothstep(105.0, 440.0, dist));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});

const oceanMesh = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400, 1, 1), waterMat);
oceanMesh.rotation.x = -Math.PI / 2;
oceanMesh.position.y = WATER_Y;
oceanMesh.receiveShadow = true;
oceanMesh.frustumCulled = false;
scene.add(oceanMesh);

// ---------- Soft Volumetric Golden-Hour Clouds ----------
const puffMats = puffTextures.map(
  (t) =>
    new THREE.SpriteMaterial({
      map: t,
      color: SUNSET.cloudColor,
      transparent: true,
      opacity: SUNSET.cloudOpacity,
      depthWrite: false,
      fog: true,
    })
);
const puffGroup = new THREE.Group();
{
  const rnd = seededRand(4242);
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2 + (rnd() - 0.5) * 0.18;
    const rad = 140 + rnd() * 220;
    const y = 26 + rnd() * 58;
    const w = 44 + rnd() * 68;
    const sp = new THREE.Sprite(puffMats[i % puffMats.length]);
    sp.scale.set(w, w * 0.46, 1);
    sp.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
    puffGroup.add(sp);
  }
}
scene.add(puffGroup);

// ---------- Golden-Hour Coastal Shipyard World Below (Piers, Cranes, Containers, Lighthouse, Ships, Bridge, Skyline) ----------
const shipyardGroup = new THREE.Group();
const harborLampGlowMat = new THREE.SpriteMaterial({
  map: softGlowTex,
  color: 0xffc46b,
  transparent: true,
  opacity: SUNSET.lampGlow,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const lighthouseBeaconMat = new THREE.SpriteMaterial({
  map: softGlowTex,
  color: 0xffe49c,
  transparent: true,
  opacity: 0.95,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const cargoShips = [];

{
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x625d58, roughness: 0.92, metalness: 0.04 });
  const concreteCapMat = new THREE.MeshStandardMaterial({ color: 0x7a736b, roughness: 0.88, metalness: 0.05 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.56, metalness: 0.72 });
  const craneSteelMat = new THREE.MeshStandardMaterial({ color: 0x5c574f, roughness: 0.62, metalness: 0.62 });
  const craneAccentMat = new THREE.MeshStandardMaterial({ color: 0xb68b4c, roughness: 0.52, metalness: 0.58 });
  const seawallDarkMat = new THREE.MeshStandardMaterial({ color: 0x3f4346, roughness: 0.95, metalness: 0.05 });
  const bridgeSteelMat = new THREE.MeshStandardMaterial({ color: 0x7b6b5d, roughness: 0.68, metalness: 0.45 });
  const skylineMat = new THREE.MeshStandardMaterial({ color: 0x484d58, roughness: 0.85, metalness: 0.18 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xebe6dd, roughness: 0.78, metalness: 0.04 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xb8382c, roughness: 0.72, metalness: 0.12 });
  const containerColors = [0x9e342b, 0x2c5678, 0xc26c2d, 0x2f5e4e, 0x7c4632, 0x3c4b5c];
  const containerMats = containerColors.map(
    (col) => new THREE.MeshStandardMaterial({ color: col, roughness: 0.78, metalness: 0.25 })
  );

  const PIER_Y = WATER_Y + 0.5; // -21.5

  function addPier(x, z, w, d, rotY = 0) {
    const pg = new THREE.Group();
    pg.position.set(x, PIER_Y, z);
    pg.rotation.y = rotY;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, d), seawallDarkMat);
    base.position.y = -0.7;
    base.receiveShadow = true;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.5, d + 0.4), concreteMat);
    deck.position.y = 0.55;
    deck.receiveShadow = true;
    const curb = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.22, d + 0.6), concreteCapMat);
    curb.position.y = 0.82;
    pg.add(base, deck, curb);
    shipyardGroup.add(pg);
  }

  // Dry-dock basin piers surrounding the Colossus Titan (X=52, Z=-95) + foreground harbor wharfs
  addPier(52, -95, 42, 46, 0); // Titan dry-dock foundation apron
  addPier(88, -82, 30, 88, 0); // East container wharf
  addPier(18, -112, 26, 62, 0); // North-west dry-dock mole
  addPier(-28, -58, 34, 24, 0.16); // Foreground-left harbor pier (under Ring 1)
  addPier(34, -42, 42, 24, -0.14); // Foreground-right wharf
  addPier(-68, -95, 16, 16, 0.35); // Lighthouse breakwater jetty
  addPier(-88, -18, 28, 72, 0.08); // West outer seawall pier
  addPier(64, 48, 46, 26, 0.22); // South-east cargo pier
  addPier(-42, 68, 40, 22, -0.25); // South-west pier

  // Elevated steel pedestrian truss bridge linking foreground-left and foreground-right piers
  function addTrussBridge(x1, z1, x2, z2, y) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const bg = new THREE.Group();
    bg.position.set((x1 + x2) * 0.5, y, (z1 + z2) * 0.5);
    bg.rotation.y = Math.atan2(dx, dz);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, len), darkSteelMat);
    bg.add(floor);
    for (const sx of [-1.25, 1.25]) {
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, len), darkSteelMat);
      topRail.position.set(sx, 1.75, 0);
      bg.add(topRail);
      const segs = Math.max(4, Math.floor(len / 3.4));
      for (let i = 0; i <= segs; i++) {
        const z = -len * 0.5 + (i / segs) * len;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.8, 0.14), darkSteelMat);
        post.position.set(sx, 0.9, z);
        bg.add(post);
      }
    }
    shipyardGroup.add(bg);
  }
  addTrussBridge(-12, -55, 15, -45, PIER_Y + 1.5);
  addTrussBridge(52, -48, 74, -64, PIER_Y + 1.6);

  // Stacked shipping containers along the wharfs
  const rnd = seededRand(9091);
  const containerGeo = new THREE.BoxGeometry(2.4, 2.2, 6.2);
  function addContainerStack(cx, cz, rows, cols, maxH, rotY = 0) {
    const cg = new THREE.Group();
    cg.position.set(cx, PIER_Y + 0.95, cz);
    cg.rotation.y = rotY;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const h = 1 + Math.floor(rnd() * maxH);
        for (let k = 0; k < h; k++) {
          const m = new THREE.Mesh(containerGeo, containerMats[Math.floor(rnd() * containerMats.length)]);
          m.position.set((c - (cols - 1) * 0.5) * 2.7, k * 2.25 + 1.1, (r - (rows - 1) * 0.5) * 6.8);
          m.castShadow = true;
          m.receiveShadow = true;
          cg.add(m);
        }
      }
    }
    shipyardGroup.add(cg);
  }
  addContainerStack(84, -62, 3, 3, 3, 0);
  addContainerStack(84, -96, 3, 2, 3, 0);
  addContainerStack(42, -40, 2, 3, 2, -0.14);
  addContainerStack(-30, -58, 2, 2, 2, 0.16);
  addContainerStack(64, 48, 2, 4, 3, 0.22);
  addContainerStack(-86, -24, 3, 2, 3, 0.08);

  // Tall dockside lattice gantry cranes
  function addGantryCrane(x, z, rotY, scale = 1.0) {
    const cr = new THREE.Group();
    cr.position.set(x, PIER_Y + 0.9, z);
    cr.rotation.y = rotY;
    cr.scale.setScalar(scale);

    // 4 A-frame gantry legs
    const legGeo = new THREE.BoxGeometry(0.45, 11.5, 0.45);
    for (const sx of [-2.4, 2.4]) {
      for (const sz of [-2.4, 2.4]) {
        const leg = new THREE.Mesh(legGeo, craneSteelMat);
        leg.position.set(sx * 0.85, 5.4, sz * 0.85);
        leg.rotation.z = sx > 0 ? 0.13 : -0.13;
        leg.rotation.x = sz > 0 ? -0.13 : 0.13;
        cr.add(leg);
      }
    }
    // Portal crossbeam & machinery house
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.1, 4.4), darkSteelMat);
    deck.position.y = 10.8;
    cr.add(deck);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 3.2), craneAccentMat);
    cab.position.set(0, 12.4, -0.4);
    cr.add(cab);
    // Lattice tower mast
    const mast = new THREE.Mesh(new THREE.BoxGeometry(1.4, 8.5, 1.4), craneSteelMat);
    mast.position.set(0, 16.5, 0);
    cr.add(mast);
    // Angled lattice jib boom
    const boom = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 22.0), craneSteelMat);
    boom.position.set(0, 21.8, 7.6);
    boom.rotation.x = -0.44;
    cr.add(boom);
    // Counterweight arm
    const counter = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.6, 6.2), darkSteelMat);
    counter.position.set(0, 14.5, -4.4);
    cr.add(counter);
    // Hanging cable & hook
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 11.0, 6), darkSteelMat);
    cable.position.set(0, 20.5, 16.6);
    cr.add(cable);
    shipyardGroup.add(cr);
  }

  addGantryCrane(76, -50, -0.85, 1.15);
  addGantryCrane(78, -78, -1.35, 1.3);
  addGantryCrane(26, -98, 0.85, 1.2);
  addGantryCrane(30, -36, -0.5, 0.95);
  addGantryCrane(-80, -34, 1.15, 1.1);
  addGantryCrane(56, 46, 2.4, 1.05);

  // Harbor lamp posts with warm golden glow sprites
  const lampPostGeo = new THREE.CylinderGeometry(0.08, 0.12, 4.6, 6);
  const lampSpots = [
    [-20, -52], [-34, -62], [24, -38], [46, -44],
    [76, -64], [76, -92], [36, -80], [66, -80],
  ];
  for (const [lx, lz] of lampSpots) {
    const post = new THREE.Mesh(lampPostGeo, darkSteelMat);
    post.position.set(lx, PIER_Y + 3.2, lz);
    shipyardGroup.add(post);
    const glow = new THREE.Sprite(harborLampGlowMat);
    glow.position.set(lx, PIER_Y + 5.6, lz);
    glow.scale.set(3.8, 3.8, 1);
    shipyardGroup.add(glow);
  }

  // Red-and-white striped Harbor Lighthouse on the left breakwater jetty (-68, -95)
  {
    const lh = new THREE.Group();
    lh.position.set(-68, PIER_Y + 0.9, -95);
    const bands = 6;
    const bandH = 2.6;
    for (let i = 0; i < bands; i++) {
      const rBot = 2.2 - i * 0.18;
      const rTop = 2.2 - (i + 1) * 0.18;
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(rTop, rBot, bandH, 16),
        i % 2 === 0 ? whiteMat : redMat
      );
      seg.position.y = i * bandH + bandH * 0.5;
      lh.add(seg);
    }
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.4, 0.6, 16), darkSteelMat);
    gallery.position.y = bands * bandH + 0.3;
    lh.add(gallery);
    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 1.05, 2.0, 14),
      new THREE.MeshBasicMaterial({ color: 0xfff0c2, toneMapped: false })
    );
    lantern.position.y = bands * bandH + 1.5;
    lh.add(lantern);
    const dome = new THREE.Mesh(new THREE.ConeGeometry(1.3, 1.5, 14), redMat);
    dome.position.y = bands * bandH + 3.1;
    lh.add(dome);
    const beacon = new THREE.Sprite(lighthouseBeaconMat);
    beacon.position.y = bands * bandH + 1.6;
    beacon.scale.set(11, 11, 1);
    lh.add(beacon);
    shipyardGroup.add(lh);
  }

  // Distant Cargo Ships gliding across the harbor channel
  function addCargoShip(x, z, rotY, speed, scale = 1.0) {
    const sg = new THREE.Group();
    sg.position.set(x, WATER_Y + 0.4, z);
    sg.rotation.y = rotY;
    sg.scale.setScalar(scale);
    const hull = new THREE.Mesh(new THREE.BoxGeometry(5.8, 3.2, 24.0), new THREE.MeshStandardMaterial({ color: 0x3b2c2a, roughness: 0.85 }));
    hull.position.y = 1.2;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.5, 22.8), darkSteelMat);
    deck.position.y = 2.9;
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(4.6, 5.2, 4.4), whiteMat);
    bridge.position.set(0, 5.6, -7.2);
    sg.add(hull, deck, bridge);
    for (let i = 0; i < 4; i++) {
      const stack = new THREE.Mesh(
        new THREE.BoxGeometry(4.4, 2.4 + (i % 2) * 1.2, 3.8),
        containerMats[(i + 1) % containerMats.length]
      );
      stack.position.set(0, 4.2, -1.0 + i * 4.2);
      sg.add(stack);
    }
    shipyardGroup.add(sg);
    cargoShips.push({ group: sg, baseX: x, baseZ: z, rotY, speed, phase: rnd() * 6.28 });
  }
  addCargoShip(-46, -138, 1.38, 0.45, 1.15);
  addCargoShip(128, -148, -1.65, 0.35, 1.25);
  addCargoShip(-122, -62, 0.42, 0.3, 1.0);
  addCargoShip(22, 138, 1.8, 0.4, 1.1);

  // Far-Horizon Golden-Lit Suspension Bridge (East-Northeast horizon behind the dry dock)
  {
    const br = new THREE.Group();
    br.position.set(175, WATER_Y, -165);
    br.rotation.y = -0.62;
    const deckLen = 260;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 2.2, 8.0), bridgeSteelMat);
    deck.position.y = 18;
    br.add(deck);
    for (const tx of [-58, 58]) {
      for (const tz of [-4.2, 4.2]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(3.2, 54, 3.2), bridgeSteelMat);
        col.position.set(tx, 27, tz);
        br.add(col);
      }
      for (const cy of [18, 36, 51]) {
        const cross = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.4, 10.6), bridgeSteelMat);
        cross.position.set(tx, cy, 0);
        br.add(cross);
      }
    }
    // Catenary cable curves
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const x = -58 + u * 116;
      const sag = Math.pow(u * 2 - 1, 2);
      pts.push(new THREE.Vector3(x, 21 + sag * 31, 0));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const cableGeo = new THREE.TubeGeometry(curve, 24, 0.45, 6, false);
    for (const tz of [-4.0, 4.0]) {
      const cMesh = new THREE.Mesh(cableGeo, bridgeSteelMat);
      cMesh.position.z = tz;
      br.add(cMesh);
    }
    shipyardGroup.add(br);
  }

  // Distant Coastal City Skyline Silhouette along the far horizon
  {
    const skyRnd = seededRand(5150);
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const bCount = 72;
    const cityInst = new THREE.InstancedMesh(bGeo, skylineMat, bCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < bCount; i++) {
      const ang = -1.25 + (i / bCount) * 2.5; // sweeping northern/eastern/western coast
      const rad = 255 + skyRnd() * 65;
      const w = 6 + skyRnd() * 14;
      const d = 6 + skyRnd() * 14;
      const h = 10 + Math.pow(skyRnd(), 1.8) * 44;
      dummy.position.set(Math.sin(ang) * rad, WATER_Y + h * 0.5 - 1, -Math.cos(ang) * rad);
      dummy.scale.set(w, h, d);
      dummy.rotation.y = skyRnd() * Math.PI;
      dummy.updateMatrix();
      cityInst.setMatrixAt(i, dummy.matrix);
    }
    cityInst.instanceMatrix.needsUpdate = true;
    shipyardGroup.add(cityInst);
  }
}
scene.add(shipyardGroup);

// ---------- Central Observatory Platform (Titan Protocol Obsidian & Gold Deck) ----------
function makeCompassRoseTexture() {
  const size = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const cx = size / 2;
  const gr = g.createRadialGradient(cx, cx, 40, cx, cx, 512);
  gr.addColorStop(0, "#1d222b");
  gr.addColorStop(0.76, "#141820");
  gr.addColorStop(1, "#0d1016");
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  for (const r of [120, 250, 380, 470]) {
    g.strokeStyle = "rgba(226, 182, 90, 0.72)";
    g.lineWidth = r === 470 ? 10 : 4;
    g.beginPath();
    g.arc(cx, cx, r, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 9 === 0;
    g.strokeStyle = major ? "rgba(242, 200, 108, 0.92)" : "rgba(182, 152, 92, 0.4)";
    g.lineWidth = major ? 5 : 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * (major ? 400 : 425), cx + Math.sin(a) * (major ? 400 : 425));
    g.lineTo(cx + Math.cos(a) * 455, cx + Math.sin(a) * 455);
    g.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const len = i % 2 === 0 ? 360 : 240;
    g.fillStyle = i % 2 === 0 ? "rgba(226, 182, 90, 0.85)" : "rgba(140, 122, 86, 0.45)";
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

const brassMat = new THREE.MeshStandardMaterial({ color: 0xd8ae58, roughness: 0.32, metalness: 0.88 });
const obsidianSteelMat = new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.48, metalness: 0.76 });
const darkRockMat = new THREE.MeshStandardMaterial({ color: 0x4e463e, roughness: 0.92, metalness: 0.04, flatShading: true });
const offlineMetalMat = new THREE.MeshStandardMaterial({ color: 0x626b7a, roughness: 0.62, metalness: 0.48 });

const obsGroup = new THREE.Group();
{
  const deck = new THREE.Mesh(
    new THREE.CylinderGeometry(5.0, 5.2, 0.45, 48),
    new THREE.MeshStandardMaterial({ map: makeCompassRoseTexture(), roughness: 0.55, metalness: 0.32 })
  );
  deck.position.y = -1.55;
  deck.receiveShadow = true;
  obsGroup.add(deck);
  const under = new THREE.Mesh(new THREE.ConeGeometry(4.9, 4.2, 10), darkRockMat);
  under.rotation.x = Math.PI;
  under.position.y = -3.8;
  obsGroup.add(under);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(5.08, 0.08, 10, 72), brassMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -1.32;
  obsGroup.add(rim);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.65, 8), obsidianSteelMat);
    post.position.set(Math.cos(a) * 4.85, -1.02, Math.sin(a) * 4.85);
    obsGroup.add(post);
  }
  const rail = new THREE.Mesh(new THREE.TorusGeometry(4.85, 0.045, 8, 96), brassMat);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = -0.7;
  obsGroup.add(rail);
}
scene.add(obsGroup);

// ---------- Shared Live Colossus Titan (Towering 360m Titan in Dry Dock at X=52, Y=-22, Z=-95) ----------
const TITAN_URL = "https://colossus.advancedsuperintelligence.workers.dev/models/colossus_titan.glb";
const TITAN_TARGET_HEIGHT = 68.0;
const titanAnchor = new THREE.Group();
titanAnchor.position.set(50, WATER_Y, -112);
titanAnchor.rotation.y = Math.atan2(-50, 112) - 0.16;
scene.add(titanAnchor);

// Warm emerald-gold chest core aura for the Colossus Titan
const titanCoreGlow = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: softGlowTex,
    color: 0xc8ff88,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
);
titanCoreGlow.position.set(0, TITAN_TARGET_HEIGHT * 0.63, 7.5);
titanCoreGlow.scale.set(22, 22, 1);
titanAnchor.add(titanCoreGlow);

const titanCoreLight = new THREE.PointLight(0xd8ff92, 3.2, 65, 1.5);
titanCoreLight.position.set(0, TITAN_TARGET_HEIGHT * 0.63, 12);
titanAnchor.add(titanCoreLight);

function buildProceduralTitanFallback() {
  const g = new THREE.Group();
  const titaniumMat = new THREE.MeshStandardMaterial({ color: 0x76726a, roughness: 0.36, metalness: 0.86 });
  const darkJointMat = new THREE.MeshStandardMaterial({ color: 0x2d323a, roughness: 0.55, metalness: 0.75 });
  const goldTrimMat = new THREE.MeshStandardMaterial({ color: 0xd4aa52, roughness: 0.3, metalness: 0.9 });
  const coreMat = new THREE.MeshStandardMaterial({ color: 0xd8ff96, emissive: 0xa8f264, emissiveIntensity: 2.2, roughness: 0.2 });

  // Monumental boots & legs
  for (const sx of [-9, 9]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 16), darkJointMat);
    foot.position.set(sx, 3, 2);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 6.4, 24, 12), titaniumMat);
    shin.position.set(sx, 17, 0);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(5.2, 12, 10), goldTrimMat);
    knee.position.set(sx, 30, 1.2);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 5.4, 20, 12), titaniumMat);
    thigh.position.set(sx, 41, 0);
    g.add(foot, shin, knee, thigh);
  }
  // Pelvis & armored torso
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(24, 9, 13), darkJointMat);
  pelvis.position.set(0, 52, 0);
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(16.5, 11.5, 22, 14), titaniumMat);
  chest.scale.set(1.15, 1, 0.72);
  chest.position.set(0, 67, 0);
  const core = new THREE.Mesh(new THREE.SphereGeometry(4.6, 16, 12), coreMat);
  core.position.set(0, 65, 9.2);
  // Pauldrons & arms
  for (const sx of [-20, 20]) {
    const sh = new THREE.Mesh(new THREE.SphereGeometry(7.8, 14, 12), titaniumMat);
    sh.position.set(sx, 75, 0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 3.8, 28, 10), titaniumMat);
    arm.position.set(sx * 1.15, 57, 1.5);
    arm.rotation.z = sx > 0 ? -0.14 : 0.14;
    const fist = new THREE.Mesh(new THREE.BoxGeometry(7.2, 8.2, 7.6), darkJointMat);
    fist.position.set(sx * 1.28, 41, 3.0);
    g.add(sh, arm, fist);
  }
  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(6.2, 16, 14), titaniumMat);
  head.scale.set(0.92, 1.18, 1.0);
  head.position.set(0, 86, 1.0);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(6.4, 1.4, 2.5), coreMat);
  visor.position.set(0, 86.5, 6.1);
  g.add(pelvis, chest, core, head, visor);
  return g;
}

let titanModelObj = buildProceduralTitanFallback();
titanAnchor.add(titanModelObj);

// ---------- Shared GLTF Loader & Asset Templates ----------
const gltfLoader = new GLTFLoader();
gltfLoader.setCrossOrigin("anonymous");

let islandBaseTemplate = null;
let screenFrameTemplate = null;
let helicopterTemplate = null;

// Load Live Colossus Titan GLB
gltfLoader.load(
  TITAN_URL,
  (gltf) => {
    const root = gltf.scene;
    sanitizeGltfMaterials(root, true, true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const rawH = Math.max(0.001, size.y);
    const sc = TITAN_TARGET_HEIGHT / rawH;
    root.scale.setScalar(sc);
    root.position.set(-center.x * sc, -box.min.y * sc, -center.z * sc);

    if (titanModelObj) titanAnchor.remove(titanModelObj);
    titanModelObj = root;
    titanAnchor.add(root);
  },
  undefined,
  () => {
    // Keep procedural Titan fallback if remote GLB cannot be fetched
  }
);

// ---------- Island Effects: Thrusters, Waterfalls, Mist ----------
const THRUSTER_NOZZLES = [
  new THREE.Vector3(-1.6, -2.9, 0.9),
  new THREE.Vector3(1.6, -2.9, 0.9),
  new THREE.Vector3(0.0, -3.2, -1.3),
];

const thrusterOuterGeo = new THREE.ConeGeometry(0.56, 3.1, 14, 1, true);
thrusterOuterGeo.rotateX(Math.PI);
thrusterOuterGeo.translate(0, -1.55, 0);

const thrusterInnerGeo = new THREE.ConeGeometry(0.28, 2.0, 12, 1, true);
thrusterInnerGeo.rotateX(Math.PI);
thrusterInnerGeo.translate(0, -1.0, 0);

const thrusterOuterMat = new THREE.MeshBasicMaterial({
  map: thrusterFlameTex,
  color: 0xffa642,
  transparent: true,
  opacity: 0.85,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide,
  toneMapped: false,
});

const thrusterInnerMat = new THREE.MeshBasicMaterial({
  map: thrusterFlameTex,
  color: 0xfff3c8,
  transparent: true,
  opacity: 0.95,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide,
  toneMapped: false,
});

const thrusterGlowMat = new THREE.SpriteMaterial({
  map: softGlowTex,
  color: 0xffb452,
  transparent: true,
  opacity: 0.82,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

const mistMat = new THREE.SpriteMaterial({
  map: softGlowTex,
  color: SUNSET.mistColor,
  transparent: true,
  opacity: SUNSET.mistOpacity,
  depthWrite: false,
  fog: true,
});

const waterfallMat = new THREE.MeshBasicMaterial({
  map: waterfallTex,
  color: SUNSET.waterfallColor,
  transparent: true,
  vertexColors: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  fog: true,
});

const waterfallGeo = (() => {
  const g = new THREE.PlaneGeometry(0.68, 20.5, 1, 14);
  const p = g.attributes.position;
  const c = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const f = (10.25 - p.getY(i)) / 20.5; // 0 at top, 1 at bottom
    c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = 1;
    c[i * 4 + 3] = 0.88 * (1 - Math.pow(f, 1.8));
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 4));
  g.translate(0, -10.25, 0);
  return g;
})();

const animatedThrusters = [];

// ---------- Procedural Fallbacks for Island Base & Armored Screen Frame ----------
function makeFallbackIslandBase(playable) {
  const g = new THREE.Group();
  const deckMat = playable ? obsidianSteelMat : offlineMetalMat;
  const rock = new THREE.Mesh(new THREE.ConeGeometry(4.5, 3.8, 9), darkRockMat);
  rock.rotation.x = Math.PI;
  rock.position.y = -1.95;
  rock.castShadow = true;
  rock.receiveShadow = true;
  g.add(rock);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.36, 6.2), deckMat);
  deck.position.y = -0.18;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.14, 6.4), playable ? brassMat : offlineMetalMat);
  trim.position.y = 0.02;
  g.add(trim);

  const nozzleGeo = new THREE.CylinderGeometry(0.42, 0.56, 0.85, 12);
  for (const pos of THRUSTER_NOZZLES) {
    const n = new THREE.Mesh(nozzleGeo, obsidianSteelMat);
    n.position.copy(pos);
    g.add(n);
  }
  return g;
}

function makeFallbackScreenFrame(playable) {
  const g = new THREE.Group();
  const frameMat = playable ? obsidianSteelMat : offlineMetalMat;
  const accentMat = playable ? brassMat : offlineMetalMat;

  // Armored perimeter around 16:9 screen centered at (0, 2.35, 0.12), width 6.16, height 3.46
  const sw = 6.16;
  const sh = 3.46;
  const cy = 2.35;

  const back = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.36, sh + 0.36, 0.24), frameMat);
  back.position.set(0, cy, -0.02);
  back.castShadow = true;
  g.add(back);

  const topBar = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.72, 0.28, 0.42), frameMat);
  topBar.position.set(0, cy + sh * 0.5 + 0.18, 0.02);
  const botBar = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.72, 0.32, 0.46), frameMat);
  botBar.position.set(0, cy - sh * 0.5 - 0.18, 0.02);
  const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, sh + 0.4, 0.42), frameMat);
  leftBar.position.set(-sw * 0.5 - 0.2, cy, 0.02);
  const rightBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, sh + 0.4, 0.42), frameMat);
  rightBar.position.set(sw * 0.5 + 0.2, cy, 0.02);
  g.add(topBar, botBar, leftBar, rightBar);

  // Brass corner brackets
  const brGeo = new THREE.BoxGeometry(0.48, 0.48, 0.48);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const br = new THREE.Mesh(brGeo, accentMat);
      br.position.set(sx * (sw * 0.5 + 0.22), cy + sy * (sh * 0.5 + 0.18), 0.04);
      g.add(br);
    }
  }

  // Pedestal legs down to steel deck
  for (const sx of [-2.6, 2.6]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.75, 0.65), frameMat);
    leg.position.set(sx, 0.25, 0);
    g.add(leg);
  }
  return g;
}

// ---------- Living Harbor Helicopters (/models/harbor_helicopter.glb) ----------
const heliGroup = new THREE.Group();
scene.add(heliGroup);
const harborHelicopters = [];

function makeFallbackHelicopter() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b424d, roughness: 0.45, metalness: 0.65 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x7ba4c4, roughness: 0.15, metalness: 0.85 });
  const rotorMat = new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.5, metalness: 0.7 });

  const fuse = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 3.6), bodyMat);
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.76, 10, 8), glassMat);
  cockpit.position.set(0, -0.05, 1.55);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, 3.8, 8), bodyMat);
  boom.rotation.x = Math.PI / 2;
  boom.position.set(0, 0.18, -3.3);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.65), bodyMat);
  fin.position.set(0, 0.55, -5.0);

  const mainRotor = new THREE.Group();
  mainRotor.name = "MainRotor";
  mainRotor.position.set(0, 0.85, 0.2);
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.05, 0.24), rotorMat);
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 5.6), rotorMat);
  mainRotor.add(b1, b2);

  const tailRotor = new THREE.Group();
  tailRotor.name = "TailRotor";
  tailRotor.position.set(0.16, 0.55, -5.1);
  const tb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.15, 0.14), rotorMat);
  tailRotor.add(tb);

  g.add(fuse, cockpit, boom, fin, mainRotor, tailRotor);
  return g;
}

function findRotorRefs(root) {
  let mainRotor = null;
  let tailRotor = null;
  root.traverse((obj) => {
    const n = String(obj.name || "").toLowerCase();
    if (!mainRotor && (obj.name === "MainRotor" || n.includes("mainrotor") || n.includes("main_rotor"))) {
      mainRotor = obj;
    }
    if (!tailRotor && (obj.name === "TailRotor" || n.includes("tailrotor") || n.includes("tail_rotor"))) {
      tailRotor = obj;
    }
  });
  // Detect thinnest axis for tail rotor so it always spins in its blade plane
  let tailAxis = "x";
  if (tailRotor) {
    const b = new THREE.Box3().setFromObject(tailRotor);
    const sz = new THREE.Vector3();
    b.getSize(sz);
    if (sz.z < sz.x && sz.z < sz.y) tailAxis = "z";
    else if (sz.y < sz.x && sz.y < sz.z) tailAxis = "y";
  }
  return { mainRotor, tailRotor, tailAxis };
}

function spawnHarborHelicopters() {
  while (heliGroup.children.length) heliGroup.remove(heliGroup.children[0]);
  harborHelicopters.length = 0;

  const patrolDefs = [
    { cx: 18, cz: -72, rx: 46, rz: 24, y: 18.5, speed: 0.14, phase: 0.4, scale: 0.92, dir: 1 },
    { cx: 52, cz: -92, rx: 38, rz: 32, y: 31.0, speed: 0.11, phase: 2.3, scale: 0.85, dir: -1 },
    { cx: -26, cz: -64, rx: 34, rz: 22, y: 14.5, speed: 0.16, phase: 4.1, scale: 0.78, dir: 1 },
    { cx: 10, cz: 58, rx: 52, rz: 26, y: 22.0, speed: 0.12, phase: 1.5, scale: 0.88, dir: -1 },
  ];

  for (const def of patrolDefs) {
    const model = helicopterTemplate ? helicopterTemplate.clone(true) : makeFallbackHelicopter();
    const wrap = new THREE.Group();
    wrap.scale.setScalar(def.scale);
    wrap.add(model);
    const rotors = findRotorRefs(model);
    heliGroup.add(wrap);
    harborHelicopters.push({
      group: wrap,
      ...def,
      ...rotors,
    });
  }
}
spawnHarborHelicopters();

// Load local SkyBench GLBs asynchronously and hot-swap cleanly into scene
gltfLoader.load(
  "/models/sky_island_base.glb",
  (gltf) => {
    sanitizeGltfMaterials(gltf.scene, true, true);
    islandBaseTemplate = gltf.scene;
    upgradeExistingIslandModels();
  },
  undefined,
  () => {
    // Keep procedural fallback if GLB is unavailable
  }
);

gltfLoader.load(
  "/models/screen_frame_armored.glb",
  (gltf) => {
    sanitizeGltfMaterials(gltf.scene, true, true);
    screenFrameTemplate = gltf.scene;
    upgradeExistingIslandModels();
  },
  undefined,
  () => {
    // Keep procedural fallback if GLB is unavailable
  }
);

gltfLoader.load(
  "/models/harbor_helicopter.glb",
  (gltf) => {
    sanitizeGltfMaterials(gltf.scene, true, false);
    helicopterTemplate = gltf.scene;
    spawnHarborHelicopters();
  },
  undefined,
  () => {
    // Keep procedural helicopter fallback if GLB is unavailable
  }
);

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

// Groups for dynamic islands
const ringGroup = new THREE.Group();
const islandGroup = new THREE.Group();
scene.add(ringGroup);
scene.add(islandGroup);

const clickableMeshes = [];
const islandEntries = [];
const texLoader = new THREE.TextureLoader();

function applyThemeToScene() {
  const P = isLightMode() ? DAYLIGHT : SUNSET;
  skyUniforms.uZenith.value.set(P.zenith);
  skyUniforms.uMidSky.value.set(P.midSky);
  skyUniforms.uHorizon.value.set(P.horizon);
  skyUniforms.uBand.value.set(P.band);
  skyUniforms.uSunColor.value.set(P.sunColor);
  skyUniforms.uSunDir.value.copy(P.sunDir);

  fog.color.set(P.fogColor);
  fog.near = P.fogNear;
  fog.far = P.fogFar;

  waterUniforms.uSunDir.value.copy(P.sunDir);
  waterUniforms.uSunColor.value.set(P.sunColor);
  waterUniforms.uDeep.value.set(P.waterDeep);
  waterUniforms.uShallow.value.set(P.waterShallow);
  waterUniforms.uReflect.value.set(P.waterReflect);
  waterUniforms.uFogColor.value.set(P.fogColor);

  for (const m of puffMats) {
    m.color.set(P.cloudColor);
    m.opacity = P.cloudOpacity;
  }

  hemiLight.color.set(P.hemiSky);
  hemiLight.groundColor.set(P.hemiGround);
  hemiLight.intensity = P.hemiI;
  keyLight.color.set(P.key);
  keyLight.intensity = P.keyI;
  keyLight.position.copy(P.sunDir).multiplyScalar(155);
  fillLight.color.set(P.fill);
  fillLight.intensity = P.fillI;
  titanRimLight.color.set(P.rim);
  titanRimLight.intensity = P.rimI;
  scene.environmentIntensity = P.envI;
  renderer.toneMappingExposure = P.exposure;

  mistMat.color.set(P.mistColor);
  mistMat.opacity = P.mistOpacity;
  waterfallMat.color.set(P.waterfallColor);
  harborLampGlowMat.opacity = P.lampGlow;
}

// High-DPI Chamfered Dark-Gold Titan Protocol Header Plaque (1024x224)
function makeLabelTexture(world) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 224;
  const g = c.getContext("2d");
  const isProving = world.ring === 50;
  const accent = world.playable ? companyAccentHex(world.ai_company) : "#8892a4";

  // Dark obsidian chamfered plate
  const bgGrad = g.createLinearGradient(0, 12, 0, 210);
  bgGrad.addColorStop(0, world.playable ? "rgba(32, 26, 21, 0.96)" : "rgba(34, 38, 46, 0.92)");
  bgGrad.addColorStop(1, world.playable ? "rgba(16, 14, 13, 0.98)" : "rgba(22, 25, 32, 0.94)");
  g.fillStyle = bgGrad;
  chamferRect(g, 14, 12, 996, 198, 28);
  g.fill();

  // Outer brushed-gold beveled frame
  const goldGrad = g.createLinearGradient(0, 12, 1024, 210);
  goldGrad.addColorStop(0, world.disputed ? "#ff6b8b" : "#f5d384");
  goldGrad.addColorStop(0.5, world.disputed ? "#e65072" : "#c58f34");
  goldGrad.addColorStop(1, world.disputed ? "#ff6b8b" : "#f2cb76");
  g.strokeStyle = world.playable ? goldGrad : "rgba(154, 168, 188, 0.55)";
  g.lineWidth = 6;
  g.stroke();

  // Subtle inner gold hairline
  g.strokeStyle = "rgba(245, 211, 132, 0.24)";
  g.lineWidth = 2;
  chamferRect(g, 24, 22, 976, 178, 22);
  g.stroke();

  // Corner brass rivets
  g.fillStyle = "#e6bc64";
  for (const [rx, ry] of [[44, 42], [980, 42], [44, 180], [980, 180]]) {
    g.beginPath();
    g.arc(rx, ry, 5, 0, Math.PI * 2);
    g.fill();
  }

  // Company color indicator dot
  g.fillStyle = accent;
  g.beginPath();
  g.arc(78, 68, 11, 0, Math.PI * 2);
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
  g.fillStyle = "#ebd092";
  g.font = "800 28px system-ui, -apple-system, 'Segoe UI', sans-serif";
  g.fillText(kicker.split("").join(String.fromCharCode(8202)), 104, 78);

  g.fillStyle = "#fffaf0";
  g.font = "800 58px system-ui, -apple-system, 'Segoe UI', sans-serif";
  const title = world.title.length > 26 ? world.title.slice(0, 25) + "..." : world.title;
  g.fillText(title, 56, 146);

  g.fillStyle = accent;
  g.font = "700 30px system-ui, -apple-system, 'Segoe UI', sans-serif";
  const prov = `${world.ai_company} · ${world.model_name}`;
  g.fillText(prov.length > 50 ? prov.slice(0, 49) + "..." : prov, 56, 186);

  return canvasTex(c);
}

function buildRingGuides() {
  while (ringGroup.children.length) ringGroup.remove(ringGroup.children[0]);
}

let playBtnTexCache = null;
function getPlayButtonTexture() {
  if (playBtnTexCache) return playBtnTexCache;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 136;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 8, 0, 128);
  grad.addColorStop(0, "#ffe49a");
  grad.addColorStop(0.52, "#f0b74d");
  grad.addColorStop(1, "#cf8a25");
  g.fillStyle = grad;
  roundRect(g, 10, 10, 492, 116, 58);
  g.fill();
  g.strokeStyle = "rgba(255, 250, 232, 0.96)";
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = "#191206";
  g.font = "900 48px system-ui, -apple-system, 'Segoe UI', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("\u25B6  PLAY NOW", 256, 70);
  playBtnTexCache = canvasTex(c);
  return playBtnTexCache;
}

function tagWorldClickable(root, world) {
  root.traverse((obj) => {
    if (obj.isMesh) {
      obj.userData.world = world;
      clickableMeshes.push(obj);
    }
  });
}

function rebuildClickableList() {
  clickableMeshes.length = 0;
  for (const entry of islandEntries) {
    for (const m of entry.coreClickables) clickableMeshes.push(m);
    if (entry.islandShellSlot) tagWorldClickable(entry.islandShellSlot, entry.world);
    if (entry.frameShellSlot) tagWorldClickable(entry.frameShellSlot, entry.world);
  }
}

function upgradeExistingIslandModels() {
  let changed = false;
  for (const entry of islandEntries) {
    if (islandBaseTemplate && entry.islandShellSlot && !entry.hasGlbBase) {
      while (entry.islandShellSlot.children.length) entry.islandShellSlot.remove(entry.islandShellSlot.children[0]);
      entry.islandShellSlot.add(islandBaseTemplate.clone(true));
      entry.hasGlbBase = true;
      changed = true;
    }
    if (screenFrameTemplate && entry.frameShellSlot && !entry.hasGlbFrame) {
      while (entry.frameShellSlot.children.length) entry.frameShellSlot.remove(entry.frameShellSlot.children[0]);
      entry.frameShellSlot.add(screenFrameTemplate.clone(true));
      entry.hasGlbFrame = true;
      changed = true;
    }
  }
  if (changed) rebuildClickableList();
}

function createSkyIsland(world, index = 0) {
  const g = new THREE.Group();
  const baseY = world.ring === 1 ? 0.0 : world.ring === 2 ? 1.6 : 3.2;
  g.position.set(world.x, baseY, world.z);
  g.lookAt(0, baseY, 0); // local +Z faces the observatory
  const scale = world.ring === 1 ? 1.08 : world.ring === 2 ? 1.0 : 0.94;
  g.scale.setScalar(scale);

  // 1. Floating Sky Island Base GLB (or procedural fallback) at origin (0, 0, 0)
  const islandShellSlot = new THREE.Group();
  const hasGlbBase = Boolean(islandBaseTemplate);
  islandShellSlot.add(hasGlbBase ? islandBaseTemplate.clone(true) : makeFallbackIslandBase(world.playable));
  g.add(islandShellSlot);

  // 2. Animated warm golden-orange jet thruster exhaust cones + glowing plumes under all 3 nozzles
  if (world.playable) {
    for (let tIdx = 0; tIdx < THRUSTER_NOZZLES.length; tIdx++) {
      const nPos = THRUSTER_NOZZLES[tIdx];
      const tGroup = new THREE.Group();
      tGroup.position.copy(nPos);

      const outerCone = new THREE.Mesh(thrusterOuterGeo, thrusterOuterMat);
      const innerCone = new THREE.Mesh(thrusterInnerGeo, thrusterInnerMat);
      const mouthGlow = new THREE.Sprite(thrusterGlowMat);
      mouthGlow.position.set(0, -0.35, 0);
      mouthGlow.scale.set(2.1, 2.1, 1);

      // Subtle streaming exhaust plume sprites
      const plume1 = new THREE.Sprite(thrusterGlowMat);
      plume1.scale.set(1.15, 1.8, 1);
      const plume2 = new THREE.Sprite(thrusterGlowMat);
      plume2.scale.set(0.85, 1.4, 1);

      tGroup.add(outerCone, innerCone, mouthGlow, plume1, plume2);
      g.add(tGroup);
      animatedThrusters.push({
        outerCone,
        innerCone,
        mouthGlow,
        plume1,
        plume2,
        phase: index * 1.37 + tIdx * 2.09,
      });
    }
  }

  // 3. Cascading animated waterfall ribbon + harbor splash mist pouring off stone ledge
  if (world.playable) {
    const side = index % 2 === 0 ? -1 : 1;
    const wfX = side * 3.35;
    const wfZ = 1.65;
    const wf = new THREE.Mesh(waterfallGeo, waterfallMat);
    wf.position.set(wfX, -0.05, wfZ);
    wf.rotation.y = side * 0.42;
    g.add(wf);

    const lipMist = new THREE.Sprite(mistMat);
    lipMist.position.set(wfX, -0.2, wfZ + 0.12);
    lipMist.scale.set(1.8, 1.2, 1);
    g.add(lipMist);

    const harborSplash = new THREE.Sprite(mistMat);
    harborSplash.position.set(wfX, -19.6, wfZ + 0.2);
    harborSplash.scale.set(4.8, 2.4, 1);
    g.add(harborSplash);
  }

  // 4. Armored Screen Frame GLB mount at (0, 0.15, -0.35)
  const frameMount = new THREE.Group();
  frameMount.position.set(0, 0.15, -0.35);
  g.add(frameMount);

  const frameShellSlot = new THREE.Group();
  const hasGlbFrame = Boolean(screenFrameTemplate);
  frameShellSlot.add(hasGlbFrame ? screenFrameTemplate.clone(true) : makeFallbackScreenFrame(world.playable));
  frameMount.add(frameShellSlot);

  // 5. Crisp un-tinted 16:9 gameplay screenshot + hover/focus video texture at local (0, 2.35, 0.12)
  const sw = 6.16;
  const sh = 3.46;
  const prevMat = new THREE.MeshBasicMaterial({
    color: world.playable ? 0xffffff : 0x7685a3,
    transparent: !world.playable,
    opacity: world.playable ? 1.0 : 0.55,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const coreClickables = [];
  const entry = {
    world,
    group: g,
    islandShellSlot,
    frameShellSlot,
    hasGlbBase,
    hasGlbFrame,
    coreClickables,
    prevMat,
    staticTex: null,
    playBtnMesh: null,
    baseY,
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
  prevPlane.position.set(0, 2.35, 0.12);
  prevPlane.userData.world = world;
  frameMount.add(prevPlane);

  const prevBack = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), prevMat);
  prevBack.position.set(0, 2.35, -0.16);
  prevBack.rotation.y = Math.PI;
  prevBack.userData.world = world;
  frameMount.add(prevBack);

  // 6. Chamfered Dark-Gold Header Plaque at local (0, 4.72, 0.14)
  const labelPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(5.5, 1.2),
    new THREE.MeshBasicMaterial({ map: makeLabelTexture(world), transparent: true, side: THREE.DoubleSide, toneMapped: false })
  );
  labelPlane.position.set(0, 4.72, 0.14);
  labelPlane.userData.world = world;
  frameMount.add(labelPlane);

  // 7. Clickable Golden PLAY NOW Badge at local (0, 0.85, 0.18)
  let playBtnMesh = null;
  if (world.playable) {
    playBtnMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.36, 0.63),
      new THREE.MeshBasicMaterial({ map: getPlayButtonTexture(), transparent: true, side: THREE.DoubleSide, toneMapped: false })
    );
    playBtnMesh.position.set(0, 0.85, 0.18);
    playBtnMesh.userData.world = world;
    playBtnMesh.userData.action = "play";
    frameMount.add(playBtnMesh);
    coreClickables.push(playBtnMesh);
  }

  coreClickables.push(prevPlane, prevBack, labelPlane);
  for (const m of coreClickables) clickableMeshes.push(m);
  tagWorldClickable(islandShellSlot, world);
  tagWorldClickable(frameShellSlot, world);

  entry.playBtnMesh = playBtnMesh;
  islandGroup.add(g);
  islandEntries.push(entry);
}

// Per-frame scene effects: ocean shimmer, clouds, waterfalls, thrusters, helicopters, cargo ships (islands stay 100% still)
function updateSceneFx(dt, t) {
  skyUniforms.uTime.value = t;
  waterUniforms.uTime.value = t;
  puffGroup.rotation.y = t * 0.0014;
  waterfallTex.offset.y = (waterfallTex.offset.y + dt * 0.62) % 1;

  // Subtle emerald-gold pulse on Colossus Titan chest core
  const corePulse = 0.92 + Math.sin(t * 2.1) * 0.08;
  titanCoreGlow.scale.set(22 * corePulse, 22 * corePulse, 1);
  titanCoreLight.intensity = 3.0 * corePulse;

  // Jet thruster flame flicker + streaming exhaust plumes
  for (const th of animatedThrusters) {
    const f1 = Math.sin(t * 24.0 + th.phase) * 0.08 + Math.sin(t * 39.0 + th.phase * 1.7) * 0.05;
    th.outerCone.scale.set(1.0 + f1 * 0.6, 1.0 + f1 * 1.4, 1.0 + f1 * 0.6);
    th.innerCone.scale.set(1.0 - f1 * 0.4, 1.0 + f1 * 1.1, 1.0 - f1 * 0.4);
    const p1 = (t * 2.1 + th.phase) % 1;
    const p2 = (t * 2.1 + th.phase + 0.5) % 1;
    th.plume1.position.set(0, -0.8 - p1 * 2.6, 0);
    th.plume1.scale.set(1.1 * (1 - p1 * 0.45), 1.6 * (1 - p1 * 0.35), 1);
    th.plume2.position.set(0, -0.8 - p2 * 2.6, 0);
    th.plume2.scale.set(0.95 * (1 - p2 * 0.45), 1.4 * (1 - p2 * 0.35), 1);
  }

  // Living harbor helicopters patrolling the golden-hour sky & spinning rotors
  for (const h of harborHelicopters) {
    const a = h.phase + t * h.speed * h.dir;
    const x = h.cx + Math.cos(a) * h.rx;
    const z = h.cz + Math.sin(a) * h.rz;
    const y = h.y + Math.sin(a * 2.0) * 1.2;
    const dx = -Math.sin(a) * h.rx * h.dir;
    const dz = Math.cos(a) * h.rz * h.dir;
    h.group.position.set(x, y, z);
    h.group.rotation.y = Math.atan2(dx, dz);
    h.group.rotation.z = -0.14 * h.dir;
    h.group.rotation.x = 0.06;
    if (h.mainRotor) h.mainRotor.rotation.y += dt * 26.0;
    if (h.tailRotor) {
      if (h.tailAxis === "z") h.tailRotor.rotation.z += dt * 38.0;
      else if (h.tailAxis === "y") h.tailRotor.rotation.y += dt * 38.0;
      else h.tailRotor.rotation.x += dt * 38.0;
    }
  }

  // Slow distant cargo ship drift
  for (const s of cargoShips) {
    const travel = Math.sin(t * 0.025 * s.speed + s.phase) * 18.0;
    s.group.position.x = s.baseX + Math.sin(s.rotY) * travel;
    s.group.position.z = s.baseZ + Math.cos(s.rotY) * travel;
  }

  syncActivePreviewVideo();
}
// ===== SCENE END =====

function populatePlaza(data) {
  plaza = data;
  while (islandGroup.children.length) islandGroup.remove(islandGroup.children[0]);
  clickableMeshes.length = 0;
  islandEntries.length = 0;
  animatedThrusters.length = 0;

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

  // Deep link ?world=<slug> OR face Ring 1 hero island with the Colossus Titan towering behind it
  const qWorld = new URLSearchParams(window.location.search).get("world");
  const deep = qWorld && data.worlds.find((w) => w.slug === qWorld);
  if (deep) {
    focusWorld(deep, true);
  } else {
    const ring1 = data.worlds.filter((w) => w.playable && w.ring === 1);
    const online = ring1.length > 0 ? ring1 : data.worlds.filter((w) => w.playable);
    if (online.length > 0) {
      // Pick the Ring 1 world closest to North (0 deg) so the Colossus Titan frames the hero shot
      let pick = online[0];
      let bestDist = 999;
      for (const w of online) {
        const d = Math.abs(((w.angle_deg + 540) % 360) - 180);
        if (d < bestDist) {
          bestDist = d;
          pick = w;
        }
      }
      selectedWorld = pick;
      state.yaw = state.targetYaw = (-pick.angle_deg * Math.PI) / 180;
    } else {
      state.yaw = state.targetYaw = 0;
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
        const baseScale = item.world.ring === 1 ? 1.08 : item.world.ring === 2 ? 1.0 : 0.94;
        item.group.scale.setScalar(match ? baseScale : 0.72);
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
      hoveredPlayMesh.scale.setScalar(1.08);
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

// 2D Mini-Radar renderer + click-to-turn (Titan Protocol Obsidian & Warm-Gold)
function drawRadar() {
  if (!radarCtx || !plaza) return;
  const W = radarCanvas.width;
  const H = radarCanvas.height;
  const cx = W * 0.5;
  const cy = H * 0.5;
  const maxR = Math.max(55, ...plaza.rings.map((r) => r.radius));
  const sc = (W * 0.43) / maxR;
  const light = isLightMode();

  radarCtx.clearRect(0, 0, W, H);
  radarCtx.fillStyle = light ? "rgba(232,242,255,0.92)" : "rgba(16,13,11,0.94)";
  radarCtx.fillRect(0, 0, W, H);

  for (const r of plaza.rings) {
    radarCtx.strokeStyle =
      r.ring === 1
        ? light
          ? "rgba(182,126,34,0.65)"
          : "rgba(232,188,96,0.68)"
        : r.ring === 99
        ? "rgba(122,136,168,0.35)"
        : light
        ? "rgba(130,152,182,0.38)"
        : "rgba(216,176,94,0.28)";
    radarCtx.lineWidth = r.ring === 1 ? 1.5 : 1;
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, r.radius * sc, 0, Math.PI * 2);
    radarCtx.stroke();
  }

  const headingRad = -state.yaw - Math.PI / 2;
  const halfFov = ((camera.fov * Math.PI) / 180) * 0.55;
  radarCtx.fillStyle = light ? "rgba(176,126,36,0.18)" : "rgba(238,192,98,0.18)";
  radarCtx.beginPath();
  radarCtx.moveTo(cx, cy);
  radarCtx.arc(cx, cy, W * 0.44, headingRad - halfFov, headingRad + halfFov);
  radarCtx.closePath();
  radarCtx.fill();

  radarCtx.fillStyle = light ? "#33476e" : "#d8c39b";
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
      radarCtx.strokeStyle = light ? "#0f1c38" : "#fff4d6";
      radarCtx.lineWidth = 1.6;
      radarCtx.stroke();
    }
  }
  radarCtx.globalAlpha = 1.0;
  radarCtx.fillStyle = light ? "#0f1c38" : "#f4cf7a";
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

// Animation loop (rock-steady islands; living ocean, waterfalls, thrusters, helicopters, cargo ships)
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
    camera.position.y = 5.2 + (2.55 - 5.2) * ap;
  }

  updateSceneFx(dt, t);

  renderer.render(scene, camera);
  drawRadar();
}
animate();

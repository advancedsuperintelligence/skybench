import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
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

// ---------- Three.js Renderer + Soft Shadows + PMREM + Subtle Bloom ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
const fog = new THREE.FogExp2(0x1f355c, 0.0044);
scene.fog = fog;

const camera = new THREE.PerspectiveCamera(54, 1, 0.2, 520);
camera.position.set(0, 5.4, 0);
let arrivalElapsed = 0;

// PMREM RoomEnvironment for subtle realistic specular reflections on brushed brass and carved stone
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = new RoomEnvironment();
scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
scene.environmentIntensity = 0.45;
roomEnv.dispose();
pmrem.dispose();

// Controlled EffectComposer + UnrealBloomPass (high threshold so screenshots stay razor-sharp)
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.18, 0.35, 0.94);
const outputPass = new OutputPass();
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);

// Atmospheric Lighting Rig (dynamically tuned for Moonlit Night Sky vs Golden-Hour Daylight Sky)
const hemiLight = new THREE.HemisphereLight(0x88b4e8, 0x1a2844, 1.05);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xd4e6ff, 1.45);
keyLight.position.set(34, 48, -56);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 10;
keyLight.shadow.camera.far = 160;
keyLight.shadow.camera.left = -56;
keyLight.shadow.camera.right = 56;
keyLight.shadow.camera.top = 56;
keyLight.shadow.camera.bottom = -56;
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.03;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x7aa8e8, 0.55);
rimLight.position.set(-40, 18, 36);
scene.add(rimLight);

const cloudBounce = new THREE.DirectionalLight(0x4b6fa8, 0.65);
cloudBounce.position.set(0, -32, 8);
scene.add(cloudBounce);

// ---------- High-Resolution Procedural PBR Textures ----------
function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeTravertineMaps() {
  const size = 512;
  const cCol = document.createElement("canvas");
  const cBump = document.createElement("canvas");
  cCol.width = cBump.width = size;
  cCol.height = cBump.height = size;
  const g = cCol.getContext("2d");
  const gb = cBump.getContext("2d");
  const rnd = seededRand(104729);

  g.fillStyle = "#d9d4c7";
  g.fillRect(0, 0, size, size);
  gb.fillStyle = "#808080";
  gb.fillRect(0, 0, size, size);

  // Subtle horizontal travertine veining
  for (let i = 0; i < 420; i++) {
    const y = rnd() * size;
    const h = 1 + rnd() * 5;
    const v = 195 + Math.floor(rnd() * 38);
    g.fillStyle = `rgba(${v},${v - 5},${v - 14},0.16)`;
    g.fillRect(0, y, size, h);
    const bv = 110 + Math.floor(rnd() * 36);
    gb.fillStyle = `rgba(${bv},${bv},${bv},0.22)`;
    gb.fillRect(0, y, size, h);
  }

  // Fine mineral grain speckles
  for (let i = 0; i < 3600; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 0.6 + rnd() * 1.8;
    const dark = rnd() > 0.5;
    g.fillStyle = dark ? "rgba(95,88,78,0.09)" : "rgba(255,252,244,0.12)";
    g.fillRect(x, y, r, r);
    gb.fillStyle = dark ? "rgba(70,70,70,0.16)" : "rgba(185,185,185,0.14)";
    gb.fillRect(x, y, r, r);
  }

  // Dressed ashlar masonry joints
  const rows = 8;
  const rowH = size / rows;
  g.strokeStyle = "rgba(85, 80, 72, 0.24)";
  g.lineWidth = 2;
  gb.strokeStyle = "rgba(38, 38, 38, 0.65)";
  gb.lineWidth = 3;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(size, y);
    g.stroke();
    gb.beginPath();
    gb.moveTo(0, y);
    gb.lineTo(size, y);
    gb.stroke();
    const cols = 4;
    const offset = (r % 2) * (size / (cols * 2));
    for (let c = 0; c < cols; c++) {
      const x = (c * (size / cols) + offset) % size;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, y + rowH);
      g.stroke();
      gb.beginPath();
      gb.moveTo(x, y);
      gb.lineTo(x, y + rowH);
      gb.stroke();
    }
  }

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

function makeCliffStrataMaps() {
  const size = 512;
  const cCol = document.createElement("canvas");
  const cBump = document.createElement("canvas");
  cCol.width = cBump.width = size;
  cCol.height = cBump.height = size;
  const g = cCol.getContext("2d");
  const gb = cBump.getContext("2d");
  const rnd = seededRand(88213);

  const grad = g.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, "#7c946b");
  grad.addColorStop(0.14, "#b2a896");
  grad.addColorStop(0.5, "#948d82");
  grad.addColorStop(1, "#6d6c6e");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);

  gb.fillStyle = "#808080";
  gb.fillRect(0, 0, size, size);

  // Horizontal geological rock strata bands
  for (let i = 0; i < 160; i++) {
    const y = rnd() * size;
    const h = 2 + rnd() * 14;
    const shade = 112 + Math.floor(rnd() * 72);
    g.fillStyle = `rgba(${shade},${shade - 2},${shade - 6},0.22)`;
    g.fillRect(0, y, size, h);
    const bShade = 50 + Math.floor(rnd() * 150);
    gb.fillStyle = `rgba(${bShade},${bShade},${bShade},0.34)`;
    gb.fillRect(0, y, size, h);
  }

  // Deep crevice lines and fractured mineral faces
  for (let i = 0; i < 240; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const len = 18 + rnd() * 75;
    const ang = (rnd() - 0.5) * 0.45;
    g.strokeStyle = rnd() > 0.4 ? "rgba(28, 32, 40, 0.34)" : "rgba(175, 178, 184, 0.16)";
    g.lineWidth = 1 + rnd() * 2.4;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    g.stroke();

    gb.strokeStyle = rnd() > 0.4 ? "rgba(22, 22, 22, 0.55)" : "rgba(215, 215, 215, 0.32)";
    gb.lineWidth = 1.5 + rnd() * 2.5;
    gb.beginPath();
    gb.moveTo(x, y);
    gb.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    gb.stroke();
  }

  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1.5);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 1.5);
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

function makeBrushedMetalBump() {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const rnd = seededRand(5150);
  g.fillStyle = "#808080";
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) {
    const y = rnd() * size;
    const v = 95 + Math.floor(rnd() * 65);
    g.fillStyle = `rgba(${v},${v},${v},0.25)`;
    g.fillRect(0, y, size, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function makeBillowyCloudTexture() {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.clearRect(0, 0, size, size);

  // Multi-lobe painterly cumulus silhouette (lit top crest + softly shaded base)
  const lobes = [
    { x: 128, y: 126, r: 72, a: 0.72, top: true },
    { x: 82, y: 138, r: 54, a: 0.62, top: false },
    { x: 174, y: 138, r: 52, a: 0.62, top: false },
    { x: 112, y: 100, r: 48, a: 0.68, top: true },
    { x: 152, y: 106, r: 44, a: 0.64, top: true },
    { x: 54, y: 152, r: 38, a: 0.44, top: false },
    { x: 204, y: 152, r: 36, a: 0.44, top: false },
  ];
  for (const lb of lobes) {
    const grad = g.createRadialGradient(lb.x, lb.y - lb.r * 0.22, lb.r * 0.08, lb.x, lb.y, lb.r);
    if (lb.top) {
      grad.addColorStop(0, `rgba(255,255,255,${lb.a})`);
      grad.addColorStop(0.55, `rgba(232,240,252,${lb.a * 0.55})`);
      grad.addColorStop(1, "rgba(210,224,244,0)");
    } else {
      grad.addColorStop(0, `rgba(218,228,244,${lb.a})`);
      grad.addColorStop(0.6, `rgba(182,198,224,${lb.a * 0.48})`);
      grad.addColorStop(1, "rgba(170,190,220,0)");
    }
    g.fillStyle = grad;
    g.beginPath();
    g.arc(lb.x, lb.y, lb.r, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const travertineMaps = makeTravertineMaps();
const cliffMaps = makeCliffStrataMaps();
const metalBump = makeBrushedMetalBump();
const billowCloudTex = makeBillowyCloudTexture();

// ---------- Realistic Physical Sky Dome Shader (Moonlit Night Sky vs Golden-Hour Alpine Sky) ----------
const skyUniforms = {
  uTop: { value: new THREE.Color(0x0b1630) },
  uMid: { value: new THREE.Color(0x182c54) },
  uHorizon: { value: new THREE.Color(0x314e7a) },
  uBelow: { value: new THREE.Color(0x142442) },
  uCelestialDir: { value: new THREE.Vector3(0.45, 0.34, -0.82).normalize() },
  uTime: { value: 0 },
  uLightMode: { value: 0 },
};

const skyGeo = new THREE.SphereGeometry(280, 64, 36);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: skyUniforms,
  vertexShader: `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uTop, uMid, uHorizon, uBelow, uCelestialDir;
    uniform float uTime, uLightMode;
    varying vec3 vDir;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = rot * p * 2.04;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 d = normalize(vDir);
      float h = d.y;

      // Smooth atmospheric vertical gradient (horizon haze -> mid sky -> zenith, cloud-sea glow below)
      vec3 col;
      if (h >= 0.0) {
        vec3 upper = mix(uMid, uTop, smoothstep(0.12, 0.78, h));
        col = mix(uHorizon, upper, smoothstep(0.0, 0.38, h));
      } else {
        col = mix(uHorizon, uBelow, smoothstep(0.0, -0.35, h));
      }

      // Soft horizon atmospheric mist band
      float horizonGlow = exp(-abs(h) * 8.5);
      col = mix(col, uHorizon * 1.12, horizonGlow * 0.42);

      // High-altitude wispy cirrus clouds projected onto sky canopy (above horizon only)
      if (h > 0.02) {
        vec2 uv = d.xz / (h + 0.22);
        vec2 drift = vec2(uTime * 0.0045, uTime * 0.0018);
        float c1 = fbm(uv * 0.95 + drift);
        float c2 = fbm(uv * 2.1 - drift * 1.4 + vec2(3.7, 1.9));
        float cirrus = smoothstep(0.52, 0.82, c1 * 0.68 + c2 * 0.32);
        float horizonFade = smoothstep(0.02, 0.22, h) * smoothstep(0.95, 0.38, h);
        vec3 cirrusCol = uLightMode > 0.5 ? vec3(1.0, 0.98, 0.95) : vec3(0.36, 0.5, 0.72);
        float cAlpha = uLightMode > 0.5 ? 0.34 : 0.22;
        col = mix(col, cirrusCol, cirrus * horizonFade * cAlpha);
      }

      // Celestial body: Crisp Sun in Light Mode, Luminous Full Moon in Dark Mode
      float celDot = max(dot(d, normalize(uCelestialDir)), 0.0);
      if (uLightMode > 0.5) {
        // Golden solar atmospheric scattering + bright sun disk
        col += vec3(1.0, 0.84, 0.58) * pow(celDot, 6.0) * 0.26;
        col += vec3(1.0, 0.94, 0.80) * pow(celDot, 42.0) * 0.45;
        float sunDisk = smoothstep(0.9988, 0.9994, celDot);
        col = mix(col, vec3(1.0, 0.99, 0.94), sunDisk);
      } else {
        // Silver-blue lunar atmospheric halo + crisp moon disk with subtle lunar mare texture
        col += vec3(0.32, 0.48, 0.76) * pow(celDot, 7.0) * 0.28;
        col += vec3(0.68, 0.80, 0.96) * pow(celDot, 54.0) * 0.38;
        float moonDisk = smoothstep(0.9990, 0.99945, celDot);
        if (moonDisk > 0.001) {
          float mare = fbm(d.xy * 120.0 + d.z * 40.0);
          vec3 moonCol = mix(vec3(0.84, 0.89, 0.96), vec3(0.99, 0.98, 0.95), smoothstep(0.32, 0.68, mare));
          col = mix(col, moonCol, moonDisk);
        }
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
scene.add(new THREE.Mesh(skyGeo, skyMat));

// ---------- Realistic Upper-Sky Night Stars (ONLY above horizon, fading cleanly into atmospheric haze) ----------
const starCount = 900;
const starPos = new Float32Array(starCount * 3);
const starCols = new Float32Array(starCount * 3);
const starAlpha = new Float32Array(starCount);
const starRnd = seededRand(202612);
const starTints = [
  new THREE.Color(0xf4f8ff),
  new THREE.Color(0xdbe8ff),
  new THREE.Color(0xfff1dc),
  new THREE.Color(0xcadfff),
];
for (let i = 0; i < starCount; i++) {
  const th = starRnd() * Math.PI * 2;
  // Upper hemisphere only (altitude 8 deg to 88 deg above horizon)
  const elev = 0.14 + Math.pow(starRnd(), 0.75) * (Math.PI * 0.48 - 0.14);
  const r = 235 + starRnd() * 20;
  starPos[i * 3] = r * Math.cos(elev) * Math.cos(th);
  starPos[i * 3 + 1] = r * Math.sin(elev);
  starPos[i * 3 + 2] = r * Math.cos(elev) * Math.sin(th);
  const sc = starTints[i % starTints.length];
  const brightness = 0.45 + starRnd() * 0.55;
  const horizonAtten = clamp((elev - 0.14) / 0.34, 0, 1);
  starCols[i * 3] = sc.r * brightness * horizonAtten;
  starCols[i * 3 + 1] = sc.g * brightness * horizonAtten;
  starCols[i * 3 + 2] = sc.b * brightness * horizonAtten;
  starAlpha[i] = brightness * horizonAtten;
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
starGeo.setAttribute("color", new THREE.BufferAttribute(starCols, 3));
const starMat = new THREE.PointsMaterial({
  vertexColors: true,
  size: 1.05,
  sizeAttenuation: true,
  transparent: true,
  opacity: 0.78,
  depthWrite: false,
  fog: false,
});
const starField = new THREE.Points(starGeo, starMat);
scene.add(starField);

// ---------- Sculpted 3D Lit Cumulus Cloud Clusters & Lower Cloud Sea ----------
const cloudGroup = new THREE.Group();
const cloudDeckMat = new THREE.MeshBasicMaterial({
  map: billowCloudTex,
  color: 0x3b5685,
  transparent: true,
  opacity: 0.34,
  depthWrite: false,
});
const cloudHorizonMat = new THREE.MeshBasicMaterial({
  map: billowCloudTex,
  color: 0x4b6a9c,
  transparent: true,
  opacity: 0.36,
  depthWrite: false,
});
const cloud3DMat = new THREE.MeshStandardMaterial({
  color: 0x4e6b9c,
  emissive: 0x162442,
  emissiveIntensity: 0.45,
  roughness: 0.96,
  metalness: 0.0,
});

const cloudRnd = seededRand(44921);
const puffGeo = new THREE.IcosahedronGeometry(1, 2);

// 1. Sculpted 3D lit cumulus banks ringing the sky horizon and drifting below
for (let i = 0; i < 28; i++) {
  const bank = new THREE.Group();
  const a = (i / 28) * Math.PI * 2 + (cloudRnd() - 0.5) * 0.16;
  const isLower = i % 2 === 0;
  const rad = isLower ? 38 + cloudRnd() * 65 : 78 + cloudRnd() * 52;
  const by = isLower ? -11 - cloudRnd() * 9 : -4 + cloudRnd() * 14;
  bank.position.set(Math.cos(a) * rad, by, Math.sin(a) * rad);

  const puffCount = 4 + Math.floor(cloudRnd() * 4);
  for (let p = 0; p < puffCount; p++) {
    const m = new THREE.Mesh(puffGeo, cloud3DMat);
    const sx = 5.5 + cloudRnd() * 6.5;
    const sy = 2.8 + cloudRnd() * 3.4;
    const sz = 4.5 + cloudRnd() * 5.5;
    m.scale.set(sx, sy, sz);
    m.position.set(
      (p - (puffCount - 1) * 0.5) * 5.2 + (cloudRnd() - 0.5) * 2.5,
      (cloudRnd() - 0.35) * 2.4,
      (cloudRnd() - 0.5) * 4.5
    );
    bank.add(m);
  }
  bank.lookAt(0, by, 0);
  cloudGroup.add(bank);
}

// 2. Soft lower cloud sea mist layer far beneath the 3D cumulus banks
for (let i = 0; i < 44; i++) {
  const w = 42 + cloudRnd() * 52;
  const h = 30 + cloudRnd() * 36;
  const cm = new THREE.Mesh(new THREE.PlaneGeometry(w, h), cloudDeckMat);
  cm.rotation.x = -Math.PI / 2;
  cm.rotation.z = cloudRnd() * Math.PI * 2;
  const a = cloudRnd() * Math.PI * 2;
  const rad = 12 + Math.pow(cloudRnd(), 0.75) * 140;
  cm.position.set(Math.cos(a) * rad, -16 - cloudRnd() * 12, Math.sin(a) * rad);
  cloudGroup.add(cm);
}
scene.add(cloudGroup);

// ---------- Shared Theme-Responsive Architectural Materials ----------
const sharedStoneDeckMat = new THREE.MeshStandardMaterial({
  map: travertineMaps.map,
  bumpMap: travertineMaps.bumpMap,
  bumpScale: 0.045,
  color: 0xbac6dc,
  roughness: 0.76,
  metalness: 0.06,
});

const sharedPlinthMat = new THREE.MeshStandardMaterial({
  map: travertineMaps.map,
  bumpMap: travertineMaps.bumpMap,
  bumpScale: 0.055,
  color: 0x8e9cb5,
  roughness: 0.84,
  metalness: 0.08,
});

const sharedCliffMat = new THREE.MeshStandardMaterial({
  map: cliffMaps.map,
  bumpMap: cliffMaps.bumpMap,
  bumpScale: 0.16,
  vertexColors: true,
  color: 0xc2cde0,
  roughness: 0.92,
  metalness: 0.04,
});

const sharedOfflineCliffMat = new THREE.MeshStandardMaterial({
  map: cliffMaps.map,
  bumpMap: cliffMaps.bumpMap,
  bumpScale: 0.14,
  vertexColors: true,
  color: 0x677287,
  roughness: 0.95,
  metalness: 0.04,
});

const sharedRing1BrassMat = new THREE.MeshStandardMaterial({
  color: 0xd4b06a,
  bumpMap: metalBump,
  bumpScale: 0.015,
  metalness: 0.82,
  roughness: 0.28,
});

const sharedRing2SteelMat = new THREE.MeshStandardMaterial({
  color: 0xa2b6d1,
  bumpMap: metalBump,
  bumpScale: 0.015,
  metalness: 0.78,
  roughness: 0.3,
});

const sharedBackingSlateMat = new THREE.MeshStandardMaterial({
  color: 0x161d2e,
  roughness: 0.65,
  metalness: 0.25,
});

const sharedLanternGlowMat = new THREE.MeshStandardMaterial({
  color: 0xffe4ad,
  emissive: 0xffb85c,
  emissiveIntensity: 1.4,
  roughness: 0.2,
  metalness: 0.0,
});

// ---------- Grand Central Sky Observatory (Carved Marble & Inlaid Brass Deck) ----------
function makeCompassRoseTexture() {
  const size = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const cx = size / 2;
  const cy = size / 2;

  const gr = g.createRadialGradient(cx, cy, 40, cx, cy, 500);
  gr.addColorStop(0, "#d8d4c8");
  gr.addColorStop(0.55, "#c2beb2");
  gr.addColorStop(0.86, "#a6a49d");
  gr.addColorStop(1, "#858890");
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);

  // Subtle concentric stone rings
  for (const r of [110, 210, 325, 435, 476]) {
    g.strokeStyle = r === 476 ? "rgba(182, 138, 62, 0.9)" : "rgba(155, 118, 56, 0.55)";
    g.lineWidth = r === 476 ? 8 : 3.5;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }

  // Degree ticks around outer brass inlay
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 9 === 0;
    const mid = i % 3 === 0;
    const r0 = major ? 395 : mid ? 415 : 424;
    g.strokeStyle = major ? "rgba(176, 130, 52, 0.92)" : "rgba(96, 86, 68, 0.45)";
    g.lineWidth = major ? 4 : 1.8;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * 435, cy + Math.sin(a) * 435);
    g.stroke();
  }

  // 8-point engraved compass star
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const len = i % 2 === 0 ? 320 : 225;
    g.strokeStyle = i % 2 === 0 ? "rgba(176, 130, 52, 0.85)" : "rgba(120, 102, 74, 0.5)";
    g.lineWidth = i % 2 === 0 ? 5 : 2.5;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    g.stroke();
  }

  // Cardinal markers
  g.fillStyle = "#5c4218";
  g.font = "800 44px Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("N", cx, cy - 360);
  g.fillText("S", cx, cy + 360);
  g.fillText("E", cx + 360, cy);
  g.fillText("W", cx - 360, cy);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

const obsGroup = new THREE.Group();
const obsDeckMat = new THREE.MeshStandardMaterial({
  map: makeCompassRoseTexture(),
  bumpMap: travertineMaps.bumpMap,
  bumpScale: 0.03,
  color: 0xc8d2e4,
  roughness: 0.68,
  metalness: 0.14,
});
const obsDisc = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 4.4, 0.72, 64), obsDeckMat);
obsDisc.position.y = -1.65;
obsDisc.receiveShadow = true;
obsGroup.add(obsDisc);

const obsLower = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 2.2, 1.85, 48), sharedPlinthMat);
obsLower.position.y = -2.9;
obsGroup.add(obsLower);

const obsRim = new THREE.Mesh(new THREE.TorusGeometry(5.22, 0.09, 16, 72), sharedRing1BrassMat);
obsRim.rotation.x = Math.PI / 2;
obsRim.position.y = -1.28;
obsGroup.add(obsRim);

// Classical low parapet pillars + 4 warm architectural lanterns around the observatory rim
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.56, 16), sharedPlinthMat);
  post.position.set(Math.cos(a) * 4.95, -1.02, Math.sin(a) * 4.95);
  post.castShadow = true;
  post.receiveShadow = true;
  obsGroup.add(post);

  if (i % 3 === 0) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.08, 16), sharedRing1BrassMat);
    cap.position.set(Math.cos(a) * 4.95, -0.71, Math.sin(a) * 4.95);
    obsGroup.add(cap);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), sharedLanternGlowMat);
    globe.position.set(Math.cos(a) * 4.95, -0.58, Math.sin(a) * 4.95);
    obsGroup.add(globe);
  }
}
scene.add(obsGroup);

// Groups for dynamic ring guides and islands
const ringGroup = new THREE.Group();
const islandGroup = new THREE.Group();
scene.add(ringGroup);
scene.add(islandGroup);

const clickableMeshes = [];
const islandEntries = [];
const ringMats = [];
const texLoader = new THREE.TextureLoader();

function applyThemeToScene() {
  if (isLightMode()) {
    // Crisp Golden-Hour Alpine Daylight Sky
    skyUniforms.uTop.value.set(0x1f5bb6);
    skyUniforms.uMid.value.set(0x63aee8);
    skyUniforms.uHorizon.value.set(0xdcedfa);
    skyUniforms.uBelow.value.set(0xb2cfe8);
    skyUniforms.uCelestialDir.value.set(0.45, 0.34, -0.82).normalize();
    skyUniforms.uLightMode.value = 1;

    fog.color.set(0xd2e6f7);
    fog.density = 0.0028;

    starField.visible = false;

    cloudDeckMat.color.set(0xffffff);
    cloudDeckMat.opacity = 0.52;
    cloudHorizonMat.color.set(0xf5f9ff);
    cloudHorizonMat.opacity = 0.54;
    cloud3DMat.color.set(0xffffff);
    cloud3DMat.emissive.set(0xc8def4);
    cloud3DMat.emissiveIntensity = 0.28;

    hemiLight.color.set(0xbce0ff);
    hemiLight.groundColor.set(0x9ab8d6);
    hemiLight.intensity = 1.35;

    keyLight.color.set(0xfff1d6);
    keyLight.intensity = 2.15;
    keyLight.position.set(42, 46, -68);

    rimLight.color.set(0xa6d2ff);
    rimLight.intensity = 0.65;
    cloudBounce.color.set(0xe4f1ff);
    cloudBounce.intensity = 1.15;

    sharedStoneDeckMat.color.set(0xf4efe4);
    sharedPlinthMat.color.set(0xe2dcd0);
    sharedCliffMat.color.set(0xf0eadf);
    obsDeckMat.color.set(0xf2ede2);
    sharedLanternGlowMat.emissiveIntensity = 0.25;

    scene.environmentIntensity = 0.62;
    bloomPass.strength = 0.12;
    bloomPass.threshold = 0.96;
    renderer.toneMappingExposure = 1.04;

    for (const rm of ringMats) rm.opacity = rm.userData.lightOpacity;
  } else {
    // Atmospheric Moonlit Midnight Sky (NOT outer space!)
    skyUniforms.uTop.value.set(0x0b1630);
    skyUniforms.uMid.value.set(0x182c54);
    skyUniforms.uHorizon.value.set(0x314e7a);
    skyUniforms.uBelow.value.set(0x142442);
    skyUniforms.uCelestialDir.value.set(0.45, 0.34, -0.82).normalize();
    skyUniforms.uLightMode.value = 0;

    fog.color.set(0x22395f);
    fog.density = 0.0034;

    starField.visible = true;
    starMat.opacity = 0.78;

    cloudDeckMat.color.set(0x3b5685);
    cloudDeckMat.opacity = 0.34;
    cloudHorizonMat.color.set(0x4b6a9c);
    cloudHorizonMat.opacity = 0.38;
    cloud3DMat.color.set(0x526fa0);
    cloud3DMat.emissive.set(0x162647);
    cloud3DMat.emissiveIntensity = 0.42;

    hemiLight.color.set(0x88b4e8);
    hemiLight.groundColor.set(0x203254);
    hemiLight.intensity = 1.12;

    keyLight.color.set(0xd2e4ff);
    keyLight.intensity = 1.55;
    keyLight.position.set(42, 46, -68);

    rimLight.color.set(0x7aa8e8);
    rimLight.intensity = 0.62;
    cloudBounce.color.set(0x567ab4);
    cloudBounce.intensity = 0.85;

    sharedStoneDeckMat.color.set(0xc2cee2);
    sharedPlinthMat.color.set(0x98a6bf);
    sharedCliffMat.color.set(0xc4d0e4);
    obsDeckMat.color.set(0xc8d2e4);
    sharedLanternGlowMat.emissiveIntensity = 1.5;

    scene.environmentIntensity = 0.45;
    bloomPass.strength = 0.18;
    bloomPass.threshold = 0.94;
    renderer.toneMappingExposure = 1.02;

    for (const rm of ringMats) rm.opacity = rm.userData.darkOpacity;
  }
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

// Crisp High-DPI Architectural Nameplate (1024x256)
function makeLabelTexture(world) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const g = c.getContext("2d");

  const isProving = world.ring === 50;
  const accent = companyAccentHex(world.ai_company);

  // Frosted slate-glass architectural plaque background
  const bg = g.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, world.playable ? "rgba(13, 21, 38, 0.93)" : "rgba(28, 33, 46, 0.88)");
  bg.addColorStop(1, world.playable ? "rgba(9, 14, 28, 0.96)" : "rgba(20, 24, 34, 0.92)");
  g.fillStyle = bg;
  roundRect(g, 12, 12, 1000, 232, 28);
  g.fill();

  // Subtle brass/silver hairline border
  g.strokeStyle = !world.playable
    ? "rgba(130, 145, 170, 0.55)"
    : world.disputed
    ? "#ff6b8b"
    : world.ring === 1
    ? "rgba(224, 186, 112, 0.85)"
    : "rgba(155, 185, 224, 0.72)";
  g.lineWidth = 4;
  g.stroke();

  // Left company accent bar
  g.fillStyle = world.playable ? accent : "#64748b";
  roundRect(g, 28, 36, 10, 184, 5);
  g.fill();

  // Live status dot
  const statusCol =
    world.status === "online" ? (world.disputed ? "#ff6b8b" : "#4ef2a6") : world.status === "fading" ? "#ffb85c" : "#8090b0";
  g.fillStyle = statusCol;
  g.beginPath();
  g.arc(68, 66, 11, 0, Math.PI * 2);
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
  g.fillStyle = world.playable ? (isProving ? "#8cd8ff" : "#e5c37a") : "#9aa8c7";
  g.font = "700 32px system-ui, -apple-system, sans-serif";
  g.fillText(topMeta, 96, 76);

  g.fillStyle = "#f8fbff";
  g.font = "800 58px system-ui, -apple-system, sans-serif";
  const title = world.title.length > 26 ? world.title.slice(0, 25) + "..." : world.title;
  g.fillText(title, 58, 150);

  g.fillStyle = "#adc8e8";
  g.font = "600 36px system-ui, -apple-system, sans-serif";
  const prov = `${world.ai_company} · ${world.model_name} (${world.thinking_level})`;
  g.fillText(prov.length > 44 ? prov.slice(0, 43) + "..." : prov, 58, 208);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function buildRingGuides(rings) {
  while (ringGroup.children.length) ringGroup.remove(ringGroup.children[0]);
  ringMats.length = 0;

  for (const r of rings) {
    const isOff = r.ring === 99;
    const isProv = r.ring === 50;
    const col = r.ring === 1 ? 0xd8b46e : r.ring === 2 ? 0x8eaed4 : isProv ? 0x6ea6c9 : isOff ? 0x5c6b8c : 0x8b9be0;
    const darkOp = isOff ? 0.14 : isProv ? 0.2 : r.ring === 1 ? 0.34 : 0.2;
    const lightOp = isOff ? 0.18 : isProv ? 0.24 : r.ring === 1 ? 0.42 : 0.24;
    const mat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: isLightMode() ? lightOp : darkOp,
      depthWrite: false,
    });
    mat.userData.darkOpacity = darkOp;
    mat.userData.lightOpacity = lightOp;
    ringMats.push(mat);

    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(r.radius, r.ring === 1 ? 0.065 : 0.045, 12, 128),
      mat
    );
    torus.rotation.x = Math.PI / 2;
    torus.position.y = -1.62;
    ringGroup.add(torus);
  }
}

let playBtnTexCache = null;
function getPlayButtonTexture() {
  if (playBtnTexCache) return playBtnTexCache;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 136;
  const g = c.getContext("2d");

  const grad = g.createLinearGradient(0, 0, 512, 136);
  grad.addColorStop(0, "#f5cc7a");
  grad.addColorStop(1, "#e2a84b");
  g.fillStyle = grad;
  roundRect(g, 10, 10, 492, 116, 58);
  g.fill();

  g.strokeStyle = "rgba(255, 252, 240, 0.92)";
  g.lineWidth = 4;
  g.stroke();

  g.fillStyle = "#101828";
  g.font = "900 50px system-ui, -apple-system, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("\u25B6  PLAY NOW", 256, 70);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  playBtnTexCache = tex;
  return tex;
}

// High-resolution organically sculpted multi-strata floating cliff monolith (36x14 smooth strata)
function makeSculptedCliffGeometry(seed = 1) {
  const geo = new THREE.CylinderGeometry(3.52, 0.42, 4.9, 36, 14, false);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const topCol = new THREE.Color(0xe5e0d4);
  const midCol = new THREE.Color(0xc4beb2);
  const tipCol = new THREE.Color(0x908c84);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const hNorm = clamp((y + 2.45) / 4.9, 0, 1);

    if (r > 0.1) {
      const ang = Math.atan2(z, x);
      // Organic geological ledges + terraced cliff profile
      const profile = Math.pow(hNorm, 0.62);
      const strata = 0.065 * Math.sin(hNorm * Math.PI * 6.0 + seed * 0.7);
      const ridge =
        0.13 * Math.sin(ang * 3 + seed * 1.9 + hNorm * 2.1) +
        0.09 * Math.cos(ang * 5 - seed * 2.7 + hNorm * 3.4) +
        0.05 * Math.sin(ang * 8 + seed * 1.1);
      const edgeTaper = smoothstepJS(0.05, 0.96, hNorm) * (1 - smoothstepJS(0.92, 1.0, hNorm) * 0.65);
      const scale = (0.35 + 0.68 * profile) * (1 + (ridge + strata) * edgeTaper);
      const baseR = 3.52 * hNorm + 0.42 * (1 - hNorm);
      const targetR = Math.max(0.28, baseR * scale);
      const ratio = targetR / r;
      x *= ratio;
      z *= ratio;
      if (hNorm < 0.92) y += ridge * 0.28;
    }
    pos.setXYZ(i, x, y, z);

    // Subtle vertex ambient occlusion under the terrace overhang and toward the tapered base
    const overhangAO = 1.0 - smoothstepJS(0.84, 1.0, hNorm) * 0.22;
    tmp
      .copy(tipCol)
      .lerp(midCol, clamp(hNorm * 1.5, 0, 1))
      .lerp(topCol, clamp((hNorm - 0.55) * 2.2, 0, 1))
      .multiplyScalar(overhangAO);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

function smoothstepJS(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function createSkyIsland(world, index = 0) {
  const g = new THREE.Group();
  const baseY = world.ring === 1 ? 0.0 : world.ring === 2 ? 0.55 : 0.9;
  g.position.set(world.x, baseY, world.z);
  g.lookAt(0, baseY, 0);

  const scale = world.ring === 1 ? 1.08 : world.ring === 2 ? 1.0 : 0.94;
  g.scale.setScalar(scale);

  // 1. High-resolution sculpted stratified cliff underside
  const rockGeo = makeSculptedCliffGeometry(index + 1);
  const rock = new THREE.Mesh(rockGeo, world.playable ? sharedCliffMat : sharedOfflineCliffMat);
  rock.position.y = -2.85;
  rock.receiveShadow = true;
  g.add(rock);

  // 2. Stepped Architectural Carved Travertine Plaza Terrace (two-tier plinth + inlaid deck)
  const lowerPlinth = new THREE.Mesh(new THREE.CylinderGeometry(3.86, 3.48, 0.36, 48), sharedPlinthMat);
  lowerPlinth.position.y = -0.36;
  lowerPlinth.receiveShadow = true;
  g.add(lowerPlinth);

  const upperDeck = new THREE.Mesh(new THREE.CylinderGeometry(3.72, 3.8, 0.22, 48), sharedStoneDeckMat);
  upperDeck.position.y = -0.08;
  upperDeck.receiveShadow = true;
  g.add(upperDeck);

  // Refined brushed metallic deck perimeter trim ring
  const isProving = world.ring === 50;
  const coCol = companyAccentInt(world.ai_company);
  const frameMetalMat = !world.playable
    ? sharedOfflineCliffMat
    : world.ring === 1
    ? sharedRing1BrassMat
    : sharedRing2SteelMat;

  const trimRing = new THREE.Mesh(new THREE.TorusGeometry(3.75, 0.045, 16, 64), frameMetalMat);
  trimRing.rotation.x = Math.PI / 2;
  trimRing.position.y = 0.02;
  g.add(trimRing);

  // Subtle hover accent ring (softly illuminates on pointer hover without bobbing the island)
  const accentMat = new THREE.MeshBasicMaterial({
    color: !world.playable ? 0x64748b : world.disputed ? 0xff6b8b : isProving ? 0x64c8e8 : coCol,
    transparent: true,
    opacity: world.playable ? 0.52 : 0.18,
  });
  const accentRing = new THREE.Mesh(new THREE.TorusGeometry(3.83, 0.024, 10, 64), accentMat);
  accentRing.rotation.x = Math.PI / 2;
  accentRing.position.y = 0.04;
  g.add(accentRing);

  // Two warm architectural terrace lanterns flanking the gallery walkway
  for (const lx of [-2.85, 2.85]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.42, 16), sharedPlinthMat);
    post.position.set(lx, 0.24, 1.35);
    post.castShadow = true;
    g.add(post);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.06, 16), frameMetalMat);
    cap.position.set(lx, 0.47, 1.35);
    g.add(cap);
    if (world.playable) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), sharedLanternGlowMat);
      bulb.position.set(lx, 0.56, 1.35);
      g.add(bulb);
    }
  }

  // 3. Architectural Gallery Portal Archway (carved stone pedestals + beveled metallic frame + crown cornice)
  // Two solid carved stone pedestals anchoring the portal onto the plaza deck
  for (const px of [-2.45, 2.45]) {
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.56, 0.68), sharedPlinthMat);
    ped.position.set(px, 0.28, 0);
    ped.castShadow = true;
    ped.receiveShadow = true;
    g.add(ped);
  }

  // Structural dark backing panel (front at z = +0.08, back at z = -0.08)
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(6.22, 3.6, 0.16), sharedBackingSlateMat);
  backPanel.position.set(0, 2.38, 0);
  backPanel.castShadow = true;
  g.add(backPanel);

  // Four distinct beveled architectural frame rails (top lintel, bottom sill, left & right pilasters)
  const topLintel = new THREE.Mesh(new THREE.BoxGeometry(6.62, 0.26, 0.34), frameMetalMat);
  topLintel.position.set(0, 4.24, 0);
  topLintel.castShadow = true;
  g.add(topLintel);

  const crownCornice = new THREE.Mesh(new THREE.BoxGeometry(6.92, 0.14, 0.44), frameMetalMat);
  crownCornice.position.set(0, 4.42, 0);
  crownCornice.castShadow = true;
  g.add(crownCornice);

  const bottomSill = new THREE.Mesh(new THREE.BoxGeometry(6.68, 0.26, 0.4), frameMetalMat);
  bottomSill.position.set(0, 0.54, 0);
  bottomSill.castShadow = true;
  g.add(bottomSill);

  for (const sx of [-3.18, 3.18]) {
    const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.68, 0.32), frameMetalMat);
    pilaster.position.set(sx, 2.38, 0);
    pilaster.castShadow = true;
    g.add(pilaster);
  }

  // Sleek recessed company-accent strip inlaid along the front of the bottom sill
  const sillStrip = new THREE.Mesh(
    new THREE.BoxGeometry(5.96, 0.055, 0.04),
    accentMat
  );
  sillStrip.position.set(0, 0.54, 0.205);
  g.add(sillStrip);

  // Razor-sharp 16:9 live gameplay window (front z = +0.13, back z = -0.13: clean 0.05 clearance from backPanel)
  const prevMat = new THREE.MeshBasicMaterial({
    color: world.playable ? 0xffffff : 0x7685a3,
    transparent: !world.playable,
    opacity: world.playable ? 1.0 : 0.55,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const heroShot = (world.screenshots && world.screenshots.find((s) => s.role === "hero")) || null;
  const portalImgUrl = heroShot ? heroShot.url : world.preview_endpoint;
  texLoader.load(portalImgUrl, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    prevMat.map = tex;
    prevMat.needsUpdate = true;
  });

  const prevPlane = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 3.38), prevMat);
  prevPlane.position.set(0, 2.38, 0.13);
  prevPlane.userData.world = world;
  g.add(prevPlane);

  const prevBack = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 3.38), prevMat);
  prevBack.position.set(0, 2.38, -0.13);
  prevBack.rotation.y = Math.PI;
  prevBack.userData.world = world;
  g.add(prevBack);

  // 4. Crisp High-DPI Architectural Nameplate above cornice
  const labelTex = makeLabelTexture(world);
  const labelPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(5.85, 1.46),
    new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, side: THREE.DoubleSide, toneMapped: false })
  );
  labelPlane.position.set(0, 5.42, 0.08);
  labelPlane.userData.world = world;
  g.add(labelPlane);

  // 5. Direct 1-click 3D "PLAY NOW" badge mounted cleanly on the front terrace ledge
  let playBtnMesh = null;
  if (world.playable) {
    playBtnMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.55, 0.68),
      new THREE.MeshBasicMaterial({ map: getPlayButtonTexture(), transparent: true, side: THREE.DoubleSide, toneMapped: false })
    );
    playBtnMesh.position.set(0, 0.24, 1.72);
    playBtnMesh.rotation.x = -0.12;
    playBtnMesh.userData.world = world;
    playBtnMesh.userData.action = "play";
    g.add(playBtnMesh);
    clickableMeshes.push(playBtnMesh);
  }

  // Clickable hit targets
  backPanel.userData.world = world;
  topLintel.userData.world = world;
  bottomSill.userData.world = world;
  rock.userData.world = world;
  upperDeck.userData.world = world;
  clickableMeshes.push(prevPlane, prevBack, backPanel, topLintel, bottomSill, labelPlane, rock, upperDeck);

  islandGroup.add(g);
  islandEntries.push({
    world,
    group: g,
    accentMat,
    playBtnMesh,
    baseY,
    baseAccentOpacity: world.playable ? 0.52 : 0.18,
  });
}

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
      const jitter = (Math.random() - 0.5) * 28;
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
  cloudGroup.rotation.y = t * 0.0022;

  // Keep islands completely steady (zero vertical bobbing); smoothly accent hovered island trim only
  for (const item of islandEntries) {
    const targetOp = hoveredWorldSlug === item.world.slug ? 0.96 : item.baseAccentOpacity;
    item.accentMat.opacity = expDamp(item.accentMat.opacity, targetOp, 10, dt);
  }

  composer.render();
  drawRadar();
}
animate();

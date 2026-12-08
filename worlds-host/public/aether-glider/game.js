import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ============================================================================
// Constants & Safe Storage
// ============================================================================
const STORAGE_KEY = 'aether_canyon_glider_v2_records';
const CHUNK_COUNT = 6;
const CHUNK_SEGS = 96;
const CHUNK_LENGTH = 320;
const CHUNK_WIDTH = 520;
const RIVER_Y = 0.0;
const MPS_TO_KT = 1.94384;
const STALL_KT = 32;
const STALL_MPS = STALL_KT / MPS_TO_KT;
const MAX_PITCH = THREE.MathUtils.degToRad(35);
const MAX_ROLL = THREE.MathUtils.degToRad(66);

function safeLoadRecords() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function safeSaveRecords(records) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch (_) {
    // Ignore storage failures in restricted sandbox iframes
  }
}

// ============================================================================
// Course Definitions (5 Distinct Courses)
// ============================================================================
const COURSES = [
  {
    id: 'sunrise',
    name: 'Sunrise Run',
    desc: 'Warm dawn light and sweeping canyon bends. Ideal for learning lift and ring chains.',
    rings: 18,
    endless: false,
    ringSpacing: 148,
    slalomAmp: 11,
    altBias: 24,
    thermalFreq: 3,
    archFreq: 4,
    sunElevation: 7.5,
    sunAzimuth: 185,
    fogColor: 0xd98a5b,
    fogDensity: 0.00105,
    sunColor: 0xffc68a,
    medals: { bronze: 2500, silver: 4500, gold: 6800 }
  },
  {
    id: 'arches',
    name: 'Twin Arches',
    desc: 'Thread through towering sandstone arches and narrow golden-hour canyon walls.',
    rings: 24,
    endless: false,
    ringSpacing: 144,
    slalomAmp: 15,
    altBias: 22,
    thermalFreq: 4,
    archFreq: 2,
    sunElevation: 6.0,
    sunAzimuth: 178,
    fogColor: 0xd17e4f,
    fogDensity: 0.00108,
    sunColor: 0xffb870,
    medals: { bronze: 4000, silver: 7200, gold: 10500 }
  },
  {
    id: 'thermals',
    name: 'Thermal Gauntlet',
    desc: 'High-altitude sky rings demand riding shimmering thermal updrafts to stay aloft.',
    rings: 22,
    endless: false,
    ringSpacing: 156,
    slalomAmp: 13,
    altBias: 42,
    thermalFreq: 2,
    archFreq: 5,
    sunElevation: 11.0,
    sunAzimuth: 168,
    fogColor: 0xdda26b,
    fogDensity: 0.00095,
    sunColor: 0xffd79e,
    medals: { bronze: 3800, silver: 6800, gold: 9800 }
  },
  {
    id: 'twilight',
    name: 'Twilight Slalom',
    desc: 'Rapid alternating bank gates under a deep crimson sunset sky.',
    rings: 28,
    endless: false,
    ringSpacing: 134,
    slalomAmp: 21,
    altBias: 20,
    thermalFreq: 4,
    archFreq: 3,
    sunElevation: 2.8,
    sunAzimuth: 182,
    fogColor: 0x9b5a63,
    fogDensity: 0.00118,
    sunColor: 0xff8d5c,
    medals: { bronze: 5200, silver: 9000, gold: 13200 }
  },
  {
    id: 'endless',
    name: 'Endless Canyon',
    desc: 'Infinite procedural sandstone canyon with escalating slalom lines and thermals.',
    rings: 0,
    endless: true,
    ringSpacing: 146,
    slalomAmp: 16,
    altBias: 26,
    thermalFreq: 3,
    archFreq: 3,
    sunElevation: 6.0,
    sunAzimuth: 180,
    fogColor: 0xd48354,
    fogDensity: 0.00105,
    sunColor: 0xffbf7a,
    medals: { bronze: 5000, silver: 12000, gold: 22000 }
  }
];

// ============================================================================
// Procedural Canyon Spline & Ridged Noise Heightfield
// ============================================================================
function getSplineX(z) {
  return Math.sin(z * 0.004) * 58 + Math.sin(z * 0.011) * 24;
}

function getSplineSlope(z) {
  return Math.cos(z * 0.004) * 58 * 0.004 + Math.cos(z * 0.011) * 24 * 0.011;
}

function hash2(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function ridgedNoise(x, z) {
  let sum = 0;
  let amp = 0.56;
  let freq = 1.0;
  for (let i = 0; i < 4; i++) {
    const n = valueNoise2D(x * freq, z * freq);
    const r = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += r * r * amp;
    freq *= 2.07;
    amp *= 0.48;
  }
  return sum;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function getTerrainHeight(x, z) {
  const centerX = getSplineX(z);
  const dist = Math.abs(x - centerX);
  const floorHalf = 22 + 7 * Math.sin(z * 0.0062 + 1.1);

  // Winding river bed at canyon bottom
  const riverFactor = 1.0 - smoothstep(4.5, 14.5, dist);
  const riverBed = -1.7 * riverFactor + 0.65 * (1.0 - riverFactor);

  // Steep sandstone canyon wall profile
  const wallT = smoothstep(floorHalf, floorHalf + 58, dist);
  const outerPlateau = smoothstep(floorHalf + 50, floorHalf + 150, dist);

  const ridge = ridgedNoise(x * 0.0115, z * 0.0115);
  const macro = valueNoise2D(x * 0.0045 + 17.3, z * 0.0045 - 9.1);
  const detail = valueNoise2D(x * 0.042, z * 0.042);

  let wallHeight = wallT * (54 + ridge * 46 + macro * 28) + outerPlateau * (16 + ridge * 26);

  // Sedimentary sandstone strata terracing on canyon walls
  if (wallHeight > 3.5) {
    wallHeight += Math.sin(wallHeight * 0.23) * 1.65 * wallT;
    wallHeight += (detail - 0.5) * 3.4 * wallT;
  }

  return riverBed + wallHeight;
}

// ============================================================================
// Procedural PBR Sandstone & River Canvas Textures
// ============================================================================
function createSandstoneTextures() {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  // Horizontal sedimentary strata bands
  const palette = [
    '#a75434', '#c26c42', '#d78a57', '#e5ab77',
    '#b85f38', '#98472b', '#d99864', '#ecd0a6'
  ];

  let y = 0;
  while (y < size) {
    const bandH = 6 + Math.floor(Math.random() * 22);
    const color = palette[Math.floor(Math.random() * palette.length)];
    dCtx.fillStyle = color;
    dCtx.fillRect(0, y, size, bandH);

    const bVal = 95 + Math.floor(Math.random() * 110);
    bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bCtx.fillRect(0, y, size, bandH);

    // Bedding plane groove line
    dCtx.fillStyle = 'rgba(42, 16, 10, 0.22)';
    dCtx.fillRect(0, y, size, 2);
    bCtx.fillStyle = 'rgb(30,30,30)';
    bCtx.fillRect(0, y, size, 2);

    y += bandH;
  }

  // Fine rock grain & subtle vertical fractures
  for (let i = 0; i < 4500; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const w = 1 + Math.random() * 4;
    const h = 1 + Math.random() * 2;
    const dark = Math.random() < 0.5;
    dCtx.fillStyle = dark ? 'rgba(55, 22, 12, 0.14)' : 'rgba(255, 228, 185, 0.14)';
    dCtx.fillRect(px, py, w, h);

    const bv = dark ? 65 : 195;
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.28)`;
    bCtx.fillRect(px, py, w, h);
  }

  for (let i = 0; i < 42; i++) {
    const fx = Math.random() * size;
    const fy = Math.random() * size;
    const len = 18 + Math.random() * 55;
    dCtx.strokeStyle = 'rgba(40, 14, 8, 0.25)';
    dCtx.lineWidth = 1.2;
    dCtx.beginPath();
    dCtx.moveTo(fx, fy);
    dCtx.lineTo(fx + (Math.random() - 0.5) * 8, fy + len);
    dCtx.stroke();

    bCtx.strokeStyle = 'rgba(20, 20, 20, 0.5)';
    bCtx.lineWidth = 1.4;
    bCtx.beginPath();
    bCtx.moveTo(fx, fy);
    bCtx.lineTo(fx + (Math.random() - 0.5) * 8, fy + len);
    bCtx.stroke();
  }

  const diffuse = new THREE.CanvasTexture(diffCanvas);
  diffuse.colorSpace = THREE.SRGBColorSpace;
  diffuse.wrapS = THREE.RepeatWrapping;
  diffuse.wrapT = THREE.RepeatWrapping;
  diffuse.repeat.set(9, 6);
  diffuse.anisotropy = 4;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(9, 6);
  bump.anisotropy = 4;

  return { diffuse, bump };
}

function createRiverBumpTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 900; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 4 + Math.random() * 14;
    const h = 14 + Math.random() * 34;
    const v = Math.random() < 0.5 ? 165 : 95;
    ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 10);
  return tex;
}

function createThermalTexture() {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Rising diagonal shimmer ribbons
  for (let i = 0; i < 8; i++) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(66, 240, 255, 0)');
    grad.addColorStop(0.25, 'rgba(255, 224, 150, 0.22)');
    grad.addColorStop(0.55, 'rgba(66, 240, 255, 0.34)');
    grad.addColorStop(1, 'rgba(66, 240, 255, 0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.beginPath();
    const x0 = (i / 8) * w;
    ctx.moveTo(x0, h);
    ctx.bezierCurveTo(x0 + 24, h * 0.65, x0 - 20, h * 0.35, x0 + 12, 0);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// ============================================================================
// WebAudio Flight Synthesizer
// ============================================================================
class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = true;
    this.unlocked = false;
    this.masterGain = null;
    this.windGain = null;
    this.windFilter = null;
    this.boostGain = null;
    this.boostOsc = null;
    this.boostFilter = null;
    this.stallTimer = 0;
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0;
      this.masterGain.connect(this.ctx.destination);

      // Continuous noise buffer for wind & boost whoosh
      const sampleRate = this.ctx.sampleRate;
      const bufLen = sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufLen, sampleRate);
      const data = noiseBuf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufLen; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.04 * white) / 1.04;
        data[i] = lastOut * 2.8;
      }

      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;

      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 340;
      this.windFilter.Q.value = 0.9;

      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.06;

      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSrc.start();

      // Boost thruster hum + filtered air rush
      const boostNoise = this.ctx.createBufferSource();
      boostNoise.buffer = noiseBuf;
      boostNoise.loop = true;

      this.boostFilter = this.ctx.createBiquadFilter();
      this.boostFilter.type = 'bandpass';
      this.boostFilter.frequency.value = 620;
      this.boostFilter.Q.value = 1.4;

      this.boostOsc = this.ctx.createOscillator();
      this.boostOsc.type = 'triangle';
      this.boostOsc.frequency.value = 92;

      const oscGain = this.ctx.createGain();
      oscGain.gain.value = 0.16;

      this.boostGain = this.ctx.createGain();
      this.boostGain.gain.value = 0.0;

      boostNoise.connect(this.boostFilter);
      this.boostFilter.connect(this.boostGain);
      this.boostOsc.connect(oscGain);
      oscGain.connect(this.boostGain);
      this.boostGain.connect(this.masterGain);

      boostNoise.start();
      this.boostOsc.start();

      this.unlocked = true;
      this.muted = false;
      this.masterGain.gain.setTargetAtTime(0.65, this.ctx.currentTime, 0.12);
    } catch (_) {
      // Audio unavailable
    }
  }

  setMuted(muted) {
    if (!this.unlocked && !muted) {
      this.unlock();
      return;
    }
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const target = muted ? 0.0 : 0.65;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
  }

  setPaused(paused) {
    if (!this.ctx || !this.masterGain) return;
    if (paused) {
      this.masterGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.05);
    } else if (!this.muted) {
      this.masterGain.gain.setTargetAtTime(0.65, this.ctx.currentTime, 0.08);
    }
  }

  update(speedMps, rollRad, boosting, stalling, dt) {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const speedNorm = THREE.MathUtils.clamp((speedMps - 12) / 42, 0, 1.3);
    const bankLoad = Math.abs(rollRad) / MAX_ROLL;

    const windFreq = 220 + speedNorm * 680 + bankLoad * 180;
    const windVol = 0.04 + speedNorm * 0.16 + bankLoad * 0.05;
    this.windFilter.frequency.setTargetAtTime(windFreq, now, 0.08);
    this.windGain.gain.setTargetAtTime(windVol, now, 0.08);

    const bVol = boosting ? 0.24 : 0.0;
    const bFreq = boosting ? 760 + speedNorm * 280 : 420;
    this.boostGain.gain.setTargetAtTime(bVol, now, 0.07);
    this.boostFilter.frequency.setTargetAtTime(bFreq, now, 0.08);
    this.boostOsc.frequency.setTargetAtTime(boosting ? 116 + speedNorm * 35 : 80, now, 0.08);

    if (stalling) {
      this.stallTimer -= dt;
      if (this.stallTimer <= 0) {
        this.stallTimer = 0.45;
        this.playTone(440, 0.09, 'sawtooth', 0.06, 390);
      }
    } else {
      this.stallTimer = 0;
    }
  }

  playTone(freq, duration, type = 'sine', vol = 0.14, endFreq = null) {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playRingChime(streak, isSuper) {
    if (!this.unlocked || this.muted || !this.ctx) return;
    // Lydian pentatonic ascending scale
    const scale = [329.63, 392.0, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0];
    const idx = Math.min(scale.length - 1, Math.max(0, streak - 1));
    const root = scale[idx];
    this.playTone(root, 0.36, 'triangle', 0.16);
    this.playTone(root * 1.5, 0.44, 'sine', 0.11);
    if (isSuper) {
      this.playTone(root * 2.0, 0.52, 'sine', 0.12);
    }
  }

  playNearMiss() {
    this.playTone(520, 0.24, 'triangle', 0.11, 210);
  }

  playThermal() {
    this.playTone(420, 0.4, 'sine', 0.09, 680);
  }

  playCrash() {
    this.playTone(135, 0.55, 'sawtooth', 0.22, 34);
    this.playTone(90, 0.48, 'triangle', 0.18, 28);
  }
}

// ============================================================================
// Delta Glider Builder (Metallic White + Brushed Gold + Glowing Cyan Trim)
// ============================================================================
function buildDeltaGlider(isGhost = false) {
  const root = new THREE.Group();

  const bodyMat = isGhost
    ? new THREE.MeshBasicMaterial({
        color: 0x42f0ff,
        transparent: true,
        opacity: 0.28,
        wireframe: false,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    : new THREE.MeshStandardMaterial({
        color: 0xf4f2ee,
        metalness: 0.68,
        roughness: 0.22
      });

  const goldMat = isGhost
    ? bodyMat
    : new THREE.MeshStandardMaterial({
        color: 0xdca543,
        metalness: 0.86,
        roughness: 0.24
      });

  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: 0x42f0ff,
    emissive: 0x38f2ff,
    emissiveIntensity: isGhost ? 1.2 : 2.3,
    roughness: 0.2,
    metalness: 0.2,
    transparent: isGhost,
    opacity: isGhost ? 0.5 : 1.0
  });

  const canopyMat = isGhost
    ? bodyMat
    : new THREE.MeshStandardMaterial({
        color: 0x10253a,
        metalness: 0.92,
        roughness: 0.08
      });

  // Sculpted fuselage spine (pointed along -Z)
  const noseGeo = new THREE.ConeGeometry(0.46, 2.8, 8);
  noseGeo.rotateX(-Math.PI / 2);
  noseGeo.scale(1.15, 0.52, 1.0);
  const nose = new THREE.Mesh(noseGeo, bodyMat);
  nose.position.set(0, 0, -1.2);
  nose.castShadow = !isGhost;
  root.add(nose);

  const midBodyGeo = new THREE.CylinderGeometry(0.46, 0.36, 2.2, 8);
  midBodyGeo.rotateX(Math.PI / 2);
  midBodyGeo.scale(1.18, 0.54, 1.0);
  const midBody = new THREE.Mesh(midBodyGeo, bodyMat);
  midBody.position.set(0, 0, 1.1);
  midBody.castShadow = !isGhost;
  root.add(midBody);

  // Canopy glass
  const canopyGeo = new THREE.SphereGeometry(0.38, 14, 10);
  canopyGeo.scale(0.95, 0.52, 2.25);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.2, -0.35);
  root.add(canopy);

  // Swept Delta Main Wings (extruded custom airfoil shape)
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, -1.6);
  wingShape.lineTo(3.55, 1.35);
  wingShape.lineTo(3.15, 1.82);
  wingShape.lineTo(0.45, 1.55);
  wingShape.lineTo(-0.45, 1.55);
  wingShape.lineTo(-3.15, 1.82);
  wingShape.lineTo(-3.55, 1.35);
  wingShape.closePath();

  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.05,
    bevelSegments: 2
  });
  wingGeo.rotateX(Math.PI / 2);
  const wings = new THREE.Mesh(wingGeo, bodyMat);
  wings.position.set(0, 0.03, 0.15);
  wings.castShadow = !isGhost;
  wings.receiveShadow = !isGhost;
  root.add(wings);

  // Brushed Gold Leading-Edge Strakes
  const strakeGeo = new THREE.BoxGeometry(3.65, 0.09, 0.18);
  const leftStrake = new THREE.Mesh(strakeGeo, goldMat);
  leftStrake.position.set(-1.72, 0.05, -0.05);
  leftStrake.rotation.y = 0.69;
  root.add(leftStrake);

  const rightStrake = new THREE.Mesh(strakeGeo, goldMat);
  rightStrake.position.set(1.72, 0.05, -0.05);
  rightStrake.rotation.y = -0.69;
  root.add(rightStrake);

  // Gold Dorsal Spine Accent
  const spineGeo = new THREE.BoxGeometry(0.16, 0.12, 2.3);
  const spine = new THREE.Mesh(spineGeo, goldMat);
  spine.position.set(0, 0.26, 0.85);
  root.add(spine);

  // Cyan Glowing Trim Strips along wings
  const trimGeo = new THREE.BoxGeometry(2.55, 0.04, 0.07);
  const leftTrim = new THREE.Mesh(trimGeo, cyanGlowMat);
  leftTrim.position.set(-1.68, 0.09, 0.45);
  leftTrim.rotation.y = 0.65;
  root.add(leftTrim);

  const rightTrim = new THREE.Mesh(trimGeo, cyanGlowMat);
  rightTrim.position.set(1.68, 0.09, 0.45);
  rightTrim.rotation.y = -0.65;
  root.add(rightTrim);

  // Wingtip Canted Stabilizers
  const tipGeo = new THREE.BoxGeometry(0.08, 0.56, 0.72);
  const leftTip = new THREE.Mesh(tipGeo, goldMat);
  leftTip.position.set(-3.42, 0.22, 1.56);
  leftTip.rotation.z = 0.34;
  root.add(leftTip);

  const rightTip = new THREE.Mesh(tipGeo, goldMat);
  rightTip.position.set(3.42, 0.22, 1.56);
  rightTip.rotation.z = -0.34;
  root.add(rightTip);

  // Articulated Elevons (pitch & roll visual response)
  const elevonGeo = new THREE.BoxGeometry(1.18, 0.05, 0.32);
  const leftElevon = new THREE.Mesh(elevonGeo, goldMat);
  leftElevon.position.set(-1.65, 0.02, 1.82);
  root.add(leftElevon);

  const rightElevon = new THREE.Mesh(elevonGeo, goldMat);
  rightElevon.position.set(1.65, 0.02, 1.82);
  root.add(rightElevon);

  // Boost Thruster Nacelle & Plasma Core
  const nozzleGeo = new THREE.CylinderGeometry(0.24, 0.32, 0.48, 12);
  nozzleGeo.rotateX(Math.PI / 2);
  const nozzle = new THREE.Mesh(nozzleGeo, goldMat);
  nozzle.position.set(0, 0.0, 2.25);
  root.add(nozzle);

  const thrusterCoreMat = new THREE.MeshBasicMaterial({
    color: 0x62f7ff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending
  });
  const thrusterConeGeo = new THREE.ConeGeometry(0.24, 1.5, 10);
  thrusterConeGeo.rotateX(Math.PI / 2);
  const thrusterCone = new THREE.Mesh(thrusterConeGeo, thrusterCoreMat);
  thrusterCone.position.set(0, 0, 3.05);
  root.add(thrusterCone);

  let thrusterLight = null;
  if (!isGhost) {
    thrusterLight = new THREE.PointLight(0x42f0ff, 2.5, 14);
    thrusterLight.position.set(0, 0, 2.8);
    root.add(thrusterLight);
  }

  // Wingtip anchor markers for contrails
  const leftTipAnchor = new THREE.Object3D();
  leftTipAnchor.position.set(-3.55, 0.34, 1.72);
  root.add(leftTipAnchor);

  const rightTipAnchor = new THREE.Object3D();
  rightTipAnchor.position.set(3.55, 0.34, 1.72);
  root.add(rightTipAnchor);

  return {
    root,
    leftElevon,
    rightElevon,
    thrusterCone,
    thrusterLight,
    leftTipAnchor,
    rightTipAnchor
  };
}

// ============================================================================
// Wingtip Contrail Ribbon
// ============================================================================
class ContrailRibbon {
  constructor(scene, segments = 52) {
    this.segments = segments;
    this.points = [];
    for (let i = 0; i < segments; i++) {
      this.points.push({ pos: new THREE.Vector3(), side: new THREE.Vector3(1, 0, 0) });
    }
    this.initialized = false;

    const vertCount = segments * 2;
    this.positions = new Float32Array(vertCount * 3);
    this.colors = new Float32Array(vertCount * 3);

    const indices = [];
    for (let i = 0; i < segments - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setIndex(indices);

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  reset(worldPos) {
    for (let i = 0; i < this.segments; i++) {
      this.points[i].pos.copy(worldPos);
      this.points[i].side.set(1, 0, 0);
    }
    this.initialized = true;
  }

  update(worldPos, rightVec, boostFactor) {
    if (!this.initialized) {
      this.reset(worldPos);
    }

    for (let i = this.segments - 1; i > 0; i--) {
      this.points[i].pos.copy(this.points[i - 1].pos);
      this.points[i].side.copy(this.points[i - 1].side);
    }
    this.points[0].pos.copy(worldPos);
    this.points[0].side.copy(rightVec);

    const baseWidth = 0.14 + boostFactor * 0.2;
    for (let i = 0; i < this.segments; i++) {
      const t = 1.0 - i / (this.segments - 1);
      const halfW = baseWidth * (0.25 + 0.75 * t);
      const p = this.points[i].pos;
      const s = this.points[i].side;

      const idx = i * 6;
      this.positions[idx] = p.x - s.x * halfW;
      this.positions[idx + 1] = p.y - s.y * halfW;
      this.positions[idx + 2] = p.z - s.z * halfW;

      this.positions[idx + 3] = p.x + s.x * halfW;
      this.positions[idx + 4] = p.y + s.y * halfW;
      this.positions[idx + 5] = p.z + s.z * halfW;

      const fade = t * t;
      const r = (0.35 + boostFactor * 0.25) * fade;
      const g = (0.88 + boostFactor * 0.12) * fade;
      const b = 1.0 * fade;

      this.colors[idx] = r;
      this.colors[idx + 1] = g;
      this.colors[idx + 2] = b;
      this.colors[idx + 3] = r;
      this.colors[idx + 4] = g;
      this.colors[idx + 5] = b;
    }

    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}

// ============================================================================
// Main Game Application
// ============================================================================
class AetherCanyonGame {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.audio = new FlightAudio();
    this.records = safeLoadRecords();
    this.currentCourse = COURSES[0];

    // DOM refs
    this.elLoading = document.getElementById('loading-screen');
    this.elLoaderBar = document.getElementById('loader-bar');
    this.elLoaderStatus = document.getElementById('loader-status');
    this.elCourseName = document.getElementById('hud-course-name');
    this.elScore = document.getElementById('hud-score');
    this.elStreak = document.getElementById('hud-streak');
    this.elRings = document.getElementById('hud-rings');
    this.elSpeed = document.getElementById('hud-speed');
    this.elAlt = document.getElementById('hud-alt');
    this.elDist = document.getElementById('hud-dist');
    this.elBoostFill = document.getElementById('hud-boost-fill');
    this.elBoostPct = document.getElementById('hud-boost-pct');
    this.elCallouts = document.getElementById('callout-layer');
    this.elStall = document.getElementById('stall-banner');
    this.elAutopilot = document.getElementById('autopilot-pill');
    this.elDebug = document.getElementById('debug-overlay');
    this.elBtnMute = document.getElementById('btn-mute');
    this.elCourseModal = document.getElementById('course-modal');
    this.elCourseGrid = document.getElementById('course-grid');
    this.elEndModal = document.getElementById('end-modal');
    this.elTouchControls = document.getElementById('touch-controls');

    // Medal dots
    this.elMedalBronze = document.getElementById('medal-bronze');
    this.elMedalSilver = document.getElementById('medal-silver');
    this.elMedalGold = document.getElementById('medal-gold');

    // Performance & adaptive DPR
    this.maxDpr = Math.min(window.devicePixelRatio || 1, 2);
    this.currentDpr = this.maxDpr;
    this.frameTimeAvg = 16.6;
    this.dprCheckTimer = 0;
    this.showDebug = false;
    this.paused = false;
    this.menuOpen = false;
    this.lastTime = 0;
    this.elapsed = 0;

    // Input state
    this.keys = {};
    this.mouseActive = false;
    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseBoost = false;
    this.touchSteerX = 0;
    this.touchSteerY = 0;
    this.touchBoost = false;
    this.autopilot = true;

    // Flight state
    this.state = 'flying'; // flying | crashed | finished
    this.slowMoTimer = 0;
    this.crashModalDelay = 0;
    this.shakeAmount = 0;
    this.nearMissCooldown = 0;
    this.thermalCalloutCooldown = 0;

    this.gliderPos = new THREE.Vector3();
    this.gliderVel = new THREE.Vector3();
    this.speed = 30;
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.boost = 100;
    this.score = 0;
    this.streak = 1;
    this.maxStreak = 1;
    this.ringsCleared = 0;
    this.distanceFlown = 0;

    // Ghost recording & replay
    this.runSamples = [];
    this.nextSampleZ = 0;
    this.bestGhostSamples = null;

    // Pools
    this.chunks = [];
    this.rings = [];
    this.thermals = [];
    this.ringPopups = [];
    this.burstParticles = [];
    this.nextRingZ = -180;
    this.ringIndexCounter = 0;

    // Temp vectors
    this._tmpV1 = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this._tmpV3 = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._dummy = new THREE.Object3D();

    this.init();
  }

  setLoader(pct, status) {
    this.elLoaderBar.style.width = `${pct}%`;
    if (status) this.elLoaderStatus.textContent = status;
  }

  init() {
    this.setLoader(15, 'Initializing WebGL & Golden Hour Sky...');
    this.initRendererAndScene();

    this.setLoader(40, 'Generating sandstone strata PBR terrain...');
    this.initTerrainChunks();
    this.initMesasAndArches();
    this.initDustMotes();

    this.setLoader(68, 'Assembling Aether delta glider...');
    this.initGliderAndGhost();
    this.initParticlePool();
    this.initRingAndThermalTemplates();

    this.setLoader(88, 'Preparing canyon courses...');
    this.buildCourseMenu();
    this.bindEvents();
    this.startCourse(COURSES[0], true);

    this.setLoader(100, 'Cleared for takeoff');
    setTimeout(() => {
      this.elLoading.classList.add('hidden');
    }, 320);

    this.lastTime = performance.now();
    this.animate(this.lastTime);
  }

  initRendererAndScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xd98a5b, 0.00105);

    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.5, 2200);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    // Post-processing with controlled UnrealBloomPass (keeps golden rings glowing without washing out sky)
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.4, 0.92);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    // Sunset sky gradient dome (balanced SDR+HDR range so bloom never washes out canyon terrain)
    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    this.sky.visible = false;
    this.scene.add(this.sky);

    this.sunsetDome = new THREE.Mesh(
      new THREE.SphereGeometry(2000, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uSunDir: { value: new THREE.Vector3(0, 0.14, 1).normalize() },
        },
        vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform vec3 uSunDir;
          varying vec3 vDir;
          void main(){
            float h = clamp(vDir.y, -0.2, 1.0);
            vec3 zenith = vec3(0.08, 0.16, 0.36);
            vec3 mid = vec3(0.45, 0.26, 0.38);
            vec3 horiz = vec3(0.92, 0.48, 0.24);
            vec3 col = mix(horiz, mid, smoothstep(-0.02, 0.26, h));
            col = mix(col, zenith, smoothstep(0.22, 0.72, h));
            float sunAmt = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
            col += vec3(1.0, 0.68, 0.32) * pow(sunAmt, 14.0) * 0.55;
            col += vec3(1.15, 0.92, 0.65) * smoothstep(0.996, 0.9992, sunAmt);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    this.scene.add(this.sunsetDome);

    const skyUniforms = this.sky.material.uniforms;
    skyUniforms['turbidity'].value = 8.2;
    skyUniforms['rayleigh'].value = 2.4;
    skyUniforms['mieCoefficient'].value = 0.006;
    skyUniforms['mieDirectionalG'].value = 0.86;

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this.envRT = null;

    // Lights
    this.sunLight = new THREE.DirectionalLight(0xffc68a, 3.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x88b4e6, 0x8f4c2c, 0.85);
    this.scene.add(this.hemiLight);

    this.sunDirection = new THREE.Vector3();
    this.applySkyTheme(this.currentCourse);
  }

  applySkyTheme(course) {
    const phi = THREE.MathUtils.degToRad(90 - course.sunElevation);
    const theta = THREE.MathUtils.degToRad(course.sunAzimuth);
    this.sunDirection.setFromSphericalCoords(1, phi, theta);

    this.sky.material.uniforms['sunPosition'].value.copy(this.sunDirection);
    this.scene.fog.color.setHex(course.fogColor);
    this.scene.fog.density = course.fogDensity;
    this.sunLight.color.setHex(course.sunColor);

    // Bake PMREM environment from Sky
    const skyScene = new THREE.Scene();
    const skyClone = new Sky();
    skyClone.scale.setScalar(1000);
    const u = skyClone.material.uniforms;
    u['turbidity'].value = this.sky.material.uniforms['turbidity'].value;
    u['rayleigh'].value = this.sky.material.uniforms['rayleigh'].value;
    u['mieCoefficient'].value = this.sky.material.uniforms['mieCoefficient'].value;
    u['mieDirectionalG'].value = this.sky.material.uniforms['mieDirectionalG'].value;
    u['sunPosition'].value.copy(this.sunDirection);
    skyScene.add(skyClone);

    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmremGenerator.fromScene(skyScene, 0.04);
    this.scene.environment = this.envRT.texture;
    skyClone.geometry.dispose();
    skyClone.material.dispose();
  }

  initTerrainChunks() {
    const { diffuse, bump } = createSandstoneTextures();
    this.sandstoneMat = new THREE.MeshStandardMaterial({
      map: diffuse,
      bumpMap: bump,
      bumpScale: 1.65,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.04
    });

    this.riverBump = createRiverBumpTexture();
    this.riverMat = new THREE.MeshStandardMaterial({
      color: 0x1e5c6b,
      bumpMap: this.riverBump,
      bumpScale: 0.35,
      metalness: 0.78,
      roughness: 0.14
    });

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const geo = new THREE.PlaneGeometry(CHUNK_WIDTH, CHUNK_LENGTH, CHUNK_SEGS, CHUNK_SEGS);
      geo.rotateX(-Math.PI / 2);
      const vertCount = geo.attributes.position.count;
      const colors = new Float32Array(vertCount * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

      const mesh = new THREE.Mesh(geo, this.sandstoneMat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      this.scene.add(mesh);

      // Glossy canyon floor river ribbon
      const riverGeo = new THREE.PlaneGeometry(34, CHUNK_LENGTH, 8, 32);
      riverGeo.rotateX(-Math.PI / 2);
      const riverMesh = new THREE.Mesh(riverGeo, this.riverMat);
      riverMesh.position.y = RIVER_Y;
      this.scene.add(riverMesh);

      this.chunks.push({
        mesh,
        riverMesh,
        zStart: 0
      });
    }
  }

  populateChunk(chunk, zStart) {
    chunk.zStart = zStart;
    const geo = chunk.mesh.geometry;
    const pos = geo.attributes.position;
    const col = geo.attributes.color;
    const zCenter = zStart - CHUNK_LENGTH * 0.5;

    // Position vertices in world space directly so seams match identically
    const stepX = CHUNK_WIDTH / CHUNK_SEGS;
    const stepZ = CHUNK_LENGTH / CHUNK_SEGS;

    let idx = 0;
    for (let iz = 0; iz <= CHUNK_SEGS; iz++) {
      const wz = zStart - CHUNK_LENGTH + iz * stepZ;
      for (let ix = 0; ix <= CHUNK_SEGS; ix++) {
        const wx = -CHUNK_WIDTH * 0.5 + ix * stepX;
        const wy = getTerrainHeight(wx, wz);
        pos.setXYZ(idx, wx, wy, wz);
        idx++;
      }
    }

    geo.computeVertexNormals();
    const norm = geo.attributes.normal;

    // Vertex colors by elevation & slope
    const cRiver = new THREE.Color(0x526b6d);
    const cTerra = new THREE.Color(0x9b4528);
    const cOchre = new THREE.Color(0xd17e45);
    const cCream = new THREE.Color(0xebd0a2);
    const tmpC = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const ny = norm.getY(i);

      if (y < 1.6) {
        tmpC.copy(cRiver).lerp(cTerra, smoothstep(-1.0, 1.6, y));
      } else if (y < 32) {
        const t = smoothstep(1.6, 32, y);
        tmpC.copy(cTerra).lerp(cOchre, t);
      } else {
        const t = smoothstep(32, 85, y);
        tmpC.copy(cOchre).lerp(cCream, t * 0.78);
      }

      // Sedimentary horizontal strata banding
      const band = 0.5 + 0.5 * Math.sin(y * 0.42);
      if (band > 0.72 && y > 6) {
        tmpC.lerp(cCream, (band - 0.72) * 0.95);
      } else if (band < 0.25 && y > 4) {
        tmpC.multiplyScalar(0.84);
      }

      // Steeper cliffs lean slightly warmer terracotta; flat tops catch warm sunlight
      if (ny < 0.58) {
        tmpC.lerp(cTerra, (0.58 - ny) * 0.5);
      } else if (ny > 0.85 && y > 48) {
        tmpC.lerp(cCream, 0.25);
      }

      col.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
    }

    pos.needsUpdate = true;
    col.needsUpdate = true;
    geo.computeBoundingSphere();

    // Update canyon river ribbon to follow spline
    const rPos = chunk.riverMesh.geometry.attributes.position;
    let rIdx = 0;
    for (let iz = 0; iz <= 32; iz++) {
      const wz = zStart - CHUNK_LENGTH + (iz / 32) * CHUNK_LENGTH;
      const sx = getSplineX(wz);
      for (let ix = 0; ix <= 8; ix++) {
        const localX = -17 + (ix / 8) * 34;
        rPos.setXYZ(rIdx, sx + localX, RIVER_Y, wz);
        rIdx++;
      }
    }
    rPos.needsUpdate = true;
    chunk.riverMesh.geometry.computeBoundingSphere();
    chunk.zCenter = zCenter;
  }

  initMesasAndArches() {
    // 1. Distant Floating Mesas & Hoodoo Spires (InstancedMesh)
    const mesaGeo = new THREE.CylinderGeometry(8, 14, 24, 7, 3);
    const mPos = mesaGeo.attributes.position;
    for (let i = 0; i < mPos.count; i++) {
      const x = mPos.getX(i);
      const y = mPos.getY(i);
      const z = mPos.getZ(i);
      const wobble = 0.84 + 0.32 * Math.sin(x * 0.35 + y * 0.2) * Math.cos(z * 0.35);
      mPos.setXYZ(i, x * wobble, y, z * wobble);
    }
    mesaGeo.computeVertexNormals();

    this.mesaMat = new THREE.MeshStandardMaterial({
      color: 0xc97b4c,
      roughness: 0.88,
      metalness: 0.05
    });

    this.mesaCount = 72;
    this.mesaData = [];
    this.mesaInstanced = new THREE.InstancedMesh(mesaGeo, this.mesaMat, this.mesaCount);
    this.mesaInstanced.frustumCulled = false;
    this.scene.add(this.mesaInstanced);

    // 2. Sculpted Sandstone Rock Arches spanning across the canyon (InstancedMesh)
    const archGeo = new THREE.TorusGeometry(36, 4.4, 8, 22, Math.PI);
    const aPos = archGeo.attributes.position;
    for (let i = 0; i < aPos.count; i++) {
      const vx = aPos.getX(i);
      const vy = aPos.getY(i);
      const vz = aPos.getZ(i);
      const n = 1.0 + 0.16 * Math.sin(vx * 0.18 + vy * 0.25) + 0.1 * Math.cos(vz * 0.4);
      aPos.setXYZ(i, vx * n, vy * (0.95 + 0.08 * n), vz * (1.25 * n));
    }
    archGeo.computeVertexNormals();

    this.archMat = new THREE.MeshStandardMaterial({
      map: this.sandstoneMat.map,
      bumpMap: this.sandstoneMat.bumpMap,
      bumpScale: 1.4,
      color: 0xd48556,
      roughness: 0.85,
      metalness: 0.05
    });

    this.archCount = 14;
    this.archData = [];
    this.archInstanced = new THREE.InstancedMesh(archGeo, this.archMat, this.archCount);
    this.archInstanced.castShadow = true;
    this.archInstanced.receiveShadow = true;
    this.archInstanced.frustumCulled = false;
    this.scene.add(this.archInstanced);
  }

  resetMesasAndArches() {
    // Populate mesas along canyon rims & floating distant monoliths
    this.mesaData = [];
    for (let i = 0; i < this.mesaCount; i++) {
      const z = 120 - i * 28;
      this.mesaData.push(this.makeMesaEntry(z, i));
    }
    this.syncMesaInstances();

    // Populate rock arches along canyon spline
    this.archData = [];
    const archStep = 240 + (this.currentCourse.archFreq - 2) * 90;
    for (let i = 0; i < this.archCount; i++) {
      const z = -220 - i * archStep;
      this.archData.push(this.makeArchEntry(z, i));
    }
    this.syncArchInstances();
  }

  makeMesaEntry(z, seed) {
    const side = seed % 2 === 0 ? 1 : -1;
    const isFloating = seed % 5 === 0;
    const sx = getSplineX(z);
    const offset = isFloating
      ? side * (120 + ((seed * 37) % 110))
      : side * (88 + ((seed * 29) % 125));
    const x = sx + offset;
    const groundY = getTerrainHeight(x, z);
    const y = isFloating ? groundY + 26 + ((seed * 19) % 42) : groundY + 6;
    const scaleX = isFloating ? 1.1 + ((seed * 7) % 10) * 0.12 : 0.8 + ((seed * 13) % 10) * 0.15;
    const scaleY = isFloating ? 0.55 + ((seed * 5) % 8) * 0.08 : 1.0 + ((seed * 11) % 10) * 0.22;
    return { x, y, z, scaleX, scaleY, rotY: (seed * 1.3) % (Math.PI * 2), isFloating };
  }

  syncMesaInstances() {
    for (let i = 0; i < this.mesaCount; i++) {
      const m = this.mesaData[i];
      this._dummy.position.set(m.x, m.y, m.z);
      this._dummy.rotation.set(0, m.rotY, 0);
      this._dummy.scale.set(m.scaleX, m.scaleY, m.scaleX);
      this._dummy.updateMatrix();
      this.mesaInstanced.setMatrixAt(i, this._dummy.matrix);
    }
    this.mesaInstanced.instanceMatrix.needsUpdate = true;
  }

  makeArchEntry(z, seed) {
    const sx = getSplineX(z);
    const slope = getSplineSlope(z);
    const rotY = -Math.atan(slope);
    const spanScale = 0.95 + ((seed * 17) % 7) * 0.08;
    const heightScale = 0.92 + ((seed * 11) % 6) * 0.1;
    return { x: sx, y: 12, z, rotY, spanScale, heightScale };
  }

  syncArchInstances() {
    for (let i = 0; i < this.archCount; i++) {
      const a = this.archData[i];
      this._dummy.position.set(a.x, a.y, a.z);
      this._dummy.rotation.set(0, a.rotY, 0);
      this._dummy.scale.set(a.spanScale, a.heightScale, 1.0);
      this._dummy.updateMatrix();
      this.archInstanced.setMatrixAt(i, this._dummy.matrix);
    }
    this.archInstanced.instanceMatrix.needsUpdate = true;
  }

  initDustMotes() {
    const count = 900;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 180;
      positions[i * 3 + 1] = Math.random() * 90 + 4;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 200;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      color: 0xffe0a8,
      size: 0.65,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    this.scene.add(this.dustPoints);
  }

  initGliderAndGhost() {
    this.glider = buildDeltaGlider(false);
    this.scene.add(this.glider.root);

    this.leftContrail = new ContrailRibbon(this.scene, 50);
    this.rightContrail = new ContrailRibbon(this.scene, 50);

    this.ghost = buildDeltaGlider(true);
    this.ghost.root.visible = false;
    this.scene.add(this.ghost.root);
  }

  initParticlePool() {
    const maxP = 280;
    const positions = new Float32Array(maxP * 3);
    const colors = new Float32Array(maxP * 3);
    for (let i = 0; i < maxP; i++) {
      positions[i * 3 + 1] = -9999;
      this.burstParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        color: new THREE.Color(),
        life: 0,
        maxLife: 1
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 1.35,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.particleMesh = new THREE.Points(geo, mat);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
  }

  spawnBurst(origin, count, colorHex, speedScale = 14) {
    let spawned = 0;
    const baseCol = new THREE.Color(colorHex);
    for (let i = 0; i < this.burstParticles.length && spawned < count; i++) {
      const p = this.burstParticles[i];
      if (!p.active) {
        p.active = true;
        p.pos.copy(origin);
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const spd = speedScale * (0.45 + Math.random() * 0.9);
        p.vel.set(
          Math.sin(phi) * Math.cos(theta) * spd,
          Math.sin(phi) * Math.sin(theta) * spd,
          Math.cos(phi) * spd
        );
        p.color.copy(baseCol);
        p.life = 0.65 + Math.random() * 0.55;
        p.maxLife = p.life;
        spawned++;
      }
    }
  }

  initRingAndThermalTemplates() {
    this.ringOuterGeo = new THREE.TorusGeometry(8.5, 0.52, 12, 36);
    this.ringInnerGeo = new THREE.TorusGeometry(7.7, 0.2, 8, 32);

    this.goldRingMat = new THREE.MeshStandardMaterial({
      color: 0xf7c55a,
      emissive: 0xd9841e,
      emissiveIntensity: 0.75,
      metalness: 0.86,
      roughness: 0.22
    });

    this.goldGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffe9a6,
      emissive: 0xffca52,
      emissiveIntensity: 2.2,
      roughness: 0.2
    });

    this.cyanRingMat = new THREE.MeshStandardMaterial({
      color: 0x42f0ff,
      emissive: 0x1eb6d9,
      emissiveIntensity: 0.9,
      metalness: 0.8,
      roughness: 0.2
    });

    this.cyanGlowMat = new THREE.MeshStandardMaterial({
      color: 0xb8fcff,
      emissive: 0x42f0ff,
      emissiveIntensity: 2.6,
      roughness: 0.15
    });

    this.thermalTex = createThermalTexture();
    this.thermalGeo = new THREE.CylinderGeometry(11.5, 13.5, 120, 18, 1, true);
    this.thermalMat = new THREE.MeshBasicMaterial({
      map: this.thermalTex,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
  }

  clearCourseObjects() {
    for (const r of this.rings) {
      this.scene.remove(r.group);
    }
    this.rings = [];

    for (const t of this.thermals) {
      this.scene.remove(t.group);
    }
    this.thermals = [];
  }

  spawnRingAndThermal(idx, z) {
    const c = this.currentCourse;
    const sx = getSplineX(z);
    const slope = getSplineSlope(z);

    // Alternating slalom offset
    const slalomSign = idx % 2 === 0 ? 1 : -1;
    const escalation = c.endless ? Math.min(1.5, 1 + idx * 0.015) : 1.0;
    const offset = slalomSign * c.slalomAmp * escalation * (0.55 + 0.45 * Math.sin(idx * 1.7));
    const rx = sx + offset;
    const groundY = Math.max(RIVER_Y, getTerrainHeight(rx, z));
    const altWave = Math.sin(idx * 0.85) * 9;
    const ry = groundY + c.altBias + altWave;

    const isSuper = idx > 0 && idx % 4 === 0;
    const group = new THREE.Group();
    const outer = new THREE.Mesh(this.ringOuterGeo, isSuper ? this.cyanRingMat : this.goldRingMat);
    const inner = new THREE.Mesh(this.ringInnerGeo, isSuper ? this.cyanGlowMat : this.goldGlowMat);
    group.add(outer);
    group.add(inner);
    group.position.set(rx, ry, z);
    group.rotation.y = -Math.atan(slope);
    this.scene.add(group);

    this.rings.push({
      index: idx,
      group,
      outer,
      inner,
      pos: new THREE.Vector3(rx, ry, z),
      radius: 9.8,
      isSuper,
      cleared: false,
      missed: false,
      flash: 0
    });

    // Spawn thermal updraft column periodically ahead of high rings
    if (idx % c.thermalFreq === 1) {
      const tz = z + c.ringSpacing * 0.48;
      const tx = getSplineX(tz) + (slalomSign * -6);
      const tGround = Math.max(RIVER_Y, getTerrainHeight(tx, tz));
      const tGroup = new THREE.Group();
      const cyl = new THREE.Mesh(this.thermalGeo, this.thermalMat);
      cyl.position.y = 60;
      tGroup.add(cyl);

      // Rising luminous particle rings inside thermal
      const pCount = 36;
      const pPos = new Float32Array(pCount * 3);
      for (let k = 0; k < pCount; k++) {
        const ang = (k / pCount) * Math.PI * 2 * 3;
        const rad = 3 + (k % 5) * 2.1;
        pPos[k * 3] = Math.cos(ang) * rad;
        pPos[k * 3 + 1] = (k / pCount) * 110;
        pPos[k * 3 + 2] = Math.sin(ang) * rad;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
      const pMat = new THREE.PointsMaterial({
        color: 0x7ef7ff,
        size: 1.15,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const pMesh = new THREE.Points(pGeo, pMat);
      tGroup.add(pMesh);

      tGroup.position.set(tx, tGround - 2, tz);
      this.scene.add(tGroup);

      this.thermals.push({
        group: tGroup,
        particles: pMesh,
        x: tx,
        z: tz,
        baseY: tGround,
        radius: 14.5
      });
    }
  }

  // ============================================================================
  // Course Start / Reset
  // ============================================================================
  startCourse(course, keepAutopilot = false) {
    this.currentCourse = course;
    this.applySkyTheme(course);
    this.clearCourseObjects();

    this.state = 'flying';
    this.slowMoTimer = 0;
    this.crashModalDelay = 0;
    this.shakeAmount = 0;
    this.nearMissCooldown = 0;
    this.thermalCalloutCooldown = 0;
    this.autopilot = keepAutopilot;

    // Position glider above canyon spline at z = 0
    const startX = getSplineX(0);
    const startGround = Math.max(RIVER_Y, getTerrainHeight(startX, 0));
    this.gliderPos.set(startX, startGround + 34, 0);
    this.speed = 30.5; // ~59 kt
    this.yaw = -Math.atan(getSplineSlope(0));
    this.pitch = -0.02;
    this.roll = 0;
    this.gliderVel.set(-Math.sin(this.yaw) * this.speed, 0, -Math.cos(this.yaw) * this.speed);

    this.boost = 100;
    this.score = 0;
    this.streak = 1;
    this.maxStreak = 1;
    this.ringsCleared = 0;
    this.distanceFlown = 0;

    // Reset chunks from z = +320 forward to z = -1600
    for (let i = 0; i < CHUNK_COUNT; i++) {
      const zStart = CHUNK_LENGTH - i * CHUNK_LENGTH;
      this.populateChunk(this.chunks[i], zStart);
    }

    this.resetMesasAndArches();

    // Spawn initial rings
    this.ringIndexCounter = 0;
    this.nextRingZ = -170;
    const initialCount = course.endless ? 14 : course.rings;
    for (let i = 0; i < initialCount; i++) {
      this.spawnRingAndThermal(this.ringIndexCounter++, this.nextRingZ);
      this.nextRingZ -= course.ringSpacing;
    }

    // Load best ghost for this course
    this.runSamples = [];
    this.nextSampleZ = -20;
    const rec = this.records[course.id];
    this.bestGhostSamples = rec && Array.isArray(rec.ghost) && rec.ghost.length > 2 ? rec.ghost : null;
    this.ghost.root.visible = Boolean(this.bestGhostSamples);

    // Sync glider & camera immediately
    this.syncGliderVisuals(0, 0, false);
    this.glider.root.updateMatrixWorld(true);
    const lt = this.glider.leftTipAnchor.getWorldPosition(this._tmpV1);
    const rt = this.glider.rightTipAnchor.getWorldPosition(this._tmpV2);
    this.leftContrail.reset(lt);
    this.rightContrail.reset(rt);

    this._camPos.set(this.gliderPos.x, this.gliderPos.y + 5.5, this.gliderPos.z + 15.5);
    this._camLook.set(this.gliderPos.x, this.gliderPos.y + 1.2, this.gliderPos.z - 20);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);

    this.elEndModal.classList.remove('open');
    this.elCourseModal.classList.remove('open');
    this.menuOpen = false;
    this.elStall.style.display = 'none';
    this.elAutopilot.classList.toggle('hidden', !this.autopilot);
    this.updateHUD();
  }

  // ============================================================================
  // UI & Event Binding
  // ============================================================================
  buildCourseMenu() {
    this.elCourseGrid.innerHTML = '';
    for (const c of COURSES) {
      const rec = this.records[c.id] || {};
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'course-item' + (c.id === this.currentCourse.id ? ' selected' : '');
      const medalText = rec.medal ? rec.medal.toUpperCase() : 'NO MEDAL';
      const bestText = rec.bestScore ? `${rec.bestScore.toLocaleString()} PTS` : 'UNPLAYED';
      btn.innerHTML = `
        <h3>${c.name}</h3>
        <p>${c.desc}</p>
        <div class="course-stats">
          <span>${c.endless ? 'ENDLESS' : c.rings + ' RINGS'}</span>
          <span>${bestText} | ${medalText}</span>
        </div>
      `;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.updateMuteBtn();
        this.startCourse(c, false);
        this.buildCourseMenu();
      });
      this.elCourseGrid.appendChild(btn);
    }
  }

  updateMuteBtn() {
    this.elBtnMute.textContent = this.audio.muted ? 'Audio: Off' : 'Audio: On';
    this.elBtnMute.classList.toggle('active', !this.audio.muted);
  }

  showCallout(text, tone = 'gold') {
    const el = document.createElement('div');
    el.className = `callout-msg ${tone}`;
    el.textContent = text;
    this.elCallouts.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 1200);
  }

  disengageAutopilot() {
    if (this.autopilot) {
      this.autopilot = false;
      this.elAutopilot.classList.add('hidden');
    }
  }

  bindEvents() {
    window.addEventListener('resize', () => this.onResize());

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.paused = true;
        this.audio.setPaused(true);
      } else {
        this.paused = false;
        this.lastTime = performance.now();
        this.audio.setPaused(false);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.showDebug = !this.showDebug;
        this.elDebug.style.display = this.showDebug ? 'block' : 'none';
        return;
      }
      if (e.code === 'F9') {
        e.preventDefault();
        this.captureScreenshot();
        return;
      }
      if (e.code === 'KeyR') {
        this.audio.unlock();
        this.updateMuteBtn();
        this.startCourse(this.currentCourse, false);
        return;
      }
      if (e.code === 'KeyM') {
        this.audio.setMuted(!this.audio.muted);
        this.updateMuteBtn();
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        this.toggleCourseMenu();
        return;
      }

      this.keys[e.code] = true;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        this.audio.unlock();
        this.updateMuteBtn();
        this.disengageAutopilot();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    // Mouse steering & boost on canvas
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      if (!this.mouseActive && (Math.abs(nx) > 0.08 || Math.abs(ny) > 0.08)) {
        this.mouseActive = true;
      }
      this.mouseX = THREE.MathUtils.clamp(nx, -1, 1);
      this.mouseY = THREE.MathUtils.clamp(ny, -1, 1);
      if (this.mouseActive && !this.menuOpen) {
        this.disengageAutopilot();
      }
    });

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      this.audio.unlock();
      this.updateMuteBtn();
      this.disengageAutopilot();
      this.mouseBoost = true;
    });

    window.addEventListener('pointerup', () => {
      this.mouseBoost = false;
    });

    // HUD buttons
    this.elBtnMute.addEventListener('click', () => {
      this.audio.setMuted(!this.audio.muted);
      this.updateMuteBtn();
    });

    document.getElementById('btn-courses').addEventListener('click', () => this.toggleCourseMenu());
    document.getElementById('btn-close-courses').addEventListener('click', () => this.toggleCourseMenu(false));
    document.getElementById('btn-retry').addEventListener('click', () => {
      this.audio.unlock();
      this.updateMuteBtn();
      this.startCourse(this.currentCourse, false);
    });
    document.getElementById('btn-end-retry').addEventListener('click', () => {
      this.startCourse(this.currentCourse, false);
    });
    document.getElementById('btn-end-courses').addEventListener('click', () => {
      this.elEndModal.classList.remove('open');
      this.toggleCourseMenu(true);
    });

    // Mobile Touch Pad & Boost
    if (window.matchMedia('(pointer: coarse)').matches) {
      this.elTouchControls.classList.add('visible');
    }
    window.addEventListener('touchstart', () => {
      this.elTouchControls.classList.add('visible');
      this.audio.unlock();
      this.updateMuteBtn();
    }, { once: true, passive: true });

    const pad = document.getElementById('touch-pad');
    const knob = document.getElementById('touch-knob');
    let padPointerId = null;

    const updatePad = (clientX, clientY) => {
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = rect.width * 0.42;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.touchSteerX = dx / maxR;
      this.touchSteerY = dy / maxR;
      this.disengageAutopilot();
    };

    pad.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      padPointerId = e.pointerId;
      pad.setPointerCapture(e.pointerId);
      updatePad(e.clientX, e.clientY);
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== padPointerId) return;
      updatePad(e.clientX, e.clientY);
    });
    const endPad = (e) => {
      if (e.pointerId !== padPointerId) return;
      padPointerId = null;
      knob.style.transform = 'translate(0px, 0px)';
      this.touchSteerX = 0;
      this.touchSteerY = 0;
    };
    pad.addEventListener('pointerup', endPad);
    pad.addEventListener('pointercancel', endPad);

    const tBoost = document.getElementById('touch-boost');
    tBoost.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.touchBoost = true;
      tBoost.classList.add('pressed');
      this.disengageAutopilot();
    });
    const endBoost = () => {
      this.touchBoost = false;
      tBoost.classList.remove('pressed');
    };
    tBoost.addEventListener('pointerup', endBoost);
    tBoost.addEventListener('pointercancel', endBoost);
  }

  toggleCourseMenu(forceState = null) {
    const next = forceState !== null ? forceState : !this.menuOpen;
    this.menuOpen = next;
    if (next) {
      this.buildCourseMenu();
      this.elCourseModal.classList.add('open');
      this.audio.setPaused(true);
    } else {
      this.elCourseModal.classList.remove('open');
      this.lastTime = performance.now();
      this.audio.setPaused(false);
    }
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  }

  // F9: 1280x720 WebP Screenshot right after render
  captureScreenshot() {
    const prevW = window.innerWidth;
    const prevH = window.innerHeight;
    const prevDpr = this.renderer.getPixelRatio();

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(1280, 720, false);
    this.composer.setSize(1280, 720);
    this.bloomPass.setSize(1280, 720);
    this.camera.aspect = 1280 / 720;
    this.camera.updateProjectionMatrix();

    this.composer.render();

    this.renderer.domElement.toBlob((blob) => {
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `aether-canyon-glider-${this.currentCourse.id}.webp`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        this.showCallout('SAVED 1280x720 WEBP', 'cyan');
      }
    }, 'image/webp', 0.92);

    // Restore viewport
    this.renderer.setPixelRatio(prevDpr);
    this.renderer.setSize(prevW, prevH);
    this.composer.setSize(prevW, prevH);
    this.bloomPass.setSize(prevW, prevH);
    this.camera.aspect = prevW / prevH;
    this.camera.updateProjectionMatrix();
  }

  // ============================================================================
  // Flight Physics, Autopilot & World Updates
  // ============================================================================
  computeAutopilotInputs() {
    // Find nearest upcoming uncleared ring
    let targetZ = this.gliderPos.z - 85;
    let targetX = getSplineX(targetZ);
    let targetY = Math.max(RIVER_Y, getTerrainHeight(targetX, targetZ)) + 26;

    for (const r of this.rings) {
      if (!r.cleared && !r.missed && r.pos.z < this.gliderPos.z - 8) {
        targetX = r.pos.x;
        targetY = r.pos.y;
        targetZ = r.pos.z;
        break;
      }
    }

    const dx = targetX - this.gliderPos.x;
    const dz = Math.max(25, this.gliderPos.z - targetZ);
    const desiredYaw = -Math.atan2(dx, dz * 0.85);
    const yawErr = THREE.MathUtils.clamp(desiredYaw - this.yaw, -0.8, 0.8);
    const rollInput = THREE.MathUtils.clamp(-yawErr * 1.45, -0.7, 0.7);

    const safeFloor = Math.max(RIVER_Y, getTerrainHeight(this.gliderPos.x, this.gliderPos.z - 24)) + 16;
    const aimY = Math.max(targetY, safeFloor);
    const dy = aimY - this.gliderPos.y;
    const pitchInput = THREE.MathUtils.clamp(dy * 0.045, -0.55, 0.55);

    return { rollInput, pitchInput, boostInput: this.speed < 27 };
  }

  updateFlight(dt) {
    let rollInput = 0;
    let pitchInput = 0;
    let boostInput = false;

    if (this.autopilot) {
      const auto = this.computeAutopilotInputs();
      rollInput = auto.rollInput;
      pitchInput = auto.pitchInput;
      boostInput = auto.boostInput;
    } else {
      // Keyboard steering
      const kLeft = this.keys['KeyA'] || this.keys['ArrowLeft'];
      const kRight = this.keys['KeyD'] || this.keys['ArrowRight'];
      const kUp = this.keys['KeyW'] || this.keys['ArrowUp'];
      const kDown = this.keys['KeyS'] || this.keys['ArrowDown'];

      const kbRoll = (kRight ? 1 : 0) - (kLeft ? 1 : 0);
      const kbPitch = (kDown ? 1 : 0) - (kUp ? 1 : 0);

      if (kbRoll !== 0 || kbPitch !== 0) {
        rollInput = kbRoll;
        pitchInput = kbPitch;
      } else if (Math.abs(this.touchSteerX) > 0.04 || Math.abs(this.touchSteerY) > 0.04) {
        rollInput = this.touchSteerX;
        pitchInput = -this.touchSteerY;
      } else if (this.mouseActive) {
        rollInput = this.mouseX;
        pitchInput = -this.mouseY;
      }

      boostInput = Boolean(
        this.keys['Space'] ||
        this.keys['ShiftLeft'] ||
        this.keys['ShiftRight'] ||
        this.mouseBoost ||
        this.touchBoost
      );
    }

    // Smooth bank & pitch response
    const targetRoll = -rollInput * MAX_ROLL;
    const targetPitch = THREE.MathUtils.clamp(pitchInput * MAX_PITCH, -MAX_PITCH, MAX_PITCH);

    this.roll = THREE.MathUtils.lerp(this.roll, targetRoll, Math.min(1, dt * 6.2));
    this.pitch = THREE.MathUtils.lerp(this.pitch, targetPitch, Math.min(1, dt * 5.2));
    this.pitch = THREE.MathUtils.clamp(this.pitch, -MAX_PITCH, MAX_PITCH);

    // Boost logic
    const isBoosting = boostInput && this.boost > 2;
    if (isBoosting) {
      this.boost = Math.max(0, this.boost - 28 * dt);
    } else {
      this.boost = Math.min(100, this.boost + 6.5 * dt);
    }

    // Real aerodynamics: gravity energy exchange, drag, lift ~ v^2, bank-to-turn
    const gravityAccel = -Math.sin(this.pitch) * 14.8;
    const boostAccel = isBoosting ? 24.0 : 0.0;
    const bankDrag = Math.abs(Math.sin(this.roll)) * 2.2;
    const aeroDrag = 0.0044 * this.speed * this.speed + bankDrag;

    this.speed += (gravityAccel + boostAccel - aeroDrag + 3.6) * dt;
    this.speed = THREE.MathUtils.clamp(this.speed, 11.5, 58.0);

    // Stall check (< 32 kt)
    const stalling = this.speed < STALL_MPS;
    if (stalling) {
      // Gentle stall nose-drop & buffet
      this.pitch = THREE.MathUtils.clamp(this.pitch - 0.55 * dt, -MAX_PITCH, MAX_PITCH);
      this.shakeAmount = Math.max(this.shakeAmount, 0.14);
    }
    this.elStall.style.display = stalling && this.state === 'flying' ? 'block' : 'none';

    // Bank-to-turn yaw rate
    const turnRate = Math.sin(this.roll) * (0.88 + 10.5 / Math.max(this.speed, 15));
    this.yaw += turnRate * dt;

    // Gentle canyon corridor sanity clamp so glider always advances along -Z
    const maxYaw = 1.12;
    this.yaw = THREE.MathUtils.clamp(this.yaw, -maxYaw, maxYaw);

    // Check thermal updraft columns
    let thermalLift = 0;
    for (const t of this.thermals) {
      const dx = this.gliderPos.x - t.x;
      const dz = this.gliderPos.z - t.z;
      if (dx * dx + dz * dz < t.radius * t.radius && this.gliderPos.y < t.baseY + 118) {
        thermalLift = 11.5;
        this.boost = Math.min(100, this.boost + 14 * dt);
        if (this.thermalCalloutCooldown <= 0) {
          this.thermalCalloutCooldown = 2.0;
          this.showCallout('THERMAL UPDRAFT +LIFT', 'cyan');
          this.audio.playThermal();
        }
        break;
      }
    }
    this.thermalCalloutCooldown = Math.max(0, this.thermalCalloutCooldown - dt);

    // Lift proportional to speed^2 (frame-rate independent vertical rate)
    const liftRatio = (this.speed * this.speed) / (28.0 * 28.0);
    const liftForce = 9.81 * Math.min(1.55, liftRatio) * Math.cos(this.roll * 0.55);
    const netVerticalRate = (liftForce - 9.81) * 0.65 + thermalLift;

    // Velocity vector
    const cosPitch = Math.cos(this.pitch);
    const fwdX = -Math.sin(this.yaw) * cosPitch;
    const fwdY = Math.sin(this.pitch);
    const fwdZ = -Math.cos(this.yaw) * cosPitch;

    this.gliderVel.set(
      fwdX * this.speed,
      fwdY * this.speed + netVerticalRate,
      fwdZ * this.speed
    );

    this.gliderPos.addScaledVector(this.gliderVel, dt);
    this.gliderPos.y = Math.min(this.gliderPos.y, 165);

    this.distanceFlown = Math.max(this.distanceFlown, -this.gliderPos.z);

    // Record ghost trajectory samples every 20m
    if (this.gliderPos.z <= this.nextSampleZ) {
      this.nextSampleZ -= 20;
      this.runSamples.push([
        Math.round(this.gliderPos.z),
        Number(this.gliderPos.x.toFixed(1)),
        Number(this.gliderPos.y.toFixed(1)),
        Number(this.roll.toFixed(2)),
        Number(this.pitch.toFixed(2))
      ]);
    }

    // Terrain heightfield collision & near-miss wall bonus
    this.checkTerrainAndNearMiss(dt);

    // Ring checks & endless spawning
    this.checkRings(dt);

    // Update audio
    this.audio.update(this.speed, this.roll, isBoosting, stalling, dt);

    // Update glider visuals & contrails
    this.syncGliderVisuals(rollInput, pitchInput, isBoosting);
    this.updateGhost();
  }

  checkTerrainAndNearMiss(dt) {
    const gx = this.gliderPos.x;
    const gy = this.gliderPos.y;
    const gz = this.gliderPos.z;

    const hCenter = Math.max(RIVER_Y, getTerrainHeight(gx, gz));
    const hLeft = Math.max(RIVER_Y, getTerrainHeight(gx - 3.4, gz));
    const hRight = Math.max(RIVER_Y, getTerrainHeight(gx + 3.4, gz));
    const maxGround = Math.max(hCenter, hLeft, hRight);

    if (gy - 0.9 <= maxGround) {
      this.triggerCrash();
      return;
    }

    // Near-miss canyon wall / river skim check
    this.nearMissCooldown = Math.max(0, this.nearMissCooldown - dt);
    if (this.nearMissCooldown <= 0 && this.speed > 20.5 && !this.autopilot) {
      const hWallL = getTerrainHeight(gx - 9.5, gz);
      const hWallR = getTerrainHeight(gx + 9.5, gz);
      const floorClear = gy - hCenter;
      const wallClose = (hWallL > gy - 2.0) || (hWallR > gy - 2.0);

      if (floorClear < 6.8 || wallClose) {
        this.nearMissCooldown = 1.65;
        const pts = wallClose ? 220 : 160;
        this.score += pts;
        this.boost = Math.min(100, this.boost + 14);
        this.shakeAmount = Math.max(this.shakeAmount, 0.32);
        this.showCallout(wallClose ? `+${pts} WALL GRAZE` : `+${pts} CANYON SKIM`, 'cyan');
        this.audio.playNearMiss();
        this.spawnBurst(this.gliderPos, 18, 0x42f0ff, 12);
      }
    }
  }

  checkRings(dt) {
    for (const r of this.rings) {
      r.outer.rotation.z += dt * (r.isSuper ? 1.4 : 0.8);
      r.inner.rotation.z -= dt * 1.1;

      if (r.flash > 0) {
        r.flash = Math.max(0, r.flash - dt * 2.5);
        const s = 1.0 + (1.0 - r.flash) * 0.9;
        r.group.scale.setScalar(s);
        r.group.visible = r.flash > 0.05;
        continue;
      }

      if (r.cleared || r.missed) continue;

      const dist = this.gliderPos.distanceTo(r.pos);
      if (dist < r.radius) {
        r.cleared = true;
        r.flash = 1.0;
        this.ringsCleared++;
        const base = r.isSuper ? 450 : 250;
        const gained = base * this.streak;
        this.score += gained;
        this.streak = Math.min(8, this.streak + 1);
        this.maxStreak = Math.max(this.maxStreak, this.streak);
        this.boost = Math.min(100, this.boost + (r.isSuper ? 35 : 18));
        if (r.isSuper) {
          this.speed = Math.min(58, this.speed + 6);
          this.shakeAmount = Math.max(this.shakeAmount, 0.25);
        }
        this.showCallout(
          `+${gained} ${r.isSuper ? 'AETHER RING' : 'GOLDEN RING'} (x${this.streak})`,
          r.isSuper ? 'cyan' : 'gold'
        );
        this.audio.playRingChime(this.streak, r.isSuper);
        this.spawnBurst(r.pos, 42, r.isSuper ? 0x42f0ff : 0xffd260, 18);
      } else if (this.gliderPos.z < r.pos.z - 16) {
        r.missed = true;
        if (this.streak > 1) {
          this.streak = 1;
        }
      }
    }

    // Spawn more rings in Endless Canyon
    if (this.currentCourse.endless) {
      while (this.nextRingZ > this.gliderPos.z - 1400) {
        this.spawnRingAndThermal(this.ringIndexCounter++, this.nextRingZ);
        this.nextRingZ -= this.currentCourse.ringSpacing;
      }
      // Clean up far-behind rings
      while (this.rings.length > 20 && this.rings[0].pos.z > this.gliderPos.z + 120) {
        const old = this.rings.shift();
        this.scene.remove(old.group);
      }
      while (this.thermals.length > 12 && this.thermals[0].z > this.gliderPos.z + 120) {
        const oldT = this.thermals.shift();
        this.scene.remove(oldT.group);
      }
    } else if (this.rings.length > 0) {
      // Check course completion once past final ring
      const lastRing = this.rings[this.rings.length - 1];
      if (this.gliderPos.z < lastRing.pos.z - 35) {
        this.triggerCourseComplete();
      }
    }
  }

  triggerCrash() {
    if (this.state !== 'flying') return;
    this.state = 'crashed';
    this.slowMoTimer = 1.45;
    this.crashModalDelay = 1.05;
    this.shakeAmount = 1.15;
    this.elStall.style.display = 'none';
    this.audio.playCrash();
    this.spawnBurst(this.gliderPos, 85, 0xff9442, 24);
    this.spawnBurst(this.gliderPos, 45, 0x42f0ff, 18);
    this.glider.root.visible = false;
    this.saveCourseRecord(false);
  }

  triggerCourseComplete() {
    if (this.state !== 'flying') return;
    this.state = 'finished';
    this.elStall.style.display = 'none';
    this.audio.playRingChime(8, true);
    this.saveCourseRecord(true);
    this.openEndModal(true);
  }

  getEarnedMedal(score) {
    const m = this.currentCourse.medals;
    if (score >= m.gold) return 'Gold';
    if (score >= m.silver) return 'Silver';
    if (score >= m.bronze) return 'Bronze';
    return null;
  }

  saveCourseRecord(completed) {
    const id = this.currentCourse.id;
    const prev = this.records[id] || { bestScore: 0, bestDist: 0, medal: null, ghost: null };
    const isNewBest = this.score > prev.bestScore;
    const medal = this.getEarnedMedal(this.score);
    const medalRank = { Bronze: 1, Silver: 2, Gold: 3 };
    const bestMedal =
      (medal && (!prev.medal || medalRank[medal] > medalRank[prev.medal])) ? medal : prev.medal;

    this.records[id] = {
      bestScore: Math.max(prev.bestScore, this.score),
      bestDist: Math.max(prev.bestDist, Math.round(this.distanceFlown)),
      medal: bestMedal,
      ghost: isNewBest && this.runSamples.length > 3 ? this.runSamples.slice(0, 260) : prev.ghost
    };
    safeSaveRecords(this.records);
    this.isNewBestRun = isNewBest && completed;
  }

  openEndModal(completed) {
    const rec = this.records[this.currentCourse.id] || { bestScore: this.score };
    const medal = this.getEarnedMedal(this.score);
    const statusEl = document.getElementById('end-status');
    statusEl.textContent = completed ? 'COURSE COMPLETE' : 'CANYON IMPACT';
    statusEl.className = 'end-status ' + (completed ? 'complete' : 'crash');

    document.getElementById('end-medal').textContent = medal
      ? `${medal.toUpperCase()} MEDAL EARNED`
      : `TARGET BRONZE: ${this.currentCourse.medals.bronze.toLocaleString()} PTS`;
    document.getElementById('end-score').textContent = this.score.toLocaleString();
    document.getElementById('end-best').textContent = (rec.bestScore || 0).toLocaleString();
    document.getElementById('end-rings').textContent = this.currentCourse.endless
      ? `${this.ringsCleared}`
      : `${this.ringsCleared} / ${this.currentCourse.rings}`;
    document.getElementById('end-dist').textContent = `${Math.round(this.distanceFlown).toLocaleString()} m`;

    this.elEndModal.classList.add('open');
  }

  syncGliderVisuals(rollInput, pitchInput, isBoosting) {
    this.glider.root.visible = this.state !== 'crashed';
    this.glider.root.position.copy(this.gliderPos);
    this.glider.root.rotation.order = 'YXZ';
    this.glider.root.rotation.set(this.pitch, this.yaw, this.roll);

    // Articulated elevons
    this.glider.leftElevon.rotation.x = pitchInput * 0.42 + rollInput * 0.38;
    this.glider.rightElevon.rotation.x = pitchInput * 0.42 - rollInput * 0.38;

    // Boost thruster plume
    const plumeScale = isBoosting ? 1.45 + Math.sin(this.elapsed * 45) * 0.2 : 0.45;
    this.glider.thrusterCone.scale.set(isBoosting ? 1.3 : 0.7, isBoosting ? 1.3 : 0.7, plumeScale);
    if (this.glider.thrusterLight) {
      this.glider.thrusterLight.intensity = isBoosting ? 7.0 : 2.2;
    }

    // Wingtip contrails
    if (this.state !== 'crashed') {
      this.glider.root.updateMatrixWorld(true);
      const rightVec = this._tmpV3.set(1, 0, 0).applyQuaternion(this.glider.root.quaternion);
      const lt = this.glider.leftTipAnchor.getWorldPosition(this._tmpV1);
      const rt = this.glider.rightTipAnchor.getWorldPosition(this._tmpV2);
      const boostFac = isBoosting ? 1.0 : Math.abs(this.roll) / MAX_ROLL * 0.55;
      this.leftContrail.update(lt, rightVec, boostFac);
      this.rightContrail.update(rt, rightVec, boostFac);
    }
  }

  updateGhost() {
    if (!this.bestGhostSamples || this.bestGhostSamples.length < 2) {
      this.ghost.root.visible = false;
      return;
    }
    const z = this.gliderPos.z;
    const arr = this.bestGhostSamples;
    if (z > arr[0][0] || z < arr[arr.length - 1][0]) {
      this.ghost.root.visible = false;
      return;
    }
    // Binary/linear search segment
    let idx = 0;
    while (idx < arr.length - 2 && arr[idx + 1][0] > z) {
      idx++;
    }
    const a = arr[idx];
    const b = arr[idx + 1];
    const t = THREE.MathUtils.clamp((z - a[0]) / (b[0] - a[0] || -1), 0, 1);
    this.ghost.root.visible = true;
    this.ghost.root.position.set(
      THREE.MathUtils.lerp(a[1], b[1], t),
      THREE.MathUtils.lerp(a[2], b[2], t),
      z - 2.5
    );
    this.ghost.root.rotation.order = 'YXZ';
    this.ghost.root.rotation.set(
      THREE.MathUtils.lerp(a[4], b[4], t),
      0,
      THREE.MathUtils.lerp(a[3], b[3], t)
    );
  }

  updateWorldStreaming(dt) {
    // Recycle terrain chunks behind glider
    let minZStart = Infinity;
    for (const ch of this.chunks) {
      if (ch.zStart < minZStart) minZStart = ch.zStart;
    }
    for (const ch of this.chunks) {
      if (ch.zStart - CHUNK_LENGTH > this.gliderPos.z + CHUNK_LENGTH * 0.55) {
        minZStart -= CHUNK_LENGTH;
        this.populateChunk(ch, minZStart);
      }
    }

    // Recycle distant mesas ahead
    let mesasDirty = false;
    let farMesaZ = Infinity;
    for (const m of this.mesaData) {
      if (m.z < farMesaZ) farMesaZ = m.z;
    }
    for (let i = 0; i < this.mesaCount; i++) {
      if (this.mesaData[i].z > this.gliderPos.z + 140) {
        farMesaZ -= 28;
        this.mesaData[i] = this.makeMesaEntry(farMesaZ, i + Math.abs(Math.round(farMesaZ)));
        mesasDirty = true;
      }
    }
    if (mesasDirty) this.syncMesaInstances();

    // Recycle rock arches ahead
    let archesDirty = false;
    let farArchZ = Infinity;
    for (const a of this.archData) {
      if (a.z < farArchZ) farArchZ = a.z;
    }
    const archStep = 240 + (this.currentCourse.archFreq - 2) * 90;
    for (let i = 0; i < this.archCount; i++) {
      if (this.archData[i].z > this.gliderPos.z + 120) {
        farArchZ -= archStep;
        this.archData[i] = this.makeArchEntry(farArchZ, i + Math.abs(Math.round(farArchZ)));
        archesDirty = true;
      }
    }
    if (archesDirty) this.syncArchInstances();

    // Animate river flow & thermal shimmer
    this.riverBump.offset.y -= dt * 0.45;
    this.thermalTex.offset.y -= dt * 0.55;
    for (const t of this.thermals) {
      t.group.rotation.y += dt * 0.45;
      const pPos = t.particles.geometry.attributes.position;
      for (let i = 0; i < pPos.count; i++) {
        let py = pPos.getY(i) + dt * 24;
        if (py > 112) py -= 112;
        pPos.setY(i, py);
      }
      pPos.needsUpdate = true;
    }

    // Wrap sunlit dust motes around glider
    const dPos = this.dustPoints.geometry.attributes.position;
    for (let i = 0; i < dPos.count; i++) {
      let x = dPos.getX(i);
      let y = dPos.getY(i) + dt * 0.8;
      let z = dPos.getZ(i);

      if (z > this.gliderPos.z + 40) z -= 200;
      if (z < this.gliderPos.z - 160) z += 200;
      if (x > this.gliderPos.x + 90) x -= 180;
      if (x < this.gliderPos.x - 90) x += 180;
      if (y > this.gliderPos.y + 45) y -= 90;
      if (y < this.gliderPos.y - 45) y += 90;

      dPos.setXYZ(i, x, y, z);
    }
    dPos.needsUpdate = true;

    // Keep shadow-casting directional sun centered on glider
    this.sunLight.position.copy(this.gliderPos).addScaledVector(this.sunDirection, 180);
    this.sunLight.target.position.copy(this.gliderPos);
    this.sunLight.target.updateMatrixWorld();
  }

  updateParticles(dt) {
    const pos = this.particleMesh.geometry.attributes.position;
    const col = this.particleMesh.geometry.attributes.color;
    for (let i = 0; i < this.burstParticles.length; i++) {
      const p = this.burstParticles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        pos.setXYZ(i, 0, -9999, 0);
        continue;
      }
      p.vel.y -= 9.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const fade = p.life / p.maxLife;
      pos.setXYZ(i, p.pos.x, p.pos.y, p.pos.z);
      col.setXYZ(i, p.color.r * fade, p.color.g * fade, p.color.b * fade);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  updateCamera(dt) {
    // Spring-damped third-person chase camera with speed FOV kick
    const backDist = 14.5 + (this.speed - 25) * 0.08;
    const upDist = 4.6 - this.pitch * 3.2;

    const desiredPos = this._tmpV1.set(
      this.gliderPos.x + Math.sin(this.yaw) * backDist,
      this.gliderPos.y + upDist,
      this.gliderPos.z + Math.cos(this.yaw) * backDist
    );

    // Keep camera above canyon terrain
    const camGround = Math.max(RIVER_Y, getTerrainHeight(desiredPos.x, desiredPos.z)) + 2.4;
    if (desiredPos.y < camGround) desiredPos.y = camGround;

    const stiffness = this.state === 'crashed' ? 2.2 : 7.5;
    this._camPos.lerp(desiredPos, Math.min(1, dt * stiffness));

    const desiredLook = this._tmpV2.set(
      this.gliderPos.x - Math.sin(this.yaw) * 24,
      this.gliderPos.y + Math.sin(this.pitch) * 14 + 1.2,
      this.gliderPos.z - Math.cos(this.yaw) * 24
    );
    this._camLook.lerp(desiredLook, Math.min(1, dt * 10.0));

    // Camera shake
    let sx = 0;
    let sy = 0;
    if (this.shakeAmount > 0.005) {
      sx = (Math.random() - 0.5) * this.shakeAmount * 1.4;
      sy = (Math.random() - 0.5) * this.shakeAmount * 1.4;
      this.shakeAmount = Math.max(0, this.shakeAmount - dt * 2.4);
    }

    this.camera.position.set(this._camPos.x + sx, this._camPos.y + sy, this._camPos.z);
    this.camera.lookAt(this._camLook);
    this.camera.rotation.z += this.roll * 0.16;

    // Speed FOV kick
    const targetFov = THREE.MathUtils.clamp(57 + (this.speed - 22) * 0.52, 56, 77);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 5.0));
      this.camera.updateProjectionMatrix();
    }
  }

  updateHUD() {
    this.elCourseName.textContent = this.currentCourse.name;
    this.elScore.textContent = this.score.toLocaleString();
    this.elStreak.textContent = `x${this.streak}`;
    this.elStreak.classList.toggle('active', this.streak > 1);
    this.elRings.textContent = this.currentCourse.endless
      ? `${this.ringsCleared} RINGS`
      : `${this.ringsCleared} / ${this.currentCourse.rings} RINGS`;

    const m = this.currentCourse.medals;
    this.elMedalBronze.classList.toggle('earned', this.score >= m.bronze);
    this.elMedalSilver.classList.toggle('earned', this.score >= m.silver);
    this.elMedalGold.classList.toggle('earned', this.score >= m.gold);

    this.elSpeed.textContent = Math.round(this.speed * MPS_TO_KT);
    const agl = Math.max(0, Math.round(this.gliderPos.y - Math.max(RIVER_Y, getTerrainHeight(this.gliderPos.x, this.gliderPos.z))));
    this.elAlt.textContent = agl;
    this.elDist.textContent = Math.round(this.distanceFlown);

    const bPct = Math.round(this.boost);
    this.elBoostFill.style.width = `${bPct}%`;
    this.elBoostPct.textContent = `${bPct}%`;
  }

  updateAdaptiveDpr(rawMs) {
    this.frameTimeAvg = this.frameTimeAvg * 0.94 + rawMs * 0.06;
    this.dprCheckTimer += rawMs;
    if (this.dprCheckTimer < 1400) return;
    this.dprCheckTimer = 0;

    if (this.frameTimeAvg > 20 && this.currentDpr > 0.75) {
      this.currentDpr = Math.max(0.75, Number((this.currentDpr - 0.25).toFixed(2)));
      this.onResize();
    } else if (this.frameTimeAvg < 12 && this.currentDpr < this.maxDpr) {
      this.currentDpr = Math.min(this.maxDpr, Number((this.currentDpr + 0.25).toFixed(2)));
      this.onResize();
    }
  }

  updateDebugOverlay() {
    if (!this.showDebug) return;
    const info = this.renderer.info;
    const fps = Math.round(1000 / Math.max(1, this.frameTimeAvg));
    this.elDebug.textContent = [
      `FPS: ${fps} (${this.frameTimeAvg.toFixed(1)} ms)`,
      `DPR: ${this.currentDpr.toFixed(2)} (max ${this.maxDpr.toFixed(2)})`,
      `Calls: ${info.render.calls} | Tris: ${info.render.triangles.toLocaleString()}`,
      `Geo: ${info.memory.geometries} | Tex: ${info.memory.textures}`,
      `Pos: ${this.gliderPos.x.toFixed(1)}, ${this.gliderPos.y.toFixed(1)}, ${this.gliderPos.z.toFixed(1)}`
    ].join('\n');
  }

  animate(now) {
    requestAnimationFrame((t) => this.animate(t));

    const rawMs = Math.min(100, Math.max(0.5, now - this.lastTime));
    this.lastTime = now;

    if (this.paused || this.menuOpen) return;

    this.updateAdaptiveDpr(rawMs);

    let dt = Math.min(0.05, rawMs / 1000);
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - dt);
      dt *= 0.22;
    }
    this.elapsed += dt;

    if (this.state === 'flying') {
      this.updateFlight(dt);
    } else if (this.state === 'crashed' && this.crashModalDelay > 0) {
      this.crashModalDelay -= rawMs / 1000;
      if (this.crashModalDelay <= 0) {
        this.openEndModal(false);
      }
    }

    this.updateWorldStreaming(dt);
    this.updateParticles(dt);
    this.updateCamera(dt);
    this.updateHUD();
    this.updateDebugOverlay();

    this.composer.render();
  }
}

new AetherCanyonGame();

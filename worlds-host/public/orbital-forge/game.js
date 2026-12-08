import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ============================================================================
// CONSTANTS & CONFIGURATION
// ============================================================================
const G = 3.3;
const SOFTENING = 0.35;
const SOFTENING_SQ = SOFTENING * SOFTENING;
const PHYSICS_DT = 1 / 120;
const MAX_FRAME_DT = 0.05;
const TRAIL_MAX_POINTS = 170;
const ASTEROID_COUNT = 2000;
const STARFIELD_COUNT = 4500;
const ROCHE_FACTOR = 2.45;
const LAUNCH_VEL_SCALE = 0.72;
const MAX_LAUNCH_SPEED = 32;
const HZ_INNER = 22;
const HZ_OUTER = 38;
const STORAGE_KEY = 'orbital_gravity_forge_v2_progress';

const BODY_CLASSES = {
  moon: {
    name: 'Moon',
    mass: 0.38,
    radius: 0.62,
    trailColor: new THREE.Color(0xc8d8f0),
    density: 1.6,
    basePitch: 660
  },
  rocky: {
    name: 'Rocky',
    mass: 1.6,
    radius: 1.05,
    trailColor: new THREE.Color(0xff9b54),
    density: 1.4,
    basePitch: 440
  },
  ocean: {
    name: 'Ocean',
    mass: 4.2,
    radius: 1.48,
    trailColor: new THREE.Color(0x38e8ff),
    density: 1.3,
    basePitch: 330
  },
  giant: {
    name: 'Gas Giant',
    mass: 24.0,
    radius: 2.65,
    trailColor: new THREE.Color(0xffcb74),
    density: 1.28,
    basePitch: 196
  },
  star: {
    name: 'Star',
    mass: 1000,
    radius: 4.6,
    trailColor: new THREE.Color(0xffb44c),
    density: 10.2,
    basePitch: 110
  }
};

// ============================================================================
// SAFE STORAGE HELPERS (Sandbox iframe compatible)
// ============================================================================
function loadProgress() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveProgress(data) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage restriction inside sandboxed iframes
  }
}

// ============================================================================
// WEBAUDIO COSMIC SOUND ENGINE
// ============================================================================
class CosmicAudio {
  constructor() {
    this.ctx = null;
    this.unlocked = false;
    this.muted = false;
    this.scale = [220, 261.63, 293.66, 329.63, 392.0, 440, 523.25, 587.33, 659.25, 783.99];
  }

  unlock() {
    if (this.unlocked) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      this.unlocked = true;
    } catch {
      // Audio unavailable
    }
  }

  setMuted(m) {
    this.muted = m;
  }

  playLaunch(bodyClass) {
    if (this.muted || !this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;
    const cfg = BODY_CLASSES[bodyClass] || BODY_CLASSES.rocky;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    osc.type = 'sine';
    osc2.type = 'triangle';
    const base = cfg.basePitch * (0.94 + Math.random() * 0.12);
    osc.frequency.setValueAtTime(base * 0.85, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.25, now + 0.24);
    osc2.frequency.setValueAtTime(base * 1.5, now);
    osc2.frequency.exponentialRampToValueAtTime(base * 2.0, now + 0.28);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.55);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.62);
    osc2.stop(now + 0.62);
  }

  playMerger(combinedMass) {
    if (this.muted || !this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Deep sub-bass thump
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    const startFreq = Math.max(55, 130 - Math.min(combinedMass, 60));
    sub.frequency.setValueAtTime(startFreq, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.55);

    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.22, now + 0.02);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);

    sub.connect(subGain);
    subGain.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.68);

    // Harmonic shimmer chord
    const freqs = [293.66, 440, 587.33];
    freqs.forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f * (1 + idx * 0.01), now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.045, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.88);
    });
  }

  playTidalDisruption() {
    if (this.muted || !this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [783.99, 659.25, 523.25, 392.0];
    notes.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      const t = now + i * 0.055;
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.72, t + 0.22);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t);
      o.stop(t + 0.28);
    });
  }

  playLevelClear() {
    if (this.muted || !this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;
    const chord = [261.63, 329.63, 392.0, 493.88, 587.33, 783.99];
    chord.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = i % 2 === 0 ? 'sine' : 'triangle';
      const t = now + i * 0.075;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.065, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t);
      o.stop(t + 1.45);
    });
  }

  playClick() {
    if (this.muted || !this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(540, now);
    o.frequency.exponentialRampToValueAtTime(420, now + 0.06);
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.07);
  }
}

// ============================================================================
// FAST DETERMINISTIC 3D VALUE NOISE FOR SEAMLESS PROCEDURAL PLANET PBR MAPS
// ============================================================================
function hash3(x, y, z, seed) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1597334677) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

function noise3D(x, y, z, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const w = zf * zf * (3 - 2 * zf);

  const n000 = hash3(xi, yi, zi, seed);
  const n100 = hash3(xi + 1, yi, zi, seed);
  const n010 = hash3(xi, yi + 1, zi, seed);
  const n110 = hash3(xi + 1, yi + 1, zi, seed);
  const n001 = hash3(xi, yi, zi + 1, seed);
  const n101 = hash3(xi + 1, yi, zi + 1, seed);
  const n011 = hash3(xi, yi + 1, zi + 1, seed);
  const n111 = hash3(xi + 1, yi + 1, zi + 1, seed);

  const x00 = n000 + u * (n100 - n000);
  const x10 = n010 + u * (n110 - n010);
  const x01 = n001 + u * (n101 - n001);
  const x11 = n011 + u * (n111 - n011);

  const y0 = x00 + v * (x10 - x00);
  const y1 = x01 + v * (x11 - x01);
  return y0 + w * (y1 - y0);
}

function fbm3D(x, y, z, seed, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise3D(x * freq, y * freq, z * freq, seed + i * 31);
    freq *= 2.04;
    amp *= 0.5;
  }
  return val;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function createPlanetTextures(type, variant = 0) {
  const w = 320;
  const h = 160;
  const seed = 101 + variant * 73 + (type === 'moon' ? 11 : type === 'rocky' ? 29 : type === 'ocean' ? 47 : 83);

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = w;
  diffCanvas.height = h;
  const diffCtx = diffCanvas.getContext('2d');
  const diffImg = diffCtx.createImageData(w, h);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bumpCtx = bumpCanvas.getContext('2d');
  const bumpImg = bumpCtx.createImageData(w, h);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const roughCtx = roughCanvas.getContext('2d');
  const roughImg = roughCtx.createImageData(w, h);

  // Pre-generate craters for moon & rocky worlds
  const craters = [];
  if (type === 'moon' || type === 'rocky') {
    const count = type === 'moon' ? 38 : 22;
    for (let i = 0; i < count; i++) {
      const a = hash3(i, 1, 2, seed) * Math.PI * 2;
      const b = Math.acos(2 * hash3(i, 3, 4, seed) - 1);
      craters.push({
        x: Math.sin(b) * Math.cos(a),
        y: Math.cos(b),
        z: Math.sin(b) * Math.sin(a),
        r: 0.08 + hash3(i, 5, 6, seed) * (type === 'moon' ? 0.24 : 0.18)
      });
    }
  }

  for (let py = 0; py < h; py++) {
    const lat = (py / (h - 1) - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    const absLat = Math.abs(sinLat);

    for (let px = 0; px < w; px++) {
      const lon = (px / w) * Math.PI * 2;
      const nx = cosLat * Math.cos(lon);
      const ny = sinLat;
      const nz = cosLat * Math.sin(lon);
      const idx = (py * w + px) * 4;

      let r = 128;
      let g = 128;
      let b = 128;
      let elev = 0.5;
      let rough = 0.85;

      if (type === 'moon') {
        const n = fbm3D(nx * 3.2, ny * 3.2, nz * 3.2, seed, 4);
        const mare = fbm3D(nx * 1.4, ny * 1.4, nz * 1.4, seed + 500, 3);
        let craterDelta = 0;
        for (let c = 0; c < craters.length; c++) {
          const cr = craters[c];
          const dx = nx - cr.x;
          const dy = ny - cr.y;
          const dz = nz - cr.z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < cr.r) {
            const t = d / cr.r;
            if (t < 0.72) {
              craterDelta -= (1 - (t / 0.72) * (t / 0.72)) * 0.28;
            } else {
              const rim = 1 - Math.abs((t - 0.86) / 0.14);
              craterDelta += Math.max(0, rim) * 0.14;
            }
          }
        }
        elev = clamp(n * 0.65 + (mare < 0.44 ? -0.15 : 0.08) + craterDelta, 0, 1);
        const shade = lerp(82, 206, elev);
        const tint = variant === 1 ? 0.94 : 1.0;
        r = shade * tint;
        g = shade * (variant === 1 ? 0.96 : 1.0);
        b = shade * (variant === 1 ? 1.05 : 1.02);
        rough = 0.92;
      } else if (type === 'rocky') {
        const n = fbm3D(nx * 3.5, ny * 3.5, nz * 3.5, seed, 4);
        const ridge = 1 - Math.abs(fbm3D(nx * 5.0, ny * 5.0, nz * 5.0, seed + 199, 3) * 2 - 1);
        let craterDelta = 0;
        for (let c = 0; c < craters.length; c++) {
          const cr = craters[c];
          const dx = nx - cr.x;
          const dy = ny - cr.y;
          const dz = nz - cr.z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < cr.r) {
            const t = d / cr.r;
            craterDelta += t < 0.75 ? -(1 - t / 0.75) * 0.2 : 0.08;
          }
        }
        elev = clamp(n * 0.7 + ridge * 0.28 + craterDelta, 0, 1);
        if (variant === 0) {
          // Mars-like rusty iron oxide canyons
          r = lerp(95, 224, elev);
          g = lerp(42, 128, elev);
          b = lerp(28, 76, elev);
        } else {
          // Basalt / metallic amber-slate world
          r = lerp(64, 178, elev);
          g = lerp(58, 154, elev);
          b = lerp(68, 132, elev);
        }
        if (absLat > 0.87 + (n - 0.5) * 0.08) {
          r = lerp(r, 232, 0.72);
          g = lerp(g, 236, 0.72);
          b = lerp(b, 244, 0.72);
        }
        rough = 0.86;
      } else if (type === 'ocean') {
        const cont = fbm3D(nx * 2.4, ny * 2.4, nz * 2.4, seed, 4);
        const detail = fbm3D(nx * 7.2, ny * 7.2, nz * 7.2, seed + 301, 3);
        const seaLevel = 0.51;
        const polarIce = absLat > 0.83 + (detail - 0.5) * 0.1;

        if (polarIce) {
          r = 232;
          g = 244;
          b = 255;
          elev = 0.72;
          rough = 0.58;
        } else if (cont < seaLevel) {
          const depth = clamp((seaLevel - cont) / seaLevel, 0, 1);
          r = lerp(24, 8, depth);
          g = lerp(128, 42, depth);
          b = lerp(196, 118, depth);
          elev = 0.25;
          rough = 0.22; // Glossy ocean specular highlight
        } else {
          const landH = clamp((cont - seaLevel) / (1 - seaLevel), 0, 1);
          elev = 0.45 + landH * 0.55;
          if (landH < 0.08) {
            r = 198; g = 186; b = 136; // Coastline
          } else if (landH < 0.55) {
            const lush = clamp(detail, 0, 1);
            r = lerp(42, 118, lush);
            g = lerp(124, 158, lush);
            b = lerp(46, 62, lush);
          } else if (landH < 0.8) {
            r = 112; g = 98; b = 82; // Highlands
          } else {
            r = 225; g = 230; b = 236; // Alpine peaks
          }
          rough = 0.82;
        }
      } else if (type === 'giant') {
        // Turbulent zonal bands + swirling storm ovals
        const swirl = fbm3D(nx * 2.8, ny * 2.8, nz * 2.8, seed, 4) * 0.28;
        const bandCoord = ny * 7.5 + swirl * 3.8 + Math.sin(lon * 2 + ny * 6) * 0.18;
        const band = Math.sin(bandCoord * Math.PI) * 0.5 + 0.5;
        const fine = fbm3D(nx * 8.0, ny * 16.0, nz * 8.0, seed + 409, 3);

        if (variant === 0) {
          // Jupiter-style cream, ochre, rust & terracotta bands
          r = lerp(164, 244, band * 0.72 + fine * 0.28);
          g = lerp(102, 206, band * 0.68 + fine * 0.32);
          b = lerp(64, 152, band * 0.62 + fine * 0.38);
        } else {
          // Saturn / Ice-amber giant with gold and cyan-slate bands
          r = lerp(122, 232, band * 0.75 + fine * 0.25);
          g = lerp(142, 212, band * 0.72 + fine * 0.28);
          b = lerp(168, 174, band * 0.6 + fine * 0.4);
        }
        // Subtle Great Red/Amber Spot
        const spotDx = lon - 2.1;
        const spotDy = (lat + 0.32) * 2.1;
        const spotD = Math.sqrt(spotDx * spotDx + spotDy * spotDy);
        if (spotD < 0.36) {
          const st = 1 - spotD / 0.36;
          r = lerp(r, 226, st * 0.7);
          g = lerp(g, 92, st * 0.7);
          b = lerp(b, 56, st * 0.7);
        }
        elev = 0.45 + band * 0.25 + fine * 0.15;
        rough = 0.62;
      }

      diffImg.data[idx] = clamp(Math.round(r), 0, 255);
      diffImg.data[idx + 1] = clamp(Math.round(g), 0, 255);
      diffImg.data[idx + 2] = clamp(Math.round(b), 0, 255);
      diffImg.data[idx + 3] = 255;

      const bVal = clamp(Math.round(elev * 255), 0, 255);
      bumpImg.data[idx] = bVal;
      bumpImg.data[idx + 1] = bVal;
      bumpImg.data[idx + 2] = bVal;
      bumpImg.data[idx + 3] = 255;

      const rVal = clamp(Math.round(rough * 255), 0, 255);
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;

  return { map, bumpMap, roughnessMap };
}

function createCloudTexture() {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);

  for (let py = 0; py < h; py++) {
    const lat = (py / (h - 1) - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    for (let px = 0; px < w; px++) {
      const lon = (px / w) * Math.PI * 2;
      const nx = cosLat * Math.cos(lon);
      const ny = sinLat;
      const nz = cosLat * Math.sin(lon);
      const n = fbm3D(nx * 3.6 + 1.2, ny * 3.6, nz * 3.6, 919, 4);
      const alpha = clamp((n - 0.47) * 3.2, 0, 1);
      const idx = (py * w + px) * 4;
      img.data[idx] = 245;
      img.data[idx + 1] = 250;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = Math.round(alpha * 210);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function createRingTexture(variant = 0) {
  const w = 256;
  const h = 16;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);

  for (let x = 0; x < w; x++) {
    const t = x / (w - 1);
    const edgeFade = Math.sin(t * Math.PI);
    const bands =
      Math.sin(t * 42) * 0.25 +
      Math.sin(t * 115 + 1.3) * 0.15 +
      Math.cos(t * 21) * 0.25 +
      0.55;
    // Cassini division gap
    const cassini = t > 0.56 && t < 0.65 ? 0.08 : 1.0;
    const encke = t > 0.84 && t < 0.87 ? 0.18 : 1.0;
    const alpha = clamp(edgeFade * bands * cassini * encke * 0.85, 0, 0.92);

    const r = variant === 0 ? lerp(218, 248, bands) : lerp(180, 232, bands);
    const g = variant === 0 ? lerp(184, 224, bands) : lerp(196, 228, bands);
    const b = variant === 0 ? lerp(140, 188, bands) : lerp(212, 240, bands);

    for (let y = 0; y < h; y++) {
      const idx = (y * w + x) * 4;
      img.data[idx] = clamp(Math.round(r), 0, 255);
      img.data[idx + 1] = clamp(Math.round(g), 0, 255);
      img.data[idx + 2] = clamp(Math.round(b), 0, 255);
      img.data[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStarGlowTexture(innerHex, midHex, outerHex) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;

  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, innerHex);
  grad.addColorStop(0.18, midHex);
  grad.addColorStop(0.45, outerHex);
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle coronal rays
  ctx.save();
  ctx.translate(cx, cx);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 6);
    const rayGrad = ctx.createLinearGradient(-cx, 0, cx, 0);
    rayGrad.addColorStop(0, 'rgba(255,255,255,0)');
    rayGrad.addColorStop(0.5, 'rgba(255,235,200,0.16)');
    rayGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rayGrad;
    ctx.fillRect(-cx * 0.9, -2.5, cx * 1.8, 5);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// CUSTOM GLSL SHADERS (NEBULA SKYDOME, STAR PLASMA, ATMOSPHERE, ECLIPTIC)
// ============================================================================
const NEBULA_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const NEBULA_FRAG = `
  varying vec3 vDir;
  uniform float uTime;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = p * 2.03 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    // Tilted galactic plane
    vec3 galNormal = normalize(vec3(0.28, 0.88, -0.38));
    float planeDist = abs(dot(d, galNormal));
    float milkyBand = exp(-planeDist * 5.2);

    float n1 = fbm(d * 3.4 + vec3(0.0, uTime * 0.002, 0.0));
    float n2 = fbm(d * 7.2 + vec3(n1 * 1.4));
    float dustRift = smoothstep(0.36, 0.68, fbm(d * 6.0 + vec3(4.2, -2.1, 1.7)));

    vec3 deepSpace = vec3(0.012, 0.018, 0.042);
    vec3 indigoNeb = vec3(0.06, 0.11, 0.26) * smoothstep(0.32, 0.82, n1);
    vec3 tealNeb = vec3(0.04, 0.22, 0.30) * smoothstep(0.45, 0.86, n2) * milkyBand;
    vec3 warmCore = vec3(0.30, 0.17, 0.26) * milkyBand * smoothstep(0.38, 0.78, n1 * 0.6 + n2 * 0.4);
    vec3 goldDust = vec3(0.24, 0.16, 0.08) * pow(milkyBand, 2.2) * (1.0 - dustRift * 0.75);

    vec3 col = deepSpace + indigoNeb * 0.75 + (tealNeb + warmCore + goldDust) * (1.0 - dustRift * 0.55);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const STARFIELD_VERT = `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    float twinkle = 0.68 + 0.32 * sin(uTime * 1.7 + aPhase);
    vAlpha = twinkle;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (380.0 / max(120.0, -mvPos.z));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const STARFIELD_FRAG = `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float dist = length(uv);
    if (dist > 0.5) discard;
    float core = exp(-dist * dist * 18.0);
    gl_FragColor = vec4(vColor * (1.2 + core * 0.6), core * vAlpha);
  }
`;

const STAR_PLASMA_VERT = `
  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vLocalPos = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const STAR_PLASMA_FRAG = `
  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  uniform float uTime;
  uniform vec3 uColorHot;
  uniform vec3 uColorMid;
  uniform vec3 uColorCool;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.1 + vec3(3.1, -2.4, 4.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 p = vLocalPos * 4.2;
    vec3 flow = vec3(uTime * 0.18, -uTime * 0.12, uTime * 0.15);
    float q = fbm(p + flow);
    float f = fbm(p * 1.4 + vec3(q * 2.2) - flow * 0.65);

    vec3 col = mix(uColorCool, uColorMid, smoothstep(0.22, 0.62, f));
    col = mix(col, uColorHot, smoothstep(0.55, 0.88, f));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(dot(normalize(vWorldNormal), viewDir), 0.0, 1.0);
    float rim = pow(1.0 - ndotv, 2.4);
    col += uColorHot * rim * 0.95;

    // Push luminance > 1.0 for UnrealBloomPass
    gl_FragColor = vec4(col * 1.48, 1.0);
  }
`;

const ATMOSPHERE_VERT = `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const ATMOSPHERE_FRAG = `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  uniform vec3 uStarPos;
  uniform vec3 uAtmoColor;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uStarPos - vWorldPos);

    float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.1);
    float sunLit = smoothstep(-0.35, 0.72, dot(N, L));
    float intensity = fresnel * (0.28 + 0.95 * sunLit);

    gl_FragColor = vec4(uAtmoColor * 1.35, intensity * 0.88);
  }
`;

const ECLIPTIC_GRID_VERT = `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ECLIPTIC_GRID_FRAG = `
  varying vec3 vWorldPos;
  uniform float uHzInner;
  uniform float uHzOuter;
  uniform float uShowHz;

  void main() {
    float r = length(vWorldPos.xz);
    float angle = atan(vWorldPos.z, vWorldPos.x);

    // Concentric rings every 10 units
    float ringCoord = abs(fract(r / 10.0 + 0.5) - 0.5) * 10.0;
    float ringLine = 1.0 - smoothstep(0.05, 0.17, ringCoord);

    // 12 radial spokes
    float spokeCoord = abs(fract(angle / (3.14159265 / 6.0) + 0.5) - 0.5) * r * (3.14159265 / 6.0);
    float spokeLine = (1.0 - smoothstep(0.04, 0.14, spokeCoord)) * smoothstep(6.0, 14.0, r);

    float fade = (1.0 - smoothstep(68.0, 128.0, r)) * smoothstep(3.5, 9.0, r);
    float gridAlpha = max(ringLine, spokeLine * 0.55) * fade * 0.24;

    vec3 gridColor = vec3(0.32, 0.65, 1.0);

    // Habitable Zone emerald band
    float hzMask = smoothstep(uHzInner - 1.2, uHzInner + 1.2, r) * (1.0 - smoothstep(uHzOuter - 1.2, uHzOuter + 1.2, r));
    float hzInnerEdge = 1.0 - smoothstep(0.0, 0.45, abs(r - uHzInner));
    float hzOuterEdge = 1.0 - smoothstep(0.0, 0.45, abs(r - uHzOuter));
    float hzAlpha = (hzMask * 0.085 + max(hzInnerEdge, hzOuterEdge) * 0.28) * uShowHz;

    vec3 finalCol = gridColor * gridAlpha + vec3(0.18, 0.96, 0.55) * hzAlpha;
    float totalAlpha = clamp(gridAlpha + hzAlpha, 0.0, 0.6);
    if (totalAlpha < 0.004) discard;
    gl_FragColor = vec4(finalCol / max(totalAlpha, 0.001), totalAlpha);
  }
`;

// ============================================================================
// 10 HANDMADE CHALLENGE LEVELS + FREE SANDBOX
// ============================================================================
function makeCircularState(r, angle, starMass = 1000, offsetPos = null, offsetVel = null, dir = 1) {
  const speed = Math.sqrt((G * starMass) / r);
  const px = Math.cos(angle) * r + (offsetPos ? offsetPos.x : 0);
  const pz = Math.sin(angle) * r + (offsetPos ? offsetPos.z : 0);
  const vx = -Math.sin(angle) * speed * dir + (offsetVel ? offsetVel.x : 0);
  const vz = Math.cos(angle) * speed * dir + (offsetVel ? offsetVel.z : 0);
  return {
    pos: new THREE.Vector3(px, 0, pz),
    vel: new THREE.Vector3(vx, 0, vz)
  };
}

const LEVELS = [
  {
    id: 'sandbox',
    number: 0,
    name: 'Free Sandbox',
    shortDesc: 'Open N-body space forge with binary stars, mergers, and full freedom.',
    objectiveText: 'Slingshot planets into orbit, toggle Binary Stars, or click any world to follow it.',
    isSandbox: true,
    showHz: true,
    binaryAllowed: true,
    setup(sim) {
      sim.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'yellow');
      // 4-planet + moon showcase system
      const p1 = makeCircularState(15.5, 0.4, 1000);
      sim.spawnPlanet('rocky', p1.pos, p1.vel);

      const p2 = makeCircularState(28.5, 2.3, 1000);
      sim.spawnPlanet('ocean', p2.pos, p2.vel);

      const p3 = makeCircularState(43.5, 4.2, 1000);
      const giant = sim.spawnPlanet('giant', p3.pos, p3.vel);
      const m1 = makeCircularState(5.6, 1.1, giant.mass, giant.pos, giant.vel);
      sim.spawnPlanet('moon', m1.pos, m1.vel);

      const p4 = makeCircularState(58.0, 5.5, 1000);
      sim.spawnPlanet('rocky', p4.pos, p4.vel);
    }
  },
  {
    id: 'l1',
    number: 1,
    name: 'First Orbit',
    shortDesc: 'Place 1 planet into a stable orbit inside the green Habitable Zone for 15s.',
    objectiveText: 'Launch 1 planet into a stable orbit inside the green Habitable Zone (15s).',
    targetSeconds: 15,
    parLaunches: 2,
    showHz: true,
    setup(sim) {
      sim.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'yellow');
    },
    evaluate(sim) {
      const hzBodies = sim.getHabitablePlanets(0.35);
      return {
        satisfied: hzBodies.length >= 1,
        status: `${hzBodies.length}/1 in Zone`
      };
    }
  },
  {
    id: 'l2',
    number: 2,
    name: 'Twin Worlds',
    shortDesc: 'Keep 2 planets orbiting safely inside the Habitable Zone for 25s.',
    objectiveText: 'Keep 2 planets simultaneously in the Habitable Zone without colliding (25s).',
    targetSeconds: 25,
    parLaunches: 3,
    showHz: true,
    setup(sim) {
      sim.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'yellow');
      const p1 = makeCircularState(15, 0.8, 1000);
      sim.spawnPlanet('rocky', p1.pos, p1.vel);
    },
    evaluate(sim) {
      const hzBodies = sim.getHabitablePlanets(0.36);
      return {
        satisfied: hzBodies.length >= 2,
        status: `${hzBodies.length}/2 in Zone`
      };
    }
  },
  {
    id: 'l3',
    number: 3,
    name: 'Goldilocks Trio',
    shortDesc: 'Keep 3 planets in the Habitable Zone simultaneously for 45s.',
    objectiveText: 'Keep 3 planets in the green Habitable Zone simultaneously for 45s.',
    targetSeconds: 45,
    parLaunches: 4,
    showHz: true,
    setup(sim) {
      sim.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'yellow');
      const p1 = makeCircularState(25.5, 0.2, 1000);
      sim.spawnPlanet('ocean', p1.pos, p1.vel);
    },
    evaluate(sim) {
      const hzBodies = sim.getHabitablePlanets(0.38);
      return {
        satisfied: hzBodies.length >= 3,
        status: `${hzBodies.length}/3 in Zone`
      };
    }
  },
  {
    id: 'l4',
    number: 4,
    name: 'Lunar Capture',
    shortDesc: 'Capture a Moon into a stable orbit around the Gas Giant for 20s.',
    objectiveText: 'Slingshot a Moon so it orbits the Gas Giant (staying within its Hill sphere) for 20s.',
    targetSeconds: 20,
    parLaunches: 3,
    showHz: false,
    defaultClass: 'moon',
    setup(sim) {
      sim.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'yellow');
      const gState = makeCircularState(38, 0.6, 1000);
      sim.spawnPlanet('giant', gState.pos, gState.vel);
    },
    evaluate(sim) {
      const captured = sim.countCapturedMoons();
      return {
        satisfied: captured >= 1,
        status: captured >= 1 ? 'Moon Captured!' : 'No Moon in Orbit'
      };
    }
  },
  {
    id: 'l5',
    number: 5,
    name: 'Binary Balance',
    shortDesc: 'Stabilize 2 planets in circumbinary orbits around twin stars for 30s.',
    objectiveText: 'Launch 2 planets into stable circumbinary orbits around the twin stars (30s).',
    targetSeconds: 30,
    parLaunches: 3,
    showHz: true,
    setup(sim) {
      sim.spawnBinaryPair(520, 520, 11.5);
    },
    evaluate(sim) {
      const stable = sim.getStablePlanets(0.38, 22, 62);
      return {
        satisfied: stable.length >= 2,
        status: `${stable.length}/2 Stable`
      };
    }
  },
  {
    id: 'l6',
    number: 6,
    name: 'Planetary Forge',
    shortDesc: 'Trigger 3 planetary mergers and forge a super-world with mass >= 10.',
    objectiveText: 'Trigger 3 mergers and forge a surviving bound planet with mass >= 10.',
    targetSeconds: 6,
    parLaunches: 4,
    showHz: false,
    defaultClass: 'ocean',
    setup(sim) {
      sim.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'yellow');
      const p1 = makeCircularState(24, 0.3, 1000);
      const p2 = makeCircularState(29, 2.5, 1000);
      const p3 = makeCircularState(34, 4.4, 1000);
      sim.spawnPlanet('ocean', p1.pos, p1.vel);
      sim.spawnPlanet('rocky', p2.pos, p2.vel);
      sim.spawnPlanet('rocky', p3.pos, p3.vel);
    },
    evaluate(sim) {
      const hasSuper = sim.bodies.some((b) => !b.isStar && b.mass >= 10 && sim.isBoundToSystem(b));
      const ok = sim.levelMergers >= 3 && hasSuper;
      return {
        satisfied: ok,
        status: `Mergers ${sim.levelMergers}/3 | Mass>=10: ${hasSuper ? 'Yes' : 'No'}`
      };
    }
  },
  {
    id: 'l7',
    number: 7,
    name: 'Rogue Star Flyby',
    shortDesc: 'Survive a rogue red star flyby with at least 2 bound planets for 35s.',
    objectiveText: 'A rogue star is streaking past! Keep at least 2 planets bound to the primary Sun for 35s.',
    targetSeconds: 35,
    parLaunches: 2,
    showHz: true,
    setup(sim) {
      sim.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'yellow');
      const p1 = makeCircularState(24, 1.0, 1000);
      const p2 = makeCircularState(34, 4.0, 1000);
      sim.spawnPlanet('ocean', p1.pos, p1.vel);
      sim.spawnPlanet('rocky', p2.pos, p2.vel);
      // Rogue red intruder passing at closest approach ~56 units
      sim.spawnStar(new THREE.Vector3(-125, 0, 56), new THREE.Vector3(14.8, 0, -2.2), 340, 3.2, 'red', true);
    },
    evaluate(sim) {
      const bound = sim.bodies.filter((b) => !b.isStar && sim.isBoundToPrimaryStar(b));
      return {
        satisfied: bound.length >= 2,
        status: `${bound.length}/2 Bound`
      };
    }
  },
  {
    id: 'l8',
    number: 8,
    name: 'Roche Gauntlet',
    shortDesc: 'Hold 3 Moons in tight inner orbits (r <= 21) outside the Roche limit for 25s.',
    objectiveText: 'Keep 3 Moons alive in tight inner orbits (r <= 21) without crossing the Roche limit (25s).',
    targetSeconds: 25,
    parLaunches: 4,
    showHz: false,
    defaultClass: 'moon',
    setup(sim) {
      sim.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'blue');
    },
    evaluate(sim) {
      const innerMoons = sim.bodies.filter((b) => {
        if (b.isStar || b.bodyClass !== 'moon') return false;
        const r = b.pos.length();
        return r <= 21.5 && r > 10.5 && sim.isBoundToSystem(b);
      });
      return {
        satisfied: innerMoons.length >= 3,
        status: `${innerMoons.length}/3 Inner Moons`
      };
    }
  },
  {
    id: 'l9',
    number: 9,
    name: 'Five-World Resonance',
    shortDesc: 'Build a thriving 5-planet system in stable bound orbits for 35s.',
    objectiveText: 'Build and maintain 5 planets in stable bound orbits (eccentricity < 0.35) for 35s.',
    targetSeconds: 35,
    parLaunches: 5,
    showHz: true,
    setup(sim) {
      sim.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'yellow');
      const p1 = makeCircularState(16, 0.5, 1000);
      sim.spawnPlanet('rocky', p1.pos, p1.vel);
    },
    evaluate(sim) {
      const stable = sim.getStablePlanets(0.35, 12, 78);
      return {
        satisfied: stable.length >= 5,
        status: `${stable.length}/5 Stable Worlds`
      };
    }
  },
  {
    id: 'l10',
    number: 10,
    name: 'Grand Architect',
    shortDesc: 'Binary stars + 4 stable planets (1 in Habitable Zone + 1 Gas Giant with Moon) for 40s.',
    objectiveText: 'Binary system: 4+ stable planets, 1+ in Habitable Zone, and 1 Gas Giant with a Moon (40s).',
    targetSeconds: 40,
    parLaunches: 6,
    showHz: true,
    setup(sim) {
      sim.spawnBinaryPair(520, 520, 11.0);
      const gState = makeCircularState(46, 0.9, 1040);
      sim.spawnPlanet('giant', gState.pos, gState.vel);
    },
    evaluate(sim) {
      const stable = sim.getStablePlanets(0.38, 20, 78);
      const hz = sim.getHabitablePlanets(0.4);
      const moons = sim.countCapturedMoons();
      const ok = stable.length >= 4 && hz.length >= 1 && moons >= 1;
      return {
        satisfied: ok,
        status: `Worlds ${stable.length}/4 | HZ ${hz.length}/1 | Moon ${moons}/1`
      };
    }
  }
];

// ============================================================================
// PARTICLE & SHOCKWAVE EFFECTS MANAGER
// ============================================================================
class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.bursts = [];
    this.rings = [];
    this.flashes = [];
  }

  spawnMergerBurst(pos, radius, colorHex = 0xff8c38) {
    // 1. Expanding fiery shockwave ring
    const ringGeo = new THREE.RingGeometry(radius * 0.6, radius * 1.15, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.copy(pos);
    this.scene.add(ringMesh);
    this.rings.push({ mesh: ringMesh, age: 0, maxAge: 1.35, startScale: 1, endScale: 7.5 + radius * 1.5 });

    // 2. Particle shockwave + debris embers
    const count = 130;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const cHot = new THREE.Color(0xfff1c4);
    const cMid = new THREE.Color(colorHex);
    const cCool = new THREE.Color(0xff3b2f);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = pos.y;
      positions[i * 3 + 2] = pos.z;

      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * (i < 75 ? 0.35 : Math.PI); // Disk-biased debris + sphere burst
      const speed = (4.5 + Math.random() * 14.0) * (0.7 + radius * 0.25);
      velocities[i * 3] = Math.cos(theta) * Math.cos(phi) * speed;
      velocities[i * 3 + 1] = Math.sin(phi) * speed;
      velocities[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * speed;

      const mixT = Math.random();
      const c = mixT < 0.35 ? cHot : mixT < 0.75 ? cMid : cCool;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.65,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.bursts.push({ points, velocities, age: 0, maxAge: 1.6, drag: 0.96 });

    // 3. Impact flash point light
    const flash = new THREE.PointLight(0xffb866, 38, 45, 1.5);
    flash.position.copy(pos);
    this.scene.add(flash);
    this.flashes.push({ light: flash, age: 0, maxAge: 0.55, peak: 38 });
  }

  spawnTidalDisruption(pos, vel, starPos) {
    const count = 110;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const toStar = new THREE.Vector3().subVectors(starPos, pos).normalize();
    const cIce = new THREE.Color(0x7ae8ff);
    const cFire = new THREE.Color(0xff9c44);

    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 1.4;
      positions[i * 3] = pos.x + spread;
      positions[i * 3 + 1] = pos.y + (Math.random() - 0.5) * 0.8;
      positions[i * 3 + 2] = pos.z + spread;

      const pull = 3.0 + Math.random() * 8.0;
      velocities[i * 3] = vel.x * (0.55 + Math.random() * 0.65) + toStar.x * pull + (Math.random() - 0.5) * 3.5;
      velocities[i * 3 + 1] = (Math.random() - 0.5) * 2.4;
      velocities[i * 3 + 2] = vel.z * (0.55 + Math.random() * 0.65) + toStar.z * pull + (Math.random() - 0.5) * 3.5;

      const c = Math.random() < 0.55 ? cIce : cFire;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.55,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.bursts.push({ points, velocities, age: 0, maxAge: 1.85, drag: 0.985 });
  }

  update(dt) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
      } else {
        const ease = 1 - Math.pow(1 - t, 3);
        const s = lerp(r.startScale, r.endScale, ease);
        r.mesh.scale.set(s, s, s);
        r.mesh.material.opacity = (1 - t) * 0.9;
      }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const t = b.age / b.maxAge;
      if (t >= 1) {
        this.scene.remove(b.points);
        b.points.geometry.dispose();
        b.points.material.dispose();
        this.bursts.splice(i, 1);
      } else {
        const posAttr = b.points.geometry.attributes.position;
        const arr = posAttr.array;
        const vel = b.velocities;
        const damp = Math.pow(b.drag, dt * 60);
        for (let j = 0; j < arr.length; j += 3) {
          arr[j] += vel[j] * dt;
          arr[j + 1] += vel[j + 1] * dt;
          arr[j + 2] += vel[j + 2] * dt;
          vel[j] *= damp;
          vel[j + 1] *= damp;
          vel[j + 2] *= damp;
        }
        posAttr.needsUpdate = true;
        b.points.material.opacity = 1 - t * t;
      }
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.age += dt;
      const t = f.age / f.maxAge;
      if (t >= 1) {
        this.scene.remove(f.light);
        this.flashes.splice(i, 1);
      } else {
        f.light.intensity = f.peak * Math.pow(1 - t, 2);
      }
    }
  }

  clear() {
    this.rings.forEach((r) => {
      this.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mesh.material.dispose();
    });
    this.bursts.forEach((b) => {
      this.scene.remove(b.points);
      b.points.geometry.dispose();
      b.points.material.dispose();
    });
    this.flashes.forEach((f) => this.scene.remove(f.light));
    this.rings = [];
    this.bursts = [];
    this.flashes = [];
  }
}

// ============================================================================
// MAIN ORBITAL GRAVITY FORGE ENGINE
// ============================================================================
class OrbitalGravityForge {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.audio = new CosmicAudio();
    this.progress = loadProgress();

    // Simulation state
    this.bodies = [];
    this.nextBodyId = 1;
    this.selectedClass = 'rocky';
    this.timeScale = 1.0;
    this.paused = false;
    this.tabHidden = false;
    this.physicsAccum = 0;
    this.simTime = 0;
    this.clockTime = 0;

    // Level state
    this.currentLevel = LEVELS[0];
    this.levelTimer = 0;
    this.levelLaunches = 0;
    this.levelMergers = 0;
    this.levelCompleted = false;
    this.isBinaryMode = false;

    // Camera & follow state
    this.followBody = null;
    this.prevFollowPos = new THREE.Vector3();

    // Slingshot input state
    this.isDraggingLaunch = false;
    this.pointerDownPos = { x: 0, y: 0 };
    this.pointerDownBody = null;
    this.launchStartWorld = new THREE.Vector3();
    this.launchCurrentWorld = new THREE.Vector3();
    this.launchVelocity = new THREE.Vector3();
    this.shiftHeld = false;

    // Adaptive pixelRatio & F3 telemetry
    this.showDebug = false;
    this.fpsSamples = [];
    this.currentPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.lastFrameTime = performance.now();
    this.lastPrAdjust = performance.now();
    this.physicsStepsLastFrame = 0;

    // Shared geometries & procedural textures
    this.textures = {};
    this.starUniformsList = [];
    this.atmoUniformsList = [];

    this.raycaster = new THREE.Raycaster();
    this.eclipticPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  }

  async init() {
    this.setLoader(8, 'Initializing WebGL2 & ACES post-processing...');
    await this.nextFrame();

    this.initRenderer();
    this.initScene();

    this.setLoader(24, 'Synthesizing procedural nebula & 4,500 stars...');
    await this.nextFrame();
    this.buildDeepSpaceBackdrop();

    this.setLoader(42, 'Generating seamless PBR Moon & Rocky worlds...');
    await this.nextFrame();
    this.textures.moon = [createPlanetTextures('moon', 0), createPlanetTextures('moon', 1)];
    this.textures.rocky = [createPlanetTextures('rocky', 0), createPlanetTextures('rocky', 1)];

    this.setLoader(64, 'Generating Ocean worlds, clouds & Gas Giants...');
    await this.nextFrame();
    this.textures.ocean = [createPlanetTextures('ocean', 0)];
    this.textures.clouds = createCloudTexture();
    this.textures.giant = [createPlanetTextures('giant', 0), createPlanetTextures('giant', 1)];
    this.textures.rings = [createRingTexture(0), createRingTexture(1)];
    this.textures.glowYellow = createStarGlowTexture('rgba(255,250,220,1)', 'rgba(255,175,65,0.75)', 'rgba(255,95,20,0.22)');
    this.textures.glowBlue = createStarGlowTexture('rgba(235,250,255,1)', 'rgba(110,200,255,0.75)', 'rgba(40,110,255,0.22)');
    this.textures.glowRed = createStarGlowTexture('rgba(255,220,190,1)', 'rgba(255,95,55,0.75)', 'rgba(180,25,20,0.22)');

    this.setLoader(84, 'Spawning 2,000-body instanced asteroid belt...');
    await this.nextFrame();
    this.buildAsteroidBelt();
    this.buildEclipticGrid();
    this.buildTrajectoryVisuals();

    this.setLoader(96, 'Booting N-body physics & live star system...');
    await this.nextFrame();
    this.effects = new EffectsManager(this.scene);
    this.initUI();
    this.initInput();
    this.loadLevel(LEVELS[0]);

    this.setLoader(100, 'Ready');
    await this.nextFrame();
    const loaderEl = document.getElementById('loading-screen');
    if (loaderEl) loaderEl.classList.add('hidden');

    this.lastFrameTime = performance.now();
    this.animate();
  }

  setLoader(pct, msg) {
    const bar = document.getElementById('loader-bar');
    const st = document.getElementById('loader-status');
    if (bar) bar.style.width = `${pct}%`;
    if (st) st.textContent = msg;
  }

  nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    });
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.2, 4500);
    this.camera.position.set(0, 56, 78);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 260;
    this.controls.maxPolarAngle = Math.PI * 0.88;
    this.controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE
    };
    this.controls.touches = {
      ONE: null,
      TWO: THREE.TOUCH.DOLLY_ROTATE
    };

    // Post-processing with UnrealBloomPass
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.82,
      0.52,
      0.72
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  initScene() {
    // Subtle deep-space ambient + hemisphere fill so shadowed planet hemispheres stay legible
    const hemi = new THREE.HemisphereLight(0x5078c8, 0x161224, 0.42);
    this.scene.add(hemi);

    // Shared sphere geometries
    this.planetGeo = new THREE.SphereGeometry(1, 40, 28);
    this.cloudGeo = new THREE.SphereGeometry(1.022, 32, 22);
    this.atmoGeo = new THREE.SphereGeometry(1.085, 32, 22);
    this.starGeo = new THREE.IcosahedronGeometry(1, 5);
  }

  buildDeepSpaceBackdrop() {
    // 1. Procedural Nebula + Milky Way Skydome
    this.nebulaUniforms = { uTime: { value: 0 } };
    const skyGeo = new THREE.SphereGeometry(2200, 48, 32);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: NEBULA_VERT,
      fragmentShader: NEBULA_FRAG,
      uniforms: this.nebulaUniforms,
      side: THREE.BackSide,
      depthWrite: false
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    // 2. 4,500 Multi-Colored Twinkling Starfield Points
    const positions = new Float32Array(STARFIELD_COUNT * 3);
    const colors = new Float32Array(STARFIELD_COUNT * 3);
    const sizes = new Float32Array(STARFIELD_COUNT);
    const phases = new Float32Array(STARFIELD_COUNT);

    const palette = [
      new THREE.Color(0x9bb8ff), // O/B blue-white
      new THREE.Color(0xcad8ff), // A white-blue
      new THREE.Color(0xffffff), // F pure white
      new THREE.Color(0xfff1d6), // G warm white
      new THREE.Color(0xffd2a1), // K golden
      new THREE.Color(0xffaa78)  // M amber-red
    ];

    for (let i = 0; i < STARFIELD_COUNT; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const dist = 900 + Math.random() * 1100;

      positions[i * 3] = dist * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = dist * Math.cos(phi);
      positions[i * 3 + 2] = dist * Math.sin(phi) * Math.sin(theta);

      const c = palette[Math.floor(Math.pow(Math.random(), 0.85) * palette.length)];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;

      sizes[i] = 1.4 + Math.pow(Math.random(), 3.2) * 5.2;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.starfieldUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: this.currentPixelRatio }
    };
    const starMat = new THREE.ShaderMaterial({
      vertexShader: STARFIELD_VERT,
      fragmentShader: STARFIELD_FRAG,
      uniforms: this.starfieldUniforms,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.scene.add(new THREE.Points(starGeo, starMat));
  }

  buildAsteroidBelt() {
    // Displaced rocky dodecahedron
    const baseGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const posAttr = baseGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const s = 0.78 + 0.44 * hash3(Math.round(x * 10), Math.round(y * 10), Math.round(z * 10), 77);
      posAttr.setXYZ(i, x * s, y * s, z * s);
    }
    baseGeo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.12
    });

    this.asteroidMesh = new THREE.InstancedMesh(baseGeo, mat, ASTEROID_COUNT);
    this.asteroidData = [];
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < ASTEROID_COUNT; i++) {
      const r = 50 + Math.random() * 24 + (Math.random() - 0.5) * 6;
      const angle = Math.random() * Math.PI * 2;
      const yOff = (Math.random() - 0.5) * 3.8;
      const omega = Math.sqrt((G * 1000) / (r * r * r)) * (0.94 + Math.random() * 0.12);
      const sx = 0.45 + Math.pow(Math.random(), 2.4) * 1.9;
      const sy = sx * (0.65 + Math.random() * 0.5);
      const sz = sx * (0.65 + Math.random() * 0.5);

      const item = {
        r,
        angle,
        yOff,
        omega,
        sx,
        sy,
        sz,
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        vx: (Math.random() - 0.5) * 1.6,
        vy: (Math.random() - 0.5) * 1.6,
        vz: (Math.random() - 0.5) * 1.6
      };
      this.asteroidData.push(item);

      dummy.position.set(Math.cos(angle) * r, yOff, Math.sin(angle) * r);
      dummy.rotation.set(item.rx, item.ry, item.rz);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      this.asteroidMesh.setMatrixAt(i, dummy.matrix);

      const shade = 0.34 + Math.random() * 0.36;
      color.setRGB(shade * 1.06, shade * 0.96, shade * 0.88);
      this.asteroidMesh.setColorAt(i, color);
    }

    this.asteroidMesh.instanceMatrix.needsUpdate = true;
    if (this.asteroidMesh.instanceColor) this.asteroidMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.asteroidMesh);
    this.asteroidDummy = new THREE.Object3D();
  }

  updateAsteroidBelt(dt) {
    if (!this.asteroidMesh) return;
    const dummy = this.asteroidDummy;
    for (let i = 0; i < ASTEROID_COUNT; i++) {
      const a = this.asteroidData[i];
      a.angle += a.omega * dt;
      a.rx += a.vx * dt;
      a.ry += a.vy * dt;
      a.rz += a.vz * dt;
      dummy.position.set(Math.cos(a.angle) * a.r, a.yOff, Math.sin(a.angle) * a.r);
      dummy.rotation.set(a.rx, a.ry, a.rz);
      dummy.scale.set(a.sx, a.sy, a.sz);
      dummy.updateMatrix();
      this.asteroidMesh.setMatrixAt(i, dummy.matrix);
    }
    this.asteroidMesh.instanceMatrix.needsUpdate = true;
  }

  buildEclipticGrid() {
    this.eclipticUniforms = {
      uHzInner: { value: HZ_INNER },
      uHzOuter: { value: HZ_OUTER },
      uShowHz: { value: 1.0 }
    };
    const geo = new THREE.PlaneGeometry(270, 270);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      vertexShader: ECLIPTIC_GRID_VERT,
      fragmentShader: ECLIPTIC_GRID_FRAG,
      uniforms: this.eclipticUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.eclipticMesh = new THREE.Mesh(geo, mat);
    this.eclipticMesh.position.y = -0.05;
    this.scene.add(this.eclipticMesh);
  }

  buildTrajectoryVisuals() {
    // 200-step predicted trajectory curve
    const maxPts = 201;
    const positions = new Float32Array(maxPts * 3);
    const colors = new Float32Array(maxPts * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.trajLine = new THREE.Line(geo, mat);
    this.trajLine.visible = false;
    this.trajLine.frustumCulled = false;
    this.scene.add(this.trajLine);

    // Spawn anchor hologram ring
    const ringGeo = new THREE.RingGeometry(0.95, 1.35, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.launchAnchorRing = new THREE.Mesh(ringGeo, ringMat);
    this.launchAnchorRing.visible = false;
    this.scene.add(this.launchAnchorRing);

    // Velocity vector line
    const vGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const vMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending
    });
    this.launchVecLine = new THREE.Line(vGeo, vMat);
    this.launchVecLine.visible = false;
    this.launchVecLine.frustumCulled = false;
    this.scene.add(this.launchVecLine);
  }

  // ============================================================================
  // BODY CREATION (STARS, PLANETS, ATMOSPHERES, RINGS, TRAILS)
  // ============================================================================
  spawnStar(pos, vel, mass = 1000, radius = 4.6, starColor = 'yellow', isRogue = false) {
    const group = new THREE.Group();
    group.position.copy(pos);

    const palettes = {
      yellow: {
        hot: new THREE.Color(0xfff9db),
        mid: new THREE.Color(0xffae34),
        cool: new THREE.Color(0xc9380c),
        light: 0xffe4b8,
        glow: this.textures.glowYellow
      },
      blue: {
        hot: new THREE.Color(0xf0fbff),
        mid: new THREE.Color(0x66c4ff),
        cool: new THREE.Color(0x1f52cc),
        light: 0xc2e6ff,
        glow: this.textures.glowBlue
      },
      red: {
        hot: new THREE.Color(0xffe0c2),
        mid: new THREE.Color(0xff5a2c),
        cool: new THREE.Color(0x8c120e),
        light: 0xff8c66,
        glow: this.textures.glowRed
      }
    };
    const pal = palettes[starColor] || palettes.yellow;

    const uniforms = {
      uTime: { value: Math.random() * 100 },
      uColorHot: { value: pal.hot },
      uColorMid: { value: pal.mid },
      uColorCool: { value: pal.cool }
    };
    this.starUniformsList.push(uniforms);

    const starMat = new THREE.ShaderMaterial({
      vertexShader: STAR_PLASMA_VERT,
      fragmentShader: STAR_PLASMA_FRAG,
      uniforms
    });
    const mesh = new THREE.Mesh(this.starGeo, starMat);
    mesh.scale.setScalar(radius);
    group.add(mesh);

    // Volumetric glow corona sprite
    const spriteMat = new THREE.SpriteMaterial({
      map: pal.glow,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.92
    });
    const corona = new THREE.Sprite(spriteMat);
    corona.scale.setScalar(radius * 5.6);
    group.add(corona);

    // Dynamic point light
    const light = new THREE.PointLight(pal.light, isRogue ? 140 : 280, 420, 1.15);
    group.add(light);

    this.scene.add(group);

    const trail = this.createTrail(pal.mid);
    const body = {
      id: this.nextBodyId++,
      isStar: true,
      isRogue,
      starColor,
      bodyClass: 'star',
      name: isRogue ? 'Rogue Star' : 'Star',
      mass,
      radius,
      pos: pos.clone(),
      vel: vel.clone(),
      acc: new THREE.Vector3(),
      group,
      mesh,
      corona,
      light,
      starUniforms: uniforms,
      spinSpeed: 0.16,
      trail
    };
    this.bodies.push(body);
    return body;
  }

  spawnBinaryPair(m1 = 520, m2 = 520, sep = 11.5) {
    const total = m1 + m2;
    const r1 = (sep * m2) / total;
    const r2 = (sep * m1) / total;
    const v1 = Math.sqrt((G * m2 * m2) / (sep * total));
    const v2 = Math.sqrt((G * m1 * m1) / (sep * total));

    this.spawnStar(new THREE.Vector3(-r1, 0, 0), new THREE.Vector3(0, 0, -v1), m1, 3.6, 'yellow');
    this.spawnStar(new THREE.Vector3(r2, 0, 0), new THREE.Vector3(0, 0, v2), m2, 3.3, 'blue');
  }

  spawnPlanet(bodyClass, pos, vel, customMass = null) {
    const cfg = BODY_CLASSES[bodyClass] || BODY_CLASSES.rocky;
    const mass = customMass !== null ? customMass : cfg.mass;
    const radius = cfg.radius * Math.pow(mass / cfg.mass, 1 / 3);

    const group = new THREE.Group();
    group.position.copy(pos);

    const texList = this.textures[bodyClass] || this.textures.rocky;
    const variant = this.nextBodyId % texList.length;
    const texSet = texList[variant];

    const mat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      bumpMap: texSet.bumpMap,
      bumpScale: bodyClass === 'giant' ? 0.02 : 0.08,
      roughnessMap: texSet.roughnessMap,
      roughness: 1.0,
      metalness: 0.06
    });

    const mesh = new THREE.Mesh(this.planetGeo, mat);
    mesh.scale.set(radius, bodyClass === 'giant' ? radius * 0.93 : radius, radius);
    mesh.rotation.z = (Math.random() - 0.5) * 0.35;
    group.add(mesh);

    let cloudMesh = null;
    let atmoUniforms = null;

    if (bodyClass === 'ocean') {
      const cloudMat = new THREE.MeshStandardMaterial({
        map: this.textures.clouds,
        transparent: true,
        opacity: 0.78,
        roughness: 0.9,
        depthWrite: false
      });
      cloudMesh = new THREE.Mesh(this.cloudGeo, cloudMat);
      cloudMesh.scale.setScalar(radius);
      group.add(cloudMesh);

      atmoUniforms = {
        uStarPos: { value: new THREE.Vector3(0, 0, 0) },
        uAtmoColor: { value: new THREE.Color(0x45b8ff) }
      };
      this.atmoUniformsList.push(atmoUniforms);
      const atmoMat = new THREE.ShaderMaterial({
        vertexShader: ATMOSPHERE_VERT,
        fragmentShader: ATMOSPHERE_FRAG,
        uniforms: atmoUniforms,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const atmoMesh = new THREE.Mesh(this.atmoGeo, atmoMat);
      atmoMesh.scale.setScalar(radius);
      group.add(atmoMesh);
    }

    let ringMesh = null;
    if (bodyClass === 'giant') {
      const innerR = radius * 1.32;
      const outerR = radius * 2.38;
      const ringGeo = new THREE.RingGeometry(innerR, outerR, 88, 1);
      // Remap UVs radially so 1D ring texture wraps around cleanly
      const uv = ringGeo.attributes.uv;
      const posA = ringGeo.attributes.position;
      for (let i = 0; i < posA.count; i++) {
        const x = posA.getX(i);
        const y = posA.getY(i);
        const dist = Math.sqrt(x * x + y * y);
        const u = (dist - innerR) / (outerR - innerR);
        uv.setXY(i, clamp(u, 0, 1), 0.5);
      }
      ringGeo.rotateX(-Math.PI / 2);

      const ringTex = this.textures.rings[variant % this.textures.rings.length];
      const ringMat = new THREE.MeshStandardMaterial({
        map: ringTex,
        transparent: true,
        opacity: 0.88,
        roughness: 0.78,
        metalness: 0.05,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.z = 0.24;
      ringMesh.rotation.x = 0.14;
      group.add(ringMesh);
    }

    this.scene.add(group);
    const trail = this.createTrail(cfg.trailColor);

    const body = {
      id: this.nextBodyId++,
      isStar: false,
      bodyClass,
      name: `${cfg.name} #${this.nextBodyId - 1}`,
      mass,
      radius,
      pos: pos.clone(),
      vel: vel.clone(),
      acc: new THREE.Vector3(),
      group,
      mesh,
      cloudMesh,
      ringMesh,
      atmoUniforms,
      spinSpeed: bodyClass === 'giant' ? 0.95 : 0.45 + Math.random() * 0.45,
      trail
    };
    this.bodies.push(body);
    return body;
  }

  createTrail(color) {
    const positions = new Float32Array(TRAIL_MAX_POINTS * 3);
    const colors = new Float32Array(TRAIL_MAX_POINTS * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setDrawRange(0, 0);

    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    this.scene.add(line);

    return {
      line,
      points: [],
      color: color.clone()
    };
  }

  updateTrail(body) {
    const tr = body.trail;
    const pts = tr.points;
    if (pts.length === 0 || pts[pts.length - 1].distanceToSquared(body.pos) > 0.18) {
      pts.push(body.pos.clone());
      if (pts.length > TRAIL_MAX_POINTS) pts.shift();

      const posAttr = tr.line.geometry.attributes.position;
      const colAttr = tr.line.geometry.attributes.color;
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        posAttr.setXYZ(i, p.x, p.y, p.z);
        const fade = Math.pow(i / Math.max(1, n - 1), 1.9);
        colAttr.setXYZ(i, tr.color.r * fade, tr.color.g * fade, tr.color.b * fade);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      tr.line.geometry.setDrawRange(0, n);
    }
  }

  removeBody(body) {
    if (this.followBody === body) this.setFollowBody(null);
    this.scene.remove(body.group);
    if (body.trail) {
      this.scene.remove(body.trail.line);
      body.trail.line.geometry.dispose();
      body.trail.line.material.dispose();
    }
    if (body.starUniforms) {
      const i = this.starUniformsList.indexOf(body.starUniforms);
      if (i !== -1) this.starUniformsList.splice(i, 1);
    }
    if (body.atmoUniforms) {
      const i = this.atmoUniformsList.indexOf(body.atmoUniforms);
      if (i !== -1) this.atmoUniformsList.splice(i, 1);
    }
    body.group.traverse((child) => {
      if (child.isMesh && child.geometry !== this.planetGeo && child.geometry !== this.cloudGeo && child.geometry !== this.atmoGeo && child.geometry !== this.starGeo) {
        child.geometry.dispose();
      }
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
    const idx = this.bodies.indexOf(body);
    if (idx !== -1) this.bodies.splice(idx, 1);
  }

  clearAllBodies() {
    while (this.bodies.length > 0) {
      this.removeBody(this.bodies[this.bodies.length - 1]);
    }
    this.effects.clear();
  }

  clearNonStars() {
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      if (!this.bodies[i].isStar) this.removeBody(this.bodies[i]);
    }
  }

  // ============================================================================
  // SYMMETRIC LEAPFROG N-BODY GRAVITY INTEGRATOR (1/120s)
  // ============================================================================
  computeAccelerations() {
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      this.bodies[i].acc.set(0, 0, 0);
    }
    for (let i = 0; i < n; i++) {
      const a = this.bodies[i];
      for (let j = i + 1; j < n; j++) {
        const b = this.bodies[j];
        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dy * dy + dz * dz + SOFTENING_SQ;
        const invDist = 1 / Math.sqrt(distSq);
        const f = G * invDist * invDist * invDist;

        a.acc.x += dx * f * b.mass;
        a.acc.y += dy * f * b.mass;
        a.acc.z += dz * f * b.mass;

        b.acc.x -= dx * f * a.mass;
        b.acc.y -= dy * f * a.mass;
        b.acc.z -= dz * f * a.mass;
      }
    }
  }

  stepPhysics(dt) {
    const n = this.bodies.length;
    if (n === 0) return;

    // Velocity Verlet / Symmetric Leapfrog:
    // 1. Half-step velocity & full-step position
    this.computeAccelerations();
    const halfDt = dt * 0.5;
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      b.vel.x += b.acc.x * halfDt;
      b.vel.y += b.acc.y * halfDt;
      b.vel.z += b.acc.z * halfDt;

      b.pos.x += b.vel.x * dt;
      b.pos.y += b.vel.y * dt;
      b.pos.z += b.vel.z * dt;
    }

    // 2. Recompute accelerations & second half-step velocity
    this.computeAccelerations();
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      b.vel.x += b.acc.x * halfDt;
      b.vel.y += b.acc.y * halfDt;
      b.vel.z += b.acc.z * halfDt;
    }

    this.simTime += dt;
    this.resolveCollisionsAndRoche();
  }

  resolveCollisionsAndRoche() {
    // Check Roche limit tidal disruption for Moons near Stars
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i];
      if (b.isStar || b.mass >= 0.8) continue;
      for (let j = 0; j < this.bodies.length; j++) {
        const star = this.bodies[j];
        if (!star.isStar) continue;
        const dist = b.pos.distanceTo(star.pos);
        if (dist < star.radius * ROCHE_FACTOR) {
          this.effects.spawnTidalDisruption(b.pos, b.vel, star.pos);
          this.audio.playTidalDisruption();
          this.showToast('Moon torn apart at Star Roche limit!');
          this.removeBody(b);
          break;
        }
      }
    }

    // Check planetary / stellar mergers
    for (let i = 0; i < this.bodies.length; i++) {
      for (let j = i + 1; j < this.bodies.length; j++) {
        const a = this.bodies[i];
        const b = this.bodies[j];
        const dist = a.pos.distanceTo(b.pos);
        if (dist < (a.radius + b.radius) * 0.92) {
          this.mergeBodies(a, b);
          return; // Re-evaluate cleanly next substep
        }
      }
    }
  }

  mergeBodies(a, b) {
    // Keep the more massive body (or star if one is a star)
    let keeper = a;
    let absorbed = b;
    if ((!a.isStar && b.isStar) || (a.isStar === b.isStar && b.mass > a.mass)) {
      keeper = b;
      absorbed = a;
    }

    const totalMass = keeper.mass + absorbed.mass;
    const impactPos = absorbed.pos.clone().lerp(keeper.pos, keeper.mass / totalMass);

    // Momentum conservation
    keeper.vel.multiplyScalar(keeper.mass).addScaledVector(absorbed.vel, absorbed.mass).divideScalar(totalMass);
    keeper.pos.multiplyScalar(keeper.mass).addScaledVector(absorbed.pos, absorbed.mass).divideScalar(totalMass);

    // Grow radius proportional to m^(1/3)
    const growthFactor = Math.pow(totalMass / keeper.mass, 1 / 3);
    keeper.mass = totalMass;
    keeper.radius *= growthFactor;

    // Rescale visual meshes cleanly
    if (keeper.isStar) {
      keeper.mesh.scale.setScalar(keeper.radius);
      keeper.corona.scale.setScalar(keeper.radius * 5.6);
    } else {
      keeper.mesh.scale.set(keeper.radius, keeper.bodyClass === 'giant' ? keeper.radius * 0.93 : keeper.radius, keeper.radius);
      if (keeper.cloudMesh) keeper.cloudMesh.scale.setScalar(keeper.radius);
      if (keeper.ringMesh) {
        keeper.ringMesh.scale.multiplyScalar(growthFactor);
      }
    }

    const burstColor = keeper.isStar ? 0xffaa38 : 0xff6b2b;
    this.effects.spawnMergerBurst(impactPos, Math.max(keeper.radius, absorbed.radius), burstColor);
    this.audio.playMerger(totalMass);

    if (!keeper.isStar && !absorbed.isStar) {
      this.levelMergers++;
      this.showToast(`Planetary Merger! Mass ${totalMass.toFixed(1)}`);
    } else {
      this.showToast(`${absorbed.name} consumed by ${keeper.name}`);
    }

    if (this.followBody === absorbed) {
      this.setFollowBody(keeper);
    }
    this.removeBody(absorbed);
  }

  // ============================================================================
  // ORBITAL ANALYSIS & LEVEL EVALUATION HELPERS
  // ============================================================================
  getPrimaryStars() {
    return this.bodies.filter((b) => b.isStar && !b.isRogue);
  }

  getSystemBarycenter() {
    const stars = this.getPrimaryStars();
    const pos = new THREE.Vector3();
    const vel = new THREE.Vector3();
    let totalMass = 0;
    for (const s of stars) {
      pos.addScaledVector(s.pos, s.mass);
      vel.addScaledVector(s.vel, s.mass);
      totalMass += s.mass;
    }
    if (totalMass > 0) {
      pos.divideScalar(totalMass);
      vel.divideScalar(totalMass);
    }
    return { pos, vel, mass: totalMass };
  }

  getOrbitalElements(body, centerPos, centerVel, centerMass) {
    if (centerMass <= 0) return { r: 999, energy: 1, eccentricity: 9 };
    const rVec = new THREE.Vector3().subVectors(body.pos, centerPos);
    const vVec = new THREE.Vector3().subVectors(body.vel, centerVel);
    const r = rVec.length();
    const vSq = vVec.lengthSq();
    const mu = G * centerMass;
    const energy = 0.5 * vSq - mu / Math.max(r, 0.1);

    // Eccentricity vector: e = ((v^2 - mu/r) * rVec - (rVec . vVec) * vVec) / mu
    const rDotV = rVec.dot(vVec);
    const eVec = rVec.clone().multiplyScalar(vSq - mu / Math.max(r, 0.1)).addScaledVector(vVec, -rDotV).divideScalar(mu);
    const eccentricity = eVec.length();
    return { r, energy, eccentricity };
  }

  isBoundToSystem(body) {
    const bary = this.getSystemBarycenter();
    const el = this.getOrbitalElements(body, bary.pos, bary.vel, bary.mass);
    return el.energy < 0 && el.r < 120;
  }

  isBoundToPrimaryStar(body) {
    const stars = this.getPrimaryStars();
    if (stars.length === 0) return false;
    const s = stars[0];
    const el = this.getOrbitalElements(body, s.pos, s.vel, s.mass);
    return el.energy < 0 && el.r < 95;
  }

  getHabitablePlanets(maxEcc = 0.38) {
    const bary = this.getSystemBarycenter();
    return this.bodies.filter((b) => {
      if (b.isStar) return false;
      const el = this.getOrbitalElements(b, bary.pos, bary.vel, bary.mass);
      return el.energy < 0 && el.eccentricity <= maxEcc && el.r >= HZ_INNER && el.r <= HZ_OUTER;
    });
  }

  getStablePlanets(maxEcc = 0.38, minR = 12, maxR = 80) {
    const bary = this.getSystemBarycenter();
    return this.bodies.filter((b) => {
      if (b.isStar) return false;
      const el = this.getOrbitalElements(b, bary.pos, bary.vel, bary.mass);
      return el.energy < 0 && el.eccentricity <= maxEcc && el.r >= minR && el.r <= maxR;
    });
  }

  countCapturedMoons() {
    const giants = this.bodies.filter((b) => !b.isStar && b.bodyClass === 'giant');
    const moons = this.bodies.filter((b) => !b.isStar && b.bodyClass === 'moon');
    let count = 0;
    for (const m of moons) {
      for (const g of giants) {
        const el = this.getOrbitalElements(m, g.pos, g.vel, g.mass);
        if (el.r < 10.5 && el.energy < 0) {
          count++;
          break;
        }
      }
    }
    return count;
  }

  // ============================================================================
  // 200-STEP PREDICTED TRAJECTORY SIMULATOR
  // ============================================================================
  updateTrajectoryPreview() {
    if (!this.isDraggingLaunch) {
      this.trajLine.visible = false;
      this.launchAnchorRing.visible = false;
      this.launchVecLine.visible = false;
      document.getElementById('launch-readout').style.display = 'none';
      return;
    }

    const cfg = BODY_CLASSES[this.selectedClass];
    const start = this.launchStartWorld;
    const pull = new THREE.Vector3().subVectors(start, this.launchCurrentWorld);
    const vel = pull.multiplyScalar(LAUNCH_VEL_SCALE);

    // Optional Shift-assist: snap to exact prograde circular speed
    const bary = this.getSystemBarycenter();
    const rFromBary = start.distanceTo(bary.pos);
    const circSpeed = bary.mass > 0 ? Math.sqrt((G * bary.mass) / Math.max(rFromBary, 2)) : 0;

    if (this.shiftHeld && bary.mass > 0) {
      const radial = new THREE.Vector3().subVectors(start, bary.pos).normalize();
      const tangent = new THREE.Vector3(-radial.z, 0, radial.x);
      vel.copy(tangent).multiplyScalar(circSpeed).add(bary.vel);
    } else if (vel.length() > MAX_LAUNCH_SPEED) {
      vel.setLength(MAX_LAUNCH_SPEED);
    }
    this.launchVelocity.copy(vel);

    // Clone massive bodies for fast 200-step leapfrog prediction
    const simBodies = this.bodies.map((b) => ({
      x: b.pos.x, y: b.pos.y, z: b.pos.z,
      vx: b.vel.x, vy: b.vel.y, vz: b.vel.z,
      mass: b.mass,
      radius: b.radius,
      isStar: b.isStar
    }));

    let px = start.x;
    let py = 0;
    let pz = start.z;
    let vx = vel.x;
    let vy = 0;
    let vz = vel.z;

    const steps = 200;
    const dt = 0.055;
    const posAttr = this.trajLine.geometry.attributes.position;
    const colAttr = this.trajLine.geometry.attributes.color;

    let outcome = 'stable'; // 'collision' | 'escape' | 'eccentric' | 'stable'
    let drawCount = 1;
    posAttr.setXYZ(0, px, py + 0.08, pz);

    const calcAcc = (x, y, z) => {
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (let k = 0; k < simBodies.length; k++) {
        const sb = simBodies[k];
        const dx = sb.x - x;
        const dy = sb.y - y;
        const dz = sb.z - z;
        const d2 = dx * dx + dy * dy + dz * dz + SOFTENING_SQ;
        const inv = 1 / Math.sqrt(d2);
        const f = G * sb.mass * inv * inv * inv;
        ax += dx * f;
        ay += dy * f;
        az += dz * f;
      }
      return [ax, ay, az];
    };

    let [ax, ay, az] = calcAcc(px, py, pz);

    for (let s = 1; s <= steps; s++) {
      // Advance binary stars linearly-gravitationally if multiple stars exist
      if (simBodies.length >= 2) {
        for (let k = 0; k < simBodies.length; k++) {
          const sb = simBodies[k];
          if (!sb.isStar) continue;
          let sax = 0;
          let saz = 0;
          for (let m = 0; m < simBodies.length; m++) {
            if (m === k || !simBodies[m].isStar) continue;
            const o = simBodies[m];
            const dx = o.x - sb.x;
            const dz = o.z - sb.z;
            const d2 = dx * dx + dz * dz + SOFTENING_SQ;
            const inv = 1 / Math.sqrt(d2);
            const f = G * o.mass * inv * inv * inv;
            sax += dx * f;
            saz += dz * f;
          }
          sb.vx += sax * dt;
          sb.vz += saz * dt;
          sb.x += sb.vx * dt;
          sb.z += sb.vz * dt;
        }
      }

      // Leapfrog candidate body
      vx += ax * dt * 0.5;
      vy += ay * dt * 0.5;
      vz += az * dt * 0.5;
      px += vx * dt;
      py += vy * dt;
      pz += vz * dt;
      [ax, ay, az] = calcAcc(px, py, pz);
      vx += ax * dt * 0.5;
      vy += ay * dt * 0.5;
      vz += az * dt * 0.5;

      posAttr.setXYZ(s, px, py + 0.08, pz);
      drawCount = s + 1;

      // Check collision or Roche disruption
      let hit = false;
      for (let k = 0; k < simBodies.length; k++) {
        const sb = simBodies[k];
        const dx = sb.x - px;
        const dy = sb.y - py;
        const dz = sb.z - pz;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < (sb.radius + cfg.radius) * 0.94) {
          outcome = 'collision';
          hit = true;
          break;
        }
        if (sb.isStar && cfg.mass < 0.8 && dist < sb.radius * ROCHE_FACTOR) {
          outcome = 'collision';
          hit = true;
          break;
        }
      }
      if (hit) break;
    }

    // Classify non-collision orbit
    if (outcome !== 'collision' && bary.mass > 0) {
      const dummyBody = { pos: start, vel };
      const el = this.getOrbitalElements(dummyBody, bary.pos, bary.vel, bary.mass);
      if (el.energy >= 0) {
        outcome = 'escape';
      } else if (el.eccentricity >= 0.28) {
        outcome = 'eccentric';
      } else {
        outcome = 'stable';
      }
    }

    const palette = {
      stable: { color: new THREE.Color(0x34f58a), label: 'STABLE ORBIT', hex: '#34f58a' },
      eccentric: { color: new THREE.Color(0xffb830), label: 'ECCENTRIC ORBIT', hex: '#ffb830' },
      collision: { color: new THREE.Color(0xff4568), label: 'COLLISION / ROCHE', hex: '#ff4568' },
      escape: { color: new THREE.Color(0x38e8ff), label: 'ESCAPE TRAJECTORY', hex: '#38e8ff' }
    };
    const style = palette[outcome];

    for (let i = 0; i < drawCount; i++) {
      const fade = 1 - (i / drawCount) * 0.78;
      colAttr.setXYZ(i, style.color.r * fade, style.color.g * fade, style.color.b * fade);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    this.trajLine.geometry.setDrawRange(0, drawCount);
    this.trajLine.visible = true;

    this.launchAnchorRing.position.set(start.x, 0.05, start.z);
    this.launchAnchorRing.scale.setScalar(cfg.radius * 0.95);
    this.launchAnchorRing.material.color.copy(style.color);
    this.launchAnchorRing.visible = true;

    const vecPos = this.launchVecLine.geometry.attributes.position;
    vecPos.setXYZ(0, start.x, 0.1, start.z);
    vecPos.setXYZ(1, start.x + vel.x * 0.65, 0.1, start.z + vel.z * 0.65);
    vecPos.needsUpdate = true;
    this.launchVecLine.material.color.copy(style.color);
    this.launchVecLine.visible = true;

    // Update floating readout
    const readout = document.getElementById('launch-readout');
    readout.style.display = 'block';
    readout.style.borderColor = style.hex;
    readout.innerHTML =
      `<div style="color:${style.hex};font-weight:700">${style.label}</div>` +
      `<div>Speed: ${vel.length().toFixed(1)} (Circ: ${circSpeed.toFixed(1)})</div>` +
      `<div style="color:#8da6c8">Hold Shift to auto-circularize</div>`;
  }

  // ============================================================================
  // LEVEL MANAGEMENT & OBJECTIVE LOOP
  // ============================================================================
  loadLevel(level) {
    this.currentLevel = level;
    this.levelTimer = 0;
    this.levelLaunches = 0;
    this.levelMergers = 0;
    this.levelCompleted = false;
    this.isBinaryMode = false;
    this.setFollowBody(null);
    this.clearAllBodies();

    if (level.defaultClass) {
      this.selectBodyClass(level.defaultClass);
    }

    level.setup(this);
    this.eclipticUniforms.uShowHz.value = level.showHz ? 1.0 : 0.0;

    // Update HUD
    const modePill = document.getElementById('btn-levels');
    modePill.textContent = level.isSandbox ? 'Sandbox' : `Mission ${level.number}/10`;

    document.getElementById('obj-title').textContent = level.isSandbox
      ? 'Free Sandbox'
      : `Mission ${level.number}: ${level.name}`;
    document.getElementById('obj-desc').textContent = level.objectiveText;

    const savedStars = this.progress[level.id] || 0;
    document.getElementById('obj-stars').textContent = level.isSandbox ? '' : this.formatStars(savedStars);

    const progRow = document.getElementById('obj-progress-row');
    progRow.style.display = level.isSandbox ? 'none' : 'flex';
    document.getElementById('obj-bar-fill').style.width = '0%';
    document.getElementById('obj-progress-text').textContent = `0.0/${level.targetSeconds || 0}s`;

    // Sandbox-only buttons
    const binBtn = document.getElementById('btn-binary');
    const clearBtn = document.getElementById('btn-clear');
    binBtn.style.display = level.isSandbox ? 'inline-flex' : 'none';
    clearBtn.style.display = level.isSandbox ? 'inline-flex' : 'none';
    binBtn.classList.toggle('active', this.isBinaryMode);

    document.getElementById('complete-modal').classList.remove('open');
    this.resetCamera();
  }

  formatStars(count) {
    let s = '';
    for (let i = 0; i < 3; i++) s += i < count ? '\u2605' : '\u2606';
    return s;
  }

  updateLevelObjective(dt) {
    const lvl = this.currentLevel;
    if (!lvl || lvl.isSandbox || this.levelCompleted) return;

    const res = lvl.evaluate(this);
    if (res.satisfied) {
      this.levelTimer += dt;
    } else {
      // Gentle decay rather than instant harsh wipe
      this.levelTimer = Math.max(0, this.levelTimer - dt * 0.45);
    }

    const pct = clamp((this.levelTimer / lvl.targetSeconds) * 100, 0, 100);
    document.getElementById('obj-bar-fill').style.width = `${pct.toFixed(1)}%`;
    document.getElementById('obj-progress-text').textContent = `${this.levelTimer.toFixed(1)}/${lvl.targetSeconds}s`;
    document.getElementById('obj-desc').textContent = `${lvl.objectiveText} [${res.status}]`;

    if (this.levelTimer >= lvl.targetSeconds) {
      this.completeCurrentLevel();
    }
  }

  completeCurrentLevel() {
    this.levelCompleted = true;
    const lvl = this.currentLevel;
    const par = lvl.parLaunches || 3;
    const stars = this.levelLaunches <= par ? 3 : this.levelLaunches <= par + 2 ? 2 : 1;

    const prev = this.progress[lvl.id] || 0;
    if (stars > prev) {
      this.progress[lvl.id] = stars;
      saveProgress(this.progress);
    }

    this.audio.playLevelClear();
    document.getElementById('obj-stars').textContent = this.formatStars(Math.max(prev, stars));
    document.getElementById('complete-title').textContent = `Mission ${lvl.number} Cleared: ${lvl.name}`;
    document.getElementById('complete-stars').textContent = this.formatStars(stars);
    document.getElementById('complete-stats').innerHTML =
      `Launches Used: ${this.levelLaunches} (3-Star Par: ${par})<br>` +
      `Mergers Triggered: ${this.levelMergers} | Active Worlds: ${this.bodies.filter((b) => !b.isStar).length}`;

    const nextBtn = document.getElementById('btn-next-level');
    const idx = LEVELS.indexOf(lvl);
    nextBtn.style.display = idx < LEVELS.length - 1 ? 'inline-flex' : 'none';
    document.getElementById('complete-modal').classList.add('open');
  }

  // ============================================================================
  // UI & INPUT HANDLING
  // ============================================================================
  initUI() {
    // Mass class buttons
    document.querySelectorAll('.mass-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        this.selectBodyClass(btn.dataset.class);
      });
    });

    // Pause button
    const pauseBtn = document.getElementById('btn-pause');
    pauseBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.togglePause();
    });

    // Time scale slider
    const slider = document.getElementById('timescale-slider');
    const label = document.getElementById('timescale-label');
    slider.addEventListener('input', () => {
      this.timeScale = parseFloat(slider.value);
      label.textContent = `${this.timeScale.toFixed(2)}x`;
    });

    // Binary star toggle (Sandbox)
    document.getElementById('btn-binary').addEventListener('click', () => {
      if (!this.currentLevel.isSandbox) return;
      this.audio.unlock();
      this.audio.playClick();
      this.toggleBinarySandbox();
    });

    // Clear planets (Sandbox)
    document.getElementById('btn-clear').addEventListener('click', () => {
      if (!this.currentLevel.isSandbox) return;
      this.audio.unlock();
      this.audio.playClick();
      this.clearNonStars();
      this.showToast('Cleared all orbiting planets');
    });

    // Reset level
    document.getElementById('btn-reset').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.loadLevel(this.currentLevel);
    });

    // Reset camera
    document.getElementById('btn-cam').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.setFollowBody(null);
      this.resetCamera();
    });

    // Audio mute toggle
    const muteBtn = document.getElementById('btn-mute');
    muteBtn.addEventListener('click', () => {
      this.audio.unlock();
      const nextMuted = !this.audio.muted;
      this.audio.setMuted(nextMuted);
      muteBtn.textContent = nextMuted ? 'Audio: Off' : 'Audio: On';
      muteBtn.classList.toggle('active', !nextMuted);
    });

    // Follow-cam release
    document.getElementById('btn-unfollow').addEventListener('click', () => {
      this.setFollowBody(null);
    });

    // Levels Modal
    const levelsModal = document.getElementById('levels-modal');
    document.getElementById('btn-levels').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.populateLevelGrid();
      levelsModal.classList.add('open');
    });
    document.getElementById('btn-close-levels').addEventListener('click', () => {
      levelsModal.classList.remove('open');
    });
    levelsModal.addEventListener('click', (e) => {
      if (e.target === levelsModal) levelsModal.classList.remove('open');
    });

    // Complete modal buttons
    document.getElementById('btn-replay-level').addEventListener('click', () => {
      this.loadLevel(this.currentLevel);
    });
    document.getElementById('btn-next-level').addEventListener('click', () => {
      const idx = LEVELS.indexOf(this.currentLevel);
      if (idx >= 0 && idx < LEVELS.length - 1) {
        this.loadLevel(LEVELS[idx + 1]);
      }
    });
  }

  populateLevelGrid() {
    const grid = document.getElementById('level-grid');
    grid.innerHTML = '';
    for (const lvl of LEVELS) {
      const card = document.createElement('button');
      card.className = 'level-card' + (lvl.id === this.currentLevel.id ? ' active' : '');
      const stars = this.progress[lvl.id] || 0;
      const badge = lvl.isSandbox ? 'SANDBOX' : `MISSION ${lvl.number}`;
      const starStr = lvl.isSandbox ? '' : `<span style="color:#ffb830">${this.formatStars(stars)}</span>`;
      card.innerHTML =
        `<div class="level-card-top"><span>${badge}</span>${starStr}</div>` +
        `<div class="level-card-name">${lvl.name}</div>` +
        `<div class="level-card-desc">${lvl.shortDesc}</div>`;
      card.addEventListener('click', () => {
        this.audio.playClick();
        this.loadLevel(lvl);
        document.getElementById('levels-modal').classList.remove('open');
      });
      grid.appendChild(card);
    }
  }

  selectBodyClass(cls) {
    this.selectedClass = cls;
    document.querySelectorAll('.mass-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.class === cls);
    });
  }

  togglePause() {
    this.paused = !this.paused;
    const btn = document.getElementById('btn-pause');
    btn.textContent = this.paused ? 'Resume' : 'Pause';
    btn.classList.toggle('active', this.paused);
  }

  toggleBinarySandbox() {
    this.isBinaryMode = !this.isBinaryMode;
    document.getElementById('btn-binary').classList.toggle('active', this.isBinaryMode);

    // Replace existing stars while preserving outer planets
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      if (this.bodies[i].isStar) this.removeBody(this.bodies[i]);
    }
    if (this.isBinaryMode) {
      this.spawnBinaryPair(520, 520, 11.5);
      this.showToast('Binary Star System Activated');
    } else {
      this.spawnStar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 1000, 4.6, 'yellow');
      this.showToast('Single Star System Restored');
    }
  }

  setFollowBody(body) {
    this.followBody = body;
    const banner = document.getElementById('follow-banner');
    if (body) {
      this.prevFollowPos.copy(body.pos);
      document.getElementById('follow-label').textContent = `Following: ${body.name} (m=${body.mass.toFixed(1)})`;
      banner.classList.add('visible');
    } else {
      banner.classList.remove('visible');
    }
  }

  resetCamera() {
    this.camera.position.set(0, 56, 78);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  showToast(text) {
    const stack = document.getElementById('toast-stack');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity 0.35s ease';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 380);
    }, 2200);
  }

  getNDC(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
  }

  intersectEcliptic(clientX, clientY, target) {
    const ndc = this.getNDC(clientX, clientY);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray.intersectPlane(this.eclipticPlane, target);
  }

  pickBody(clientX, clientY) {
    const ndc = this.getNDC(clientX, clientY);
    this.raycaster.setFromCamera(ndc, this.camera);
    const meshes = this.bodies.map((b) => b.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length > 0) {
      const hitMesh = hits[0].object;
      return this.bodies.find((b) => b.mesh === hitMesh) || null;
    }
    return null;
  }

  initInput() {
    const dom = this.renderer.domElement;
    const readout = document.getElementById('launch-readout');

    // Prevent right-click context menu on canvas
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    let activeTouchId = null;

    dom.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      // Left mouse button (0) or primary single touch
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType === 'touch') {
        if (activeTouchId !== null) {
          // Second finger arrived: cancel slingshot so OrbitControls handles pinch/orbit
          this.isDraggingLaunch = false;
          this.updateTrajectoryPreview();
          return;
        }
        activeTouchId = e.pointerId;
      }

      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.pointerDownBody = this.pickBody(e.clientX, e.clientY);

      const hit = this.intersectEcliptic(e.clientX, e.clientY, this.launchStartWorld);
      if (hit) {
        this.launchCurrentWorld.copy(this.launchStartWorld);
        this.isDraggingLaunch = true;
        readout.style.left = `${e.clientX}px`;
        readout.style.top = `${e.clientY}px`;
        this.updateTrajectoryPreview();
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDraggingLaunch) return;
      if (e.pointerType === 'touch' && e.pointerId !== activeTouchId) return;

      const hit = this.intersectEcliptic(e.clientX, e.clientY, this.launchCurrentWorld);
      if (hit) {
        readout.style.left = `${e.clientX}px`;
        readout.style.top = `${e.clientY}px`;
        this.updateTrajectoryPreview();
      }
    });

    const finishPointer = (e) => {
      if (e.pointerType === 'touch' && e.pointerId === activeTouchId) {
        activeTouchId = null;
      }
      if (!this.isDraggingLaunch) return;

      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      const movedPx = Math.hypot(dx, dy);

      this.isDraggingLaunch = false;
      this.updateTrajectoryPreview();

      if (movedPx < 7) {
        // Click to follow planet or release follow
        if (this.pointerDownBody) {
          this.setFollowBody(this.pointerDownBody);
          this.audio.playClick();
        }
        return;
      }

      // Launch new body into N-body simulation!
      const pos = this.launchStartWorld.clone();
      pos.y = 0;
      const vel = this.launchVelocity.clone();
      vel.y = 0;

      // Prevent spawning directly inside a star
      for (const b of this.bodies) {
        if (b.pos.distanceTo(pos) < b.radius + 1.2) {
          this.showToast('Too close to an existing body!');
          return;
        }
      }

      this.spawnPlanet(this.selectedClass, pos, vel);
      this.levelLaunches++;
      this.audio.playLaunch(this.selectedClass);
    };

    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', finishPointer);

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Shift') {
        this.shiftHeld = true;
        if (this.isDraggingLaunch) this.updateTrajectoryPreview();
      } else if (e.code === 'Space') {
        e.preventDefault();
        this.togglePause();
      } else if (e.key === 'r' || e.key === 'R') {
        this.loadLevel(this.currentLevel);
      } else if (e.key === 'c' || e.key === 'C') {
        this.setFollowBody(null);
        this.resetCamera();
      } else if (e.key === 'Escape') {
        this.setFollowBody(null);
        document.getElementById('levels-modal').classList.remove('open');
      } else if (e.key === 'm' || e.key === 'M') {
        document.getElementById('btn-mute').click();
      } else if (e.key === '1') {
        this.selectBodyClass('moon');
      } else if (e.key === '2') {
        this.selectBodyClass('rocky');
      } else if (e.key === '3') {
        this.selectBodyClass('ocean');
      } else if (e.key === '4') {
        this.selectBodyClass('giant');
      } else if (e.key === 'F3') {
        e.preventDefault();
        this.showDebug = !this.showDebug;
        document.getElementById('debug-overlay').classList.toggle('visible', this.showDebug);
      } else if (e.key === 'F9') {
        e.preventDefault();
        this.captureScreenshot720p();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') {
        this.shiftHeld = false;
        if (this.isDraggingLaunch) this.updateTrajectoryPreview();
      }
    });

    // Resize & visibility handling
    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => {
      this.tabHidden = document.hidden;
      if (!this.tabHidden) {
        this.lastFrameTime = performance.now();
        this.physicsAccum = 0;
      }
    });
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  }

  captureScreenshot720p() {
    const targetW = 1280;
    const targetH = 720;
    const prevW = window.innerWidth;
    const prevH = window.innerHeight;
    const prevPR = this.renderer.getPixelRatio();

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(targetW, targetH, false);
    this.composer.setSize(targetW, targetH);
    this.bloomPass.setSize(targetW, targetH);
    this.camera.aspect = targetW / targetH;
    this.camera.updateProjectionMatrix();
    this.composer.render();

    try {
      const dataUrl = this.renderer.domElement.toDataURL('image/webp', 0.92);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = 'orbital-gravity-forge-1280x720.webp';
      document.body.appendChild(a);
      a.click();
      a.remove();
      this.showToast('Saved 1280x720 WebP Screenshot');
    } catch {
      this.showToast('Screenshot capture blocked by browser');
    }

    // Restore viewport
    this.renderer.setPixelRatio(prevPR);
    this.renderer.setSize(prevW, prevH, false);
    this.composer.setSize(prevW, prevH);
    this.bloomPass.setSize(prevW, prevH);
    this.camera.aspect = prevW / prevH;
    this.camera.updateProjectionMatrix();
  }

  // ============================================================================
  // MAIN ANIMATION & ADAPTIVE QUALITY LOOP
  // ============================================================================
  updateAdaptivePixelRatio(now, fps) {
    if (now - this.lastPrAdjust < 2500) return;
    const maxPR = Math.min(window.devicePixelRatio || 1, 2);
    if (fps < 42 && this.currentPixelRatio > 1.0) {
      this.currentPixelRatio = Math.max(1.0, this.currentPixelRatio - 0.25);
      this.renderer.setPixelRatio(this.currentPixelRatio);
      this.composer.setPixelRatio(this.currentPixelRatio);
      this.starfieldUniforms.uPixelRatio.value = this.currentPixelRatio;
      this.lastPrAdjust = now;
    } else if (fps > 56 && this.currentPixelRatio < maxPR) {
      this.currentPixelRatio = Math.min(maxPR, this.currentPixelRatio + 0.25);
      this.renderer.setPixelRatio(this.currentPixelRatio);
      this.composer.setPixelRatio(this.currentPixelRatio);
      this.starfieldUniforms.uPixelRatio.value = this.currentPixelRatio;
      this.lastPrAdjust = now;
    }
  }

  updateDebugOverlay(fps, frameMs) {
    if (!this.showDebug) return;
    const info = this.renderer.info;
    const stars = this.bodies.filter((b) => b.isStar).length;
    const planets = this.bodies.length - stars;
    document.getElementById('debug-overlay').textContent =
      `FPS: ${fps.toFixed(1)} (${frameMs.toFixed(1)} ms)\n` +
      `PixelRatio: ${this.currentPixelRatio.toFixed(2)}\n` +
      `Bodies: ${stars} stars, ${planets} planets (+${ASTEROID_COUNT} asteroids)\n` +
      `Physics Steps/Frame: ${this.physicsStepsLastFrame} (dt=1/120s)\n` +
      `Draw Calls: ${info.render.calls} | Triangles: ${info.render.triangles}\n` +
      `Geometries: ${info.memory.geometries} | Textures: ${info.memory.textures}`;
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    if (this.tabHidden) return;

    const now = performance.now();
    const rawDt = Math.min((now - this.lastFrameTime) / 1000, MAX_FRAME_DT);
    this.lastFrameTime = now;

    // Rolling FPS
    const instFps = rawDt > 0 ? 1 / rawDt : 60;
    this.fpsSamples.push(instFps);
    if (this.fpsSamples.length > 30) this.fpsSamples.shift();
    const avgFps = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;
    this.updateAdaptivePixelRatio(now, avgFps);

    this.clockTime += rawDt;
    this.nebulaUniforms.uTime.value = this.clockTime;
    this.starfieldUniforms.uTime.value = this.clockTime;
    for (const u of this.starUniformsList) {
      u.uTime.value = this.clockTime;
    }

    // Fixed-timestep physics
    this.physicsStepsLastFrame = 0;
    if (!this.paused) {
      const scaledDt = rawDt * this.timeScale;
      this.physicsAccum += scaledDt;
      let safety = 0;
      while (this.physicsAccum >= PHYSICS_DT && safety < 16) {
        this.stepPhysics(PHYSICS_DT);
        this.physicsAccum -= PHYSICS_DT;
        this.physicsStepsLastFrame++;
        safety++;
      }
      this.updateAsteroidBelt(scaledDt);
      this.effects.update(rawDt);
      this.updateLevelObjective(scaledDt);
    }

    // Sync visuals & trails
    const primaryStar = this.getPrimaryStars()[0];
    const starPos = primaryStar ? primaryStar.pos : new THREE.Vector3(0, 0, 0);
    for (const u of this.atmoUniformsList) {
      u.uStarPos.value.copy(starPos);
    }

    for (const b of this.bodies) {
      b.group.position.copy(b.pos);
      if (!this.paused) {
        b.mesh.rotation.y += b.spinSpeed * rawDt * this.timeScale;
        if (b.cloudMesh) b.cloudMesh.rotation.y += b.spinSpeed * 1.22 * rawDt * this.timeScale;
        this.updateTrail(b);
      }
    }

    // Refresh live trajectory if dragging while simulation is running
    if (this.isDraggingLaunch) {
      this.updateTrajectoryPreview();
    }

    // Follow-Cam smooth tracking
    if (this.followBody) {
      const delta = new THREE.Vector3().subVectors(this.followBody.pos, this.prevFollowPos);
      this.camera.position.add(delta);
      this.controls.target.add(delta);
      this.prevFollowPos.copy(this.followBody.pos);
    }

    this.controls.update();
    this.composer.render();
    this.updateDebugOverlay(avgFps, rawDt * 1000);
  }
}

// Boot
const app = new OrbitalGravityForge();
app.init();

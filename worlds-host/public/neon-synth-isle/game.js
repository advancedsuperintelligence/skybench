import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ============================================================================
// Safe Storage Helpers (sandbox-safe)
// ============================================================================
function safeGet(key, fallback) {
  try {
    const val = window.localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage errors inside sandboxed iframes
  }
}

// ============================================================================
// Musical Scales, Presets, and Pattern Encoding
// ============================================================================
const SCALES = {
  pentatonic: {
    name: 'Pentatonic',
    baseMidi: 38, // D2
    intervals: [0, 2, 4, 7, 9, 12, 14, 16]
  },
  dorian: {
    name: 'Dorian',
    baseMidi: 38, // D2
    intervals: [0, 2, 3, 5, 7, 9, 10, 12]
  },
  lydian: {
    name: 'Lydian',
    baseMidi: 41, // F2
    intervals: [0, 2, 4, 6, 7, 9, 11, 12]
  },
  hirajoshi: {
    name: 'Hirajoshi',
    baseMidi: 38, // D2
    intervals: [0, 2, 3, 7, 8, 12, 14, 15]
  }
};

const SCALE_KEYS = Object.keys(SCALES);
const RING_OCTAVE_OFFSET = [0, 12, 24];

const RING_CONFIG = [
  {
    name: 'Bass',
    radius: 11.1,
    y: 1.35,
    scale: [0.72, 2.15, 0.72],
    colorHex: 0x3b8dff,
    emissiveHex: 0x1d5eff,
    beamColor: 0x4ca6ff
  },
  {
    name: 'Harmony',
    radius: 8.15,
    y: 2.55,
    scale: [0.58, 1.9, 0.58],
    colorHex: 0x3bf5d4,
    emissiveHex: 0x12d9b8,
    beamColor: 0x52ffdf
  },
  {
    name: 'Melody',
    radius: 5.35,
    y: 3.85,
    scale: [0.46, 1.72, 0.46],
    colorHex: 0xd088ff,
    emissiveHex: 0xae4dff,
    beamColor: 0xe3a8ff
  }
];

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function getCrystalFreq(scaleKey, ringIdx, crystalIdx) {
  const sc = SCALES[scaleKey] || SCALES.pentatonic;
  const midi = sc.baseMidi + RING_OCTAVE_OFFSET[ringIdx] + sc.intervals[crystalIdx % 8];
  return midiToFreq(midi);
}

// Each grid cell holds a 2-bit mask: 1 = Phase A (steps 0..7), 2 = Phase B (steps 8..15), 3 = Both
const PRESETS = {
  aurora: {
    scale: 'pentatonic',
    bpm: 108,
    grid: [
      [3, 0, 0, 0, 1, 0, 2, 0], // Ring 0 Bass
      [1, 0, 3, 0, 2, 1, 0, 3], // Ring 1 Harmony
      [0, 3, 0, 1, 0, 2, 3, 0]  // Ring 2 Melody
    ]
  },
  waltz: {
    scale: 'lydian',
    bpm: 116,
    grid: [
      [3, 0, 0, 1, 0, 0, 2, 0],
      [0, 1, 2, 0, 3, 0, 1, 2],
      [3, 0, 1, 2, 0, 3, 0, 1]
    ]
  },
  astral: {
    scale: 'dorian',
    bpm: 124,
    grid: [
      [1, 0, 2, 0, 3, 0, 1, 0],
      [0, 3, 0, 3, 0, 1, 0, 2],
      [1, 2, 0, 1, 2, 0, 3, 1]
    ]
  },
  dawn: {
    scale: 'hirajoshi',
    bpm: 96,
    grid: [
      [3, 0, 0, 0, 2, 0, 0, 1],
      [0, 1, 0, 3, 0, 2, 1, 0],
      [2, 0, 3, 0, 1, 0, 2, 3]
    ]
  }
};

function encodePattern(scaleKey, bpm, grid) {
  const sIdx = Math.max(0, SCALE_KEYS.indexOf(scaleKey));
  let hex = '';
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 8; i += 2) {
      const nib = ((grid[r][i] & 3) << 2) | (grid[r][i + 1] & 3);
      hex += nib.toString(16);
    }
  }
  return `HCS1-${sIdx}-${Math.round(bpm)}-${hex.toUpperCase()}`;
}

function decodePattern(code) {
  const clean = (code || '').trim().toUpperCase();
  const match = /^HCS1-([0-3])-(\d{2,3})-([0-9A-F]{12})$/.exec(clean);
  if (!match) return null;
  const sIdx = parseInt(match[1], 10);
  const bpm = Math.max(75, Math.min(145, parseInt(match[2], 10)));
  const hex = match[3];
  const grid = [
    new Array(8).fill(0),
    new Array(8).fill(0),
    new Array(8).fill(0)
  ];
  let p = 0;
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 8; i += 2) {
      const nib = parseInt(hex[p++], 16);
      grid[r][i] = (nib >> 2) & 3;
      grid[r][i + 1] = nib & 3;
    }
  }
  return {
    scale: SCALE_KEYS[sIdx] || 'pentatonic',
    bpm,
    grid
  };
}

// ============================================================================
// WebAudio Cathedral Polyphonic Synthesizer
// ============================================================================
class HarmonicAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.dryGain = null;
    this.wetGain = null;
    this.convolver = null;
    this.compressor = null;
    this.analyser = null;
    this.freqData = null;
    this.unlocked = false;
    this.muted = false;
    this.activeVoices = 0;
    this.smoothOverall = 0;
    this.smoothBass = 0;
    this.smoothHigh = 0;
  }

  unlock() {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended' && !this.muted) {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      this.ctx = new AudioCtx();
      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.value = 0.72;

      this.wetGain = this.ctx.createGain();
      this.wetGain.gain.value = 0.48;

      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this._createCathedralIR(this.ctx, 2.75, 2.65);

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 20;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.006;
      this.compressor.release.value = 0.18;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0.0001 : 0.85;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

      this.dryGain.connect(this.compressor);
      this.wetGain.connect(this.convolver);
      this.convolver.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      return true;
    } catch {
      return false;
    }
  }

  _createCathedralIR(ctx, duration, decay) {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const buffer = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        // Soft lowpass smoothing for warm crystalline cathedral air
        lp = lp * 0.62 + white * 0.38;
        // Subtle early reflections
        let early = 0;
        if (i === Math.floor(rate * 0.023) || i === Math.floor(rate * 0.047) || i === Math.floor(rate * 0.081)) {
          early = (ch === 0 ? 0.45 : -0.45);
        }
        data[i] = (lp * env * 0.65) + early;
      }
    }
    return buffer;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.85, now, 0.04);
    }
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
      this.ctx.resume().catch(() => {});
    }
  }

  playCrystalNote(ringIdx, freq, pan = 0, velocity = 0.85, duration = 1.35) {
    if (!this.unlocked || !this.ctx || this.muted) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.activeVoices > 28) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const oscC = ctx.createOscillator();

    const gainA = ctx.createGain();
    const gainB = ctx.createGain();
    const gainC = ctx.createGain();

    if (ringIdx === 0) {
      // Bass: warm triangle + detuned sawtooth + deep sub sine
      oscA.type = 'triangle';
      oscB.type = 'sawtooth';
      oscC.type = 'sine';
      oscA.frequency.setValueAtTime(freq, now);
      oscB.frequency.setValueAtTime(freq, now);
      oscB.detune.setValueAtTime(7, now);
      oscC.frequency.setValueAtTime(freq * 0.5, now);
      gainA.gain.value = 0.55;
      gainB.gain.value = 0.24;
      gainC.gain.value = 0.32;
    } else if (ringIdx === 1) {
      // Mid harmony: crystalline triangle + slightly detuned sawtooth/sine blend
      oscA.type = 'triangle';
      oscB.type = 'sine';
      oscC.type = 'sawtooth';
      oscA.frequency.setValueAtTime(freq, now);
      oscA.detune.setValueAtTime(-5, now);
      oscB.frequency.setValueAtTime(freq * 2, now);
      oscC.frequency.setValueAtTime(freq, now);
      oscC.detune.setValueAtTime(6, now);
      gainA.gain.value = 0.52;
      gainB.gain.value = 0.16;
      gainC.gain.value = 0.18;
    } else {
      // High melody: glassy bell sine + harmonic triangle shimmer
      oscA.type = 'sine';
      oscB.type = 'triangle';
      oscC.type = 'sine';
      oscA.frequency.setValueAtTime(freq, now);
      oscA.detune.setValueAtTime(-4, now);
      oscB.frequency.setValueAtTime(freq, now);
      oscB.detune.setValueAtTime(5, now);
      oscC.frequency.setValueAtTime(freq * 2.0, now);
      gainA.gain.value = 0.56;
      gainB.gain.value = 0.3;
      gainC.gain.value = 0.14;
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = ringIdx === 0 ? 2.4 : ringIdx === 1 ? 3.2 : 2.1;
    const peakCutoff = Math.min(14000, freq * (ringIdx === 0 ? 5.2 : 7.5));
    const endCutoff = Math.max(260, freq * (ringIdx === 0 ? 1.55 : 2.3));
    filter.frequency.setValueAtTime(peakCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(endCutoff, now + duration * 0.72);

    const env = ctx.createGain();
    const peakGain = (ringIdx === 0 ? 0.28 : ringIdx === 1 ? 0.22 : 0.19) * velocity;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.014);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.42, now + 0.22);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    let panner = null;
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.8, Math.min(0.8, pan)), now);
    }

    oscA.connect(gainA);
    oscB.connect(gainB);
    oscC.connect(gainC);
    gainA.connect(filter);
    gainB.connect(filter);
    gainC.connect(filter);
    filter.connect(env);

    if (panner) {
      env.connect(panner);
      panner.connect(this.dryGain);
      panner.connect(this.wetGain);
    } else {
      env.connect(this.dryGain);
      env.connect(this.wetGain);
    }

    this.activeVoices++;
    oscA.start(now);
    oscB.start(now);
    oscC.start(now);

    const stopAt = now + duration + 0.04;
    oscA.stop(stopAt);
    oscB.stop(stopAt);
    oscC.stop(stopAt);

    oscA.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        oscA.disconnect();
        oscB.disconnect();
        oscC.disconnect();
        filter.disconnect();
        env.disconnect();
        if (panner) panner.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };
  }

  playErrorTone() {
    if (!this.unlocked || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(118, now + 0.26);
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.22, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    osc.connect(filter);
    filter.connect(env);
    env.connect(this.dryGain);
    osc.start(now);
    osc.stop(now + 0.33);
  }

  playVictoryChord(scaleKey) {
    if (!this.unlocked || !this.ctx || this.muted) return;
    const notes = [
      [0, 0],
      [1, 2],
      [1, 4],
      [2, 5],
      [2, 7]
    ];
    notes.forEach(([r, c], idx) => {
      setTimeout(() => {
        const freq = getCrystalFreq(scaleKey, r, c);
        this.playCrystalNote(r, freq, (idx - 2) * 0.24, 0.78, 1.9);
      }, idx * 85);
    });
  }

  sampleEnergy(dt) {
    let overall = 0;
    let bass = 0;
    let high = 0;
    if (this.unlocked && this.analyser && this.freqData && !this.muted) {
      this.analyser.getByteFrequencyData(this.freqData);
      const len = this.freqData.length;
      for (let i = 0; i < len; i++) {
        const v = this.freqData[i] / 255;
        overall += v;
        if (i < 10) bass += v;
        if (i >= 24 && i < 72) high += v;
      }
      overall = Math.min(1, (overall / len) * 2.4);
      bass = Math.min(1, (bass / 10) * 1.45);
      high = Math.min(1, (high / 48) * 2.3);
    }
    const lerp = Math.min(1, dt * 8.5);
    this.smoothOverall += (overall - this.smoothOverall) * lerp;
    this.smoothBass += (bass - this.smoothBass) * lerp;
    this.smoothHigh += (high - this.smoothHigh) * lerp;
    return {
      overall: this.smoothOverall,
      bass: this.smoothBass,
      high: this.smoothHigh
    };
  }
}

// ============================================================================
// Procedural Textures & Geometries
// ============================================================================
function createRunicRingTexture(primaryColor, accentColor) {
  const size = 1024;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, h);

  // Subtle top and bottom border rails
  ctx.strokeStyle = primaryColor;
  ctx.lineWidth = 2.5;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.moveTo(0, 22);
  ctx.lineTo(size, 22);
  ctx.moveTo(0, h - 22);
  ctx.lineTo(size, h - 22);
  ctx.stroke();

  // Geometric crystalline runes repeated around ring
  const glyphCount = 32;
  const step = size / glyphCount;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < glyphCount; i++) {
    const cx = i * step + step * 0.5;
    const cy = h * 0.5;
    ctx.strokeStyle = i % 2 === 0 ? primaryColor : accentColor;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    const kind = i % 4;
    if (kind === 0) {
      // Diamond rune
      ctx.moveTo(cx, cy - 24);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx, cy + 24);
      ctx.lineTo(cx - 10, cy);
      ctx.closePath();
      ctx.moveTo(cx, cy - 12);
      ctx.lineTo(cx, cy + 12);
    } else if (kind === 1) {
      // Spire chevron
      ctx.moveTo(cx - 9, cy + 18);
      ctx.lineTo(cx, cy - 22);
      ctx.lineTo(cx + 9, cy + 18);
      ctx.moveTo(cx - 6, cy + 4);
      ctx.lineTo(cx + 6, cy + 4);
    } else if (kind === 2) {
      // Harmonic staff
      ctx.moveTo(cx, cy - 24);
      ctx.lineTo(cx, cy + 24);
      ctx.moveTo(cx - 9, cy - 8);
      ctx.lineTo(cx + 9, cy + 8);
      ctx.moveTo(cx + 9, cy - 8);
      ctx.lineTo(cx - 9, cy + 8);
    } else {
      // Starlet dot + vertical
      ctx.moveTo(cx, cy - 20);
      ctx.lineTo(cx, cy - 6);
      ctx.moveTo(cx, cy + 6);
      ctx.lineTo(cx, cy + 20);
      ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createCrystalPrismGeometry(radius = 0.55, height = 2.0, taperBottom = 0.42) {
  // Double-terminated faceted hexagonal crystal prism
  const geo = new THREE.BufferGeometry();
  const sides = 6;
  const topY = height * 0.56;
  const upperRingY = height * 0.24;
  const lowerRingY = -height * 0.26;
  const bottomY = -height * 0.44;

  const verts = [];
  const pushTri = (a, b, c) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  const upperPts = [];
  const lowerPts = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const jitter = 1.0 + (i % 2 === 0 ? 0.05 : -0.04);
    upperPts.push([Math.cos(a) * radius * jitter, upperRingY, Math.sin(a) * radius * jitter]);
    lowerPts.push([
      Math.cos(a) * radius * (0.86 + taperBottom * 0.14) * jitter,
      lowerRingY,
      Math.sin(a) * radius * (0.86 + taperBottom * 0.14) * jitter
    ]);
  }
  const apexTop = [0, topY, 0];
  const apexBot = [0, bottomY, 0];

  for (let i = 0; i < sides; i++) {
    const n = (i + 1) % sides;
    // Upper crown
    pushTri(apexTop, upperPts[n], upperPts[i]);
    // Mid shaft
    pushTri(upperPts[i], upperPts[n], lowerPts[n]);
    pushTri(upperPts[i], lowerPts[n], lowerPts[i]);
    // Lower point
    pushTri(apexBot, lowerPts[i], lowerPts[n]);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// Shaders: Aurora Borealis Sky Dome & Reflective Cloud-Water Sea
// ============================================================================
function createAuroraSky() {
  const skyGeo = new THREE.SphereGeometry(250, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uAudioEnergy: { value: 0 }
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uAudioEnergy;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, -0.25, 1.0);

        // Deep twilight sky gradient
        vec3 nadir = vec3(0.015, 0.03, 0.08);
        vec3 horizon = vec3(0.05, 0.14, 0.28);
        vec3 midSky = vec3(0.035, 0.055, 0.16);
        vec3 zenith = vec3(0.012, 0.018, 0.06);

        vec3 col = mix(nadir, horizon, smoothstep(-0.22, 0.05, h));
        col = mix(col, midSky, smoothstep(0.05, 0.36, h));
        col = mix(col, zenith, smoothstep(0.36, 0.92, h));

        // Subtle luminous horizon mist band
        float horizonGlow = exp(-abs(d.y - 0.01) * 11.0);
        col += vec3(0.08, 0.28, 0.42) * horizonGlow * (0.65 + uAudioEnergy * 0.45);

        // Flowing Aurora Borealis ribbons in the upper hemisphere
        if (d.y > -0.02) {
          float angle = atan(d.z, d.x);
          vec2 uv1 = vec2(angle * 1.45 + uTime * 0.045, d.y * 3.1 - uTime * 0.06);
          float wave1 = sin(angle * 2.4 + uTime * 0.22 + fbm(uv1 * 1.6) * 3.8);
          float curtain1 = exp(-abs(d.y - (0.31 + wave1 * 0.14)) * 9.5);
          float rays1 = 0.55 + 0.45 * noise(vec2(angle * 16.0 + uTime * 0.35, d.y * 4.0));
          float band1 = curtain1 * rays1 * smoothstep(0.02, 0.18, d.y) * smoothstep(0.92, 0.45, d.y);

          vec2 uv2 = vec2(angle * 2.1 - uTime * 0.035, d.y * 2.6 + uTime * 0.05);
          float wave2 = cos(angle * 3.2 - uTime * 0.18 + fbm(uv2 * 1.8) * 3.2);
          float curtain2 = exp(-abs(d.y - (0.46 + wave2 * 0.16)) * 11.0);
          float rays2 = 0.5 + 0.5 * noise(vec2(angle * 22.0 - uTime * 0.42, d.y * 5.0));
          float band2 = curtain2 * rays2 * smoothstep(0.08, 0.26, d.y) * smoothstep(0.95, 0.55, d.y);

          vec3 auroraTeal = vec3(0.11, 0.95, 0.78);
          vec3 auroraBlue = vec3(0.24, 0.62, 1.0);
          vec3 auroraViolet = vec3(0.76, 0.31, 0.98);

          vec3 aCol1 = mix(auroraTeal, auroraBlue, smoothstep(0.15, 0.55, d.y));
          vec3 aCol2 = mix(auroraBlue, auroraViolet, smoothstep(0.25, 0.72, d.y));

          float energyBoost = 1.0 + uAudioEnergy * 0.65;
          col += aCol1 * band1 * 0.72 * energyBoost;
          col += aCol2 * band2 * 0.56 * energyBoost;
        }

        // Crisp procedural twilight starfield
        if (d.y > 0.02) {
          vec2 starUV = vec2(atan(d.z, d.x) * 38.0, asin(clamp(d.y, 0.0, 1.0)) * 38.0);
          vec2 cell = floor(starUV);
          vec2 f = fract(starUV) - 0.5;
          float rnd = hash21(cell);
          if (rnd > 0.915) {
            float dist = length(f);
            float twinkle = 0.65 + 0.35 * sin(uTime * (2.2 + rnd * 4.5) + rnd * 62.0);
            float star = smoothstep(0.16, 0.01, dist) * twinkle * smoothstep(0.02, 0.22, d.y);
            vec3 starTint = mix(vec3(0.75, 0.92, 1.0), vec3(1.0, 0.91, 0.74), fract(rnd * 17.3));
            col += starTint * star * 1.15;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  return new THREE.Mesh(skyGeo, skyMat);
}

function createStarParallaxField() {
  const count = 900;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color(0xc8f6ff),
    new THREE.Color(0x8fd6ff),
    new THREE.Color(0xffe9b5),
    new THREE.Color(0xdcb8ff)
  ];

  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.08 + Math.random() * 0.92);
    const r = 135 + Math.random() * 80;
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 1.35,
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  return new THREE.Points(geo, mat);
}

const MAX_RIPPLES = 8;

function createCloudSea() {
  const geo = new THREE.PlaneGeometry(420, 420, 120, 120);
  geo.rotateX(-Math.PI / 2);

  const ripples = [];
  for (let i = 0; i < MAX_RIPPLES; i++) {
    ripples.push(new THREE.Vector4(0, 0, -100, 0));
  }

  const mat = new THREE.ShaderMaterial({
    transparent: false,
    uniforms: {
      uTime: { value: 0 },
      uAudioEnergy: { value: 0 },
      uRipples: { value: ripples }
    },
    vertexShader: `
      uniform float uTime;
      uniform float uAudioEnergy;
      uniform vec4 uRipples[8];
      varying vec3 vWorldPos;
      varying float vWave;
      varying float vRippleGlow;

      void main() {
        vec3 pos = position;
        vec4 wp = modelMatrix * vec4(pos, 1.0);

        float swell =
          sin(wp.x * 0.085 + uTime * 0.65) * 0.42 +
          cos(wp.z * 0.095 - uTime * 0.52) * 0.36 +
          sin((wp.x + wp.z) * 0.055 + uTime * 0.38) * 0.28;
        float amp = 1.0 + uAudioEnergy * 1.15;
        float disp = swell * amp;

        float rGlow = 0.0;
        for (int i = 0; i < 8; i++) {
          vec4 rp = uRipples[i];
          float age = uTime - rp.z;
          if (age > 0.0 && age < 4.5 && rp.w > 0.01) {
            float d = length(wp.xz - rp.xy);
            float front = age * 9.5;
            float ring = exp(-pow(d - front, 2.0) * 0.16);
            float fade = exp(-age * 0.72) * rp.w;
            float wave = sin((d - front) * 2.2) * ring * fade;
            disp += wave * 0.55;
            rGlow += ring * fade;
          }
        }

        pos.y += disp;
        wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vWave = disp;
        vRippleGlow = clamp(rGlow, 0.0, 1.8);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uAudioEnergy;
      varying vec3 vWorldPos;
      varying float vWave;
      varying float vRippleGlow;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Approximate animated surface normal from wave derivatives
        float nx = cos(vWorldPos.x * 0.09 + uTime * 0.65) * 0.12 +
                   (noise(vWorldPos.xz * 0.18 + uTime * 0.25) - 0.5) * 0.16;
        float nz = -sin(vWorldPos.z * 0.095 - uTime * 0.52) * 0.12 +
                   (noise(vWorldPos.xz * 0.18 - uTime * 0.22) - 0.5) * 0.16;
        vec3 N = normalize(vec3(nx, 1.0, nz));

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);

        // Base deep luminous cloud-sea colors
        vec3 deepSea = vec3(0.025, 0.06, 0.145);
        vec3 mistCrest = vec3(0.08, 0.24, 0.39);
        vec3 auroraRefl = mix(
          vec3(0.14, 0.78, 0.85),
          vec3(0.62, 0.34, 0.96),
          0.5 + 0.5 * sin(vWorldPos.x * 0.025 + uTime * 0.25)
        );

        float cloudPattern = noise(vWorldPos.xz * 0.065 + vec2(uTime * 0.08, -uTime * 0.05));
        float crest = smoothstep(-0.2, 0.95, vWave + cloudPattern * 0.55);

        vec3 col = mix(deepSea, mistCrest, crest * 0.72);
        col = mix(col, auroraRefl * (0.72 + uAudioEnergy * 0.45), fresnel * 0.76);

        // Subtle spire glow reflection near center
        float centerDist = length(vWorldPos.xz);
        float spireRefl = exp(-centerDist * 0.042) * (0.28 + uAudioEnergy * 0.38);
        col += vec3(0.22, 0.86, 0.95) * spireRefl;

        // Luminous expanding crystal-strike ripples
        vec3 rippleCol = mix(vec3(0.35, 0.95, 1.0), vec3(0.84, 0.55, 1.0), 0.38);
        col += rippleCol * vRippleGlow * 0.85;

        // Specular starlight glints
        vec3 L = normalize(vec3(-0.35, 0.75, -0.55));
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 64.0);
        col += vec3(0.68, 0.95, 1.0) * spec * 0.42;

        // Blend seamlessly into twilight horizon fog
        float fogFactor = smoothstep(58.0, 195.0, centerDist);
        vec3 horizonCol = vec3(0.045, 0.11, 0.22);
        col = mix(col, horizonCol, fogFactor);

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -7.2;
  return mesh;
}

// ============================================================================
// Floating Crystalline Stone Island, Spire, Flora, & Fireflies
// ============================================================================
function createFloatingIsland() {
  const group = new THREE.Group();

  // 1. Sculpted underside craggy floating rock mass
  const underGeo = new THREE.CylinderGeometry(14.3, 1.6, 8.8, 24, 8, false);
  const posAttr = underGeo.attributes.position;
  const colors = [];
  const cTop = new THREE.Color(0x1f2b46);
  const cMid = new THREE.Color(0x12192e);
  const cVein = new THREE.Color(0x28d6e8);

  for (let i = 0; i < posAttr.count; i++) {
    let x = posAttr.getX(i);
    let y = posAttr.getY(i);
    let z = posAttr.getZ(i);
    const angle = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const t = (y + 4.4) / 8.8; // 0 at bottom tip, 1 at top rim

    if (t < 0.96 && r > 0.2) {
      const crag =
        Math.sin(angle * 7.0 + y * 0.7) * 0.65 +
        Math.cos(angle * 11.0 - y * 0.5) * 0.42 +
        Math.sin(angle * 3.0 + t * 5.0) * 0.55;
      const scale = 1.0 + (crag * (1.0 - t * 0.65)) / Math.max(2.5, r);
      x *= scale;
      z *= scale;
      if (t < 0.12) {
        y -= Math.abs(Math.sin(angle * 5.0)) * 0.9;
      }
      posAttr.setXYZ(i, x, y, z);
    }

    const veinFactor = Math.max(0, Math.sin(angle * 6.0 + y * 1.1) - 0.82) * 3.2;
    const col = cMid.clone().lerp(cTop, t);
    if (veinFactor > 0.05) {
      col.lerp(cVein, Math.min(0.65, veinFactor));
    }
    colors.push(col.r, col.g, col.b);
  }
  underGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  underGeo.computeVertexNormals();

  const underMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.22,
    flatShading: true
  });
  const underMesh = new THREE.Mesh(underGeo, underMat);
  underMesh.position.y = -4.6;
  group.add(underMesh);

  // 2. Main terraced sanctuary stone deck
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x1a2642,
    roughness: 0.55,
    metalness: 0.28,
    flatShading: false
  });
  const deckGeo = new THREE.CylinderGeometry(14.5, 14.1, 0.75, 48);
  const deck = new THREE.Mesh(deckGeo, stoneMat);
  deck.position.y = -0.375;
  group.add(deck);

  // Outer carved rim ring
  const rimGeo = new THREE.TorusGeometry(14.2, 0.28, 10, 48);
  rimGeo.rotateX(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x263861,
    roughness: 0.42,
    metalness: 0.45
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.position.y = 0.04;
  group.add(rim);

  // Inner raised sanctuary dais for the spire
  const daisMat = new THREE.MeshStandardMaterial({
    color: 0x223358,
    roughness: 0.42,
    metalness: 0.35
  });
  const dais1 = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.55, 0.38, 24), daisMat);
  dais1.position.y = 0.19;
  group.add(dais1);

  const dais2 = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.35, 0.34, 12), daisMat);
  dais2.position.y = 0.52;
  group.add(dais2);

  // Glowing floor concentric runic tracks aligned with the 3 crystal rings
  const trackColors = [0x3b8dff, 0x3bf5d4, 0xd088ff];
  RING_CONFIG.forEach((cfg, idx) => {
    const trackGeo = new THREE.RingGeometry(cfg.radius - 0.09, cfg.radius + 0.09, 64);
    trackGeo.rotateX(-Math.PI / 2);
    const trackMat = new THREE.MeshBasicMaterial({
      color: trackColors[idx],
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const track = new THREE.Mesh(trackGeo, trackMat);
    track.position.y = 0.025 + idx * 0.005;
    group.add(track);
  });

  // 8 radial glowing stone floor inlays
  const spokeMat = new THREE.MeshBasicMaterial({
    color: 0x4ae8ff,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 9.6), spokeMat);
    spoke.rotation.x = -Math.PI / 2;
    spoke.rotation.z = -angle + Math.PI / 2;
    spoke.position.set(Math.cos(angle) * 8.9, 0.022, Math.sin(angle) * 8.9);
    group.add(spoke);
  }

  // 8 perimeter carved stone lanterns with glowing crystal tops
  const lanternBaseMat = new THREE.MeshStandardMaterial({
    color: 0x243456,
    roughness: 0.52,
    metalness: 0.35
  });
  const lanternCrystalGeo = createCrystalPrismGeometry(0.24, 0.78);
  const lanternCrystalMat = new THREE.MeshStandardMaterial({
    color: 0x7ff6ff,
    emissive: 0x2ad8ff,
    emissiveIntensity: 1.5,
    roughness: 0.15,
    metalness: 0.1
  });

  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r = 13.7;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.52, 1.15, 6), lanternBaseMat);
    plinth.position.set(x, 0.57, z);
    group.add(plinth);

    const gem = new THREE.Mesh(lanternCrystalGeo, lanternCrystalMat);
    gem.position.set(x, 1.55, z);
    group.add(gem);
  }

  // Orbiting satellite floating rock/crystal shards around the island
  const satellites = [];
  const shardGeo = createCrystalPrismGeometry(0.45, 1.65);
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0x3f659c,
    emissive: 0x2268a8,
    emissiveIntensity: 0.55,
    roughness: 0.35,
    metalness: 0.4,
    flatShading: true
  });

  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    const dist = 17.5 + (i % 3) * 2.8;
    const baseY = -1.2 + (i % 4) * 1.15;
    const shard = new THREE.Mesh(shardGeo, shardMat);
    const sc = 0.7 + (i % 3) * 0.42;
    shard.scale.set(sc, sc * 1.1, sc);
    shard.position.set(Math.cos(angle) * dist, baseY, Math.sin(angle) * dist);
    shard.rotation.set((i % 3) * 0.22, angle, (i % 2 ? 1 : -1) * 0.18);
    group.add(shard);
    satellites.push({ mesh: shard, angle, dist, baseY, speed: 0.04 + (i % 3) * 0.015, phase: i * 1.3 });
  }

  return { group, satellites };
}

function createCentralSpire(envMap) {
  const group = new THREE.Group();

  const spireMat = new THREE.MeshPhysicalMaterial({
    color: 0x9ef5ff,
    emissive: 0x1e66aa,
    emissiveIntensity: 0.55,
    roughness: 0.08,
    metalness: 0.08,
    transmission: 0.62,
    thickness: 2.2,
    ior: 1.55,
    iridescence: 0.9,
    iridescenceIOR: 1.4,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMap,
    envMapIntensity: 1.4
  });

  // Main towering central hexagonal spire
  const mainGeo = createCrystalPrismGeometry(1.48, 12.6, 0.65);
  const mainSpire = new THREE.Mesh(mainGeo, spireMat);
  mainSpire.position.y = 6.2;
  group.add(mainSpire);

  // 6 tilted crown spires around the main spire
  const secGeo = createCrystalPrismGeometry(0.76, 6.4, 0.55);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const mesh = new THREE.Mesh(secGeo, spireMat);
    mesh.position.set(Math.cos(angle) * 1.75, 3.3, Math.sin(angle) * 1.75);
    mesh.rotation.y = -angle;
    mesh.rotation.z = -0.24;
    group.add(mesh);
  }

  // 12 smaller base crystalline clusters
  const smallGeo = createCrystalPrismGeometry(0.42, 2.8, 0.5);
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + 0.15;
    const r = 2.45 + (i % 2) * 0.45;
    const mesh = new THREE.Mesh(smallGeo, spireMat);
    mesh.position.set(Math.cos(angle) * r, 1.45 + (i % 2) * 0.25, Math.sin(angle) * r);
    mesh.rotation.y = -angle;
    mesh.rotation.z = -0.38 - (i % 3) * 0.08;
    group.add(mesh);
  }

  // Pulsing emissive inner energy core
  const coreGeo = new THREE.OctahedronGeometry(0.92, 1);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x5ff6ff,
    emissiveIntensity: 2.6,
    roughness: 0.1,
    metalness: 0.0
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.position.y = 5.7;
  group.add(core);

  // Inner halo glow sphere
  const haloGeo = new THREE.SphereGeometry(1.65, 24, 24);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x56f0ff,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.y = 5.7;
  group.add(halo);

  // 3 Floating Runic Light Rings
  const runicRings = [];
  const ringSpecs = [
    { r: 3.1, h: 0.52, y: 7.4, tiltX: 0.28, tiltZ: 0.14, speed: 0.28, c1: '#5df2ff', c2: '#53ffc2' },
    { r: 3.9, h: 0.46, y: 5.5, tiltX: -0.22, tiltZ: 0.31, speed: -0.21, c1: '#c58aff', c2: '#5df2ff' },
    { r: 2.45, h: 0.38, y: 9.4, tiltX: 0.18, tiltZ: -0.26, speed: 0.38, c1: '#ffd97d', c2: '#5df2ff' }
  ];

  ringSpecs.forEach((spec) => {
    const tex = createRunicRingTexture(spec.c1, spec.c2);
    const geo = new THREE.CylinderGeometry(spec.r, spec.r, spec.h, 48, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.y = spec.y;
    ring.rotation.x = spec.tiltX;
    ring.rotation.z = spec.tiltZ;
    group.add(ring);
    runicRings.push({ mesh: ring, speed: spec.speed, baseY: spec.y });
  });

  // Central spire point light
  const spireLight = new THREE.PointLight(0x63f3ff, 5.5, 36, 1.4);
  spireLight.position.set(0, 6.0, 0);
  group.add(spireLight);

  return { group, core, coreMat, halo, haloMat, spireMat, spireLight, runicRings };
}

function createBioluminescentFlora() {
  const group = new THREE.Group();

  // Lotus petal geometry
  const petalGeo = new THREE.ConeGeometry(0.18, 0.56, 4);
  petalGeo.translate(0, 0.28, 0);
  const lotusMatA = new THREE.MeshStandardMaterial({
    color: 0x74ffe6,
    emissive: 0x22d9bd,
    emissiveIntensity: 1.1,
    roughness: 0.25
  });
  const lotusMatB = new THREE.MeshStandardMaterial({
    color: 0xe2a8ff,
    emissive: 0x9b4dff,
    emissiveIntensity: 1.15,
    roughness: 0.25
  });
  const heartMat = new THREE.MeshBasicMaterial({ color: 0xffe48f });
  const heartGeo = new THREE.SphereGeometry(0.11, 8, 8);

  function addLotus(x, y, z, scale, useViolet) {
    const lotus = new THREE.Group();
    const mat = useViolet ? lotusMatB : lotusMatA;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const p = new THREE.Mesh(petalGeo, mat);
      p.rotation.y = a;
      p.rotation.z = 0.85;
      lotus.add(p);
    }
    const heart = new THREE.Mesh(heartGeo, heartMat);
    heart.position.y = 0.14;
    lotus.add(heart);
    lotus.position.set(x, y, z);
    lotus.scale.setScalar(scale);
    group.add(lotus);
  }

  // Bioluminescent fern frond
  const fernGeo = new THREE.PlaneGeometry(0.32, 1.1, 1, 4);
  const fPos = fernGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const fy = fPos.getY(i) + 0.55;
    const bend = fy * fy * 0.42;
    const taper = 1.0 - Math.abs(fy - 0.45) * 0.72;
    fPos.setX(i, fPos.getX(i) * Math.max(0.15, taper));
    fPos.setY(i, fy);
    fPos.setZ(i, bend);
  }
  fernGeo.computeVertexNormals();
  const fernMat = new THREE.MeshStandardMaterial({
    color: 0x3ef0c8,
    emissive: 0x16a89a,
    emissiveIntensity: 0.85,
    side: THREE.DoubleSide,
    roughness: 0.4
  });

  function addFernCluster(x, y, z, scale) {
    const cluster = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const frond = new THREE.Mesh(fernGeo, fernMat);
      frond.rotation.y = (i / 5) * Math.PI * 2 + Math.random() * 0.4;
      frond.rotation.x = 0.25 + (i % 2) * 0.18;
      cluster.add(frond);
    }
    cluster.position.set(x, y, z);
    cluster.scale.setScalar(scale);
    group.add(cluster);
  }

  // Place lotus and fern clusters naturally around dais edge and outer rim
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.12;
    const r = i % 2 === 0 ? 12.75 : 4.25;
    const y = i % 2 === 0 ? 0.02 : 0.38;
    addLotus(Math.cos(a) * r, y, Math.sin(a) * r, i % 2 === 0 ? 0.95 : 0.72, i % 3 === 0);
  }

  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + 0.28;
    const r = 13.05 + (i % 2) * 0.45;
    addFernCluster(Math.cos(a) * r, 0.0, Math.sin(a) * r, 0.85 + (i % 3) * 0.2);
  }

  return group;
}

function createFireflies(count = 350) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const cGold = new THREE.Color(0xffdc7a);
  const cCyan = new THREE.Color(0x52ffe8);
  const cViolet = new THREE.Color(0xd296ff);

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 2.6 + Math.random() * 14.5;
    const y = 0.6 + Math.random() * 10.5;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(angle) * radius;

    seeds[i * 3] = Math.random() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.5 + Math.random() * 1.2;
    seeds[i * 3 + 2] = 0.7 + Math.random() * 1.4;

    const r = Math.random();
    const c = r < 0.46 ? cGold : r < 0.86 ? cCyan : cViolet;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
    },
    vertexShader: `
      attribute vec3 aSeed;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec3 p = position;
        float t = uTime * aSeed.y + aSeed.x;
        p.x += sin(t * 0.75) * 0.85;
        p.y += sin(t * 1.15 + aSeed.x) * 0.65;
        p.z += cos(t * 0.68) * 0.85;

        vColor = aColor;
        vAlpha = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * (1.8 + aSeed.z * 1.6) + aSeed.x * 3.0));

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (28.0 * aSeed.z * uPixelRatio) / max(1.0, -mvPos.z);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.04, d);
        gl_FragColor = vec4(vColor, glow * glow * vAlpha);
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ============================================================================
// Strike Effects: Vertical Light-Beam Pillars & Rising Particle Fountains
// ============================================================================
class StrikeEffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.pillars = [];
    this.fountains = [];

    // Pool of 24 vertical light-beam pillars
    const pillarGeo = new THREE.CylinderGeometry(0.18, 0.58, 22, 12, 1, true);
    pillarGeo.translate(0, 11, 0);
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x5df2ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(pillarGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.pillars.push({ mesh, mat, age: 99, life: 0.95 });
    }
    this.pillarCursor = 0;

    // Rising spark particle system (360 pooled sparks)
    this.maxSparks = 360;
    this.sparkPos = new Float32Array(this.maxSparks * 3);
    this.sparkVel = new Float32Array(this.maxSparks * 3);
    this.sparkCol = new Float32Array(this.maxSparks * 3);
    this.sparkAge = new Float32Array(this.maxSparks).fill(99);
    this.sparkLife = new Float32Array(this.maxSparks).fill(1.0);
    this.sparkCursor = 0;

    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3));

    const sparkMat = new THREE.PointsMaterial({
      size: 0.34,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    scene.add(this.sparkPoints);
  }

  trigger(worldPos, colorHex) {
    // 1. Activate vertical light-beam pillar
    const p = this.pillars[this.pillarCursor];
    this.pillarCursor = (this.pillarCursor + 1) % this.pillars.length;
    p.mesh.position.set(worldPos.x, worldPos.y - 0.5, worldPos.z);
    p.mesh.scale.set(1, 0.25, 1);
    p.mat.color.setHex(colorHex);
    p.mat.opacity = 0.68;
    p.age = 0;
    p.life = 0.92;
    p.mesh.visible = true;

    // 2. Burst 18 rising fountain sparks
    const c = new THREE.Color(colorHex);
    for (let i = 0; i < 18; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
      const a = Math.random() * Math.PI * 2;
      const spread = 0.35 + Math.random() * 0.95;
      this.sparkPos[idx * 3] = worldPos.x + Math.cos(a) * 0.25;
      this.sparkPos[idx * 3 + 1] = worldPos.y + 0.1;
      this.sparkPos[idx * 3 + 2] = worldPos.z + Math.sin(a) * 0.25;

      this.sparkVel[idx * 3] = Math.cos(a) * spread;
      this.sparkVel[idx * 3 + 1] = 3.2 + Math.random() * 3.8;
      this.sparkVel[idx * 3 + 2] = Math.sin(a) * spread;

      this.sparkCol[idx * 3] = Math.min(1, c.r + 0.2);
      this.sparkCol[idx * 3 + 1] = Math.min(1, c.g + 0.2);
      this.sparkCol[idx * 3 + 2] = Math.min(1, c.b + 0.2);

      this.sparkAge[idx] = 0;
      this.sparkLife[idx] = 0.9 + Math.random() * 0.75;
    }
  }

  update(dt) {
    for (let i = 0; i < this.pillars.length; i++) {
      const p = this.pillars[i];
      if (!p.mesh.visible) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.mesh.scale.set(1.0 + t * 0.85, 0.25 + Math.min(1, t * 2.8) * 0.95, 1.0 + t * 0.85);
      p.mat.opacity = (1 - t) * (1 - t) * 0.65;
    }

    let anySpark = false;
    for (let i = 0; i < this.maxSparks; i++) {
      if (this.sparkAge[i] >= this.sparkLife[i]) {
        this.sparkPos[i * 3 + 1] = -999;
        continue;
      }
      anySpark = true;
      this.sparkAge[i] += dt;
      const t = this.sparkAge[i] / this.sparkLife[i];
      // Gentle upward spiral drift
      const vx = this.sparkVel[i * 3];
      const vz = this.sparkVel[i * 3 + 2];
      const rot = dt * 1.4;
      const nvx = vx * Math.cos(rot) - vz * Math.sin(rot);
      const nvz = vx * Math.sin(rot) + vz * Math.cos(rot);
      this.sparkVel[i * 3] = nvx * 0.985;
      this.sparkVel[i * 3 + 2] = nvz * 0.985;
      this.sparkVel[i * 3 + 1] *= 0.982;

      this.sparkPos[i * 3] += this.sparkVel[i * 3] * dt;
      this.sparkPos[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
      this.sparkPos[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;

      if (t > 0.7) {
        const fade = 1 - (t - 0.7) / 0.3;
        this.sparkCol[i * 3] *= Math.max(0.85, fade);
        this.sparkCol[i * 3 + 1] *= Math.max(0.85, fade);
        this.sparkCol[i * 3 + 2] *= Math.max(0.85, fade);
      }
    }
    if (anySpark) {
      this.sparkPoints.geometry.attributes.position.needsUpdate = true;
      this.sparkPoints.geometry.attributes.color.needsUpdate = true;
    }
  }
}

// ============================================================================
// Main Application
// ============================================================================
const loaderBar = document.getElementById('loader-bar');
const loaderStatus = document.getElementById('loader-status');
const loadingScreen = document.getElementById('loading-screen');

function setProgress(pct, text) {
  if (loaderBar) loaderBar.style.width = `${pct}%`;
  if (loaderStatus) loaderStatus.textContent = text;
}

const toastEl = document.getElementById('toast');
let toastTimer = null;
function showToast(msg, ms = 2400) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

// DOM References
const canvasHost = document.getElementById('canvas-host');
const btnModeCompose = document.getElementById('btn-mode-compose');
const btnModeTrials = document.getElementById('btn-mode-trials');
const btnCamMode = document.getElementById('btn-cam-mode');
const btnAudio = document.getElementById('btn-audio');
const btnHideHud = document.getElementById('btn-hide-hud');
const audioBanner = document.getElementById('audio-banner');
const composeDock = document.getElementById('compose-dock');
const trialsPanel = document.getElementById('trials-panel');
const btnPlay = document.getElementById('btn-play');
const bpmSlider = document.getElementById('bpm-slider');
const bpmReadout = document.getElementById('bpm-readout');
const scaleSelect = document.getElementById('scale-select');
const presetSelect = document.getElementById('preset-select');
const btnPhase = document.getElementById('btn-phase');
const btnClear = document.getElementById('btn-clear');
const btnShareToggle = document.getElementById('btn-share-toggle');
const shareBar = document.getElementById('share-bar');
const patternCodeInput = document.getElementById('pattern-code-input');
const btnCopyCode = document.getElementById('btn-copy-code');
const btnLoadCode = document.getElementById('btn-load-code');
const stepStripEl = document.getElementById('step-strip');
const debugOverlay = document.getElementById('debug-overlay');

// Echo Trials UI
const trialsPromptEl = document.getElementById('trials-prompt');
const trialScoreEl = document.getElementById('trial-score');
const trialStreakEl = document.getElementById('trial-streak');
const trialAccEl = document.getElementById('trial-acc');
const trialBestEl = document.getElementById('trial-best');
const phraseDotsEl = document.getElementById('phrase-dots');
const btnTrialReplay = document.getElementById('btn-trial-replay');
const btnTrialRetry = document.getElementById('btn-trial-retry');
const btnTrialRestart = document.getElementById('btn-trial-restart');

// Build 16-step indicator cells
const stepCells = [];
for (let s = 0; s < 16; s++) {
  const cell = document.createElement('div');
  cell.className = 'step-cell' + (s % 4 === 0 ? ' beat' : '');
  stepStripEl.appendChild(cell);
  stepCells.push(cell);
}

// ============================================================================
// Scene, Renderer, Post-Processing Setup
// ============================================================================
setProgress(15, 'Initializing WebGL crystal renderer...');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: false
});
let currentPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(currentPixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.outputColorSpace = THREE.SRGBColorSpace;
canvasHost.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x040714);
scene.fog = new THREE.FogExp2(0x061024, 0.0052);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 400);
camera.position.set(0, 12.6, 24.5);

// PMREM RoomEnvironment for crisp physical crystal reflections
const pmrem = new THREE.PMREMGenerator(renderer);
const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
const envMap = envRT.texture;
scene.environment = envMap;

// Post-processing Composer + UnrealBloomPass
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.32, // strength
  0.42, // radius
  0.88  // threshold
);
composer.addPass(bloomPass);

const outputPass = new OutputPass();
composer.addPass(outputPass);

// Lighting
const hemiLight = new THREE.HemisphereLight(0x74d8ff, 0x151e3d, 0.72);
scene.add(hemiLight);

const moonLight = new THREE.DirectionalLight(0xaee6ff, 1.35);
moonLight.position.set(-18, 28, -22);
scene.add(moonLight);

const rimLight = new THREE.DirectionalLight(0xd185ff, 0.75);
rimLight.position.set(20, 12, 18);
scene.add(rimLight);

setProgress(38, 'Sculpting aurora sky and cloud sea...');

const auroraSky = createAuroraSky();
scene.add(auroraSky);

const starField = createStarParallaxField();
scene.add(starField);

const cloudSea = createCloudSea();
scene.add(cloudSea);

setProgress(62, 'Raising floating sanctuary and central spire...');

const island = createFloatingIsland();
scene.add(island.group);

const spire = createCentralSpire(envMap);
scene.add(spire.group);

const flora = createBioluminescentFlora();
scene.add(flora);

const fireflies = createFireflies(350);
scene.add(fireflies);

const strikeFX = new StrikeEffectsManager(scene);

// ============================================================================
// 24 Interactive Musical Crystal Keys (3 Concentric Rings x 8)
// ============================================================================
setProgress(82, 'Tuning 24 harmonic crystal keys...');

const crystalNodes = [];
const crystalMeshes = [];
const crystalGroup = new THREE.Group();
scene.add(crystalGroup);

const crystalGeoUnit = createCrystalPrismGeometry(1.0, 1.0, 0.45);
const haloRingGeo = new THREE.RingGeometry(0.68, 0.86, 24);
haloRingGeo.rotateX(-Math.PI / 2);

for (let r = 0; r < 3; r++) {
  const cfg = RING_CONFIG[r];
  for (let c = 0; c < 8; c++) {
    const angle = (c / 8) * Math.PI * 2;
    const x = Math.cos(angle) * cfg.radius;
    const z = Math.sin(angle) * cfg.radius;

    const holder = new THREE.Group();
    holder.position.set(x, cfg.y, z);
    crystalGroup.add(holder);

    const mat = new THREE.MeshPhysicalMaterial({
      color: cfg.colorHex,
      emissive: cfg.emissiveHex,
      emissiveIntensity: 0.22,
      roughness: 0.1,
      metalness: 0.08,
      transmission: 0.55,
      thickness: 1.1,
      ior: 1.52,
      iridescence: 0.85,
      iridescenceIOR: 1.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMap,
      envMapIntensity: 1.35
    });

    const mesh = new THREE.Mesh(crystalGeoUnit, mat);
    mesh.scale.set(cfg.scale[0], cfg.scale[1], cfg.scale[2]);
    mesh.userData = { ring: r, crystal: c };
    holder.add(mesh);

    // Floating status halo ring around crystal base
    const statusMat = new THREE.MeshBasicMaterial({
      color: cfg.beamColor,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const statusRing = new THREE.Mesh(haloRingGeo, statusMat);
    statusRing.position.y = -cfg.scale[1] * 0.48;
    statusRing.scale.setScalar(r === 0 ? 1.15 : r === 1 ? 0.95 : 0.78);
    holder.add(statusRing);

    const node = {
      ring: r,
      crystal: c,
      angle,
      baseY: cfg.y,
      holder,
      mesh,
      mat,
      statusRing,
      statusMat,
      strikeVel: 0,
      strikeOffset: 0,
      flash: 0,
      errorFlash: 0,
      guideFlash: 0,
      hovered: false,
      phaseSeed: r * 2.1 + c * 0.78
    };
    crystalNodes.push(node);
    crystalMeshes.push(mesh);
  }
}

function getNode(ring, crystal) {
  return crystalNodes[ring * 8 + crystal];
}

// ============================================================================
// Sweeping Sequencer Light Beam & Trial Guide Beam
// ============================================================================
const sweepGroup = new THREE.Group();
scene.add(sweepGroup);

const sweepCurtainGeo = new THREE.PlaneGeometry(11.4, 6.2);
sweepCurtainGeo.translate(5.7, 3.1, 0);
const sweepCurtainMat = new THREE.MeshBasicMaterial({
  color: 0x62f4ff,
  transparent: true,
  opacity: 0.14,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});
const sweepCurtain = new THREE.Mesh(sweepCurtainGeo, sweepCurtainMat);
sweepGroup.add(sweepCurtain);

const sweepFloorGeo = new THREE.PlaneGeometry(11.8, 0.32);
sweepFloorGeo.rotateX(-Math.PI / 2);
sweepFloorGeo.translate(5.9, 0.06, 0);
const sweepFloorMat = new THREE.MeshBasicMaterial({
  color: 0x8efcff,
  transparent: true,
  opacity: 0.55,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});
const sweepFloor = new THREE.Mesh(sweepFloorGeo, sweepFloorMat);
sweepGroup.add(sweepFloor);

// Guide laser from Spire core to active Echo Trial crystal
const guideLineGeo = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(0, 5.7, 0),
  new THREE.Vector3(0, 5.7, 0)
]);
const guideLineMat = new THREE.LineBasicMaterial({
  color: 0xffe48f,
  transparent: true,
  opacity: 0,
  blending: THREE.AdditiveBlending
});
const guideLine = new THREE.Line(guideLineGeo, guideLineMat);
scene.add(guideLine);
let guideBeamTimer = 0;

// ============================================================================
// Ripple Injector for Cloud Sea
// ============================================================================
let rippleCursor = 0;
function spawnCloudRipple(x, z, intensity = 1.0) {
  const arr = cloudSea.material.uniforms.uRipples.value;
  arr[rippleCursor].set(x, z, elapsedTime, intensity);
  rippleCursor = (rippleCursor + 1) % MAX_RIPPLES;
}

// ============================================================================
// Controls: Orbit Mode & Walk Mode
// ============================================================================
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0, 3.2, 0);
controls.minDistance = 8.5;
controls.maxDistance = 42;
controls.maxPolarAngle = Math.PI * 0.485;
controls.minPolarAngle = 0.14;

let cameraMode = 'orbit'; // 'orbit' | 'walk'
const walkState = {
  pos: new THREE.Vector3(0, 2.2, 12.2),
  vel: new THREE.Vector3(),
  yaw: 0,
  pitch: 0.16,
  keys: new Set(),
  dragging: false,
  lastX: 0,
  lastY: 0,
  bobPhase: 0
};

function setCameraMode(mode) {
  cameraMode = mode;
  if (mode === 'walk') {
    controls.enabled = false;
    walkState.pos.set(0, 2.2, 12.4);
    walkState.vel.set(0, 0, 0);
    walkState.yaw = 0;
    walkState.pitch = 0.18;
    btnCamMode.textContent = 'Camera: Walk';
    btnCamMode.classList.add('active-toggle');
    showToast('Walk mode: WASD or Arrow keys to stroll, drag to look');
  } else {
    controls.enabled = true;
    camera.position.set(0, 12.6, 24.5);
    controls.target.set(0, 3.2, 0);
    controls.update();
    btnCamMode.textContent = 'Camera: Orbit';
    btnCamMode.classList.remove('active-toggle');
    showToast('Orbit mode: drag to orbit, scroll to zoom');
  }
}

// ============================================================================
// Game State: Compose Sequencer + Echo Trials (10 Levels)
// ============================================================================
const audio = new HarmonicAudio();

let appMode = 'compose'; // 'compose' | 'trials'
let scaleKey = 'pentatonic';
let bpm = 108;
let isPlaying = true;
let editPhase = 3; // 3 = A+B, 1 = A (1..8), 2 = B (9..16)
let currentStep = 0;
let stepAccum = 0;
let grid = [
  new Array(8).fill(0),
  new Array(8).fill(0),
  new Array(8).fill(0)
];

// Echo Trials state
const TRIAL_LEVELS = [
  { length: 3, rings: [1], tempoMs: 680, title: 'Awakening Pulse' },
  { length: 4, rings: [1], tempoMs: 650, title: 'Crystal Echo' },
  { length: 4, rings: [1, 2], tempoMs: 630, title: 'Twin Harmonics' },
  { length: 5, rings: [0, 1], tempoMs: 610, title: 'Deep Foundation' },
  { length: 5, rings: [0, 1, 2], tempoMs: 590, title: 'Triad Convergence' },
  { length: 6, rings: [0, 1, 2], tempoMs: 565, title: 'Aurora Arpeggio' },
  { length: 7, rings: [0, 1, 2], tempoMs: 540, title: 'Skyward Resonance' },
  { length: 8, rings: [0, 1, 2], tempoMs: 515, title: 'Celestial Weave' },
  { length: 9, rings: [0, 1, 2], tempoMs: 490, title: 'Astral Crown' },
  { length: 10, rings: [0, 1, 2], tempoMs: 465, title: 'Grand Resonance' }
];

const trial = {
  level: 0,
  phase: 'idle', // 'listen' | 'repeat' | 'clear' | 'victory'
  sequence: [],  // array of { ring, crystal }
  inputIdx: 0,
  score: 0,
  streak: 0,
  maxStreak: 0,
  hits: 0,
  attempts: 0,
  levelMistakes: 0,
  bestScore: parseInt(safeGet('hcs_trial_best', '0'), 10) || 0,
  timers: []
};

function clearTrialTimers() {
  trial.timers.forEach((id) => clearTimeout(id));
  trial.timers.length = 0;
}

function updatePatternCodeDisplay() {
  patternCodeInput.value = encodePattern(scaleKey, bpm, grid);
}

function updateStepStripNotes() {
  for (let s = 0; s < 16; s++) {
    const station = s % 8;
    const bit = s < 8 ? 1 : 2;
    let active = false;
    for (let r = 0; r < 3; r++) {
      if ((grid[r][station] & bit) !== 0) {
        active = true;
        break;
      }
    }
    stepCells[s].classList.toggle('has-notes', active);
  }
}

function loadPreset(key) {
  const p = PRESETS[key] || PRESETS.aurora;
  scaleKey = p.scale;
  bpm = p.bpm;
  grid = p.grid.map((row) => row.slice());
  scaleSelect.value = scaleKey;
  bpmSlider.value = String(bpm);
  bpmReadout.textContent = `${bpm} BPM`;
  updateStepStripNotes();
  updatePatternCodeDisplay();
}

function computeStereoPan(worldPos) {
  const toCam = new THREE.Vector3().subVectors(worldPos, camera.position);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const dotR = toCam.dot(right);
  const dotF = Math.max(0.2, Math.abs(toCam.dot(forward)));
  return Math.max(-0.78, Math.min(0.78, (dotR / (dotF + 6)) * 0.9));
}

function strikeCrystal(ring, crystal, opts = {}) {
  const node = getNode(ring, crystal);
  if (!node) return;
  const worldPos = new THREE.Vector3();
  node.holder.getWorldPosition(worldPos);

  node.strikeVel = opts.gentle ? 2.4 : 4.8;
  node.flash = opts.guide ? 1.35 : 1.15;
  if (opts.guide) node.guideFlash = 1.0;

  const cfg = RING_CONFIG[ring];
  strikeFX.trigger(worldPos, opts.guide ? 0xffe48f : cfg.beamColor);
  spawnCloudRipple(worldPos.x, worldPos.z, opts.gentle ? 0.65 : 1.05);

  // Subtle spire core hue resonance
  spire.coreMat.emissive.lerp(new THREE.Color(cfg.beamColor), 0.35);

  if (opts.playSound !== false) {
    const freq = getCrystalFreq(scaleKey, ring, crystal);
    const pan = computeStereoPan(worldPos);
    audio.playCrystalNote(ring, freq, pan, opts.velocity ?? 0.85, opts.duration ?? 1.35);
  }
}

// ============================================================================
// Echo Trials Logic
// ============================================================================
function updateTrialsUI() {
  trialScoreEl.textContent = String(trial.score);
  const mult = Math.min(5, 1 + Math.floor(trial.streak / 3));
  trialStreakEl.textContent = `x${mult}`;
  const acc = trial.attempts > 0 ? Math.round((trial.hits / trial.attempts) * 100) : 100;
  trialAccEl.textContent = `${acc}%`;
  trialBestEl.textContent = String(trial.bestScore);
}

function renderPhraseDots(playingIdx = -1, missIdx = -1) {
  phraseDotsEl.innerHTML = '';
  for (let i = 0; i < trial.sequence.length; i++) {
    const dot = document.createElement('div');
    dot.className = 'phrase-dot';
    if (i === playingIdx) dot.classList.add('playing');
    else if (i === missIdx) dot.classList.add('miss');
    else if (i < trial.inputIdx) dot.classList.add('done');
    else if (trial.phase === 'repeat' && i === trial.inputIdx) dot.classList.add('current');
    phraseDotsEl.appendChild(dot);
  }
}

function generateTrialPhrase(levelIdx) {
  const cfg = TRIAL_LEVELS[levelIdx];
  const seq = [];
  let prevRing = cfg.rings[0];
  let prevCrystal = Math.floor(Math.random() * 8);
  for (let i = 0; i < cfg.length; i++) {
    const ring = cfg.rings[Math.floor(Math.random() * cfg.rings.length)];
    // Keep melodic motion musical by picking nearby or pleasing harmonic leaps
    const stepChoices = [-2, -1, 1, 2, 3];
    const delta = i === 0 ? 0 : stepChoices[Math.floor(Math.random() * stepChoices.length)];
    let crystal = (prevCrystal + delta + 8) % 8;
    if (i > 0 && ring === prevRing && crystal === prevCrystal) {
      crystal = (crystal + 2) % 8;
    }
    seq.push({ ring, crystal });
    prevRing = ring;
    prevCrystal = crystal;
  }
  return seq;
}

function aimGuideBeamAt(ring, crystal) {
  const node = getNode(ring, crystal);
  if (!node) return;
  const wp = new THREE.Vector3();
  node.holder.getWorldPosition(wp);
  const posArr = guideLine.geometry.attributes.position;
  posArr.setXYZ(0, 0, 5.7, 0);
  posArr.setXYZ(1, wp.x, wp.y, wp.z);
  posArr.needsUpdate = true;
  guideBeamTimer = 0.55;
}

function playCurrentTrialPhrase() {
  clearTrialTimers();
  const cfg = TRIAL_LEVELS[trial.level];
  trial.phase = 'listen';
  trial.inputIdx = 0;
  trialsPromptEl.textContent = `Level ${trial.level + 1} / 10 (${cfg.title}): Listen closely...`;
  renderPhraseDots(-1);

  trial.sequence.forEach((step, idx) => {
    const tId = setTimeout(() => {
      if (appMode !== 'trials') return;
      renderPhraseDots(idx);
      aimGuideBeamAt(step.ring, step.crystal);
      strikeCrystal(step.ring, step.crystal, { guide: true, velocity: 0.92, duration: 1.25 });
    }, 520 + idx * cfg.tempoMs);
    trial.timers.push(tId);
  });

  const endId = setTimeout(() => {
    if (appMode !== 'trials') return;
    trial.phase = 'repeat';
    trialsPromptEl.textContent = `Level ${trial.level + 1} / 10: Repeat the ${cfg.length}-note phrase!`;
    renderPhraseDots(-1);
  }, 620 + trial.sequence.length * cfg.tempoMs);
  trial.timers.push(endId);
}

function startTrialLevel(levelIdx, regenerate = true) {
  trial.level = levelIdx;
  trial.levelMistakes = 0;
  if (regenerate) {
    trial.sequence = generateTrialPhrase(levelIdx);
  }
  updateTrialsUI();
  playCurrentTrialPhrase();
}

function startNewTrialRun() {
  trial.score = 0;
  trial.streak = 0;
  trial.maxStreak = 0;
  trial.hits = 0;
  trial.attempts = 0;
  startTrialLevel(0, true);
}

function handleTrialCrystalClick(ring, crystal) {
  if (trial.phase !== 'repeat') return;
  const expected = trial.sequence[trial.inputIdx];
  trial.attempts++;

  if (expected && expected.ring === ring && expected.crystal === crystal) {
    trial.hits++;
    trial.streak++;
    trial.maxStreak = Math.max(trial.maxStreak, trial.streak);
    const mult = Math.min(5, 1 + Math.floor(trial.streak / 3));
    trial.score += 100 * mult;
    if (trial.score > trial.bestScore) {
      trial.bestScore = trial.score;
      safeSet('hcs_trial_best', trial.bestScore);
    }
    strikeCrystal(ring, crystal, { velocity: 0.95, duration: 1.4 });
    trial.inputIdx++;
    updateTrialsUI();
    renderPhraseDots(-1);

    if (trial.inputIdx >= trial.sequence.length) {
      // Level complete!
      trial.phase = 'clear';
      audio.playVictoryChord(scaleKey);
      const bonus = (trial.level + 1) * 150 + (trial.levelMistakes === 0 ? 250 : 0);
      trial.score += bonus;
      if (trial.score > trial.bestScore) {
        trial.bestScore = trial.score;
        safeSet('hcs_trial_best', trial.bestScore);
      }
      updateTrialsUI();

      if (trial.level >= TRIAL_LEVELS.length - 1) {
        trial.phase = 'victory';
        const acc = trial.attempts > 0 ? Math.round((trial.hits / trial.attempts) * 100) : 100;
        trialsPromptEl.textContent = `Sanctuary Mastered! Score: ${trial.score} | Accuracy: ${acc}% | Max Streak: ${trial.maxStreak}`;
        showToast('All 10 Echo Trials complete!', 4000);
      } else {
        trialsPromptEl.textContent = `Level ${trial.level + 1} Clear! +${bonus} Resonance Bonus`;
        const nextId = setTimeout(() => {
          if (appMode === 'trials') startTrialLevel(trial.level + 1, true);
        }, 1650);
        trial.timers.push(nextId);
      }
    }
  } else {
    // Wrong crystal
    trial.streak = 0;
    trial.levelMistakes++;
    const node = getNode(ring, crystal);
    if (node) node.errorFlash = 1.0;
    audio.playErrorTone();
    updateTrialsUI();
    renderPhraseDots(-1, trial.inputIdx);
    if (trial.levelMistakes >= 3) {
      trialsPromptEl.textContent = 'Harmonic dissonance! Click Replay Phrase or Retry Level.';
    } else {
      trialsPromptEl.textContent = `Not that crystal (${3 - trial.levelMistakes} tries before replay hint)`;
    }
  }
}

// ============================================================================
// Mode Switching & UI Event Listeners
// ============================================================================
function unlockAudioFromGesture() {
  if (audio.unlock()) {
    audioBanner.classList.add('hidden');
    btnAudio.textContent = audio.muted ? 'Sound: Muted' : 'Sound: On';
    btnAudio.classList.toggle('active-toggle', !audio.muted);
  }
}

function setAppMode(mode) {
  appMode = mode;
  clearTrialTimers();
  const isCompose = mode === 'compose';
  btnModeCompose.classList.toggle('active', isCompose);
  btnModeTrials.classList.toggle('active', !isCompose);
  composeDock.classList.toggle('hidden', !isCompose);
  trialsPanel.classList.toggle('visible', !isCompose);
  sweepGroup.visible = isCompose;

  if (!isCompose) {
    unlockAudioFromGesture();
    startNewTrialRun();
  } else {
    guideBeamTimer = 0;
    guideLineMat.opacity = 0;
  }
}

btnModeCompose.addEventListener('click', () => setAppMode('compose'));
btnModeTrials.addEventListener('click', () => setAppMode('trials'));

btnCamMode.addEventListener('click', () => {
  setCameraMode(cameraMode === 'orbit' ? 'walk' : 'orbit');
});

audioBanner.addEventListener('click', () => {
  unlockAudioFromGesture();
  showToast('Cathedral WebAudio synthesizer active');
});

btnAudio.addEventListener('click', () => {
  if (!audio.unlocked) {
    unlockAudioFromGesture();
    showToast('Cathedral WebAudio synthesizer active');
    return;
  }
  audio.setMuted(!audio.muted);
  btnAudio.textContent = audio.muted ? 'Sound: Muted' : 'Sound: On';
  btnAudio.classList.toggle('active-toggle', !audio.muted);
});

let dockCollapsed = false;
btnHideHud.addEventListener('click', () => {
  dockCollapsed = !dockCollapsed;
  if (appMode === 'compose') {
    composeDock.classList.toggle('hidden', dockCollapsed);
  } else {
    trialsPanel.classList.toggle('visible', !dockCollapsed);
  }
  btnHideHud.classList.toggle('active-toggle', dockCollapsed);
});

btnPlay.addEventListener('click', () => {
  unlockAudioFromGesture();
  isPlaying = !isPlaying;
  btnPlay.textContent = isPlaying ? 'Pause' : 'Play';
});

bpmSlider.addEventListener('input', () => {
  bpm = parseInt(bpmSlider.value, 10);
  bpmReadout.textContent = `${bpm} BPM`;
  updatePatternCodeDisplay();
});

scaleSelect.addEventListener('change', () => {
  unlockAudioFromGesture();
  scaleKey = scaleSelect.value;
  updatePatternCodeDisplay();
  showToast(`Scale: ${SCALES[scaleKey].name}`);
});

presetSelect.addEventListener('change', () => {
  unlockAudioFromGesture();
  loadPreset(presetSelect.value);
  showToast(`Loaded preset: ${presetSelect.options[presetSelect.selectedIndex].text}`);
});

btnPhase.addEventListener('click', () => {
  if (editPhase === 3) {
    editPhase = 1;
    btnPhase.textContent = 'Phase: A (1-8)';
  } else if (editPhase === 1) {
    editPhase = 2;
    btnPhase.textContent = 'Phase: B (9-16)';
  } else {
    editPhase = 3;
    btnPhase.textContent = 'Phase: A+B';
  }
});

btnClear.addEventListener('click', () => {
  for (let r = 0; r < 3; r++) grid[r].fill(0);
  updateStepStripNotes();
  updatePatternCodeDisplay();
  showToast('Sequencer cleared');
});

btnShareToggle.addEventListener('click', () => {
  shareBar.classList.toggle('open');
  if (shareBar.classList.contains('open')) {
    updatePatternCodeDisplay();
  }
});

btnCopyCode.addEventListener('click', () => {
  updatePatternCodeDisplay();
  const code = patternCodeInput.value;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(
        () => showToast('Pattern code copied'),
        () => {
          patternCodeInput.select();
          showToast('Select and copy the pattern code');
        }
      );
    } else {
      patternCodeInput.select();
      showToast('Select and copy the pattern code');
    }
  } catch {
    patternCodeInput.select();
    showToast('Select and copy the pattern code');
  }
});

btnLoadCode.addEventListener('click', () => {
  const decoded = decodePattern(patternCodeInput.value);
  if (!decoded) {
    showToast('Invalid pattern code (expected HCS1-...)');
    return;
  }
  scaleKey = decoded.scale;
  bpm = decoded.bpm;
  grid = decoded.grid;
  scaleSelect.value = scaleKey;
  bpmSlider.value = String(bpm);
  bpmReadout.textContent = `${bpm} BPM`;
  updateStepStripNotes();
  updatePatternCodeDisplay();
  showToast('Pattern loaded!');
});

btnTrialReplay.addEventListener('click', () => {
  unlockAudioFromGesture();
  if (appMode === 'trials' && trial.phase !== 'victory') {
    playCurrentTrialPhrase();
  }
});

btnTrialRetry.addEventListener('click', () => {
  unlockAudioFromGesture();
  if (appMode === 'trials') {
    startTrialLevel(trial.level, false);
  }
});

btnTrialRestart.addEventListener('click', () => {
  unlockAudioFromGesture();
  if (appMode === 'trials') {
    startNewTrialRun();
  }
});

// ============================================================================
// Pointer & Touch Raycasting + Walk Camera Input
// ============================================================================
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
let pointerDownX = 0;
let pointerDownY = 0;
let hoveredNode = null;

function updatePointerNDC(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
}

renderer.domElement.addEventListener('pointerdown', (e) => {
  pointerDownX = e.clientX;
  pointerDownY = e.clientY;
  if (cameraMode === 'walk') {
    walkState.dragging = true;
    walkState.lastX = e.clientX;
    walkState.lastY = e.clientY;
  }
});

renderer.domElement.addEventListener('pointermove', (e) => {
  if (cameraMode === 'walk' && walkState.dragging) {
    const dx = e.clientX - walkState.lastX;
    const dy = e.clientY - walkState.lastY;
    walkState.lastX = e.clientX;
    walkState.lastY = e.clientY;
    walkState.yaw -= dx * 0.0045;
    walkState.pitch = Math.max(-0.55, Math.min(0.85, walkState.pitch - dy * 0.0038));
    return;
  }

  updatePointerNDC(e.clientX, e.clientY);
  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObjects(crystalMeshes, false);
  const nextHover = hits.length > 0 ? getNode(hits[0].object.userData.ring, hits[0].object.userData.crystal) : null;

  if (hoveredNode && hoveredNode !== nextHover) {
    hoveredNode.hovered = false;
  }
  hoveredNode = nextHover;
  if (hoveredNode) {
    hoveredNode.hovered = true;
    renderer.domElement.style.cursor = 'pointer';
  } else {
    renderer.domElement.style.cursor = 'grab';
  }
});

renderer.domElement.addEventListener('pointerup', (e) => {
  walkState.dragging = false;
  const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
  if (dist > 9) return; // Ignore orbit/look drags

  unlockAudioFromGesture();

  updatePointerNDC(e.clientX, e.clientY);
  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObjects(crystalMeshes, false);
  if (hits.length === 0) return;

  const { ring, crystal } = hits[0].object.userData;
  if (appMode === 'compose') {
    const cur = grid[ring][crystal];
    if ((cur & editPhase) === editPhase) {
      grid[ring][crystal] = cur & ~editPhase;
      // Soft tactile pulse on toggle-off
      const node = getNode(ring, crystal);
      if (node) node.strikeVel = -1.6;
    } else {
      grid[ring][crystal] = cur | editPhase;
      strikeCrystal(ring, crystal, { velocity: 0.92, duration: 1.45 });
    }
    updateStepStripNotes();
    updatePatternCodeDisplay();
  } else {
    handleTrialCrystalClick(ring, crystal);
  }
});

// Keyboard shortcuts: WASD/Arrows for Walk, Space for Play/Pause, F3 Stats, F9 Screenshot
let showDebug = false;

window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;

  if (e.key === 'F3') {
    e.preventDefault();
    showDebug = !showDebug;
    debugOverlay.classList.toggle('visible', showDebug);
    return;
  }
  if (e.key === 'F9') {
    e.preventDefault();
    captureScreenshot();
    return;
  }
  if (e.code === 'Space' && appMode === 'compose') {
    e.preventDefault();
    unlockAudioFromGesture();
    isPlaying = !isPlaying;
    btnPlay.textContent = isPlaying ? 'Pause' : 'Play';
    return;
  }

  walkState.keys.add(e.code);
});

window.addEventListener('keyup', (e) => {
  walkState.keys.delete(e.code);
});

// ============================================================================
// F9 1280x720 WebP Screenshot Capture
// ============================================================================
function captureScreenshot() {
  const prevW = window.innerWidth;
  const prevH = window.innerHeight;
  const prevPR = renderer.getPixelRatio();
  const prevAspect = camera.aspect;

  try {
    renderer.setPixelRatio(1);
    renderer.setSize(1280, 720, false);
    composer.setPixelRatio(1);
    composer.setSize(1280, 720);
    camera.aspect = 1280 / 720;
    camera.updateProjectionMatrix();

    composer.render();
    const dataUrl = renderer.domElement.toDataURL('image/webp', 0.92);

    // Restore live viewport
    renderer.setPixelRatio(prevPR);
    renderer.setSize(prevW, prevH, false);
    composer.setPixelRatio(prevPR);
    composer.setSize(prevW, prevH);
    camera.aspect = prevAspect;
    camera.updateProjectionMatrix();

    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'harmonic-crystal-spire.webp';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('Captured 1280x720 WebP screenshot');
  } catch {
    renderer.setPixelRatio(prevPR);
    renderer.setSize(prevW, prevH, false);
    composer.setPixelRatio(prevPR);
    composer.setSize(prevW, prevH);
    camera.aspect = prevAspect;
    camera.updateProjectionMatrix();
    showToast('Screenshot capture blocked by environment');
  }
}

// ============================================================================
// Resize & Visibility Pause Handling
// ============================================================================
function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(currentPixelRatio);
  renderer.setSize(w, h);
  composer.setPixelRatio(currentPixelRatio);
  composer.setSize(w, h);
  fireflies.material.uniforms.uPixelRatio.value = currentPixelRatio;
}
window.addEventListener('resize', handleResize);

let isPageHidden = false;
document.addEventListener('visibilitychange', () => {
  isPageHidden = document.hidden;
  if (isPageHidden) {
    audio.suspend();
  } else {
    lastFrameMs = performance.now();
    audio.resume();
  }
});

// ============================================================================
// Sequencer Tick & Main Animation Loop
// ============================================================================
loadPreset('aurora');
setProgress(100, 'Sanctuary awakened');
setTimeout(() => loadingScreen.classList.add('hidden'), 320);

let elapsedTime = 0;
let lastFrameMs = performance.now();
let fpsSmooth = 60;
let adaptiveCheckTimer = 0;
let debugUpdateTimer = 0;

function advanceSequencerStep() {
  const station = currentStep % 8;
  const phaseBit = currentStep < 8 ? 1 : 2;

  for (let i = 0; i < 16; i++) {
    stepCells[i].classList.toggle('active', i === currentStep);
  }

  for (let r = 0; r < 3; r++) {
    if ((grid[r][station] & phaseBit) !== 0) {
      strikeCrystal(r, station, { velocity: 0.82, duration: 1.35 });
    }
  }

  currentStep = (currentStep + 1) % 16;
}

function updateWalkCamera(dt) {
  const forward = new THREE.Vector3(-Math.sin(walkState.yaw), 0, -Math.cos(walkState.yaw));
  const right = new THREE.Vector3(Math.cos(walkState.yaw), 0, -Math.sin(walkState.yaw));

  const move = new THREE.Vector3();
  if (walkState.keys.has('KeyW') || walkState.keys.has('ArrowUp')) move.add(forward);
  if (walkState.keys.has('KeyS') || walkState.keys.has('ArrowDown')) move.sub(forward);
  if (walkState.keys.has('KeyD') || walkState.keys.has('ArrowRight')) move.add(right);
  if (walkState.keys.has('KeyA') || walkState.keys.has('ArrowLeft')) move.sub(right);

  if (move.lengthSq() > 0) {
    move.normalize().multiplyScalar(6.5);
    walkState.bobPhase += dt * 7.5;
  }
  walkState.vel.lerp(move, Math.min(1, dt * 8.0));
  walkState.pos.addScaledVector(walkState.vel, dt);

  // Keep walker safely on the terraced sanctuary deck outside central spire
  const r = Math.hypot(walkState.pos.x, walkState.pos.z);
  if (r > 13.3) {
    walkState.pos.x = (walkState.pos.x / r) * 13.3;
    walkState.pos.z = (walkState.pos.z / r) * 13.3;
  } else if (r < 3.55) {
    const safeR = Math.max(0.01, r);
    walkState.pos.x = (walkState.pos.x / safeR) * 3.55;
    walkState.pos.z = (walkState.pos.z / safeR) * 3.55;
  }

  const speedNorm = Math.min(1, walkState.vel.length() / 6.5);
  const bob = Math.sin(walkState.bobPhase) * 0.08 * speedNorm;
  camera.position.set(walkState.pos.x, walkState.pos.y + bob, walkState.pos.z);

  const lookTarget = new THREE.Vector3(
    walkState.pos.x - Math.sin(walkState.yaw) * Math.cos(walkState.pitch),
    walkState.pos.y + bob + Math.sin(walkState.pitch),
    walkState.pos.z - Math.cos(walkState.yaw) * Math.cos(walkState.pitch)
  );
  camera.lookAt(lookTarget);
}

function animate(nowMs) {
  requestAnimationFrame(animate);
  if (isPageHidden) return;

  const rawDt = (nowMs - lastFrameMs) / 1000;
  lastFrameMs = nowMs;
  const dt = Math.min(0.05, Math.max(0.001, rawDt));
  elapsedTime += dt;

  // Adaptive pixelRatio based on smoothed FPS
  const instFps = 1 / Math.max(0.001, rawDt);
  fpsSmooth += (instFps - fpsSmooth) * 0.08;
  adaptiveCheckTimer += dt;
  if (adaptiveCheckTimer > 2.5) {
    adaptiveCheckTimer = 0;
    const maxPR = Math.min(window.devicePixelRatio || 1, 2);
    if (fpsSmooth < 40 && currentPixelRatio > 0.85) {
      currentPixelRatio = Math.max(0.8, currentPixelRatio - 0.25);
      handleResize();
    } else if (fpsSmooth > 56 && currentPixelRatio < maxPR) {
      currentPixelRatio = Math.min(maxPR, currentPixelRatio + 0.2);
      handleResize();
    }
  }

  // Sample WebAudio AnalyserNode (with subtle visual fallback pulse before audio unlock)
  const audioE = audio.sampleEnergy(dt);
  const visualFallback = audio.unlocked ? 0 : (0.18 + 0.14 * Math.sin(elapsedTime * 2.2));
  const energy = Math.max(audioE.overall, visualFallback);

  // Advance 16-step sequencer in Compose mode (16th-note subdivisions = 4 per beat)
  const stepDuration = 60 / bpm / 2; // 8th-note lush groove across 16 steps
  if (appMode === 'compose' && isPlaying) {
    stepAccum += dt;
    while (stepAccum >= stepDuration) {
      stepAccum -= stepDuration;
      advanceSequencerStep();
    }
    // Smoothly sweep sequencer beam across the 8 crystal stations
    const activeStation = (currentStep + 15) % 16;
    const progress = (activeStation % 8) + (stepAccum / stepDuration);
    const beamAngle = (progress / 8) * Math.PI * 2;
    sweepGroup.rotation.y = -beamAngle;
    sweepCurtainMat.opacity = 0.11 + energy * 0.12;
  }

  // Update shaders
  auroraSky.material.uniforms.uTime.value = elapsedTime;
  auroraSky.material.uniforms.uAudioEnergy.value = energy;

  cloudSea.material.uniforms.uTime.value = elapsedTime;
  cloudSea.material.uniforms.uAudioEnergy.value = energy;

  fireflies.material.uniforms.uTime.value = elapsedTime;
  starField.rotation.y = elapsedTime * 0.006;

  // Update central spire core, halo, and floating runic rings
  spire.core.rotation.y = elapsedTime * 0.65;
  spire.core.rotation.x = Math.sin(elapsedTime * 0.5) * 0.25;
  const coreScale = 1.0 + energy * 0.32 + Math.sin(elapsedTime * 3.0) * 0.04;
  spire.core.scale.setScalar(coreScale);
  spire.coreMat.emissiveIntensity = 2.1 + energy * 3.4;
  spire.coreMat.emissive.lerp(new THREE.Color(0x5ff6ff), dt * 1.4);

  spire.halo.scale.setScalar(1.0 + energy * 0.55);
  spire.haloMat.opacity = 0.16 + energy * 0.26;
  spire.spireLight.intensity = 4.6 + energy * 6.5;

  spire.runicRings.forEach((r, idx) => {
    r.mesh.rotation.y += r.speed * dt;
    r.mesh.position.y = r.baseY + Math.sin(elapsedTime * 0.9 + idx * 1.7) * 0.16;
    r.mesh.material.opacity = 0.58 + energy * 0.35;
  });

  // Gently bob orbiting satellite shards
  island.satellites.forEach((sat) => {
    sat.angle += sat.speed * dt;
    sat.mesh.position.x = Math.cos(sat.angle) * sat.dist;
    sat.mesh.position.z = Math.sin(sat.angle) * sat.dist;
    sat.mesh.position.y = sat.baseY + Math.sin(elapsedTime * 0.85 + sat.phase) * 0.55;
    sat.mesh.rotation.y += dt * 0.25;
  });

  // Update 24 crystal nodes
  const currentPhaseBit = currentStep < 8 ? 1 : 2;
  for (let i = 0; i < crystalNodes.length; i++) {
    const n = crystalNodes[i];
    const mask = grid[n.ring][n.crystal];
    const isActiveInCompose = appMode === 'compose' && mask !== 0;
    const isActiveThisPhase = appMode === 'compose' && (mask & currentPhaseBit) !== 0;

    // Spring strike recoil physics
    n.strikeVel -= n.strikeOffset * 42 * dt;
    n.strikeVel *= Math.pow(0.06, dt);
    n.strikeOffset += n.strikeVel * dt;

    n.flash = Math.max(0, n.flash - dt * 1.9);
    n.errorFlash = Math.max(0, n.errorFlash - dt * 2.4);
    n.guideFlash = Math.max(0, n.guideFlash - dt * 1.5);

    const floatY = Math.sin(elapsedTime * 1.35 + n.phaseSeed) * 0.14;
    n.holder.position.y = n.baseY + floatY + n.strikeOffset * 0.28;
    n.mesh.rotation.y = elapsedTime * 0.35 + n.phaseSeed;

    // Scale pop on hover or strike
    const cfg = RING_CONFIG[n.ring];
    const pop = 1.0 + n.flash * 0.16 + (n.hovered ? 0.11 : 0);
    n.mesh.scale.set(cfg.scale[0] * pop, cfg.scale[1] * pop, cfg.scale[2] * pop);

    // Emissive intensity & color
    const baseEmissive = isActiveInCompose ? (isActiveThisPhase ? 0.95 : 0.52) : 0.16;
    n.mat.emissiveIntensity = baseEmissive + (n.hovered ? 0.45 : 0) + n.flash * 2.4 + n.guideFlash * 1.8;

    if (n.errorFlash > 0.02) {
      n.mat.emissive.setHex(0xff3868);
    } else if (n.guideFlash > 0.05) {
      n.mat.emissive.setHex(0xffe07d);
    } else {
      n.mat.emissive.setHex(cfg.emissiveHex);
    }

    // Status halo ring
    n.statusRing.rotation.z = elapsedTime * (isActiveInCompose ? 0.9 : 0.2);
    n.statusMat.opacity = isActiveInCompose
      ? (mask === 3 ? 0.72 : 0.46) + n.flash * 0.3
      : (n.hovered ? 0.45 : 0.12) + n.flash * 0.5;
    const ringScaleBase = n.ring === 0 ? 1.15 : n.ring === 1 ? 0.95 : 0.78;
    n.statusRing.scale.setScalar(ringScaleBase * (1.0 + n.flash * 0.45));
  }

  // Update Echo Trials guide beam fade
  if (guideBeamTimer > 0) {
    guideBeamTimer = Math.max(0, guideBeamTimer - dt);
    guideLineMat.opacity = Math.min(0.85, guideBeamTimer * 1.8);
  } else {
    guideLineMat.opacity = 0;
  }

  // Update strike pillars and particle fountains
  strikeFX.update(dt);

  // Camera update
  if (cameraMode === 'walk') {
    updateWalkCamera(dt);
  } else {
    controls.update();
  }

  // Render through bloom post-processing pipeline
  composer.render();

  // F3 Debug overlay refresh (4x/sec)
  if (showDebug) {
    debugUpdateTimer += dt;
    if (debugUpdateTimer >= 0.25) {
      debugUpdateTimer = 0;
      const info = renderer.info;
      debugOverlay.textContent =
        `FPS: ${Math.round(fpsSmooth)} (${(rawDt * 1000).toFixed(1)} ms)\n` +
        `PixelRatio: ${currentPixelRatio.toFixed(2)}\n` +
        `Draw Calls: ${info.render.calls} | Tris: ${info.render.triangles}\n` +
        `Geos: ${info.memory.geometries} | Tex: ${info.memory.textures}\n` +
        `Audio: ${audio.unlocked ? (audio.muted ? 'Muted' : 'Active') : 'Locked'} | Voices: ${audio.activeVoices}`;
    }
  }
}

requestAnimationFrame(animate);

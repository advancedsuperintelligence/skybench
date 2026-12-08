import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ============================================================================
// Constants & Table Geometry Parameters
// ============================================================================
const PLAYFIELD_TILT_DEG = 6.5;
const PLAYFIELD_TILT_RAD = (PLAYFIELD_TILT_DEG * Math.PI) / 180;
const BALL_RADIUS = 0.34;
const GRAVITY_Z = 21.0;
const MAX_BALL_SPEED = 42.0;
const FIXED_STEP = 1 / 120;
const PHYSICS_SUBSTEPS = 4; // 4 substeps per 120Hz step = 480Hz / 8 substeps per 60fps frame
const HIGH_SCORE_KEY = 'clockwork_sky_pinball_v2_best';

const FLIPPER_LENGTH = 1.82;
const FLIPPER_R_BASE = 0.25;
const FLIPPER_R_TIP = 0.14;
const FLIPPER_UP_SPEED = 23.0;
const FLIPPER_DOWN_SPEED = 14.5;

// ============================================================================
// Safe Storage Helpers (sandbox iframe compatible)
// ============================================================================
function loadHighScore() {
  try {
    const raw = window.localStorage.getItem(HIGH_SCORE_KEY);
    const val = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

function saveHighScore(score) {
  try {
    window.localStorage.setItem(HIGH_SCORE_KEY, String(Math.floor(score)));
  } catch {
    // Ignore storage errors inside sandboxed iframes
  }
}

// ============================================================================
// Procedural WebAudio Synthesizer
// ============================================================================
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.unlocked = false;
    this.bumperStep = 0;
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
      this.unlocked = true;
    } catch {
      this.ctx = null;
    }
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    if (this.enabled) this.unlock();
  }

  canPlay(isAttract) {
    return this.enabled && !isAttract && this.ctx && this.ctx.state === 'running';
  }

  playFlipper(isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.055);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  playBumper(isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    // Solenoid punch
    const thud = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(210, now);
    thud.frequency.exponentialRampToValueAtTime(60, now + 0.09);
    thudGain.gain.setValueAtTime(0.28, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    thud.connect(thudGain);
    thudGain.connect(this.ctx.destination);
    thud.start(now);
    thud.stop(now + 0.1);

    // Brass bell chime
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const freq = notes[this.bumperStep % notes.length];
    this.bumperStep++;
    const bell = this.ctx.createOscillator();
    const bellGain = this.ctx.createGain();
    bell.type = 'triangle';
    bell.frequency.setValueAtTime(freq, now);
    bellGain.gain.setValueAtTime(0.14, now);
    bellGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    bell.connect(bellGain);
    bellGain.connect(this.ctx.destination);
    bell.start(now);
    bell.stop(now + 0.25);
  }

  playSlingshot(isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.08);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playDropTarget(count, isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const freqs = [440, 554.37, 659.25];
    const base = freqs[Math.min(count - 1, 2)] || 440;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.5, now + 0.12);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playRollover(idx, isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const freqs = [587.33, 739.99, 880.0];
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqs[idx % 3], now);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  playGearTick(isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.03);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  playPlunger(power, isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110 + power * 80, now);
    osc.frequency.exponentialRampToValueAtTime(340 + power * 180, now + 0.14);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playRamp(isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.06);
      gain.gain.setValueAtTime(0.11, now + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.2);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.22);
    });
  }

  playFanfare(isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + i * 0.055);
      gain.gain.setValueAtTime(0.09, now + i * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.48);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.5);
    });
  }

  playDrain(isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.36);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  playTilt(isAttract) {
    if (!this.canPlay(isAttract)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.setValueAtTime(72, now + 0.12);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.38);
  }
}

// ============================================================================
// Procedural PBR Textures
// ============================================================================
function createWalnutTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3b2012';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y++) {
    const wave = Math.sin(y * 0.045) * 14 + Math.sin(y * 0.13) * 5;
    const lum = 28 + Math.sin((y + wave) * 0.18) * 12 + (Math.random() - 0.5) * 5;
    ctx.fillStyle = `rgb(${Math.floor(lum * 2.15)}, ${Math.floor(lum * 1.12)}, ${Math.floor(lum * 0.62)})`;
    ctx.fillRect(0, y, 512, 1);
  }
  // Subtle darker knots/streaks
  for (let i = 0; i < 24; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const w = 60 + Math.random() * 140;
    const h = 2 + Math.random() * 5;
    ctx.fillStyle = 'rgba(20, 8, 3, 0.22)';
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrassTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cfa049';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y++) {
    const v = (Math.random() - 0.5) * 20;
    ctx.fillStyle = `rgba(${210 + v}, ${164 + v}, ${74 + v * 0.5}, 0.35)`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlayfieldDeckTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1760;
  const ctx = c.getContext('2d');

  // Deep emerald enamel base with alpha windows so gears show beneath
  const bg = ctx.createLinearGradient(0, 0, 0, c.height);
  bg.addColorStop(0, 'rgba(9, 54, 40, 0.78)');
  bg.addColorStop(0.5, 'rgba(7, 42, 31, 0.56)');
  bg.addColorStop(1, 'rgba(6, 30, 22, 0.84)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  // Clearer central viewing window over interlocking brass clockwork gears
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const hole = ctx.createRadialGradient(470, 960, 40, 470, 960, 320);
  hole.addColorStop(0, 'rgba(0,0,0,0.72)');
  hole.addColorStop(0.65, 'rgba(0,0,0,0.45)');
  hole.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hole;
  ctx.beginPath();
  ctx.arc(470, 960, 320, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Art-deco gold filigree borders & compass rose
  ctx.strokeStyle = 'rgba(232, 190, 102, 0.75)';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 28, c.width - 118, c.height - 56);

  ctx.strokeStyle = 'rgba(232, 190, 102, 0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(470, 960, 260, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(470, 960, 210, 0, Math.PI * 2);
  ctx.stroke();

  // Compass ticks
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = i % 3 === 0 ? 200 : 225;
    const r1 = 260;
    ctx.beginPath();
    ctx.moveTo(470 + Math.cos(a) * r0, 960 + Math.sin(a) * r0);
    ctx.lineTo(470 + Math.cos(a) * r1, 960 + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Subtle title emblem near lower midfield
  ctx.fillStyle = 'rgba(244, 211, 134, 0.85)';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('CLOCKWORK SKY', 470, 1280);
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillStyle = 'rgba(130, 238, 192, 0.82)';
  ctx.fillText('CHRONOMETER PINBALL', 470, 1314);

  // S-K-Y lane labels (top)
  ctx.font = '900 42px Georgia, serif';
  ctx.fillStyle = '#f5d482';
  const laneX = [350, 468, 586];
  const letters = ['S', 'K', 'Y'];
  letters.forEach((ch, idx) => {
    ctx.fillText(ch, laneX[idx], 335);
  });

  // Ramp entry chevrons
  ctx.fillStyle = 'rgba(54, 232, 165, 0.72)';
  ctx.font = 'bold 22px Segoe UI, sans-serif';
  ctx.fillText('SKY RAMP', 175, 585);
  ctx.fillText('SKY RAMP', 785, 585);

  // Multiball lock label
  ctx.fillStyle = 'rgba(255, 196, 86, 0.85)';
  ctx.fillText('LOCK', 812, 835);

  // Drop target label
  ctx.save();
  ctx.translate(160, 880);
  ctx.rotate(-0.18);
  ctx.fillStyle = 'rgba(60, 240, 175, 0.85)';
  ctx.font = 'bold 20px Segoe UI, sans-serif';
  ctx.fillText('DROP 3 -> LOCK', 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createBackglassTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Deep sky & twilight emerald/gold art-deco gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#0a2335');
  grad.addColorStop(0.55, '#134039');
  grad.addColorStop(1, '#2a1c0f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Sunburst rays
  ctx.save();
  ctx.translate(512, 290);
  for (let i = 0; i < 24; i++) {
    ctx.rotate((Math.PI * 2) / 24);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(245, 200, 102, 0.12)' : 'rgba(41, 227, 157, 0.06)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-28, -420);
    ctx.lineTo(28, -420);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Ornate brass clockwork emblem behind title
  ctx.strokeStyle = '#f0c86d';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(512, 245, 165, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#33e6a0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(512, 245, 145, 0, Math.PI * 2);
  ctx.stroke();

  // Outer brass border
  ctx.strokeStyle = '#e8ba5a';
  ctx.lineWidth = 12;
  ctx.strokeRect(18, 18, 988, 476);

  // Title typography
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe091';
  ctx.shadowColor = 'rgba(255, 184, 56, 0.85)';
  ctx.shadowBlur = 20;
  ctx.font = '900 84px Georgia, serif';
  ctx.fillText('CLOCKWORK', 512, 215);
  ctx.fillStyle = '#53f3b6';
  ctx.shadowColor = 'rgba(41, 227, 157, 0.85)';
  ctx.font = '900 76px Georgia, serif';
  ctx.fillText('SKY PINBALL', 512, 305);

  ctx.shadowBlur = 0;
  ctx.fillStyle = '#f2d9a0';
  ctx.font = 'bold 26px Segoe UI, sans-serif';
  ctx.fillText('CHRONOMETER TERRACE EDITION', 512, 382);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBallTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e7edf2';
  ctx.fillRect(0, 0, 256, 128);
  // Subtle equatorial brushed brass/steel sheen bands so ball spin is visible
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillRect(0, 56, 256, 16);
  ctx.fillStyle = 'rgba(130, 150, 168, 0.35)';
  ctx.fillRect(0, 24, 256, 8);
  ctx.fillRect(0, 96, 256, 8);
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = 'rgba(95, 115, 130, 0.25)';
    ctx.fillRect(x, 0, 3, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// Live Animated Amber Dot-Matrix Display (DMD)
// ============================================================================
class DMDDisplay {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 160;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.calloutText = '';
    this.calloutSub = '';
    this.calloutTimer = 0;
    this.lastRenderAt = 0;
  }

  triggerCallout(text, sub = '', duration = 2.1) {
    this.calloutText = text;
    this.calloutSub = sub;
    this.calloutTimer = duration;
  }

  update(dt, state) {
    if (this.calloutTimer > 0) {
      this.calloutTimer = Math.max(0, this.calloutTimer - dt);
    }
    this.lastRenderAt += dt;
    if (this.lastRenderAt < 0.05) return; // 20 Hz crisp DMD refresh
    this.lastRenderAt = 0;

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    // Dark recessed LED backing
    ctx.fillStyle = '#0e0702';
    ctx.fillRect(0, 0, w, h);

    // Subtle unlit dot matrix background
    ctx.fillStyle = '#241305';
    for (let y = 4; y < h; y += 6) {
      for (let x = 4; x < w; x += 6) {
        ctx.fillRect(x, y, 3, 3);
      }
    }

    const pulse = 0.78 + 0.22 * Math.sin(performance.now() * 0.015);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (this.calloutTimer > 0) {
      // Animated callout mode
      ctx.strokeStyle = `rgba(255, 175, 45, ${0.4 + 0.5 * pulse})`;
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, w - 20, h - 20);

      ctx.fillStyle = '#ffcb52';
      ctx.shadowColor = '#ff8800';
      ctx.shadowBlur = 16;
      ctx.font = '900 44px ui-monospace, Consolas, monospace';
      ctx.fillText(this.calloutText, w / 2, this.calloutSub ? 64 : 82);

      if (this.calloutSub) {
        ctx.fillStyle = '#ff9d24';
        ctx.font = 'bold 22px ui-monospace, Consolas, monospace';
        ctx.fillText(this.calloutSub, w / 2, 114);
      }
      ctx.shadowBlur = 0;
    } else if (state.mode === 'attract') {
      ctx.fillStyle = '#ffba3b';
      ctx.shadowColor = '#ff7b00';
      ctx.shadowBlur = 12;
      ctx.font = '900 32px ui-monospace, Consolas, monospace';
      ctx.fillText('CLOCKWORK SKY PINBALL', w / 2, 46);

      ctx.fillStyle = '#ff981e';
      ctx.font = 'bold 22px ui-monospace, Consolas, monospace';
      const blink = Math.floor(performance.now() / 480) % 2 === 0;
      ctx.fillText(blink ? 'PRESS PLAY OR FLIPPER' : `HIGH SCORE ${state.highScore.toLocaleString()}`, w / 2, 92);

      ctx.fillStyle = '#ffd670';
      ctx.font = 'bold 18px ui-monospace, Consolas, monospace';
      ctx.fillText(`DEMO SCORE ${state.score.toLocaleString()}`, w / 2, 132);
      ctx.shadowBlur = 0;
    } else if (state.mode === 'gameover') {
      ctx.fillStyle = '#ff8d24';
      ctx.shadowColor = '#ff5500';
      ctx.shadowBlur = 12;
      ctx.font = '900 42px ui-monospace, Consolas, monospace';
      ctx.fillText('GAME OVER', w / 2, 50);

      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 28px ui-monospace, Consolas, monospace';
      ctx.fillText(`FINAL ${state.score.toLocaleString()}`, w / 2, 102);

      ctx.fillStyle = '#ff9e2b';
      ctx.font = 'bold 18px ui-monospace, Consolas, monospace';
      ctx.fillText(`BEST ${state.highScore.toLocaleString()}`, w / 2, 138);
      ctx.shadowBlur = 0;
    } else {
      // Active gameplay readout
      ctx.fillStyle = '#ffd160';
      ctx.shadowColor = '#ff8400';
      ctx.shadowBlur = 14;
      ctx.font = '900 50px ui-monospace, Consolas, monospace';
      ctx.fillText(state.score.toLocaleString().padStart(7, '0'), w / 2, 54);
      ctx.shadowBlur = 0;

      ctx.fillStyle = '#ff9f29';
      ctx.font = 'bold 20px ui-monospace, Consolas, monospace';
      const skyStr = state.skyLanes.map((lit, i) => (lit ? ['S', 'K', 'Y'][i] : '-')).join('');
      const lockStr = state.lockLit ? 'LOCK LIT' : `DROP ${state.dropsDown}/3`;
      ctx.fillText(`BALL ${state.ballNum}/3   ${state.multiplier}X   ${skyStr}   ${lockStr}`, w / 2, 104);

      ctx.fillStyle = '#ffbe4d';
      ctx.font = 'bold 18px ui-monospace, Consolas, monospace';
      ctx.fillText(`MISSION: ${state.missionText.toUpperCase()}`, w / 2, 138);
    }

    // Overlay dot-matrix pitch mask so text looks like authentic amber LED dots
    ctx.fillStyle = 'rgba(10, 4, 0, 0.34)';
    for (let y = 0; y < h; y += 6) {
      ctx.fillRect(0, y, w, 2);
    }
    for (let x = 0; x < w; x += 6) {
      ctx.fillRect(x, 0, 2, h);
    }

    this.texture.needsUpdate = true;
  }
}

// ============================================================================
// 3D Clockwork Gear Geometry Generator
// ============================================================================
function createGearGeometry(outerR, innerR, teeth, thickness) {
  const shape = new THREE.Shape();
  const rootR = outerR - Math.min(0.24, outerR * 0.18);
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.18;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.66;
    const a4 = a0 + step * 0.82;

    if (i === 0) {
      shape.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
    } else {
      shape.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
    }
    shape.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
    shape.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR);
  }
  shape.closePath();

  // Center axle hole
  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  // Decorative spoke cutouts for larger gears
  if (outerR >= 1.1) {
    const spokes = 5;
    const cutR = outerR * 0.19;
    const ringR = (rootR + innerR) * 0.52;
    for (let s = 0; s < spokes; s++) {
      const sa = (s / spokes) * Math.PI * 2;
      const spHole = new THREE.Path();
      spHole.absarc(Math.cos(sa) * ringR, Math.sin(sa) * ringR, cutR, 0, Math.PI * 2, true);
      shape.holes.push(spHole);
    }
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.025,
    bevelThickness: 0.025,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

// ============================================================================
// Physics Geometry Helpers
// ============================================================================
function closestPointOnSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-8) return { x: ax, z: az, t: 0 };
  let t = ((px - ax) * abx + (pz - az) * abz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return { x: ax + abx * t, z: az + abz * t, t };
}

// ============================================================================
// Main Clockwork Sky Pinball Application
// ============================================================================
class ClockworkSkyPinball {
  constructor() {
    this.canvas = document.getElementById('viewport');
    this.sound = new SoundEngine();
    this.dmd = new DMDDisplay();

    // UI elements
    this.ui = {
      loading: document.getElementById('loading-screen'),
      loaderBar: document.getElementById('loader-bar'),
      loaderStatus: document.getElementById('loader-status'),
      modePill: document.getElementById('mode-pill'),
      score: document.getElementById('hud-score'),
      ball: document.getElementById('hud-ball'),
      mult: document.getElementById('hud-mult'),
      best: document.getElementById('hud-best'),
      mission: document.getElementById('hud-mission'),
      btnPlay: document.getElementById('btn-play'),
      btnCamera: document.getElementById('btn-camera'),
      btnSound: document.getElementById('btn-sound'),
      btnLeft: document.getElementById('btn-left'),
      btnRight: document.getElementById('btn-right'),
      btnLaunch: document.getElementById('btn-launch'),
      btnNudge: document.getElementById('btn-nudge'),
      callout: document.getElementById('callout-banner'),
      attractCta: document.getElementById('attract-cta'),
      ctaHeading: document.getElementById('cta-heading'),
      ctaSub: document.getElementById('cta-sub'),
      ctaStartBtn: document.getElementById('cta-start-btn'),
      plungerWrap: document.getElementById('plunger-meter-wrap'),
      plungerFill: document.getElementById('plunger-meter-fill'),
      statsPanel: document.getElementById('stats-panel'),
    };

    // Game state
    this.state = {
      mode: 'attract', // 'attract' | 'playing' | 'gameover'
      score: 0,
      highScore: loadHighScore(),
      ballNum: 1,
      maxBalls: 3,
      multiplier: 1,
      skyLanes: [false, false, false],
      dropsDown: 0,
      lockLit: false,
      multiballActive: false,
      tilted: false,
      tiltHeat: 0,
      missionIndex: 0,
      missionProgress: 0,
      missionText: 'Hit 6 Bumpers (0/6)',
      cameraMode: 0, // 0 = Classic Arcade Elevated, 1 = Low Dramatic Action
      paused: false,
      statsVisible: false,
    };

    this.missions = [
      { id: 'bumpers', label: 'Hit 6 Bumpers', target: 6, reward: 10000 },
      { id: 'sky', label: 'Complete S-K-Y', target: 1, reward: 12000 },
      { id: 'multiball', label: 'Trigger Multiball', target: 1, reward: 25000 },
      { id: 'ramps', label: 'Ride 2 Sky Ramps', target: 2, reward: 15000 },
      { id: 'gear', label: 'Spin Center Gear 5x', target: 5, reward: 15000 },
    ];

    // Input state
    this.input = {
      left: false,
      right: false,
      plungerHold: false,
      plungerCharge: 0,
    };

    // Physics entities
    this.balls = [];
    this.walls = [];
    this.bumpers = [];
    this.slingshots = [];
    this.dropTargets = [];
    this.rollovers = [];
    this.ramps = [];
    this.flippers = [];
    this.gears = [];
    this.clouds = [];
    this.skyRings = [];
    this.sparks = [];

    this.centerGear = {
      x: -0.55,
      z: 0.75,
      r: 0.56,
      angle: 0,
      omega: 1.4,
      mesh: null,
      jewelMat: null,
      flash: 0,
      tickAccum: 0,
      cooldown: 0,
    };

    this.lockSaucer = {
      x: 3.45,
      z: -1.15,
      r: 0.52,
      ringMat: null,
      light: null,
      cooldown: 0,
      pulse: 0,
    };

    this.shooterGate = {
      mesh: null,
      openAmount: 0,
    };

    this.plungerMesh = null;
    this.calloutTimeout = 0;
    this.nudgeShake = { x: 0, z: 0, timer: 0 };
    this.attractTimer = 0;
    this.aiLeftTimer = 0;
    this.aiRightTimer = 0;
    this.aiLaunchDelay = 0.8;

    // Performance / adaptive pixelRatio
    this.clock = new THREE.Clock();
    this.accumulator = 0;
    this.fpsFrames = 0;
    this.fpsTimer = 0;
    this.currentFps = 60;
    this.currentPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.lowFpsStreak = 0;

    // Camera targets
    this.camPos = new THREE.Vector3(0, 19.5, 16.5);
    this.camLook = new THREE.Vector3(-0.3, 0.0, 0.2);

    this.init();
  }

  setProgress(pct, msg) {
    if (this.ui.loaderBar) this.ui.loaderBar.style.width = `${pct}%`;
    if (this.ui.loaderStatus && msg) this.ui.loaderStatus.textContent = msg;
  }

  async init() {
    this.setProgress(15, 'Initializing WebGL & sky optics...');
    this.setupRendererAndScene();

    this.setProgress(38, 'Sculpting floating sky terrace & drifting clouds...');
    this.buildSkyAndEnvironment();

    this.setProgress(62, 'Assembling walnut cabinet, clockwork gears & brass ramps...');
    this.buildPinballMachine();
    this.buildSparkSystem();

    this.setProgress(86, 'Calibrating 120 Hz flipper physics & DMD...');
    this.setupEvents();
    this.updateMissionText();
    this.updateHUD();

    // Start in Auto-Play Attract Mode immediately
    this.startAttractMode();

    this.setProgress(100, 'Ready for launch!');
    setTimeout(() => {
      this.ui.loading.classList.add('hidden');
    }, 320);

    this.clock.start();
    this.animate();
  }

  setupRendererAndScene() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x7fb4e8, 0.0036);

    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.5, 320);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    // PMREM RoomEnvironment for crisp reflections on chrome ball and brass
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Post-processing with UnrealBloomPass
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.24,
      0.36,
      0.92
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Lighting
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x4b3b2c, 0.72);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 2.35);
    sun.position.set(16, 28, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 68;
    sun.shadow.camera.left = -15;
    sun.shadow.camera.right = 15;
    sun.shadow.camera.top = 17;
    sun.shadow.camera.bottom = -17;
    sun.shadow.bias = -0.0006;
    this.scene.add(sun);

    const rimLight = new THREE.DirectionalLight(0x88d4ff, 0.55);
    rimLight.position.set(-18, 14, -18);
    this.scene.add(rimLight);
  }

  buildSkyAndEnvironment() {
    // Rich azure-to-golden sky dome (balanced range so bloom only highlights ruby bumpers and lamps)
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(260, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          varying vec3 vDir;
          void main(){
            float h = clamp(vDir.y, -0.3, 1.0);
            vec3 zenith = vec3(0.09, 0.28, 0.58);
            vec3 mid = vec3(0.28, 0.56, 0.82);
            vec3 horiz = vec3(0.88, 0.74, 0.54);
            vec3 col = mix(horiz, mid, smoothstep(-0.08, 0.25, h));
            col = mix(col, zenith, smoothstep(0.22, 0.75, h));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    this.scene.add(skyDome);

    // Floating Sky Terrace beneath the pinball cabinet
    const terraceGroup = new THREE.Group();
    terraceGroup.position.set(0, -8.2, -0.4);
    this.scene.add(terraceGroup);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xe6dfd3,
      roughness: 0.78,
      metalness: 0.06,
    });
    const brassTrimMat = new THREE.MeshStandardMaterial({
      color: 0xd4a44a,
      roughness: 0.28,
      metalness: 0.88,
    });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x3ef0b2,
      emissive: 0x1fd195,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.2,
    });

    // Main octagonal floating stone platform
    const deckGeo = new THREE.CylinderGeometry(13.8, 12.2, 1.35, 8);
    const deckMesh = new THREE.Mesh(deckGeo, stoneMat);
    deckMesh.receiveShadow = true;
    terraceGroup.add(deckMesh);

    // Tapered carved underside
    const underGeo = new THREE.CylinderGeometry(11.8, 4.2, 3.2, 8);
    const underMesh = new THREE.Mesh(underGeo, stoneMat);
    underMesh.position.y = -2.2;
    terraceGroup.add(underMesh);

    // Levitation crystal core underneath
    const coreGeo = new THREE.OctahedronGeometry(2.1, 0);
    const coreMesh = new THREE.Mesh(coreGeo, crystalMat);
    coreMesh.position.y = -4.6;
    terraceGroup.add(coreMesh);

    // Brass rim ring around terrace
    const rimGeo = new THREE.TorusGeometry(13.4, 0.22, 10, 8);
    rimGeo.rotateX(Math.PI / 2);
    rimGeo.rotateY(Math.PI / 8);
    const rimMesh = new THREE.Mesh(rimGeo, brassTrimMat);
    rimMesh.position.y = 0.65;
    terraceGroup.add(rimMesh);

    // Decorative brass balustrade corner posts
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.45, 10), brassTrimMat);
      post.position.set(Math.cos(a) * 12.5, 1.35, Math.sin(a) * 12.5);
      post.castShadow = true;
      terraceGroup.add(post);

      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), brassTrimMat);
      orb.position.set(Math.cos(a) * 12.5, 2.15, Math.sin(a) * 12.5);
      terraceGroup.add(orb);
    }

    // Distant rotating brass sky-astrolabe rings
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xd9ad58,
      roughness: 0.32,
      metalness: 0.85,
    });
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(26 + i * 7, 0.16, 10, 72), ringMat);
      r.position.set(0, -3 + i * 2, -6);
      r.rotation.set(0.35 + i * 0.4, i * 0.6, 0.25);
      this.scene.add(r);
      this.skyRings.push(r);
    }

    // Drifting sunlit 3D clouds
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.0,
    });
    const puffGeo = new THREE.SphereGeometry(1, 10, 8);
    for (let i = 0; i < 26; i++) {
      const group = new THREE.Group();
      const puffs = 3 + Math.floor(Math.random() * 4);
      for (let p = 0; p < puffs; p++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        const s = 2.0 + Math.random() * 2.8;
        m.scale.set(s * 1.35, s * 0.62, s);
        m.position.set((p - puffs / 2) * 2.1, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 1.4);
        group.add(m);
      }
      const angle = Math.random() * Math.PI * 2;
      const dist = 26 + Math.random() * 64;
      group.position.set(
        Math.cos(angle) * dist,
        -16 + Math.random() * 26,
        Math.sin(angle) * dist - 12
      );
      this.scene.add(group);
      this.clouds.push({
        group,
        speed: 0.45 + Math.random() * 0.85,
        limit: 95,
      });
    }
  }

  buildPinballMachine() {
    this.walnutTex = createWalnutTexture();
    this.brassTex = createBrassTexture();
    this.playfieldTex = createPlayfieldDeckTexture();
    this.backglassTex = createBackglassTexture();
    this.ballTex = createBallTexture();

    this.mats = {
      walnut: new THREE.MeshStandardMaterial({
        map: this.walnutTex,
        roughness: 0.48,
        metalness: 0.08,
      }),
      brass: new THREE.MeshStandardMaterial({
        map: this.brassTex,
        color: 0xe3b860,
        roughness: 0.24,
        metalness: 0.92,
      }),
      copper: new THREE.MeshStandardMaterial({
        color: 0xc97b4b,
        roughness: 0.28,
        metalness: 0.88,
      }),
      darkBrass: new THREE.MeshStandardMaterial({
        color: 0x6b4f24,
        roughness: 0.36,
        metalness: 0.85,
      }),
      chrome: new THREE.MeshStandardMaterial({
        map: this.ballTex,
        color: 0xf4f8fc,
        roughness: 0.06,
        metalness: 1.0,
        envMapIntensity: 1.75,
      }),
      emeraldGlow: new THREE.MeshStandardMaterial({
        color: 0x29e39d,
        emissive: 0x1fd18b,
        emissiveIntensity: 1.25,
        roughness: 0.22,
        metalness: 0.15,
      }),
      rubyBase: new THREE.MeshStandardMaterial({
        color: 0xc91a38,
        emissive: 0xff284d,
        emissiveIntensity: 0.95,
        roughness: 0.18,
        metalness: 0.22,
      }),
      rubber: new THREE.MeshStandardMaterial({
        color: 0xf3e8d2,
        roughness: 0.65,
        metalness: 0.05,
      }),
    };

    // Root cabinet group (tilted 6.5 degrees)
    this.tableGroup = new THREE.Group();
    this.tableGroup.position.set(0, 0.2, 0);
    this.tableGroup.rotation.x = PLAYFIELD_TILT_RAD;
    this.scene.add(this.tableGroup);

    // Cabinet legs (world-vertical from tilted cabinet corners down to floating terrace)
    const legPositions = [
      [-5.6, -7.8],
      [5.6, -7.8],
      [-5.6, 8.8],
      [5.6, 8.8],
    ];
    legPositions.forEach(([lx, lz]) => {
      const worldTop = new THREE.Vector3(lx, -1.6, lz).applyAxisAngle(
        new THREE.Vector3(1, 0, 0),
        PLAYFIELD_TILT_RAD
      );
      worldTop.y += 0.2;
      const legHeight = worldTop.y - -7.55;
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.18, legHeight, 10),
        this.mats.brass
      );
      leg.position.set(lx, -7.55 + legHeight / 2, worldTop.z);
      leg.castShadow = true;
      this.scene.add(leg);

      // Walnut foot collar
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.35, 10), this.mats.walnut);
      foot.position.set(lx, -7.45, worldTop.z);
      this.scene.add(foot);
    });

    // Recessed gear chamber floor (beneath translucent playfield deck)
    const chamberFloor = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 0.35, 20.0),
      new THREE.MeshStandardMaterial({ color: 0x101814, roughness: 0.85, metalness: 0.2 })
    );
    chamberFloor.position.set(0.05, -1.25, 0);
    this.tableGroup.add(chamberFloor);

    // Warm under-deck cabinet lamps illuminating the rotating brass gears
    this.underLight1 = new THREE.PointLight(0xffb44c, 6.5, 14, 1.4);
    this.underLight1.position.set(-1.2, -0.35, -1.5);
    this.tableGroup.add(this.underLight1);

    this.underLight2 = new THREE.PointLight(0x36e6a2, 4.2, 12, 1.5);
    this.underLight2.position.set(1.0, -0.35, 3.0);
    this.tableGroup.add(this.underLight2);

    // Interlocking 3D Brass Clockwork Gears beneath the playfield deck
    this.buildUnderDeckGears();

    // Translucent emerald-enamel playfield deck
    const deckMat = new THREE.MeshStandardMaterial({
      map: this.playfieldTex,
      transparent: true,
      opacity: 0.92,
      roughness: 0.14,
      metalness: 0.18,
    });
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 19.6), deckMat);
    deck.rotation.x = -Math.PI / 2;
    deck.position.set(0.05, 0.0, 0);
    deck.receiveShadow = true;
    this.tableGroup.add(deck);

    // Subtle glossy glass top sheen frame (side rails only so ball & gears stay ultra crisp)
    this.buildCabinetBodyAndBackbox();
    this.buildPlayfieldWalls();
    this.buildBumpers();
    this.buildSlingshots();
    this.buildDropTargets();
    this.buildRollovers();
    this.buildCenterGearTarget();
    this.buildLockSaucer();
    this.buildWireRamps();
    this.buildFlippers();
    this.buildPlungerAndGate();
  }

  buildUnderDeckGears() {
    // Carefully meshed interlocking gear coordinates inside cavity y = -0.62 to -0.82
    const gearSpecs = [
      { x: -0.6, z: 0.6, r: 2.15, teeth: 24, y: -0.68, dir: 1, mat: this.mats.brass },
      { x: 2.35, z: -0.95, r: 1.45, teeth: 16, y: -0.68, dir: -1, mat: this.mats.copper },
      { x: -3.2, z: -1.1, r: 1.55, teeth: 18, y: -0.68, dir: -1, mat: this.mats.brass },
      { x: -1.2, z: -3.55, r: 1.75, teeth: 20, y: -0.78, dir: 1, mat: this.mats.copper },
      { x: 1.65, z: -4.2, r: 1.3, teeth: 15, y: -0.78, dir: -1, mat: this.mats.brass },
      { x: -2.45, z: 3.3, r: 1.45, teeth: 16, y: -0.72, dir: -1, mat: this.mats.copper },
      { x: 1.7, z: 3.1, r: 1.65, teeth: 18, y: -0.72, dir: -1, mat: this.mats.brass },
      { x: -0.4, z: 5.5, r: 1.35, teeth: 15, y: -0.78, dir: 1, mat: this.mats.brass },
    ];

    gearSpecs.forEach((g) => {
      const geo = createGearGeometry(g.r, g.r * 0.2, g.teeth, 0.22);
      const mesh = new THREE.Mesh(geo, g.mat);
      mesh.position.set(g.x, g.y, g.z);
      this.tableGroup.add(mesh);

      // Axle pin
      const axle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.55, 10),
        this.mats.darkBrass
      );
      axle.position.set(g.x, g.y - 0.12, g.z);
      this.tableGroup.add(axle);

      this.gears.push({
        mesh,
        baseSpeed: (g.dir * 12.0) / g.teeth,
      });
    });
  }

  buildCabinetBodyAndBackbox() {
    const wallH = 2.6;
    const wallY = -0.25;

    // Left walnut cabinet side
    const leftSide = new THREE.Mesh(new THREE.BoxGeometry(0.75, wallH, 20.8), this.mats.walnut);
    leftSide.position.set(-5.95, wallY, 0);
    leftSide.castShadow = true;
    leftSide.receiveShadow = true;
    this.tableGroup.add(leftSide);

    // Right walnut cabinet side
    const rightSide = new THREE.Mesh(new THREE.BoxGeometry(0.75, wallH, 20.8), this.mats.walnut);
    rightSide.position.set(6.05, wallY, 0);
    rightSide.castShadow = true;
    rightSide.receiveShadow = true;
    this.tableGroup.add(rightSide);

    // Brushed brass side rails along top of walnut walls
    const leftRail = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.18, 20.9), this.mats.brass);
    leftRail.position.set(-5.95, wallY + wallH / 2 + 0.08, 0);
    this.tableGroup.add(leftRail);

    const rightRail = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.18, 20.9), this.mats.brass);
    rightRail.position.set(6.05, wallY + wallH / 2 + 0.08, 0);
    this.tableGroup.add(rightRail);

    // Front apron & brass lockbar
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(12.75, wallH, 0.85), this.mats.walnut);
    frontWall.position.set(0.05, wallY, 10.1);
    frontWall.castShadow = true;
    this.tableGroup.add(frontWall);

    const lockbar = new THREE.Mesh(new THREE.BoxGeometry(12.9, 0.28, 1.05), this.mats.brass);
    lockbar.position.set(0.05, wallY + wallH / 2 + 0.1, 10.1);
    this.tableGroup.add(lockbar);

    // Back cabinet wall
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(12.75, wallH, 0.85), this.mats.walnut);
    backWall.position.set(0.05, wallY, -10.1);
    this.tableGroup.add(backWall);

    // Ornate Backbox mounted at rear of cabinet (upright in world space)
    const backbox = new THREE.Group();
    backbox.position.set(0.05, 4.35, -10.35);
    backbox.rotation.x = -PLAYFIELD_TILT_RAD * 0.65;
    this.tableGroup.add(backbox);

    const boxHousing = new THREE.Mesh(new THREE.BoxGeometry(13.1, 8.2, 1.6), this.mats.walnut);
    boxHousing.castShadow = true;
    backbox.add(boxHousing);

    // Brass crown molding around backbox
    const crownTop = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.36, 1.85), this.mats.brass);
    crownTop.position.y = 4.2;
    backbox.add(crownTop);

    const crownBot = new THREE.Mesh(new THREE.BoxGeometry(13.4, 0.28, 1.75), this.mats.brass);
    crownBot.position.y = -4.1;
    backbox.add(crownBot);

    // Illuminated Backglass Art Panel (upper section)
    const artMat = new THREE.MeshStandardMaterial({
      map: this.backglassTex,
      emissiveMap: this.backglassTex,
      emissive: new THREE.Color(0xffe0a0),
      emissiveIntensity: 0.62,
      roughness: 0.2,
      metalness: 0.1,
    });
    const artPanel = new THREE.Mesh(new THREE.PlaneGeometry(11.9, 5.15), artMat);
    artPanel.position.set(0, 1.15, 0.82);
    backbox.add(artPanel);

    // Recessed Amber Dot-Matrix Display (DMD) Panel (lower section)
    const dmdBezel = new THREE.Mesh(new THREE.BoxGeometry(10.6, 2.35, 0.16), this.mats.brass);
    dmdBezel.position.set(0, -2.55, 0.78);
    backbox.add(dmdBezel);

    const dmdMat = new THREE.MeshStandardMaterial({
      map: this.dmd.texture,
      emissiveMap: this.dmd.texture,
      emissive: new THREE.Color(0xffb84d),
      emissiveIntensity: 1.55,
      roughness: 0.22,
      metalness: 0.05,
    });
    const dmdScreen = new THREE.Mesh(new THREE.PlaneGeometry(10.15, 2.02), dmdMat);
    dmdScreen.position.set(0, -2.55, 0.88);
    backbox.add(dmdScreen);
  }

  addWallSegment(ax, az, bx, bz, options = {}) {
    const { restitution = 0.55, visible = true, height = 0.72, radius = 0.09, mat = this.mats.brass } = options;
    this.walls.push({ ax, az, bx, bz, restitution });

    if (visible) {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) return;
      const angle = Math.atan2(dx, dz);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(radius * 2, height, len + radius), mat);
      mesh.position.set((ax + bx) / 2, height / 2, (az + bz) / 2);
      mesh.rotation.y = angle;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.tableGroup.add(mesh);
    }
  }

  buildPlayfieldWalls() {
    // Smooth top arch from (-5.5, -5.4) over (0.05, -9.55) to (+5.6, -5.4)
    const archSteps = 22;
    const cx = 0.05;
    const cz = -5.4;
    const rx = 5.55;
    const rz = 4.15;
    for (let i = 0; i < archSteps; i++) {
      const a0 = Math.PI + (i / archSteps) * Math.PI;
      const a1 = Math.PI + ((i + 1) / archSteps) * Math.PI;
      const ax = cx + Math.cos(a0) * rx;
      const az = cz + Math.sin(a0) * rz;
      const bx = cx + Math.cos(a1) * rx;
      const bz = cz + Math.sin(a1) * rz;
      this.addWallSegment(ax, az, bx, bz, { restitution: 0.52, height: 0.78, radius: 0.1 });
    }

    // Left outer wall
    this.addWallSegment(-5.5, -5.4, -5.5, 6.5, { visible: false });
    // Right outer wall (shooter lane)
    this.addWallSegment(5.6, -5.4, 5.6, 9.2, { visible: false });
    // Shooter lane bottom floor
    this.addWallSegment(4.55, 9.2, 5.6, 9.2, { visible: false });

    // Shooter lane inner divider wall
    this.addWallSegment(4.55, -4.9, 4.55, 8.85, { height: 0.76, radius: 0.09, mat: this.mats.brass });
    // Rounded brass cap at top of shooter divider
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.82, 12), this.mats.brass);
    cap.position.set(4.55, 0.41, -4.9);
    this.tableGroup.add(cap);

    // Lower apron drain funnels (left & right outlanes)
    this.addWallSegment(-5.5, 6.5, -2.9, 8.65, { height: 0.68, radius: 0.1, mat: this.mats.walnut });
    this.addWallSegment(4.55, 6.5, 1.9, 8.65, { height: 0.68, radius: 0.1, mat: this.mats.walnut });

    // Inlane / outlane dividers & smooth flipper feeds
    this.addWallSegment(-4.5, 3.3, -4.5, 6.1, { height: 0.58, radius: 0.08, mat: this.mats.brass });
    this.addWallSegment(-4.5, 6.1, -2.75, 7.25, { height: 0.58, radius: 0.08, mat: this.mats.brass });

    this.addWallSegment(3.5, 3.3, 3.5, 6.1, { height: 0.58, radius: 0.08, mat: this.mats.brass });
    this.addWallSegment(3.5, 6.1, 1.75, 7.25, { height: 0.58, radius: 0.08, mat: this.mats.brass });

    // Brass posts at top of inlane dividers
    [[-4.5, 3.3], [3.5, 3.3]].forEach(([px, pz]) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.68, 12), this.mats.brass);
      post.position.set(px, 0.34, pz);
      this.tableGroup.add(post);
    });

    // Top S-K-Y lane guide fins (3 channels at x = -1.8, -0.5, +0.8)
    [-2.45, -1.15, 0.15, 1.45].forEach((gx) => {
      this.addWallSegment(gx, -7.05, gx, -5.65, { height: 0.62, radius: 0.075, mat: this.mats.brass });
      [-7.05, -5.65].forEach((gz) => {
        const capMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.68, 10), this.mats.brass);
        capMesh.position.set(gx, 0.34, gz);
        this.tableGroup.add(capMesh);
      });
    });

    // Upper-left gentle curve guide near ramp
    this.addWallSegment(-5.5, -5.4, -4.85, -4.0, { height: 0.62, radius: 0.08, mat: this.mats.brass });
  }

  buildBumpers() {
    const coords = [
      { x: -2.05, z: -3.55, r: 0.76 },
      { x: 0.95, z: -3.55, r: 0.76 },
      { x: -0.55, z: -1.55, r: 0.76 },
    ];

    coords.forEach((b) => {
      const group = new THREE.Group();
      group.position.set(b.x, 0, b.z);
      this.tableGroup.add(group);

      // Brass skirt ring (animates downward on hit)
      const skirt = new THREE.Mesh(
        new THREE.CylinderGeometry(b.r * 0.95, b.r * 1.05, 0.18, 20),
        this.mats.brass
      );
      skirt.position.y = 0.14;
      group.add(skirt);

      // Illuminated Ruby dome
      const domeMat = this.mats.rubyBase.clone();
      const dome = new THREE.Mesh(
        new THREE.CylinderGeometry(b.r * 0.72, b.r * 0.88, 0.56, 20),
        domeMat
      );
      dome.position.y = 0.48;
      dome.castShadow = true;
      group.add(dome);

      // Brass top cap
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(b.r * 0.52, b.r * 0.68, 0.14, 20),
        this.mats.brass
      );
      cap.position.y = 0.82;
      group.add(cap);

      const light = new THREE.PointLight(0xff3055, 0.0, 5.5, 1.8);
      light.position.set(0, 1.05, 0);
      group.add(light);

      this.bumpers.push({
        x: b.x,
        z: b.z,
        r: b.r,
        skirt,
        domeMat,
        light,
        flash: 0,
      });
    });
  }

  buildSlingshots() {
    const defs = [
      {
        pts: [
          [-3.65, 3.6],
          [-3.65, 5.45],
          [-2.45, 6.15],
        ],
        kickerIdx: 2, // segment from pts[2] -> pts[0]
      },
      {
        pts: [
          [2.65, 3.6],
          [2.65, 5.45],
          [1.45, 6.15],
        ],
        kickerIdx: 2,
      },
    ];

    defs.forEach((def) => {
      const [p0, p1, p2] = def.pts;
      // Two passive sides
      this.addWallSegment(p0[0], p0[1], p1[0], p1[1], { height: 0.56, radius: 0.08, mat: this.mats.brass });
      this.addWallSegment(p1[0], p1[1], p2[0], p2[1], { height: 0.56, radius: 0.08, mat: this.mats.brass });

      // Active kicker face (p0 -> p2)
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xf4c762,
        emissive: 0xff9f29,
        emissiveIntensity: 0.45,
        roughness: 0.3,
        metalness: 0.7,
      });
      const dx = p2[0] - p0[0];
      const dz = p2[1] - p0[1];
      const len = Math.hypot(dx, dz);
      const kickerMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, len), glowMat);
      kickerMesh.position.set((p0[0] + p2[0]) / 2, 0.28, (p0[1] + p2[1]) / 2);
      kickerMesh.rotation.y = Math.atan2(dx, dz);
      this.tableGroup.add(kickerMesh);

      // Decorative brass top triangle plate
      const triShape = new THREE.Shape();
      triShape.moveTo(p0[0], -p0[1]);
      triShape.lineTo(p1[0], -p1[1]);
      triShape.lineTo(p2[0], -p2[1]);
      triShape.closePath();
      const plateGeo = new THREE.ExtrudeGeometry(triShape, { depth: 0.08, bevelEnabled: false });
      plateGeo.rotateX(-Math.PI / 2);
      const plate = new THREE.Mesh(plateGeo, this.mats.brass);
      plate.position.y = 0.56;
      this.tableGroup.add(plate);

      this.slingshots.push({
        ax: p0[0],
        az: p0[1],
        bx: p2[0],
        bz: p2[1],
        glowMat,
        flash: 0,
      });
    });
  }

  buildDropTargets() {
    const specs = [
      { x: -4.55, z: -1.45, angle: 0.16 },
      { x: -4.38, z: -0.35, angle: 0.16 },
      { x: -4.21, z: 0.75, angle: 0.16 },
    ];

    specs.forEach((s) => {
      const halfLen = 0.42;
      const dx = Math.sin(s.angle) * halfLen;
      const dz = Math.cos(s.angle) * halfLen;

      const mat = this.mats.emeraldGlow.clone();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.68, halfLen * 2), mat);
      mesh.position.set(s.x, 0.34, s.z);
      mesh.rotation.y = s.angle;
      mesh.castShadow = true;
      this.tableGroup.add(mesh);

      this.dropTargets.push({
        x: s.x,
        z: s.z,
        ax: s.x - dx,
        az: s.z - dz,
        bx: s.x + dx,
        bz: s.z + dz,
        down: false,
        mesh,
        mat,
        targetY: 0.34,
      });
    });
  }

  buildRollovers() {
    const xs = [-1.8, -0.5, 0.8];
    xs.forEach((rx, idx) => {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x164a35,
        emissive: 0x29e39d,
        emissiveIntensity: 0.15,
        roughness: 0.25,
      });
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.46, 3), mat);
      arrow.rotation.x = Math.PI / 2;
      arrow.scale.set(1, 1, 0.15);
      arrow.position.set(rx, 0.03, -6.35);
      this.tableGroup.add(arrow);

      this.rollovers.push({
        idx,
        x: rx,
        z: -6.35,
        r: 0.44,
        mat,
        cooldown: 0,
      });
    });
  }

  buildCenterGearTarget() {
    const cg = this.centerGear;
    const gearGeo = createGearGeometry(cg.r, 0.16, 12, 0.36);
    const mesh = new THREE.Mesh(gearGeo, this.mats.brass);
    mesh.position.set(cg.x, 0.34, cg.z);
    mesh.castShadow = true;
    this.tableGroup.add(mesh);

    const jewelMat = new THREE.MeshStandardMaterial({
      color: 0x3ef0b2,
      emissive: 0x20d693,
      emissiveIntensity: 1.1,
      roughness: 0.16,
      metalness: 0.2,
    });
    const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), jewelMat);
    jewel.position.set(0, 0.28, 0);
    mesh.add(jewel);

    cg.mesh = mesh;
    cg.jewelMat = jewelMat;
  }

  buildLockSaucer() {
    const ls = this.lockSaucer;
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xffb838,
      emissive: 0xff9a1a,
      emissiveIntensity: 0.25,
      roughness: 0.25,
      metalness: 0.7,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(ls.r, 0.08, 12, 24), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(ls.x, 0.06, ls.z);
    this.tableGroup.add(ring);

    const pocket = new THREE.Mesh(
      new THREE.CylinderGeometry(ls.r * 0.82, ls.r * 0.75, 0.06, 20),
      new THREE.MeshStandardMaterial({ color: 0x05120d, roughness: 0.8 })
    );
    pocket.position.set(ls.x, 0.02, ls.z);
    this.tableGroup.add(pocket);

    const light = new THREE.PointLight(0xffb538, 0.0, 5.0, 1.8);
    light.position.set(ls.x, 0.8, ls.z);
    this.tableGroup.add(light);

    ls.ringMat = ringMat;
    ls.light = light;
  }

  buildWireRamps() {
    const rampDefs = [
      {
        name: 'Left Sky Ramp',
        entry: { x: -4.15, z: -4.05, r: 0.76 },
        points: [
          new THREE.Vector3(-4.15, BALL_RADIUS, -4.05),
          new THREE.Vector3(-4.65, 1.35, -6.4),
          new THREE.Vector3(-4.85, 1.65, -4.2),
          new THREE.Vector3(-4.75, 1.5, -0.5),
          new THREE.Vector3(-4.5, 1.15, 2.7),
          new THREE.Vector3(-4.05, BALL_RADIUS, 4.9),
        ],
        exitVel: { x: 0.6, z: 6.5 },
      },
      {
        name: 'Right Sky Ramp',
        entry: { x: 3.1, z: -4.05, r: 0.76 },
        points: [
          new THREE.Vector3(3.1, BALL_RADIUS, -4.05),
          new THREE.Vector3(3.75, 1.35, -6.3),
          new THREE.Vector3(3.95, 1.65, -4.0),
          new THREE.Vector3(3.85, 1.5, -0.3),
          new THREE.Vector3(3.6, 1.15, 2.7),
          new THREE.Vector3(3.05, BALL_RADIUS, 4.9),
        ],
        exitVel: { x: -0.6, z: 6.5 },
      },
    ];

    rampDefs.forEach((def) => {
      const curve = new THREE.CatmullRomCurve3(def.points);

      // Build twin parallel brass wire rails along the spline
      [-0.24, 0.24].forEach((offset) => {
        const railPts = [];
        const samples = 44;
        for (let i = 0; i <= samples; i++) {
          const t = i / samples;
          const p = curve.getPoint(t);
          const tan = curve.getTangent(t);
          const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
          railPts.push(p.clone().addScaledVector(side, offset).add(new THREE.Vector3(0, -0.12, 0)));
        }
        const railCurve = new THREE.CatmullRomCurve3(railPts);
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(railCurve, 44, 0.055, 8, false),
          this.mats.brass
        );
        tube.castShadow = true;
        this.tableGroup.add(tube);
      });

      // Support stanchion posts
      [0.22, 0.5, 0.78].forEach((t) => {
        const p = curve.getPoint(t);
        const h = Math.max(0.2, p.y - 0.12);
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.07, h, 8),
          this.mats.darkBrass
        );
        post.position.set(p.x, h / 2, p.z);
        this.tableGroup.add(post);
      });

      // Glowing emerald entrance chevron
      const arrowMat = new THREE.MeshStandardMaterial({
        color: 0x29e39d,
        emissive: 0x20d693,
        emissiveIntensity: 1.0,
        roughness: 0.2,
      });
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.48, 3), arrowMat);
      arrow.rotation.x = -Math.PI / 2;
      arrow.scale.set(1, 1, 0.14);
      arrow.position.set(def.entry.x, 0.03, def.entry.z + 0.65);
      this.tableGroup.add(arrow);

      this.ramps.push({
        name: def.name,
        entry: def.entry,
        curve,
        exitVel: def.exitVel,
        arrowMat,
      });
    });
  }

  buildFlippers() {
    const defs = [
      {
        side: 'left',
        ax: -2.75,
        az: 7.25,
        restAngle: 0.46,
        activeAngle: -0.52,
      },
      {
        side: 'right',
        ax: 1.75,
        az: 7.25,
        restAngle: Math.PI - 0.46,
        activeAngle: Math.PI + 0.52,
      },
    ];

    defs.forEach((d) => {
      const pivotGroup = new THREE.Group();
      pivotGroup.position.set(d.ax, 0.34, d.az);
      this.tableGroup.add(pivotGroup);

      // Tapered 3D brass flipper paddle extending along +X in local pivot space
      const shape = new THREE.Shape();
      shape.absarc(0, 0, FLIPPER_R_BASE, Math.PI * 0.5, Math.PI * 1.5, false);
      shape.absarc(FLIPPER_LENGTH, 0, FLIPPER_R_TIP, -Math.PI * 0.5, Math.PI * 0.5, false);
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.5,
        bevelEnabled: true,
        bevelSize: 0.03,
        bevelThickness: 0.03,
        bevelSegments: 2,
      });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, -0.25, 0);

      const paddle = new THREE.Mesh(geo, this.mats.brass);
      paddle.castShadow = true;
      paddle.receiveShadow = true;
      pivotGroup.add(paddle);

      // Pivot bolt cap
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.6, 12), this.mats.copper);
      pivotGroup.add(bolt);

      // Emerald inlay stripe on top of flipper
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(FLIPPER_LENGTH * 0.72, 0.04, 0.12),
        this.mats.emeraldGlow
      );
      stripe.position.set(FLIPPER_LENGTH * 0.42, 0.27, 0);
      pivotGroup.add(stripe);

      this.flippers.push({
        side: d.side,
        ax: d.ax,
        az: d.az,
        angle: d.restAngle,
        restAngle: d.restAngle,
        activeAngle: d.activeAngle,
        omega: 0,
        mesh: pivotGroup,
        wasPressed: false,
      });
    });
  }

  buildPlungerAndGate() {
    // Brass spring plunger assembly in shooter lane (x = 5.08)
    const plungerGroup = new THREE.Group();
    plungerGroup.position.set(5.08, 0.34, 8.7);
    this.tableGroup.add(plungerGroup);

    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.24, 16), this.mats.rubber);
    tip.rotation.x = Math.PI / 2;
    plungerGroup.add(tip);

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 2.8, 12), this.mats.brass);
    rod.rotation.x = Math.PI / 2;
    rod.position.z = 1.4;
    plungerGroup.add(rod);

    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), this.mats.brass);
    knob.position.z = 2.85;
    plungerGroup.add(knob);

    this.plungerMesh = plungerGroup;

    // One-way brass wire gate at top of shooter lane (z = -5.15)
    const gate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.08), this.mats.brass);
    gate.position.set(5.08, 0.65, -5.15);
    this.tableGroup.add(gate);
    this.shooterGate.mesh = gate;
  }

  buildSparkSystem() {
    this.sparkGeo = new THREE.SphereGeometry(0.065, 6, 6);
    this.sparkMatGold = new THREE.MeshBasicMaterial({ color: 0xffd773 });
    this.sparkMatRuby = new THREE.MeshBasicMaterial({ color: 0xff5277 });
    this.sparkMatEmerald = new THREE.MeshBasicMaterial({ color: 0x3ef5b2 });
  }

  emitSparks(x, z, colorType = 'gold', count = 10) {
    const mat =
      colorType === 'ruby'
        ? this.sparkMatRuby
        : colorType === 'emerald'
          ? this.sparkMatEmerald
          : this.sparkMatGold;
    for (let i = 0; i < count; i++) {
      if (this.sparks.length > 75) break;
      const m = new THREE.Mesh(this.sparkGeo, mat);
      m.position.set(x, 0.45, z);
      const a = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 6.5;
      this.tableGroup.add(m);
      this.sparks.push({
        mesh: m,
        vx: Math.cos(a) * spd,
        vy: 2.2 + Math.random() * 3.8,
        vz: Math.sin(a) * spd,
        life: 0.28 + Math.random() * 0.22,
        maxLife: 0.5,
      });
    }
  }

  // ============================================================================
  // Ball Management & Game State Flow
  // ============================================================================
  spawnBall(x = 5.08, z = 8.15, vx = 0, vz = 0) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 24, 20), this.mats.chrome);
    mesh.position.set(x, BALL_RADIUS, z);
    mesh.castShadow = true;
    this.tableGroup.add(mesh);

    const ball = {
      x,
      z,
      y: BALL_RADIUS,
      vx,
      vz,
      mesh,
      inShooter: x > 4.65 && z > -5.1,
      onRamp: null,
      rampT: 0,
      rampSpeed: 0,
      stuckTimer: 0,
    };
    this.balls.push(ball);
    return ball;
  }

  clearBalls() {
    this.balls.forEach((b) => this.tableGroup.remove(b.mesh));
    this.balls = [];
  }

  resetTableFeatures(keepMultiplier = false) {
    if (!keepMultiplier) {
      this.state.multiplier = 1;
    }
    this.state.skyLanes = [false, false, false];
    this.state.dropsDown = 0;
    this.state.lockLit = false;
    this.state.multiballActive = false;
    this.state.tilted = false;
    this.state.tiltHeat = 0;
    this.dropTargets.forEach((dt) => {
      dt.down = false;
      dt.targetY = 0.34;
    });
    this.rollovers.forEach((r) => {
      r.mat.emissiveIntensity = 0.15;
    });
  }

  startAttractMode() {
    this.state.mode = 'attract';
    this.state.score = 0;
    this.state.ballNum = 1;
    this.resetTableFeatures(false);
    this.clearBalls();
    this.spawnBall(5.08, 8.15);
    this.aiLaunchDelay = 0.65;

    this.ui.modePill.textContent = 'Attract';
    this.ui.modePill.classList.remove('live');
    this.ui.attractCta.classList.remove('hidden');
    this.ui.ctaHeading.textContent = 'Auto-Play Attract Mode';
    this.ui.ctaSub.textContent =
      'Press Play or tap any flipper key to take control of the brass flippers.';
    this.ui.ctaStartBtn.textContent = 'Start 3-Ball Game';
    this.ui.btnPlay.textContent = 'Play';
    this.updateHUD();
  }

  startNewGame() {
    this.sound.unlock();
    this.state.mode = 'playing';
    this.state.score = 0;
    this.state.ballNum = 1;
    this.state.missionIndex = 0;
    this.state.missionProgress = 0;
    this.resetTableFeatures(false);
    this.clearBalls();
    this.spawnBall(5.08, 8.15);

    this.ui.modePill.textContent = 'Live';
    this.ui.modePill.classList.add('live');
    this.ui.attractCta.classList.add('hidden');
    this.ui.btnPlay.textContent = 'Restart';

    this.updateMissionText();
    this.showCallout('BALL 1', 'HOLD SPACE TO LAUNCH');
    this.updateHUD();
  }

  triggerMultiball() {
    if (this.state.multiballActive) {
      this.addScore(15000, 'JACKPOT!', 'CLOCKWORK BONUS');
      this.sound.playFanfare(this.state.mode === 'attract');
      return;
    }
    this.state.multiballActive = true;
    this.state.lockLit = false;
    // Reset drop targets for next cycle
    this.state.dropsDown = 0;
    this.dropTargets.forEach((dt) => {
      dt.down = false;
      dt.targetY = 0.34;
    });

    this.showCallout('MULTIBALL!', '3-BALL CLOCKWORK FRENZY');
    this.sound.playFanfare(this.state.mode === 'attract');
    this.advanceMission('multiball', 1);

    // Launch extra balls up to 3 active balls
    const needed = Math.max(0, 3 - this.balls.length);
    for (let i = 0; i < needed; i++) {
      const angle = -Math.PI * 0.65 - i * 0.35;
      const spd = 16 + i * 2.5;
      this.spawnBall(
        this.lockSaucer.x - 0.6,
        this.lockSaucer.z - 0.25 - i * 0.4,
        Math.cos(angle) * spd,
        Math.sin(angle) * spd
      );
      this.emitSparks(this.lockSaucer.x, this.lockSaucer.z, 'gold', 16);
    }
  }

  addScore(points, callout = '', sub = '') {
    if (this.state.tilted) return;
    const total = Math.round(points * this.state.multiplier);
    this.state.score += total;

    if (this.state.mode === 'playing' && this.state.score > this.state.highScore) {
      this.state.highScore = this.state.score;
      saveHighScore(this.state.highScore);
    }

    if (callout) {
      this.showCallout(callout, sub || `+${total.toLocaleString()}`);
    }
    this.updateHUD();
  }

  advanceMission(id, amount = 1) {
    if (this.state.mode !== 'playing') return;
    const m = this.missions[this.state.missionIndex % this.missions.length];
    if (m.id !== id) return;
    this.state.missionProgress += amount;
    if (this.state.missionProgress >= m.target) {
      this.state.missionIndex++;
      this.state.missionProgress = 0;
      this.addScore(m.reward, 'MISSION COMPLETE!', `+${m.reward.toLocaleString()}`);
      this.sound.playFanfare(false);
    }
    this.updateMissionText();
    this.updateHUD();
  }

  updateMissionText() {
    const m = this.missions[this.state.missionIndex % this.missions.length];
    if (m.target > 1) {
      this.state.missionText = `${m.label} (${this.state.missionProgress}/${m.target})`;
    } else {
      this.state.missionText = m.label;
    }
  }

  showCallout(title, sub = '') {
    this.dmd.triggerCallout(title, sub, 2.1);
    this.ui.callout.textContent = title;
    this.ui.callout.classList.add('show');
    this.calloutTimeout = 1.85;
  }

  updateHUD() {
    this.ui.score.textContent = this.state.score.toLocaleString().padStart(6, '0');
    this.ui.ball.textContent = `${this.state.ballNum}/${this.state.maxBalls}`;
    this.ui.mult.textContent = `${this.state.multiplier}X`;
    this.ui.best.textContent = this.state.highScore.toLocaleString();
    this.ui.mission.textContent = this.state.missionText;
  }

  cycleSkyLanes(dir) {
    const s = this.state.skyLanes;
    if (dir < 0) {
      const first = s[0];
      s[0] = s[1];
      s[1] = s[2];
      s[2] = first;
    } else {
      const last = s[2];
      s[2] = s[1];
      s[1] = s[0];
      s[0] = last;
    }
    this.rollovers.forEach((r, idx) => {
      r.mat.emissiveIntensity = s[idx] ? 1.8 : 0.15;
    });
  }

  doNudge() {
    if (this.state.mode !== 'playing' || this.state.tilted) return;
    this.sound.unlock();
    this.state.tiltHeat += 0.68;
    this.nudgeShake.x = (Math.random() - 0.5) * 0.45;
    this.nudgeShake.z = -0.35;
    this.nudgeShake.timer = 0.18;

    this.balls.forEach((b) => {
      if (!b.inShooter && !b.onRamp) {
        b.vx += (Math.random() - 0.5) * 4.2;
        b.vz -= 2.8;
      }
    });

    if (this.state.tiltHeat >= 1.85) {
      this.state.tilted = true;
      this.input.left = false;
      this.input.right = false;
      this.showCallout('TILT!', 'FLIPPERS LOCKED');
      this.sound.playTilt(false);
    } else if (this.state.tiltHeat >= 1.05) {
      this.showCallout('TILT WARNING', 'EASY ON THE CABINET');
      this.sound.playTilt(false);
    }
  }

  launchShooterBall(power) {
    const ball = this.balls.find((b) => b.inShooter && b.z > 6.8);
    if (!ball) return;
    const p = THREE.MathUtils.clamp(power, 0.25, 1.0);
    const launchSpeed = 25.5 + p * 14.5 + (Math.random() - 0.5) * 1.4;
    ball.vz = -launchSpeed;
    ball.vx = (Math.random() - 0.5) * 0.35;
    this.sound.playPlunger(p, this.state.mode === 'attract');
  }

  // ============================================================================
  // Events & Controls
  // ============================================================================
  setupEvents() {
    window.addEventListener('resize', () => this.onResize());

    document.addEventListener('visibilitychange', () => {
      this.state.paused = document.hidden;
      if (!document.hidden) {
        this.clock.getDelta();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat && (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ShiftLeft' || e.code === 'ShiftRight')) {
        return;
      }

      if (e.code === 'F3') {
        e.preventDefault();
        this.state.statsVisible = !this.state.statsVisible;
        this.ui.statsPanel.classList.toggle('visible', this.state.statsVisible);
        return;
      }
      if (e.code === 'F9') {
        e.preventDefault();
        this.captureWebP();
        return;
      }
      if (e.code === 'KeyC') {
        this.toggleCamera();
        return;
      }
      if (e.code === 'KeyM') {
        this.toggleSound();
        return;
      }

      // Take over from Attract Mode on play keys
      if (
        this.state.mode !== 'playing' &&
        (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyA' || e.code === 'KeyD' || e.code === 'ArrowLeft' || e.code === 'ArrowRight')
      ) {
        this.startNewGame();
        return;
      }

      if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
        this.sound.unlock();
        if (!this.input.left && !this.state.tilted) {
          this.cycleSkyLanes(-1);
          this.sound.playFlipper(false);
        }
        this.input.left = true;
        this.ui.btnLeft.classList.add('pressed');
      }
      if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        this.sound.unlock();
        if (!this.input.right && !this.state.tilted) {
          this.cycleSkyLanes(1);
          this.sound.playFlipper(false);
        }
        this.input.right = true;
        this.ui.btnRight.classList.add('pressed');
      }
      if (e.code === 'Space') {
        e.preventDefault();
        this.sound.unlock();
        this.input.plungerHold = true;
        this.ui.btnLaunch.classList.add('pressed');
      }
      if (e.code === 'ArrowUp' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.doNudge();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
        this.input.left = false;
        this.ui.btnLeft.classList.remove('pressed');
      }
      if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        this.input.right = false;
        this.ui.btnRight.classList.remove('pressed');
      }
      if (e.code === 'Space') {
        if (this.input.plungerHold) {
          this.launchShooterBall(Math.max(0.35, this.input.plungerCharge));
        }
        this.input.plungerHold = false;
        this.input.plungerCharge = 0;
        this.ui.btnLaunch.classList.remove('pressed');
      }
    });

    // HUD buttons
    this.ui.btnPlay.addEventListener('click', () => this.startNewGame());
    this.ui.ctaStartBtn.addEventListener('click', () => this.startNewGame());
    this.ui.btnCamera.addEventListener('click', () => this.toggleCamera());
    this.ui.btnSound.addEventListener('click', () => this.toggleSound());

    // Touch / Pointer buttons
    const bindHold = (el, onDown, onUp) => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        el.classList.add('pressed');
        onDown();
      });
      const release = (e) => {
        e.preventDefault();
        el.classList.remove('pressed');
        onUp();
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    };

    bindHold(
      this.ui.btnLeft,
      () => {
        if (this.state.mode !== 'playing') this.startNewGame();
        this.sound.unlock();
        if (!this.state.tilted) {
          this.cycleSkyLanes(-1);
          this.sound.playFlipper(false);
        }
        this.input.left = true;
      },
      () => {
        this.input.left = false;
      }
    );

    bindHold(
      this.ui.btnRight,
      () => {
        if (this.state.mode !== 'playing') this.startNewGame();
        this.sound.unlock();
        if (!this.state.tilted) {
          this.cycleSkyLanes(1);
          this.sound.playFlipper(false);
        }
        this.input.right = true;
      },
      () => {
        this.input.right = false;
      }
    );

    bindHold(
      this.ui.btnLaunch,
      () => {
        if (this.state.mode !== 'playing') this.startNewGame();
        this.sound.unlock();
        this.input.plungerHold = true;
      },
      () => {
        if (this.input.plungerHold) {
          this.launchShooterBall(Math.max(0.45, this.input.plungerCharge));
        }
        this.input.plungerHold = false;
        this.input.plungerCharge = 0;
      }
    );

    this.ui.btnNudge.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.doNudge();
    });
  }

  toggleCamera() {
    this.state.cameraMode = (this.state.cameraMode + 1) % 2;
    this.ui.btnCamera.textContent = this.state.cameraMode === 0 ? 'Cam: Arcade' : 'Cam: Action';
  }

  toggleSound() {
    this.sound.setEnabled(!this.sound.enabled);
    this.ui.btnSound.textContent = this.sound.enabled ? 'Sound: On' : 'Sound: Off';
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

  captureWebP() {
    // Render one fresh frame and capture 1280x720 WebP
    this.composer.render();
    const out = document.createElement('canvas');
    out.width = 1280;
    out.height = 720;
    const ctx = out.getContext('2d');
    ctx.drawImage(this.canvas, 0, 0, 1280, 720);
    const dataUrl = out.toDataURL('image/webp', 0.92);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'sky-pinball-capture.webp';
    document.body.appendChild(a);
    a.click();
    a.remove();
    this.showCallout('SNAPSHOT SAVED', '1280x720 WEBP');
  }

  // ============================================================================
  // Attract Mode AI
  // ============================================================================
  updateAttractAI(dt) {
    if (this.state.mode !== 'attract') return;
    this.aiLeftTimer = Math.max(0, this.aiLeftTimer - dt);
    this.aiRightTimer = Math.max(0, this.aiRightTimer - dt);

    const shooterBall = this.balls.find((b) => b.inShooter && b.z > 6.8);
    if (shooterBall) {
      this.aiLaunchDelay -= dt;
      this.input.plungerCharge = Math.min(1, Math.max(0, 1 - this.aiLaunchDelay / 0.8));
      if (this.aiLaunchDelay <= 0) {
        this.launchShooterBall(0.72 + Math.random() * 0.24);
        this.input.plungerCharge = 0;
        this.aiLaunchDelay = 0.85;
      }
    }

    let wantLeft = this.aiLeftTimer > 0;
    let wantRight = this.aiRightTimer > 0;

    for (const b of this.balls) {
      if (b.onRamp || b.inShooter) continue;
      if (b.z > 5.75 && b.z < 8.15 && b.vz > -1.0) {
        if (b.x >= -3.1 && b.x <= -0.35) {
          wantLeft = true;
          this.aiLeftTimer = 0.16;
        }
        if (b.x >= -0.65 && b.x <= 2.15) {
          wantRight = true;
          this.aiRightTimer = 0.16;
        }
      }
    }

    this.input.left = wantLeft;
    this.input.right = wantRight;
  }

  // ============================================================================
  // 120 Hz Substep Pinball Physics
  // ============================================================================
  stepPhysics(dt) {
    const subDt = dt / PHYSICS_SUBSTEPS;
    const isAttract = this.state.mode === 'attract';

    for (let s = 0; s < PHYSICS_SUBSTEPS; s++) {
      // Update flippers
      for (const fl of this.flippers) {
        const pressed = !this.state.tilted && (fl.side === 'left' ? this.input.left : this.input.right);
        const target = pressed ? fl.activeAngle : fl.restAngle;
        const speed = pressed ? FLIPPER_UP_SPEED : FLIPPER_DOWN_SPEED;
        const diff = target - fl.angle;
        const maxStep = speed * subDt;
        const prevAngle = fl.angle;
        if (Math.abs(diff) <= maxStep) {
          fl.angle = target;
        } else {
          fl.angle += Math.sign(diff) * maxStep;
        }
        fl.omega = (fl.angle - prevAngle) / subDt;
      }

      // Step each ball
      for (let bi = this.balls.length - 1; bi >= 0; bi--) {
        const ball = this.balls[bi];

        // Ball riding elevated brass wire ramp
        if (ball.onRamp) {
          ball.rampT += ball.rampSpeed * subDt;
          if (ball.rampT >= 1.0) {
            const ramp = ball.onRamp;
            const endPt = ramp.curve.getPoint(1);
            ball.x = endPt.x;
            ball.y = BALL_RADIUS;
            ball.z = endPt.z;
            ball.vx = ramp.exitVel.x;
            ball.vz = ramp.exitVel.z;
            ball.onRamp = null;
          } else {
            const pt = ball.onRamp.curve.getPoint(ball.rampT);
            ball.x = pt.x;
            ball.y = pt.y;
            ball.z = pt.z;
          }
          continue;
        }

        // Apply playfield gravity along +Z
        ball.vz += GRAVITY_Z * subDt;

        // Subtle rolling damping
        const damp = Math.pow(0.994, subDt * 60);
        ball.vx *= damp;
        ball.vz *= damp;

        // Clamp max speed
        const spd = Math.hypot(ball.vx, ball.vz);
        if (spd > MAX_BALL_SPEED) {
          const scale = MAX_BALL_SPEED / spd;
          ball.vx *= scale;
          ball.vz *= scale;
        }

        // Integrate position
        ball.x += ball.vx * subDt;
        ball.z += ball.vz * subDt;
        ball.y = BALL_RADIUS;

        // Shooter lane state & one-way gate at z = -5.15
        if (ball.inShooter) {
          if (ball.z < -5.25) {
            ball.inShooter = false;
            this.shooterGate.openAmount = 1.0;
          }
          // Plunger floor rest
          const plungerZ = 8.45 + this.input.plungerCharge * 0.72;
          if (ball.z > plungerZ - BALL_RADIUS) {
            ball.z = plungerZ - BALL_RADIUS;
            if (ball.vz > 0) ball.vz *= -0.2;
          }
        } else {
          // One-way gate prevents ball from dropping back into shooter lane
          if (ball.x > 4.55 - BALL_RADIUS && ball.z > -5.15 - BALL_RADIUS && ball.z < -4.4) {
            if (ball.vz > 0) {
              ball.z = -5.15 - BALL_RADIUS;
              ball.vz *= -0.45;
              ball.vx -= 2.2;
            }
          }
        }

        // Outer safety bounds
        if (ball.x < -5.5 + BALL_RADIUS) {
          ball.x = -5.5 + BALL_RADIUS;
          if (ball.vx < 0) ball.vx *= -0.55;
        }
        if (ball.x > 5.6 - BALL_RADIUS) {
          ball.x = 5.6 - BALL_RADIUS;
          if (ball.vx > 0) ball.vx *= -0.55;
        }

        // Collide with static wall segments
        for (const w of this.walls) {
          const cp = closestPointOnSegment(ball.x, ball.z, w.ax, w.az, w.bx, w.bz);
          const dx = ball.x - cp.x;
          const dz = ball.z - cp.z;
          const dist = Math.hypot(dx, dz);
          const minDist = BALL_RADIUS + 0.085;
          if (dist < minDist && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            ball.x += nx * (minDist - dist);
            ball.z += nz * (minDist - dist);
            const vn = ball.vx * nx + ball.vz * nz;
            if (vn < 0) {
              ball.vx -= (1 + w.restitution) * vn * nx;
              ball.vz -= (1 + w.restitution) * vn * nz;
            }
          }
        }

        // Collide with 3 illuminated ruby pop bumpers
        for (const b of this.bumpers) {
          const dx = ball.x - b.x;
          const dz = ball.z - b.z;
          const dist = Math.hypot(dx, dz);
          const minDist = BALL_RADIUS + b.r;
          if (dist < minDist && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            ball.x = b.x + nx * minDist;
            ball.z = b.z + nz * minDist;
            const kickSpeed = Math.max(15.5, Math.hypot(ball.vx, ball.vz) * 1.15);
            ball.vx = nx * kickSpeed;
            ball.vz = nz * kickSpeed;
            b.flash = 1.0;
            this.emitSparks(b.x + nx * b.r, b.z + nz * b.r, 'ruby', 9);
            this.sound.playBumper(isAttract);
            this.addScore(500);
            this.advanceMission('bumpers', 1);
          }
        }

        // Collide with 2 active brass slingshots
        for (const sl of this.slingshots) {
          const cp = closestPointOnSegment(ball.x, ball.z, sl.ax, sl.az, sl.bx, sl.bz);
          const dx = ball.x - cp.x;
          const dz = ball.z - cp.z;
          const dist = Math.hypot(dx, dz);
          const minDist = BALL_RADIUS + 0.1;
          if (dist < minDist && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            ball.x += nx * (minDist - dist);
            ball.z += nz * (minDist - dist);
            const vn = ball.vx * nx + ball.vz * nz;
            if (vn < 0) {
              const kick = Math.max(14.5, -vn * 1.35);
              ball.vx += (kick - vn) * nx;
              ball.vz += (kick - vn) * nz;
              sl.flash = 1.0;
              this.emitSparks(cp.x, cp.z, 'gold', 7);
              this.sound.playSlingshot(isAttract);
              this.addScore(350);
            }
          }
        }

        // Collide with spinning central brass gear target
        const cg = this.centerGear;
        {
          const dx = ball.x - cg.x;
          const dz = ball.z - cg.z;
          const dist = Math.hypot(dx, dz);
          const minDist = BALL_RADIUS + cg.r;
          if (dist < minDist && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            ball.x = cg.x + nx * minDist;
            ball.z = cg.z + nz * minDist;
            const vn = ball.vx * nx + ball.vz * nz;
            if (vn < 0) {
              ball.vx -= 1.85 * vn * nx;
              ball.vz -= 1.85 * vn * nz;
              ball.vx += nx * 3.0;
              ball.vz += nz * 3.0;
            }
            if (cg.cooldown <= 0) {
              cg.omega = Math.min(28.0, cg.omega + 12.0);
              cg.flash = 1.0;
              cg.cooldown = 0.16;
              this.emitSparks(cg.x + nx * cg.r, cg.z + nz * cg.r, 'emerald', 8);
              this.sound.playGearTick(isAttract);
              this.addScore(750);
              this.advanceMission('gear', 1);
            }
          }
        }

        // Collide with 3 emerald drop targets
        for (const dtTarget of this.dropTargets) {
          if (dtTarget.down) continue;
          const cp = closestPointOnSegment(
            ball.x,
            ball.z,
            dtTarget.ax,
            dtTarget.az,
            dtTarget.bx,
            dtTarget.bz
          );
          const dx = ball.x - cp.x;
          const dz = ball.z - cp.z;
          const dist = Math.hypot(dx, dz);
          const minDist = BALL_RADIUS + 0.12;
          if (dist < minDist && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            ball.x += nx * (minDist - dist);
            ball.z += nz * (minDist - dist);
            const vn = ball.vx * nx + ball.vz * nz;
            if (vn < 0) {
              ball.vx -= 1.7 * vn * nx;
              ball.vz -= 1.7 * vn * nz;
            }
            dtTarget.down = true;
            dtTarget.targetY = -0.3;
            this.state.dropsDown++;
            this.emitSparks(dtTarget.x, dtTarget.z, 'emerald', 12);
            this.sound.playDropTarget(this.state.dropsDown, isAttract);

            if (this.state.dropsDown >= 3) {
              if (this.state.lockLit) {
                this.triggerMultiball();
              } else {
                this.state.lockLit = true;
                this.addScore(2500, 'LOCK LIT!', 'SHOOT RIGHT SAUCER');
                this.sound.playFanfare(isAttract);
              }
            } else {
              this.addScore(1200);
            }
          }
        }

        // Check S-K-Y lane rollovers
        for (const r of this.rollovers) {
          if (r.cooldown > 0) continue;
          const dist = Math.hypot(ball.x - r.x, ball.z - r.z);
          if (dist < r.r) {
            r.cooldown = 0.5;
            this.state.skyLanes[r.idx] = true;
            r.mat.emissiveIntensity = 1.85;
            this.sound.playRollover(r.idx, isAttract);
            this.addScore(600);

            if (this.state.skyLanes.every(Boolean)) {
              this.state.multiplier = Math.min(5, this.state.multiplier + 1);
              this.state.skyLanes = [false, false, false];
              this.rollovers.forEach((ro) => {
                ro.mat.emissiveIntensity = 0.15;
              });
              this.addScore(5000, 'SKY BONUS!', `MULTIPLIER ${this.state.multiplier}X`);
              this.sound.playFanfare(isAttract);
              this.advanceMission('sky', 1);
            }
          }
        }

        // Check Multiball Lock Saucer
        const ls = this.lockSaucer;
        if (ls.cooldown <= 0) {
          const dist = Math.hypot(ball.x - ls.x, ball.z - ls.z);
          if (dist < ls.r) {
            ls.cooldown = 1.2;
            // Kick ball back toward center-left playfield
            ball.vx = -11.5 - Math.random() * 2.5;
            ball.vz = -4.5 - Math.random() * 2.0;
            this.emitSparks(ls.x, ls.z, 'gold', 14);
            if (this.state.lockLit || this.state.multiballActive) {
              this.triggerMultiball();
            } else {
              this.sound.playBumper(isAttract);
              this.addScore(1500, 'SAUCER KICK!', 'DROP 3 TARGETS FOR LOCK');
            }
          }
        }

        // Check Elevated Wire Ramp Entrances
        if (!ball.inShooter && ball.vz < -5.8) {
          for (const ramp of this.ramps) {
            const dist = Math.hypot(ball.x - ramp.entry.x, ball.z - ramp.entry.z);
            if (dist < ramp.entry.r) {
              ball.onRamp = ramp;
              ball.rampT = 0.02;
              ball.rampSpeed = 0.78;
              this.sound.playRamp(isAttract);
              this.emitSparks(ramp.entry.x, ramp.entry.z, 'emerald', 12);
              if (this.state.multiballActive) {
                this.addScore(12000, 'JACKPOT!', ramp.name.toUpperCase());
              } else {
                this.addScore(4000, 'SKY RAMP!', ramp.name.toUpperCase());
              }
              this.advanceMission('ramps', 1);
              break;
            }
          }
        }

        // Collide with Left & Right Brass Flippers (true angular velocity impulse)
        for (const fl of this.flippers) {
          const bx = fl.ax + Math.cos(fl.angle) * FLIPPER_LENGTH;
          const bz = fl.az + Math.sin(fl.angle) * FLIPPER_LENGTH;
          const cp = closestPointOnSegment(ball.x, ball.z, fl.ax, fl.az, bx, bz);
          const flRadius = FLIPPER_R_BASE + (FLIPPER_R_TIP - FLIPPER_R_BASE) * cp.t;
          const dx = ball.x - cp.x;
          const dz = ball.z - cp.z;
          const dist = Math.hypot(dx, dz);
          const minDist = BALL_RADIUS + flRadius;
          if (dist < minDist && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            ball.x += nx * (minDist - dist);
            ball.z += nz * (minDist - dist);

            // Surface velocity of rotating flipper at contact point
            const rx = cp.x - fl.ax;
            const rz = cp.z - fl.az;
            const vfx = -fl.omega * rz;
            const vfz = fl.omega * rx;

            const rvx = ball.vx - vfx;
            const rvz = ball.vz - vfz;
            const vn = rvx * nx + rvz * nz;

            if (vn < 0) {
              const restitution = Math.abs(fl.omega) > 2.0 ? 0.56 : 0.35;
              const j = -(1 + restitution) * vn;
              ball.vx += j * nx;
              ball.vz += j * nz;

              // Subtle tangential grip for aimed ramp shots
              const tx = -nz;
              const tz = nx;
              const vt = rvx * tx + rvz * tz;
              ball.vx -= vt * 0.08 * tx;
              ball.vz -= vt * 0.08 * tz;
            }
          }
        }

        // Check drain
        if (ball.z > 9.55 && !ball.inShooter) {
          this.tableGroup.remove(ball.mesh);
          this.balls.splice(bi, 1);
          this.onBallDrained();
        }
      }

      // Ball-to-ball collisions during Multiball
      for (let i = 0; i < this.balls.length; i++) {
        for (let j = i + 1; j < this.balls.length; j++) {
          const a = this.balls[i];
          const b = this.balls[j];
          if (a.onRamp || b.onRamp) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          const minDist = BALL_RADIUS * 2;
          if (dist < minDist && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = (minDist - dist) * 0.5;
            a.x -= nx * overlap;
            a.z -= nz * overlap;
            b.x += nx * overlap;
            b.z += nz * overlap;

            const rvx = b.vx - a.vx;
            const rvz = b.vz - a.vz;
            const vn = rvx * nx + rvz * nz;
            if (vn < 0) {
              const imp = -0.92 * vn;
              a.vx -= imp * nx;
              a.vz -= imp * nz;
              b.vx += imp * nx;
              b.vz += imp * nz;
            }
          }
        }
      }
    }
  }

  onBallDrained() {
    if (this.balls.length > 0) {
      if (this.balls.length === 1) {
        this.state.multiballActive = false;
      }
      return;
    }

    this.state.multiballActive = false;
    this.sound.playDrain(this.state.mode === 'attract');

    if (this.state.mode === 'attract') {
      this.resetTableFeatures(false);
      this.spawnBall(5.08, 8.15);
      this.aiLaunchDelay = 0.75;
      return;
    }

    // Player mode
    this.state.tilted = false;
    this.state.tiltHeat = 0;

    if (this.state.ballNum < this.state.maxBalls) {
      this.state.ballNum++;
      this.state.multiplier = 1;
      this.spawnBall(5.08, 8.15);
      this.showCallout(`BALL ${this.state.ballNum}`, 'HOLD SPACE TO LAUNCH');
      this.updateHUD();
    } else {
      this.state.mode = 'gameover';
      this.showCallout('GAME OVER', `FINAL ${this.state.score.toLocaleString()}`);
      this.ui.modePill.textContent = 'Finished';
      this.ui.modePill.classList.remove('live');
      this.ui.attractCta.classList.remove('hidden');
      this.ui.ctaHeading.textContent = `Final Score: ${this.state.score.toLocaleString()}`;
      this.ui.ctaSub.textContent = `High Score: ${this.state.highScore.toLocaleString()}. Ready for another run on the terrace?`;
      this.ui.ctaStartBtn.textContent = 'Play Again';
      this.updateHUD();
    }
  }

  // ============================================================================
  // Visual Animations & Main Render Loop
  // ============================================================================
  updateVisuals(dt) {
    // Tilt heat decay
    if (this.state.tiltHeat > 0) {
      this.state.tiltHeat = Math.max(0, this.state.tiltHeat - dt * 0.42);
    }

    // Plunger charging
    if (this.state.mode === 'playing' && this.input.plungerHold) {
      this.input.plungerCharge = Math.min(1, this.input.plungerCharge + dt * 1.15);
    }

    const shooterWaiting = this.balls.some((b) => b.inShooter && b.z > 6.8);
    this.ui.plungerWrap.classList.toggle('visible', this.state.mode === 'playing' && shooterWaiting);
    this.ui.plungerFill.style.height = `${Math.round(this.input.plungerCharge * 100)}%`;

    if (this.plungerMesh) {
      this.plungerMesh.position.z = 8.7 + this.input.plungerCharge * 0.72;
    }

    // Shooter gate flap animation
    if (this.shooterGate.openAmount > 0) {
      this.shooterGate.openAmount = Math.max(0, this.shooterGate.openAmount - dt * 3.5);
    }
    if (this.shooterGate.mesh) {
      this.shooterGate.mesh.rotation.x = -this.shooterGate.openAmount * 1.15;
    }

    // Update flipper meshes
    for (const fl of this.flippers) {
      fl.mesh.rotation.y = -fl.angle;
    }

    // Update chrome ball meshes & physical rolling quaternion spin
    const rollAxis = new THREE.Vector3();
    const dq = new THREE.Quaternion();
    for (const b of this.balls) {
      b.mesh.position.set(b.x, b.y, b.z);
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0.05 && !b.onRamp) {
        rollAxis.set(b.vz / speed, 0, -b.vx / speed);
        const angle = (speed * dt) / BALL_RADIUS;
        dq.setFromAxisAngle(rollAxis, angle);
        b.mesh.quaternion.premultiply(dq);
      } else if (b.onRamp) {
        rollAxis.set(1, 0, 0);
        dq.setFromAxisAngle(rollAxis, 12 * dt);
        b.mesh.quaternion.premultiply(dq);
      }
    }

    // Update rotating under-deck interlocking clockwork gears
    const gearMult = this.state.multiballActive ? 2.8 : 1.0;
    for (const g of this.gears) {
      g.mesh.rotation.y += g.baseSpeed * gearMult * dt;
    }

    // Update central spinning gear target
    const cg = this.centerGear;
    cg.cooldown = Math.max(0, cg.cooldown - dt);
    cg.omega = Math.max(1.2, cg.omega - dt * 4.5);
    cg.angle += cg.omega * dt;
    if (cg.mesh) cg.mesh.rotation.y = cg.angle;
    if (cg.flash > 0) {
      cg.flash = Math.max(0, cg.flash - dt * 3.5);
      cg.jewelMat.emissiveIntensity = 1.1 + cg.flash * 2.4;
    }

    // Update bumpers flash & skirt bounce
    for (const b of this.bumpers) {
      if (b.flash > 0) {
        b.flash = Math.max(0, b.flash - dt * 4.8);
      }
      b.domeMat.emissiveIntensity = 0.85 + b.flash * 2.8;
      b.light.intensity = b.flash * 7.5;
      b.skirt.position.y = 0.14 - b.flash * 0.07;
    }

    // Update slingshot flashes
    for (const sl of this.slingshots) {
      if (sl.flash > 0) {
        sl.flash = Math.max(0, sl.flash - dt * 5.0);
        sl.glowMat.emissiveIntensity = 0.45 + sl.flash * 2.5;
      }
    }

    // Update drop targets smooth drop/rise
    for (const dtTarget of this.dropTargets) {
      dtTarget.mesh.position.y += (dtTarget.targetY - dtTarget.mesh.position.y) * Math.min(1, dt * 16);
      dtTarget.mat.emissiveIntensity = dtTarget.down ? 0.05 : 1.25;
    }

    // Update rollover cooldowns
    for (const r of this.rollovers) {
      if (r.cooldown > 0) r.cooldown = Math.max(0, r.cooldown - dt);
    }

    // Update lock saucer glow
    const ls = this.lockSaucer;
    if (ls.cooldown > 0) ls.cooldown = Math.max(0, ls.cooldown - dt);
    ls.pulse += dt * 5.2;
    const lockActive = this.state.lockLit || this.state.multiballActive;
    ls.ringMat.emissiveIntensity = lockActive ? 1.5 + Math.sin(ls.pulse) * 0.9 : 0.25;
    ls.light.intensity = lockActive ? 4.5 + Math.sin(ls.pulse) * 2.2 : 0.0;

    // Update sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.tableGroup.remove(sp.mesh);
        this.sparks.splice(i, 1);
      } else {
        sp.vy -= 14 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.position.z += sp.vz * dt;
        const sc = sp.life / sp.maxLife;
        sp.mesh.scale.setScalar(sc);
      }
    }

    // Drift clouds & slowly rotate sky astrolabe rings
    for (const c of this.clouds) {
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > c.limit) c.group.position.x = -c.limit;
    }
    this.skyRings.forEach((r, idx) => {
      r.rotation.z += (idx === 0 ? 0.035 : -0.024) * dt;
      r.rotation.y += (idx === 0 ? 0.018 : -0.015) * dt;
    });

    // Callout HUD fade
    if (this.calloutTimeout > 0) {
      this.calloutTimeout -= dt;
      if (this.calloutTimeout <= 0) {
        this.ui.callout.classList.remove('show');
      }
    }

    // Nudge camera shake decay
    if (this.nudgeShake.timer > 0) {
      this.nudgeShake.timer = Math.max(0, this.nudgeShake.timer - dt);
    }

    // Smooth camera tracking
    this.updateCamera(dt);

    // Update DMD display
    this.dmd.update(dt, this.state);
  }

  updateCamera(dt) {
    let focusX = -0.35;
    let focusZ = 0.35;
    if (this.balls.length > 0) {
      // Average position of active balls for smooth tracking
      let sx = 0;
      let sz = 0;
      for (const b of this.balls) {
        sx += b.x;
        sz += b.z;
      }
      focusX = sx / this.balls.length;
      focusZ = sz / this.balls.length;
    }

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    if (this.state.cameraMode === 0) {
      // Classic Arcade Elevated view (full table + live backbox DMD visible)
      desiredPos.set(focusX * 0.16, 18.8, 17.8 + focusZ * 0.09);
      desiredLook.set(focusX * 0.1, 0.35, -0.75 + focusZ * 0.14);
    } else {
      // Low Dramatic Action view
      desiredPos.set(focusX * 0.28, 10.6, 16.4 + focusZ * 0.14);
      desiredLook.set(focusX * 0.2, 0.9, -2.2 + focusZ * 0.25);
    }

    if (this.nudgeShake.timer > 0) {
      const k = this.nudgeShake.timer / 0.18;
      desiredPos.x += this.nudgeShake.x * k;
      desiredPos.z += this.nudgeShake.z * k;
    }

    const lerpK = 1 - Math.exp(-dt * 4.5);
    this.camPos.lerp(desiredPos, lerpK);
    this.camLook.lerp(desiredLook, lerpK);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  updateStats(dt) {
    this.fpsFrames++;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0;
      this.fpsTimer = 0;

      // Adaptive pixelRatio downscale if GPU struggles
      if (this.currentFps < 40 && this.currentPixelRatio > 1.0) {
        this.lowFpsStreak++;
        if (this.lowFpsStreak >= 3) {
          this.currentPixelRatio = Math.max(1.0, this.currentPixelRatio - 0.25);
          this.renderer.setPixelRatio(this.currentPixelRatio);
          this.composer.setPixelRatio(this.currentPixelRatio);
          this.lowFpsStreak = 0;
        }
      } else {
        this.lowFpsStreak = 0;
      }

      if (this.state.statsVisible) {
        const info = this.renderer.info;
        this.ui.statsPanel.innerHTML = [
          `FPS: ${this.currentFps}`,
          `Physics: 120Hz x ${PHYSICS_SUBSTEPS} substeps`,
          `Balls: ${this.balls.length}`,
          `PixelRatio: ${this.currentPixelRatio.toFixed(2)}`,
          `Draw Calls: ${info.render.calls}`,
          `Triangles: ${info.render.triangles.toLocaleString()}`,
        ].join('<br/>');
      }
    }
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    if (this.state.paused) return;

    const rawDt = Math.min(0.05, this.clock.getDelta());
    this.updateAttractAI(rawDt);

    this.accumulator += rawDt;
    let steps = 0;
    while (this.accumulator >= FIXED_STEP && steps < 6) {
      this.stepPhysics(FIXED_STEP);
      this.accumulator -= FIXED_STEP;
      steps++;
    }

    this.updateVisuals(rawDt);
    this.updateStats(rawDt);
    this.composer.render();
  }
}

// Boot application
new ClockworkSkyPinball();

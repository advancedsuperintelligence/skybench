"""
Four flagship Ring-1 cardinal playable PURE <64KB SkyBench Genesis Worlds (N, E, S, W).
Every world is 100% zero-external-dependency HTML5 + Canvas/WebGL + WebAudio.
Public Identity: @advancedsuperintelligence
License: 0BSD
"""

WORLDS_RING1 = {
    "aether-glider": r"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Aether Canyon Glider</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#0a0b1e;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#f8f3e6;user-select:none}
canvas{display:block;width:100%;height:100%;cursor:crosshair}
.hud{position:fixed;top:14px;left:14px;display:flex;gap:10px;flex-wrap:wrap;pointer-events:none;z-index:2}
.pill{background:rgba(12,16,36,.72);border:1px solid rgba(255,209,122,.35);backdrop-filter:blur(8px);padding:7px 12px;border-radius:999px;font-size:13px;font-weight:700;letter-spacing:.3px}
.pill b{color:#ffd17a}
.hint{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:rgba(10,14,32,.75);border:1px solid rgba(255,255,255,.15);padding:7px 14px;border-radius:999px;font-size:12px;color:#cbd5f5;pointer-events:none}
.btn{position:fixed;top:14px;right:14px;background:rgba(255,209,122,.16);color:#ffd17a;border:1px solid rgba(255,209,122,.5);padding:7px 13px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer;z-index:3}
.btn:hover{background:rgba(255,209,122,.28)}
</style></head><body>
<canvas id="c"></canvas>
<div class="hud">
  <div class="pill">RINGS <b id="sc">0</b></div>
  <div class="pill">COMBO <b id="cb">x1</b></div>
  <div class="pill">SPEED <b id="sp">140</b> kt</div>
</div>
<button class="btn" id="snd">Sound: Off</button>
<div class="hint">Move Mouse or WASD / Arrows to Bank Glider · Hold Space / Click to Boost through Golden Sky Rings</div>
<script>
const C = document.getElementById('c'), ctx = C.getContext('2d');
let W = 0, H = 0, DPR = Math.min(2, devicePixelRatio || 1);
function resize() { W = innerWidth; H = innerHeight; C.width = W * DPR; C.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); }
resize(); addEventListener('resize', resize);

let actx = null, soundOn = false;
document.getElementById('snd').onclick = function() {
  soundOn = !soundOn;
  if (soundOn && !actx) actx = new (window.AudioContext || window.webkitAudioContext)();
  if (actx && actx.state === 'suspended') actx.resume();
  this.textContent = soundOn ? 'Sound: On' : 'Sound: Off';
};
function chime(freq) {
  if (!soundOn || !actx) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(freq, actx.currentTime);
  o.frequency.exponentialRampToValueAtTime(freq * 1.5, actx.currentTime + 0.22);
  g.gain.setValueAtTime(0.14, actx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.38);
  o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.4);
}

const keys = {};
let mx = 0, my = 0, boosting = false;
addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'Space') boosting = true; });
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'Space') boosting = false; });
addEventListener('pointermove', e => { mx = (e.clientX / W) * 2 - 1; my = (e.clientY / H) * 2 - 1; });
addEventListener('pointerdown', e => { if (e.target === C) boosting = true; });
addEventListener('pointerup', () => boosting = false);

let px = 0, py = 0, vx = 0, vy = 0, roll = 0, speed = 28, score = 0, combo = 1, flash = 0, t = 0;
const rings = [], pillars = [], stars = [], sparks = [];
for (let i = 0; i < 120; i++) stars.push({ x: Math.random(), y: Math.random() * 0.58, r: Math.random() * 1.6 + 0.4, p: Math.random() * 6.28 });
for (let i = 0; i < 14; i++) rings.push({ x: (Math.random() - 0.5) * 18, y: (Math.random() - 0.5) * 9, z: 32 + i * 24, r: 2.8, hit: false });
for (let i = 0; i < 46; i++) {
  const side = i % 2 === 0 ? -1 : 1;
  pillars.push({ x: side * (11 + Math.random() * 16), z: Math.random() * 240, h: 12 + Math.random() * 24, w: 3.5 + Math.random() * 5, hue: 14 + Math.random() * 18 });
}

function proj(wx, wy, wz) {
  const fov = Math.min(W, H) * 0.85;
  const s = fov / Math.max(1, wz);
  return { x: W * 0.5 + wx * s, y: H * 0.48 - wy * s, s };
}

function loop(now) {
  requestAnimationFrame(loop);
  t = now * 0.001;
  let tx = mx * 11, ty = -my * 6.5;
  if (keys.ArrowLeft || keys.KeyA) tx = px - 4.5;
  if (keys.ArrowRight || keys.KeyD) tx = px + 4.5;
  if (keys.ArrowUp || keys.KeyW) ty = py + 3.8;
  if (keys.ArrowDown || keys.KeyS) ty = py - 3.8;

  vx += (tx - px) * 0.018; vy += (ty - py) * 0.018;
  vx *= 0.86; vy *= 0.86;
  px = Math.max(-11.5, Math.min(11.5, px + vx));
  py = Math.max(-6.2, Math.min(7.2, py + vy));
  roll += (vx * 0.42 - roll) * 0.14;
  const targetSpeed = boosting ? 54 : 30 + Math.min(14, combo * 1.4);
  speed += (targetSpeed - speed) * 0.06;
  const dz = speed * 0.016;

  // Sunset twilight sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#070b24');
  sky.addColorStop(0.36, '#1c1846');
  sky.addColorStop(0.62, '#7b2f4b');
  sky.addColorStop(0.80, '#df6d43');
  sky.addColorStop(1, '#26142e');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

  // Stars
  for (const s of stars) {
    ctx.fillStyle = `rgba(255,244,218,${0.35 + 0.5 * Math.sin(t * 2 + s.p)})`;
    ctx.beginPath(); ctx.arc(s.x * W, s.y * H, s.r, 0, 6.28); ctx.fill();
  }

  // Sun halo
  const sunY = H * 0.56 + py * 4;
  const sg = ctx.createRadialGradient(W * 0.5, sunY, 10, W * 0.5, sunY, Math.min(W, H) * 0.34);
  sg.addColorStop(0, 'rgba(255,239,179,0.95)');
  sg.addColorStop(0.28, 'rgba(255,163,82,0.55)');
  sg.addColorStop(1, 'rgba(255,110,70,0)');
  ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W * 0.5, H * 0.5);
  ctx.rotate(-roll * 0.25);
  ctx.translate(-W * 0.5, -H * 0.5);

  // Canyon ground grid
  ctx.strokeStyle = 'rgba(255,176,102,0.22)'; ctx.lineWidth = 1;
  for (let z = 8; z < 200; z += 14) {
    const zz = z - ((t * speed) % 14);
    if (zz < 2) continue;
    const p1 = proj(-36 - px, -11 - py, zz), p2 = proj(36 - px, -11 - py, zz);
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
  }

  // Canyon sandstone pillars (painter's order far -> near)
  pillars.sort((a, b) => b.z - a.z);
  for (const p of pillars) {
    p.z -= dz;
    if (p.z < 3) { p.z += 240; p.x = (p.x < 0 ? -1 : 1) * (11 + Math.random() * 16); }
    const base = proj(p.x - px, -12 - py, p.z);
    const top = proj(p.x - px, -12 + p.h - py, p.z);
    const bw = p.w * base.s;
    const fade = Math.max(0.08, Math.min(1, 1 - p.z / 245));
    ctx.fillStyle = `hsla(${p.hue},58%,${18 + fade * 20}%,${0.95 * fade})`;
    ctx.beginPath();
    ctx.moveTo(base.x - bw, base.y);
    ctx.lineTo(top.x - bw * 0.65, top.y);
    ctx.lineTo(top.x + bw * 0.65, top.y);
    ctx.lineTo(base.x + bw, base.y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,210,130,${0.32 * fade})`; ctx.stroke();
  }

  // Golden sky rings
  rings.sort((a, b) => b.z - a.z);
  for (const r of rings) {
    r.z -= dz;
    if (!r.hit && r.z < 6.5 && r.z > 2.2) {
      const d = Math.hypot(r.x - px, r.y - py);
      if (d < r.r + 1.35) {
        r.hit = true; score++; combo = Math.min(12, combo + 1); flash = 1;
        chime(330 + combo * 44);
        const pp = proj(r.x - px, r.y - py, r.z);
        for (let k = 0; k < 22; k++) {
          const a = Math.random() * 6.28, spd = 2 + Math.random() * 6;
          sparks.push({ x: pp.x, y: pp.y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, life: 1 });
        }
      }
    }
    if (r.z < 1.8) {
      if (!r.hit) combo = 1;
      r.z += 336; r.hit = false;
      r.x = (Math.random() - 0.5) * 18; r.y = (Math.random() - 0.5) * 8.5;
    }
    const p = proj(r.x - px, r.y - py, r.z);
    const rr = r.r * p.s;
    const alpha = Math.max(0.05, Math.min(1, 1 - r.z / 320));
    ctx.strokeStyle = r.hit ? `rgba(110,255,220,${alpha})` : `rgba(255,214,102,${alpha})`;
    ctx.lineWidth = Math.max(1.5, rr * 0.09);
    ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, 6.28); ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.45})`; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(p.x, p.y, rr * 0.84, 0, 6.28); ctx.stroke();
  }
  ctx.restore();

  // Sparks
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.x += s.vx; s.y += s.vy; s.life -= 0.03;
    if (s.life <= 0) { sparks.splice(i, 1); continue; }
    ctx.fillStyle = `rgba(255,232,140,${s.life})`;
    ctx.beginPath(); ctx.arc(s.x, s.y, 2.5 * s.life, 0, 6.28); ctx.fill();
  }

  // Player silver delta glider
  const gx = W * 0.5 + vx * 24, gy = H * 0.72 - vy * 18;
  ctx.save(); ctx.translate(gx, gy); ctx.rotate(roll);
  // Wing contrails
  ctx.strokeStyle = boosting ? 'rgba(110,245,255,0.65)' : 'rgba(255,224,160,0.35)';
  ctx.lineWidth = boosting ? 3 : 1.5;
  ctx.beginPath(); ctx.moveTo(-48, 12); ctx.lineTo(-54, 48); ctx.moveTo(48, 12); ctx.lineTo(54, 48); ctx.stroke();
  // Fuselage + wings
  ctx.fillStyle = '#e7edf9';
  ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(52, 14); ctx.lineTo(12, 8); ctx.lineTo(0, 18); ctx.lineTo(-12, 8); ctx.lineTo(-52, 14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffd17a';
  ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(7, 4); ctx.lineTo(-7, 4); ctx.closePath(); ctx.fill();
  if (boosting) {
    ctx.fillStyle = '#5ef2ff';
    ctx.beginPath(); ctx.arc(0, 18, 6 + Math.sin(t * 40) * 2, 0, 6.28); ctx.fill();
  }
  ctx.restore();

  if (flash > 0) {
    ctx.fillStyle = `rgba(255,225,130,${flash * 0.16})`; ctx.fillRect(0, 0, W, H);
    flash = Math.max(0, flash - 0.05);
  }
  document.getElementById('sc').textContent = score;
  document.getElementById('cb').textContent = 'x' + combo;
  document.getElementById('sp').textContent = Math.round(speed * 5.2);
}
requestAnimationFrame(loop);
</script></body></html>""",

    "neon-synth-isle": r"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Harmonic Crystal Spire</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#07081a;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#eef4ff;user-select:none}
canvas{display:block;width:100%;height:100%;cursor:pointer}
.bar{position:fixed;top:14px;left:14px;right:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;pointer-events:none}
.grp{display:flex;gap:8px;flex-wrap:wrap;pointer-events:auto}
button,select{background:rgba(15,20,48,.78);color:#d7e8ff;border:1px solid rgba(102,226,255,.38);padding:7px 12px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer;backdrop-filter:blur(8px)}
button.on{background:rgba(90,240,255,.22);border-color:#68f3ff;color:#fff}
.hint{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:rgba(10,14,34,.75);border:1px solid rgba(255,255,255,.16);padding:7px 14px;border-radius:999px;font-size:12px;color:#b8cbef;pointer-events:none;text-align:center}
</style></head><body>
<canvas id="c"></canvas>
<div class="bar">
  <div class="grp">
    <button id="playBtn" class="on">Start Audio Synth</button>
    <select id="scaleSel">
      <option value="pent">Pentatonic Sky</option>
      <option value="lydian">Lydian Crystal</option>
      <option value="minor">Midnight Minor</option>
    </select>
    <button id="bpmBtn">112 BPM</button>
    <button id="randBtn">Randomize Pattern</button>
    <button id="clrBtn">Clear</button>
  </div>
</div>
<div class="hint">Click Crystal Nodes on the 3 Orbiting Rings to Compose Polyphonic Sky Arpeggios · Audio unlocks on click</div>
<script>
const C = document.getElementById('c'), ctx = C.getContext('2d');
let W = 0, H = 0, DPR = Math.min(2, devicePixelRatio || 1);
function resize(){ W = innerWidth; H = innerHeight; C.width = W * DPR; C.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); }
resize(); addEventListener('resize', resize);

const SCALES = {
  pent: [261.63, 293.66, 329.63, 392.00, 440.00, 523.25, 587.33, 659.25],
  lydian: [261.63, 293.66, 329.63, 369.99, 392.00, 440.00, 493.88, 523.25],
  minor: [220.00, 246.94, 261.63, 293.66, 329.63, 349.23, 392.00, 440.00]
};
const STEPS = 16, RINGS = 3;
const grid = Array.from({ length: RINGS }, () => Array(STEPS).fill(false));
// Seed a lush musical default pattern
[0, 3, 6, 10, 12].forEach(i => grid[0][i] = true);
[0, 4, 8, 12, 14].forEach(i => grid[1][i] = true);
[2, 7, 11, 15].forEach(i => grid[2][i] = true);

let actx = null, playing = false, bpm = 112, step = 0, lastTick = 0, scaleKey = 'pent';
const pulses = [];

function ensureAudio() {
  if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
}
function triggerNote(ring, st) {
  if (!actx) return;
  const sc = SCALES[scaleKey];
  const noteIdx = (st + ring * 2) % sc.length;
  const mult = ring === 0 ? 0.5 : ring === 1 ? 1 : 2;
  const freq = sc[noteIdx] * mult;
  const now = actx.currentTime;
  const osc = actx.createOscillator(), osc2 = actx.createOscillator(), g = actx.createGain(), f = actx.createBiquadFilter();
  osc.type = ring === 0 ? 'sawtooth' : ring === 1 ? 'triangle' : 'sine';
  osc2.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);
  osc2.frequency.setValueAtTime(freq * 1.003, now);
  f.type = 'lowpass'; f.frequency.setValueAtTime(ring === 0 ? 700 : 2400, now);
  f.frequency.exponentialRampToValueAtTime(280, now + 0.45);
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(ring === 0 ? 0.14 : 0.09, now + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0008, now + 0.55);
  osc.connect(f); osc2.connect(f); f.connect(g); g.connect(actx.destination);
  osc.start(now); osc2.start(now); osc.stop(now + 0.58); osc2.stop(now + 0.58);
}

const playBtn = document.getElementById('playBtn');
playBtn.onclick = () => {
  ensureAudio();
  playing = !playing;
  playBtn.textContent = playing ? 'Pause Synth' : 'Resume Synth';
  playBtn.classList.toggle('on', playing);
};
document.getElementById('scaleSel').onchange = e => scaleKey = e.target.value;
document.getElementById('bpmBtn').onclick = function() {
  bpm = bpm === 112 ? 132 : bpm === 132 ? 88 : 112;
  this.textContent = bpm + ' BPM';
};
document.getElementById('randBtn').onclick = () => {
  for (let r = 0; r < RINGS; r++) for (let s = 0; s < STEPS; s++) grid[r][s] = Math.random() < (r === 0 ? 0.34 : 0.28);
};
document.getElementById('clrBtn').onclick = () => {
  for (let r = 0; r < RINGS; r++) grid[r].fill(false);
};

function nodePos(r, s) {
  const rad = Math.min(W, H) * (0.17 + r * 0.115);
  const a = (s / STEPS) * Math.PI * 2 - Math.PI / 2;
  return { x: W * 0.5 + Math.cos(a) * rad, y: H * 0.52 + Math.sin(a) * rad * 0.82, rad, a };
}

C.addEventListener('pointerdown', e => {
  ensureAudio();
  if (!playing) { playing = true; playBtn.textContent = 'Pause Synth'; playBtn.classList.add('on'); }
  let best = null, bestD = 32;
  for (let r = 0; r < RINGS; r++) {
    for (let s = 0; s < STEPS; s++) {
      const p = nodePos(r, s);
      const d = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (d < bestD) { bestD = d; best = { r, s, p }; }
    }
  }
  if (best) {
    grid[best.r][best.s] = !grid[best.r][best.s];
    if (grid[best.r][best.s]) {
      triggerNote(best.r, best.s);
      pulses.push({ x: best.p.x, y: best.p.y, r: 8, a: 1, col: ['#5ef2ff','#d67aff','#ffd17a'][best.r] });
    }
  }
});

const RING_COLORS = ['#5ef2ff', '#d67aff', '#ffd17a'];
function loop(now) {
  requestAnimationFrame(loop);
  const stepMs = (60000 / bpm) / 4;
  if (playing && now - lastTick >= stepMs) {
    lastTick = now;
    step = (step + 1) % STEPS;
    for (let r = 0; r < RINGS; r++) {
      if (grid[r][step]) {
        triggerNote(r, step);
        const p = nodePos(r, step);
        pulses.push({ x: p.x, y: p.y, r: 10, a: 1, col: RING_COLORS[r] });
      }
    }
  }

  const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 20, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
  bg.addColorStop(0, '#161b48'); bg.addColorStop(0.55, '#090b24'); bg.addColorStop(1, '#040511');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  // Center floating obsidian crystal spire
  const cx = W * 0.5, cy = H * 0.52, bob = Math.sin(now * 0.0022) * 7;
  const cg = ctx.createLinearGradient(cx, cy - 68 + bob, cx, cy + 56 + bob);
  cg.addColorStop(0, '#72f6ff'); cg.addColorStop(0.45, '#5942d6'); cg.addColorStop(1, '#120d2e');
  ctx.fillStyle = cg;
  ctx.beginPath(); ctx.moveTo(cx, cy - 68 + bob); ctx.lineTo(cx + 30, cy - 4 + bob); ctx.lineTo(cx, cy + 56 + bob); ctx.lineTo(cx - 30, cy - 4 + bob); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(180,250,255,0.65)'; ctx.lineWidth = 1.5; ctx.stroke();

  // Orbit rings & sweeping scanner beam
  const sweepA = (step / STEPS) * Math.PI * 2 - Math.PI / 2;
  const maxR = Math.min(W, H) * 0.44;
  ctx.strokeStyle = 'rgba(120,245,255,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(sweepA) * maxR, cy + Math.sin(sweepA) * maxR * 0.82); ctx.stroke();

  for (let r = 0; r < RINGS; r++) {
    const rad = Math.min(W, H) * (0.17 + r * 0.115);
    ctx.strokeStyle = 'rgba(155,190,255,0.18)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(cx, cy, rad, rad * 0.82, 0, 0, 6.28); ctx.stroke();

    for (let s = 0; s < STEPS; s++) {
      const p = nodePos(r, s);
      const active = grid[r][s], isCur = s === step;
      ctx.beginPath(); ctx.arc(p.x, p.y, active ? (isCur ? 13 : 9.5) : 5.5, 0, 6.28);
      if (active) {
        ctx.fillStyle = isCur ? '#ffffff' : RING_COLORS[r];
        ctx.shadowColor = RING_COLORS[r]; ctx.shadowBlur = isCur ? 22 : 11;
        ctx.fill(); ctx.shadowBlur = 0;
      } else {
        ctx.fillStyle = isCur ? 'rgba(255,255,255,0.45)' : 'rgba(140,170,235,0.28)';
        ctx.fill();
      }
    }
  }

  for (let i = pulses.length - 1; i >= 0; i--) {
    const p = pulses[i];
    p.r += 2.2; p.a -= 0.032;
    if (p.a <= 0) { pulses.splice(i, 1); continue; }
    ctx.strokeStyle = p.col; ctx.globalAlpha = p.a; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.stroke(); ctx.globalAlpha = 1;
  }
}
requestAnimationFrame(loop);
</script></body></html>""",

    "orbital-forge": r"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Orbital Gravity Forge</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#050715;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#eef3ff;user-select:none}
canvas{display:block;width:100%;height:100%;cursor:crosshair}
.bar{position:fixed;top:14px;left:14px;display:flex;gap:8px;flex-wrap:wrap;z-index:2}
button{background:rgba(12,17,40,.78);color:#e4edff;border:1px solid rgba(255,204,112,.36);padding:7px 12px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer;backdrop-filter:blur(6px)}
button:hover{background:rgba(255,204,112,.2)}
.pill{background:rgba(12,17,40,.75);border:1px solid rgba(255,255,255,.16);padding:7px 12px;border-radius:999px;font-size:12px;font-weight:700}
.hint{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:rgba(10,14,32,.78);border:1px solid rgba(255,255,255,.15);padding:7px 14px;border-radius:999px;font-size:12px;color:#c2d2f2;pointer-events:none;text-align:center}
</style></head><body>
<canvas id="c"></canvas>
<div class="bar">
  <div class="pill">BODIES <b id="cnt">0</b></div>
  <button id="presetBtn">Binary Stars</button>
  <button id="slowBtn">Time: 1x</button>
  <button id="rstBtn">Reset Solar System</button>
</div>
<div class="hint">Click and Drag Anywhere to Slingshot New Planets & Comets into Orbit · Larger Drag = Faster Velocity</div>
<script>
const C = document.getElementById('c'), ctx = C.getContext('2d');
let W = 0, H = 0, DPR = Math.min(2, devicePixelRatio || 1);
function resize(){ W = innerWidth; H = innerHeight; C.width = W * DPR; C.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); }
resize(); addEventListener('resize', resize);

const G = 460;
let bodies = [], speedMul = 1, drag = null, mode = 0;
const stars = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.4 + 0.3 }));

function seedSolar() {
  bodies = [
    { x: W * 0.5, y: H * 0.5, vx: 0, vy: 0, m: 320, r: 22, col: '#ffd27a', star: true, trail: [] },
    { x: W * 0.5 + 115, y: H * 0.5, vx: 0, vy: Math.sqrt(G * 320 / 115), m: 4, r: 6, col: '#69e7ff', trail: [] },
    { x: W * 0.5 - 190, y: H * 0.5, vx: 0, vy: -Math.sqrt(G * 320 / 190), m: 9, r: 9, col: '#ff8a65', trail: [] },
    { x: W * 0.5, y: H * 0.5 - 275, vx: Math.sqrt(G * 320 / 275), vy: 0, m: 14, r: 11, col: '#b58cff', trail: [] },
  ];
}
function seedBinary() {
  const d = 88, v = Math.sqrt(G * 200 / (4 * d));
  bodies = [
    { x: W * 0.5 - d, y: H * 0.5, vx: 0, vy: v, m: 200, r: 17, col: '#ffd27a', star: true, trail: [] },
    { x: W * 0.5 + d, y: H * 0.5, vx: 0, vy: -v, m: 200, r: 17, col: '#7ce8ff', star: true, trail: [] },
    { x: W * 0.5, y: H * 0.5 - 250, vx: Math.sqrt(G * 400 / 250), vy: 0, m: 6, r: 8, col: '#ff7eb6', trail: [] },
  ];
}
seedSolar();

document.getElementById('rstBtn').onclick = () => { mode = 0; seedSolar(); };
document.getElementById('presetBtn').onclick = function() {
  mode = 1 - mode;
  if (mode) { seedBinary(); this.textContent = 'Single Star'; }
  else { seedSolar(); this.textContent = 'Binary Stars'; }
};
document.getElementById('slowBtn').onclick = function() {
  speedMul = speedMul === 1 ? 0.35 : speedMul === 0.35 ? 2 : 1;
  this.textContent = 'Time: ' + speedMul + 'x';
};

C.addEventListener('pointerdown', e => { drag = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY }; });
addEventListener('pointermove', e => { if (drag) { drag.x1 = e.clientX; drag.y1 = e.clientY; } });
addEventListener('pointerup', () => {
  if (!drag) return;
  const vx = (drag.x0 - drag.x1) * 0.32, vy = (drag.y0 - drag.y1) * 0.32;
  const palette = ['#68f3ff', '#ffd17a', '#ff85a2', '#7dffb3', '#b89cff', '#ffaa64'];
  bodies.push({
    x: drag.x0, y: drag.y0, vx, vy,
    m: 3 + Math.random() * 10, r: 5 + Math.random() * 5,
    col: palette[bodies.length % palette.length], trail: []
  });
  drag = null;
});

function stepPhysics(dt) {
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy + 65;
      const d = Math.sqrt(d2);
      const f = (G * a.m * b.m) / d2;
      const fx = f * dx / d, fy = f * dy / d;
      a.vx += (fx / a.m) * dt; a.vy += (fy / a.m) * dt;
      b.vx -= (fx / b.m) * dt; b.vy -= (fy / b.m) * dt;
    }
  }
  for (let i = bodies.length - 1; i >= 0; i--) {
    const b = bodies[i];
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.trail.push([b.x, b.y]);
    if (b.trail.length > 75) b.trail.shift();
    // Merge on direct collision
    for (let j = i - 1; j >= 0; j--) {
      const o = bodies[j];
      if (Math.hypot(b.x - o.x, b.y - o.y) < (b.r + o.r) * 0.78) {
        const big = b.m >= o.m ? b : o, small = b.m >= o.m ? o : b;
        const tot = big.m + small.m;
        big.vx = (big.vx * big.m + small.vx * small.m) / tot;
        big.vy = (big.vy * big.m + small.vy * small.m) / tot;
        big.m = tot; big.r = Math.min(34, Math.cbrt(big.r ** 3 + small.r ** 3));
        bodies.splice(bodies.indexOf(small), 1);
        break;
      }
    }
  }
}

function loop() {
  requestAnimationFrame(loop);
  stepPhysics(0.016 * speedMul);
  stepPhysics(0.016 * speedMul);

  ctx.fillStyle = '#050715'; ctx.fillRect(0, 0, W, H);
  for (const s of stars) {
    ctx.fillStyle = 'rgba(220,235,255,0.45)';
    ctx.fillRect(s.x * W, s.y * H, s.r, s.r);
  }

  for (const b of bodies) {
    if (b.trail.length > 1) {
      ctx.beginPath(); ctx.moveTo(b.trail[0][0], b.trail[0][1]);
      for (let i = 1; i < b.trail.length; i++) ctx.lineTo(b.trail[i][0], b.trail[i][1]);
      ctx.strokeStyle = b.col; ctx.globalAlpha = 0.35; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (b.star) {
      const g = ctx.createRadialGradient(b.x, b.y, b.r * 0.2, b.x, b.y, b.r * 3.4);
      g.addColorStop(0, b.col); g.addColorStop(1, 'rgba(255,200,90,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 3.4, 0, 6.28); ctx.fill();
    }
    ctx.fillStyle = b.col;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.28); ctx.fill();
  }

  if (drag) {
    ctx.strokeStyle = '#ffd17a'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(drag.x0, drag.y0); ctx.lineTo(drag.x0 + (drag.x0 - drag.x1), drag.y0 + (drag.y0 - drag.y1)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(drag.x0, drag.y0, 6, 0, 6.28); ctx.fill();
  }
  document.getElementById('cnt').textContent = bodies.length;
}
requestAnimationFrame(loop);
</script></body></html>""",

    "sky-pinball": r"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Clockwork Sky Pinball</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#081414;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#f7eed6;user-select:none}
canvas{display:block;width:100%;height:100%}
.hud{position:fixed;top:14px;left:14px;display:flex;gap:10px;z-index:2;pointer-events:none}
.pill{background:rgba(10,24,22,.8);border:1px solid rgba(242,198,109,.45);padding:7px 13px;border-radius:999px;font-size:13px;font-weight:800}
.pill b{color:#ffd275}
.hint{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:rgba(9,20,18,.82);border:1px solid rgba(242,198,109,.3);padding:7px 14px;border-radius:999px;font-size:12px;color:#d6e5dc;pointer-events:none;text-align:center}
.btn{position:fixed;top:14px;right:14px;background:rgba(242,198,109,.18);color:#ffd275;border:1px solid rgba(242,198,109,.55);padding:7px 13px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer;z-index:3}
</style></head><body>
<canvas id="c"></canvas>
<div class="hud">
  <div class="pill">SCORE <b id="sc">0</b></div>
  <div class="pill">BEST <b id="hi">0</b></div>
</div>
<button class="btn" id="multiBtn">+ Launch Ball</button>
<div class="hint">Left / Right Arrows (or A / D, or Tap Left / Right Side of Screen) for Brass Flippers · Space for Multiball</div>
<script>
const C = document.getElementById('c'), ctx = C.getContext('2d');
let W = 0, H = 0, DPR = Math.min(2, devicePixelRatio || 1);
const TW = 440, TH = 680;
let scx = 1, ox = 0, oy = 0;
function resize(){
  W = innerWidth; H = innerHeight; C.width = W * DPR; C.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  scx = Math.min((W - 30) / TW, (H - 80) / TH);
  ox = (W - TW * scx) * 0.5; oy = (H - TH * scx) * 0.5;
}
resize(); addEventListener('resize', resize);

let score = 0, best = 0, leftDown = false, rightDown = false;
let lAng = 0.42, rAng = Math.PI - 0.42;
const bumpers = [
  { x: 145, y: 185, r: 28, glow: 0, pts: 150, col: '#ff5277' },
  { x: 295, y: 185, r: 28, glow: 0, pts: 150, col: '#ff5277' },
  { x: 220, y: 265, r: 32, glow: 0, pts: 250, col: '#3ef2c6' },
  { x: 120, y: 345, r: 22, glow: 0, pts: 100, col: '#ffd275' },
  { x: 320, y: 345, r: 22, glow: 0, pts: 100, col: '#ffd275' },
];
const walls = [
  [35, 480, 130, 565], [405, 480, 310, 565],
  [35, 110, 35, 480], [405, 110, 405, 480],
  [35, 110, 120, 35], [120, 35, 320, 35], [320, 35, 405, 110]
];
const balls = [];
function spawnBall() {
  if (balls.length >= 5) return;
  balls.push({ x: 365, y: 125, vx: -5 - Math.random() * 4, vy: -3 - Math.random() * 4, r: 11, trail: [] });
}
spawnBall();
document.getElementById('multiBtn').onclick = spawnBall;

addEventListener('keydown', e => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') leftDown = true;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') rightDown = true;
  if (e.code === 'Space') spawnBall();
});
addEventListener('keyup', e => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') leftDown = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') rightDown = false;
});
C.addEventListener('pointerdown', e => { if (e.clientX < W * 0.5) leftDown = true; else rightDown = true; });
addEventListener('pointerup', () => { leftDown = false; rightDown = false; });

function collideSeg(b, x1, y1, x2, y2, boost = 0) {
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
  let u = ((b.x - x1) * dx + (b.y - y1) * dy) / len2;
  u = Math.max(0, Math.min(1, u));
  const cx = x1 + u * dx, cy = y1 + u * dy;
  const dist = Math.hypot(b.x - cx, b.y - cy);
  if (dist < b.r + 4 && dist > 0.001) {
    const nx = (b.x - cx) / dist, ny = (b.y - cy) / dist;
    b.x = cx + nx * (b.r + 4.2); b.y = cy + ny * (b.r + 4.2);
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= 1.82 * vn * nx; b.vy -= 1.82 * vn * ny;
    }
    if (boost > 0) { b.vy -= boost; b.vx += nx * boost * 0.35; }
  }
}

function step() {
  const prevL = lAng, prevR = rAng;
  lAng += ((leftDown ? -0.55 : 0.42) - lAng) * 0.38;
  rAng += ((rightDown ? Math.PI + 0.55 : Math.PI - 0.42) - rAng) * 0.38;
  const lVel = Math.max(0, prevL - lAng) * 28, rVel = Math.max(0, rAng - prevR) * 28;
  const lx1 = 130, ly1 = 565, lx2 = lx1 + Math.cos(lAng) * 76, ly2 = ly1 + Math.sin(lAng) * 76;
  const rx1 = 310, ry1 = 565, rx2 = rx1 + Math.cos(rAng) * 76, ry2 = ry1 + Math.sin(rAng) * 76;

  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    b.vy += 0.27; b.x += b.vx; b.y += b.vy;
    b.vx *= 0.998; b.vy *= 0.998;
    for (const w of walls) collideSeg(b, w[0], w[1], w[2], w[3]);
    collideSeg(b, lx1, ly1, lx2, ly2, lVel);
    collideSeg(b, rx1, ry1, rx2, ry2, rVel);
    for (const m of bumpers) {
      const dx = b.x - m.x, dy = b.y - m.y, d = Math.hypot(dx, dy);
      if (d < b.r + m.r && d > 0.001) {
        const nx = dx / d, ny = dy / d;
        b.x = m.x + nx * (b.r + m.r + 1); b.y = m.y + ny * (b.r + m.r + 1);
        b.vx = nx * 11.5; b.vy = ny * 11.5;
        m.glow = 1; score += m.pts; best = Math.max(best, score);
      }
    }
    b.trail.push([b.x, b.y]); if (b.trail.length > 14) b.trail.shift();
    if (b.y > TH + 30) {
      balls.splice(i, 1);
      if (balls.length === 0) { score = 0; spawnBall(); }
    }
  }
  for (const m of bumpers) m.glow = Math.max(0, m.glow - 0.06);
}

function loop() {
  requestAnimationFrame(loop);
  step(); step();

  ctx.fillStyle = '#071414'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.translate(ox, oy); ctx.scale(scx, scx);

  // Brass & emerald cabinet board
  const bg = ctx.createLinearGradient(0, 0, 0, TH);
  bg.addColorStop(0, '#0f2b29'); bg.addColorStop(1, '#081718');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.moveTo(35, 110); ctx.lineTo(120, 35); ctx.lineTo(320, 35); ctx.lineTo(405, 110); ctx.lineTo(405, 480); ctx.lineTo(310, 565); ctx.lineTo(310, 650); ctx.lineTo(130, 650); ctx.lineTo(130, 565); ctx.lineTo(35, 480); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#d9ae59'; ctx.lineWidth = 5; ctx.stroke();

  // Bumpers
  for (const m of bumpers) {
    if (m.glow > 0) {
      ctx.fillStyle = m.col; ctx.globalAlpha = m.glow * 0.45;
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r + 14 * m.glow, 0, 6.28); ctx.fill(); ctx.globalAlpha = 1;
    }
    ctx.fillStyle = m.col; ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, 6.28); ctx.fill();
    ctx.strokeStyle = '#ffd275'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '700 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText(m.pts, m.x, m.y + 4);
  }

  // Flippers
  const lx1 = 130, ly1 = 565, lx2 = lx1 + Math.cos(lAng) * 76, ly2 = ly1 + Math.sin(lAng) * 76;
  const rx1 = 310, ry1 = 565, rx2 = rx1 + Math.cos(rAng) * 76, ry2 = ry1 + Math.sin(rAng) * 76;
  ctx.strokeStyle = '#f2c66d'; ctx.lineWidth = 14; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(lx1, ly1); ctx.lineTo(lx2, ly2); ctx.moveTo(rx1, ry1); ctx.lineTo(rx2, ry2); ctx.stroke();

  // Balls
  for (const b of balls) {
    ctx.strokeStyle = 'rgba(255,220,130,0.45)'; ctx.lineWidth = 5;
    ctx.beginPath();
    b.trail.forEach((pt, i) => i ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1]));
    ctx.stroke();
    const bg2 = ctx.createRadialGradient(b.x - 3, b.y - 3, 2, b.x, b.y, b.r);
    bg2.addColorStop(0, '#ffffff'); bg2.addColorStop(1, '#98b4c9');
    ctx.fillStyle = bg2; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.28); ctx.fill();
  }
  ctx.restore();
  document.getElementById('sc').textContent = score;
  document.getElementById('hi').textContent = best;
}
requestAnimationFrame(loop);
</script></body></html>""",
}

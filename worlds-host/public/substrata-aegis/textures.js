import * as THREE from "three";

function createPrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash2d(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

function valueNoise2d(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fbm2d(x, y, seed, octaves = 4) {
  let total = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    total += valueNoise2d(x * freq, y * freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return total / norm;
}

function makeCanvas(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function toTexture(canvas, { srgb = false, repeatX = 1, repeatY = 1, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Layered alpine geological strata for the floating cutaway rock block:
 * topsoil/granite near top, copper-veined slate mid, dark basalt + magma seams near bottom.
 */
export function createRockStrataTextures() {
  const w = 512;
  const h = 512;
  const albedoCanvas = makeCanvas(w, h);
  const bumpCanvas = makeCanvas(w, h);
  const roughCanvas = makeCanvas(w, h);
  const emissiveCanvas = makeCanvas(w, h);

  const aCtx = albedoCanvas.getContext("2d");
  const bCtx = bumpCanvas.getContext("2d");
  const rCtx = roughCanvas.getContext("2d");
  const eCtx = emissiveCanvas.getContext("2d");

  const aImg = aCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);
  const eImg = eCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / h; // 0 = top, 1 = bottom
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const warp = (fbm2d(u * 6, v * 6, 11, 3) - 0.5) * 0.12;
      const strataV = v + warp;
      const band = fbm2d(u * 4, strataV * 24, 23, 4);
      const grain = fbm2d(u * 26, v * 26, 41, 3);
      const crack = Math.abs(fbm2d(u * 14, v * 14, 73, 3) - 0.5);

      let r = 68;
      let g = 74;
      let b = 82;
      let rough = 0.88;
      let er = 0;
      let eg = 0;
      let eb = 0;

      if (strataV < 0.14) {
        // Alpine topsoil and cold weathered granite
        const t = strataV / 0.14;
        r = lerp(92, 76, t);
        g = lerp(88, 79, t);
        b = lerp(84, 86, t);
      } else if (strataV < 0.48) {
        // Layered alpine granite
        r = 68 + band * 28;
        g = 73 + band * 26;
        b = 82 + band * 24;
      } else if (strataV < 0.78) {
        // Copper-veined deep shale
        r = 52 + band * 26;
        g = 56 + band * 22;
        b = 64 + band * 24;
        const copperVein = fbm2d(u * 18, v * 12, 99, 3);
        if (copperVein > 0.68 && crack < 0.09) {
          r = lerp(r, 152, 0.75);
          g = lerp(g, 92, 0.75);
          b = lerp(b, 56, 0.75);
          rough = 0.52;
        }
      } else {
        // Deep geothermal basalt with glowing magma fissures
        const depthT = (strataV - 0.78) / 0.22;
        r = lerp(42, 26, depthT) + band * 16;
        g = lerp(44, 27, depthT) + band * 14;
        b = lerp(50, 32, depthT) + band * 16;
        if (crack < 0.042 && depthT > 0.25) {
          const glow = Math.pow(1 - crack / 0.042, 1.5) * depthT;
          er = 255 * glow;
          eg = 105 * glow;
          eb = 22 * glow;
          r = lerp(r, 235, glow * 0.7);
          g = lerp(g, 95, glow * 0.7);
          b = lerp(b, 20, glow * 0.7);
        }
      }

      const shade = 0.78 + grain * 0.42 - (crack < 0.03 ? 0.24 : 0);
      const idx = (y * w + x) * 4;
      aImg.data[idx] = clampByte(r * shade);
      aImg.data[idx + 1] = clampByte(g * shade);
      aImg.data[idx + 2] = clampByte(b * shade);
      aImg.data[idx + 3] = 255;

      const bumpVal = clampByte((band * 0.5 + grain * 0.5 - (crack < 0.035 ? 0.35 : 0)) * 255);
      bImg.data[idx] = bumpVal;
      bImg.data[idx + 1] = bumpVal;
      bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;

      const rVal = clampByte((rough - grain * 0.12) * 255);
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;

      eImg.data[idx] = clampByte(er);
      eImg.data[idx + 1] = clampByte(eg);
      eImg.data[idx + 2] = clampByte(eb);
      eImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);

  return {
    map: toTexture(albedoCanvas, { srgb: true }),
    bumpMap: toTexture(bumpCanvas),
    roughnessMap: toTexture(roughCanvas),
    emissiveMap: toTexture(emissiveCanvas, { srgb: true })
  };
}

/**
 * Chiseled unexcavated bedrock face with subtle metallic mineral veins.
 */
export function createUnexcavatedRockTextures(deep = false) {
  const w = 256;
  const h = 256;
  const albedoCanvas = makeCanvas(w, h);
  const bumpCanvas = makeCanvas(w, h);
  const emissiveCanvas = makeCanvas(w, h);

  const aCtx = albedoCanvas.getContext("2d");
  const bCtx = bumpCanvas.getContext("2d");
  const eCtx = emissiveCanvas.getContext("2d");

  const aImg = aCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const eImg = eCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const n1 = fbm2d(u * 8, v * 8, deep ? 211 : 107, 4);
      const n2 = fbm2d(u * 20, v * 20, deep ? 223 : 131, 3);
      const ridge = 1 - Math.abs(fbm2d(u * 10, v * 10, deep ? 241 : 151, 3) - 0.5) * 2;
      const vein = ridge > 0.91 ? (ridge - 0.91) / 0.09 : 0;

      let r = (deep ? 44 : 58) + n1 * 34 + n2 * 14;
      let g = (deep ? 45 : 62) + n1 * 32 + n2 * 12;
      let b = (deep ? 52 : 70) + n1 * 34 + n2 * 12;
      let er = 0;
      let eg = 0;
      let eb = 0;

      if (vein > 0) {
        if (deep) {
          r = lerp(r, 235, vein * 0.85);
          g = lerp(g, 130, vein * 0.85);
          b = lerp(b, 48, vein * 0.85);
          er = 230 * vein;
          eg = 105 * vein;
          eb = 28 * vein;
        } else {
          r = lerp(r, 172, vein * 0.75);
          g = lerp(g, 128, vein * 0.75);
          b = lerp(b, 86, vein * 0.75);
          er = 85 * vein;
          eg = 58 * vein;
          eb = 26 * vein;
        }
      }

      const idx = (y * w + x) * 4;
      aImg.data[idx] = clampByte(r);
      aImg.data[idx + 1] = clampByte(g);
      aImg.data[idx + 2] = clampByte(b);
      aImg.data[idx + 3] = 255;

      const bVal = clampByte((n1 * 0.55 + n2 * 0.35 + ridge * 0.1) * 255);
      bImg.data[idx] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      eImg.data[idx] = clampByte(er);
      eImg.data[idx + 1] = clampByte(eg);
      eImg.data[idx + 2] = clampByte(eb);
      eImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);

  return {
    map: toTexture(albedoCanvas, { srgb: true }),
    bumpMap: toTexture(bumpCanvas),
    emissiveMap: toTexture(emissiveCanvas, { srgb: true })
  };
}

/**
 * Alpine snow and granite micro-detail for the mountain peak (blended with vertex colors).
 */
export function createSnowRockTextures() {
  const w = 256;
  const h = 256;
  const bumpCanvas = makeCanvas(w, h);
  const roughCanvas = makeCanvas(w, h);
  const bCtx = bumpCanvas.getContext("2d");
  const rCtx = roughCanvas.getContext("2d");
  const bImg = bCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const n = fbm2d(u * 14, v * 14, 307, 4);
      const sparkle = hash2d(x, y, 313) > 0.985 ? 1 : 0;
      const idx = (y * w + x) * 4;
      const bv = clampByte(n * 255);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      const rv = clampByte((0.72 + n * 0.22 - sparkle * 0.45) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    bumpMap: toTexture(bumpCanvas, { repeatX: 3, repeatY: 3 }),
    roughnessMap: toTexture(roughCanvas, { repeatX: 3, repeatY: 3 })
  };
}

/**
 * Board-formed reinforced sanctuary concrete for bunker walls and slabs.
 */
export function createConcreteTextures() {
  const w = 256;
  const h = 256;
  const albedoCanvas = makeCanvas(w, h);
  const bumpCanvas = makeCanvas(w, h);
  const roughCanvas = makeCanvas(w, h);

  const aCtx = albedoCanvas.getContext("2d");
  const bCtx = bumpCanvas.getContext("2d");
  const rCtx = roughCanvas.getContext("2d");

  const aImg = aCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const n = fbm2d(u * 12, v * 12, 401, 4);
      const fine = fbm2d(u * 40, v * 40, 419, 2);
      const grime = v > 0.78 ? (v - 0.78) / 0.22 : 0;
      const base = 112 + (n - 0.5) * 28 + (fine - 0.5) * 14 - grime * 28;
      const idx = (y * w + x) * 4;
      aImg.data[idx] = clampByte(base * 0.96);
      aImg.data[idx + 1] = clampByte(base * 0.99);
      aImg.data[idx + 2] = clampByte(base * 1.05);
      aImg.data[idx + 3] = 255;

      const bv = clampByte((0.5 + (n - 0.5) * 0.4 + (fine - 0.5) * 0.3) * 255);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      const rv = clampByte((0.82 + (fine - 0.5) * 0.18 + grime * 0.1) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Formwork panel seams and recessed tie-rod bolt holes
  const drawSeams = (ctx, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (let i = 1; i < 4; i++) {
      const yy = (i * h) / 4;
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.lineTo(w, yy);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.stroke();

    ctx.fillStyle = color;
    for (let r = 0; r < 4; r++) {
      const cy = r * (h / 4) + h / 8;
      for (const cx of [w * 0.12, w * 0.38, w * 0.62, w * 0.88]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  drawSeams(aCtx, "rgba(25, 30, 38, 0.42)", 1.5);
  drawSeams(bCtx, "rgba(20, 20, 20, 0.7)", 2);

  return {
    map: toTexture(albedoCanvas, { srgb: true }),
    bumpMap: toTexture(bumpCanvas),
    roughnessMap: toTexture(roughCanvas)
  };
}

/**
 * Brushed industrial ribbed steel deck flooring with subtle wear.
 */
export function createMetalFloorTextures() {
  const w = 256;
  const h = 256;
  const albedoCanvas = makeCanvas(w, h);
  const bumpCanvas = makeCanvas(w, h);
  const roughCanvas = makeCanvas(w, h);

  const aCtx = albedoCanvas.getContext("2d");
  const bCtx = bumpCanvas.getContext("2d");
  const rCtx = roughCanvas.getContext("2d");

  aCtx.fillStyle = "#3a424d";
  aCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = "#686868";
  bCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = "#989898";
  rCtx.fillRect(0, 0, w, h);

  const rand = createPrng(517);
  for (let i = 0; i < 650; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 8 + rand() * 34;
    aCtx.fillStyle = rand() > 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.05)";
    aCtx.fillRect(x, y, len, 1.5);
  }

  // Tile grid + subtle diamond-plate treads
  aCtx.strokeStyle = "rgba(15, 20, 26, 0.65)";
  aCtx.lineWidth = 2;
  bCtx.strokeStyle = "#222222";
  bCtx.lineWidth = 2.5;
  for (let i = 0; i <= 4; i++) {
    const p = (i * w) / 4;
    aCtx.beginPath();
    aCtx.moveTo(p, 0);
    aCtx.lineTo(p, h);
    aCtx.moveTo(0, p);
    aCtx.lineTo(w, p);
    aCtx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(p, 0);
    bCtx.lineTo(p, h);
    bCtx.moveTo(0, p);
    bCtx.lineTo(w, p);
    bCtx.stroke();
  }

  bCtx.fillStyle = "#cccccc";
  rCtx.fillStyle = "#646464";
  for (let gy = 8; gy < h; gy += 16) {
    for (let gx = 8; gx < w; gx += 16) {
      bCtx.save();
      bCtx.translate(gx, gy);
      bCtx.rotate(((gx + gy) / 16) % 2 === 0 ? Math.PI / 4 : -Math.PI / 4);
      bCtx.fillRect(-3.5, -1.1, 7, 2.2);
      bCtx.restore();

      rCtx.save();
      rCtx.translate(gx, gy);
      rCtx.rotate(((gx + gy) / 16) % 2 === 0 ? Math.PI / 4 : -Math.PI / 4);
      rCtx.fillRect(-3.5, -1.1, 7, 2.2);
      rCtx.restore();
    }
  }

  return {
    map: toTexture(albedoCanvas, { srgb: true, repeatX: 2, repeatY: 2 }),
    bumpMap: toTexture(bumpCanvas, { repeatX: 2, repeatY: 2 }),
    roughnessMap: toTexture(roughCanvas, { repeatX: 2, repeatY: 2 })
  };
}

/**
 * Industrial amber/charcoal diagonal hazard stripe texture.
 */
export function createHazardStripeTexture() {
  const w = 128;
  const h = 128;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#d99824";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#1c2026";
  const step = 32;
  for (let i = -h; i < w + h; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + step * 0.48, 0);
    ctx.lineTo(i + step * 0.48 - h, h);
    ctx.lineTo(i - h, h);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle grime overlay
  const rand = createPrng(601);
  for (let i = 0; i < 180; i++) {
    ctx.fillStyle = "rgba(0,0,0,0.08)";
    ctx.fillRect(rand() * w, rand() * h, 4, 2);
  }

  return toTexture(canvas, { srgb: true, repeatX: 3, repeatY: 1 });
}

/**
 * Glowing telemetry screen canvas texture for Observatory / Foundry / Airlock panels.
 */
export function createScreenTexture(accentHex = "#38d9ff") {
  const w = 256;
  const h = 128;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#08121c";
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  for (let x = 16; x < w; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 16; y < h; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Waveform plot
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let x = 12; x < w - 12; x += 4) {
    const t = (x - 12) / (w - 24);
    const y = h * 0.45 + Math.sin(t * Math.PI * 6) * 18 + Math.cos(t * Math.PI * 13) * 8;
    if (x === 12) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Status bar indicators
  ctx.fillStyle = accentHex;
  for (let i = 0; i < 6; i++) {
    const barW = 14 + ((i * 19) % 28);
    ctx.fillRect(14 + i * 38, h - 24, barW, 8);
  }

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  return toTexture(canvas, { srgb: true });
}

/**
 * Soft dark radial studio shadow beneath the floating mountain cutaway block.
 */
export function createStudioShadowTexture() {
  const size = 256;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext("2d");
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, "rgba(0, 0, 0, 0.78)");
  grad.addColorStop(0.55, "rgba(0, 0, 0, 0.36)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft glowing particle sprite for snow, embers, spores, and sparks.
 */
export function createSoftParticleTexture() {
  const size = 64;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext("2d");
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255, 255, 255, 1.0)");
  grad.addColorStop(0.4, "rgba(255, 255, 255, 0.65)");
  grad.addColorStop(1, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Feathered aurora curtain texture fading smoothly to 0 alpha on all 4 edges.
 */
export function createAuroraCurtainTexture() {
  const w = 256;
  const h = 128;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    // Smooth vertical fade: 0 at top and bottom, brightest around lower-middle
    const vFade = Math.sin(v * Math.PI) * Math.pow(Math.sin(v * Math.PI), 0.7);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      // Smooth horizontal fade: 0 at left and right edges
      const hFade = Math.pow(Math.sin(u * Math.PI), 1.6);
      const streak = 0.55 + 0.45 * Math.sin(u * Math.PI * 9 + fbm2d(u * 4, v * 2, 701, 2) * 3.5);
      const alpha = Math.max(0, Math.min(1, vFade * hFade * streak));

      // Subtle emerald-to-cyan-to-violet vertical color shift
      const r = lerp(55, 110, 1 - v);
      const g = lerp(245, 190, 1 - v);
      const b = lerp(195, 255, 1 - v);

      const idx = (y * w + x) * 4;
      img.data[idx] = clampByte(r);
      img.data[idx + 1] = clampByte(g);
      img.data[idx + 2] = clampByte(b);
      img.data[idx + 3] = clampByte(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates and caches the full procedural PBR texture pack for Substrata: Mount Aegis.
 */
export function createTexturePack() {
  return {
    rockStrata: createRockStrataTextures(),
    unexcavatedRock: createUnexcavatedRockTextures(false),
    deepRock: createUnexcavatedRockTextures(true),
    snowRock: createSnowRockTextures(),
    concrete: createConcreteTextures(),
    metalFloor: createMetalFloorTextures(),
    hazardStripe: createHazardStripeTexture(),
    screenCyan: createScreenTexture("#38d9ff"),
    screenAmber: createScreenTexture("#ffaa33"),
    screenEmerald: createScreenTexture("#34e89e"),
    studioShadow: createStudioShadowTexture(),
    softParticle: createSoftParticleTexture(),
    auroraCurtain: createAuroraCurtainTexture()
  };
}

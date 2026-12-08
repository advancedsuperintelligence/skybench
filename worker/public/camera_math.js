// Pure camera math helpers shared by skyplaza.js and unit tests.

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

// Pixel-true look: dragging across the full canvas width turns one horizontal FOV.
export function radiansPerPixel(vFovDeg, aspect, canvasWidth) {
  const vFov = (vFovDeg * Math.PI) / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.2, aspect));
  return hFov / Math.max(1, canvasWidth);
}

// Frame-rate independent exponential damping.
export function expDamp(current, target, lambda, dt) {
  const a = 1 - Math.exp(-lambda * Math.max(0, dt));
  return current + (target - current) * a;
}

// Exponentially decaying pointer-release inertia.
export function stepInertia(vel, dt, decay = 6, stopThreshold = 0.02) {
  if (Math.abs(vel) < stopThreshold) return { delta: 0, nextVel: 0 };
  const nextVel = vel * Math.exp(-decay * Math.max(0, dt));
  const avgVel = (vel + nextVel) * 0.5;
  return {
    delta: avgVel * Math.max(0, dt),
    nextVel: Math.abs(nextVel) < stopThreshold ? 0 : nextVel,
  };
}

export function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function computeTurnDuration(angleRad) {
  const degPerSec = 120;
  const radPerSec = (degPerSec * Math.PI) / 180;
  return Math.max(0.6, Math.abs(angleRad) / radPerSec);
}

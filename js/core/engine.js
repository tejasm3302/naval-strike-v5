// FILE: js/core/engine.js

import { CONFIG } from './config.js';

// ─── Engine State ─────────────────────────────────────────────────────────────
const state = {
  canvas:      null,
  hudCanvas:   null,
  ctx:         null,
  hudCtx:      null,
  width:       0,
  height:      0,
  running:     false,
  paused:      false,
  lastTime:    0,
  deltaTime:   0,          // seconds, capped
  frameCount:  0,
  fps:         0,
  fpsAccum:    0,
  fpsFrames:   0,
  timeScale:   1.0,        // for slow-motion (Agni-5 aftermath)
  targetTimeScale: 1.0,
  timeScaleLerp: 0.08,
  updateFn:    null,
  renderFn:    null,
  resizeListeners: [],
};

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Initialize canvases and start the loop.
 * @param {Function} updateCallback  - called with (deltaTime, frameCount)
 * @param {Function} renderCallback  - called with (ctx, hudCtx, width, height)
 */
export function initEngine(updateCallback, renderCallback) {
  state.canvas    = document.getElementById('game-canvas');
  state.hudCanvas = document.getElementById('hud-canvas');
  state.ctx       = state.canvas.getContext('2d');
  state.hudCtx    = state.hudCanvas.getContext('2d');
  state.updateFn  = updateCallback;
  state.renderFn  = renderCallback;

  // Disable image smoothing for sharp pixel rendering where needed
  state.ctx.imageSmoothingEnabled    = false;
  state.hudCtx.imageSmoothingEnabled = false;

  // Resize + listen
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));

  // Prevent context menu on canvas
  state.canvas.addEventListener('contextmenu', e => e.preventDefault());
  state.hudCanvas.addEventListener('contextmenu', e => e.preventDefault());

  state.running = true;
  state.lastTime = performance.now();
  requestAnimationFrame(loop);
}

/** Returns the game canvas 2D context */
export function getCtx() { return state.ctx; }

/** Returns the HUD canvas 2D context */
export function getHudCtx() { return state.hudCtx; }

/** Current viewport dimensions */
export function getViewport() {
  return { width: state.width, height: state.height };
}

/** Raw frame count (60fps-based) */
export function getFrameCount() { return state.frameCount; }

/** Delta time in seconds (capped at 0.05 to prevent huge jumps) */
export function getDeltaTime() { return state.deltaTime; }

/** Current measured FPS */
export function getFPS() { return state.fps; }

/** Current time scale (1.0 = normal, 0.3 = slow-mo) */
export function getTimeScale() { return state.timeScale; }

/**
 * Set a target time scale. Engine smoothly lerps to it.
 * @param {number} scale - e.g. 0.3 for slow-mo, 1.0 for normal
 */
export function setTimeScale(scale) {
  state.targetTimeScale = scale;
}

/** Pause / resume game loop */
export function setPaused(paused) {
  state.paused = paused;
  if (!paused) {
    // Reset lastTime so we don't get a huge deltaTime spike on resume
    state.lastTime = performance.now();
  }
}

export function isPaused() { return state.paused; }

/** Register a callback for viewport resize events */
export function onResize(fn) {
  state.resizeListeners.push(fn);
}

// ─── Internal ─────────────────────────────────────────────────────────────────

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const W = window.innerWidth;
  const H = window.innerHeight;

  // Set CSS size
  state.canvas.style.width    = W + 'px';
  state.canvas.style.height   = H + 'px';
  state.hudCanvas.style.width  = W + 'px';
  state.hudCanvas.style.height = H + 'px';

  // Set actual pixel size (DPR-aware)
  state.canvas.width    = Math.floor(W * dpr);
  state.canvas.height   = Math.floor(H * dpr);
  state.hudCanvas.width  = Math.floor(W * dpr);
  state.hudCanvas.height = Math.floor(H * dpr);

  // Scale contexts so all drawing uses CSS pixel units
  state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  state.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  state.width  = W;
  state.height = H;

  // Restore image smoothing after context reset
  state.ctx.imageSmoothingEnabled    = false;
  state.hudCtx.imageSmoothingEnabled = false;

  // Notify listeners
  for (const fn of state.resizeListeners) fn(W, H);
}

function loop(timestamp) {
  if (!state.running) return;

  requestAnimationFrame(loop);

  // ── Delta time ──────────────────────────────────────────────────────────────
  const rawDt = (timestamp - state.lastTime) / 1000;
  state.lastTime = timestamp;

  // Cap delta to prevent spiral of death (e.g. tab was backgrounded)
  const cappedDt = Math.min(rawDt, 0.05);

  // ── FPS counter ─────────────────────────────────────────────────────────────
  state.fpsAccum  += rawDt;
  state.fpsFrames += 1;
  if (state.fpsAccum >= 0.5) {
    state.fps      = Math.round(state.fpsFrames / state.fpsAccum);
    state.fpsAccum = 0;
    state.fpsFrames = 0;
  }

  // ── Time scale lerp ─────────────────────────────────────────────────────────
  state.timeScale += (state.targetTimeScale - state.timeScale) * state.timeScaleLerp;
  if (Math.abs(state.timeScale - state.targetTimeScale) < 0.001) {
    state.timeScale = state.targetTimeScale;
  }

  // ── Apply time scale to delta ───────────────────────────────────────────────
  state.deltaTime = cappedDt * state.timeScale;
  state.frameCount++;

  // ── Update (skip if paused) ─────────────────────────────────────────────────
  if (!state.paused) {
    if (state.updateFn) {
      state.updateFn(state.deltaTime, state.frameCount);
    }
  }

  // ── Clear canvases ──────────────────────────────────────────────────────────
  const ctx    = state.ctx;
  const hudCtx = state.hudCtx;
  const W      = state.width;
  const H      = state.height;

  ctx.clearRect(0, 0, W, H);
  hudCtx.clearRect(0, 0, W, H);

  // ── Render (always — so pause overlay can be drawn) ─────────────────────────
  if (state.renderFn) {
    state.renderFn(ctx, hudCtx, W, H);
  }

  // ── Debug FPS overlay ───────────────────────────────────────────────────────
  if (CONFIG.DEBUG.SHOW_FPS) {
    hudCtx.save();
    hudCtx.font = '11px "Courier New"';
    hudCtx.fillStyle = 'rgba(0,255,136,0.7)';
    hudCtx.textAlign = 'right';
    hudCtx.fillText(`${state.fps} FPS`, W - 8, 16);
    if (state.timeScale !== 1.0) {
      hudCtx.fillStyle = 'rgba(255,170,0,0.8)';
      hudCtx.fillText(`×${state.timeScale.toFixed(2)}`, W - 8, 30);
    }
    hudCtx.restore();
  }
}

// ─── Utility: clear rect helper ───────────────────────────────────────────────
/**
 * Fill entire canvas with a solid color (useful for base ocean layer).
 */
export function fillCanvas(ctx, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, state.width, state.height);
  ctx.restore();
}

/**
 * Execute a draw call with save/restore and optional alpha.
 */
export function withAlpha(ctx, alpha, fn) {
  ctx.save();
  ctx.globalAlpha = alpha;
  fn();
  ctx.restore();
}

/**
 * Convert world-space coordinates to screen-space given camera state.
 * Convenience function — camera.js has the authoritative version,
 * this is a lightweight duplicate for modules that can't import camera.
 */
export function worldToScreen(wx, wy, camX, camY, zoom, screenW, screenH) {
  const sx = (wx - camX) * zoom + screenW * 0.5;
  const sy = (wy - camY) * zoom + screenH * 0.5;
  return { x: sx, y: sy };
}

export function screenToWorld(sx, sy, camX, camY, zoom, screenW, screenH) {
  const wx = (sx - screenW * 0.5) / zoom + camX;
  const wy = (sy - screenH * 0.5) / zoom + camY;
  return { x: wx, y: wy };
}

// END FILE

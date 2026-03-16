// FILE: js/core/camera.js

import { CONFIG, lerp, clamp } from './config.js';

// ─── Camera State ─────────────────────────────────────────────────────────────
const cam = {
  // World position the camera is centred on
  x: CONFIG.PLAYER.START_X,
  y: CONFIG.PLAYER.START_Y,

  // Target world position (lerped toward each frame)
  targetX: CONFIG.PLAYER.START_X,
  targetY: CONFIG.PLAYER.START_Y,

  // Zoom
  zoom:       CONFIG.CAMERA.ZOOM_DEFAULT,
  targetZoom: CONFIG.CAMERA.ZOOM_DEFAULT,

  // Screen shake
  shakeX:        0,
  shakeY:        0,
  shakeAmplitude: 0,
  shakeDuration:  0,   // remaining frames
  shakeDecay:    CONFIG.CAMERA.SHAKE_DECAY,
  shakeBiasY:    false,

  // Chromatic aberration (triggered by heavy shake)
  chromaticAberration: 0,   // 0-1 intensity
  chromaticDuration:   0,

  // Cinematic pan state
  cinematicActive: false,
  cinematicTargetX: 0,
  cinematicTargetY: 0,
  cinematicZoom: 1.0,
  cinematicDuration: 0,      // total frames for this pan
  cinematicElapsed:  0,
  cinematicFromX:    0,
  cinematicFromY:    0,
  cinematicFromZoom: 1.0,
  cinematicOnComplete: null,

  // Follow target reference (set each frame by player.js)
  followTarget: null,
  followLerp:   CONFIG.CAMERA.FOLLOW_LERP,

  // Viewport (updated on resize)
  screenW: 0,
  screenH: 0,
};

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initCamera(screenW, screenH) {
  cam.screenW = screenW;
  cam.screenH = screenH;
  cam.x = CONFIG.PLAYER.START_X;
  cam.y = CONFIG.PLAYER.START_Y;
  cam.targetX = cam.x;
  cam.targetY = cam.y;
}

export function setCameraScreenSize(w, h) {
  cam.screenW = w;
  cam.screenH = h;
}

// ─── Follow target ────────────────────────────────────────────────────────────
/**
 * Set the world-space object the camera should follow.
 * Must have .x and .y properties.
 */
export function setCameraTarget(obj) {
  cam.followTarget = obj;
}

// ─── Update (call once per frame) ────────────────────────────────────────────
export function updateCamera(dt) {
  // ── Cinematic pan override ──────────────────────────────────────────────────
  if (cam.cinematicActive) {
    cam.cinematicElapsed++;
    const t = clamp(cam.cinematicElapsed / cam.cinematicDuration, 0, 1);
    const easedT = easeInOutCubic(t);

    cam.x    = lerp(cam.cinematicFromX,    cam.cinematicTargetX, easedT);
    cam.y    = lerp(cam.cinematicFromY,    cam.cinematicTargetY, easedT);
    cam.zoom = lerp(cam.cinematicFromZoom, cam.cinematicZoom,    easedT);

    if (cam.cinematicElapsed >= cam.cinematicDuration) {
      cam.cinematicActive = false;
      if (cam.cinematicOnComplete) {
        cam.cinematicOnComplete();
        cam.cinematicOnComplete = null;
      }
    }
  } else {
    // ── Normal follow ────────────────────────────────────────────────────────
    if (cam.followTarget) {
      cam.targetX = cam.followTarget.x;
      cam.targetY = cam.followTarget.y;
    }

    cam.x = lerp(cam.x, cam.targetX, cam.followLerp);
    cam.y = lerp(cam.y, cam.targetY, cam.followLerp);

    // ── Zoom lerp ────────────────────────────────────────────────────────────
    cam.zoom = lerp(cam.zoom, cam.targetZoom, CONFIG.CAMERA.ZOOM_LERP);
    cam.zoom = clamp(cam.zoom, CONFIG.CAMERA.ZOOM_MIN, CONFIG.CAMERA.ZOOM_MAX);
  }

  // ── Screen shake ─────────────────────────────────────────────────────────
  if (cam.shakeDuration > 0) {
    cam.shakeDuration--;
    const progress = cam.shakeDuration / cam.shakeAmplitude; // normalized
    const magnitude = cam.shakeAmplitude * (cam.shakeDuration > 0
      ? Math.pow(cam.shakeDecay, cam.shakeAmplitude - cam.shakeDuration)
      : 0);

    if (cam.shakeBiasY) {
      cam.shakeX = (Math.random() - 0.5) * magnitude * 0.5;
      cam.shakeY = (Math.random() - 0.5) * magnitude;
    } else {
      cam.shakeX = (Math.random() - 0.5) * magnitude * 2;
      cam.shakeY = (Math.random() - 0.5) * magnitude * 2;
    }

    if (cam.shakeDuration <= 0) {
      cam.shakeX = 0;
      cam.shakeY = 0;
    }
  } else {
    cam.shakeX = 0;
    cam.shakeY = 0;
  }

  // ── Chromatic aberration decay ───────────────────────────────────────────
  if (cam.chromaticDuration > 0) {
    cam.chromaticDuration--;
    cam.chromaticAberration = cam.chromaticDuration / CONFIG.POST.CA_DURATION;
  } else {
    cam.chromaticAberration = 0;
  }
}

// ─── Shake ────────────────────────────────────────────────────────────────────
/**
 * Trigger screen shake.
 * @param {number} amplitude  - peak displacement in CSS pixels
 * @param {number} duration   - frames
 * @param {boolean} [biasY]   - vertical-biased shake (torpedo)
 * @param {boolean} [chromatic] - trigger chromatic aberration
 */
export function shake(amplitude, duration, biasY = false, chromatic = false) {
  // Only override if stronger than current shake
  if (amplitude >= cam.shakeAmplitude || duration > cam.shakeDuration) {
    cam.shakeAmplitude = amplitude;
    cam.shakeDuration  = duration;
    cam.shakeBiasY     = biasY;
  }
  if (chromatic) {
    cam.chromaticDuration  = CONFIG.POST.CA_DURATION;
    cam.chromaticAberration = 1.0;
  }
}

/**
 * Convenience: shake by profile name from CONFIG.SHAKE
 */
export function shakeByProfile(profileKey) {
  const p = CONFIG.SHAKE[profileKey];
  if (!p) return;
  shake(p.amplitude, p.duration, p.biasY || false, p.chromAberr || false);
}

// ─── Zoom control ─────────────────────────────────────────────────────────────
export function setZoom(z) {
  cam.targetZoom = clamp(z, CONFIG.CAMERA.ZOOM_MIN, CONFIG.CAMERA.ZOOM_MAX);
}

export function adjustZoom(delta) {
  setZoom(cam.targetZoom + delta);
}

export function getZoom() { return cam.zoom; }
export function getTargetZoom() { return cam.targetZoom; }

// ─── Cinematic pan ────────────────────────────────────────────────────────────
/**
 * Smoothly pan camera to a world position over `durationFrames`.
 * Optionally adjust zoom. Calls `onComplete` when done.
 */
export function cinematicPanTo(worldX, worldY, durationFrames, zoom = null, onComplete = null) {
  cam.cinematicActive    = true;
  cam.cinematicFromX     = cam.x;
  cam.cinematicFromY     = cam.y;
  cam.cinematicFromZoom  = cam.zoom;
  cam.cinematicTargetX   = worldX;
  cam.cinematicTargetY   = worldY;
  cam.cinematicZoom      = zoom !== null ? clamp(zoom, CONFIG.CAMERA.ZOOM_MIN, CONFIG.CAMERA.ZOOM_MAX) : cam.zoom;
  cam.cinematicDuration  = durationFrames;
  cam.cinematicElapsed   = 0;
  cam.cinematicOnComplete = onComplete;
}

/**
 * Return camera to following the player (cancels cinematic).
 * @param {number} [durationFrames] - if > 0, pan back smoothly
 */
export function returnToPlayer(durationFrames = 90) {
  if (!cam.followTarget) {
    cam.cinematicActive = false;
    return;
  }
  cinematicPanTo(
    cam.followTarget.x,
    cam.followTarget.y,
    durationFrames,
    CONFIG.CAMERA.ZOOM_DEFAULT,
    () => { cam.cinematicActive = false; }
  );
}

export function isCinematic() { return cam.cinematicActive; }

// ─── Coordinate transform ─────────────────────────────────────────────────────
/**
 * Convert world coordinates to screen coordinates.
 * Applies zoom and shake offset.
 */
export function worldToScreen(wx, wy) {
  const sx = (wx - cam.x) * cam.zoom + cam.screenW * 0.5 + cam.shakeX;
  const sy = (wy - cam.y) * cam.zoom + cam.screenH * 0.5 + cam.shakeY;
  return { x: sx, y: sy };
}

/**
 * Convert screen coordinates to world coordinates.
 */
export function screenToWorld(sx, sy) {
  const wx = (sx - cam.screenW * 0.5 - cam.shakeX) / cam.zoom + cam.x;
  const wy = (sy - cam.screenH * 0.5 - cam.shakeY) / cam.zoom + cam.y;
  return { x: wx, y: wy };
}

/**
 * Check if a world-space circle is visible on screen (with margin).
 */
export function isVisible(wx, wy, radius = 0, margin = 64) {
  const s = worldToScreen(wx, wy);
  const scaledR = radius * cam.zoom + margin;
  return (
    s.x + scaledR > 0 &&
    s.x - scaledR < cam.screenW &&
    s.y + scaledR > 0 &&
    s.y - scaledR < cam.screenH
  );
}

/**
 * Apply the camera transform to a canvas context.
 * Call this at the start of world-space rendering.
 * Then draw all world objects in world coordinates.
 * Call restoreCamera() when done.
 */
export function applyCameraTransform(ctx) {
  ctx.save();
  ctx.translate(
    cam.screenW * 0.5 + cam.shakeX,
    cam.screenH * 0.5 + cam.shakeY
  );
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
}

export function restoreCamera(ctx) {
  ctx.restore();
}

// ─── Getters ──────────────────────────────────────────────────────────────────
export function getCameraX() { return cam.x; }
export function getCameraY() { return cam.y; }
export function getCameraShakeX() { return cam.shakeX; }
export function getCameraShakeY() { return cam.shakeY; }
export function getChromaticAberration() { return cam.chromaticAberration; }

/**
 * Returns the visible world rectangle { left, top, right, bottom }
 * Useful for culling objects outside the viewport.
 */
export function getVisibleWorldRect(margin = 100) {
  const hw = (cam.screenW * 0.5 + margin) / cam.zoom;
  const hh = (cam.screenH * 0.5 + margin) / cam.zoom;
  return {
    left:   cam.x - hw,
    top:    cam.y - hh,
    right:  cam.x + hw,
    bottom: cam.y + hh,
  };
}

// ─── Easing ───────────────────────────────────────────────────────────────────
function easeInOutCubic(t) {
  return t < 0.5
    ? 4 * t * t * t
    : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// END FILE

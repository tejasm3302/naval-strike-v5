// FILE: js/rendering/post-processing.js

import { CONFIG, clamp, lerp } from '../core/config.js';
import { getChromaticAberration } from '../core/camera.js';
import { getAmbientLight, getTimeOfDay } from '../world/environment.js';

// ─── Post-processing state ────────────────────────────────────────────────────
const state = {
  // Damage vignette
  damageFlash:     0,    // 0-1 intensity, decays over time
  damageFlashMax:  0,
  lowHPPulse:      0,    // accumulator for heartbeat
  lowHP:           false,

  // Screen flash (ICBM impact, lightning)
  screenFlash:     0,    // 0-1
  screenFlashColor: '#ffffff',

  // Bloom list: bright elements queued each frame for re-draw
  bloomQueue: [],

  // Weapon fire flash (brief HUD flash on weapon icon)
  weaponFlash: 0,
  weaponFlashSlot: -1,

  // Animation
  time: 0,
};

// ─── API ──────────────────────────────────────────────────────────────────────
export function triggerDamageFlash(intensity) {
  state.damageFlash    = clamp(intensity, 0, 1);
  state.damageFlashMax = state.damageFlash;
}

export function setLowHP(isLow) {
  state.lowHP = isLow;
}

export function triggerScreenFlash(intensity, color = '#ffffff') {
  state.screenFlash      = clamp(intensity, 0, 1);
  state.screenFlashColor = color;
}

export function queueBloom(x, y, radius, r, g, b, intensity) {
  state.bloomQueue.push({ x, y, radius, r, g, b, intensity });
}

export function triggerWeaponFlash(slotIndex) {
  state.weaponFlash     = 1.0;
  state.weaponFlashSlot = slotIndex;
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updatePostProcessing(dt) {
  state.time += dt;

  // Decay damage flash
  state.damageFlash = Math.max(0, state.damageFlash - 0.04);

  // Decay screen flash
  state.screenFlash = Math.max(0, state.screenFlash - 0.05);

  // Low HP heartbeat pulse
  if (state.lowHP) {
    state.lowHPPulse += dt * 2.5;
  } else {
    state.lowHPPulse = 0;
  }

  // Decay weapon flash
  state.weaponFlash = Math.max(0, state.weaponFlash - 0.08);
}

// ─── Main render pass (call after world, before HUD) ─────────────────────────
/**
 * Apply all post-processing effects to the game canvas.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sw  screen width
 * @param {number} sh  screen height
 */
export function renderPostProcessing(ctx, sw, sh) {
  // 1. Bloom (draw before vignette so bloom shows through)
  _renderBloom(ctx);
  state.bloomQueue = [];

  // 2. Vignette (permanent dark corners)
  _renderVignette(ctx, sw, sh);

  // 3. Damage vignette (red pulse on hit, persistent at low HP)
  _renderDamageVignette(ctx, sw, sh);

  // 4. Screen flash (full-screen white/color)
  if (state.screenFlash > 0.01) {
    _renderScreenFlash(ctx, sw, sh);
  }

  // 5. Chromatic aberration (on heavy shake)
  const caIntensity = getChromaticAberration();
  if (caIntensity > 0.01) {
    _renderChromaticAberration(ctx, sw, sh, caIntensity);
  }
}

// ─── Bloom ────────────────────────────────────────────────────────────────────
function _renderBloom(ctx) {
  if (state.bloomQueue.length === 0) return;

  const nightMult = getAmbientLight() < 0.4
    ? CONFIG.POST.BLOOM_NIGHT_MULT
    : 1.0;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (const b of state.bloomQueue) {
    const alpha = b.intensity * CONFIG.POST.BLOOM_ALPHA * nightMult;
    if (alpha < 0.01) continue;

    const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.radius * CONFIG.POST.BLOOM_SCALE);
    grad.addColorStop(0, `rgba(${b.r},${b.g},${b.b},${clamp(alpha, 0, 0.5)})`);
    grad.addColorStop(0.4, `rgba(${b.r},${Math.round(b.g * 0.8)},${Math.round(b.b * 0.6)},${clamp(alpha * 0.5, 0, 0.3)})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius * CONFIG.POST.BLOOM_SCALE, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

// ─── Vignette ─────────────────────────────────────────────────────────────────
function _renderVignette(ctx, sw, sh) {
  ctx.save();
  const grad = ctx.createRadialGradient(
    sw * 0.5, sh * 0.5, Math.min(sw, sh) * 0.35,
    sw * 0.5, sh * 0.5, Math.max(sw, sh) * 0.75
  );
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, `rgba(0,0,0,${CONFIG.POST.VIGNETTE_OPACITY})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sw, sh);
  ctx.restore();
}

// ─── Damage vignette ──────────────────────────────────────────────────────────
function _renderDamageVignette(ctx, sw, sh) {
  let intensity = state.damageFlash;

  // Low HP persistent pulse (heartbeat rhythm)
  if (state.lowHP) {
    // Heartbeat: two quick beats
    const beat = Math.abs(Math.sin(state.lowHPPulse * Math.PI));
    intensity = Math.max(intensity, beat * 0.55);
  }

  if (intensity < 0.01) return;

  ctx.save();
  const grad = ctx.createRadialGradient(
    sw * 0.5, sh * 0.5, Math.min(sw, sh) * 0.25,
    sw * 0.5, sh * 0.5, Math.max(sw, sh) * 0.8
  );
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.5, `rgba(180,0,0,${intensity * 0.25})`);
  grad.addColorStop(1,   `rgba(180,0,0,${intensity * CONFIG.POST.VIGNETTE_DMG_OPACITY})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sw, sh);
  ctx.restore();
}

// ─── Screen flash ─────────────────────────────────────────────────────────────
function _renderScreenFlash(ctx, sw, sh) {
  ctx.save();
  ctx.globalAlpha = state.screenFlash;
  ctx.fillStyle   = state.screenFlashColor;
  ctx.fillRect(0, 0, sw, sh);
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Chromatic aberration ─────────────────────────────────────────────────────
/**
 * Simulates RGB channel split at screen edges during heavy impacts.
 * Uses pixel manipulation on an off-screen canvas for correctness,
 * but for performance uses a lighter visual approximation:
 * semi-transparent overlays shifted in R and B channels.
 */
function _renderChromaticAberration(ctx, sw, sh, intensity) {
  const offset = CONFIG.POST.CA_OFFSET * intensity;
  if (offset < 0.3) return;

  // We can't do true per-pixel CA efficiently on a live canvas in real-time,
  // so we use a visual trick: draw two overlapping gradient overlays
  // with complementary colors shifted slightly — creates the fringing effect
  // along edges without per-pixel ops.

  ctx.save();

  // The CA effect should only show at the edges (mask by radial)
  // We draw edge-only strips to avoid affecting center

  const edgeW = Math.max(sw, sh) * 0.15;

  // Red channel offset: shifted LEFT
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.12 * intensity;

  // Left edge: red fringe
  const leftGrad = ctx.createLinearGradient(0, 0, edgeW, 0);
  leftGrad.addColorStop(0, `rgba(255,0,0,0.4)`);
  leftGrad.addColorStop(1, 'rgba(255,0,0,0)');
  ctx.fillStyle = leftGrad;
  ctx.fillRect(-offset, 0, edgeW, sh);

  // Right edge: blue fringe
  const rightGrad = ctx.createLinearGradient(sw, 0, sw - edgeW, 0);
  rightGrad.addColorStop(0, `rgba(0,0,255,0.4)`);
  rightGrad.addColorStop(1, 'rgba(0,0,255,0)');
  ctx.fillStyle = rightGrad;
  ctx.fillRect(sw - edgeW + offset, 0, edgeW, sh);

  // Top edge
  const topGrad = ctx.createLinearGradient(0, 0, 0, edgeW);
  topGrad.addColorStop(0, `rgba(255,0,0,0.2)`);
  topGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(-offset, -offset, sw, edgeW);

  // Bottom edge
  const botGrad = ctx.createLinearGradient(0, sh, 0, sh - edgeW);
  botGrad.addColorStop(0, `rgba(0,0,255,0.2)`);
  botGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(offset, sh - edgeW, sw, edgeW);

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Direction damage indicator ───────────────────────────────────────────────
/**
 * Flash a red arc at the screen edge indicating which direction damage came from.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sw
 * @param {number} sh
 * @param {number} worldAngle  - angle from player to attacker (radians)
 * @param {number} intensity   - 0-1
 */
export function renderDamageDirectionIndicator(ctx, sw, sh, worldAngle, intensity) {
  if (intensity < 0.01) return;

  ctx.save();
  ctx.globalAlpha = intensity * 0.75;

  const cx = sw * 0.5;
  const cy = sh * 0.5;
  const r  = Math.min(sw, sh) * 0.46;

  // Arc spanning ±40° around the incoming direction
  const arcW  = 0.7;  // radians
  const start = worldAngle - arcW * 0.5;
  const end   = worldAngle + arcW * 0.5;

  ctx.strokeStyle = '#ff2222';
  ctx.lineWidth   = 14;
  ctx.lineCap     = 'round';
  ctx.shadowColor = '#ff4422';
  ctx.shadowBlur  = 20;

  ctx.beginPath();
  ctx.arc(cx, cy, r, start, end);
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Weapon fire flash (HUD-level, drawn in screen space) ─────────────────────
export function getWeaponFlashState() {
  return { intensity: state.weaponFlash, slot: state.weaponFlashSlot };
}

// ─── Slow-motion lens effect ──────────────────────────────────────────────────
/**
 * Applies a very subtle desaturation + vignette to signal slow-motion.
 */
export function renderSlowMoEffect(ctx, sw, sh, timeScale) {
  if (timeScale > 0.8) return;

  const intensity = (1 - timeScale) * 0.5;

  // Blue-tinted vignette for slow-mo
  ctx.save();
  const grad = ctx.createRadialGradient(
    sw * 0.5, sh * 0.5, Math.min(sw, sh) * 0.2,
    sw * 0.5, sh * 0.5, Math.max(sw, sh) * 0.9
  );
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, `rgba(20,30,80,${intensity * 0.35})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sw, sh);

  // Letterbox bars (cinematic feel) — subtle
  const barH = sh * intensity * 0.04;
  ctx.fillStyle = `rgba(0,0,0,${intensity * 0.6})`;
  ctx.fillRect(0, 0, sw, barH);
  ctx.fillRect(0, sh - barH, sw, barH);

  ctx.restore();
}

// ─── Kill score popup ─────────────────────────────────────────────────────────
const scorePopups = [];

export function addScorePopup(screenX, screenY, text, color = '#ffdd00') {
  scorePopups.push({
    x: screenX, y: screenY,
    text, color,
    alpha: 1.0,
    vy: -1.2,
    scale: 1.4,
    frame: 0,
  });
}

export function updateScorePopups() {
  for (let i = scorePopups.length - 1; i >= 0; i--) {
    const p = scorePopups[i];
    p.y     += p.vy;
    p.alpha  = Math.max(0, p.alpha - 0.016);
    p.scale  = lerp(p.scale, 1.0, 0.12);
    p.frame++;
    if (p.alpha <= 0.01) scorePopups.splice(i, 1);
  }
}

export function renderScorePopups(ctx) {
  ctx.save();
  for (const p of scorePopups) {
    if (p.alpha < 0.01) continue;
    ctx.globalAlpha = p.alpha;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(p.scale, p.scale);
    ctx.font        = 'bold 18px "Courier New"';
    ctx.textAlign   = 'center';
    ctx.fillStyle   = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur  = 8;
    ctx.fillText(p.text, 0, 0);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Kill announcement banner ─────────────────────────────────────────────────
let killBanner = null;

export function showKillBanner(text, subText = '') {
  killBanner = {
    text, subText,
    alpha: 0,
    fadeIn: true,
    frame: 0,
    maxFrame: 120,
  };
}

export function updateKillBanner() {
  if (!killBanner) return;
  killBanner.frame++;
  if (killBanner.frame < 20) {
    killBanner.alpha = killBanner.frame / 20;
  } else if (killBanner.frame > killBanner.maxFrame - 30) {
    killBanner.alpha = (killBanner.maxFrame - killBanner.frame) / 30;
  } else {
    killBanner.alpha = 1.0;
  }
  if (killBanner.frame >= killBanner.maxFrame) killBanner = null;
}

export function renderKillBanner(ctx, sw, sh) {
  if (!killBanner || killBanner.alpha < 0.01) return;

  ctx.save();
  ctx.globalAlpha = killBanner.alpha;

  const cy = sh * 0.38;

  // Main text
  ctx.font      = 'bold 28px "Courier New"';
  ctx.textAlign = 'center';
  ctx.shadowColor = '#ff8800';
  ctx.shadowBlur  = 20;
  ctx.fillStyle   = '#ffcc44';
  ctx.fillText(killBanner.text, sw * 0.5, cy);

  // Sub text
  if (killBanner.subText) {
    ctx.font      = '14px "Courier New"';
    ctx.fillStyle = '#ffaa22';
    ctx.shadowBlur = 10;
    ctx.fillText(killBanner.subText, sw * 0.5, cy + 24);
  }

  ctx.restore();
}

// ─── Weapon selected notification ─────────────────────────────────────────────
let weaponNotif = null;

export function showWeaponNotification(name) {
  weaponNotif = { name, frame: 0, maxFrame: 55, alpha: 0 };
}

export function updateWeaponNotification() {
  if (!weaponNotif) return;
  weaponNotif.frame++;
  if (weaponNotif.frame < 8)  weaponNotif.alpha = weaponNotif.frame / 8;
  else if (weaponNotif.frame > weaponNotif.maxFrame - 15)
    weaponNotif.alpha = (weaponNotif.maxFrame - weaponNotif.frame) / 15;
  else weaponNotif.alpha = 1.0;
  if (weaponNotif.frame >= weaponNotif.maxFrame) weaponNotif = null;
}

export function renderWeaponNotification(ctx, sw, sh) {
  if (!weaponNotif || weaponNotif.alpha < 0.01) return;

  ctx.save();
  ctx.globalAlpha = weaponNotif.alpha;
  ctx.font        = 'bold 20px "Courier New"';
  ctx.textAlign   = 'center';
  ctx.letterSpacing = '4px';
  ctx.fillStyle   = '#00e5ff';
  ctx.shadowColor = '#00e5ff';
  ctx.shadowBlur  = 16;
  ctx.fillText(weaponNotif.name + ' SELECTED', sw * 0.5, sh * 0.58);
  ctx.restore();
}

// END FILE

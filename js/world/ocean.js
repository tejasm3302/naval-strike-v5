// FILE: js/world/ocean.js

import { CONFIG, lerp, clamp, hexToRgb, lerpColor } from '../core/config.js';
import { getVisibleWorldRect, getCameraX, getCameraY, getZoom, applyCameraTransform, restoreCamera } from '../core/camera.js';

// ─── State ────────────────────────────────────────────────────────────────────
let time = 0;

// Surface debris (fixed world positions)
const debris = [];

// Foam patches (fixed world positions near shorelines + open water)
const foamPatches = [];

// Caustics blobs (world-space, slowly drifting)
const causticBlobs = [];

// Specular highlights (world-space shimmer points)
const specularPoints = [];

let initialized = false;

// Environment reference (set by environment.js)
let envRef = null;

// Island reference for shallow-water tinting
let islandData = [];

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initOcean(islands) {
  islandData = islands || [];

  // Surface debris — fixed world positions
  debris.length = 0;
  for (let i = 0; i < CONFIG.OCEAN.SURFACE_DEBRIS; i++) {
    debris.push({
      x:     Math.random() * CONFIG.WORLD_WIDTH,
      y:     Math.random() * CONFIG.WORLD_HEIGHT,
      size:  1 + Math.random(),
      color: _pickDebrisColor(),
      phase: Math.random() * Math.PI * 2,  // for subtle bob
      drift: (Math.random() - 0.5) * 0.04,
    });
  }

  // Foam patches
  foamPatches.length = 0;
  for (let i = 0; i < CONFIG.OCEAN.FOAM_CLUSTERS; i++) {
    foamPatches.push(_makeFoamCluster(
      Math.random() * CONFIG.WORLD_WIDTH,
      Math.random() * CONFIG.WORLD_HEIGHT
    ));
  }
  // Extra foam near each island shore
  for (const isl of islandData) {
    for (let j = 0; j < 6; j++) {
      const angle = (Math.PI * 2 * j) / 6 + Math.random() * 0.5;
      const r     = isl.radius + 10 + Math.random() * 30;
      foamPatches.push(_makeFoamCluster(
        isl.x + Math.cos(angle) * r,
        isl.y + Math.sin(angle) * r,
        true   // shoreline foam
      ));
    }
  }

  // Caustic blobs
  causticBlobs.length = 0;
  for (let i = 0; i < CONFIG.OCEAN.CAUSTICS_COUNT; i++) {
    causticBlobs.push({
      x: Math.random() * CONFIG.WORLD_WIDTH,
      y: Math.random() * CONFIG.WORLD_HEIGHT,
      r: 60 + Math.random() * 120,
      phase: Math.random() * Math.PI * 2,
      speed: 0.004 + Math.random() * 0.006,
      drift: { x: (Math.random() - 0.5) * 0.15, y: (Math.random() - 0.5) * 0.15 },
    });
  }

  // Specular highlights
  specularPoints.length = 0;
  for (let i = 0; i < 80; i++) {
    specularPoints.push({
      x:    Math.random() * CONFIG.WORLD_WIDTH,
      y:    Math.random() * CONFIG.WORLD_HEIGHT,
      phase: Math.random() * Math.PI * 2,
      speed: 0.04 + Math.random() * 0.06,
      size:  2 + Math.random() * 4,
    });
  }

  initialized = true;
}

export function setEnvironmentRef(env) {
  envRef = env;
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateOcean(dt) {
  time += dt;

  // Drift debris slowly
  for (const d of debris) {
    d.x += d.drift;
    if (d.x < 0) d.x += CONFIG.WORLD_WIDTH;
    if (d.x > CONFIG.WORLD_WIDTH) d.x -= CONFIG.WORLD_WIDTH;
  }

  // Drift foam
  for (const f of foamPatches) {
    if (f.shoreline) continue; // shore foam stays
    f.x += f.drift.x;
    f.y += f.drift.y;
    // Wrap
    if (f.x < 0) f.x += CONFIG.WORLD_WIDTH;
    if (f.x > CONFIG.WORLD_WIDTH) f.x -= CONFIG.WORLD_WIDTH;
  }

  // Drift caustics
  for (const c of causticBlobs) {
    c.x += c.drift.x;
    c.y += c.drift.y;
    c.phase += c.speed;
    c.r = (60 + Math.random() * 2) + Math.sin(c.phase) * 20;
  }
}

// ─── Main render ─────────────────────────────────────────────────────────────
export function renderOcean(ctx, screenW, screenH) {
  if (!initialized) return;

  const env       = envRef;
  const tod       = env ? env.timeOfDay : 'DAY';
  const waveAmp   = env ? env.waveAmplitude : 1.0;
  const ambLight  = env ? env.ambientLight  : 1.0;
  const isDay     = (tod === 'DAY' || tod === 'GOLDEN');

  const baseColor = _getWaterColor(tod, env);
  const camX      = getCameraX();
  const camY      = getCameraY();
  const zoom      = getZoom();
  const rect      = getVisibleWorldRect(200);

  // ── Layer 0: Base ocean fill ───────────────────────────────────────────────
  ctx.save();
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, screenW, screenH);
  ctx.restore();

  // Apply camera transform for all world-space layers
  applyCameraTransform(ctx);

  // ── Layer 1: Primary wave bands ────────────────────────────────────────────
  _renderWaveBands(ctx, rect, time, waveAmp, ambLight, tod, 0);

  // ── Layer 2: Secondary diagonal waves ─────────────────────────────────────
  _renderWaveBands(ctx, rect, time, waveAmp * 0.6, ambLight, tod, 1);

  // ── Layer 3: Specular highlights ───────────────────────────────────────────
  _renderSpecular(ctx, rect, time, tod, ambLight);

  // ── Layer 4: Caustics (day only) ───────────────────────────────────────────
  if (isDay && ambLight > 0.4) {
    _renderCaustics(ctx, rect, ambLight);
  }

  // ── Layer 5: Shallow water near islands ────────────────────────────────────
  _renderShallowWater(ctx, rect, tod);

  // ── Layer 6: Foam patches ─────────────────────────────────────────────────
  _renderFoam(ctx, rect, time);

  // ── Layer 7: Surface debris ────────────────────────────────────────────────
  _renderDebris(ctx, rect, time, ambLight);

  restoreCamera(ctx);

  // ── Layer 8: Deep-water vignette (screen-space) ───────────────────────────
  _renderDeepVignette(ctx, screenW, screenH, tod);

  // ── Layer 9: Sun/Moon reflection streak (screen-space) ───────────────────
  _renderSunReflection(ctx, screenW, screenH, tod, env, time);
}

// ─── Wave bands ───────────────────────────────────────────────────────────────
function _renderWaveBands(ctx, rect, time, amplitude, ambLight, tod, pass) {
  const bw        = CONFIG.OCEAN.WAVE_BAND_WIDTH;
  const secondary = pass === 1;
  const opacity   = secondary ? 0.13 : 0.22;
  const angle     = secondary ? Math.PI * 0.25 : 0;  // 45° for secondary

  const baseCol = _getWaterColor(tod, null);
  const hiCol   = _getWaterHighlightColor(tod);

  ctx.save();
  if (secondary) {
    // Diagonal bands — rotate the drawing context
    const cx = (rect.left + rect.right) * 0.5;
    const cy = (rect.top + rect.bottom) * 0.5;
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(-cx, -cy);
  }

  const waveSpeed   = secondary ? 0.18 : 0.22;
  const bandOffset  = (time * waveSpeed * 60) % (bw * 2);
  const waveFreq    = secondary ? 0.0018 : 0.0014;
  const waveHeight  = amplitude * (secondary ? 4 : 6);

  // Cover the visible rect (extended to avoid gaps when rotated)
  const margin = 300;
  const startY = rect.top - margin;
  const endY   = rect.bottom + margin;
  const startX = rect.left - margin;
  const endX   = rect.right + margin;

  let y = startY - ((startY % (bw * 2)) + (bw * 2)) + bandOffset;

  while (y < endY) {
    // Wave deformation: sine modulate the band edge
    const sine1 = Math.sin(time * 0.8 + y * waveFreq) * waveHeight;
    const sine2 = Math.sin(time * 0.5 + y * waveFreq * 1.7 + 1.2) * waveHeight * 0.5;
    const modY  = y + sine1 + sine2;

    ctx.globalAlpha = opacity;
    ctx.fillStyle   = hiCol;
    ctx.fillRect(startX, modY, endX - startX, bw);

    y += bw * 2;
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Specular ─────────────────────────────────────────────────────────────────
function _renderSpecular(ctx, rect, time, tod, ambLight) {
  const isNight = (tod === 'NIGHT' || tod === 'DUSK');
  const col     = isNight ? 'rgba(160,190,230,' : 'rgba(255,250,220,';
  const density = isNight ? 0.5 : 1.0;

  ctx.save();
  for (const sp of specularPoints) {
    if (sp.x < rect.left || sp.x > rect.right ||
        sp.y < rect.top  || sp.y > rect.bottom) continue;
    if (Math.random() > density) continue;

    const brightness = (Math.sin(sp.phase + time * sp.speed * 60) + 1) * 0.5;
    const alpha      = brightness * 0.35 * ambLight;
    if (alpha < 0.02) continue;

    ctx.globalAlpha = alpha;
    ctx.fillStyle   = col + '1)';
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, sp.size * brightness, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Caustics ────────────────────────────────────────────────────────────────
function _renderCaustics(ctx, rect, ambLight) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (const c of causticBlobs) {
    if (c.x < rect.left - c.r || c.x > rect.right  + c.r ||
        c.y < rect.top  - c.r || c.y > rect.bottom + c.r) continue;

    const intensity = (Math.sin(c.phase) + 1) * 0.5 * 0.06 * ambLight;
    const grad = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
    grad.addColorStop(0, `rgba(180,220,255,${intensity})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Shallow water ────────────────────────────────────────────────────────────
function _renderShallowWater(ctx, rect, tod) {
  const shallowR   = CONFIG.OCEAN.SHALLOW_RADIUS;
  const isNight    = (tod === 'NIGHT');
  const tintAlpha  = isNight ? 0.10 : 0.20;

  ctx.save();
  for (const isl of islandData) {
    if (isl.x + isl.radius + shallowR < rect.left ||
        isl.x - isl.radius - shallowR > rect.right ||
        isl.y + isl.radius + shallowR < rect.top  ||
        isl.y - isl.radius - shallowR > rect.bottom) continue;

    const outerR = isl.radius + shallowR;
    const grad   = ctx.createRadialGradient(
      isl.x, isl.y, isl.radius * 0.8,
      isl.x, isl.y, outerR
    );
    grad.addColorStop(0, `rgba(26,107,90,${tintAlpha})`);
    grad.addColorStop(0.5, `rgba(26,107,90,${tintAlpha * 0.5})`);
    grad.addColorStop(1, 'rgba(26,107,90,0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(isl.x, isl.y, outerR, 0, Math.PI * 2);
    ctx.fill();

    // Seafloor ghost (lighter patches)
    ctx.globalAlpha = 0.06;
    ctx.fillStyle   = '#3ab090';
    ctx.beginPath();
    ctx.arc(isl.x + 20, isl.y + 10, isl.radius * 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// ─── Foam patches ─────────────────────────────────────────────────────────────
function _renderFoam(ctx, rect, time) {
  ctx.save();
  ctx.fillStyle = 'rgba(230,240,255,0.55)';

  for (const f of foamPatches) {
    if (f.x < rect.left - 30 || f.x > rect.right  + 30 ||
        f.y < rect.top  - 30 || f.y > rect.bottom + 30) continue;

    for (const dot of f.dots) {
      const flicker = 0.4 + 0.6 * (Math.sin(time * dot.flickerSpeed + dot.phase) + 1) * 0.5;
      ctx.globalAlpha = dot.alpha * flicker;
      ctx.beginPath();
      ctx.arc(f.x + dot.ox, f.y + dot.oy, dot.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Surface debris ───────────────────────────────────────────────────────────
function _renderDebris(ctx, rect, time, ambLight) {
  ctx.save();
  const brightness = clamp(ambLight, 0.15, 1.0);

  for (const d of debris) {
    if (d.x < rect.left - 2 || d.x > rect.right  + 2 ||
        d.y < rect.top  - 2 || d.y > rect.bottom + 2) continue;

    const bob   = Math.sin(time * 1.2 + d.phase) * 0.3;
    const alpha = 0.45 * brightness;
    ctx.globalAlpha = alpha;
    ctx.fillStyle   = d.color;
    ctx.beginPath();
    ctx.arc(d.x, d.y + bob, d.size, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Deep water vignette (screen-space) ───────────────────────────────────────
function _renderDeepVignette(ctx, sw, sh, tod) {
  const isNight = (tod === 'NIGHT');
  const cx = sw * 0.5, cy = sh * 0.5;
  const r  = Math.max(sw, sh) * 0.7;

  ctx.save();
  const grad = ctx.createRadialGradient(cx, cy, r * 0.3, cx, cy, r);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, isNight ? 'rgba(0,5,15,0.45)' : 'rgba(0,10,30,0.25)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sw, sh);
  ctx.restore();
}

// ─── Sun / Moon reflection streak (screen-space) ──────────────────────────────
function _renderSunReflection(ctx, sw, sh, tod, env, time) {
  if (!env) return;

  let streakColor, streakAlpha, streakX;

  if (tod === 'GOLDEN') {
    streakColor = '#ffcc44';
    streakAlpha = 0.12;
    streakX     = sw * 0.62;
  } else if (tod === 'DAY') {
    streakColor = '#aaddff';
    streakAlpha = 0.07;
    streakX     = sw * 0.55;
  } else if (tod === 'NIGHT') {
    streakColor = '#4488cc';
    streakAlpha = 0.08;
    streakX     = sw * 0.50;
  } else if (tod === 'DUSK') {
    streakColor = '#dd6633';
    streakAlpha = 0.10;
    streakX     = sw * 0.58;
  } else {
    return;
  }

  // Animated shimmer
  const shimmer = 1 + 0.15 * Math.sin(time * 2.5);
  const w = 60 * shimmer;

  ctx.save();
  const grad = ctx.createLinearGradient(streakX - w, 0, streakX + w, 0);
  grad.addColorStop(0,   'rgba(0,0,0,0)');
  grad.addColorStop(0.5, streakColor.replace('#', 'rgba(').replace(/(..)(..)(..)/, (_, r, g, b) =>
    `${parseInt(r,16)},${parseInt(g,16)},${parseInt(b,16)},${streakAlpha})`));
  grad.addColorStop(1,   'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(streakX - w, sh * 0.35, w * 2, sh * 0.65);
  ctx.restore();
}

// ─── God rays (golden hour) ───────────────────────────────────────────────────
export function renderGodRays(ctx, sw, sh, env) {
  if (!env || env.timeOfDay !== 'GOLDEN') return;

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const rayCount = 4;
  const originX  = sw * 0.75;
  const originY  = -20;

  for (let i = 0; i < rayCount; i++) {
    const angle   = 0.4 + i * 0.08 + Math.sin(env.time * 0.3 + i) * 0.02;
    const length  = sh * 1.8;
    const width   = 25 + i * 15;
    const alpha   = 0.025 + i * 0.005;

    ctx.save();
    ctx.translate(originX, originY);
    ctx.rotate(angle);

    const grad = ctx.createLinearGradient(0, 0, 0, length);
    grad.addColorStop(0, `rgba(255,200,80,${alpha})`);
    grad.addColorStop(1, 'rgba(255,200,80,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-width * 0.5, 0, width, length);
    ctx.restore();
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function _getWaterColor(tod, env) {
  const colors = CONFIG.OCEAN.COLORS;
  switch (tod) {
    case 'DAY':    return colors.DAY.base;
    case 'GOLDEN': return colors.GOLDEN.base;
    case 'DUSK':   return colors.DUSK.base;
    case 'NIGHT':  return colors.NIGHT.base;
    case 'STORM':  return colors.STORM.base;
    default:       return colors.DAY.base;
  }
}

function _getWaterHighlightColor(tod) {
  const colors = CONFIG.OCEAN.COLORS;
  switch (tod) {
    case 'DAY':    return colors.DAY.highlight;
    case 'GOLDEN': return colors.GOLDEN.highlight;
    case 'DUSK':   return colors.DUSK.highlight;
    case 'NIGHT':  return colors.NIGHT.highlight;
    case 'STORM':  return colors.STORM.highlight;
    default:       return colors.DAY.highlight;
  }
}

function _makeFoamCluster(x, y, shoreline = false) {
  const count = 4 + Math.floor(Math.random() * 5);
  const dots  = [];
  for (let i = 0; i < count; i++) {
    dots.push({
      ox:           (Math.random() - 0.5) * 20,
      oy:           (Math.random() - 0.5) * 20,
      r:            1 + Math.random() * 2,
      alpha:        0.3 + Math.random() * 0.4,
      flickerSpeed: 0.8 + Math.random() * 1.2,
      phase:        Math.random() * Math.PI * 2,
    });
  }
  return {
    x, y, shoreline,
    dots,
    drift: {
      x: (Math.random() - 0.5) * 0.15,
      y: (Math.random() - 0.5) * 0.15,
    },
  };
}

function _pickDebrisColor() {
  const r = Math.random();
  if (r < 0.4)      return 'rgba(220,230,240,0.8)'; // white
  else if (r < 0.7) return 'rgba(140,180,210,0.8)'; // light blue
  else               return 'rgba(180,160,130,0.8)'; // tan
}

// END FILE

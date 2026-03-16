// FILE: js/world/environment.js

import { CONFIG, lerp, clamp, lerpColor } from '../core/config.js';
import { playLightning } from '../core/audio.js';
import { emitRainRipple } from './particles.js';

// ─── Environment State ────────────────────────────────────────────────────────
const env = {
  // Current interpolated values
  timeOfDay:      'DAY',       // 'DAY' | 'GOLDEN' | 'DUSK' | 'NIGHT'
  weather:        'CLEAR',     // 'CLEAR' | 'RAIN' | 'STORM' | 'FOG'

  // Interpolation
  ambientLight:   1.0,
  shadowAngle:    -0.785,
  starCount:      0,
  moonVisible:    false,

  // Weather
  rainIntensity:  0.0,   // 0-1
  waveAmplitude:  1.0,
  fogDensity:     0.0,

  // Water color blend (0=DAY, 1=current tod)
  waterColorT:    0.0,

  // Transition
  targetTOD:      'DAY',
  targetWeather:  'CLEAR',
  transitionT:    1.0,         // 1 = fully reached target
  transitionSpeed: 1 / CONFIG.ENVIRONMENT.TRANSITION_DURATION,

  // Time reference for animated effects
  time: 0,

  // Stars
  stars: [],

  // Moon
  moonX: 0, moonY: 0,
  moonRadius: 22,

  // Rain particles (screen-space)
  rainDrops: [],
  rippleTimer: 0,

  // Lightning
  lightningTimer: 0,
  lightningInterval: 0,
  lightningFlash: 0,    // 0-1 screen flash intensity
  lightningBolt: null,  // null | { points: [...] }
  lightningGlow: 0,

  // Color grading overlay
  colorGradeColor: 'rgba(0,0,0,0)',
  colorGradeAlpha: 0,

  // Dynamic light sources (set by gameplay — explosions, muzzle flashes)
  lightSources: [],

  // Mission-driven settings
  missionTOD:     'DAY',
  missionWeather: 'CLEAR',
};

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initEnvironment(missionTOD, missionWeather) {
  env.missionTOD     = missionTOD     || 'DAY';
  env.missionWeather = missionWeather || 'CLEAR';

  // Snap immediately to mission settings
  env.timeOfDay  = env.missionTOD;
  env.weather    = env.missionWeather;
  env.targetTOD  = env.missionTOD;
  env.targetWeather = env.missionWeather;
  env.transitionT = 1.0;

  _applyTODImmediate(env.missionTOD);
  _applyWeatherImmediate(env.missionWeather);

  _buildStars();
  _resetLightningTimer();
  _buildRainDrops();
}

export function setTargetTOD(tod) {
  if (env.targetTOD === tod) return;
  env.targetTOD   = tod;
  env.transitionT = 0.0;
}

export function setTargetWeather(weather) {
  if (env.targetWeather === weather) return;
  env.targetWeather = weather;
}

// ─── Dynamic lights (called by weapons / explosions) ─────────────────────────
export function addLightSource(x, y, radius, r, g, b, alpha, life) {
  env.lightSources.push({ x, y, radius, r, g, b, alpha, life, maxLife: life });
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateEnvironment(dt) {
  env.time += dt;

  // ── TOD transition ────────────────────────────────────────────────────────
  if (env.transitionT < 1.0) {
    env.transitionT = Math.min(1.0, env.transitionT + env.transitionSpeed);
    const from = _getTODValues(env.timeOfDay);
    const to   = _getTODValues(env.targetTOD);
    env.ambientLight = lerp(from.ambientLight, to.ambientLight, env.transitionT);
    env.shadowAngle  = lerp(from.shadowAngle,  to.shadowAngle,  env.transitionT);
    env.starCount    = Math.floor(lerp(from.starCount, to.starCount, env.transitionT));
    if (env.transitionT >= 1.0) {
      env.timeOfDay = env.targetTOD;
    }
  }

  // ── Weather transition ────────────────────────────────────────────────────
  const targetRain = CONFIG.ENVIRONMENT.WEATHER[env.targetWeather]?.rainCount > 0 ? 1.0 : 0.0;
  env.rainIntensity = lerp(env.rainIntensity, targetRain, 0.01);

  const targetFog  = CONFIG.ENVIRONMENT.WEATHER[env.targetWeather]?.fogDensity ?? 0;
  env.fogDensity   = lerp(env.fogDensity, targetFog, 0.005);

  const targetWave = CONFIG.ENVIRONMENT.WEATHER[env.targetWeather]?.waveAmplitude ?? 1.0;
  env.waveAmplitude = lerp(env.waveAmplitude, targetWave, 0.008);

  if (env.targetWeather !== env.weather) {
    env.weather = env.targetWeather; // snap label
  }

  // ── Rain drops ────────────────────────────────────────────────────────────
  if (env.rainIntensity > 0.05) {
    _updateRain(dt);
  }

  // ── Lightning ─────────────────────────────────────────────────────────────
  if (env.weather === 'STORM' || env.targetWeather === 'STORM') {
    _updateLightning(dt);
  }

  // ── Lightning flash decay ─────────────────────────────────────────────────
  env.lightningFlash = Math.max(0, env.lightningFlash - 0.12);
  env.lightningGlow  = Math.max(0, env.lightningGlow  - 0.04);
  if (env.lightningBolt && env.lightningGlow <= 0.01) {
    env.lightningBolt = null;
  }

  // ── Dynamic light sources decay ───────────────────────────────────────────
  for (let i = env.lightSources.length - 1; i >= 0; i--) {
    const l = env.lightSources[i];
    l.life -= 1;
    l.alpha = (l.life / l.maxLife) * l.alpha;
    if (l.life <= 0) env.lightSources.splice(i, 1);
  }

  // ── Color grade ───────────────────────────────────────────────────────────
  _updateColorGrade();

  // ── Moon position ─────────────────────────────────────────────────────────
  env.moonX = 0; // will be set per-screen in render
}

// ─── Render ───────────────────────────────────────────────────────────────────

export function renderEnvironmentBehindShips(ctx, sw, sh) {
  // (nothing needed — ocean layer handles water surface)
}

export function renderEnvironmentFront(ctx, sw, sh) {
  // Fog
  if (env.fogDensity > 0.02) {
    _renderFog(ctx, sw, sh);
  }
  // Rain
  if (env.rainIntensity > 0.05) {
    _renderRain(ctx, sw, sh);
  }
  // Lightning flash
  if (env.lightningFlash > 0.01) {
    ctx.save();
    ctx.globalAlpha = env.lightningFlash;
    ctx.fillStyle   = '#ffffff';
    ctx.fillRect(0, 0, sw, sh);
    ctx.restore();
  }
  // Lightning bolt
  if (env.lightningBolt && env.lightningGlow > 0.01) {
    _renderLightningBolt(ctx, env.lightningGlow);
  }
  // Color grade
  _renderColorGrade(ctx, sw, sh);
}

export function renderNightLighting(ctx, sw, sh) {
  if (env.ambientLight > 0.5) return; // Only meaningful at dusk/night

  // Dynamic light sources (explosions, muzzle flashes etc.) using 'lighter' blend
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (const l of env.lightSources) {
    if (l.alpha < 0.01) continue;
    const grad = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.radius);
    grad.addColorStop(0, `rgba(${l.r},${l.g},${l.b},${clamp(l.alpha, 0, 0.4)})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

export function renderSky(ctx, sw, sh) {
  const tod = env.timeOfDay;
  const t   = env.transitionT;

  if (tod === 'GOLDEN' || env.targetTOD === 'GOLDEN') {
    _renderGoldenSky(ctx, sw, sh);
  } else if (tod === 'DUSK' || env.targetTOD === 'DUSK') {
    _renderDuskSky(ctx, sw, sh);
  } else if (tod === 'NIGHT') {
    _renderNightSky(ctx, sw, sh);
  }
  // DAY: no sky band needed
}

export function renderStars(ctx, sw, sh) {
  if (env.starCount < 5) return;

  ctx.save();
  const visible = Math.min(env.starCount, env.stars.length);
  for (let i = 0; i < visible; i++) {
    const s = env.stars[i];
    // Twinkle
    const twinkle = s.twinkle
      ? 0.5 + 0.5 * Math.sin(env.time * s.twinkleSpeed + s.twinklePhase)
      : 1.0;
    ctx.globalAlpha = s.alpha * twinkle;
    ctx.fillStyle   = s.color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

export function renderMoon(ctx, sw, sh) {
  if (!env.moonVisible && env.timeOfDay !== 'NIGHT') return;
  if (env.ambientLight > 0.6) return;

  const mx = sw * 0.78;
  const my = sh * 0.08;

  ctx.save();
  // Moon glow
  const glow = ctx.createRadialGradient(mx, my, env.moonRadius, mx, my, env.moonRadius * 4);
  glow.addColorStop(0, 'rgba(200,220,255,0.15)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(mx, my, env.moonRadius * 4, 0, Math.PI * 2);
  ctx.fill();

  // Moon disc
  ctx.fillStyle = '#dde8ff';
  ctx.beginPath();
  ctx.arc(mx, my, env.moonRadius, 0, Math.PI * 2);
  ctx.fill();

  // Shadow crescent
  ctx.fillStyle = '#0a1028';
  ctx.beginPath();
  ctx.arc(mx + 6, my, env.moonRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// ─── Sky renders ──────────────────────────────────────────────────────────────
function _renderGoldenSky(ctx, sw, sh) {
  ctx.save();
  const grad = ctx.createLinearGradient(0, 0, 0, 60);
  grad.addColorStop(0, 'rgba(200,100,20,0.55)');
  grad.addColorStop(0.5, 'rgba(220,140,40,0.30)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sw, 60);
  ctx.restore();
}

function _renderDuskSky(ctx, sw, sh) {
  ctx.save();
  const grad = ctx.createLinearGradient(0, 0, 0, 80);
  grad.addColorStop(0, 'rgba(80,30,60,0.70)');
  grad.addColorStop(0.4, 'rgba(120,50,30,0.40)');
  grad.addColorStop(0.8, 'rgba(40,20,50,0.20)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sw, 80);
  // Horizon glow
  ctx.fillStyle = 'rgba(180,80,20,0.08)';
  ctx.fillRect(0, sh - 5, sw, 5);
  ctx.restore();
}

function _renderNightSky(ctx, sw, sh) {
  ctx.save();
  const grad = ctx.createLinearGradient(0, 0, 0, 50);
  grad.addColorStop(0, 'rgba(5,8,20,0.80)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sw, 50);
  ctx.restore();
}

// ─── Fog ──────────────────────────────────────────────────────────────────────
function _renderFog(ctx, sw, sh) {
  // Fog centered on the player position in screen-space (center)
  const cx = sw * 0.5;
  const cy = sh * 0.5;
  const fogCfg = CONFIG.ENVIRONMENT.FOG;
  const outerR = Math.max(sw, sh);

  ctx.save();
  const grad = ctx.createRadialGradient(
    cx, cy, fogCfg.CLEAR_RADIUS,
    cx, cy, fogCfg.GRADIENT_END
  );
  grad.addColorStop(0, 'rgba(200,210,220,0)');
  grad.addColorStop(0.5, `rgba(200,210,220,${env.fogDensity * 0.4})`);
  grad.addColorStop(1, `rgba(200,210,220,${env.fogDensity * 0.7})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, sw, sh);

  // Hard fog beyond gradient end
  if (env.fogDensity > 0.3) {
    const hardFog = ctx.createRadialGradient(cx, cy, fogCfg.GRADIENT_END, cx, cy, outerR);
    hardFog.addColorStop(0, `rgba(190,200,215,${env.fogDensity * 0.5})`);
    hardFog.addColorStop(1, `rgba(190,200,215,${env.fogDensity * 0.85})`);
    ctx.fillStyle = hardFog;
    ctx.fillRect(0, 0, sw, sh);
  }
  ctx.restore();
}

// ─── Rain ─────────────────────────────────────────────────────────────────────
function _buildRainDrops() {
  env.rainDrops = [];
  const maxDrops = CONFIG.ENVIRONMENT.WEATHER.STORM.rainCount;
  for (let i = 0; i < maxDrops; i++) {
    env.rainDrops.push(_makeRainDrop(Math.random()));
  }
}

function _makeRainDrop(yFraction) {
  return {
    x:     Math.random() * 2000 - 200,  // screen-relative, will be scaled
    y:     (yFraction ?? 0) * 1200,
    speed: 18 + Math.random() * 12,
    alpha: 0.15 + Math.random() * 0.2,
    len:   CONFIG.ENVIRONMENT.RAIN.PARTICLE_LENGTH + Math.random() * 10,
  };
}

function _updateRain(dt) {
  const maxDrops = Math.floor(
    env.rainIntensity * CONFIG.ENVIRONMENT.WEATHER[
      env.weather === 'STORM' ? 'STORM' : 'RAIN'
    ].rainCount
  );

  for (let i = 0; i < env.rainDrops.length; i++) {
    const d = env.rainDrops[i];
    d.y += d.speed;
    if (d.y > 1200) {
      // Respawn
      env.rainDrops[i] = _makeRainDrop(0);
      env.rainDrops[i].x = Math.random() * 2000 - 200;
    }
  }

  // Spawn ripples on water surface (world-space via particle system)
  env.rippleTimer += env.rainIntensity;
  while (env.rippleTimer > 1) {
    env.rippleTimer -= 1;
    const rx = Math.random() * 4000;
    const ry = Math.random() * 4000;
    emitRainRipple(rx, ry);
  }
}

function _renderRain(ctx, sw, sh) {
  const angle  = CONFIG.ENVIRONMENT.RAIN.PARTICLE_ANGLE;
  const sinA   = Math.sin(angle);
  const cosA   = Math.cos(angle);
  const maxDrops = Math.floor(
    env.rainIntensity * (env.weather === 'STORM' ? 500 : 200)
  );
  const useDrops = Math.min(maxDrops, env.rainDrops.length);

  ctx.save();
  ctx.strokeStyle = 'rgba(200,220,240,1)';
  ctx.lineWidth   = env.weather === 'STORM' ? 1.5 : 1.0;
  ctx.lineCap     = 'round';

  // Scale x to screen width
  const xScale = sw / 1600;

  for (let i = 0; i < useDrops; i++) {
    const d = env.rainDrops[i];
    const sx = d.x * xScale;
    const sy = d.y * (sh / 1200);

    if (sy < -d.len || sy > sh + d.len) continue;

    ctx.globalAlpha = d.alpha;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + sinA * d.len, sy + cosA * d.len);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Lightning ────────────────────────────────────────────────────────────────
function _resetLightningTimer() {
  const c = CONFIG.ENVIRONMENT.LIGHTNING;
  env.lightningInterval = c.MIN_INTERVAL + Math.random() * (c.MAX_INTERVAL - c.MIN_INTERVAL);
  env.lightningTimer    = env.lightningInterval;
}

function _updateLightning(dt) {
  env.lightningTimer--;
  if (env.lightningTimer <= 0) {
    _triggerLightning();
    _resetLightningTimer();
  }
}

function _triggerLightning() {
  const c = CONFIG.ENVIRONMENT.LIGHTNING;
  env.lightningFlash = c.FLASH_OPACITY;
  env.lightningGlow  = 1.0;
  env.lightningBolt  = _generateBolt();
  playLightning();
}

function _generateBolt() {
  const sw = 1920, sh = 1080; // estimate, will be fine
  const startX = sw * (0.2 + Math.random() * 0.6);
  const points = [{ x: startX, y: 0 }];
  let cx = startX, cy = 0;

  while (cy < sh * 0.85) {
    const step  = 40 + Math.random() * 60;
    const jitter = (Math.random() - 0.5) * 80;
    cx += jitter;
    cy += step;
    points.push({ x: cx, y: cy });

    // Branch
    if (Math.random() > 0.7 && points.length > 2) {
      const branchLen  = 2 + Math.floor(Math.random() * 3);
      const branchPts  = [{ x: cx, y: cy }];
      let bx = cx, by = cy;
      for (let b = 0; b < branchLen; b++) {
        bx += (Math.random() - 0.5) * 60;
        by += 30 + Math.random() * 40;
        branchPts.push({ x: bx, y: by });
      }
      points._branches = points._branches || [];
      points._branches.push(branchPts);
    }
  }
  return { points };
}

function _renderLightningBolt(ctx, glow) {
  if (!env.lightningBolt) return;
  const bolt = env.lightningBolt;

  ctx.save();
  ctx.globalAlpha = glow * CONFIG.ENVIRONMENT.LIGHTNING.FLASH_OPACITY;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth   = 2;
  ctx.lineCap     = 'round';
  ctx.shadowColor = '#aaccff';
  ctx.shadowBlur  = 15;

  ctx.beginPath();
  for (let i = 0; i < bolt.points.length; i++) {
    const p = bolt.points[i];
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();

  if (bolt.points._branches) {
    ctx.lineWidth = 1;
    ctx.globalAlpha = glow * 0.5;
    for (const branch of bolt.points._branches) {
      ctx.beginPath();
      for (let i = 0; i < branch.length; i++) {
        const p = branch[i];
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
  }

  ctx.restore();
}

// ─── Color grading ────────────────────────────────────────────────────────────
function _updateColorGrade() {
  const tod = env.timeOfDay;
  switch (tod) {
    case 'GOLDEN':
      env.colorGradeColor = '255,136,0';
      env.colorGradeAlpha = 0.03;
      break;
    case 'NIGHT':
      env.colorGradeColor = '0,51,170';
      env.colorGradeAlpha = 0.03;
      break;
    case 'STORM':
      env.colorGradeColor = '136,136,136';
      env.colorGradeAlpha = 0.05;
      break;
    default:
      env.colorGradeColor = '0,0,0';
      env.colorGradeAlpha = 0;
  }
}

function _renderColorGrade(ctx, sw, sh) {
  if (env.colorGradeAlpha < 0.005) return;
  ctx.save();
  ctx.globalAlpha = env.colorGradeAlpha;
  ctx.fillStyle   = `rgb(${env.colorGradeColor})`;
  ctx.fillRect(0, 0, sw, sh);
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Stars ────────────────────────────────────────────────────────────────────
function _buildStars(count = 70) {
  env.stars = [];
  for (let i = 0; i < count; i++) {
    const isBright = Math.random() > 0.85;
    env.stars.push({
      x:            Math.random() * 1920,
      y:            Math.random() * 200,   // top 200px of screen
      r:            0.5 + Math.random() * (isBright ? 2 : 1),
      alpha:        0.4 + Math.random() * 0.6,
      color:        isBright ? '#ffffff' : '#aabbdd',
      twinkle:      Math.random() > 0.6,
      twinkleSpeed: 1.5 + Math.random() * 3.0,
      twinklePhase: Math.random() * Math.PI * 2,
    });
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function _applyTODImmediate(tod) {
  const v = _getTODValues(tod);
  env.ambientLight = v.ambientLight;
  env.shadowAngle  = v.shadowAngle;
  env.starCount    = v.starCount;
  env.moonVisible  = v.moonVisible;
}

function _applyWeatherImmediate(weather) {
  const w = CONFIG.ENVIRONMENT.WEATHER[weather];
  if (!w) return;
  env.rainIntensity = w.rainCount > 0 ? 1.0 : 0.0;
  env.waveAmplitude = w.waveAmplitude;
  env.fogDensity    = w.fogDensity;
}

function _getTODValues(tod) {
  return CONFIG.ENVIRONMENT.TIME_OF_DAY[tod] || CONFIG.ENVIRONMENT.TIME_OF_DAY.DAY;
}

// ─── Getters (used by ocean, ship-renderer, etc.) ────────────────────────────
export function getEnvironment() { return env; }
export function getAmbientLight() { return env.ambientLight; }
export function getTimeOfDay() { return env.timeOfDay; }
export function getWeather() { return env.weather; }
export function getShadowAngle() { return env.shadowAngle; }
export function getFogDensity() { return env.fogDensity; }
export function isNightTime() { return env.timeOfDay === 'NIGHT' || env.ambientLight < 0.4; }

// END FILE

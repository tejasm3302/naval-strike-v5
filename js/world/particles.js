// FILE: js/world/particles.js

import { CONFIG, lerp, clamp } from '../core/config.js';

// ─── Particle types ───────────────────────────────────────────────────────────
export const PT = {
  SPARK:        0,   // tiny bright dot, fast, short-lived
  FIRE:         1,   // orange blob, rises, fades
  SMOKE:        2,   // dark expanding circle, drifts up
  DEBRIS:       3,   // angular fragment, gravity, tumbles
  EXPLOSION:    4,   // bright radial burst
  WATER_SPRAY:  5,   // blue-white upward column (torpedo)
  BUBBLE:       6,   // small circle rising
  SHOCKWAVE:    7,   // expanding ring (no pool, special)
  WAKE:         8,   // white dot, fades quickly (ship wake)
  FOAM:         9,   // persistent white cluster near shore
  RAIN_RIPPLE: 10,   // expanding ring on water surface
  MUZZLE_FLASH:11,   // bright instant flash at turret
  TRACER:      12,   // fading trail dot behind projectile
  MISSILE_TRAIL:13,  // orange exhaust segment
  OIL_SLICK:   14,   // dark spreading patch
  STEAM:       15,   // light gray puff
};

// ─── Pool ─────────────────────────────────────────────────────────────────────
const POOL_SIZE = CONFIG.PARTICLES.POOL_SIZE;
const pool  = new Array(POOL_SIZE);
const active = [];  // indices into pool that are alive

// Pre-allocate all particle objects
for (let i = 0; i < POOL_SIZE; i++) {
  pool[i] = _makeParticle(i);
}

function _makeParticle(id) {
  return {
    id, alive: false,
    type: PT.SPARK,
    x: 0, y: 0,
    vx: 0, vy: 0,
    ax: 0, ay: 0,    // acceleration (gravity etc.)
    life: 0,         // current life (frames remaining)
    maxLife: 30,
    size: 3,
    sizeEnd: 1,      // lerp size toward this
    r: 255, g: 255, b: 255,
    alpha: 1.0,
    alphaEnd: 0,
    rotation: 0,
    rotSpeed: 0,
    // For shockwave/ring: radius, strokeWidth
    radius: 0,
    radiusEnd: 0,
    strokeWidth: 2,
    // For smoke: expand
    expandRate: 0,
  };
}

let freeList = [];
for (let i = POOL_SIZE - 1; i >= 0; i--) freeList.push(i);

// ─── Spawn ────────────────────────────────────────────────────────────────────
function _acquire() {
  if (freeList.length === 0) return null;
  const idx = freeList.pop();
  const p = pool[idx];
  active.push(idx);
  p.alive = true;
  return p;
}

export function spawnParticle(opts) {
  const p = _acquire();
  if (!p) return null;

  p.type     = opts.type    ?? PT.SPARK;
  p.x        = opts.x       ?? 0;
  p.y        = opts.y       ?? 0;
  p.vx       = opts.vx      ?? 0;
  p.vy       = opts.vy      ?? 0;
  p.ax       = opts.ax      ?? 0;
  p.ay       = opts.ay      ?? 0;
  p.life     = opts.life    ?? 30;
  p.maxLife  = p.life;
  p.size     = opts.size    ?? 3;
  p.sizeEnd  = opts.sizeEnd ?? p.size;
  p.r        = opts.r       ?? 255;
  p.g        = opts.g       ?? 255;
  p.b        = opts.b       ?? 255;
  p.alpha    = opts.alpha   ?? 1.0;
  p.alphaEnd = opts.alphaEnd ?? 0;
  p.rotation = opts.rotation ?? 0;
  p.rotSpeed = opts.rotSpeed ?? 0;
  p.radius   = opts.radius  ?? 0;
  p.radiusEnd= opts.radiusEnd ?? 80;
  p.strokeWidth = opts.strokeWidth ?? 2;
  p.expandRate  = opts.expandRate  ?? 0;

  return p;
}

// ─── Batch emitters ───────────────────────────────────────────────────────────

export function emitExplosionSmall(x, y) {
  const count = 12;
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
    const speed = 1.5 + Math.random() * 3;
    // Spark
    spawnParticle({
      type: PT.SPARK,
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      ay: 0.04,
      life: 18 + Math.random() * 12,
      size: 2 + Math.random() * 2,
      sizeEnd: 0.5,
      r: 255, g: 220 + Math.floor(Math.random() * 35), b: 50,
      alphaEnd: 0,
    });
  }
  // Small smoke
  for (let i = 0; i < 4; i++) {
    spawnParticle({
      type: PT.SMOKE,
      x: x + (Math.random() - 0.5) * 10,
      y: y + (Math.random() - 0.5) * 10,
      vx: (Math.random() - 0.5) * 0.4,
      vy: -0.3 - Math.random() * 0.5,
      life: 40 + Math.random() * 30,
      size: 6 + Math.random() * 8,
      sizeEnd: 20,
      r: 60, g: 60, b: 60,
      alpha: 0.6,
      alphaEnd: 0,
      expandRate: 0.3,
    });
  }
}

export function emitExplosionBrahmos(x, y) {
  // Sparks
  for (let i = 0; i < 30; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 2 + Math.random() * 6;
    const isSpark = Math.random() < 0.4;
    spawnParticle({
      type: isSpark ? PT.SPARK : PT.FIRE,
      x: x + (Math.random() - 0.5) * 20,
      y: y + (Math.random() - 0.5) * 20,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1,
      ay: isSpark ? 0.06 : -0.05,
      life: isSpark ? 20 + Math.random() * 20 : 35 + Math.random() * 25,
      size: isSpark ? 2 + Math.random() * 3 : 8 + Math.random() * 12,
      sizeEnd: isSpark ? 0.5 : 3,
      r: 255,
      g: isSpark ? 200 + Math.floor(Math.random() * 55) : 80 + Math.floor(Math.random() * 100),
      b: isSpark ? 80 : 0,
      alpha: 1.0,
      alphaEnd: 0,
    });
  }
  // Debris (dark gray)
  for (let i = 0; i < 15; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 1.5 + Math.random() * 4;
    spawnParticle({
      type: PT.DEBRIS,
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.5,
      ay: 0.08,
      life: 50 + Math.random() * 40,
      size: 3 + Math.random() * 5,
      sizeEnd: 2,
      r: 40 + Math.floor(Math.random() * 40),
      g: 40 + Math.floor(Math.random() * 40),
      b: 40 + Math.floor(Math.random() * 40),
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.15,
      alpha: 1.0,
      alphaEnd: 0,
    });
  }
  // Heavy smoke
  for (let i = 0; i < 10; i++) {
    spawnParticle({
      type: PT.SMOKE,
      x: x + (Math.random() - 0.5) * 30,
      y: y + (Math.random() - 0.5) * 10,
      vx: (Math.random() - 0.5) * 0.5,
      vy: -0.4 - Math.random() * 0.8,
      life: 80 + Math.random() * 60,
      size: 12 + Math.random() * 14,
      sizeEnd: 45,
      r: 30 + Math.floor(Math.random() * 30),
      g: 30 + Math.floor(Math.random() * 30),
      b: 30 + Math.floor(Math.random() * 30),
      alpha: 0.7,
      alphaEnd: 0,
      expandRate: 0.35,
    });
  }
  // Shockwave ring
  spawnParticle({
    type: PT.SHOCKWAVE,
    x, y,
    life: 25,
    radius: 20,
    radiusEnd: 200,
    strokeWidth: 3,
    r: 255, g: 255, b: 255,
    alpha: 0.4,
    alphaEnd: 0,
  });
  // Water ripples
  for (let i = 0; i < 3; i++) {
    spawnParticle({
      type: PT.RAIN_RIPPLE,
      x, y,
      life: 40 + i * 12,
      radius: 10 + i * 8,
      radiusEnd: 80 + i * 40,
      strokeWidth: 1.5,
      r: 80, g: 160, b: 220,
      alpha: 0.35,
      alphaEnd: 0,
    });
  }
}

export function emitExplosionTorpedo(x, y) {
  // Water column upward spray
  for (let i = 0; i < 35; i++) {
    const spread = (Math.random() - 0.5) * 0.5;
    const speed  = 5 + Math.random() * 7;
    spawnParticle({
      type: PT.WATER_SPRAY,
      x: x + spread * 40,
      y,
      vx: spread * 2,
      vy: -(speed),
      ay: 0.25,
      life: 30 + Math.random() * 20,
      size: 3 + Math.random() * 5,
      sizeEnd: 1,
      r: 160 + Math.floor(Math.random() * 95),
      g: 210 + Math.floor(Math.random() * 45),
      b: 240,
      alpha: 0.9,
      alphaEnd: 0,
    });
  }
  // Bubbles rising
  for (let i = 0; i < 25; i++) {
    spawnParticle({
      type: PT.BUBBLE,
      x: x + (Math.random() - 0.5) * 50,
      y: y + (Math.random() - 0.5) * 20,
      vx: (Math.random() - 0.5) * 0.8,
      vy: -0.8 - Math.random() * 1.5,
      life: 40 + Math.random() * 40,
      size: 2 + Math.random() * 6,
      sizeEnd: 0.5,
      r: 180, g: 230, b: 255,
      alpha: 0.6,
      alphaEnd: 0,
    });
  }
  // Underwater glow (shockwave)
  spawnParticle({
    type: PT.SHOCKWAVE,
    x, y,
    life: 30,
    radius: 5,
    radiusEnd: 130,
    strokeWidth: 20,
    r: 40, g: 180, b: 220,
    alpha: 0.25,
    alphaEnd: 0,
  });
}

export function emitExplosionAgni5(x, y) {
  // Massive spark field
  for (let i = 0; i < 60; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 3 + Math.random() * 10;
    const isSpark = Math.random() < 0.35;
    spawnParticle({
      type: isSpark ? PT.SPARK : PT.FIRE,
      x: x + (Math.random() - 0.5) * 40,
      y: y + (Math.random() - 0.5) * 40,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2,
      ay: isSpark ? 0.1 : -0.08,
      life: isSpark ? 25 + Math.random() * 30 : 50 + Math.random() * 40,
      size: isSpark ? 2 + Math.random() * 4 : 12 + Math.random() * 18,
      sizeEnd: isSpark ? 0.5 : 4,
      r: 255,
      g: isSpark ? 240 : 60 + Math.floor(Math.random() * 130),
      b: isSpark ? 100 : 0,
      alpha: 1.0,
      alphaEnd: 0,
    });
  }
  // Heavy debris
  for (let i = 0; i < 25; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 2 + Math.random() * 7;
    spawnParticle({
      type: PT.DEBRIS,
      x: x + (Math.random() - 0.5) * 30,
      y: y + (Math.random() - 0.5) * 30,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1,
      ay: 0.12,
      life: 70 + Math.random() * 60,
      size: 4 + Math.random() * 8,
      sizeEnd: 2,
      r: 30 + Math.floor(Math.random() * 50),
      g: 30 + Math.floor(Math.random() * 50),
      b: 30 + Math.floor(Math.random() * 50),
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.2,
      alpha: 1.0,
      alphaEnd: 0,
    });
  }
  // Massive smoke columns
  for (let i = 0; i < 16; i++) {
    spawnParticle({
      type: PT.SMOKE,
      x: x + (Math.random() - 0.5) * 60,
      y: y + (Math.random() - 0.5) * 20,
      vx: (Math.random() - 0.5) * 0.6,
      vy: -0.6 - Math.random() * 1.2,
      life: 120 + Math.random() * 120,
      size: 20 + Math.random() * 25,
      sizeEnd: 80,
      r: 20 + Math.floor(Math.random() * 25),
      g: 20 + Math.floor(Math.random() * 25),
      b: 20 + Math.floor(Math.random() * 25),
      alpha: 0.75,
      alphaEnd: 0,
      expandRate: 0.4,
    });
  }
  // Water column
  emitExplosionTorpedo(x, y);
  for (let i = 0; i < 3; i++) {
    spawnParticle({
      type: PT.SHOCKWAVE,
      x, y,
      life: 30 + i * 5,
      radius: 10 + i * 15,
      radiusEnd: 300 + i * 80,
      strokeWidth: 3 - i * 0.5,
      r: 255, g: 240, b: 200,
      alpha: 0.35 - i * 0.05,
      alphaEnd: 0,
    });
  }
}

export function emitMuzzleFlash(x, y, angle) {
  // 6 bright sparks forward from turret
  for (let i = 0; i < 6; i++) {
    const spread = (Math.random() - 0.5) * 0.5;
    const speed  = 3 + Math.random() * 4;
    spawnParticle({
      type: PT.MUZZLE_FLASH,
      x, y,
      vx: Math.cos(angle + spread) * speed,
      vy: Math.sin(angle + spread) * speed,
      life: 5 + Math.random() * 6,
      size: 3 + Math.random() * 4,
      sizeEnd: 0.5,
      r: 255, g: 240, b: 120,
      alpha: 1.0,
      alphaEnd: 0,
    });
  }
}

export function emitWake(x, y, vx, vy, speed) {
  if (speed < 0.2) return;
  const count = Math.floor(speed * 1.5);
  for (let i = 0; i < count; i++) {
    const perp = Math.atan2(vy, vx) + Math.PI * 0.5;
    const side = (Math.random() > 0.5 ? 1 : -1) * (3 + Math.random() * 6 * speed);
    spawnParticle({
      type: PT.WAKE,
      x: x + Math.cos(perp) * side + (Math.random() - 0.5) * 4,
      y: y + Math.sin(perp) * side + (Math.random() - 0.5) * 4,
      vx: (Math.random() - 0.5) * 0.2,
      vy: (Math.random() - 0.5) * 0.2,
      life: 30 + Math.random() * 30,
      size: 2 + Math.random() * 2,
      sizeEnd: 0.5,
      r: 200, g: 220, b: 240,
      alpha: 0.6 * Math.min(speed / 2, 1),
      alphaEnd: 0,
    });
  }
}

export function emitBubbleTrail(x, y) {
  if (Math.random() > 0.4) return;
  spawnParticle({
    type: PT.BUBBLE,
    x: x + (Math.random() - 0.5) * 10,
    y,
    vx: (Math.random() - 0.5) * 0.5,
    vy: -0.4 - Math.random() * 0.6,
    life: 25 + Math.random() * 20,
    size: 2 + Math.random() * 4,
    sizeEnd: 0.5,
    r: 180, g: 220, b: 255,
    alpha: 0.5,
    alphaEnd: 0,
  });
}

export function emitMissileTrail(x, y) {
  spawnParticle({
    type: PT.MISSILE_TRAIL,
    x: x + (Math.random() - 0.5) * 3,
    y: y + (Math.random() - 0.5) * 3,
    vx: (Math.random() - 0.5) * 0.3,
    vy: (Math.random() - 0.5) * 0.3,
    life: 18 + Math.random() * 12,
    size: 4 + Math.random() * 5,
    sizeEnd: 1,
    r: 255, g: 140 + Math.floor(Math.random() * 60), b: 20,
    alpha: 0.85,
    alphaEnd: 0,
  });
  // Smoke
  if (Math.random() > 0.5) {
    spawnParticle({
      type: PT.SMOKE,
      x, y,
      vx: (Math.random() - 0.5) * 0.3,
      vy: -0.15 - Math.random() * 0.3,
      life: 30 + Math.random() * 20,
      size: 5 + Math.random() * 6,
      sizeEnd: 18,
      r: 80, g: 80, b: 80,
      alpha: 0.45,
      alphaEnd: 0,
      expandRate: 0.25,
    });
  }
}

export function emitRainRipple(x, y) {
  spawnParticle({
    type: PT.RAIN_RIPPLE,
    x, y,
    life: 18,
    radius: 0,
    radiusEnd: CONFIG.ENVIRONMENT.RAIN.RIPPLE_MAX_R,
    strokeWidth: 1,
    r: 200, g: 220, b: 240,
    alpha: 0.45,
    alphaEnd: 0,
  });
}

export function emitOilSlick(x, y, radius) {
  spawnParticle({
    type: PT.OIL_SLICK,
    x, y,
    life: 300,
    radius: radius * 0.3,
    radiusEnd: radius,
    strokeWidth: radius,
    r: 15, g: 20, b: 30,
    alpha: 0.5,
    alphaEnd: 0.1,
  });
}

export function emitDamageSmoke(x, y) {
  if (Math.random() > 0.25) return;
  spawnParticle({
    type: PT.SMOKE,
    x: x + (Math.random() - 0.5) * 20,
    y: y - 5,
    vx: (Math.random() - 0.5) * 0.4,
    vy: -0.3 - Math.random() * 0.5,
    life: 50 + Math.random() * 40,
    size: 8 + Math.random() * 10,
    sizeEnd: 30,
    r: 50, g: 50, b: 50,
    alpha: 0.55,
    alphaEnd: 0,
    expandRate: 0.28,
  });
}

export function emitDamageFire(x, y) {
  if (Math.random() > 0.3) return;
  spawnParticle({
    type: PT.FIRE,
    x: x + (Math.random() - 0.5) * 15,
    y,
    vx: (Math.random() - 0.5) * 0.6,
    vy: -0.6 - Math.random() * 1.0,
    life: 20 + Math.random() * 20,
    size: 5 + Math.random() * 8,
    sizeEnd: 1,
    r: 255, g: 80 + Math.floor(Math.random() * 120), b: 0,
    alpha: 0.85,
    alphaEnd: 0,
  });
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateParticles() {
  for (let i = active.length - 1; i >= 0; i--) {
    const idx = active[i];
    const p = pool[idx];

    p.life--;
    if (p.life <= 0) {
      p.alive = false;
      active.splice(i, 1);
      freeList.push(idx);
      continue;
    }

    const t = 1 - (p.life / p.maxLife);  // 0=birth → 1=death

    // Physics
    p.vx += p.ax;
    p.vy += p.ay;
    p.x  += p.vx;
    p.y  += p.vy;
    p.rotation += p.rotSpeed;

    // Lerp size and alpha
    p.size  = lerp(p.size,  p.sizeEnd,  0.03);
    p.alpha = lerp(p.alpha, p.alphaEnd, 0.04);

    // Expand rings
    if (p.expandRate > 0) p.size += p.expandRate;

    // Shockwave / ripple radius lerp
    if (p.type === PT.SHOCKWAVE || p.type === PT.RAIN_RIPPLE || p.type === PT.OIL_SLICK) {
      p.radius = lerp(p.radius, p.radiusEnd, 0.12);
    }
  }
}

// ─── Render ───────────────────────────────────────────────────────────────────
export function renderParticles(ctx) {
  ctx.save();

  for (let i = 0; i < active.length; i++) {
    const p = pool[active[i]];
    if (!p.alive || p.alpha <= 0.01 || p.size <= 0.1) continue;

    const a = clamp(p.alpha, 0, 1);

    switch (p.type) {
      case PT.SPARK:
      case PT.MUZZLE_FLASH:
      case PT.TRACER:
        ctx.globalAlpha = a;
        ctx.fillStyle = `rgb(${p.r},${p.g},${p.b})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
        break;

      case PT.FIRE:
        ctx.globalAlpha = a;
        {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
          grad.addColorStop(0, `rgb(255,${Math.min(255, p.g + 60)},80)`);
          grad.addColorStop(0.5, `rgb(${p.r},${p.g},0)`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        break;

      case PT.SMOKE:
        ctx.globalAlpha = a * 0.7;
        {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
          grad.addColorStop(0, `rgba(${p.r},${p.g},${p.b},0.5)`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        break;

      case PT.DEBRIS:
        ctx.globalAlpha = a;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = `rgb(${p.r},${p.g},${p.b})`;
        ctx.fillRect(-p.size * 0.5, -p.size * 0.25, p.size, p.size * 0.5);
        ctx.restore();
        break;

      case PT.WATER_SPRAY:
      case PT.BUBBLE:
        ctx.globalAlpha = a;
        ctx.fillStyle = `rgba(${p.r},${p.g},${p.b},0.8)`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
        break;

      case PT.WAKE:
        ctx.globalAlpha = a * 0.6;
        ctx.fillStyle = `rgb(${p.r},${p.g},${p.b})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
        break;

      case PT.SHOCKWAVE:
        ctx.globalAlpha = a;
        ctx.strokeStyle = `rgb(${p.r},${p.g},${p.b})`;
        ctx.lineWidth = p.strokeWidth;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.stroke();
        break;

      case PT.RAIN_RIPPLE:
        ctx.globalAlpha = a;
        ctx.strokeStyle = `rgb(${p.r},${p.g},${p.b})`;
        ctx.lineWidth = p.strokeWidth;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.stroke();
        break;

      case PT.OIL_SLICK:
        ctx.globalAlpha = a * 0.7;
        {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius);
          grad.addColorStop(0, `rgba(${p.r},${p.g},${p.b},0.8)`);
          grad.addColorStop(0.6, `rgba(${p.r},${p.g},${p.b},0.5)`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }
        break;

      case PT.MISSILE_TRAIL:
        ctx.globalAlpha = a;
        {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
          grad.addColorStop(0, `rgba(255,255,200,1)`);
          grad.addColorStop(0.3, `rgba(${p.r},${p.g},${p.b},0.8)`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        break;

      case PT.STEAM:
        ctx.globalAlpha = a * 0.5;
        ctx.fillStyle = `rgba(${p.r},${p.g},${p.b},0.4)`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        break;
    }
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Queries ──────────────────────────────────────────────────────────────────
export function getActiveCount() { return active.length; }

export function clearAllParticles() {
  for (let i = active.length - 1; i >= 0; i--) {
    const idx = active[i];
    pool[idx].alive = false;
    freeList.push(idx);
  }
  active.length = 0;
}

// END FILE

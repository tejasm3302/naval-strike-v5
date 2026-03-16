// FILE: js/rendering/effects.js

import { CONFIG, lerp, clamp, dist } from '../core/config.js';
import {
  emitExplosionSmall, emitExplosionBrahmos,
  emitExplosionTorpedo, emitExplosionAgni5,
  emitMissileTrail, emitBubbleTrail, emitMuzzleFlash, emitOilSlick,
  emitDamageSmoke, emitDamageFire, spawnParticle, PT,
} from '../world/particles.js';
import { addLightSource } from '../world/environment.js';
import { shake, shakeByProfile } from '../core/camera.js';
import { setTimeScale } from '../core/engine.js';
import {
  playBrahmosImpact, playTorpedoImpact, playAgni5Impact,
  playExplosionSmall, playExplosionMedium, playShipSinking,
} from '../core/audio.js';

// ─── Active effect registry ───────────────────────────────────────────────────
// Long-lived multi-phase effects that need per-frame update
const activeEffects = [];

// ─── Effect types ─────────────────────────────────────────────────────────────
const EFX = {
  EXPLOSION_BRAHMOS:  'brahmos_exp',
  EXPLOSION_TORPEDO:  'torpedo_exp',
  EXPLOSION_AGNI5:    'agni5_exp',
  SHIP_SINK:          'ship_sink',
  SHIP_BREAK:         'ship_break',
  CARRIER_DESTRUCTION:'carrier_dest',
  PERSISTENT_FIRE:    'persist_fire',
  WATER_CRATER:       'water_crater',
  AGNI5_REENTRY:      'agni5_reentry',
};

// ─── Trigger effects ─────────────────────────────────────────────────────────

export function triggerCannonImpact(x, y) {
  emitExplosionSmall(x, y);
  addLightSource(x, y, 50, 255, 220, 80, 0.3, 4);
  playExplosionSmall();
}

export function triggerBrahmosImpact(x, y) {
  emitExplosionBrahmos(x, y);
  emitOilSlick(x, y, 60);
  shakeByProfile('HIT_BRAHMOS');
  addLightSource(x, y, 300, 255, 120, 20, 0.5, 30);
  playBrahmosImpact();

  activeEffects.push({
    type: EFX.EXPLOSION_BRAHMOS,
    x, y,
    frame: 0,
    // Fireball internals
    fireballR: 0,
    turbulence: Array.from({ length: 4 }, () => ({
      ox: (Math.random() - 0.5) * 30,
      oy: (Math.random() - 0.5) * 30,
      r:  15 + Math.random() * 20,
    })),
    smokeColumns: Array.from({ length: 5 }, (_, i) => ({
      ox: (Math.random() - 0.5) * 40,
      oy: 0,
      r:  10, alpha: 0.7,
      vy: -0.5 - Math.random() * 0.5,
    })),
  });

  // Persistent fire on water
  activeEffects.push({
    type: EFX.PERSISTENT_FIRE,
    x, y, frame: 0, maxFrames: 180,
    radius: 25,
  });
}

export function triggerTorpedoImpact(x, y, ship) {
  emitExplosionTorpedo(x, y);
  emitOilSlick(x, y, 45);
  shakeByProfile('HIT_TORPEDO');
  addLightSource(x, y, 200, 80, 180, 220, 0.35, 20);
  playTorpedoImpact();

  activeEffects.push({
    type: EFX.EXPLOSION_TORPEDO,
    x, y, frame: 0,
    liftTarget: ship || null,
    liftOrigY: ship?.y || 0,
    liftPhase: 0,
  });
}

export function triggerAgni5Impact(x, y, targets) {
  emitExplosionAgni5(x, y);
  emitOilSlick(x, y, 180);
  shakeByProfile('HIT_AGNI5');
  addLightSource(x, y, 800, 255, 200, 80, 0.8, 90);
  playAgni5Impact();

  activeEffects.push({
    type: EFX.EXPLOSION_AGNI5,
    x, y, frame: 0,
    craterR: 0, craterAlpha: 0.6,
    fireballR: 0,
    turbulence: Array.from({ length: 6 }, () => ({
      ox: (Math.random() - 0.5) * 80,
      oy: (Math.random() - 0.5) * 80,
      r:  25 + Math.random() * 35,
      phase: Math.random() * Math.PI * 2,
    })),
  });

  // Water crater
  activeEffects.push({
    type: EFX.WATER_CRATER,
    x, y, frame: 0, maxFrames: 180,
    r: 220,
  });

  // Persistent fire ring
  activeEffects.push({
    type: EFX.PERSISTENT_FIRE,
    x, y, frame: 0, maxFrames: 300,
    radius: 80,
  });

  // Slow motion
  setTimeScale(CONFIG.WEAPONS.AGNI5.slowmoFactor);
  setTimeout(() => setTimeScale(1.0), CONFIG.WEAPONS.AGNI5.slowmoDuration * (1000 / 60));
}

export function triggerShipSink(ship, isCarrier = false) {
  if (isCarrier) {
    activeEffects.push({
      type: EFX.CARRIER_DESTRUCTION,
      ship,
      frame: 0,
      maxFrames: 300,
      fragments: _generateShipFragments(ship, 3),
      explosionSequence: [
        { frame: 10, x: ship.x - 50, y: ship.y },
        { frame: 35, x: ship.x + 20, y: ship.y + 10 },
        { frame: 60, x: ship.x + 60, y: ship.y - 15 },
        { frame: 85, x: ship.x,      y: ship.y + 5  },
        { frame: 110,x: ship.x - 30, y: ship.y - 20 },
      ],
    });
  } else {
    activeEffects.push({
      type: EFX.SHIP_BREAK,
      ship,
      frame: 0,
      maxFrames: 240,
      splitAngle: Math.random() * Math.PI * 2,
      fragment1: { ox: -15, oy: (Math.random() - 0.5) * 8, angle: (Math.random() - 0.5) * 0.3, sinkRate: 0.02 + Math.random() * 0.02 },
      fragment2: { ox:  15, oy: (Math.random() - 0.5) * 8, angle: (Math.random() - 0.5) * 0.3, sinkRate: 0.02 + Math.random() * 0.02 },
      sinkY: ship.y,
    });
  }
  emitOilSlick(ship.x, ship.y, 80);
  playShipSinking();
}

// ─── Agni-5 re-entry projectile ───────────────────────────────────────────────
export function createAgni5Reentry(targetX, targetY) {
  const id = Date.now();
  activeEffects.push({
    type: EFX.AGNI5_REENTRY,
    id,
    startX: targetX,
    startY: -80,   // off-screen top
    targetX, targetY,
    x: targetX,
    y: -80,
    frame: 0,
    maxFrames: 60,
    done: false,
  });
  return id;
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateEffects() {
  for (let i = activeEffects.length - 1; i >= 0; i--) {
    const e = activeEffects[i];
    e.frame++;

    switch (e.type) {
      case EFX.EXPLOSION_BRAHMOS:
        _updateBrahmosExplosion(e);
        if (e.frame > 120) activeEffects.splice(i, 1);
        break;

      case EFX.EXPLOSION_TORPEDO:
        _updateTorpedoExplosion(e);
        if (e.frame > 60) activeEffects.splice(i, 1);
        break;

      case EFX.EXPLOSION_AGNI5:
        _updateAgni5Explosion(e);
        if (e.frame > 150) activeEffects.splice(i, 1);
        break;

      case EFX.SHIP_BREAK:
        _updateShipBreak(e);
        if (e.frame > e.maxFrames) activeEffects.splice(i, 1);
        break;

      case EFX.CARRIER_DESTRUCTION:
        _updateCarrierDestruction(e);
        if (e.frame > e.maxFrames) activeEffects.splice(i, 1);
        break;

      case EFX.PERSISTENT_FIRE:
        if (e.frame > e.maxFrames) { activeEffects.splice(i, 1); break; }
        if (Math.random() > 0.6) emitDamageFire(e.x + (Math.random() - 0.5) * e.radius, e.y);
        if (Math.random() > 0.8) emitDamageSmoke(e.x + (Math.random() - 0.5) * e.radius, e.y - 5);
        break;

      case EFX.WATER_CRATER:
        if (e.frame > e.maxFrames) activeEffects.splice(i, 1);
        break;

      case EFX.AGNI5_REENTRY:
        _updateAgni5Reentry(e);
        if (e.done) activeEffects.splice(i, 1);
        break;
    }
  }
}

// ─── Update helpers ───────────────────────────────────────────────────────────
function _updateBrahmosExplosion(e) {
  const f = e.frame;

  e.fireballR = f < 24 ? lerp(0, 100, f / 24) : lerp(100, 40, (f - 24) / 60);

  if (f < 40) {
    addLightSource(e.x, e.y, 350 * (1 - f / 40), 255, 120, 20, 0.4, 2);
  }

  // Smoke column drift
  for (const sc of e.smokeColumns) {
    sc.oy += sc.vy;
    sc.r  *= 1.012;
    sc.alpha = Math.max(0, sc.alpha - 0.004);
  }

  // Jitter turbulence centers
  for (const tb of e.turbulence) {
    tb.ox += (Math.random() - 0.5) * 3;
    tb.oy += (Math.random() - 0.5) * 3;
  }
}

function _updateTorpedoExplosion(e) {
  const f = e.frame;

  // Lift ship effect
  if (e.liftTarget && f < 15) {
    const liftAmt = Math.sin((f / 15) * Math.PI) * 15;
    e.liftTarget.y = e.liftOrigY - liftAmt;
    e.liftTarget.angle += 0.006; // tilt
  } else if (e.liftTarget && f >= 15) {
    // Settle lower (sinking)
    e.liftTarget.y = lerp(e.liftTarget.y, e.liftOrigY + 5, 0.04);
  }
}

function _updateAgni5Explosion(e) {
  const f = e.frame;

  e.craterAlpha = Math.max(0.05, e.craterAlpha - 0.003);
  e.fireballR   = f < 30 ? lerp(0, 220, f / 30) : lerp(220, 80, (f - 30) / 80);

  if (f < 80) {
    const intensity = (80 - f) / 80;
    addLightSource(e.x, e.y, 700 * intensity, 255, 180, 60, 0.6 * intensity, 2);
  }

  for (const tb of e.turbulence) {
    tb.ox += (Math.random() - 0.5) * 5;
    tb.oy += (Math.random() - 0.5) * 5;
    tb.phase += 0.08;
  }
}

function _updateShipBreak(e) {
  const f = e.frame;
  const t = f / e.maxFrames;

  // Move fragments apart and down
  e.fragment1.ox -= 0.08;
  e.fragment2.ox += 0.08;
  e.fragment1.angle += 0.003;
  e.fragment2.angle -= 0.002;

  // Sink (opacity)
  const sinkT = Math.max(0, (f - 30) / (e.maxFrames - 30));
  e.ship._sinkAlpha = 1 - sinkT;
  e.ship._sinkY     = sinkT * 8;

  // Secondary explosion ~30 frames in
  if (f === 32) {
    emitExplosionSmall(
      e.ship.x + (Math.random() - 0.5) * 40,
      e.ship.y + (Math.random() - 0.5) * 20
    );
    addLightSource(e.ship.x, e.ship.y, 120, 255, 160, 40, 0.35, 8);
  }

  // Damage smoke/fire while sinking
  if (f < 120 && Math.random() > 0.6) {
    emitDamageFire(e.ship.x + (Math.random() - 0.5) * 30, e.ship.y);
  }
  if (f < 160 && Math.random() > 0.7) {
    emitDamageSmoke(e.ship.x + (Math.random() - 0.5) * 25, e.ship.y - 5);
  }
}

function _updateCarrierDestruction(e) {
  const f = e.frame;

  // Sequence of explosions
  for (const ev of e.explosionSequence) {
    if (f === ev.frame) {
      emitExplosionBrahmos(ev.x, ev.y);
      addLightSource(ev.x, ev.y, 250, 255, 140, 20, 0.5, 15);
    }
  }

  // Tilt carrier over time
  if (f > 60) {
    const tilt = Math.min(Math.PI * 0.18, (f - 60) * 0.003);
    e.ship.angle = (e.ship._baseAngle || 0) + tilt;
  }

  // Sink
  if (f > 120) {
    const sinkT = (f - 120) / (e.maxFrames - 120);
    e.ship._sinkAlpha = 1 - sinkT;
    e.ship._sinkY     = sinkT * 25;
  }

  if (f < 200 && Math.random() > 0.5) {
    emitDamageFire(
      e.ship.x + (Math.random() - 0.5) * 80,
      e.ship.y + (Math.random() - 0.5) * 20
    );
  }
}

function _updateAgni5Reentry(e) {
  const progress = e.frame / e.maxFrames;
  e.x = e.startX;
  e.y = lerp(e.startY, e.targetY, progress);

  emitMissileTrail(e.x, e.y);
  addLightSource(e.x, e.y, 80, 255, 180, 80, 0.4, 2);

  if (e.frame >= e.maxFrames) e.done = true;
}

// ─── Render ───────────────────────────────────────────────────────────────────
export function renderEffects(ctx) {
  for (const e of activeEffects) {
    switch (e.type) {
      case EFX.EXPLOSION_BRAHMOS:  _renderBrahmosExplosion(ctx, e);  break;
      case EFX.EXPLOSION_TORPEDO:  /* mainly particles */               break;
      case EFX.EXPLOSION_AGNI5:    _renderAgni5Explosion(ctx, e);    break;
      case EFX.WATER_CRATER:       _renderWaterCrater(ctx, e);       break;
      case EFX.AGNI5_REENTRY:      _renderAgni5Reentry(ctx, e);      break;
      case EFX.PERSISTENT_FIRE:    /* handled by particle emitters */  break;
    }
  }
}

// ─── Render helpers ───────────────────────────────────────────────────────────
function _renderBrahmosExplosion(ctx, e) {
  const f  = e.frame;
  const fr = e.fireballR;
  if (fr < 0.5) return;

  ctx.save();

  // Core fireball
  const t    = clamp(f / 120, 0, 1);
  const grad = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, fr);
  grad.addColorStop(0,   `rgba(255,255,200,${0.9 * (1 - t)})`);
  grad.addColorStop(0.25,`rgba(255,180,0,${0.8 * (1 - t)})`);
  grad.addColorStop(0.6, `rgba(220,60,0,${0.6 * (1 - t)})`);
  grad.addColorStop(1,   'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(e.x, e.y, fr, 0, Math.PI * 2);
  ctx.fill();

  // Internal turbulence blobs
  if (f < 60) {
    for (const tb of e.turbulence) {
      const bAlpha = 0.5 * (1 - f / 60);
      const bGrad  = ctx.createRadialGradient(
        e.x + tb.ox, e.y + tb.oy, 0,
        e.x + tb.ox, e.y + tb.oy, tb.r
      );
      bGrad.addColorStop(0, `rgba(255,200,60,${bAlpha})`);
      bGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(e.x + tb.ox, e.y + tb.oy, tb.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Smoke column
  for (const sc of e.smokeColumns) {
    if (sc.alpha < 0.01) continue;
    const sGrad = ctx.createRadialGradient(
      e.x + sc.ox, e.y + sc.oy, 0,
      e.x + sc.ox, e.y + sc.oy, sc.r
    );
    sGrad.addColorStop(0, `rgba(40,35,30,${sc.alpha})`);
    sGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sGrad;
    ctx.beginPath();
    ctx.arc(e.x + sc.ox, e.y + sc.oy, sc.r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function _renderAgni5Explosion(ctx, e) {
  const f  = e.frame;
  const fr = e.fireballR;
  if (fr < 0.5) return;

  ctx.save();

  const t = clamp(f / 150, 0, 1);

  // Blinding core (frames 0-5)
  if (f < 6) {
    const coreAlpha = (6 - f) / 6;
    ctx.fillStyle = `rgba(255,255,255,${coreAlpha * 0.8})`;
    ctx.beginPath();
    ctx.arc(e.x, e.y, 40 * (1 + f * 2), 0, Math.PI * 2);
    ctx.fill();
  }

  // Multi-layer fireball
  const layers = [
    { scale: 1.0, c1: 'rgba(255,255,220,', c2: 'rgba(255,220,0,', c3: 'rgba(0,0,0,0)' },
    { scale: 0.8, c1: 'rgba(255,180,0,',   c2: 'rgba(220,60,0,',  c3: 'rgba(0,0,0,0)' },
    { scale: 0.6, c1: 'rgba(180,40,0,',    c2: 'rgba(100,0,0,',   c3: 'rgba(0,0,0,0)' },
  ];

  for (const layer of layers) {
    const lr  = fr * layer.scale;
    const la  = Math.max(0, (1 - t) * 0.8);
    const lg  = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, lr);
    lg.addColorStop(0, layer.c1 + la + ')');
    lg.addColorStop(0.4, layer.c2 + (la * 0.8) + ')');
    lg.addColorStop(1, layer.c3);
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(e.x, e.y, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Internal turbulence
  if (f < 90) {
    for (const tb of e.turbulence) {
      const bAlpha = 0.55 * (1 - f / 90) * (0.8 + 0.2 * Math.sin(tb.phase));
      const bGrad  = ctx.createRadialGradient(
        e.x + tb.ox, e.y + tb.oy, 0,
        e.x + tb.ox, e.y + tb.oy, tb.r
      );
      bGrad.addColorStop(0, `rgba(255,220,80,${bAlpha})`);
      bGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(e.x + tb.ox, e.y + tb.oy, tb.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function _renderWaterCrater(ctx, e) {
  const t = e.frame / e.maxFrames;
  if (t >= 1) return;

  const craterAlpha = 0.45 * (1 - t);
  ctx.save();
  const grad = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r);
  grad.addColorStop(0,   `rgba(5,10,20,${craterAlpha})`);
  grad.addColorStop(0.7, `rgba(5,10,20,${craterAlpha * 0.5})`);
  grad.addColorStop(1,   'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function _renderAgni5Reentry(ctx, e) {
  const progress = e.frame / e.maxFrames;
  const size     = 4 + progress * 10;
  const alpha    = 0.8 + 0.2 * Math.sin(e.frame * 0.5);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const grad = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, size * 3);
  grad.addColorStop(0, `rgba(255,255,200,${alpha})`);
  grad.addColorStop(0.3, `rgba(255,140,20,${alpha * 0.7})`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(e.x, e.y, size * 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

// ─── Weapon projectile trails ─────────────────────────────────────────────────
export function renderCannonTracer(ctx, x, y, trailPositions) {
  if (trailPositions.length < 2) return;

  ctx.save();
  for (let i = 1; i < trailPositions.length; i++) {
    const alpha  = (i / trailPositions.length) * 0.8;
    const width  = (i / trailPositions.length) * 2.5;
    const prev   = trailPositions[i - 1];
    const curr   = trailPositions[i];
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#ffe840';
    ctx.lineWidth   = width;
    ctx.lineCap     = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(curr.x, curr.y);
    ctx.stroke();
  }

  // Bright head
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'lighter';
  const grad = ctx.createRadialGradient(x, y, 0, x, y, 5);
  grad.addColorStop(0, 'rgba(255,255,180,0.9)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.restore();
}

export function renderTorpedoShadow(ctx, x, y, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Underwater shadow
  ctx.globalAlpha = 0.42;
  ctx.fillStyle   = '#112233';
  ctx.beginPath();
  ctx.ellipse(0, 0, 18, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Bubble trail (rendered inline, small dots)
  ctx.globalAlpha = 0.5;
  ctx.fillStyle   = 'rgba(160,210,240,0.7)';
  for (let i = 1; i <= 4; i++) {
    const size = 2.5 - i * 0.4;
    if (size < 0.3) break;
    ctx.beginPath();
    ctx.arc(-18 - i * 7 + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, size, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

export function renderBrahmosMissile(ctx, x, y, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Body
  ctx.fillStyle = '#cc8844';
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(-8,  3);
  ctx.lineTo(-8, -3);
  ctx.closePath();
  ctx.fill();

  // Exhaust glow
  ctx.globalCompositeOperation = 'lighter';
  const exhaust = ctx.createRadialGradient(-8, 0, 0, -8, 0, 12);
  exhaust.addColorStop(0, 'rgba(255,200,80,0.8)');
  exhaust.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = exhaust;
  ctx.beginPath();
  ctx.arc(-8, 0, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  ctx.restore();
}

export function renderEnemyMissile(ctx, x, y, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  ctx.fillStyle = '#cc4444';
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(-6,  2.5);
  ctx.lineTo(-6, -2.5);
  ctx.closePath();
  ctx.fill();

  ctx.globalCompositeOperation = 'lighter';
  const eg = ctx.createRadialGradient(-6, 0, 0, -6, 0, 10);
  eg.addColorStop(0, 'rgba(255,80,40,0.7)');
  eg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = eg;
  ctx.beginPath();
  ctx.arc(-6, 0, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  ctx.restore();
}

// ─── Agni-5 targeting reticle ─────────────────────────────────────────────────
export function renderICBMReticle(ctx, worldX, worldY, blastRadius, zoom, time, locked) {
  const pulseSpeed = locked ? 0.18 : 0.08;
  const pulse      = 0.75 + 0.25 * Math.sin(time * pulseSpeed * 60);
  const rings      = 4;

  ctx.save();
  ctx.translate(worldX, worldY);

  // Outer rings
  for (let i = rings; i >= 1; i--) {
    const t     = i / rings;
    const r     = blastRadius * t * pulse;
    const alpha = locked ? (0.12 + (1 - t) * 0.1) : 0.07;
    ctx.strokeStyle = `rgba(255,40,40,${alpha})`;
    ctx.lineWidth   = locked ? 1.5 : 1;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Animated inward-closing rings
  if (locked) {
    const closingT  = ((time * 90) % 60) / 60;
    const closingR  = blastRadius * closingT;
    ctx.strokeStyle = `rgba(255,80,20,${0.5 * (1 - closingT)})`;
    ctx.lineWidth   = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, closingR, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Crosshair lines
  const lLen = 20;
  ctx.strokeStyle = `rgba(255,60,20,0.7)`;
  ctx.lineWidth   = 1;
  [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5].forEach(a => {
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
    ctx.lineTo(Math.cos(a) * (10 + lLen), Math.sin(a) * (10 + lLen));
    ctx.stroke();
  });

  // Center dot
  ctx.fillStyle = `rgba(255,80,20,0.85)`;
  ctx.beginPath();
  ctx.arc(0, 0, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// ─── Sonar ping ───────────────────────────────────────────────────────────────
const sonarRings = [];

export function triggerSonarPing(x, y) {
  sonarRings.push({ x, y, r: 0, maxR: 700, alpha: 0.6, frame: 0 });
}

export function updateSonarRings() {
  for (let i = sonarRings.length - 1; i >= 0; i--) {
    const s = sonarRings[i];
    s.r    += 6;
    s.alpha = Math.max(0, s.alpha - 0.008);
    if (s.alpha <= 0.01) sonarRings.splice(i, 1);
  }
}

export function renderSonarRings(ctx) {
  ctx.save();
  for (const s of sonarRings) {
    ctx.globalAlpha = s.alpha;
    ctx.strokeStyle = '#00ffcc';
    ctx.lineWidth   = 1.5;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function _generateShipFragments(ship, count) {
  return Array.from({ length: count }, (_, i) => ({
    angle: (Math.PI * 2 * i) / count + Math.random() * 0.5,
    speed: 1 + Math.random() * 2,
    rotSpeed: (Math.random() - 0.5) * 0.04,
    x: ship.x, y: ship.y,
    rot: 0,
    alpha: 1,
  }));
}

// END FILE

// FILE: js/gameplay/enemies.js

import { CONFIG, clamp, dist, lerp, angleDiff, angleTo } from '../core/config.js';
import { getVisibleWorldRect, isVisible } from '../core/camera.js';
import { getPlayerX, getPlayerY, damagePlayer, registerKill, addScore, getPlayer } from './player.js';
import { spawnEnemyProjectile } from './weapons.js';
import { drawShip, beginShipRenderFrame } from '../rendering/ship-renderer.js';
import { triggerShipSink, triggerCannonImpact, triggerBrahmosImpact } from '../rendering/effects.js';
import { emitWake, emitDamageSmoke, emitDamageFire, emitExplosionSmall, emitExplosionBrahmos } from '../world/particles.js';
import { addLightSource } from '../world/environment.js';
import { addScorePopup, showKillBanner } from '../rendering/post-processing.js';
import { playExplosionSmall, playExplosionMedium, playShipSinking } from '../core/audio.js';
import { isCollidingWithIsland } from '../world/islands.js';
import { worldToScreen } from '../core/camera.js';

// ─── Enemy pool ───────────────────────────────────────────────────────────────
const enemies = [];
let enemyIdCounter = 0;

// ─── AI state IDs ─────────────────────────────────────────────────────────────
const AI = {
  IDLE:      'idle',
  HUNT:      'hunt',      // close in on player
  ORBIT:     'orbit',     // circle-strafe at ideal range
  FLEE:      'flee',      // retreat when low HP
  ESCORT:    'escort',    // protect a target
  PATROL:    'patrol',    // waypoint patrol
  PERISCOPE: 'periscope', // submarine attack run
  DIVE:      'dive',      // submarine diving/repositioning
  BROADSIDE: 'broadside', // cruiser turns side-on
};

// ─── Init / spawn ─────────────────────────────────────────────────────────────
export function clearEnemies() {
  enemies.length = 0;
}

export function spawnEnemy(type, x, y, opts = {}) {
  const def = CONFIG.ENEMIES[type.toUpperCase()];
  if (!def) { console.warn('Unknown enemy type:', type); return null; }

  const e = {
    id:        enemyIdCounter++,
    type:      def.id,
    defKey:    type.toUpperCase(),
    x, y,
    vx: 0, vy: 0,
    angle:     opts.angle ?? Math.random() * Math.PI * 2,
    targetAngle: 0,
    speed:     0,

    hp:        (opts.hpMult ?? 1) * def.hp,
    maxHp:     (opts.hpMult ?? 1) * def.hp,
    size:      def.size,
    alive:     true,
    visible:   false,   // revealed by sonar or sight

    // AI
    aiState:    AI.HUNT,
    aiTimer:    0,        // frames until next state decision
    orbitDir:   Math.random() > 0.5 ? 1 : -1,
    orbitAngle: Math.random() * Math.PI * 2,
    fleeTarget: null,
    hasEscaped: false,

    // Combat
    fireCooldown:  Math.floor(Math.random() * def.fireRate),
    burstRemaining: 0,
    burstTimer:     0,

    // Visual
    hitFlash:  0,
    tilt:      0,
    vlsFlash:  0,
    turrets: [
      { angle: 0, targetAngle: 0, flash: 0 },
    ],
    _sinkAlpha: 1.0,
    _sinkY:     0,
    _baseAngle: 0,

    // Carrier-specific
    pointDefenseTimer: 0,

    // Submarine-specific
    submerged:    def.id === 'submarine',
    periscopeX:   x,
    periscopeY:   y,
    sonarDetected: false,
    sonarTimer:    0,

    // Score / loot
    score:      def.score,
    xp:         def.xp,

    // Escort / convoy target
    escortTarget: opts.escortTarget ?? null,

    // HVT flee direction
    fleeDir: opts.fleeDir ?? { x: 1, y: 0 },

    // Death sequence
    dying:      false,
    dyingTimer: 0,
  };

  // Assign turrets based on type
  const turretCount = _getTurretCount(def.id);
  e.turrets = Array.from({ length: turretCount }, () => ({
    angle: e.angle, targetAngle: e.angle, flash: 0,
  }));

  enemies.push(e);
  return e;
}

function _getTurretCount(type) {
  switch (type) {
    case 'patrol':    return 1;
    case 'destroyer': return 2;
    case 'cruiser':   return 3;
    case 'carrier':   return 0;
    case 'submarine': return 0;
    default:          return 1;
  }
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateEnemies(dt, projectileSpawnFn) {
  const px = getPlayerX();
  const py = getPlayerY();

  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (!e.alive) { enemies.splice(i, 1); continue; }

    if (e.dying) {
      _updateDying(e);
      if (e.dyingTimer <= 0) { enemies.splice(i, 1); }
      continue;
    }

    // Sonar detection timer
    if (e.sonarDetected && e.sonarTimer > 0) e.sonarTimer--;
    if (e.sonarTimer <= 0) e.sonarDetected = false;

    // AI decision tick
    e.aiTimer--;
    if (e.aiTimer <= 0) {
      _makeAIDecision(e, px, py);
    }

    // Execute movement
    _executeMovement(e, px, py, dt);

    // Fire weapons
    _updateCombat(e, px, py, projectileSpawnFn);

    // Turret tracking
    _updateTurrets(e, px, py);

    // Visual
    _updateVisuals(e, dt);

    // Wake
    if (e.speed > 0.1 && !e.submerged) {
      emitWake(e.x, e.y, e.vx, e.vy, e.speed);
    }

    // World bounds
    e.x = clamp(e.x, 100, CONFIG.WORLD_WIDTH  - 100);
    e.y = clamp(e.y, 100, CONFIG.WORLD_HEIGHT - 100);
  }
}

// ─── AI decision ─────────────────────────────────────────────────────────────
function _makeAIDecision(e, px, py) {
  const def  = CONFIG.ENEMIES[e.defKey];
  const d    = dist(e.x, e.y, px, py);
  const hpT  = e.hp / e.maxHp;

  e.aiTimer = 30 + Math.floor(Math.random() * 30); // re-decide every 0.5-1s

  switch (e.type) {
    case 'patrol':
      e.aiState = AI.HUNT; // always rush
      break;

    case 'destroyer':
      if (hpT < (def.fleeThreshold || 0.3) && e.aiState !== AI.FLEE) {
        e.aiState = AI.FLEE;
      } else if (d > def.size * 10) {
        e.aiState = AI.HUNT;
      } else {
        e.aiState = AI.ORBIT;
      }
      break;

    case 'cruiser':
      if (d < 350) {
        e.aiState = AI.BROADSIDE;
      } else if (d > 600) {
        e.aiState = AI.HUNT;
      } else {
        e.aiState = AI.ORBIT;
      }
      break;

    case 'carrier':
      // Never flee, always try to maintain max range
      if (d < def.size * 7) {
        e.aiState = AI.FLEE;
        e.fleeDir = { x: (e.x - px) / d, y: (e.y - py) / d };
      } else {
        e.aiState = AI.IDLE;
      }
      break;

    case 'submarine':
      if (d < 420 && e.aiState !== AI.DIVE) {
        e.aiState = AI.PERISCOPE;
      } else if (e.aiState === AI.PERISCOPE) {
        e.aiState = AI.DIVE;
        e.aiTimer = 180; // stay diving for 3s
      }
      break;
  }
}

// ─── Movement execution ───────────────────────────────────────────────────────
function _executeMovement(e, px, py, dt) {
  const def      = CONFIG.ENEMIES[e.defKey];
  const baseSpeed = def.speed;
  let   desiredVx = 0, desiredVy = 0;

  switch (e.aiState) {
    case AI.HUNT: {
      const angle = angleTo(e.x, e.y, px, py);
      desiredVx = Math.cos(angle) * baseSpeed;
      desiredVy = Math.sin(angle) * baseSpeed;
      e.targetAngle = angle;
      break;
    }
    case AI.ORBIT: {
      const d = dist(e.x, e.y, px, py);
      const preferR = def.preferRange || 350;
      const toPlayer = angleTo(e.x, e.y, px, py);
      const perpAngle = toPlayer + Math.PI * 0.5 * e.orbitDir;

      // Adjust radial distance
      const radialCorrect = (d - preferR) * 0.02;
      desiredVx = Math.cos(perpAngle) * baseSpeed + Math.cos(toPlayer) * radialCorrect;
      desiredVy = Math.sin(perpAngle) * baseSpeed + Math.sin(toPlayer) * radialCorrect;
      e.targetAngle = Math.atan2(desiredVy, desiredVx);
      break;
    }
    case AI.FLEE: {
      const awayAngle = angleTo(px, py, e.x, e.y);
      desiredVx = Math.cos(awayAngle) * baseSpeed * 1.1;
      desiredVy = Math.sin(awayAngle) * baseSpeed * 1.1;
      e.targetAngle = awayAngle;
      break;
    }
    case AI.BROADSIDE: {
      // Point side at player
      const toP = angleTo(e.x, e.y, px, py);
      e.targetAngle = toP + Math.PI * 0.5 * e.orbitDir;
      // Slight drift to maintain broadside
      desiredVx = Math.cos(e.targetAngle) * baseSpeed * 0.4;
      desiredVy = Math.sin(e.targetAngle) * baseSpeed * 0.4;
      break;
    }
    case AI.PERISCOPE: {
      // Sub advances to attack range
      const d = dist(e.x, e.y, px, py);
      if (d > 350) {
        const angle = angleTo(e.x, e.y, px, py);
        desiredVx = Math.cos(angle) * baseSpeed * 0.7;
        desiredVy = Math.sin(angle) * baseSpeed * 0.7;
        e.targetAngle = angle;
      }
      break;
    }
    case AI.DIVE: {
      // Random repositioning
      if (!e._diveTarget) {
        const ang = Math.random() * Math.PI * 2;
        const r   = 200 + Math.random() * 300;
        e._diveTarget = { x: e.x + Math.cos(ang) * r, y: e.y + Math.sin(ang) * r };
      }
      const angle = angleTo(e.x, e.y, e._diveTarget.x, e._diveTarget.y);
      desiredVx = Math.cos(angle) * baseSpeed;
      desiredVy = Math.sin(angle) * baseSpeed;
      e.targetAngle = angle;
      if (dist(e.x, e.y, e._diveTarget.x, e._diveTarget.y) < 30) e._diveTarget = null;
      break;
    }
    case AI.IDLE:
    default:
      desiredVx = 0; desiredVy = 0;
      break;
  }

  // Smooth velocity
  const accel = 0.12;
  e.vx = lerp(e.vx, desiredVx, accel);
  e.vy = lerp(e.vy, desiredVy, accel);
  e.speed = Math.sqrt(e.vx * e.vx + e.vy * e.vy);

  // Smooth heading
  const headDelta = angleDiff(e.angle, e.targetAngle);
  e.angle += clamp(headDelta, -0.04, 0.04);

  // Apply
  const nx = e.x + e.vx;
  const ny = e.y + e.vy;
  if (!isCollidingWithIsland(nx, ny, e.size)) {
    e.x = nx;
    e.y = ny;
  } else {
    e.vx *= -0.3;
    e.vy *= -0.3;
    e.angle += 0.15 * e.orbitDir;
  }
}

// ─── Combat ───────────────────────────────────────────────────────────────────
function _updateCombat(e, px, py, spawnFn) {
  if (!spawnFn) return;
  const def = CONFIG.ENEMIES[e.defKey];
  const d   = dist(e.x, e.y, px, py);

  e.fireCooldown = Math.max(0, e.fireCooldown - 1);
  if (e.burstTimer > 0) e.burstTimer--;

  // Submarine: only fires at periscope depth
  if (e.type === 'submarine') {
    if (e.aiState !== AI.PERISCOPE) return;
    if (e.fireCooldown > 0) return;
    if (d > def.attackRange) return;

    _fireTorpedo(e, px, py, def, spawnFn);
    e.fireCooldown = 360; // one torpedo every 6s
    return;
  }

  // Carrier: homing missiles
  if (e.type === 'carrier') {
    if (e.fireCooldown > 0) return;
    if (d > 800) return;
    _fireMissile(e, px, py, def, spawnFn, true);
    e.fireCooldown = def.fireRate;
    e.vlsFlash = 12;
    return;
  }

  // Cruiser: missiles
  if (e.type === 'cruiser') {
    if (e.fireCooldown > 0) return;
    if (d > (def.preferRange || 500) * 1.3) return;
    _fireMissile(e, px, py, def, spawnFn, false);
    e.fireCooldown = def.fireRate;
    return;
  }

  // Patrol / Destroyer: burst gun fire
  if (e.fireCooldown <= 0 && d < 500) {
    if (e.burstRemaining <= 0) {
      e.burstRemaining = def.burstCount || 1;
      e.burstTimer     = 0;
      e.fireCooldown   = def.fireRate;
    }
  }

  if (e.burstRemaining > 0 && e.burstTimer <= 0) {
    _fireBullet(e, px, py, def, spawnFn);
    e.burstRemaining--;
    e.burstTimer = def.burstDelay || 15;
    if (e.turrets[0]) e.turrets[0].flash = 4;
  }
}

function _fireBullet(e, px, py, def, spawnFn) {
  const ang    = angleTo(e.x, e.y, px, py);
  const spread = (Math.random() - 0.5) * 0.12; // inaccuracy
  const finalA = ang + spread;
  spawnFn(
    e.x + Math.cos(finalA) * (e.size + 5),
    e.y + Math.sin(finalA) * (e.size + 5),
    Math.cos(finalA) * def.shotSpeed,
    Math.sin(finalA) * def.shotSpeed,
    def.shotDmg,
    'bullet'
  );
}

function _fireMissile(e, px, py, def, spawnFn, homing) {
  const ang = angleTo(e.x, e.y, px, py);
  spawnFn(
    e.x + Math.cos(ang) * (e.size + 8),
    e.y + Math.sin(ang) * (e.size + 8),
    Math.cos(ang) * def.missileSpeed,
    Math.sin(ang) * def.missileSpeed,
    def.missileDmg,
    homing ? 'homing_missile' : 'missile'
  );
}

function _fireTorpedo(e, px, py, def, spawnFn) {
  const ang = angleTo(e.x, e.y, px, py);
  spawnFn(
    e.x + Math.cos(ang) * (e.size + 5),
    e.y + Math.sin(ang) * (e.size + 5),
    Math.cos(ang) * def.torpedoSpeed,
    Math.sin(ang) * def.torpedoSpeed,
    def.torpdoDmg,
    'torpedo'
  );
}

// ─── Turrets ──────────────────────────────────────────────────────────────────
function _updateTurrets(e, px, py) {
  const targetAngle = angleTo(e.x, e.y, px, py);
  for (const t of e.turrets) {
    t.targetAngle = targetAngle;
    const delta   = angleDiff(t.angle, t.targetAngle);
    t.angle      += clamp(delta, -0.06, 0.06);
    if (t.flash > 0) t.flash--;
  }
}

// ─── Visuals ──────────────────────────────────────────────────────────────────
function _updateVisuals(e, dt) {
  if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - 0.07);
  if (e.vlsFlash > 0) e.vlsFlash--;

  const hpT = e.hp / e.maxHp;
  if (hpT < CONFIG.PLAYER.DAMAGE_SMOKE_THRESHOLD && Math.random() > 0.75) {
    emitDamageSmoke(e.x + (Math.random() - 0.5) * e.size, e.y);
  }
  if (hpT < CONFIG.PLAYER.DAMAGE_FIRE_THRESHOLD && Math.random() > 0.65) {
    emitDamageFire(e.x + (Math.random() - 0.5) * e.size * 0.8, e.y);
  }

  // Slight tilt into turns
  const headDelta = angleDiff(e.angle, e.targetAngle);
  e.tilt = lerp(e.tilt, -headDelta * 0.4, 0.12);
}

// ─── Dying sequence ───────────────────────────────────────────────────────────
function _updateDying(e) {
  e.dyingTimer--;
  e._sinkAlpha = clamp(e.dyingTimer / 60, 0, 1);
  e._sinkY     = (1 - e._sinkAlpha) * 12;

  if (Math.random() > 0.8) {
    emitDamageFire(e.x + (Math.random() - 0.5) * e.size, e.y);
  }
  if (Math.random() > 0.85) {
    emitDamageSmoke(e.x + (Math.random() - 0.5) * e.size, e.y - 5);
  }
}

// ─── Damage ───────────────────────────────────────────────────────────────────
export function damageEnemy(enemy, amount, fromX, fromY) {
  if (!enemy || !enemy.alive || enemy.dying) return false;

  enemy.hp -= amount;
  enemy.hitFlash = 1.0;

  if (enemy.hp <= 0) {
    return _killEnemy(enemy);
  }
  return false;
}

function _killEnemy(e) {
  e.alive  = false;
  e.dying  = true;
  e.dyingTimer = 60;

  const def = CONFIG.ENEMIES[e.defKey];

  // Explosion
  if (e.type === 'carrier') {
    triggerShipSink(e, true);
    showKillBanner('CARRIER DESTROYED', `+${def.score} POINTS`);
  } else if (e.type === 'cruiser') {
    triggerShipSink(e, false);
    emitExplosionBrahmos(e.x, e.y);
  } else {
    emitExplosionBrahmos(e.x, e.y);
    playExplosionMedium();
  }

  // Score popup
  const screenPos = worldToScreen(e.x, e.y);
  addScorePopup(screenPos.x, screenPos.y - 20, `+${def.score}`, '#ffdd44');

  // Register kill for combo
  registerKill();
  addScore(def.score);

  return true;
}

// ─── Damage by area ───────────────────────────────────────────────────────────
export function damageEnemiesInRadius(cx, cy, damage, radius) {
  let killCount = 0;
  for (const e of enemies) {
    if (!e.alive || e.dying) continue;
    const d = dist(cx, cy, e.x, e.y);
    if (d <= radius) {
      const falloff = 1 - (d / radius) * 0.5;
      const killed  = damageEnemy(e, Math.round(damage * falloff), cx, cy);
      if (killed) killCount++;
    }
  }
  return killCount;
}

// ─── Sonar reveal ─────────────────────────────────────────────────────────────
export function revealEnemiesInRadius(cx, cy, radius, durationFrames) {
  for (const e of enemies) {
    if (e.type !== 'submarine') continue;
    const d = dist(cx, cy, e.x, e.y);
    if (d <= radius) {
      e.sonarDetected = true;
      e.sonarTimer    = durationFrames;
    }
  }
}

// ─── Getters ─────────────────────────────────────────────────────────────────
export function getEnemies()         { return enemies; }
export function getAliveEnemyCount() { return enemies.filter(e => e.alive && !e.dying).length; }
export function hasEnemiesLeft()     { return enemies.some(e => e.alive); }

export function getEnemyAt(wx, wy, radius) {
  for (const e of enemies) {
    if (!e.alive || e.dying) continue;
    if (dist(wx, wy, e.x, e.y) <= e.size + radius) return e;
  }
  return null;
}

// ─── Render ───────────────────────────────────────────────────────────────────
export function renderEnemies(ctx) {
  beginShipRenderFrame();

  for (const e of enemies) {
    if (!e.alive && !e.dying) continue;

    // Submarines: only visible if sonar-detected or very close
    if (e.type === 'submarine') {
      const playerDist = dist(e.x, e.y, getPlayerX(), getPlayerY());
      if (!e.sonarDetected && playerDist > 120) continue;
    }

    const screenPos = worldToScreen(e.x, e.y);
    if (!isVisible(e.x, e.y, e.size + 20)) continue;

    ctx.save();
    if (e._sinkAlpha < 1.0) ctx.globalAlpha = e._sinkAlpha;

    // Translate for sinking
    const drawY = e.y + (e._sinkY || 0);

    drawShip(ctx, {
      x:      e.x,
      y:      drawY,
      angle:  e.angle,
      tilt:   e.tilt,
      type:   e.type === 'patrol' ? 'patrol'
             : e.type === 'destroyer' ? 'destroyer'
             : e.type === 'cruiser'   ? 'cruiser'
             : e.type === 'carrier'   ? 'carrier'
             : e.type === 'submarine' ? 'submarine'
             : 'destroyer',
      hp:      e.hp,
      maxHp:   e.maxHp,
      turrets: e.turrets,
      vlsFlash: e.vlsFlash,
      hitFlash: e.hitFlash,
    });

    // HP bar (visible when damaged)
    if (e.hp < e.maxHp && !e.dying && e.type !== 'submarine') {
      _renderHPBar(ctx, e);
    }

    // Sonar ping marker for submarines
    if (e.type === 'submarine' && e.sonarDetected) {
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = '#00ffcc';
      ctx.lineWidth   = 1.5;
      ctx.beginPath();
      ctx.arc(e.x, drawY, e.size + 8, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }
}

function _renderHPBar(ctx, e) {
  const bw  = e.size * 2.2;
  const bh  = 4;
  const bx  = e.x - bw * 0.5;
  const by  = e.y - e.size - 12;
  const hpT = e.hp / e.maxHp;

  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(bx, by, bw, bh);

  const hpColor = hpT > 0.5 ? '#44ee44' : hpT > 0.25 ? '#ffaa00' : '#ff3322';
  ctx.fillStyle = hpColor;
  ctx.fillRect(bx, by, bw * hpT, bh);

  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth   = 0.5;
  ctx.strokeRect(bx, by, bw, bh);
}

// END FILE

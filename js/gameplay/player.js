// FILE: js/gameplay/player.js

import { CONFIG, lerp, clamp, angleDiff, dist } from '../core/config.js';
import {
  isKeyDown, isKeyJustPressed, isBoostDown,
  getMovementVector, getMouseWorld, isMouseLeftDown, isMouseLeftJustDown,
  onDroneCommand, onSonarPing,
} from '../core/input.js';
import { setCameraTarget } from '../core/camera.js';
import { shakeByProfile } from '../core/camera.js';
import { emitWake, emitDamageSmoke, emitDamageFire, emitBubbleTrail } from '../world/particles.js';
import { setEngineThrottle } from '../core/audio.js';
import { isCollidingWithIsland } from '../world/islands.js';
import { triggerDamageFlash, setLowHP } from '../rendering/post-processing.js';

// ─── Player State ─────────────────────────────────────────────────────────────
const player = {
  // World position
  x: CONFIG.PLAYER.START_X,
  y: CONFIG.PLAYER.START_Y,

  // Physics
  vx: 0,
  vy: 0,
  angle: 0,        // ship heading (radians, 0 = right)
  targetAngle: 0,
  tilt: 0,         // visual tilt into turns
  speed: 0,        // scalar speed

  // Boost
  boostActive:   false,
  boostTimer:    0,
  boostCooldown: 0,

  // Stats
  hp:    CONFIG.PLAYER.HP_MAX,
  maxHp: CONFIG.PLAYER.HP_MAX,
  alive: true,

  // Turrets (fore = index 0, aft = index 1)
  turrets: [
    { angle: 0, targetAngle: 0, flash: 0 },
    { angle: 0, targetAngle: 0, flash: 0 },
  ],

  // Visual state
  hitFlash:     0,
  vlsFlash:     0,        // VLS cell fire animation
  tiltDir:      0,        // -1=left, 0=none, 1=right (for drift tilt)
  type:         'player',

  // Sink/damage visual
  _sinkAlpha:   1.0,
  _sinkY:       0,

  // Upgrades (applied by loadout)
  upgrades: {
    hull:       false,
    engine:     false,
    targeting:  false,
    repair:     false,
    magazine:   false,
    radar:      false,
  },
  regenRate:    0,

  // Drone
  droneActive:  false,

  // Sonar (submarine missions)
  sonarCooldown: 0,

  // Damage direction (for red arc indicator)
  lastDamageAngle: 0,
  damageIndicator: 0,

  // Combo
  comboCount: 0,
  comboTimer: 0,

  // Score
  score: 0,
};

// Derived max speed (engine upgrade changes this)
function _getMaxSpeed() {
  return CONFIG.PLAYER.SPEED_MAX * (player.upgrades.engine ? 1.2 : 1.0);
}

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initPlayer() {
  player.x         = CONFIG.PLAYER.START_X;
  player.y         = CONFIG.PLAYER.START_Y;
  player.vx        = 0;
  player.vy        = 0;
  player.angle     = 0;
  player.tilt      = 0;
  player.speed     = 0;
  player.hp        = CONFIG.PLAYER.HP_MAX;
  player.maxHp     = CONFIG.PLAYER.HP_MAX;
  player.alive     = true;
  player.boostActive   = false;
  player.boostTimer    = 0;
  player.boostCooldown = 0;
  player.hitFlash  = 0;
  player.vlsFlash  = 0;
  player.score     = 0;
  player.comboCount= 0;
  player.comboTimer= 0;
  player.sonarCooldown = 0;
  player._sinkAlpha = 1.0;
  player._sinkY     = 0;
  player.turrets    = [
    { angle: 0, targetAngle: 0, flash: 0 },
    { angle: 0, targetAngle: 0, flash: 0 },
  ];

  setCameraTarget(player);
}

export function applyUpgrade(upgradeId) {
  player.upgrades[upgradeId] = true;
  switch (upgradeId) {
    case 'hull':
      player.maxHp += 500;
      player.hp = Math.min(player.hp + 500, player.maxHp);
      break;
    case 'repair':
      player.regenRate = 5; // HP/second
      break;
  }
}

export function applyWeaponAmmo(brahmos, torpedo, agni5, weaponsFn) {
  // Passed to weapons module
  if (weaponsFn) weaponsFn(brahmos, torpedo, agni5);
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updatePlayer(dt, frameCount) {
  if (!player.alive) return;

  _updateMovement(dt);
  _updateTurrets();
  _updateBoost(dt);
  _updateRegen(dt);
  _updateVisuals(dt);
  _updateCombo(dt);
  _updateSonar();
  _constrainToWorld();
  _emitWake();

  // Engine audio
  setEngineThrottle(player.speed, _getMaxSpeed() * 1.5);
}

// ─── Movement ─────────────────────────────────────────────────────────────────
function _updateMovement(dt) {
  const move   = getMovementVector();
  const hasInput = Math.abs(move.x) > 0.05 || Math.abs(move.y) > 0.05;
  const maxSpeed = _getMaxSpeed() * (player.boostActive ? CONFIG.PLAYER.BOOST_MULT : 1.0);

  if (hasInput) {
    // Desired heading = direction of input
    const desiredAngle = Math.atan2(move.y, move.x);

    // Smoothly rotate ship toward desired heading
    const angleDelta = angleDiff(player.angle, desiredAngle);
    const turnAmount = CONFIG.PLAYER.TURN_RATE;

    // Track tilt direction for visual lean
    const prevAngle  = player.angle;
    player.angle    += clamp(angleDelta, -turnAmount, turnAmount);

    // Tilt (body lean into turn)
    const turnDelta  = angleDiff(prevAngle, player.angle);
    const targetTilt = -clamp(turnDelta / turnAmount, -1, 1) * CONFIG.PLAYER.TURN_TILT_MAX;
    player.tilt      = lerp(player.tilt, targetTilt, 0.15);

    // Acceleration in facing direction
    const accelRate = CONFIG.PLAYER.ACCEL * dt;
    player.vx += Math.cos(player.angle) * accelRate;
    player.vy += Math.sin(player.angle) * accelRate;

  } else {
    // Deceleration — glide to stop
    const decelRate = CONFIG.PLAYER.DECEL * dt;
    const speed     = Math.sqrt(player.vx * player.vx + player.vy * player.vy);
    if (speed > 0.01) {
      const reduction = Math.min(speed, decelRate);
      player.vx -= (player.vx / speed) * reduction;
      player.vy -= (player.vy / speed) * reduction;
    } else {
      player.vx = 0;
      player.vy = 0;
    }
    // Recover tilt
    player.tilt = lerp(player.tilt, 0, 0.12);
  }

  // Drift: bleed off perpendicular velocity (inertia feel)
  if (hasInput) {
    const fwd     = { x: Math.cos(player.angle), y: Math.sin(player.angle) };
    const fwdDot  = player.vx * fwd.x + player.vy * fwd.y;
    const perpVx  = player.vx - fwd.x * fwdDot;
    const perpVy  = player.vy - fwd.y * fwdDot;
    player.vx    -= perpVx * (1 - CONFIG.PLAYER.DRIFT_FACTOR);
    player.vy    -= perpVy * (1 - CONFIG.PLAYER.DRIFT_FACTOR);
  }

  // Clamp to max speed
  const currentSpeed = Math.sqrt(player.vx * player.vx + player.vy * player.vy);
  if (currentSpeed > maxSpeed) {
    const scale = maxSpeed / currentSpeed;
    player.vx  *= scale;
    player.vy  *= scale;
  }

  player.speed = Math.sqrt(player.vx * player.vx + player.vy * player.vy);

  // Integrate position (check island collision)
  const newX = player.x + player.vx;
  const newY = player.y + player.vy;

  if (!isCollidingWithIsland(newX, newY, CONFIG.PLAYER.SIZE * 0.5)) {
    player.x = newX;
    player.y = newY;
  } else {
    // Bounce off island
    player.vx *= -0.4;
    player.vy *= -0.4;
    player.x  += player.vx;
    player.y  += player.vy;
  }
}

// ─── Turrets ──────────────────────────────────────────────────────────────────
function _updateTurrets() {
  const mouse = getMouseWorld();

  for (const turret of player.turrets) {
    // Target angle = direction from ship to mouse
    turret.targetAngle = Math.atan2(mouse.y - player.y, mouse.x - player.x);

    // Smooth rotation toward target (turrets feel heavy)
    const delta = angleDiff(turret.angle, turret.targetAngle);
    turret.angle += clamp(delta, -CONFIG.PLAYER.TURRET_TURN_RATE, CONFIG.PLAYER.TURRET_TURN_RATE);

    // Decay flash
    if (turret.flash > 0) turret.flash--;
  }
}

export function fireTurretFlash(turretIndex) {
  if (player.turrets[turretIndex]) {
    player.turrets[turretIndex].flash = 4;
  }
}

// ─── Boost ────────────────────────────────────────────────────────────────────
function _updateBoost(dt) {
  if (player.boostCooldown > 0) {
    player.boostCooldown--;
  }

  if (isBoostDown() && !player.boostActive && player.boostCooldown <= 0 && player.speed > 0.2) {
    player.boostActive = true;
    player.boostTimer  = CONFIG.PLAYER.BOOST_DURATION;
  }

  if (player.boostActive) {
    player.boostTimer--;
    if (player.boostTimer <= 0) {
      player.boostActive   = false;
      player.boostCooldown = CONFIG.PLAYER.BOOST_COOLDOWN;
    }
  }
}

// ─── Regen ────────────────────────────────────────────────────────────────────
function _updateRegen(dt) {
  if (player.regenRate > 0 && player.hp < player.maxHp) {
    player.hp = Math.min(player.maxHp, player.hp + player.regenRate * dt);
  }
}

// ─── Visual state ─────────────────────────────────────────────────────────────
function _updateVisuals(dt) {
  // Hit flash decay
  if (player.hitFlash > 0) player.hitFlash = Math.max(0, player.hitFlash - 0.06);

  // VLS flash decay
  if (player.vlsFlash > 0) player.vlsFlash--;

  // Low HP indicator
  const hpRatio = player.hp / player.maxHp;
  setLowHP(hpRatio < CONFIG.PLAYER.DAMAGE_CRITICAL_THRESHOLD);

  // Damage indicator decay
  if (player.damageIndicator > 0) player.damageIndicator = Math.max(0, player.damageIndicator - 0.03);
}

// ─── Combo ────────────────────────────────────────────────────────────────────
function _updateCombo(dt) {
  if (player.comboTimer > 0) {
    player.comboTimer -= dt * 60;
    if (player.comboTimer <= 0) {
      player.comboCount = 0;
    }
  }
}

export function registerKill() {
  player.comboTimer  = CONFIG.SCORING.COMBO_WINDOW;
  player.comboCount  = Math.min(player.comboCount + 1, CONFIG.SCORING.COMBO_BONUS.length - 1);
}

export function getComboMultiplier() {
  const idx = clamp(player.comboCount, 0, CONFIG.SCORING.COMBO_BONUS.length - 1);
  return CONFIG.SCORING.COMBO_BONUS[idx];
}

// ─── Sonar ────────────────────────────────────────────────────────────────────
function _updateSonar() {
  if (player.sonarCooldown > 0) player.sonarCooldown--;
}

export function canSonarPing() { return player.sonarCooldown <= 0; }

export function fireSonarPing() {
  if (player.sonarCooldown > 0) return false;
  player.sonarCooldown = 360; // 6 seconds
  return true;
}

// ─── Damage ───────────────────────────────────────────────────────────────────
export function damagePlayer(amount, fromX, fromY, shakeProfile) {
  if (!player.alive) return;

  player.hp -= amount;
  player.hitFlash = 1.0;

  // Damage direction indicator
  player.lastDamageAngle = Math.atan2(fromY - player.y, fromX - player.x);
  player.damageIndicator  = 1.0;

  triggerDamageFlash(clamp(amount / 200, 0.2, 1.0));

  if (shakeProfile) shakeByProfile(shakeProfile);

  if (player.hp <= 0) {
    player.hp    = 0;
    player.alive = false;
    shakeByProfile('PLAYER_DEATH');
  }
}

export function healPlayer(amount) {
  player.hp = Math.min(player.maxHp, player.hp + amount);
}

// ─── World constraints ────────────────────────────────────────────────────────
function _constrainToWorld() {
  const margin = 50;
  player.x = clamp(player.x, margin, CONFIG.WORLD_WIDTH  - margin);
  player.y = clamp(player.y, margin, CONFIG.WORLD_HEIGHT - margin);
}

// ─── Wake emission ────────────────────────────────────────────────────────────
function _emitWake() {
  if (player.speed < 0.1) return;
  emitWake(player.x, player.y, player.vx, player.vy, player.speed);

  // Boost: extra wake + bubble trail
  if (player.boostActive && Math.random() > 0.4) {
    emitBubbleTrail(player.x - Math.cos(player.angle) * 40, player.y - Math.sin(player.angle) * 40);
  }
}

// ─── VLS flash trigger ────────────────────────────────────────────────────────
export function triggerVLSFlash() {
  player.vlsFlash = 18;
}

// ─── Score ────────────────────────────────────────────────────────────────────
export function addScore(points) {
  const mult   = getComboMultiplier();
  player.score += Math.round(points * mult);
}

export function getScore() { return player.score; }

// ─── Getters ──────────────────────────────────────────────────────────────────
export function getPlayer() { return player; }
export function getPlayerX() { return player.x; }
export function getPlayerY() { return player.y; }
export function getPlayerHP() { return player.hp; }
export function getPlayerMaxHP() { return player.maxHp; }
export function isPlayerAlive() { return player.alive; }
export function getPlayerAngle() { return player.angle; }
export function isBoostActive() { return player.boostActive; }
export function getBoostCooldownRatio() {
  if (player.boostCooldown <= 0) return 1.0;
  return 1.0 - (player.boostCooldown / CONFIG.PLAYER.BOOST_COOLDOWN);
}

// END FILE

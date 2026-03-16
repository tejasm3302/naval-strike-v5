// FILE: js/gameplay/drones.js

import { CONFIG, dist, lerp, clamp, angleTo, angleDiff } from '../core/config.js';
import { getPlayerX, getPlayerY, getPlayerAngle } from './player.js';
import { getEnemyAt, damageEnemy, getEnemies } from './enemies.js';
import { spawnEnemyProjectile } from './weapons.js';
import { emitExplosionSmall, emitMissileTrail, emitMuzzleFlash } from '../world/particles.js';
import { addLightSource } from '../world/environment.js';
import { triggerCannonImpact } from '../rendering/effects.js';
import { playDroneLaunch, playCannonFire, playExplosionSmall } from '../core/audio.js';
import { worldToScreen, isVisible } from '../core/camera.js';
import { onDroneCommand } from '../core/input.js';
import { isNightTime } from '../world/environment.js';

// ─── Drone State ──────────────────────────────────────────────────────────────
const drone = {
  // Status
  state:     'docked',   // 'docked' | 'launching' | 'flying' | 'attacking' | 'returning' | 'destroyed'

  // World position
  x: 0, y: 0,
  vx: 0, vy: 0,
  angle: 0,

  // HP
  hp:    CONFIG.DRONE.HP,
  maxHp: CONFIG.DRONE.HP,
  alive: true,

  // Module (set by loadout)
  module:   'machinegun',   // 'machinegun' | 'hellfire' | 'jammer'

  // Target
  target:   null,

  // Combat
  fireCooldown:  0,
  hellfireAmmo:  4,
  jammerActive:  false,
  jammerRadius:  400,

  // Orbit params (when flying without target)
  orbitAngle:    0,
  orbitRadius:   CONFIG.DRONE.ORBIT_RADIUS,

  // Visual
  hitFlash:      0,
  engineGlow:    0,
  thrusterPhase: 0,

  // Launch / return animation
  launchTimer:   0,
};

let droneInitialized = false;

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initDrone(module) {
  drone.module   = module || 'machinegun';
  drone.state    = 'docked';
  drone.hp       = CONFIG.DRONE.HP;
  drone.maxHp    = CONFIG.DRONE.HP;
  drone.alive    = true;
  drone.target   = null;
  drone.fireCooldown  = 0;
  drone.hellfireAmmo  = 4;
  drone.jammerActive  = false;
  drone.x        = getPlayerX();
  drone.y        = getPlayerY();
  drone.orbitAngle = 0;
  drone.hitFlash = 0;
  droneInitialized = true;

  // Register command handlers
  onDroneCommand((type, wx, wy) => {
    if (type === 'toggle') _handleToggle();
    else if (type === 'target') _handleAssignTarget(wx, wy);
  });
}

// ─── Input handlers ───────────────────────────────────────────────────────────
function _handleToggle() {
  if (!drone.alive) return;
  if (drone.state === 'docked') {
    _launch();
  } else if (drone.state !== 'docked') {
    _recall();
  }
}

function _handleAssignTarget(wx, wy) {
  if (drone.state === 'docked' || !drone.alive) {
    // Auto-launch then assign
    _launch();
  }

  // Find nearest enemy to click position
  const enemy = getEnemyAt(wx, wy, 60);
  if (enemy) {
    drone.target = enemy;
    drone.state  = 'attacking';
  }
}

// ─── Launch / recall ──────────────────────────────────────────────────────────
function _launch() {
  drone.state  = 'launching';
  drone.x      = getPlayerX();
  drone.y      = getPlayerY();
  drone.angle  = getPlayerAngle();
  drone.launchTimer = 30;
  playDroneLaunch();
}

function _recall() {
  drone.state  = 'returning';
  drone.target = null;
  drone.jammerActive = false;
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateDrone(dt) {
  if (!droneInitialized || !drone.alive) return;

  drone.thrusterPhase += dt * 8;
  drone.engineGlow = 0.6 + 0.4 * Math.sin(drone.thrusterPhase);

  if (drone.fireCooldown > 0) drone.fireCooldown--;
  if (drone.hitFlash > 0)     drone.hitFlash = Math.max(0, drone.hitFlash - 0.08);

  switch (drone.state) {
    case 'launching':  _updateLaunching(dt); break;
    case 'flying':     _updateFlying(dt);    break;
    case 'attacking':  _updateAttacking(dt); break;
    case 'returning':  _updateReturning(dt); break;
  }
}

function _updateLaunching(dt) {
  drone.launchTimer--;
  const px = getPlayerX(), py = getPlayerY();
  // Rise above ship during launch
  drone.x = lerp(drone.x, px + Math.cos(getPlayerAngle() + Math.PI * 0.5) * 60, 0.12);
  drone.y = lerp(drone.y, py - 20, 0.12);

  if (drone.launchTimer <= 0) {
    drone.state = 'flying';
  }
}

function _updateFlying(dt) {
  const px = getPlayerX(), py = getPlayerY();
  drone.orbitAngle += 0.025;

  // Orbit around player
  const targetX = px + Math.cos(drone.orbitAngle) * drone.orbitRadius;
  const targetY = py + Math.sin(drone.orbitAngle) * drone.orbitRadius;

  drone.vx = lerp(drone.vx, (targetX - drone.x) * 0.1, 0.15);
  drone.vy = lerp(drone.vy, (targetY - drone.y) * 0.1, 0.15);
  drone.x += drone.vx;
  drone.y += drone.vy;
  drone.angle = Math.atan2(drone.vy, drone.vx);

  // Auto-acquire nearest enemy if module is not jammer
  if (drone.module !== 'jammer') {
    const nearestEnemy = _findNearestEnemy();
    if (nearestEnemy && dist(drone.x, drone.y, nearestEnemy.x, nearestEnemy.y) < CONFIG.DRONE.ATTACK_RANGE) {
      drone.target = nearestEnemy;
      drone.state  = 'attacking';
    }
  }

  // Jammer: stay near player and emit jamming aura
  if (drone.module === 'jammer') {
    drone.jammerActive = true;
  }
}

function _updateAttacking(dt) {
  if (!drone.target || !drone.target.alive) {
    drone.target = null;
    drone.state  = 'flying';
    drone.jammerActive = false;
    return;
  }

  const tx = drone.target.x, ty = drone.target.y;
  const d  = dist(drone.x, drone.y, tx, ty);
  const attackDist = drone.module === 'hellfire' ? 200 : 120;

  if (d > attackDist) {
    // Fly toward target
    const angle   = angleTo(drone.x, drone.y, tx, ty);
    const tSpeed  = CONFIG.DRONE.SPEED;
    drone.vx      = lerp(drone.vx, Math.cos(angle) * tSpeed, 0.18);
    drone.vy      = lerp(drone.vy, Math.sin(angle) * tSpeed, 0.18);
    drone.angle   = angle;
  } else {
    // In range — orbit the target
    drone.orbitAngle += 0.03;
    const ox = tx + Math.cos(drone.orbitAngle) * (attackDist * 0.85);
    const oy = ty + Math.sin(drone.orbitAngle) * (attackDist * 0.85);
    drone.vx = lerp(drone.vx, (ox - drone.x) * 0.12, 0.15);
    drone.vy = lerp(drone.vy, (oy - drone.y) * 0.12, 0.15);
    drone.angle = angleTo(drone.x, drone.y, tx, ty);
  }

  drone.x += drone.vx;
  drone.y += drone.vy;

  // Fire
  if (drone.fireCooldown <= 0) {
    _droneFireAtTarget();
  }

  // Check if drone is too far from player (recall if needed)
  const px = getPlayerX(), py = getPlayerY();
  if (dist(drone.x, drone.y, px, py) > 1200) {
    drone.state = 'returning';
    drone.target = null;
  }
}

function _updateReturning(dt) {
  const px = getPlayerX(), py = getPlayerY();
  const d  = dist(drone.x, drone.y, px, py);

  // Fly back to player
  const angle = angleTo(drone.x, drone.y, px, py);
  drone.vx = lerp(drone.vx, Math.cos(angle) * CONFIG.DRONE.SPEED * 1.2, 0.15);
  drone.vy = lerp(drone.vy, Math.sin(angle) * CONFIG.DRONE.SPEED * 1.2, 0.15);
  drone.x += drone.vx;
  drone.y += drone.vy;
  drone.angle = angle;

  // Dock when close enough
  if (d < CONFIG.DRONE.RETURN_DIST) {
    drone.state        = 'docked';
    drone.vx           = 0;
    drone.vy           = 0;
    drone.jammerActive = false;
  }
}

// ─── Drone combat ─────────────────────────────────────────────────────────────
function _droneFireAtTarget() {
  if (!drone.target || !drone.target.alive) return;

  switch (drone.module) {
    case 'machinegun': {
      const angle = angleTo(drone.x, drone.y, drone.target.x, drone.target.y);
      const spread = (Math.random() - 0.5) * 0.1;
      const bulletSpeed = 14;
      const dmg = 25;
      damageEnemy(drone.target, dmg, drone.x, drone.y);
      emitMuzzleFlash(drone.x, drone.y, angle + spread);
      triggerCannonImpact(drone.target.x, drone.target.y);
      playCannonFire();
      drone.fireCooldown = 8;
      break;
    }
    case 'hellfire': {
      if (drone.hellfireAmmo <= 0) {
        drone.state  = 'returning';
        drone.target = null;
        return;
      }
      const angle = angleTo(drone.x, drone.y, drone.target.x, drone.target.y);
      // Fire a visual missile (use particle trail)
      const missileData = {
        x: drone.x, y: drone.y,
        targetX: drone.target.x, targetY: drone.target.y,
        frame: 0, maxFrame: 30,
        dmg: 220,
        enemy: drone.target,
      };
      _activeMissiles.push(missileData);
      drone.hellfireAmmo--;
      drone.fireCooldown = 45;
      break;
    }
    case 'jammer': {
      // Jammer weakens enemy accuracy (handled in combat system via getJammerActive)
      drone.jammerActive  = true;
      drone.fireCooldown  = 60;
      break;
    }
  }
}

// ─── Hellfire missiles (drone-launched) ──────────────────────────────────────
const _activeMissiles = [];

function _updateDroneMissiles() {
  for (let i = _activeMissiles.length - 1; i >= 0; i--) {
    const m = _activeMissiles[i];
    m.frame++;
    const t = m.frame / m.maxFrame;
    m.x = lerp(m.x, m.targetX, t * 0.12);
    m.y = lerp(m.y, m.targetY, t * 0.12);
    emitMissileTrail(m.x, m.y);

    if (m.frame >= m.maxFrame) {
      if (m.enemy && m.enemy.alive) {
        damageEnemy(m.enemy, m.dmg, m.x, m.y);
        emitExplosionSmall(m.x, m.y);
        playExplosionSmall();
      }
      _activeMissiles.splice(i, 1);
    }
  }
}

// ─── Jammer radius check ──────────────────────────────────────────────────────
export function isEnemyJammed(enemy) {
  if (!drone.jammerActive || drone.state === 'docked') return false;
  return dist(drone.x, drone.y, enemy.x, enemy.y) <= drone.jammerRadius;
}

// ─── Damage drone ─────────────────────────────────────────────────────────────
export function damageDrone(amount) {
  if (drone.state === 'docked') return;
  drone.hp -= amount;
  drone.hitFlash = 1.0;
  if (drone.hp <= 0) {
    drone.alive  = false;
    drone.state  = 'destroyed';
    emitExplosionSmall(drone.x, drone.y);
    playExplosionSmall();
  }
}

// ─── Nearest enemy helper ─────────────────────────────────────────────────────
function _findNearestEnemy() {
  let nearest = null, nearestDist = Infinity;
  for (const e of getEnemies()) {
    if (!e.alive || e.dying) continue;
    const d = dist(drone.x, drone.y, e.x, e.y);
    if (d < nearestDist) { nearest = e; nearestDist = d; }
  }
  return nearest;
}

// ─── Full update (call from game loop) ───────────────────────────────────────
export function updateDroneSystem(dt) {
  updateDrone(dt);
  _updateDroneMissiles();
}

// ─── Render ───────────────────────────────────────────────────────────────────
export function renderDrone(ctx) {
  if (!droneInitialized || drone.state === 'docked' || !drone.alive) return;
  if (!isVisible(drone.x, drone.y, 30)) return;

  const night = isNightTime();
  ctx.save();
  ctx.translate(drone.x, drone.y);
  ctx.rotate(drone.angle);

  // Night engine glow
  if (night && drone.engineGlow > 0.3) {
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 22);
    glow.addColorStop(0, `rgba(0,200,255,${drone.engineGlow * 0.3})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }

  // Body — hexagonal drone shape
  const r = CONFIG.DRONE.SIZE;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 6;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();

  // Color by module
  const bodyColor = drone.module === 'jammer'   ? '#00ffaa'
                  : drone.module === 'hellfire'  ? '#ff6622'
                  : CONFIG.DRONE.COLOR;

  ctx.fillStyle   = drone.hitFlash > 0 ? `rgba(255,80,20,${drone.hitFlash * 0.7 + 0.3})` : bodyColor;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth   = 1;
  ctx.stroke();

  // Rotor arms (4 diagonal lines)
  ctx.strokeStyle = '#88aacc';
  ctx.lineWidth   = 1.2;
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI * 0.5 * i) + Math.PI * 0.25;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.lineTo(Math.cos(a) * (r + 7), Math.sin(a) * (r + 7));
    ctx.stroke();
    // Rotor disk
    ctx.beginPath();
    ctx.arc(Math.cos(a) * (r + 7), Math.sin(a) * (r + 7), 3.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(200,220,255,0.5)';
    ctx.fill();
  }

  // Module indicator dot
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
  ctx.fillStyle = bodyColor === CONFIG.DRONE.COLOR ? '#00e5ff' : bodyColor;
  ctx.fill();

  // Engine exhaust (rear)
  const exhaustAlpha = drone.engineGlow * 0.6;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const exhaustGrad = ctx.createRadialGradient(-r - 3, 0, 0, -r - 3, 0, 8);
  exhaustGrad.addColorStop(0, `rgba(100,180,255,${exhaustAlpha})`);
  exhaustGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = exhaustGrad;
  ctx.beginPath();
  ctx.arc(-r - 3, 0, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();

  ctx.restore();

  // Jammer radius ring
  if (drone.jammerActive) {
    ctx.save();
    ctx.globalAlpha = 0.12 + 0.06 * Math.sin(drone.thrusterPhase * 0.5);
    ctx.strokeStyle = '#00ffaa';
    ctx.lineWidth   = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(drone.x, drone.y, drone.jammerRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Attacking: line from drone to target
  if (drone.target && drone.target.alive && drone.state === 'attacking') {
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth   = 0.8;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(drone.x, drone.y);
    ctx.lineTo(drone.target.x, drone.target.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Render hellfire missiles
  for (const m of _activeMissiles) {
    ctx.save();
    const angle = Math.atan2(m.targetY - m.y, m.targetX - m.x);
    ctx.translate(m.x, m.y);
    ctx.rotate(angle);
    ctx.fillStyle = '#ff8833';
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, 2.5);
    ctx.lineTo(-5, -2.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

// ─── HUD state getters ────────────────────────────────────────────────────────
export function getDroneState()   { return drone.state; }
export function getDroneModule()  { return drone.module; }
export function getDroneHP()      { return drone.hp; }
export function getDroneMaxHP()   { return drone.maxHp; }
export function getDroneAlive()   { return drone.alive; }
export function getDroneTarget()  { return drone.target; }
export function getDroneHellfireAmmo() { return drone.hellfireAmmo; }
export function getDrone()        { return drone; }

// END FILE

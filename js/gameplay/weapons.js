// FILE: js/gameplay/weapons.js

import { CONFIG, WEAPON_DEFS, clamp, dist, angleDiff, lerp } from '../core/config.js';
import {
  isMouseLeftDown, isMouseLeftJustDown, isMouseLeftJustUp,
  getMouseWorld, onWeaponSwitch,
} from '../core/input.js';
import { shakeByProfile, shake, cinematicPanTo, returnToPlayer, isCinematic } from '../core/camera.js';
import { getPlayer, getPlayerX, getPlayerY, getPlayerAngle, triggerVLSFlash, fireTurretFlash, addScore } from './player.js';
import { getViewport, setTimeScale } from '../core/engine.js';
import {
  triggerCannonImpact, triggerBrahmosImpact, triggerTorpedoImpact, triggerAgni5Impact,
  renderCannonTracer, renderBrahmosMissile, renderTorpedoShadow, renderEnemyMissile,
  renderICBMReticle, createAgni5Reentry, triggerSonarPing,
} from '../rendering/effects.js';
import {
  playCannonFire, playBrahmosLaunch, playTorpedoLaunch, playAgni5Launch,
  playAgni5Warning, playWeaponSwitch, playWeaponDeny, playWeaponEmpty,
  playSonarPing,
} from '../core/audio.js';
import {
  triggerWeaponFlash, showWeaponNotification, showKillBanner, addScorePopup,
  triggerScreenFlash,
} from '../rendering/post-processing.js';
import { emitMuzzleFlash } from '../world/particles.js';

// ─── Weapon State ─────────────────────────────────────────────────────────────
const weaponState = {
  current:   0,  // slot index 0-3
  slots: [
    { id: 'cannon',  ammo: Infinity, cooldown: 0, def: null },
    { id: 'brahmos', ammo: 8,        cooldown: 0, def: null },
    { id: 'torpedo', ammo: 5,        cooldown: 0, def: null },
    { id: 'agni5',   ammo: 2,        cooldown: 0, def: null },
  ],

  // Agni-5 launch sequence state machine
  agni5: {
    phase: 'idle',  // 'idle' | 'launch' | 'flight' | 'impact' | 'aftermath'
    frame: 0,
    targetX: 0, targetY: 0,
    reentryId: null,
  },
};

// Active projectiles
const projectiles = [];

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initWeapons(brahmoAmmo, torpedoAmmo, agniAmmo) {
  // Apply loadout ammo
  weaponState.slots[1].ammo = brahmoAmmo ?? CONFIG.WEAPONS.BRAHMOS.ammo;
  weaponState.slots[2].ammo = torpedoAmmo ?? CONFIG.WEAPONS.TORPEDO.ammo;
  weaponState.slots[3].ammo = agniAmmo    ?? CONFIG.WEAPONS.AGNI5.ammo;

  // Bind weapon defs
  const keys = ['cannon', 'brahmos', 'torpedo', 'agni5'];
  for (let i = 0; i < 4; i++) {
    weaponState.slots[i].def = Object.values(CONFIG.WEAPONS).find(w => w.id === keys[i]);
    weaponState.slots[i].cooldown = 0;
  }
  weaponState.slots[0].ammo = Infinity;
  weaponState.current = 0;
  projectiles.length  = 0;

  // Register weapon switch handler
  onWeaponSwitch((slotIndex, direction) => {
    if (weaponState.agni5.phase !== 'idle') return;
    if (slotIndex !== null && slotIndex !== undefined && direction === undefined) {
      _switchToSlot(slotIndex);
    } else if (direction !== undefined) {
      _cycleWeapon(direction);
    }
  });
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateWeapons(dt, enemies, damageEntityFn) {
  // Agni-5 sequence takes control
  if (weaponState.agni5.phase !== 'idle') {
    _updateAgni5Sequence(dt, enemies, damageEntityFn);
    return;
  }

  // Tick cooldowns
  for (const slot of weaponState.slots) {
    if (slot.cooldown > 0) slot.cooldown--;
  }

  // Fire input
  const slot = weaponState.slots[weaponState.current];
  const def  = slot.def;
  const mouse = getMouseWorld();
  const fire  = def.holdToFire ? isMouseLeftDown() : isMouseLeftJustDown();

  if (fire) {
    _tryFire(slot, def, mouse, damageEntityFn);
  }

  // Update projectiles
  _updateProjectiles(dt, enemies, damageEntityFn);
}

// ─── Fire ─────────────────────────────────────────────────────────────────────
function _tryFire(slot, def, mouse, damageEntityFn) {
  // Cooldown check
  if (slot.cooldown > 0) {
    playWeaponDeny();
    return;
  }
  // Ammo check
  if (slot.ammo <= 0) {
    playWeaponEmpty();
    return;
  }

  const px = getPlayerX(), py = getPlayerY();
  const pAngle = getPlayerAngle();
  const angle  = Math.atan2(mouse.y - py, mouse.x - px);

  switch (def.id) {
    case 'cannon':   _fireCannon(px, py, angle, def);    break;
    case 'brahmos':  _fireBrahmos(px, py, angle, def);   break;
    case 'torpedo':  _fireTorpedo(px, py, angle, def);   break;
    case 'agni5':    _startAgni5(mouse.x, mouse.y, def); break;
  }

  // Consume ammo
  if (slot.ammo !== Infinity) slot.ammo--;
  slot.cooldown = def.cooldown;

  // Trigger HUD weapon flash
  triggerWeaponFlash(weaponState.current);
}

// ─── Cannon ───────────────────────────────────────────────────────────────────
function _fireCannon(px, py, angle, def) {
  // Spawn from turret tip
  const offset = 55;
  const sx = px + Math.cos(angle) * offset;
  const sy = py + Math.sin(angle) * offset;

  projectiles.push({
    type: 'cannon',
    x: sx, y: sy,
    vx: Math.cos(angle) * def.speed,
    vy: Math.sin(angle) * def.speed,
    angle,
    dmg:  def.damage,
    blast: def.blastRadius,
    range: def.range,
    traveled: 0,
    trail: [{ x: sx, y: sy }],
    alive: true,
  });

  shakeByProfile('CANNON_FIRE');
  playCannonFire();
  emitMuzzleFlash(sx, sy, angle);
  fireTurretFlash(0);
}

// ─── BrahMos ──────────────────────────────────────────────────────────────────
function _fireBrahmos(px, py, angle, def) {
  const offset = 30;

  projectiles.push({
    type: 'brahmos',
    x: px + Math.cos(angle) * offset,
    y: py + Math.sin(angle) * offset,
    vx: Math.cos(angle) * def.speed,
    vy: Math.sin(angle) * def.speed,
    angle,
    dmg:    def.damage,
    blast:  def.blastRadius,
    range:  def.range,
    traveled: 0,
    alive:  true,
  });

  triggerVLSFlash();
  shakeByProfile('BRAHMOS_FIRE');
  playBrahmosLaunch();
}

// ─── Torpedo ──────────────────────────────────────────────────────────────────
function _fireTorpedo(px, py, angle, def) {
  const offset = 20;

  projectiles.push({
    type: 'torpedo',
    x: px + Math.cos(angle) * offset,
    y: py + Math.sin(angle) * offset,
    vx: Math.cos(angle) * def.speed,
    vy: Math.sin(angle) * def.speed,
    angle,
    dmg:    def.damage,
    blast:  def.blastRadius,
    range:  def.range,
    traveled: 0,
    alive:  true,
  });

  shakeByProfile('TORPEDO_FIRE');
  playTorpedoLaunch();
}

// ─── Agni-5 launch sequence ───────────────────────────────────────────────────
function _startAgni5(targetX, targetY, def) {
  weaponState.agni5.phase   = 'launch';
  weaponState.agni5.frame   = 0;
  weaponState.agni5.targetX = targetX;
  weaponState.agni5.targetY = targetY;

  triggerVLSFlash();
  shakeByProfile('AGNI5_LAUNCH');
  playAgni5Launch();
}

function _updateAgni5Sequence(dt, enemies, damageEntityFn) {
  const a = weaponState.agni5;
  const def = Object.values(CONFIG.WEAPONS).find(w => w.id === 'agni5');
  a.frame++;

  switch (a.phase) {
    case 'launch':
      // Frames 1-30: missile visually rises from ship
      if (a.frame >= def.launchFrames) {
        a.phase = 'flight';
        a.frame = 0;
        // Camera pan to target
        cinematicPanTo(a.targetX, a.targetY, 90, 0.9);
        playAgni5Warning();
      }
      break;

    case 'flight':
      // Frames 1-150: countdown at target, camera already moving there
      if (a.frame >= def.flightFrames) {
        a.phase = 'impact';
        a.frame = 0;
        // Create visual re-entry projectile
        a.reentryId = createAgni5Reentry(a.targetX, a.targetY);
      }
      break;

    case 'impact':
      if (a.frame >= def.impactFrames) {
        // Screen flash
        triggerScreenFlash(0.7, '#ffffff');
        shakeByProfile('HIT_AGNI5');

        // Damage all enemies in radius
        const blastR = def.blastRadius;
        let killCount = 0;
        if (damageEntityFn) {
          killCount = damageEntityFn(a.targetX, a.targetY, def.damage, blastR);
        }

        triggerAgni5Impact(a.targetX, a.targetY, []);
        setTimeScale(def.slowmoFactor);

        // Score
        const bonusPoints = killCount * 500;
        addScore(bonusPoints);

        // Banner
        if (killCount > 0) {
          showKillBanner(
            `AGNI-5 STRIKE`,
            `${killCount} TARGET${killCount > 1 ? 'S' : ''} DESTROYED   +${bonusPoints}`
          );
        }

        a.phase = 'aftermath';
        a.frame = 0;
      }
      break;

    case 'aftermath':
      // After slowmo duration, restore + return camera
      if (a.frame === def.slowmoDuration + 10) {
        setTimeScale(1.0);
        returnToPlayer(90);
      }
      if (a.frame >= def.aftermathFrames) {
        a.phase = 'idle';
        a.frame = 0;
      }
      break;
  }
}

// ─── Projectile update ────────────────────────────────────────────────────────
function _updateProjectiles(dt, enemies, damageEntityFn) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    if (!p.alive) { projectiles.splice(i, 1); continue; }

    const prevX = p.x, prevY = p.y;
    p.x += p.vx;
    p.y += p.vy;
    p.traveled += Math.sqrt(p.vx * p.vx + p.vy * p.vy);

    // Cannon trail
    if (p.type === 'cannon') {
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 5) p.trail.shift();
    }

    // Torpedo: update angle from velocity
    if (p.type === 'torpedo') {
      p.angle = Math.atan2(p.vy, p.vx);
    }

    // Range check
    if (p.traveled > p.range) {
      p.alive = false;
      if (p.type === 'brahmos') triggerCannonImpact(p.x, p.y); // small splash
      continue;
    }

    // World bounds
    if (p.x < 0 || p.x > CONFIG.WORLD_WIDTH || p.y < 0 || p.y > CONFIG.WORLD_HEIGHT) {
      p.alive = false;
      continue;
    }

    // Hit detection against enemies
    let hit = false;
    if (enemies && damageEntityFn) {
      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        const d = dist(p.x, p.y, enemy.x, enemy.y);
        const hitR = enemy.size + (p.type === 'cannon' ? 3 : 8);

        if (d <= hitR) {
          // Direct hit
          _onProjectileHit(p, enemy, damageEntityFn);
          hit = true;
          break;
        }

        // Blast radius (brahmos/torpedo — area hit)
        if (p.type !== 'cannon' && d <= p.blast) {
          const falloff = 1 - (d / p.blast);
          const aoe     = Math.round(p.dmg * falloff * 0.5);
          if (aoe > 10) {
            damageEntityFn(null, null, aoe, 0, enemy);
          }
        }
      }
    }

    if (hit) {
      projectiles.splice(i, 1);
    }
  }
}

function _onProjectileHit(p, enemy, damageEntityFn) {
  p.alive = false;
  if (damageEntityFn) damageEntityFn(p.x, p.y, p.dmg, p.blast, enemy);

  switch (p.type) {
    case 'cannon':
      triggerCannonImpact(p.x, p.y);
      shakeByProfile('HIT_CANNON');
      break;
    case 'brahmos':
      triggerBrahmosImpact(p.x, p.y);
      shakeByProfile('HIT_BRAHMOS');
      break;
    case 'torpedo':
      triggerTorpedoImpact(p.x, p.y, enemy);
      shakeByProfile('HIT_TORPEDO');
      break;
  }
}

// ─── Weapon switch ────────────────────────────────────────────────────────────
function _switchToSlot(index) {
  if (index < 0 || index > 3) return;
  if (index === weaponState.current) return;
  weaponState.current = index;
  const def = weaponState.slots[index].def;
  if (def) {
    showWeaponNotification(def.name);
    playWeaponSwitch();
  }
}

function _cycleWeapon(direction) {
  const next = ((weaponState.current + direction) + 4) % 4;
  _switchToSlot(next);
}

// ─── Render ───────────────────────────────────────────────────────────────────
export function renderProjectiles(ctx) {
  for (const p of projectiles) {
    if (!p.alive) continue;
    switch (p.type) {
      case 'cannon':
        renderCannonTracer(ctx, p.x, p.y, p.trail);
        break;
      case 'brahmos':
        renderBrahmosMissile(ctx, p.x, p.y, p.angle);
        break;
      case 'torpedo':
        renderTorpedoShadow(ctx, p.x, p.y, p.angle);
        break;
    }
  }
}

export function renderWeaponOverlays(ctx, sw, sh) {
  const slot  = weaponState.slots[weaponState.current];
  const def   = slot?.def;
  const mouse = getMouseWorld();

  // ICBM reticle
  if (def?.id === 'agni5' && weaponState.agni5.phase === 'idle') {
    const range = def.blastRadius;
    renderICBMReticle(ctx, mouse.x, mouse.y, range, 1, performance.now() / 1000,
      slot.ammo > 0 && slot.cooldown <= 0);
  }

  // Agni-5 flight phase — countdown text
  if (weaponState.agni5.phase === 'flight') {
    const a = weaponState.agni5;
    const maxF = CONFIG.WEAPONS.AGNI5.flightFrames;
    const remaining = Math.ceil((maxF - a.frame) / 60);
    const countdown = Math.max(1, remaining);

    // Pulsing reticle at target (screen-space)
    renderICBMReticle(ctx, a.targetX, a.targetY,
      CONFIG.WEAPONS.AGNI5.blastRadius, 1, performance.now() / 1000, true);

    // Countdown text drawn in world-space (caller wraps in camera transform)
    ctx.save();
    ctx.font        = 'bold 22px "Courier New"';
    ctx.textAlign   = 'center';
    ctx.fillStyle   = `rgba(255,60,20,${0.85 + 0.15 * Math.sin(performance.now() * 0.01)})`;
    ctx.shadowColor = '#ff4422';
    ctx.shadowBlur  = 15;
    ctx.fillText(`IMPACT IN ${countdown}`, a.targetX, a.targetY - CONFIG.WEAPONS.AGNI5.blastRadius - 20);
    ctx.restore();
  }
}

// ─── Enemy projectile spawn ───────────────────────────────────────────────────
export function spawnEnemyProjectile(x, y, vx, vy, dmg, type = 'bullet') {
  projectiles.push({
    type:      'enemy_' + type,
    x, y, vx, vy,
    angle:     Math.atan2(vy, vx),
    dmg,
    blast:     type === 'missile' ? 30 : 5,
    range:     type === 'missile' ? 900 : 700,
    traveled:  0,
    alive:     true,
    trail:     [{ x, y }],
    homing:    type === 'missile',
    homingStrength: 0.04,
  });
}

export function updateEnemyProjectiles(dt, player, onHitPlayer) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    if (!p.type.startsWith('enemy_') || !p.alive) continue;

    // Homing (enemy missiles)
    if (p.homing && player) {
      const dx    = player.x - p.x;
      const dy    = player.y - p.y;
      const tAngle = Math.atan2(dy, dx);
      const delta  = angleDiff(p.angle, tAngle);
      p.angle += clamp(delta, -p.homingStrength, p.homingStrength);
      p.vx    = Math.cos(p.angle) * Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      p.vy    = Math.sin(p.angle) * Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    }

    p.x += p.vx;
    p.y += p.vy;
    p.traveled += Math.sqrt(p.vx * p.vx + p.vy * p.vy);

    if (p.type === 'enemy_bullet') {
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 4) p.trail.shift();
    }

    // Range / bounds
    if (p.traveled > p.range ||
        p.x < 0 || p.x > CONFIG.WORLD_WIDTH ||
        p.y < 0 || p.y > CONFIG.WORLD_HEIGHT) {
      p.alive = false;
      projectiles.splice(i, 1);
      continue;
    }

    // Hit player
    if (player && dist(p.x, p.y, player.x, player.y) < CONFIG.PLAYER.SIZE * 0.55) {
      p.alive = false;
      if (onHitPlayer) onHitPlayer(p.dmg, p.x, p.y, p.type);
      triggerCannonImpact(p.x, p.y);
      projectiles.splice(i, 1);
    }
  }
}

export function renderEnemyProjectiles(ctx) {
  for (const p of projectiles) {
    if (!p.type.startsWith('enemy_') || !p.alive) continue;
    if (p.type === 'enemy_bullet') {
      renderCannonTracer(ctx, p.x, p.y, p.trail);
    } else if (p.type === 'enemy_missile') {
      renderEnemyMissile(ctx, p.x, p.y, p.angle);
    }
  }
}

// ─── Getters ──────────────────────────────────────────────────────────────────
export function getCurrentWeaponSlot() { return weaponState.current; }
export function getWeaponSlots()       { return weaponState.slots; }
export function getAgni5Phase()        { return weaponState.agni5.phase; }
export function getProjectiles()       { return projectiles; }

// END FILE

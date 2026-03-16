// FILE: js/world/islands.js

import { CONFIG, dist, clamp } from '../core/config.js';
import { getVisibleWorldRect, isVisible } from '../core/camera.js';
import { getAmbientLight, getShadowAngle, getTimeOfDay } from './environment.js';
import { emitExplosionSmall, emitExplosionBrahmos } from './particles.js';
import { playExplosionSmall } from '../core/audio.js';

// ─── Island State ─────────────────────────────────────────────────────────────
const islands = [];

// ─── Structure types ──────────────────────────────────────────────────────────
const STRUCTURE_TYPES = {
  GUN_EMPLACEMENT: {
    id: 'gun',
    name: 'GUN EMPLACEMENT',
    hp: 400,
    radius: 18,
    color: '#556655',
    fireRate: 90,
    shotDmg: 45,
    shotSpeed: 12,
    shotRange: 500,
    score: 200,
  },
  SAM_SITE: {
    id: 'sam',
    name: 'SAM SITE',
    hp: 300,
    radius: 15,
    color: '#556644',
    fireRate: 180,
    shotDmg: 80,
    shotSpeed: 14,
    shotRange: 600,
    score: 300,
    interceptsMissiles: true,
  },
  RADAR_TOWER: {
    id: 'radar',
    name: 'RADAR TOWER',
    hp: 200,
    radius: 12,
    color: '#445566',
    fireRate: 0,
    shotDmg: 0,
    shotSpeed: 0,
    shotRange: 0,
    score: 150,
    boostsEnemyAccuracy: true,
  },
  BARRACKS: {
    id: 'barracks',
    name: 'BARRACKS',
    hp: 500,
    radius: 22,
    color: '#5a5040',
    fireRate: 0,
    shotDmg: 0,
    shotSpeed: 0,
    shotRange: 0,
    score: 250,
    missionObjective: true,
  },
};

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initIslands(missionStructures) {
  islands.length = 0;

  for (const cfg of CONFIG.ISLANDS) {
    const isl = _buildIsland(cfg);
    islands.push(isl);
  }

  // Assign structures to mission-designated islands
  _assignMissionStructures(missionStructures || 0);
}

function _buildIsland(cfg) {
  // Generate terrain polygon (irregular shape around center)
  const vertCount = 10 + Math.floor(Math.random() * 6);
  const verts = [];
  for (let i = 0; i < vertCount; i++) {
    const angle = (Math.PI * 2 * i) / vertCount;
    const r     = cfg.radius * (0.75 + Math.random() * 0.5);
    verts.push({
      x: cfg.x + Math.cos(angle) * r,
      y: cfg.y + Math.sin(angle) * r,
    });
  }

  // Interior terrain details (rock clusters, vegetation patches)
  const details = [];
  const detailCount = 4 + Math.floor(Math.random() * 6);
  for (let i = 0; i < detailCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const r     = Math.random() * cfg.radius * 0.6;
    details.push({
      x:    cfg.x + Math.cos(angle) * r,
      y:    cfg.y + Math.sin(angle) * r,
      r:    4 + Math.random() * 12,
      type: Math.random() > 0.5 ? 'rock' : 'veg',
    });
  }

  // Beach ring (slightly larger, sandy color)
  const beachVerts = verts.map(v => {
    const dx = v.x - cfg.x, dy = v.y - cfg.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const extra = 6 + Math.random() * 10;
    return {
      x: cfg.x + (dx / len) * (len + extra),
      y: cfg.y + (dy / len) * (len + extra),
    };
  });

  return {
    x:          cfg.x,
    y:          cfg.y,
    radius:     cfg.radius,
    verts,
    beachVerts,
    details,
    structures: [],
    seed:       Math.random() * 1000,
  };
}

function _assignMissionStructures(count) {
  if (count <= 0) return;

  // Pick islands that have cfg.structures > 0
  const eligible = islands.filter((_, i) => CONFIG.ISLANDS[i]?.structures > 0);
  if (eligible.length === 0) return;

  let placed = 0;
  const types = [
    STRUCTURE_TYPES.GUN_EMPLACEMENT,
    STRUCTURE_TYPES.SAM_SITE,
    STRUCTURE_TYPES.BARRACKS,
    STRUCTURE_TYPES.RADAR_TOWER,
  ];

  for (const isl of eligible) {
    if (placed >= count) break;

    const structCount = Math.min(count - placed, 2);
    for (let i = 0; i < structCount; i++) {
      const type  = types[Math.floor(Math.random() * types.length)];
      const angle = (Math.PI * 2 * i) / structCount + Math.random() * 0.8;
      const r     = isl.radius * 0.45 + Math.random() * isl.radius * 0.25;

      isl.structures.push({
        type:       { ...type },
        x:          isl.x + Math.cos(angle) * r,
        y:          isl.y + Math.sin(angle) * r,
        hp:         type.hp,
        maxHp:      type.hp,
        dead:       false,
        fireCooldown: 0,
        angle:      0,           // turret rotation (gun emplacements)
        fireFlash:  0,
        burnTimer:  0,
        debris:     [],          // post-destruction rubble
        // For objective tracking
        missionObjective: type.missionObjective || type.id === 'gun' || type.id === 'sam',
      });
      placed++;
    }
  }
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateIslands(dt, playerX, playerY, projectilesFn) {
  for (const isl of islands) {
    for (const s of isl.structures) {
      if (s.dead) {
        // Burn timer
        if (s.burnTimer > 0) s.burnTimer--;
        continue;
      }

      s.fireCooldown = Math.max(0, s.fireCooldown - 1);

      // Rotate turret toward player (gun emplacements only)
      if (s.type.id === 'gun' || s.type.id === 'sam') {
        const dx    = playerX - s.x;
        const dy    = playerY - s.y;
        const range = Math.sqrt(dx * dx + dy * dy);

        if (range < s.type.shotRange && s.fireCooldown <= 0) {
          s.angle = Math.atan2(dy, dx);
          s.fireCooldown = s.type.fireRate;
          s.fireFlash    = 8;

          if (projectilesFn) {
            projectilesFn({
              x:    s.x,
              y:    s.y,
              vx:   Math.cos(s.angle) * s.type.shotSpeed,
              vy:   Math.sin(s.angle) * s.type.shotSpeed,
              dmg:  s.type.shotDmg,
              type: s.type.id === 'sam' ? 'missile' : 'bullet',
              fromStructure: true,
            });
          }
        }
      }

      if (s.fireFlash > 0) s.fireFlash--;
    }
  }
}

// ─── Damage a structure ───────────────────────────────────────────────────────
export function damageStructure(islIdx, structIdx, damage) {
  const isl = islands[islIdx];
  if (!isl) return false;
  const s = isl.structures[structIdx];
  if (!s || s.dead) return false;

  s.hp -= damage;
  if (s.hp <= 0) {
    s.hp   = 0;
    s.dead = true;
    s.burnTimer = 180;
    emitExplosionBrahmos(s.x, s.y);
    return true; // destroyed
  }
  return false;
}

export function getStructureAt(wx, wy, radius) {
  for (let ii = 0; ii < islands.length; ii++) {
    const isl = islands[ii];
    for (let si = 0; si < isl.structures.length; si++) {
      const s = isl.structures[si];
      if (s.dead) continue;
      const d = dist(wx, wy, s.x, s.y);
      if (d <= radius + s.type.radius) return { island: ii, structure: si, s };
    }
  }
  return null;
}

export function getIslands() { return islands; }

export function getMissionObjectivesRemaining() {
  let count = 0;
  for (const isl of islands) {
    for (const s of isl.structures) {
      if (!s.dead && s.missionObjective) count++;
    }
  }
  return count;
}

// ─── Collision ────────────────────────────────────────────────────────────────
export function isCollidingWithIsland(wx, wy, r) {
  for (const isl of islands) {
    if (dist(wx, wy, isl.x, isl.y) < isl.radius + r) return true;
  }
  return false;
}

// ─── Render ───────────────────────────────────────────────────────────────────
export function renderIslands(ctx) {
  const rect      = getVisibleWorldRect(200);
  const ambLight  = getAmbientLight();
  const shadowAng = getShadowAngle();
  const tod       = getTimeOfDay();
  const isNight   = (tod === 'NIGHT' || ambLight < 0.35);

  for (const isl of islands) {
    if (isl.x + isl.radius + 80 < rect.left  ||
        isl.x - isl.radius - 80 > rect.right  ||
        isl.y + isl.radius + 80 < rect.top    ||
        isl.y - isl.radius - 80 > rect.bottom) continue;

    _renderIslandBody(ctx, isl, ambLight, shadowAng, isNight, tod);
    _renderStructures(ctx, isl, ambLight, isNight);
  }
}

// ─── Island body ──────────────────────────────────────────────────────────────
function _renderIslandBody(ctx, isl, ambLight, shadowAng, isNight, tod) {
  ctx.save();

  // Beach ring
  ctx.beginPath();
  _tracePolygon(ctx, isl.beachVerts);
  ctx.fillStyle = _tintColor('#c8b882', ambLight, isNight);
  ctx.fill();

  // Terrain base
  ctx.beginPath();
  _tracePolygon(ctx, isl.verts);
  const gradient = ctx.createRadialGradient(
    isl.x - Math.cos(shadowAng) * isl.radius * 0.4,
    isl.y - Math.sin(shadowAng) * isl.radius * 0.4,
    0,
    isl.x, isl.y, isl.radius
  );
  const baseHigh = _tintColor('#5a7a3a', ambLight, isNight);
  const baseLow  = _tintColor('#3a5228', ambLight, isNight);
  gradient.addColorStop(0, baseHigh);
  gradient.addColorStop(1, baseLow);
  ctx.fillStyle = gradient;
  ctx.fill();

  // Edge stroke
  ctx.strokeStyle = _tintColor('#2a4020', ambLight, isNight);
  ctx.lineWidth   = 1.5;
  ctx.stroke();

  // Interior details (rocks, vegetation patches)
  for (const d of isl.details) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    if (d.type === 'rock') {
      ctx.fillStyle = _tintColor('#6a6a5a', ambLight, isNight);
    } else {
      ctx.fillStyle = _tintColor('#3d6030', ambLight, isNight);
    }
    ctx.fill();
  }

  // Shadow overlay (sun-direction shadow on island surface)
  if (!isNight && ambLight > 0.3) {
    const shadowX = isl.x + Math.cos(shadowAng + Math.PI) * isl.radius * 0.5;
    const shadowY = isl.y + Math.sin(shadowAng + Math.PI) * isl.radius * 0.5;
    const shadowGrad = ctx.createRadialGradient(
      shadowX, shadowY, 0,
      shadowX, shadowY, isl.radius * 1.1
    );
    shadowGrad.addColorStop(0, 'rgba(0,0,0,0.18)');
    shadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.beginPath();
    _tracePolygon(ctx, isl.verts);
    ctx.fillStyle = shadowGrad;
    ctx.fill();
  }

  // Elevation highlight (opposite of shadow = lit side)
  if (ambLight > 0.2) {
    const litX = isl.x + Math.cos(shadowAng) * isl.radius * 0.4;
    const litY = isl.y + Math.sin(shadowAng) * isl.radius * 0.4;
    const litGrad = ctx.createRadialGradient(litX, litY, 0, litX, litY, isl.radius * 0.7);
    litGrad.addColorStop(0, `rgba(255,255,200,${0.08 * ambLight})`);
    litGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.beginPath();
    _tracePolygon(ctx, isl.verts);
    ctx.fillStyle = litGrad;
    ctx.fill();
  }

  ctx.restore();
}

// ─── Structures ───────────────────────────────────────────────────────────────
function _renderStructures(ctx, isl, ambLight, isNight) {
  for (const s of isl.structures) {
    if (s.dead) {
      _renderDestroyedStructure(ctx, s, ambLight, isNight);
      continue;
    }
    _renderStructure(ctx, s, ambLight, isNight);
  }
}

function _renderStructure(ctx, s, ambLight, isNight) {
  ctx.save();
  ctx.translate(s.x, s.y);

  const type = s.type;
  const col  = type.color;
  const hp_t = s.hp / s.maxHp;

  // Glow on gun emplacements / SAM at night
  if (isNight && (type.id === 'gun' || type.id === 'sam')) {
    ctx.save();
    const glow = ctx.createRadialGradient(0, 0, type.radius, 0, 0, type.radius * 2.5);
    glow.addColorStop(0, 'rgba(200,50,20,0.12)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, type.radius * 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  switch (type.id) {
    case 'gun':
      _drawGunEmplacement(ctx, s, col, ambLight, isNight);
      break;
    case 'sam':
      _drawSAMSite(ctx, s, col, ambLight, isNight);
      break;
    case 'radar':
      _drawRadarTower(ctx, s, col, ambLight, isNight);
      break;
    case 'barracks':
      _drawBarracks(ctx, s, col, ambLight, isNight);
      break;
  }

  // HP bar (only when partially damaged)
  if (hp_t < 0.9 && hp_t > 0) {
    const bw = type.radius * 2.2;
    const bh = 3;
    const bx = -bw * 0.5;
    const by = -type.radius - 8;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(bx, by, bw, bh);
    const hpColor = hp_t > 0.5 ? '#44ff44' : hp_t > 0.25 ? '#ffaa00' : '#ff3322';
    ctx.fillStyle = hpColor;
    ctx.fillRect(bx, by, bw * hp_t, bh);
  }

  // Muzzle flash
  if (s.fireFlash > 0) {
    const flashAlpha = s.fireFlash / 8;
    ctx.save();
    ctx.rotate(s.angle);
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(type.radius + 5, 0, 0, type.radius + 5, 0, 12);
    grad.addColorStop(0, `rgba(255,240,120,${flashAlpha})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(type.radius + 5, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }

  ctx.restore();
}

function _drawGunEmplacement(ctx, s, col, ambLight, isNight) {
  const r = s.type.radius;

  // Base pad
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = _tintColor('#666655', ambLight, isNight);
  ctx.fill();
  ctx.strokeStyle = _tintColor('#44443a', ambLight, isNight);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Turret body
  ctx.save();
  ctx.rotate(s.angle);
  ctx.fillStyle = _tintColor(col, ambLight, isNight);
  ctx.fillRect(-r * 0.6, -r * 0.35, r * 1.1, r * 0.7);
  // Barrel
  ctx.fillStyle = _tintColor('#333344', ambLight, isNight);
  ctx.fillRect(0, -r * 0.12, r, r * 0.24);
  ctx.restore();

  // Sandbag ring
  ctx.beginPath();
  ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
  ctx.strokeStyle = _tintColor('#887766', ambLight, isNight);
  ctx.lineWidth = 4;
  ctx.stroke();
}

function _drawSAMSite(ctx, s, col, ambLight, isNight) {
  const r = s.type.radius;

  // Base
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = _tintColor('#555544', ambLight, isNight);
  ctx.fill();
  ctx.strokeStyle = _tintColor('#333322', ambLight, isNight);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Launch rails (2 angled tubes)
  ctx.save();
  ctx.rotate(s.angle);
  ctx.fillStyle = _tintColor(col, ambLight, isNight);
  for (let i = -1; i <= 1; i += 2) {
    ctx.save();
    ctx.rotate(i * 0.25);
    ctx.fillRect(0, -r * 0.1, r * 0.95, r * 0.2);
    ctx.restore();
  }
  ctx.restore();

  // Red warning light at night
  if (isNight) {
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() * 0.004);
    ctx.beginPath();
    ctx.arc(0, -r - 3, 3, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,50,20,${0.6 + pulse * 0.4})`;
    ctx.fill();
  }
}

function _drawRadarTower(ctx, s, col, ambLight, isNight) {
  const r = s.type.radius;
  const rotAngle = (Date.now() * 0.002) % (Math.PI * 2);

  // Base
  ctx.fillStyle = _tintColor('#4a5566', ambLight, isNight);
  ctx.fillRect(-r * 0.4, -r * 0.3, r * 0.8, r * 0.6);

  // Tower
  ctx.fillStyle = _tintColor('#556688', ambLight, isNight);
  ctx.fillRect(-3, -r, 6, r);

  // Rotating dish
  ctx.save();
  ctx.translate(0, -r);
  ctx.rotate(rotAngle);
  ctx.strokeStyle = _tintColor('#88aacc', ambLight, isNight);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(r * 0.8, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.8, -0.4, 0.4);
  ctx.stroke();
  ctx.restore();

  // Active light
  if (isNight) {
    ctx.beginPath();
    ctx.arc(0, -r, 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,200,255,0.8)';
    ctx.fill();
  }
}

function _drawBarracks(ctx, s, col, ambLight, isNight) {
  const r = s.type.radius;

  // Building footprint
  ctx.fillStyle = _tintColor('#5a5040', ambLight, isNight);
  ctx.fillRect(-r, -r * 0.65, r * 2, r * 1.3);

  // Roof
  ctx.beginPath();
  ctx.moveTo(-r - 2, -r * 0.65);
  ctx.lineTo(0, -r * 1.3);
  ctx.lineTo(r + 2, -r * 0.65);
  ctx.closePath();
  ctx.fillStyle = _tintColor('#8B3A2A', ambLight, isNight);
  ctx.fill();

  // Windows
  const winAlpha = isNight ? 0.8 : 0.4;
  ctx.fillStyle = `rgba(255,240,160,${winAlpha})`;
  for (let i = -1; i <= 1; i++) {
    ctx.fillRect(i * r * 0.55 - 3, -r * 0.1, 6, 8);
  }

  // Door
  ctx.fillStyle = _tintColor('#3a2a1a', ambLight, isNight);
  ctx.fillRect(-4, r * 0.05, 8, r * 0.55);
}

function _renderDestroyedStructure(ctx, s, ambLight, isNight) {
  ctx.save();
  ctx.translate(s.x, s.y);

  // Rubble
  ctx.fillStyle = _tintColor('#443322', ambLight, isNight);
  ctx.beginPath();
  ctx.arc(0, 0, s.type.radius * 0.8, 0, Math.PI * 2);
  ctx.fill();

  // Debris pieces
  ctx.fillStyle = _tintColor('#553322', ambLight, isNight);
  for (let i = 0; i < 4; i++) {
    const angle = (Math.PI * 2 * i / 4) + 0.3;
    const dr    = s.type.radius * 0.5 + Math.random() * s.type.radius * 0.4;
    ctx.beginPath();
    ctx.arc(
      Math.cos(angle) * dr,
      Math.sin(angle) * dr,
      3 + Math.random() * 4, 0, Math.PI * 2
    );
    ctx.fill();
  }

  // Burning (if burnTimer active)
  if (s.burnTimer > 0) {
    const bt = s.burnTimer / 180;
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, s.type.radius * 1.2);
    grad.addColorStop(0, `rgba(255,120,0,${bt * 0.5})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, s.type.radius * 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function _tracePolygon(ctx, verts) {
  if (verts.length === 0) return;
  ctx.moveTo(verts[0].x, verts[0].y);
  for (let i = 1; i < verts.length; i++) {
    ctx.lineTo(verts[i].x, verts[i].y);
  }
  ctx.closePath();
}

function _tintColor(hex, ambLight, isNight) {
  const clamped = clamp(ambLight, 0.1, 1.0);
  // Parse hex
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  // Apply ambient light and night tint
  const nightTintB = isNight ? 0.8 : 1.0;
  return `rgb(${Math.round(r * clamped)},${Math.round(g * clamped * 0.95)},${Math.round(b * clamped * nightTintB)})`;
}

// END FILE

// FILE: js/rendering/ship-renderer.js

import { CONFIG, clamp, lerp } from '../core/config.js';
import { getAmbientLight, getShadowAngle, isNightTime } from '../world/environment.js';

// ─── Ship type render configs ─────────────────────────────────────────────────
const SHIP_CONFIGS = {
  player: {
    hullLength: 110, hullWidth: 22,
    waterlineRatio: 0.28,
    superstructureTiers: 3,
    turretCount: 2,
    vlsCells: 8,
    radarMast: true,
    flagStern: true,
  },
  patrol: {
    hullLength: 50, hullWidth: 10,
    waterlineRatio: 0.20,
    superstructureTiers: 1,
    turretCount: 1,
    vlsCells: 0,
    radarMast: false,
    flagStern: false,
  },
  destroyer: {
    hullLength: 90, hullWidth: 18,
    waterlineRatio: 0.25,
    superstructureTiers: 2,
    turretCount: 2,
    vlsCells: 4,
    radarMast: true,
    flagStern: false,
  },
  cruiser: {
    hullLength: 115, hullWidth: 22,
    waterlineRatio: 0.27,
    superstructureTiers: 3,
    turretCount: 3,
    vlsCells: 6,
    radarMast: true,
    flagStern: false,
  },
  carrier: {
    hullLength: 200, hullWidth: 42,
    waterlineRatio: 0.20,
    superstructureTiers: 4,
    turretCount: 0,
    vlsCells: 0,
    radarMast: true,
    flagStern: false,
    isCarrier: true,
  },
  submarine: {
    hullLength: 75, hullWidth: 13,
    waterlineRatio: 0.45,
    superstructureTiers: 1,
    turretCount: 0,
    vlsCells: 0,
    radarMast: false,
    flagStern: false,
    isSub: true,
  },
};

// Hull color palettes per ship type
const HULL_COLORS = {
  player:    { main: '#3a5a7a', hi: '#5a7a9a', lo: '#1a3050', deck: '#2a4060', wl: '#8b3a2a' },
  patrol:    { main: '#3a4a3a', hi: '#5a6a4a', lo: '#2a3a2a', deck: '#304030', wl: '#5a3a2a' },
  destroyer: { main: '#5a5a6a', hi: '#7a7a8a', lo: '#3a3a4a', deck: '#4a4a5a', wl: '#6a3a2a' },
  cruiser:   { main: '#4a4a5a', hi: '#6a6a7a', lo: '#2a2a3a', deck: '#3a3a4a', wl: '#5a3020' },
  carrier:   { main: '#4a4a4a', hi: '#6a6a6a', lo: '#2a2a2a', deck: '#555555', wl: '#4a3020' },
  submarine: { main: '#2a3a2a', hi: '#3a5a3a', lo: '#1a2a1a', deck: '#223022', wl: '#1a2a1a' },
};

// ─── Frame-level cache ────────────────────────────────────────────────────────
let _frameAmbient = 1.0;
let _frameShadow  = -0.785;
let _frameNight   = false;

export function beginShipRenderFrame() {
  _frameAmbient = getAmbientLight();
  _frameShadow  = getShadowAngle();
  _frameNight   = isNightTime();
}

// ─── Main draw entry point ────────────────────────────────────────────────────
/**
 * Draw a ship at world position (x, y) with given heading.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} ship  - { x, y, angle, type, hp, maxHp, turrets, vlsFlash, tilt, damageState }
 */
export function drawShip(ctx, ship) {
  const cfg  = SHIP_CONFIGS[ship.type] || SHIP_CONFIGS.player;
  const cols = HULL_COLORS[ship.type]  || HULL_COLORS.player;
  const hp_t = clamp(ship.hp / ship.maxHp, 0, 1);

  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.rotate(ship.angle + (ship.tilt || 0));

  if (cfg.isSub) {
    _drawSubmarineHull(ctx, cfg, cols, hp_t);
  } else if (cfg.isCarrier) {
    _drawCarrierHull(ctx, cfg, cols, hp_t, ship);
  } else {
    _drawStandardHull(ctx, cfg, cols, hp_t, ship);
  }

  ctx.restore();

  // Running lights (drawn separately — no rotation needed for glow)
  if (_frameNight || _frameAmbient < 0.55) {
    drawRunningLights(ctx, ship);
  }
}

// ─── Standard hull ────────────────────────────────────────────────────────────
function _drawStandardHull(ctx, cfg, cols, hp_t, ship) {
  const hl = cfg.hullLength * 0.5;
  const hw = cfg.hullWidth  * 0.5;
  const wl = cfg.waterlineRatio * cfg.hullWidth; // waterline depth

  // ── Shadow on water ────────────────────────────────────────────────────────
  if (!_frameNight && _frameAmbient > 0.3) {
    const sOff = 8 * _frameAmbient;
    const sAng = _frameShadow;
    ctx.save();
    ctx.translate(Math.cos(sAng) * sOff, Math.sin(sAng) * sOff);
    ctx.globalAlpha = 0.18 * _frameAmbient;
    ctx.fillStyle   = '#000022';
    _hullPath(ctx, hl, hw);
    ctx.fill();
    ctx.restore();
  }

  // ── Waterline (red-brown below waterline) ──────────────────────────────────
  ctx.save();
  ctx.beginPath();
  ctx.rect(-hl, hw - wl, hl * 2, wl + 2);
  ctx.clip();
  ctx.fillStyle = _shade(cols.wl, _frameAmbient);
  _hullPath(ctx, hl, hw);
  ctx.fill();
  ctx.restore();

  // ── Main hull gradient ─────────────────────────────────────────────────────
  const hullGrad = ctx.createLinearGradient(0, -hw, 0, hw - wl);
  hullGrad.addColorStop(0,   _shade(cols.hi, _frameAmbient));
  hullGrad.addColorStop(0.4, _shade(cols.main, _frameAmbient));
  hullGrad.addColorStop(1,   _shade(cols.lo, _frameAmbient));
  ctx.fillStyle = hullGrad;
  ctx.save();
  ctx.beginPath();
  ctx.rect(-hl, -hw, hl * 2, hw * 2 - wl);
  ctx.clip();
  _hullPath(ctx, hl, hw);
  ctx.fill();
  ctx.restore();

  // ── Hull edge ─────────────────────────────────────────────────────────────
  _hullPath(ctx, hl, hw);
  ctx.strokeStyle = _shade('#0a1428', _frameAmbient * 0.8);
  ctx.lineWidth   = 1.2;
  ctx.stroke();

  // ── Deck ──────────────────────────────────────────────────────────────────
  const dw = hw * 0.7;
  const deckGrad = ctx.createLinearGradient(0, -dw, 0, dw);
  deckGrad.addColorStop(0, _shade(cols.hi, _frameAmbient));
  deckGrad.addColorStop(1, _shade(cols.deck, _frameAmbient * 0.85));
  ctx.fillStyle = deckGrad;
  ctx.beginPath();
  _deckPath(ctx, hl, dw);
  ctx.fill();

  // Deck panel lines
  ctx.strokeStyle = _shade('#111122', _frameAmbient * 0.6);
  ctx.lineWidth   = 0.5;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-hl * 0.85, (i / 3) * dw * 0.8);
    ctx.lineTo( hl * 0.75, (i / 3) * dw * 0.8);
    ctx.stroke();
  }

  // ── VLS cells ─────────────────────────────────────────────────────────────
  if (cfg.vlsCells > 0) {
    _drawVLSCells(ctx, cfg, cols, ship);
  }

  // ── Superstructure ────────────────────────────────────────────────────────
  _drawSuperstructure(ctx, cfg, cols, ship);

  // ── Turrets ───────────────────────────────────────────────────────────────
  if (cfg.turretCount > 0 && ship.turrets) {
    _drawTurrets(ctx, cfg, cols, ship);
  }

  // ── Radar mast ────────────────────────────────────────────────────────────
  if (cfg.radarMast) {
    _drawRadarMast(ctx, cfg, cols);
  }

  // ── Flag at stern ─────────────────────────────────────────────────────────
  if (cfg.flagStern) {
    _drawFlag(ctx, hl);
  }

  // ── Damage overlays ───────────────────────────────────────────────────────
  if (hp_t < CONFIG.PLAYER.DAMAGE_FIRE_THRESHOLD) {
    _drawFireDecal(ctx, hl, hw);
  }

  // ── Damage tint (red flash when hit) ──────────────────────────────────────
  if (ship.hitFlash && ship.hitFlash > 0) {
    ctx.globalAlpha = ship.hitFlash * 0.5;
    ctx.fillStyle   = '#ff4422';
    _hullPath(ctx, hl, hw);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

// ─── Carrier hull ─────────────────────────────────────────────────────────────
function _drawCarrierHull(ctx, cfg, cols, hp_t, ship) {
  const hl = cfg.hullLength * 0.5;
  const hw = cfg.hullWidth  * 0.5;
  const wl = cfg.waterlineRatio * cfg.hullWidth;

  // Shadow
  if (!_frameNight && _frameAmbient > 0.3) {
    ctx.save();
    ctx.globalAlpha = 0.15 * _frameAmbient;
    ctx.fillStyle   = '#000022';
    ctx.translate(10, 4);
    _carrierHullPath(ctx, hl, hw);
    ctx.fill();
    ctx.restore();
  }

  // Waterline
  ctx.save();
  ctx.beginPath();
  ctx.rect(-hl, hw - wl, hl * 2, wl + 2);
  ctx.clip();
  ctx.fillStyle = _shade(cols.wl, _frameAmbient);
  _carrierHullPath(ctx, hl, hw);
  ctx.fill();
  ctx.restore();

  // Hull
  const hullGrad = ctx.createLinearGradient(0, -hw, 0, hw);
  hullGrad.addColorStop(0, _shade(cols.hi, _frameAmbient));
  hullGrad.addColorStop(1, _shade(cols.lo, _frameAmbient));
  ctx.fillStyle = hullGrad;
  ctx.save();
  ctx.beginPath();
  ctx.rect(-hl, -hw, hl * 2, hw * 2 - wl);
  ctx.clip();
  _carrierHullPath(ctx, hl, hw);
  ctx.fill();
  ctx.restore();

  _carrierHullPath(ctx, hl, hw);
  ctx.strokeStyle = _shade('#0a0a0a', 0.8);
  ctx.lineWidth   = 1.5;
  ctx.stroke();

  // Flight deck (extends to starboard — offset)
  const deckOffset = hw * 0.25;
  ctx.fillStyle = _shade('#606060', _frameAmbient);
  ctx.fillRect(-hl * 0.98, -hw - deckOffset, hl * 1.96, hw + deckOffset);

  // Runway markings
  ctx.strokeStyle = `rgba(255,255,200,${0.4 * _frameAmbient})`;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(-hl * 0.9, -hw * 0.5 - deckOffset * 0.5);
  ctx.lineTo( hl * 0.9, -hw * 0.5 - deckOffset * 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  // Threshold markings
  for (let i = -4; i <= 4; i++) {
    ctx.fillStyle = `rgba(255,255,200,${0.25 * _frameAmbient})`;
    ctx.fillRect(hl * 0.80, -hw - deckOffset + i * (hw + deckOffset) * 0.22, 6, 3);
    ctx.fillRect(-hl * 0.85, -hw - deckOffset + i * (hw + deckOffset) * 0.22, 6, 3);
  }

  // Island superstructure (starboard side)
  const islandX = hl * 0.15;
  const islandY = -(hw + deckOffset) - 2;
  ctx.fillStyle = _shade(cols.main, _frameAmbient);
  ctx.fillRect(islandX - 10, islandY - 35, 20, 35);

  // Bridge windows
  ctx.fillStyle = `rgba(100,180,220,${0.5 * _frameAmbient})`;
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(islandX - 7 + i * 4, islandY - 28, 3, 5);
  }

  // Mast
  ctx.strokeStyle = _shade('#8a8a8a', _frameAmbient);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(islandX, islandY - 35);
  ctx.lineTo(islandX, islandY - 55);
  ctx.stroke();

  // Rotating radar
  const radarAngle = (Date.now() * 0.001) % (Math.PI * 2);
  ctx.save();
  ctx.translate(islandX, islandY - 48);
  ctx.rotate(radarAngle);
  ctx.strokeStyle = _shade('#aabbcc', _frameAmbient);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(12, 0);
  ctx.stroke();
  ctx.restore();

  if (ship.hitFlash && ship.hitFlash > 0) {
    ctx.globalAlpha = ship.hitFlash * 0.4;
    ctx.fillStyle   = '#ff4422';
    _carrierHullPath(ctx, hl, hw);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

// ─── Submarine ────────────────────────────────────────────────────────────────
function _drawSubmarineHull(ctx, cfg, cols, hp_t) {
  const hl = cfg.hullLength * 0.5;
  const hw = cfg.hullWidth  * 0.5;

  // Underwater tint (greenish)
  ctx.globalAlpha = 0.45;
  ctx.fillStyle   = _shade(cols.main, _frameAmbient * 0.5);
  ctx.beginPath();
  ctx.ellipse(0, 0, hl, hw, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Conning tower
  ctx.fillStyle = _shade(cols.hi, _frameAmbient * 0.5);
  ctx.fillRect(-8, -hw - 6, 16, 8);

  // Periscope
  ctx.strokeStyle = _shade('#445544', _frameAmbient * 0.5);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(4, -hw - 6);
  ctx.lineTo(4, -hw - 14);
  ctx.lineTo(8, -hw - 14);
  ctx.stroke();

  // Propeller wake hint
  ctx.strokeStyle = 'rgba(150,200,230,0.3)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(hl, 0);
  ctx.lineTo(hl + 12, -hw * 0.5);
  ctx.moveTo(hl, 0);
  ctx.lineTo(hl + 12,  hw * 0.5);
  ctx.stroke();
}

// ─── Superstructure ───────────────────────────────────────────────────────────
function _drawSuperstructure(ctx, cfg, cols, ship) {
  const hl     = cfg.hullLength * 0.5;
  const hw     = cfg.hullWidth  * 0.5 * 0.7;
  const tiers  = cfg.superstructureTiers;
  const centerX = hl * 0.05;   // slightly forward of center

  for (let t = 0; t < tiers; t++) {
    const shrink = t * 0.22;
    const tw = hw * (1.0 - shrink);
    const th = (tiers - t) * 5.5 + 3;
    const ty = -(t * 6.5);

    const tierGrad = ctx.createLinearGradient(-tw, ty - th, tw, ty - th);
    const lightSide = Math.cos(_frameShadow) > 0 ? cols.hi : cols.lo;
    const darkSide  = Math.cos(_frameShadow) > 0 ? cols.lo : cols.hi;
    tierGrad.addColorStop(0, _shade(lightSide, _frameAmbient));
    tierGrad.addColorStop(1, _shade(darkSide,  _frameAmbient * 0.75));

    ctx.fillStyle = tierGrad;
    ctx.fillRect(centerX - hl * 0.28 - t * 4, ty - th, (hl * 0.56 + t * 8), th);

    // Windows row on each tier
    const winCount = Math.max(1, 4 - t);
    ctx.fillStyle = `rgba(100,180,220,${0.45 * _frameAmbient + (_frameNight ? 0.25 : 0)})`;
    const winSpacing = (hl * 0.44) / (winCount + 1);
    for (let w = 0; w < winCount; w++) {
      const wx = centerX - hl * 0.20 + w * winSpacing;
      ctx.fillRect(wx, ty - th + 2, 3, 3);
    }

    // Top-tier flag mast antenna
    if (t === tiers - 1) {
      ctx.strokeStyle = _shade('#8a8a9a', _frameAmbient);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(centerX, ty - th);
      ctx.lineTo(centerX, ty - th - 8);
      ctx.stroke();
    }
  }
}

// ─── VLS cells ────────────────────────────────────────────────────────────────
function _drawVLSCells(ctx, cfg, cols, ship) {
  const hl   = cfg.hullLength * 0.5;
  const dw   = cfg.hullWidth * 0.5 * 0.65;
  const n    = cfg.vlsCells;
  const cellW = 5;
  const totalW = n * cellW + (n - 1) * 1;
  const startX = -(totalW * 0.5);
  const startY = -hl * 0.30;

  for (let i = 0; i < n; i++) {
    const cx = startX + i * (cellW + 1);
    const isFlashing = ship.vlsFlash && ship.vlsFlash > 0 && (i % 2 === Math.floor(ship.vlsFlash / 3) % 2);

    ctx.fillStyle = isFlashing
      ? `rgba(255,140,0,${0.6 + 0.4 * (ship.vlsFlash % 3) / 3})`
      : _shade('#223344', _frameAmbient);
    ctx.fillRect(startY + cx, -dw * 0.4, cellW, dw * 0.8);
    ctx.strokeStyle = _shade('#445566', _frameAmbient);
    ctx.lineWidth = 0.5;
    ctx.strokeRect(startY + cx, -dw * 0.4, cellW, dw * 0.8);

    if (isFlashing) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const grd = ctx.createRadialGradient(
        startY + cx + cellW * 0.5, 0, 0,
        startY + cx + cellW * 0.5, 0, 14
      );
      grd.addColorStop(0, 'rgba(255,180,0,0.3)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(startY + cx + cellW * 0.5, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }
  }
}

// ─── Turrets ──────────────────────────────────────────────────────────────────
function _drawTurrets(ctx, cfg, cols, ship) {
  const hl  = cfg.hullLength * 0.5;
  const dw  = cfg.hullWidth * 0.5 * 0.7;
  const n   = cfg.turretCount;
  const positions = _getTurretPositions(hl, n);

  ship.turrets.forEach((turret, i) => {
    if (!positions[i]) return;
    const pos = positions[i];

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(turret.angle - ship.angle); // turret angle is absolute

    // Base ring
    ctx.beginPath();
    ctx.arc(0, 0, dw * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = _shade('#223344', _frameAmbient);
    ctx.fill();
    ctx.strokeStyle = _shade('#334455', _frameAmbient);
    ctx.lineWidth = 1;
    ctx.stroke();

    // Turret body
    const tGrad = ctx.createLinearGradient(-dw * 0.3, -dw * 0.3, dw * 0.3, dw * 0.3);
    tGrad.addColorStop(0, _shade(cols.hi, _frameAmbient));
    tGrad.addColorStop(1, _shade(cols.lo, _frameAmbient));
    ctx.fillStyle = tGrad;
    ctx.fillRect(-dw * 0.28, -dw * 0.28, dw * 0.56, dw * 0.56);

    // Barrel
    ctx.fillStyle = _shade('#334455', _frameAmbient);
    ctx.fillRect(0, -dw * 0.08, dw * 0.5, dw * 0.16);

    // Second barrel (only fore turret on destroyers+)
    if (n >= 2 && i === 0) {
      ctx.fillRect(0, -dw * 0.22, dw * 0.45, dw * 0.12);
    }

    // Muzzle flash
    if (turret.flash && turret.flash > 0) {
      const fa = turret.flash / 4;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const fg = ctx.createRadialGradient(dw * 0.5, 0, 0, dw * 0.5, 0, dw * 0.4);
      fg.addColorStop(0, `rgba(255,240,100,${fa})`);
      fg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(dw * 0.5, 0, dw * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }

    ctx.restore();
  });
}

function _getTurretPositions(hl, count) {
  switch (count) {
    case 1: return [{ x:  hl * 0.60, y: 0 }];
    case 2: return [{ x:  hl * 0.65, y: 0 }, { x: -hl * 0.50, y: 0 }];
    case 3: return [{ x:  hl * 0.65, y: 0 }, { x:  hl * 0.15, y: 0 }, { x: -hl * 0.50, y: 0 }];
    default: return [];
  }
}

// ─── Radar mast ───────────────────────────────────────────────────────────────
function _drawRadarMast(ctx, cfg, cols) {
  const hl = cfg.hullLength * 0.5;
  const cx = hl * 0.05;
  const baseH = cfg.superstructureTiers * 6.5;
  const mastH = baseH + 14;

  ctx.strokeStyle = _shade('#8a8a9a', _frameAmbient);
  ctx.lineWidth   = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx, -baseH);
  ctx.lineTo(cx, -mastH);
  ctx.moveTo(cx - 5, -mastH + 4);
  ctx.lineTo(cx + 5, -mastH + 4);
  ctx.stroke();

  // Rotating radar dish
  const radarAngle = (Date.now() * 0.0012) % (Math.PI * 2);
  ctx.save();
  ctx.translate(cx, -mastH);
  ctx.rotate(radarAngle);
  ctx.strokeStyle = _shade('#aabbcc', _frameAmbient);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(8, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 8, -0.5, 0.5);
  ctx.stroke();
  ctx.restore();
}

// ─── Flag ─────────────────────────────────────────────────────────────────────
function _drawFlag(ctx, hl) {
  const t    = Date.now() * 0.004;
  const fWave = Math.sin(t) * 2;

  ctx.strokeStyle = _shade('#cc8800', _frameAmbient);
  ctx.lineWidth   = 1;
  ctx.beginPath();
  ctx.moveTo(-hl * 0.88, 0);
  ctx.lineTo(-hl * 0.88, -10);
  ctx.stroke();

  ctx.fillStyle = _shade('#cc2200', _frameAmbient);
  ctx.beginPath();
  ctx.moveTo(-hl * 0.88, -10);
  ctx.lineTo(-hl * 0.88 + 10, -8 + fWave);
  ctx.lineTo(-hl * 0.88 + 10, -4 + fWave * 0.5);
  ctx.lineTo(-hl * 0.88, -6);
  ctx.closePath();
  ctx.fill();
}

// ─── Running lights ───────────────────────────────────────────────────────────
export function drawRunningLights(ctx, ship) {
  const hl  = (SHIP_CONFIGS[ship.type]?.hullLength || 60) * 0.5;
  const hw  = (SHIP_CONFIGS[ship.type]?.hullWidth  || 14) * 0.5;
  const cos = Math.cos(ship.angle);
  const sin = Math.sin(ship.angle);
  const perp= ship.angle + Math.PI * 0.5;

  // Starboard (green) = right side
  _drawLight(ctx,
    ship.x + cos * hl * 0.6  + Math.cos(perp) * hw * 0.85,
    ship.y + sin * hl * 0.6  + Math.sin(perp) * hw * 0.85,
    '#00ff44', 3, 14
  );

  // Port (red) = left side
  _drawLight(ctx,
    ship.x + cos * hl * 0.6  - Math.cos(perp) * hw * 0.85,
    ship.y + sin * hl * 0.6  - Math.sin(perp) * hw * 0.85,
    '#ff2222', 3, 14
  );

  // White masthead
  _drawLight(ctx,
    ship.x + cos * hl * 0.05,
    ship.y + sin * hl * 0.05,
    '#ffffff', 2.5, 20
  );

  // Stern light (white)
  _drawLight(ctx,
    ship.x - cos * hl * 0.82,
    ship.y - sin * hl * 0.82,
    '#eeeeff', 2, 12
  );
}

function _drawLight(ctx, x, y, color, r, glowR) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(x, y, 0, x, y, glowR);
  glow.addColorStop(0, color + 'cc');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, glowR, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ─── Fire decal ───────────────────────────────────────────────────────────────
function _drawFireDecal(ctx, hl, hw) {
  const t = Date.now() * 0.006;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (let i = 0; i < 3; i++) {
    const fx = (Math.sin(t + i * 2.1) * hl * 0.5);
    const fy = (Math.cos(t * 0.7 + i * 1.4) * hw * 0.5);
    const fr = 8 + Math.sin(t * 1.3 + i) * 3;
    const grad = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
    grad.addColorStop(0, 'rgba(255,180,0,0.4)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

// ─── Hull paths ───────────────────────────────────────────────────────────────
function _hullPath(ctx, hl, hw) {
  ctx.beginPath();
  ctx.moveTo(hl,  0);
  ctx.bezierCurveTo(hl * 0.8, -hw, -hl * 0.6, -hw, -hl, -hw * 0.5);
  ctx.lineTo(-hl, hw * 0.5);
  ctx.bezierCurveTo(-hl * 0.6, hw, hl * 0.8, hw, hl, 0);
  ctx.closePath();
}

function _deckPath(ctx, hl, dw) {
  ctx.beginPath();
  ctx.moveTo(hl * 0.85, 0);
  ctx.bezierCurveTo(hl * 0.7, -dw, -hl * 0.5, -dw, -hl * 0.9, -dw * 0.55);
  ctx.lineTo(-hl * 0.9, dw * 0.55);
  ctx.bezierCurveTo(-hl * 0.5, dw, hl * 0.7, dw, hl * 0.85, 0);
  ctx.closePath();
}

function _carrierHullPath(ctx, hl, hw) {
  ctx.beginPath();
  ctx.moveTo(hl, hw * 0.3);
  ctx.lineTo(hl, -hw * 0.3);
  ctx.bezierCurveTo(hl * 0.6, -hw, -hl * 0.5, -hw, -hl, -hw * 0.6);
  ctx.lineTo(-hl, hw * 0.6);
  ctx.bezierCurveTo(-hl * 0.5, hw, hl * 0.6, hw, hl, hw * 0.3);
  ctx.closePath();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function _shade(hex, ambient) {
  const a = clamp(ambient, 0.1, 1.0);
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${Math.round(r*a)},${Math.round(g*a)},${Math.round(b*a)})`;
}

// ─── Damage state label ────────────────────────────────────────────────────────
export function getDamageState(hp, maxHp) {
  const t = hp / maxHp;
  if (t > CONFIG.PLAYER.DAMAGE_SMOKE_THRESHOLD)    return 'pristine';
  if (t > CONFIG.PLAYER.DAMAGE_FIRE_THRESHOLD)     return 'smoke';
  if (t > CONFIG.PLAYER.DAMAGE_CRITICAL_THRESHOLD) return 'fire';
  return 'critical';
}

// END FILE

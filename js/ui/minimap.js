// FILE: js/ui/minimap.js

import { CONFIG, clamp } from '../core/config.js';
import { getPlayerX, getPlayerY, getPlayerAngle } from '../gameplay/player.js';
import { getEnemies } from '../gameplay/enemies.js';
import { getIslands } from '../world/islands.js';
import { getConvoyShips, getMissionDef } from '../gameplay/missions.js';
import { getFogDensity } from '../world/environment.js';
import { getCameraX, getCameraY, getZoom } from '../core/camera.js';
import { getDroneState, getDrone } from '../gameplay/drones.js';

// ─── State ────────────────────────────────────────────────────────────────────
let scanAngle = 0;
const R     = CONFIG.HUD.MINIMAP_RADIUS;
const SCALE = CONFIG.HUD.MINIMAP_WORLD_SCALE;

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateMinimap(dt) {
  scanAngle = (scanAngle + CONFIG.HUD.SCAN_SPEED) % (Math.PI * 2);
}

// ─── Render ───────────────────────────────────────────────────────────────────
export function renderMinimap(ctx, sw, sh) {
  const cx = CONFIG.HUD.MINIMAP_X;
  const cy = sh - CONFIG.HUD.MINIMAP_Y_OFFSET;

  const px = getPlayerX(), py = getPlayerY();
  const fogDensity = getFogDensity();

  ctx.save();

  // ── Clip to circle ────────────────────────────────────────────────────────
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();

  // ── Background ────────────────────────────────────────────────────────────
  ctx.fillStyle = 'rgba(0,8,20,0.88)';
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // Grid (subtle)
  ctx.strokeStyle = 'rgba(0,80,120,0.18)';
  ctx.lineWidth   = 0.5;
  const gridStep  = R * 0.5;
  for (let gx = -R; gx <= R; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(cx + gx, cy - R);
    ctx.lineTo(cx + gx, cy + R);
    ctx.stroke();
  }
  for (let gy = -R; gy <= R; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(cx - R, cy + gy);
    ctx.lineTo(cx + R, cy + gy);
    ctx.stroke();
  }

  // ── Islands ───────────────────────────────────────────────────────────────
  _drawIslands(ctx, cx, cy, px, py, fogDensity);

  // ── Fog of war gradient ───────────────────────────────────────────────────
  if (fogDensity > 0.1) {
    const fAlpha = fogDensity * 0.55;
    const fog = ctx.createRadialGradient(cx, cy, R * 0.35, cx, cy, R);
    fog.addColorStop(0, `rgba(160,190,200,0)`);
    fog.addColorStop(1, `rgba(160,190,200,${fAlpha})`);
    ctx.fillStyle = fog;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  }

  // ── Scan sweep ────────────────────────────────────────────────────────────
  _drawScanSweep(ctx, cx, cy);

  // ── Convoy ships ─────────────────────────────────────────────────────────
  _drawConvoy(ctx, cx, cy, px, py);

  // ── Enemy contacts ────────────────────────────────────────────────────────
  _drawEnemies(ctx, cx, cy, px, py, fogDensity);

  // ── Drone ─────────────────────────────────────────────────────────────────
  _drawDrone(ctx, cx, cy, px, py);

  // ── Camera viewport box ───────────────────────────────────────────────────
  _drawViewportBox(ctx, cx, cy, px, py);

  // ── Player triangle ───────────────────────────────────────────────────────
  _drawPlayer(ctx, cx, cy);

  // ── Circle border ─────────────────────────────────────────────────────────
  ctx.restore();
  ctx.save();

  // Outer ring
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0,180,220,0.45)';
  ctx.lineWidth   = 1.5;
  ctx.stroke();

  // Inner thin ring
  ctx.beginPath();
  ctx.arc(cx, cy, R - 3, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0,100,160,0.25)';
  ctx.lineWidth   = 0.5;
  ctx.stroke();

  // Cardinal marks
  ctx.fillStyle = 'rgba(0,200,255,0.4)';
  ctx.font = '7px "Courier New"';
  ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - R + 9);
  ctx.fillText('S', cx, cy + R - 3);
  ctx.textAlign = 'right';
  ctx.fillText('W', cx - R + 6, cy + 3);
  ctx.textAlign = 'left';
  ctx.fillText('E', cx + R - 3, cy + 3);

  // RADAR label
  ctx.font      = '8px "Courier New"';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,229,255,0.35)';
  ctx.fillText('RADAR', cx, cy + R + 13);

  ctx.restore();
}

// ─── Islands ──────────────────────────────────────────────────────────────────
function _drawIslands(ctx, cx, cy, px, py, fogDensity) {
  const islands = getIslands();
  for (const isl of islands) {
    const mx = cx + (isl.x - px) * SCALE;
    const my = cy + (isl.y - py) * SCALE;
    const mr = Math.max(2, isl.radius * SCALE);
    if (mx < cx - R - mr || mx > cx + R + mr || my < cy - R - mr || my > cy + R + mr) continue;

    ctx.fillStyle   = 'rgba(40,80,40,0.65)';
    ctx.strokeStyle = 'rgba(60,120,60,0.5)';
    ctx.lineWidth   = 0.5;
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Structure dots
    for (const s of isl.structures) {
      if (s.dead) continue;
      const sx = cx + (s.x - px) * SCALE;
      const sy = cy + (s.y - py) * SCALE;
      ctx.fillStyle = '#ff6644';
      ctx.beginPath();
      ctx.arc(sx, sy, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ─── Scan sweep ───────────────────────────────────────────────────────────────
function _drawScanSweep(ctx, cx, cy) {
  ctx.save();
  // Sweep wedge
  const sweepArc = Math.PI * 0.45;
  const grad = ctx.createConicalGradient
    ? null  // not standard
    : null;

  // Fallback: use arc + fill with gradient trick
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, R, scanAngle - sweepArc, scanAngle);
  ctx.closePath();
  ctx.fillStyle = 'rgba(0,220,150,0.07)';
  ctx.fill();

  // Leading edge line
  ctx.strokeStyle = 'rgba(0,255,170,0.5)';
  ctx.lineWidth   = 1;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(scanAngle) * R, cy + Math.sin(scanAngle) * R);
  ctx.stroke();

  // Trailing glow lines (3 fainter)
  for (let i = 1; i <= 3; i++) {
    const a = scanAngle - (sweepArc / 4) * i;
    ctx.globalAlpha = 0.15 / i;
    ctx.strokeStyle = '#00ffaa';
    ctx.lineWidth   = 0.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Enemies ──────────────────────────────────────────────────────────────────
function _drawEnemies(ctx, cx, cy, px, py, fogDensity) {
  const enemies = getEnemies();
  const missionDef = getMissionDef();

  for (const e of enemies) {
    if (!e.alive || e.dying) continue;

    const ex = cx + (e.x - px) * SCALE;
    const ey = cy + (e.y - py) * SCALE;

    // Check if inside minimap circle
    const dd = (ex - cx) * (ex - cx) + (ey - cy) * (ey - cy);
    if (dd > R * R) continue;

    // Fog: submarines invisible unless sonar-detected
    if (e.type === 'submarine' && !e.sonarDetected) continue;

    // Fog: contacts beyond clear radius are faint
    const worldDist = Math.sqrt((e.x - px) * (e.x - px) + (e.y - py) * (e.y - py));
    const fogThreshold = CONFIG.ENVIRONMENT.FOG.CLEAR_RADIUS;
    const inFog = fogDensity > 0.3 && worldDist > fogThreshold;

    ctx.save();

    if (inFog) {
      ctx.globalAlpha = 0.35;
    }

    // Dot color by type
    const dotColor = e.type === 'carrier'    ? '#ff4488'
                   : e.type === 'cruiser'    ? '#ff6644'
                   : e.type === 'destroyer'  ? '#ff8844'
                   : e.type === 'submarine'  ? '#44ffcc'
                   : '#ff4444';

    // HVT: pulsing diamond
    if (e.isHVT) {
      const pulse = 0.7 + 0.3 * Math.sin(Date.now() * 0.006);
      ctx.fillStyle   = `rgba(255,80,180,${pulse})`;
      ctx.shadowColor = '#ff44aa';
      ctx.shadowBlur  = 6;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillRect(-4, -4, 8, 8);
      ctx.restore();
    } else {
      ctx.fillStyle   = dotColor;
      ctx.shadowColor = dotColor;
      ctx.shadowBlur  = inFog ? 2 : 5;
      ctx.beginPath();
      ctx.arc(ex, ey, e.type === 'carrier' ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.shadowBlur = 0;
    ctx.restore();
  }
}

// ─── Convoy ───────────────────────────────────────────────────────────────────
function _drawConvoy(ctx, cx, cy, px, py) {
  const convoys = getConvoyShips();
  if (!convoys || convoys.length === 0) return;

  for (const c of convoys) {
    if (!c.alive) continue;
    const mx = cx + (c.x - px) * SCALE;
    const my = cy + (c.y - py) * SCALE;
    const dd = (mx - cx) * (mx - cx) + (my - cy) * (my - cy);
    if (dd > R * R) continue;

    ctx.fillStyle   = '#44aaff';
    ctx.shadowColor = '#44aaff';
    ctx.shadowBlur  = 4;
    ctx.beginPath();
    ctx.arc(mx, my, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
}

// ─── Drone ────────────────────────────────────────────────────────────────────
function _drawDrone(ctx, cx, cy, px, py) {
  const droneState = getDroneState();
  if (droneState === 'docked') return;
  const d = getDrone();
  if (!d.alive) return;

  const mx = cx + (d.x - px) * SCALE;
  const my = cy + (d.y - py) * SCALE;
  const dd = (mx - cx) * (mx - cx) + (my - cy) * (my - cy);
  if (dd > R * R) return;

  ctx.fillStyle   = '#00e5ff';
  ctx.shadowColor = '#00e5ff';
  ctx.shadowBlur  = 5;
  ctx.beginPath();
  ctx.arc(mx, my, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

// ─── Viewport box ────────────────────────────────────────────────────────────
function _drawViewportBox(ctx, cx, cy, px, py) {
  const zoom    = getZoom();
  const vw      = (window.innerWidth  / zoom) * SCALE;
  const vh      = (window.innerHeight / zoom) * SCALE;
  const vx      = cx - vw * 0.5;
  const vy      = cy - vh * 0.5;

  ctx.strokeStyle = 'rgba(0,200,255,0.18)';
  ctx.lineWidth   = 0.5;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(vx, vy, vw, vh);
  ctx.setLineDash([]);
}

// ─── Player ───────────────────────────────────────────────────────────────────
function _drawPlayer(ctx, cx, cy) {
  const angle = getPlayerAngle();
  const s = 5;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  ctx.fillStyle   = '#00ff88';
  ctx.shadowColor = '#00ff88';
  ctx.shadowBlur  = 8;

  ctx.beginPath();
  ctx.moveTo(s, 0);
  ctx.lineTo(-s * 0.6, -s * 0.7);
  ctx.lineTo(-s * 0.3, 0);
  ctx.lineTo(-s * 0.6,  s * 0.7);
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.restore();

  // Center dot pulse
  const pulse = 0.7 + 0.3 * Math.sin(Date.now() * 0.004);
  ctx.beginPath();
  ctx.arc(cx, cy, 2, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(0,255,136,${pulse})`;
  ctx.fill();
}

// END FILE

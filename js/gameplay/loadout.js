// FILE: js/gameplay/loadout.js

import { CONFIG } from '../core/config.js';
import { getViewport } from '../core/engine.js';
import { playUIClick, playUIConfirm } from '../core/audio.js';

// ─── Loadout State ────────────────────────────────────────────────────────────
const loadout = {
  brahmos: 1,     // index into CONFIG.LOADOUT.BRAHMOS_AMMO
  torpedo: 1,     // index into CONFIG.LOADOUT.TORPEDO_AMMO
  agni5:   1,     // index into CONFIG.LOADOUT.AGNI5_AMMO
  drone:   0,     // index into CONFIG.LOADOUT.DRONE_MODULES
  upgrade: 0,     // index into CONFIG.LOADOUT.SHIP_UPGRADES

  // Accumulated upgrades across missions (permanent campaign)
  permanentUpgrades: new Set(),
};

// Mouse tracking
let mouseX = 0, mouseY = 0;
let clicked = false;

// Hover state
let hovered = null;

// Panel layout
let panels = [];
let deployBtn = null;

// Mission def for briefing panel
let currentMissionDef = null;
let onDeployCallback  = null;

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initLoadoutScreen(missionDef, onDeploy) {
  currentMissionDef = missionDef;
  onDeployCallback  = onDeploy;

  // Reset mouse
  mouseX = 0; mouseY = 0; clicked = false; hovered = null;
  panels = [];
  deployBtn = null;

  _buildLayout();
}

export function setLoadoutMousePos(x, y) {
  mouseX = x; mouseY = y;
  _hitTest();
}

export function setLoadoutClick(x, y) {
  mouseX = x; mouseY = y;
  clicked = true;
  _handleClick();
  clicked = false;
}

// ─── Layout building ──────────────────────────────────────────────────────────
function _buildLayout() {
  const { width: sw, height: sh } = getViewport();

  const padX   = 40;
  const padY   = 70;
  const colW   = (sw - padX * 2 - 24) / 3;
  const colH   = sh - padY - 120;

  // Column positions
  const col1X = padX;
  const col2X = padX + colW + 12;
  const col3X = padX + colW * 2 + 24;

  panels = [];

  // ── Col 1: Weapon ammo loadout ─────────────────────────────────────────────
  const weaponItems = [
    {
      sectionLabel: 'WEAPON LOADOUT',
      group: 'brahmos',
      label: 'BRAHMOS MISSILE',
      color: '#ff7700',
      options: CONFIG.LOADOUT.BRAHMOS_AMMO.map((a, i) => ({
        i, label: `×${a}`, desc: `${a} MISSILES | 700 DMG | 100px BLAST`,
      })),
    },
    {
      group: 'torpedo',
      label: 'TORPEDO',
      color: '#44aaff',
      options: CONFIG.LOADOUT.TORPEDO_AMMO.map((a, i) => ({
        i, label: `×${a}`, desc: `${a} TORPEDOES | 1000 DMG | 70px BLAST`,
      })),
    },
    {
      group: 'agni5',
      label: 'AGNI-5 ICBM',
      color: '#ff2222',
      options: CONFIG.LOADOUT.AGNI5_AMMO.map((a, i) => ({
        i, label: `×${a}`, desc: `${a} MISSILES | 1800 DMG | 220px BLAST`,
      })),
    },
  ];

  let curY = padY + 30;
  for (const wg of weaponItems) {
    if (wg.sectionLabel) {
      panels.push({ type: 'sectionLabel', x: col1X, y: curY, text: wg.sectionLabel });
      curY += 22;
    }
    panels.push({ type: 'groupLabel', x: col1X, y: curY, text: wg.label, color: wg.color });
    curY += 18;

    for (const opt of wg.options) {
      panels.push({
        type:    'option',
        x:       col1X,
        y:       curY,
        w:       colW - 8,
        h:       44,
        group:   wg.group,
        index:   opt.i,
        label:   opt.label,
        desc:    opt.desc,
        color:   wg.color,
        id:      `${wg.group}_${opt.i}`,
      });
      curY += 50;
    }
    curY += 10;
  }

  // ── Col 2: Drone + Ship upgrade ────────────────────────────────────────────
  let c2Y = padY + 30;

  // Drone
  panels.push({ type: 'sectionLabel', x: col2X, y: c2Y, text: 'DRONE MODULE' });
  c2Y += 22;
  for (let i = 0; i < CONFIG.LOADOUT.DRONE_MODULES.length; i++) {
    const m = CONFIG.LOADOUT.DRONE_MODULES[i];
    panels.push({
      type:  'option',
      x:     col2X,
      y:     c2Y,
      w:     colW - 8,
      h:     52,
      group: 'drone',
      index: i,
      label: m.name,
      desc:  m.desc,
      color: m.color,
      id:    `drone_${i}`,
    });
    c2Y += 58;
  }

  c2Y += 20;

  // Ship upgrade
  panels.push({ type: 'sectionLabel', x: col2X, y: c2Y, text: 'SHIP UPGRADE' });
  c2Y += 22;

  for (let i = 0; i < CONFIG.LOADOUT.SHIP_UPGRADES.length; i++) {
    const upg = CONFIG.LOADOUT.SHIP_UPGRADES[i];
    const alreadyOwned = loadout.permanentUpgrades.has(upg.id);
    panels.push({
      type:    'option',
      x:       col2X,
      y:       c2Y,
      w:       colW - 8,
      h:       44,
      group:   'upgrade',
      index:   i,
      label:   upg.name + (alreadyOwned ? ' ✓' : ''),
      desc:    upg.desc,
      color:   upg.color,
      locked:  alreadyOwned,
      id:      `upgrade_${i}`,
    });
    c2Y += 50;
  }

  // ── Col 3: Mission briefing ────────────────────────────────────────────────
  panels.push({
    type: 'briefing',
    x:    col3X,
    y:    padY + 30,
    w:    colW - 8,
    h:    sh - padY - 140,
    def:  currentMissionDef,
  });

  // ── Deploy button ──────────────────────────────────────────────────────────
  const btnW = 220, btnH = 48;
  deployBtn = {
    x:    sw * 0.5 - btnW * 0.5,
    y:    sh - 75,
    w:    btnW,
    h:    btnH,
    hovered: false,
  };
}

// ─── Hit testing ──────────────────────────────────────────────────────────────
function _hitTest() {
  hovered = null;

  for (const p of panels) {
    if (p.type !== 'option') continue;
    if (mouseX >= p.x && mouseX <= p.x + p.w && mouseY >= p.y && mouseY <= p.y + p.h) {
      hovered = p;
      break;
    }
  }

  if (deployBtn) {
    deployBtn.hovered = (
      mouseX >= deployBtn.x && mouseX <= deployBtn.x + deployBtn.w &&
      mouseY >= deployBtn.y && mouseY <= deployBtn.y + deployBtn.h
    );
  }
}

// ─── Click handling ───────────────────────────────────────────────────────────
function _handleClick() {
  // Check options
  for (const p of panels) {
    if (p.type !== 'option') continue;
    if (p.locked) continue;
    if (mouseX >= p.x && mouseX <= p.x + p.w && mouseY >= p.y && mouseY <= p.y + p.h) {
      loadout[p.group] = p.index;
      playUIClick();
      return;
    }
  }

  // Deploy
  if (deployBtn && deployBtn.hovered) {
    playUIConfirm();
    if (onDeployCallback) {
      onDeployCallback(_buildLoadoutResult());
    }
  }
}

function _buildLoadoutResult() {
  const upg = CONFIG.LOADOUT.SHIP_UPGRADES[loadout.upgrade];
  if (upg) loadout.permanentUpgrades.add(upg.id);

  return {
    brahmos: CONFIG.LOADOUT.BRAHMOS_AMMO[loadout.brahmos],
    torpedo: CONFIG.LOADOUT.TORPEDO_AMMO[loadout.torpedo],
    agni5:   CONFIG.LOADOUT.AGNI5_AMMO[loadout.agni5],
    drone:   CONFIG.LOADOUT.DRONE_MODULES[loadout.drone].id,
    upgrade: CONFIG.LOADOUT.SHIP_UPGRADES[loadout.upgrade].id,
  };
}

// ─── Render ───────────────────────────────────────────────────────────────────
export function renderLoadoutScreen(ctx, sw, sh) {
  // ── Background ────────────────────────────────────────────────────────────
  ctx.fillStyle = '#0a1628';
  ctx.fillRect(0, 0, sw, sh);

  // Grid pattern
  ctx.strokeStyle = 'rgba(0,80,160,0.12)';
  ctx.lineWidth   = 1;
  const gridSize  = 40;
  for (let x = 0; x < sw; x += gridSize) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, sh); ctx.stroke();
  }
  for (let y = 0; y < sh; y += gridSize) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(sw, y); ctx.stroke();
  }

  // Corner accent lines
  _drawCornerAccents(ctx, sw, sh);

  // ── Title ─────────────────────────────────────────────────────────────────
  ctx.font        = 'bold 13px "Courier New"';
  ctx.letterSpacing = '6px';
  ctx.textAlign   = 'center';
  ctx.fillStyle   = '#00e5ff';
  ctx.shadowColor = '#00e5ff';
  ctx.shadowBlur  = 12;
  ctx.fillText('MISSION LOADOUT', sw * 0.5, 44);
  ctx.shadowBlur = 0;

  // Mission number
  if (currentMissionDef) {
    ctx.font      = '11px "Courier New"';
    ctx.fillStyle = 'rgba(0,229,255,0.5)';
    ctx.fillText(`MISSION ${(currentMissionDef.id || 1).toString().padStart(2, '0')} — ${currentMissionDef.name}`, sw * 0.5, 60);
  }

  // Divider
  ctx.strokeStyle = 'rgba(0,229,255,0.2)';
  ctx.lineWidth   = 1;
  ctx.beginPath();
  ctx.moveTo(40, 68); ctx.lineTo(sw - 40, 68);
  ctx.stroke();

  // ── Panels ────────────────────────────────────────────────────────────────
  for (const p of panels) {
    switch (p.type) {
      case 'sectionLabel': _renderSectionLabel(ctx, p);  break;
      case 'groupLabel':   _renderGroupLabel(ctx, p);    break;
      case 'option':       _renderOption(ctx, p);        break;
      case 'briefing':     _renderBriefing(ctx, p);      break;
    }
  }

  // ── Deploy button ─────────────────────────────────────────────────────────
  _renderDeployButton(ctx);

  // ── Ship silhouette ───────────────────────────────────────────────────────
  _renderShipSilhouette(ctx, sw, sh);
}

// ─── Panel renderers ─────────────────────────────────────────────────────────
function _renderSectionLabel(ctx, p) {
  ctx.font        = 'bold 10px "Courier New"';
  ctx.textAlign   = 'left';
  ctx.letterSpacing = '3px';
  ctx.fillStyle   = 'rgba(0,229,255,0.55)';
  ctx.fillText(p.text, p.x, p.y);
}

function _renderGroupLabel(ctx, p) {
  ctx.font        = 'bold 11px "Courier New"';
  ctx.textAlign   = 'left';
  ctx.letterSpacing = '2px';
  ctx.fillStyle   = p.color || '#aabbcc';
  ctx.shadowColor = p.color || '#aabbcc';
  ctx.shadowBlur  = 4;
  ctx.fillText(p.text, p.x, p.y);
  ctx.shadowBlur  = 0;
}

function _renderOption(ctx, p) {
  const selected  = loadout[p.group] === p.index;
  const isHovered = hovered === p && !p.locked;
  const locked    = p.locked;

  const baseAlpha = locked ? 0.3 : selected ? 1.0 : isHovered ? 0.75 : 0.5;

  ctx.save();
  ctx.globalAlpha = baseAlpha;

  // Background
  const bgAlpha = selected ? 0.15 : isHovered ? 0.08 : 0.04;
  ctx.fillStyle = selected
    ? `rgba(0,229,255,${bgAlpha})`
    : `rgba(20,60,100,${bgAlpha})`;
  ctx.fillRect(p.x, p.y, p.w, p.h);

  // Left accent border
  if (selected) {
    ctx.fillStyle = p.color || '#00e5ff';
    ctx.shadowColor = p.color || '#00e5ff';
    ctx.shadowBlur  = 6;
    ctx.fillRect(p.x, p.y, 3, p.h);
    ctx.shadowBlur  = 0;
  } else if (isHovered) {
    ctx.fillStyle = 'rgba(0,229,255,0.4)';
    ctx.fillRect(p.x, p.y, 2, p.h);
  }

  // Outer border
  ctx.strokeStyle = selected
    ? (p.color || '#00e5ff')
    : isHovered
    ? 'rgba(0,229,255,0.3)'
    : 'rgba(255,255,255,0.08)';
  ctx.lineWidth = selected ? 1 : 0.5;
  ctx.strokeRect(p.x, p.y, p.w, p.h);

  // Label
  ctx.font      = `bold 11px "Courier New"`;
  ctx.textAlign = 'left';
  ctx.fillStyle = selected ? (p.color || '#00e5ff') : '#c8d8e8';
  if (selected) { ctx.shadowColor = p.color || '#00e5ff'; ctx.shadowBlur = 5; }
  ctx.fillText(p.label, p.x + 12, p.y + 16);
  ctx.shadowBlur = 0;

  // Description
  ctx.font      = '9px "Courier New"';
  ctx.fillStyle = selected ? 'rgba(200,220,240,0.8)' : 'rgba(160,180,200,0.55)';
  ctx.fillText(p.desc, p.x + 12, p.y + 30);

  // Selected checkmark
  if (selected) {
    ctx.font      = '10px "Courier New"';
    ctx.textAlign = 'right';
    ctx.fillStyle = p.color || '#00e5ff';
    ctx.fillText('◉', p.x + p.w - 8, p.y + 16);
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

function _renderBriefing(ctx, p) {
  const def = p.def;
  if (!def) return;

  ctx.save();

  // Panel background
  ctx.fillStyle   = 'rgba(0,15,35,0.7)';
  ctx.strokeStyle = 'rgba(0,229,255,0.18)';
  ctx.lineWidth   = 1;
  ctx.fillRect(p.x, p.y, p.w, p.h);
  ctx.strokeRect(p.x, p.y, p.w, p.h);

  // Section header
  ctx.fillStyle   = 'rgba(0,229,255,0.55)';
  ctx.font        = 'bold 10px "Courier New"';
  ctx.textAlign   = 'left';
  ctx.letterSpacing = '3px';
  ctx.fillText('MISSION BRIEFING', p.x + 12, p.y + 18);

  // Divider
  ctx.strokeStyle = 'rgba(0,229,255,0.18)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(p.x + 8, p.y + 24); ctx.lineTo(p.x + p.w - 8, p.y + 24);
  ctx.stroke();

  let ty = p.y + 42;

  // Mission type badge
  const typeColor = _getMissionTypeColor(def.type);
  ctx.fillStyle   = typeColor;
  ctx.shadowColor = typeColor;
  ctx.shadowBlur  = 6;
  ctx.font        = 'bold 10px "Courier New"';
  ctx.fillText(`[${def.type.toUpperCase()}]`, p.x + 12, ty);
  ctx.shadowBlur  = 0;
  ty += 18;

  // Mission name
  ctx.fillStyle   = '#ffffff';
  ctx.font        = 'bold 14px "Courier New"';
  ctx.fillText(def.name, p.x + 12, ty);
  ty += 24;

  // Objective
  ctx.font        = '10px "Courier New"';
  ctx.fillStyle   = 'rgba(200,220,240,0.75)';
  ctx.letterSpacing = '1px';
  const lines = _wrapText(def.objective || '', p.w - 24, ctx);
  for (const line of lines) {
    ctx.fillText(line, p.x + 12, ty);
    ty += 16;
  }
  ty += 12;

  // Divider
  ctx.strokeStyle = 'rgba(0,229,255,0.1)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(p.x + 8, ty); ctx.lineTo(p.x + p.w - 8, ty);
  ctx.stroke();
  ty += 14;

  // Environment info
  ctx.font        = 'bold 9px "Courier New"';
  ctx.fillStyle   = 'rgba(0,229,255,0.55)';
  ctx.letterSpacing = '2px';
  ctx.fillText('ENVIRONMENT', p.x + 12, ty);
  ty += 16;

  ctx.font = '10px "Courier New"';
  ctx.letterSpacing = '1px';

  const todLabel   = def.timeOfDay;
  const todColor   = _getTODColor(todLabel);
  ctx.fillStyle    = todColor;
  ctx.fillText(`⬤ ${todLabel}`, p.x + 12, ty);
  ty += 15;

  const wxColor = def.weather === 'STORM' ? '#aaaaff'
                : def.weather === 'RAIN'  ? '#8899bb'
                : def.weather === 'FOG'   ? '#99aaaa'
                : '#44aa44';
  ctx.fillStyle = wxColor;
  ctx.fillText(`⬤ ${def.weather}`, p.x + 12, ty);
  ty += 22;

  // Divider
  ctx.strokeStyle = 'rgba(0,229,255,0.1)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(p.x + 8, ty); ctx.lineTo(p.x + p.w - 8, ty);
  ctx.stroke();
  ty += 14;

  // Enemy composition
  ctx.font        = 'bold 9px "Courier New"';
  ctx.fillStyle   = 'rgba(0,229,255,0.55)';
  ctx.letterSpacing = '2px';
  ctx.fillText('EXPECTED HOSTILES', p.x + 12, ty);
  ty += 16;
  ctx.letterSpacing = '1px';

  for (const group of (def.enemies || [])) {
    const def2  = CONFIG.ENEMIES[group.type.toUpperCase()];
    const color = _getEnemyColor(group.type);
    ctx.fillStyle = color;
    ctx.font = '10px "Courier New"';
    ctx.fillText(`  ${group.type.toUpperCase().padEnd(12)} ×${group.count}`, p.x + 12, ty);
    ty += 15;
  }

  if (def.structures) {
    ctx.fillStyle = '#ff6644';
    ctx.font = '10px "Courier New"';
    ctx.fillText(`  STRUCTURES     ×${def.structures}`, p.x + 12, ty);
    ty += 15;
  }

  ty += 10;

  // Difficulty
  ctx.font        = 'bold 9px "Courier New"';
  ctx.fillStyle   = 'rgba(0,229,255,0.55)';
  ctx.letterSpacing = '2px';
  ctx.fillText('THREAT LEVEL', p.x + 12, ty);
  ty += 16;

  const diff = def.difficulty || 1;
  const diffColors = ['#44ff44','#88ff44','#ffcc00','#ff8800','#ff4400','#ff0000','#ff00ff'];
  for (let i = 0; i < 7; i++) {
    const filled = i < diff;
    ctx.fillStyle = filled ? (diffColors[i] || '#ff0000') : 'rgba(255,255,255,0.15)';
    ctx.fillRect(p.x + 12 + i * 14, ty, 11, 7);
  }

  ctx.restore();
}

function _renderDeployButton(ctx) {
  if (!deployBtn) return;
  const b = deployBtn;
  const hov = b.hovered;

  ctx.save();

  // Glow
  if (hov) {
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur  = 20;
  }

  // Background
  ctx.fillStyle = hov ? 'rgba(0,229,255,0.2)' : 'rgba(0,60,90,0.6)';
  ctx.fillRect(b.x, b.y, b.w, b.h);

  // Border
  ctx.strokeStyle = hov ? '#00e5ff' : 'rgba(0,229,255,0.5)';
  ctx.lineWidth   = hov ? 1.5 : 1;
  ctx.strokeRect(b.x, b.y, b.w, b.h);

  // Corner ticks
  const tc = 8;
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth   = 1.5;
  [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].forEach(([cx, cy], i) => {
    const sx = i % 2 === 1 ? -1 : 1;
    const sy = i > 1 ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy + sy * tc); ctx.lineTo(cx, cy); ctx.lineTo(cx + sx * tc, cy);
    ctx.stroke();
  });

  // Text
  ctx.font        = 'bold 14px "Courier New"';
  ctx.letterSpacing = '6px';
  ctx.textAlign   = 'center';
  ctx.fillStyle   = hov ? '#00e5ff' : '#aaddff';
  ctx.shadowColor = '#00e5ff';
  ctx.shadowBlur  = hov ? 12 : 4;
  ctx.fillText('DEPLOY', b.x + b.w * 0.5, b.y + b.h * 0.58);
  ctx.shadowBlur  = 0;

  ctx.restore();
}

function _renderShipSilhouette(ctx, sw, sh) {
  // Minimal player ship silhouette in col 2 top area — tech illustration feel
  const cx = sw * 0.5 - (sw / 3) * 0.5;
  const cy = sh * 0.17;

  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth   = 1;
  ctx.fillStyle   = 'rgba(0,100,180,0.1)';

  ctx.translate(cx, cy);

  // Simple side-view ship outline
  ctx.beginPath();
  ctx.moveTo(55, 0);
  ctx.bezierCurveTo(40, -8, -30, -8, -55, -4);
  ctx.lineTo(-55, 4);
  ctx.bezierCurveTo(-30, 8, 40, 8, 55, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Superstructure
  ctx.strokeRect(-20, -16, 28, 9);

  // Turrets
  ctx.beginPath();
  ctx.arc(30, -4, 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(30, -4); ctx.lineTo(40, -6);
  ctx.stroke();

  // Mast
  ctx.beginPath();
  ctx.moveTo(-6, -16); ctx.lineTo(-6, -26);
  ctx.stroke();

  ctx.restore();
}

// ─── Corner accent lines ──────────────────────────────────────────────────────
function _drawCornerAccents(ctx, sw, sh) {
  const len = 25;
  ctx.strokeStyle = 'rgba(0,229,255,0.35)';
  ctx.lineWidth   = 1.5;
  const corners = [
    [20, 20, 1, 1], [sw - 20, 20, -1, 1],
    [20, sh - 20, 1, -1], [sw - 20, sh - 20, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + sy * len); ctx.lineTo(cx, cy); ctx.lineTo(cx + sx * len, cy);
    ctx.stroke();
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function _getMissionTypeColor(type) {
  const map = {
    elimination: '#ff4422',
    assault:     '#ff8800',
    hvt:         '#ff2288',
    defense:     '#44aaff',
    survival:    '#ffcc00',
    stealth:     '#00ffaa',
  };
  return map[type] || '#aabbcc';
}

function _getTODColor(tod) {
  const map = {
    DAY:    '#ffee88',
    GOLDEN: '#ffaa33',
    DUSK:   '#cc6688',
    NIGHT:  '#4466cc',
  };
  return map[tod] || '#aabbcc';
}

function _getEnemyColor(type) {
  const map = {
    patrol:     '#88aa44',
    destroyer:  '#aaaacc',
    cruiser:    '#aaaaee',
    carrier:    '#ff8888',
    submarine:  '#44aa88',
  };
  return map[type] || '#aabbcc';
}

function _wrapText(text, maxW, ctx) {
  const words  = text.split(' ');
  const lines  = [];
  let current  = '';
  for (const word of words) {
    const test  = current ? current + ' ' + word : word;
    const testW = ctx.measureText(test).width;
    if (testW > maxW && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// ─── Getters ──────────────────────────────────────────────────────────────────
export function getLoadout()           { return loadout; }
export function getPermanentUpgrades() { return loadout.permanentUpgrades; }

// END FILE

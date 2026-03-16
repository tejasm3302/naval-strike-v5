// FILE: js/ui/hud.js

import { CONFIG, clamp } from '../core/config.js';
import { getPlayer, getPlayerHP, getPlayerMaxHP, getScore, isBoostActive, getBoostCooldownRatio } from '../gameplay/player.js';
import { getCurrentWeaponSlot, getWeaponSlots, getAgni5Phase } from '../gameplay/weapons.js';
import { getDroneState, getDroneModule, getDroneHP, getDroneMaxHP, getDroneAlive, getDroneHellfireAmmo } from '../gameplay/drones.js';
import { getMissionObjectiveText, getMissionStatus, MISSION_STATUS, getSurvivalProgress } from '../gameplay/missions.js';
import { getWeaponFlashState, renderDamageDirectionIndicator } from '../rendering/post-processing.js';
import { getTimeOfDay, getWeather } from '../world/environment.js';

// ─── HUD draw state ───────────────────────────────────────────────────────────
let _time = 0;

const SLOT_W  = 120;
const SLOT_H  = 52;
const SLOT_GAP = 8;
const WEAPON_COLORS = {
  cannon:  '#ffee44',
  brahmos: '#ff7700',
  torpedo: '#44aaff',
  agni5:   '#ff2222',
};

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateHUD(dt) {
  _time += dt;
}

// ─── Main render ─────────────────────────────────────────────────────────────
export function renderHUD(ctx, sw, sh) {
  const player = getPlayer();
  if (!player) return;

  _renderScore(ctx, sw, sh);
  _renderObjective(ctx, sw, sh);
  _renderHPBar(ctx, sw, sh, player);
  _renderWeaponBar(ctx, sw, sh);
  _renderBoostIndicator(ctx, sw, sh, player);
  _renderDroneStatus(ctx, sw, sh);
  _renderDamageDirection(ctx, sw, sh, player);
  _renderEnvironmentBadge(ctx, sw, sh);
  _renderCombo(ctx, sw, sh, player);
}

// ─── Score ────────────────────────────────────────────────────────────────────
function _renderScore(ctx, sw, sh) {
  ctx.save();
  ctx.font        = 'bold 22px "Courier New"';
  ctx.textAlign   = 'left';
  ctx.fillStyle   = 'rgba(220,240,255,0.92)';
  ctx.shadowColor = 'rgba(0,200,255,0.5)';
  ctx.shadowBlur  = 8;
  ctx.fillText(_formatScore(getScore()), 20, 32);
  ctx.shadowBlur = 0;

  // Label
  ctx.font      = '9px "Courier New"';
  ctx.fillStyle = 'rgba(0,200,255,0.5)';
  ctx.fillText('SCORE', 20, 44);
  ctx.restore();
}

// ─── Objective ────────────────────────────────────────────────────────────────
function _renderObjective(ctx, sw, sh) {
  const text = getMissionObjectiveText();
  if (!text) return;

  ctx.save();
  ctx.font      = '11px "Courier New"';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(200,220,240,0.75)';
  ctx.fillText(text, sw * 0.5, 20);
  ctx.restore();
}

// ─── HP bar ───────────────────────────────────────────────────────────────────
function _renderHPBar(ctx, sw, sh, player) {
  const hpRatio = clamp(player.hp / player.maxHp, 0, 1);
  const barW    = 220;
  const barH    = 16;
  const barX    = sw - barW - 20;
  const barY    = 16;

  ctx.save();

  // Background track
  ctx.fillStyle   = 'rgba(0,0,0,0.55)';
  ctx.strokeStyle = 'rgba(200,220,240,0.15)';
  ctx.lineWidth   = 1;
  ctx.fillRect(barX, barY, barW, barH);
  ctx.strokeRect(barX, barY, barW, barH);

  // HP fill with gradient
  if (hpRatio > 0) {
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    if (hpRatio > 0.5) {
      grad.addColorStop(0, '#22dd44');
      grad.addColorStop(1, '#44ff66');
    } else if (hpRatio > 0.25) {
      grad.addColorStop(0, '#cc8800');
      grad.addColorStop(1, '#ffaa00');
    } else {
      // Critical: pulsing red
      const pulse = 0.7 + 0.3 * Math.sin(_time * 8);
      grad.addColorStop(0, `rgba(180,0,0,${pulse})`);
      grad.addColorStop(1, `rgba(255,40,40,${pulse})`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(barX, barY, barW * hpRatio, barH);
  }

  // HP text inside bar
  ctx.font      = 'bold 10px "Courier New"';
  ctx.textAlign = 'center';
  ctx.fillStyle = hpRatio > 0.25 ? 'rgba(255,255,255,0.9)' : '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur  = 3;
  ctx.fillText(`${Math.ceil(player.hp)} / ${player.maxHp}`, barX + barW * 0.5, barY + 11);
  ctx.shadowBlur = 0;

  // Label
  ctx.font      = '9px "Courier New"';
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(200,220,240,0.5)';
  ctx.fillText('HULL INTEGRITY', sw - 20, barY + barH + 12);

  ctx.restore();
}

// ─── Weapon bar ───────────────────────────────────────────────────────────────
function _renderWeaponBar(ctx, sw, sh) {
  const slots   = getWeaponSlots();
  const current = getCurrentWeaponSlot();
  const agniPhase = getAgni5Phase();
  const { intensity: wFlash, slot: wFlashSlot } = getWeaponFlashState();

  const totalW  = slots.length * SLOT_W + (slots.length - 1) * SLOT_GAP;
  const startX  = (sw - totalW) * 0.5;
  const slotY   = sh - SLOT_H - 18;

  ctx.save();

  slots.forEach((slot, i) => {
    const def     = slot.def;
    if (!def) return;
    const sx      = startX + i * (SLOT_W + SLOT_GAP);
    const isActive = i === current;
    const color   = WEAPON_COLORS[def.id] || '#aabbcc';
    const onCD    = slot.cooldown > 0;
    const isEmpty = slot.ammo === 0;
    const isFlashing = wFlashSlot === i && wFlash > 0.1;

    // Background
    ctx.globalAlpha = isActive ? 0.95 : 0.65;
    ctx.fillStyle   = isActive
      ? 'rgba(0,20,40,0.88)'
      : 'rgba(0,10,25,0.75)';
    ctx.fillRect(sx, slotY, SLOT_W, SLOT_H);

    // Active glow border
    if (isActive) {
      ctx.strokeStyle = isFlashing ? '#ffffff' : color;
      ctx.lineWidth   = isFlashing ? 2 : 1.5;
      ctx.shadowColor = color;
      ctx.shadowBlur  = isFlashing ? 18 : 10;
      ctx.strokeRect(sx, slotY, SLOT_W, SLOT_H);
      ctx.shadowBlur = 0;
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth   = 0.5;
      ctx.strokeRect(sx, slotY, SLOT_W, SLOT_H);
    }

    // Key number
    ctx.globalAlpha = isActive ? 1.0 : 0.6;
    ctx.font        = '9px "Courier New"';
    ctx.textAlign   = 'left';
    ctx.fillStyle   = isActive ? color : 'rgba(200,220,240,0.5)';
    ctx.fillText(`[${i + 1}]`, sx + 6, slotY + 12);

    // Weapon name
    ctx.font      = `bold 10px "Courier New"`;
    ctx.fillStyle = isActive
      ? (isEmpty ? '#ff4422' : color)
      : 'rgba(180,200,220,0.7)';
    if (isActive) { ctx.shadowColor = color; ctx.shadowBlur = 4; }
    ctx.fillText(_shortName(def.id), sx + 6, slotY + 26);
    ctx.shadowBlur = 0;

    // Ammo
    ctx.font = '11px "Courier New"';
    ctx.textAlign = 'right';
    if (isEmpty) {
      ctx.fillStyle = '#ff4422';
      ctx.shadowColor = '#ff4422';
      ctx.shadowBlur = 6;
      ctx.fillText('EMPTY', sx + SLOT_W - 6, slotY + 26);
    } else if (slot.ammo === Infinity) {
      ctx.fillStyle = isActive ? color : 'rgba(200,220,240,0.55)';
      ctx.fillText('∞', sx + SLOT_W - 6, slotY + 26);
    } else {
      ctx.fillStyle = isActive ? '#ffffff' : 'rgba(200,220,240,0.6)';
      ctx.fillText(`×${slot.ammo}`, sx + SLOT_W - 6, slotY + 26);
    }
    ctx.shadowBlur = 0;

    // Cooldown arc
    if (onCD && !isEmpty) {
      const cdMax  = def.cooldown;
      const cdFrac = 1 - slot.cooldown / cdMax;

      // Darkened overlay
      ctx.globalAlpha = 0.45;
      ctx.fillStyle   = 'rgba(0,0,0,0.6)';
      ctx.fillRect(sx, slotY, SLOT_W, SLOT_H);
      ctx.globalAlpha = isActive ? 1.0 : 0.65;

      // Cooldown sweep arc at bottom
      const arcY = slotY + SLOT_H - 4;
      const arcX = sx + 4;
      const arcW = (SLOT_W - 8) * cdFrac;
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(arcX, arcY, arcW, 2);
      ctx.globalAlpha = isActive ? 1.0 : 0.65;
    }

    // ICBM sequence indicator
    if (def.id === 'agni5' && agniPhase !== 'idle') {
      ctx.globalAlpha = 0.9;
      ctx.fillStyle   = '#ff2222';
      ctx.shadowColor = '#ff2222';
      ctx.shadowBlur  = 12;
      ctx.font        = 'bold 9px "Courier New"';
      ctx.textAlign   = 'center';
      const label = agniPhase === 'launch'   ? '▲ LAUNCH'
                  : agniPhase === 'flight'   ? '⚡ INBOUND'
                  : agniPhase === 'impact'   ? '💥 IMPACT'
                  : '◈ AFTERMATH';
      ctx.fillText(label, sx + SLOT_W * 0.5, slotY + 44);
      ctx.shadowBlur  = 0;
    } else {
      // Sub-label (dmg / type hint)
      ctx.globalAlpha = isActive ? 0.5 : 0.3;
      ctx.font        = '8px "Courier New"';
      ctx.textAlign   = 'left';
      ctx.fillStyle   = 'rgba(200,220,240,0.6)';
      ctx.fillText(_damageLabel(def), sx + 6, slotY + SLOT_H - 6);
    }

    ctx.globalAlpha = 1.0;
  });

  ctx.restore();
}

function _shortName(id) {
  const map = { cannon: 'CANNON', brahmos: 'BRAHMOS', torpedo: 'TORPEDO', agni5: 'AGNI-5' };
  return map[id] || id.toUpperCase();
}

function _damageLabel(def) {
  if (!def) return '';
  const dmg = def.damage === Infinity ? '∞' : def.damage;
  return `${dmg} DMG`;
}

// ─── Boost indicator ─────────────────────────────────────────────────────────
function _renderBoostIndicator(ctx, sw, sh, player) {
  const ratio  = getBoostCooldownRatio();
  const active = isBoostActive();

  const x = 20, y = sh - 90;
  const w = 80, h = 6;

  ctx.save();

  ctx.font      = '8px "Courier New"';
  ctx.textAlign = 'left';
  ctx.fillStyle = active ? '#ffffff' : 'rgba(0,229,255,0.5)';
  ctx.fillText(active ? '⚡ BOOST' : 'BOOST', x, y - 4);

  ctx.fillStyle   = 'rgba(0,0,0,0.5)';
  ctx.strokeStyle = 'rgba(0,229,255,0.2)';
  ctx.lineWidth   = 0.5;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  const fillColor = active
    ? '#ffffff'
    : ratio >= 1 ? '#00e5ff' : '#0066aa';
  ctx.fillStyle = fillColor;
  if (active) {
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur  = 10;
  }
  ctx.fillRect(x, y, w * ratio, h);
  ctx.shadowBlur = 0;

  ctx.restore();
}

// ─── Drone status ─────────────────────────────────────────────────────────────
function _renderDroneStatus(ctx, sw, sh) {
  const state  = getDroneState();
  const module = getDroneModule();
  const alive  = getDroneAlive();
  const hp     = getDroneHP();
  const maxHp  = getDroneMaxHP();

  const x = 20, y = sh - 130;

  ctx.save();

  ctx.font      = '8px "Courier New"';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(0,229,255,0.5)';
  ctx.fillText('DRONE', x, y);

  // State dot
  const stateColor = !alive ? '#ff2222'
    : state === 'docked'    ? 'rgba(100,150,180,0.6)'
    : state === 'attacking' ? '#ff8800'
    : state === 'returning' ? '#ffcc00'
    : '#00e5ff';

  ctx.beginPath();
  ctx.arc(x + 42, y - 4, 4, 0, Math.PI * 2);
  ctx.fillStyle   = stateColor;
  ctx.shadowColor = stateColor;
  ctx.shadowBlur  = state !== 'docked' ? 8 : 0;
  ctx.fill();
  ctx.shadowBlur = 0;

  // State label
  ctx.font      = '8px "Courier New"';
  ctx.fillStyle = stateColor;
  const stateLabel = !alive ? 'DESTROYED'
    : state === 'docked'    ? 'DOCKED'
    : state === 'launching' ? 'LAUNCHING'
    : state === 'flying'    ? 'PATROL'
    : state === 'attacking' ? 'ENGAGING'
    : state === 'returning' ? 'RETURNING'
    : state.toUpperCase();
  ctx.fillText(stateLabel, x + 52, y);

  // Module label
  if (state !== 'docked' && alive) {
    const moduleColors = { machinegun: '#ffaa00', hellfire: '#ff6622', jammer: '#00ffaa' };
    ctx.font      = '8px "Courier New"';
    ctx.fillStyle = moduleColors[module] || '#aabbcc';
    ctx.fillText(module.toUpperCase(), x, y + 12);

    // Hellfire ammo
    if (module === 'hellfire') {
      const hfAmmo = getDroneHellfireAmmo();
      ctx.fillStyle = hfAmmo > 0 ? '#ff6622' : '#ff4422';
      ctx.fillText(` ×${hfAmmo}`, x + 55, y + 12);
    }

    // HP mini bar
    if (alive && hp < maxHp) {
      const bw = 60, bh = 3, by = y + 16;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(x, by, bw, bh);
      ctx.fillStyle = hp / maxHp > 0.5 ? '#44ff44' : '#ff8800';
      ctx.fillRect(x, by, bw * (hp / maxHp), bh);
    }
  }

  ctx.restore();
}

// ─── Damage direction ────────────────────────────────────────────────────────
function _renderDamageDirection(ctx, sw, sh, player) {
  if (!player.damageIndicator || player.damageIndicator < 0.02) return;
  renderDamageDirectionIndicator(ctx, sw, sh, player.lastDamageAngle, player.damageIndicator);
}

// ─── Environment badge ───────────────────────────────────────────────────────
function _renderEnvironmentBadge(ctx, sw, sh) {
  const tod     = getTimeOfDay();
  const weather = getWeather();

  const todIcons   = { DAY: '☀', GOLDEN: '🌅', DUSK: '🌆', NIGHT: '🌙' };
  const todColors  = { DAY: '#ffee88', GOLDEN: '#ffaa33', DUSK: '#cc6688', NIGHT: '#4466cc' };
  const wxIcons    = { CLEAR: '', RAIN: '🌧', STORM: '⛈', FOG: '🌫' };

  const todIcon  = todIcons[tod]   || '◈';
  const wxIcon   = wxIcons[weather] || '';
  const col      = todColors[tod]  || '#aabbcc';

  ctx.save();
  ctx.font      = '10px "Courier New"';
  ctx.textAlign = 'right';
  ctx.fillStyle = col;
  ctx.shadowColor = col;
  ctx.shadowBlur  = 4;
  ctx.fillText(`${todIcon} ${tod}  ${wxIcon}${weather !== 'CLEAR' ? weather : ''}`, sw - 20, sh - 18);
  ctx.shadowBlur = 0;
  ctx.restore();
}

// ─── Combo ────────────────────────────────────────────────────────────────────
function _renderCombo(ctx, sw, sh, player) {
  if (!player.comboCount || player.comboCount < 2) return;

  const idx  = clamp(player.comboCount - 1, 0, CONFIG.SCORING.COMBO_BONUS.length - 1);
  const mult = CONFIG.SCORING.COMBO_BONUS[idx];
  const pulse = 1.0 + 0.08 * Math.sin(_time * 12);

  ctx.save();
  ctx.save();
  ctx.translate(100, 55);
  ctx.scale(pulse, pulse);
  ctx.font      = 'bold 14px "Courier New"';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffcc00';
  ctx.shadowColor = '#ffcc00';
  ctx.shadowBlur  = 12;
  ctx.fillText(`×${mult.toFixed(1)} COMBO`, 0, 0);
  ctx.shadowBlur = 0;
  ctx.restore();

  // Combo tier pips
  for (let i = 0; i < player.comboCount && i < 6; i++) {
    ctx.fillStyle = '#ffcc00';
    ctx.beginPath();
    ctx.arc(100 + i * 12, 64, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// ─── Pause overlay ───────────────────────────────────────────────────────────
export function renderPauseOverlay(ctx, sw, sh) {
  ctx.save();

  // Dark scrim
  ctx.fillStyle = 'rgba(0,5,15,0.75)';
  ctx.fillRect(0, 0, sw, sh);

  // Panel
  const pw = 320, ph = 280;
  const px = (sw - pw) * 0.5, py = (sh - ph) * 0.5;

  ctx.fillStyle   = 'rgba(0,15,35,0.92)';
  ctx.strokeStyle = 'rgba(0,229,255,0.35)';
  ctx.lineWidth   = 1;
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeRect(px, py, pw, ph);

  // Title
  ctx.font        = 'bold 20px "Courier New"';
  ctx.textAlign   = 'center';
  ctx.letterSpacing = '6px';
  ctx.fillStyle   = '#00e5ff';
  ctx.shadowColor = '#00e5ff';
  ctx.shadowBlur  = 12;
  ctx.fillText('PAUSED', sw * 0.5, py + 50);
  ctx.shadowBlur  = 0;

  // Divider
  ctx.strokeStyle = 'rgba(0,229,255,0.2)';
  ctx.lineWidth   = 0.5;
  ctx.beginPath();
  ctx.moveTo(px + 20, py + 65); ctx.lineTo(px + pw - 20, py + 65);
  ctx.stroke();

  // Buttons
  const buttons = ['RESUME', 'RESTART', 'QUIT'];
  buttons.forEach((label, i) => {
    const bx = px + 40, by = py + 90 + i * 56, bw = pw - 80, bh = 40;
    ctx.fillStyle   = 'rgba(0,40,80,0.6)';
    ctx.strokeStyle = 'rgba(0,229,255,0.3)';
    ctx.lineWidth   = 0.5;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);
    ctx.font      = 'bold 13px "Courier New"';
    ctx.fillStyle = '#aaddff';
    ctx.fillText(label, sw * 0.5, by + 26);
  });

  // Controls hint
  ctx.font      = '9px "Courier New"';
  ctx.fillStyle = 'rgba(0,229,255,0.35)';
  ctx.fillText('[ESC] TO RESUME', sw * 0.5, py + ph - 18);

  ctx.restore();
}

// ─── Hit test pause buttons ───────────────────────────────────────────────────
export function hitTestPauseButtons(mx, my, sw, sh) {
  const pw = 320, ph = 280;
  const px = (sw - pw) * 0.5, py = (sh - ph) * 0.5;
  const labels = ['resume', 'restart', 'quit'];
  for (let i = 0; i < labels.length; i++) {
    const bx = px + 40, by = py + 90 + i * 56, bw = pw - 80, bh = 40;
    if (mx >= bx && mx <= bx + bw && my >= by && my <= by + bh) return labels[i];
  }
  return null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function _formatScore(score) {
  return score.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// END FILE

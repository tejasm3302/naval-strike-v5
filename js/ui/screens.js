// FILE: js/ui/screens.js

import { CONFIG, clamp } from '../core/config.js';
import { playUIClick, playUIConfirm, resumeAudio } from '../core/audio.js';

// ─── Screen state ─────────────────────────────────────────────────────────────
export const SCREEN = {
  MAIN_MENU:     'main_menu',
  MISSION_SELECT:'mission_select',
  LOADOUT:       'loadout',
  PLAYING:       'playing',
  PAUSED:        'paused',
  RESULTS:       'results',
  GAME_OVER:     'game_over',
};

let currentScreen = SCREEN.MAIN_MENU;
let mouseX = 0, mouseY = 0;
let screenTime = 0;
let callbacks = {};

// Results data
let resultsData = {
  success: false,
  missionName: '',
  score: 0,
  kills: 0,
  missionIndex: 0,
};

// Mission select state
let selectedMission = 0;
let unlockedMissions = 1;

// Background particles for menus
const bgParticles = [];
for (let i = 0; i < 60; i++) {
  bgParticles.push({
    x: Math.random() * 1920,
    y: Math.random() * 1080,
    vx: (Math.random() - 0.5) * 0.3,
    vy: -0.1 - Math.random() * 0.3,
    size: 0.5 + Math.random() * 1.5,
    alpha: 0.1 + Math.random() * 0.4,
    flicker: Math.random() * Math.PI * 2,
  });
}

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initScreens(cbs) {
  callbacks = cbs || {};
  currentScreen = SCREEN.MAIN_MENU;
  screenTime = 0;
  _loadProgress();
}

export function getScreen() { return currentScreen; }

export function setScreen(s) {
  currentScreen = s;
  screenTime    = 0;
}

export function setUnlockedMissions(n) {
  unlockedMissions = n;
  _saveProgress();
}

export function setResultsData(data) {
  resultsData = { ...data };
}

// ─── Input ────────────────────────────────────────────────────────────────────
export function handleScreenMouseMove(x, y) {
  mouseX = x; mouseY = y;
}

export function handleScreenClick(x, y) {
  mouseX = x; mouseY = y;
  resumeAudio();

  switch (currentScreen) {
    case SCREEN.MAIN_MENU:     _clickMainMenu(x, y);     break;
    case SCREEN.MISSION_SELECT:_clickMissionSelect(x, y);break;
    case SCREEN.RESULTS:       _clickResults(x, y);      break;
    case SCREEN.GAME_OVER:     _clickGameOver(x, y);     break;
  }
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateScreen(dt) {
  screenTime += dt;
  _updateBgParticles();
}

function _updateBgParticles() {
  for (const p of bgParticles) {
    p.x += p.vx;
    p.y += p.vy;
    p.flicker += 0.02;
    if (p.y < -5) {
      p.y = 1090;
      p.x = Math.random() * 1920;
    }
  }
}

// ─── Main render dispatch ────────────────────────────────────────────────────
export function renderScreen(ctx, sw, sh) {
  switch (currentScreen) {
    case SCREEN.MAIN_MENU:      renderMainMenu(ctx, sw, sh);      break;
    case SCREEN.MISSION_SELECT: renderMissionSelect(ctx, sw, sh); break;
    case SCREEN.RESULTS:        renderResults(ctx, sw, sh);       break;
    case SCREEN.GAME_OVER:      renderGameOver(ctx, sw, sh);      break;
  }
}

// ─── Background ───────────────────────────────────────────────────────────────
function _renderMenuBg(ctx, sw, sh) {
  // Deep ocean base
  ctx.fillStyle = '#020d1c';
  ctx.fillRect(0, 0, sw, sh);

  // Horizon gradient
  const horizGrad = ctx.createLinearGradient(0, sh * 0.4, 0, sh);
  horizGrad.addColorStop(0, 'rgba(10,40,80,0.6)');
  horizGrad.addColorStop(1, 'rgba(2,8,20,0)');
  ctx.fillStyle = horizGrad;
  ctx.fillRect(0, 0, sw, sh);

  // Vignette
  const vig = ctx.createRadialGradient(sw * 0.5, sh * 0.5, sh * 0.2, sw * 0.5, sh * 0.5, sh * 0.9);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.65)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, sw, sh);

  // Floating particles (stars / debris)
  ctx.save();
  for (const p of bgParticles) {
    const a = p.alpha * (0.7 + 0.3 * Math.sin(p.flicker));
    ctx.globalAlpha = a;
    ctx.fillStyle   = '#aaccff';
    ctx.beginPath();
    ctx.arc(p.x % sw, p.y % sh, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // Horizontal scan lines for atmosphere
  ctx.strokeStyle = 'rgba(0,80,140,0.06)';
  ctx.lineWidth   = 1;
  for (let y = 0; y < sh; y += 4) {
    ctx.beginPath();
    ctx.moveTo(0, y); ctx.lineTo(sw, y);
    ctx.stroke();
  }
}

function _renderTitle(ctx, sw, sh) {
  const t = screenTime;

  // NAVAL STRIKE
  ctx.save();
  ctx.textAlign   = 'center';
  ctx.font        = `bold 64px "Courier New"`;
  ctx.letterSpacing = '16px';
  ctx.fillStyle   = '#00e5ff';
  ctx.shadowColor = '#00e5ff';
  ctx.shadowBlur  = 30 + 10 * Math.sin(t * 1.5);
  ctx.fillText('NAVAL STRIKE', sw * 0.5, sh * 0.28);
  ctx.shadowBlur  = 0;

  // COMMAND
  ctx.font        = `bold 32px "Courier New"`;
  ctx.letterSpacing = '22px';
  ctx.fillStyle   = 'rgba(0,200,255,0.65)';
  ctx.fillText('COMMAND', sw * 0.5, sh * 0.28 + 48);

  // V5.0
  ctx.font        = '12px "Courier New"';
  ctx.letterSpacing = '6px';
  ctx.fillStyle   = 'rgba(0,160,210,0.4)';
  ctx.fillText('V 5 . 0', sw * 0.5, sh * 0.28 + 72);

  // Divider
  const dw = 300;
  ctx.strokeStyle = 'rgba(0,229,255,0.2)';
  ctx.lineWidth   = 1;
  ctx.beginPath();
  ctx.moveTo(sw * 0.5 - dw, sh * 0.28 + 90);
  ctx.lineTo(sw * 0.5 + dw, sh * 0.28 + 90);
  ctx.stroke();

  ctx.restore();
}

// ─── Main Menu ────────────────────────────────────────────────────────────────
const MAIN_BUTTONS = [
  { id: 'campaign', label: 'CAMPAIGN' },
  { id: 'mission',  label: 'MISSION SELECT' },
  { id: 'endless',  label: 'ENDLESS MODE' },
];

function renderMainMenu(ctx, sw, sh) {
  _renderMenuBg(ctx, sw, sh);
  _renderTitle(ctx, sw, sh);

  // Buttons
  const btnW = 260, btnH = 48, btnGap = 16;
  const totalH = MAIN_BUTTONS.length * (btnH + btnGap) - btnGap;
  const startY = sh * 0.54;

  ctx.save();
  MAIN_BUTTONS.forEach((btn, i) => {
    const bx  = sw * 0.5 - btnW * 0.5;
    const by  = startY + i * (btnH + btnGap);
    const hov = _isHover(bx, by, btnW, btnH);

    _drawButton(ctx, bx, by, btnW, btnH, btn.label, hov, '#00e5ff');
  });

  // Bottom hints
  ctx.font      = '10px "Courier New"';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,160,200,0.35)';
  ctx.letterSpacing = '3px';
  ctx.fillText('WASD — MOVE   MOUSE — AIM   CLICK — FIRE   1-4 — WEAPONS', sw * 0.5, sh - 22);
  ctx.restore();
}

function _clickMainMenu(x, y) {
  const btnW = 260, btnH = 48, btnGap = 16;
  const startY = window.innerHeight * 0.54;
  const sw = window.innerWidth;

  MAIN_BUTTONS.forEach((btn, i) => {
    const bx = sw * 0.5 - btnW * 0.5;
    const by = startY + i * (btnH + btnGap);
    if (x >= bx && x <= bx + btnW && y >= by && y <= by + btnH) {
      playUIConfirm();
      if (btn.id === 'campaign') {
        setScreen(SCREEN.LOADOUT);
        if (callbacks.onStartCampaign) callbacks.onStartCampaign(0);
      } else if (btn.id === 'mission') {
        setScreen(SCREEN.MISSION_SELECT);
      } else if (btn.id === 'endless') {
        if (callbacks.onStartEndless) callbacks.onStartEndless();
      }
    }
  });
}

// ─── Mission Select ───────────────────────────────────────────────────────────
function renderMissionSelect(ctx, sw, sh) {
  _renderMenuBg(ctx, sw, sh);

  ctx.save();

  // Title
  ctx.font        = 'bold 18px "Courier New"';
  ctx.textAlign   = 'center';
  ctx.letterSpacing = '8px';
  ctx.fillStyle   = '#00e5ff';
  ctx.shadowColor = '#00e5ff';
  ctx.shadowBlur  = 10;
  ctx.fillText('MISSION SELECT', sw * 0.5, 50);
  ctx.shadowBlur  = 0;

  // Divider
  ctx.strokeStyle = 'rgba(0,229,255,0.2)';
  ctx.lineWidth   = 0.5;
  ctx.beginPath();
  ctx.moveTo(40, 62); ctx.lineTo(sw - 40, 62);
  ctx.stroke();

  // Grid of missions
  const cols = 4, rows = 3;
  const cellW = Math.min(200, (sw - 80) / cols);
  const cellH = 90;
  const gridW = cols * cellW + (cols - 1) * 12;
  const gridX = (sw - gridW) * 0.5;
  const gridY = 90;

  CONFIG.MISSIONS.forEach((m, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx  = gridX + col * (cellW + 12);
    const cy  = gridY + row * (cellH + 12);
    const locked = idx >= unlockedMissions;
    const hov    = !locked && _isHover(cx, cy, cellW, cellH);
    const sel    = idx === selectedMission;

    _drawMissionCell(ctx, cx, cy, cellW, cellH, m, idx, locked, hov, sel);
  });

  // Selected mission detail panel
  if (selectedMission < CONFIG.MISSIONS.length) {
    _drawMissionDetail(ctx, sw, sh, CONFIG.MISSIONS[selectedMission]);
  }

  // Back button
  _drawButton(ctx, 40, sh - 65, 120, 38, '← BACK', _isHover(40, sh - 65, 120, 38), '#aabbcc');

  // Deploy button
  const locked = selectedMission >= unlockedMissions;
  _drawButton(ctx, sw - 200, sh - 65, 160, 38, 'DEPLOY →',
    !locked && _isHover(sw - 200, sh - 65, 160, 38),
    locked ? '#556677' : '#00e5ff');

  ctx.restore();
}

function _drawMissionCell(ctx, x, y, w, h, m, idx, locked, hov, sel) {
  ctx.save();

  const baseAlpha = locked ? 0.25 : 1.0;
  ctx.globalAlpha = baseAlpha;

  // Background
  ctx.fillStyle = sel   ? 'rgba(0,60,100,0.7)'
                : hov   ? 'rgba(0,40,70,0.6)'
                : 'rgba(0,15,35,0.6)';
  ctx.strokeStyle = sel   ? '#00e5ff'
                  : hov   ? 'rgba(0,200,255,0.4)'
                  : 'rgba(0,100,160,0.2)';
  ctx.lineWidth = sel ? 1.5 : 0.5;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  if (locked) {
    ctx.font      = '16px "Courier New"';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(100,130,160,0.5)';
    ctx.fillText('🔒', x + w * 0.5, y + h * 0.55);
    ctx.font      = '8px "Courier New"';
    ctx.fillStyle = 'rgba(100,130,160,0.4)';
    ctx.fillText(`MISSION ${idx + 1}`, x + w * 0.5, y + h - 8);
    ctx.restore();
    return;
  }

  // Number
  ctx.font      = 'bold 9px "Courier New"';
  ctx.textAlign = 'left';
  ctx.fillStyle = sel ? '#00e5ff' : 'rgba(0,180,220,0.55)';
  ctx.fillText(`${String(idx + 1).padStart(2, '0')}`, x + 8, y + 14);

  // Type badge
  const typeColors = {
    elimination: '#ff4422', assault: '#ff8800', hvt: '#ff2288',
    defense: '#44aaff', survival: '#ffcc00', stealth: '#00ffaa',
  };
  ctx.fillStyle = typeColors[m.type] || '#aabbcc';
  ctx.fillText(m.type.toUpperCase(), x + 28, y + 14);

  // Name
  ctx.font      = 'bold 11px "Courier New"';
  ctx.textAlign = 'left';
  ctx.fillStyle = sel ? '#ffffff' : 'rgba(200,220,240,0.85)';
  ctx.fillText(_truncate(m.name, 18), x + 8, y + 32);

  // TOD + weather
  ctx.font      = '8px "Courier New"';
  ctx.fillStyle = 'rgba(150,180,200,0.55)';
  ctx.fillText(`${m.timeOfDay}  ${m.weather}`, x + 8, y + 46);

  // Difficulty pips
  const d = m.difficulty || 1;
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = i < d
      ? (i < 3 ? '#44ff44' : i < 5 ? '#ffaa00' : '#ff4422')
      : 'rgba(255,255,255,0.1)';
    ctx.fillRect(x + 8 + i * 10, y + h - 14, 8, 4);
  }

  ctx.restore();
}

function _drawMissionDetail(ctx, sw, sh, def) {
  if (!def) return;
  const px = 40, py = sh * 0.62;
  const pw = sw - 80, ph = sh - py - 80;

  ctx.save();
  ctx.fillStyle   = 'rgba(0,12,28,0.7)';
  ctx.strokeStyle = 'rgba(0,200,255,0.15)';
  ctx.lineWidth   = 0.5;
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeRect(px, py, pw, ph);

  ctx.font      = 'bold 11px "Courier New"';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#aaddff';
  ctx.fillText(`${def.name} — ${def.objective}`, px + 12, py + 18);

  ctx.font      = '9px "Courier New"';
  ctx.fillStyle = 'rgba(160,190,210,0.65)';
  const enemies = (def.enemies || []).map(g => `${g.count}× ${g.type}`).join('  |  ');
  ctx.fillText(enemies, px + 12, py + 34);
  ctx.restore();
}

function _clickMissionSelect(x, y) {
  const sw = window.innerWidth, sh = window.innerHeight;
  const cols = 4;
  const cellW = Math.min(200, (sw - 80) / cols);
  const cellH = 90;
  const gridW = cols * cellW + (cols - 1) * 12;
  const gridX = (sw - gridW) * 0.5;
  const gridY = 90;

  CONFIG.MISSIONS.forEach((m, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx  = gridX + col * (cellW + 12);
    const cy  = gridY + row * (cellH + 12);
    if (x >= cx && x <= cx + cellW && y >= cy && y <= cy + cellH) {
      if (idx < unlockedMissions) {
        selectedMission = idx;
        playUIClick();
      }
    }
  });

  // Back
  if (x >= 40 && x <= 160 && y >= sh - 65 && y <= sh - 27) {
    playUIClick();
    setScreen(SCREEN.MAIN_MENU);
  }

  // Deploy
  if (x >= sw - 200 && x <= sw - 40 && y >= sh - 65 && y <= sh - 27) {
    if (selectedMission < unlockedMissions) {
      playUIConfirm();
      setScreen(SCREEN.LOADOUT);
      if (callbacks.onStartMission) callbacks.onStartMission(selectedMission);
    }
  }
}

// ─── Results ──────────────────────────────────────────────────────────────────
function renderResults(ctx, sw, sh) {
  _renderMenuBg(ctx, sw, sh);

  ctx.save();

  const success = resultsData.success;
  const color   = success ? '#44ff88' : '#ff4422';
  const glow    = success ? '#00ff66' : '#ff2200';
  const label   = success ? 'MISSION COMPLETE' : 'MISSION FAILED';

  // Result label
  ctx.font        = 'bold 36px "Courier New"';
  ctx.textAlign   = 'center';
  ctx.letterSpacing = '10px';
  ctx.fillStyle   = color;
  ctx.shadowColor = glow;
  ctx.shadowBlur  = 25 + 8 * Math.sin(screenTime * 3);
  ctx.fillText(label, sw * 0.5, sh * 0.28);
  ctx.shadowBlur  = 0;

  // Mission name
  ctx.font      = '14px "Courier New"';
  ctx.fillStyle = 'rgba(200,220,240,0.65)';
  ctx.letterSpacing = '4px';
  ctx.fillText(resultsData.missionName || '', sw * 0.5, sh * 0.28 + 36);

  // Stats panel
  const pw = 340, ph = 160;
  const px = sw * 0.5 - pw * 0.5;
  const py = sh * 0.42;

  ctx.fillStyle   = 'rgba(0,12,28,0.8)';
  ctx.strokeStyle = `rgba(${success ? '0,255,100' : '255,50,30'},0.25)`;
  ctx.lineWidth   = 1;
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeRect(px, py, pw, ph);

  const stats = [
    { label: 'SCORE',   value: _formatScore(resultsData.score || 0), color: '#ffcc00' },
    { label: 'KILLS',   value: String(resultsData.kills || 0),        color: '#ff8844' },
    { label: 'MISSION', value: `${resultsData.missionIndex + 1} / ${CONFIG.MISSIONS.length}`, color: '#aaddff' },
  ];

  stats.forEach((s, i) => {
    const row = py + 28 + i * 44;
    ctx.font      = '10px "Courier New"';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(150,180,200,0.55)';
    ctx.fillText(s.label, px + 24, row);

    ctx.font      = 'bold 20px "Courier New"';
    ctx.textAlign = 'right';
    ctx.fillStyle = s.color;
    ctx.shadowColor = s.color;
    ctx.shadowBlur  = 5;
    ctx.fillText(s.value, px + pw - 24, row);
    ctx.shadowBlur  = 0;
  });

  // Buttons
  const bw = 180, bh = 44, bgap = 16;
  const bstartX = sw * 0.5 - (bw * 2 + bgap) * 0.5;
  const bY = py + ph + 30;

  const btns = success
    ? [{ id: 'next', label: 'NEXT MISSION' }, { id: 'menu', label: 'MAIN MENU' }]
    : [{ id: 'retry', label: 'RETRY' },        { id: 'menu', label: 'MAIN MENU' }];

  btns.forEach((btn, i) => {
    const bx   = bstartX + i * (bw + bgap);
    const hov  = _isHover(bx, bY, bw, bh);
    const bcol = i === 0 ? (success ? '#44ff88' : '#ffcc00') : '#aabbcc';
    _drawButton(ctx, bx, bY, bw, bh, btn.label, hov, bcol);
  });

  ctx.restore();
}

function _clickResults(x, y) {
  const sw = window.innerWidth, sh = window.innerHeight;
  const pw = 340, ph = 160;
  const py = sh * 0.42;
  const bw = 180, bh = 44, bgap = 16;
  const bstartX = sw * 0.5 - (bw * 2 + bgap) * 0.5;
  const bY = py + ph + 30;
  const success = resultsData.success;

  const btns = success
    ? [{ id: 'next' }, { id: 'menu' }]
    : [{ id: 'retry' }, { id: 'menu' }];

  btns.forEach((btn, i) => {
    const bx = bstartX + i * (bw + bgap);
    if (x >= bx && x <= bx + bw && y >= bY && y <= bY + bh) {
      playUIConfirm();
      if (btn.id === 'next' && callbacks.onNextMission) callbacks.onNextMission();
      if (btn.id === 'retry' && callbacks.onRetry)      callbacks.onRetry();
      if (btn.id === 'menu')  { setScreen(SCREEN.MAIN_MENU); }
    }
  });
}

// ─── Game Over ────────────────────────────────────────────────────────────────
function renderGameOver(ctx, sw, sh) {
  _renderMenuBg(ctx, sw, sh);
  ctx.save();

  ctx.font        = 'bold 48px "Courier New"';
  ctx.textAlign   = 'center';
  ctx.letterSpacing = '12px';
  ctx.fillStyle   = '#ff4422';
  ctx.shadowColor = '#ff2200';
  ctx.shadowBlur  = 20 + 8 * Math.sin(screenTime * 2);
  ctx.fillText('GAME OVER', sw * 0.5, sh * 0.35);
  ctx.shadowBlur  = 0;

  ctx.font      = '12px "Courier New"';
  ctx.fillStyle = 'rgba(200,180,160,0.6)';
  ctx.letterSpacing = '4px';
  ctx.fillText('YOUR SHIP HAS BEEN DESTROYED', sw * 0.5, sh * 0.35 + 44);

  // Final score
  ctx.font      = 'bold 28px "Courier New"';
  ctx.fillStyle = '#ffcc00';
  ctx.shadowColor = '#ffcc00';
  ctx.shadowBlur  = 10;
  ctx.fillText(_formatScore(resultsData.score || 0), sw * 0.5, sh * 0.5);
  ctx.shadowBlur  = 0;
  ctx.font      = '10px "Courier New"';
  ctx.fillStyle = 'rgba(200,180,100,0.5)';
  ctx.fillText('FINAL SCORE', sw * 0.5, sh * 0.5 + 20);

  // Buttons
  const bw = 160, bh = 44, bgap = 14;
  const bstartX = sw * 0.5 - (bw * 2 + bgap) * 0.5;
  const bY = sh * 0.62;

  [{ id: 'retry', label: 'RETRY' }, { id: 'menu', label: 'MAIN MENU' }]
    .forEach((btn, i) => {
      const bx  = bstartX + i * (bw + bgap);
      const hov = _isHover(bx, bY, bw, bh);
      _drawButton(ctx, bx, bY, bw, bh, btn.label, hov, i === 0 ? '#ff8844' : '#aabbcc');
    });

  ctx.restore();
}

function _clickGameOver(x, y) {
  const sw = window.innerWidth, sh = window.innerHeight;
  const bw = 160, bh = 44, bgap = 14;
  const bstartX = sw * 0.5 - (bw * 2 + bgap) * 0.5;
  const bY = sh * 0.62;
  const btns = [{ id: 'retry' }, { id: 'menu' }];
  btns.forEach((btn, i) => {
    const bx = bstartX + i * (bw + bgap);
    if (x >= bx && x <= bx + bw && y >= bY && y <= bY + bh) {
      playUIConfirm();
      if (btn.id === 'retry' && callbacks.onRetry) callbacks.onRetry();
      if (btn.id === 'menu')  setScreen(SCREEN.MAIN_MENU);
    }
  });
}

// ─── Button renderer ──────────────────────────────────────────────────────────
function _drawButton(ctx, x, y, w, h, label, hovered, accentColor = '#00e5ff') {
  ctx.save();

  if (hovered) {
    ctx.shadowColor = accentColor;
    ctx.shadowBlur  = 14;
  }

  ctx.fillStyle   = hovered ? `rgba(0,40,80,0.8)` : 'rgba(0,15,35,0.75)';
  ctx.strokeStyle = hovered ? accentColor : 'rgba(0,160,200,0.25)';
  ctx.lineWidth   = hovered ? 1.5 : 0.5;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  // Corner ticks
  if (hovered) {
    const tc = 6;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth   = 1.5;
    [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]
      .forEach(([cx, cy, sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(cx, cy + sy * tc); ctx.lineTo(cx, cy); ctx.lineTo(cx + sx * tc, cy);
        ctx.stroke();
      });
  }

  ctx.shadowBlur  = 0;
  ctx.font        = `bold 12px "Courier New"`;
  ctx.textAlign   = 'center';
  ctx.letterSpacing = '3px';
  ctx.fillStyle   = hovered ? accentColor : 'rgba(180,210,230,0.8)';
  ctx.shadowColor = hovered ? accentColor : 'transparent';
  ctx.shadowBlur  = hovered ? 6 : 0;
  ctx.fillText(label, x + w * 0.5, y + h * 0.58);
  ctx.shadowBlur  = 0;

  ctx.restore();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function _isHover(x, y, w, h) {
  return mouseX >= x && mouseX <= x + w && mouseY >= y && mouseY <= y + h;
}

function _truncate(str, maxLen) {
  return str.length > maxLen ? str.slice(0, maxLen - 1) + '…' : str;
}

function _formatScore(score) {
  return score.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function _loadProgress() {
  try {
    const saved = localStorage.getItem('nsc_progress');
    if (saved) {
      const data = JSON.parse(saved);
      unlockedMissions = data.unlocked || 1;
    }
  } catch (e) {}
}

function _saveProgress() {
  try {
    localStorage.setItem('nsc_progress', JSON.stringify({ unlocked: unlockedMissions }));
  } catch (e) {}
}

// END FILE

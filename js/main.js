// FILE: js/main.js

import { CONFIG } from './core/config.js';
import { initEngine, getViewport, getTimeScale } from './core/engine.js';
import { initCamera, setCameraScreenSize, updateCamera, applyCameraTransform, restoreCamera } from './core/camera.js';
import { initInput, updateInput, syncMouseWorld, getMouseScreen, onPause, onSonarPing, onWeaponSwitch } from './core/input.js';
import { initAudio, resumeAudio } from './core/audio.js';

import { initOcean, updateOcean, renderOcean, renderGodRays, setEnvironmentRef } from './world/ocean.js';
import { renderSky, renderStars, renderMoon, renderEnvironmentFront, renderNightLighting, getEnvironment } from './world/environment.js';
import { initIslands, updateIslands, renderIslands, getIslands, damageStructure } from './world/islands.js';
import { updateParticles, renderParticles, clearAllParticles } from './world/particles.js';

import { beginShipRenderFrame, drawShip } from './rendering/ship-renderer.js';
import { updateEffects, renderEffects, renderSonarRings, updateSonarRings } from './rendering/effects.js';
import {
  updatePostProcessing, renderPostProcessing, renderSlowMoEffect,
  renderScorePopups, updateScorePopups,
  renderKillBanner, updateKillBanner,
  renderWeaponNotification, updateWeaponNotification,
} from './rendering/post-processing.js';

import { initPlayer, updatePlayer, getPlayer, getPlayerX, getPlayerY, damagePlayer, isPlayerAlive, getScore, applyUpgrade } from './gameplay/player.js';
import {
  initWeapons, updateWeapons, updateEnemyProjectiles,
  renderProjectiles, renderWeaponOverlays, renderEnemyProjectiles,
  spawnEnemyProjectile, getWeaponSlots,
} from './gameplay/weapons.js';
import { initDrone, updateDroneSystem, renderDrone } from './gameplay/drones.js';
import { clearEnemies, updateEnemies, renderEnemies, getEnemies, damageEnemiesInRadius, damageEnemy } from './gameplay/enemies.js';
import { initMission, updateMission, renderMissionOverlays, triggerMissionSonarPing } from './gameplay/missions.js';
import { initLoadoutScreen, renderLoadoutScreen, setLoadoutMousePos, setLoadoutClick } from './gameplay/loadout.js';

import { updateHUD, renderHUD, renderPauseOverlay, hitTestPauseButtons } from './ui/hud.js';
import { updateMinimap, renderMinimap } from './ui/minimap.js';
import {
  initScreens, setScreen, SCREEN,
  updateScreen, renderScreen,
  handleScreenClick, handleScreenMouseMove,
  setUnlockedMissions, setResultsData,
} from './ui/screens.js';

// ─── Game state ───────────────────────────────────────────────────────────────
const gs = {
  screen:            SCREEN.MAIN_MENU,
  missionIndex:      0,
  paused:            false,
  killCount:         0,
  totalKills:        0,
  unlockedMissions:  1,
  campaignMode:      true,
  playerDeadHandled: false,
  currentSlot:       0,
};

// ─── Entry point ─────────────────────────────────────────────────────────────
window.addEventListener('load', () => {
  _showLoadingScreen();
  _runLoadSequence().then(() => {
    _hideLoadingScreen();
    _initGame();
  });
}, { once: true });

// ─── Loading ──────────────────────────────────────────────────────────────────
async function _runLoadSequence() {
  const steps = [
    'Initializing systems...',
    'Loading ocean shaders...',
    'Arming weapon systems...',
    'Calibrating radar...',
    'Mission briefing...',
  ];
  for (let i = 0; i < steps.length; i++) {
    const statusEl = document.getElementById('loading-status');
    const barEl    = document.getElementById('loading-bar');
    if (statusEl) statusEl.textContent = steps[i].toUpperCase();
    if (barEl)    barEl.style.width    = ((i + 1) / steps.length * 100) + '%';
    await new Promise(r => setTimeout(r, 200 + Math.random() * 180));
  }
}

function _showLoadingScreen() {
  const el = document.getElementById('loading-screen');
  if (el) el.classList.remove('hidden');
}

function _hideLoadingScreen() {
  const el = document.getElementById('loading-screen');
  if (!el) return;
  el.style.transition = 'opacity 0.5s';
  el.style.opacity    = '0';
  setTimeout(() => el.classList.add('hidden'), 550);
}

// ─── Game initialization ──────────────────────────────────────────────────────
function _initGame() {
  initAudio();
  initEngine(_update, _render);

  const { width: sw, height: sh } = getViewport();
  initCamera(sw, sh);
  initInput();

  initOcean(CONFIG.ISLANDS);
  setEnvironmentRef(getEnvironment());

  onPause(() => {
    if (gs.screen === SCREEN.PLAYING) _togglePause();
  });
  onSonarPing(() => {
    if (gs.screen === SCREEN.PLAYING) triggerMissionSonarPing();
  });
  onWeaponSwitch((idx, dir) => {
    if (idx !== null && idx !== undefined && dir === undefined) {
      gs.currentSlot = idx;
    } else if (dir !== undefined) {
      gs.currentSlot = ((gs.currentSlot + dir) + 4) % 4;
    }
  });

  initScreens({
    onStartCampaign: (idx) => _startLoadout(idx, true),
    onStartMission:  (idx) => _startLoadout(idx, false),
    onStartEndless:  ()    => _startEndless(),
    onNextMission:   ()    => _nextMission(),
    onRetry:         ()    => _retryMission(),
  });

  const canvas = document.getElementById('game-canvas');

  canvas.addEventListener('mousemove', e => {
    handleScreenMouseMove(e.clientX, e.clientY);
    if (gs.screen === SCREEN.LOADOUT) setLoadoutMousePos(e.clientX, e.clientY);
  });

  canvas.addEventListener('click', e => {
    resumeAudio();
    const x = e.clientX, y = e.clientY;

    if (gs.screen === SCREEN.LOADOUT) {
      setLoadoutClick(x, y);
      return;
    }
    if (gs.screen === SCREEN.PAUSED) {
      const { width, height } = getViewport();
      const btn = hitTestPauseButtons(x, y, width, height);
      if (btn === 'resume')  _togglePause();
      if (btn === 'restart') { gs.paused = false; _retryMission(); }
      if (btn === 'quit')    { gs.paused = false; gs.screen = SCREEN.MAIN_MENU; setScreen(SCREEN.MAIN_MENU); }
      return;
    }
    if (gs.screen !== SCREEN.PLAYING) {
      handleScreenClick(x, y);
    }
  });

  window.addEventListener('resize', () => {
    const { width, height } = getViewport();
    setCameraScreenSize(width, height);
  });
}

// ─── Mission lifecycle ────────────────────────────────────────────────────────
function _startLoadout(missionIndex, campaignMode) {
  gs.missionIndex = missionIndex;
  gs.campaignMode = campaignMode;
  gs.screen       = SCREEN.LOADOUT;
  setScreen(SCREEN.LOADOUT);

  const mDef = CONFIG.MISSIONS[missionIndex];
  initLoadoutScreen(mDef, (result) => _deployMission(missionIndex, result));
}

function _deployMission(missionIndex, loadoutResult) {
  gs.screen            = SCREEN.PLAYING;
  gs.paused            = false;
  gs.killCount         = 0;
  gs.playerDeadHandled = false;
  setScreen(SCREEN.PLAYING);

  initPlayer();
  if (loadoutResult?.upgrade) applyUpgrade(loadoutResult.upgrade);
  initWeapons(loadoutResult?.brahmos, loadoutResult?.torpedo, loadoutResult?.agni5);
  initDrone(loadoutResult?.drone || 'machinegun');
  clearAllParticles();

  initMission(
    missionIndex,
    () => _onMissionSuccess(),
    () => _onMissionFailed()
  );
}

function _onMissionSuccess() {
  gs.unlockedMissions = Math.max(
    gs.unlockedMissions,
    Math.min(gs.missionIndex + 2, CONFIG.MISSIONS.length)
  );
  setUnlockedMissions(gs.unlockedMissions);
  _transitionToResults(true);
}

function _onMissionFailed() {
  _transitionToResults(false);
}

function _transitionToResults(success) {
  setResultsData({
    success,
    missionName:  CONFIG.MISSIONS[gs.missionIndex]?.name || '',
    score:        getScore(),
    kills:        gs.killCount,
    missionIndex: gs.missionIndex,
  });
  setTimeout(() => {
    gs.screen = SCREEN.RESULTS;
    setScreen(SCREEN.RESULTS);
  }, 2800);
}

function _nextMission() {
  const next = gs.missionIndex + 1;
  if (next >= CONFIG.MISSIONS.length) {
    gs.screen = SCREEN.MAIN_MENU;
    setScreen(SCREEN.MAIN_MENU);
    return;
  }
  _startLoadout(next, gs.campaignMode);
}

function _retryMission()  { _startLoadout(gs.missionIndex, gs.campaignMode); }
function _startEndless()  { _startLoadout(CONFIG.MISSIONS.length - 1, false); }

function _togglePause() {
  gs.paused = !gs.paused;
  gs.screen = gs.paused ? SCREEN.PAUSED : SCREEN.PLAYING;
  setScreen(gs.screen);
}

// ─── Update ───────────────────────────────────────────────────────────────────
function _update(dt, frameCount) {
  updateInput();
  syncMouseWorld();
  updateScreen(dt);
  updatePostProcessing(dt);
  updateScorePopups();
  updateKillBanner();
  updateWeaponNotification();

  if (gs.screen === SCREEN.PLAYING && !gs.paused) {
    _updateGameplay(dt, frameCount);
  } else if (gs.screen === SCREEN.PAUSED) {
    updateCamera(dt);
    updateHUD(dt);
  }
}

function _updateGameplay(dt, frameCount) {
  updatePlayer(dt, frameCount);
  updateCamera(dt);

  updateWeapons(dt, getEnemies(), _damageCallback);
  updateEnemyProjectiles(dt, getPlayer(), _onPlayerHit);
  updateEnemies(dt, (x, y, vx, vy, dmg, type) => spawnEnemyProjectile(x, y, vx, vy, dmg, type));

  updateDroneSystem(dt);
  updateOcean(dt);
  updateIslands(dt, getPlayerX(), getPlayerY(),
    (p) => spawnEnemyProjectile(p.x, p.y, p.vx, p.vy, p.dmg, p.type)
  );

  updateParticles();
  updateEffects();
  updateSonarRings();
  updateMission(dt);
  updateHUD(dt);
  updateMinimap(dt);

  if (!isPlayerAlive() && !gs.playerDeadHandled) {
    gs.playerDeadHandled = true;
    setTimeout(() => {
      setResultsData({
        success:      false,
        missionName:  CONFIG.MISSIONS[gs.missionIndex]?.name || '',
        score:        getScore(),
        kills:        gs.killCount,
        missionIndex: gs.missionIndex,
      });
      gs.screen = SCREEN.GAME_OVER;
      setScreen(SCREEN.GAME_OVER);
    }, 2200);
  }
}

// ─── Damage callbacks ─────────────────────────────────────────────────────────
function _damageCallback(cx, cy, damage, radius, directEnemy) {
  let kills = 0;

  if (directEnemy) {
    const killed = damageEnemy(directEnemy, damage, cx, cy);
    if (killed) { kills++; gs.killCount++; gs.totalKills++; }
  } else if (cx !== null && cx !== undefined) {
    kills = damageEnemiesInRadius(cx, cy, damage, radius);
    gs.killCount  += kills;
    gs.totalKills += kills;

    // Structure damage for area weapons
    const islands = getIslands();
    for (let ii = 0; ii < islands.length; ii++) {
      const isl = islands[ii];
      for (let si = 0; si < isl.structures.length; si++) {
        const s = isl.structures[si];
        if (s.dead) continue;
        const dx = cx - s.x, dy = cy - s.y;
        const d  = Math.sqrt(dx * dx + dy * dy);
        if (d <= radius + s.type.radius) {
          const falloff = Math.max(0.1, 1 - d / (radius + 1));
          damageStructure(ii, si, Math.round(damage * falloff));
        }
      }
    }
  }
  return kills;
}

function _onPlayerHit(damage, fromX, fromY, type) {
  const profile = type === 'torpedo'
    ? 'HIT_TORPEDO'
    : (type === 'missile' || type === 'homing_missile')
    ? 'HIT_MISSILE'
    : 'HIT_CANNON';
  damagePlayer(damage, fromX, fromY, profile);
}

// ─── Render ───────────────────────────────────────────────────────────────────
function _render(ctx, hudCtx, sw, sh) {
  switch (gs.screen) {
    case SCREEN.MAIN_MENU:
    case SCREEN.MISSION_SELECT:
    case SCREEN.RESULTS:
    case SCREEN.GAME_OVER:
      renderScreen(ctx, sw, sh);
      return;

    case SCREEN.LOADOUT:
      renderLoadoutScreen(ctx, sw, sh);
      return;

    case SCREEN.PLAYING:
    case SCREEN.PAUSED:
      _renderWorld(ctx, hudCtx, sw, sh);
      if (gs.screen === SCREEN.PAUSED) renderPauseOverlay(hudCtx, sw, sh);
      return;
  }
}

function _renderWorld(ctx, hudCtx, sw, sh) {
  const env = getEnvironment();

  // Atmosphere
  renderSky(ctx, sw, sh);
  renderStars(ctx, sw, sh);
  renderMoon(ctx, sw, sh);

  // Ocean
  renderOcean(ctx, sw, sh);
  renderGodRays(ctx, sw, sh, env);

  // World-space pass
  applyCameraTransform(ctx);

  renderIslands(ctx);
  renderParticles(ctx);
  renderEnemies(ctx);

  // Player
  const player = getPlayer();
  if (player && player.alive) {
    ctx.save();
    if (player._sinkAlpha < 1.0) ctx.globalAlpha = _clamp(player._sinkAlpha, 0, 1);
    beginShipRenderFrame();
    drawShip(ctx, {
      x:        player.x,
      y:        player.y + (player._sinkY || 0),
      angle:    player.angle,
      tilt:     player.tilt,
      type:     'player',
      hp:       player.hp,
      maxHp:    player.maxHp,
      turrets:  player.turrets,
      vlsFlash: player.vlsFlash,
      hitFlash: player.hitFlash,
    });
    ctx.restore();
  }

  renderProjectiles(ctx);
  renderEnemyProjectiles(ctx);
  renderEffects(ctx);
  renderSonarRings(ctx);
  renderDrone(ctx);
  renderMissionOverlays(ctx, sw, sh);
  renderWeaponOverlays(ctx, sw, sh);

  restoreCamera(ctx);

  // Screen-space effects
  renderNightLighting(ctx, sw, sh);
  renderEnvironmentFront(ctx, sw, sh);
  renderPostProcessing(ctx, sw, sh);

  const ts = getTimeScale();
  if (ts < 0.9) renderSlowMoEffect(ctx, sw, sh, ts);

  // HUD layer (on hudCtx so it's always sharp)
  renderHUD(hudCtx, sw, sh);
  renderMinimap(hudCtx, sw, sh);
  renderScorePopups(hudCtx);
  renderKillBanner(hudCtx, sw, sh);
  renderWeaponNotification(hudCtx, sw, sh);
  _renderCrosshair(hudCtx);
}

// ─── Crosshair ────────────────────────────────────────────────────────────────
function _renderCrosshair(ctx) {
  if (gs.screen !== SCREEN.PLAYING) return;
  const { x: mx, y: my } = getMouseScreen();
  const slots  = getWeaponSlots();
  const slot   = slots[_clamp(gs.currentSlot, 0, 3)];
  const colorMap = { cannon: '#ffee44', brahmos: '#ff7700', torpedo: '#44aaff', agni5: '#ff4422' };
  const color  = (slot?.def?.id && colorMap[slot.def.id]) || '#00e5ff';

  ctx.save();
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur  = 5;
  ctx.lineWidth   = 1;

  const arm = 10, gap = 4;
  ctx.beginPath();
  ctx.moveTo(mx - arm - gap, my); ctx.lineTo(mx - gap, my);
  ctx.moveTo(mx + gap, my);       ctx.lineTo(mx + arm + gap, my);
  ctx.moveTo(mx, my - arm - gap); ctx.lineTo(mx, my - gap);
  ctx.moveTo(mx, my + gap);       ctx.lineTo(mx, my + arm + gap);
  ctx.stroke();

  ctx.shadowBlur = 8;
  ctx.fillStyle  = color;
  ctx.beginPath();
  ctx.arc(mx, my, 1.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.restore();
}

function _clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

// END FILE

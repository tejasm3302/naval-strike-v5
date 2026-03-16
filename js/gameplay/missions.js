// FILE: js/gameplay/missions.js

import { CONFIG, clamp, dist, angleTo } from '../core/config.js';
import { getPlayerX, getPlayerY, isPlayerAlive, getPlayer, addScore } from './player.js';
import {
  spawnEnemy, clearEnemies, getEnemies, getAliveEnemyCount,
  hasEnemiesLeft, damageEnemiesInRadius, revealEnemiesInRadius,
} from './enemies.js';
import { initDrone, updateDroneSystem, renderDrone, getDroneState } from './drones.js';
import { initIslands, updateIslands, renderIslands, getMissionObjectivesRemaining } from '../world/islands.js';
import { initEnvironment, setTargetTOD, setTargetWeather, updateEnvironment, renderSky, renderStars, renderMoon, renderEnvironmentFront, renderNightLighting, getEnvironment } from '../world/environment.js';
import { triggerSonarPing, updateSonarRings, renderSonarRings } from '../rendering/effects.js';
import { canSonarPing, fireSonarPing } from './player.js';
import { playSonarPing } from '../core/audio.js';
import { setMusicLayer, startCombatPerc, stopCombatPerc, playVictoryStinger, playDefeatStinger, setWeatherIntensity } from '../core/audio.js';
import { showKillBanner } from '../rendering/post-processing.js';

// ─── Mission state machine ─────────────────────────────────────────────────────
export const MISSION_STATUS = {
  BRIEFING:   'briefing',
  ACTIVE:     'active',
  SUCCESS:    'success',
  FAILED:     'failed',
  COMPLETED:  'completed',
};

const state = {
  currentMissionIndex: 0,
  status: MISSION_STATUS.BRIEFING,
  missionDef: null,

  // Type-specific tracking
  elimination: {
    totalSpawned: 0,
    remaining: 0,
  },
  assault: {
    structuresTotal: 0,
    structuresRemaining: 0,
  },
  hvt: {
    target: null,           // ref to flagship enemy
    escapeEdge: null,       // { x, y } world-edge destination
    escaped: false,
  },
  defense: {
    convoyShips: [],        // { x, y, hp, alive, angle, vx, vy }
    convoyLostCount: 0,
    maxLoss: 1,             // lose if > this many lost
    waveTimer: 0,
    waveIndex: 0,
  },
  survival: {
    timerMs: 0,             // countdown in ms
    totalMs: 0,
    zone: null,             // { x, y, radius }
    inZone: false,
    outOfZoneTimer: 0,
    waveTimer: 0,
    waveIndex: 0,
    intensity: 1.0,
  },
  stealth: {
    sonarPingCooldown: 0,
    subsRemaining: 0,
    subsTotal: 0,
  },

  // Wave data for wave-spawning missions
  pendingWaves: [],
  spawnTimer:   0,

  // Transition
  resultTimer:  0,  // frames to display result before transitioning

  // Callbacks
  onSuccess: null,
  onFailure: null,
  onComplete: null,
};

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initMission(missionIndex, onSuccess, onFailure) {
  const def = CONFIG.MISSIONS[clamp(missionIndex, 0, CONFIG.MISSIONS.length - 1)];
  if (!def) return;

  state.currentMissionIndex = missionIndex;
  state.missionDef = def;
  state.status     = MISSION_STATUS.ACTIVE;
  state.onSuccess  = onSuccess;
  state.onFailure  = onFailure;
  state.resultTimer = 0;

  // Reset type state
  _resetTypeState();

  // Environment
  initEnvironment(def.timeOfDay, def.weather);
  setWeatherIntensity(def.weather === 'STORM' ? 1 : def.weather === 'RAIN' ? 0.5 : 0);

  // Islands (with structures for assault missions)
  initIslands(def.structures || 0);

  // Spawn initial enemies
  _setupMissionType(def);

  // Music
  setMusicLayer('combat');
  startCombatPerc(110);
}

function _resetTypeState() {
  state.elimination = { totalSpawned: 0, remaining: 0 };
  state.assault     = { structuresTotal: 0, structuresRemaining: 0 };
  state.hvt         = { target: null, escapeEdge: null, escaped: false };
  state.defense     = { convoyShips: [], convoyLostCount: 0, maxLoss: 1, waveTimer: 0, waveIndex: 0 };
  state.survival    = { timerMs: 0, totalMs: 0, zone: null, inZone: false, outOfZoneTimer: 0, waveTimer: 0, waveIndex: 0, intensity: 1.0 };
  state.stealth     = { sonarPingCooldown: 0, subsRemaining: 0, subsTotal: 0 };
  state.pendingWaves = [];
  state.spawnTimer   = 0;
}

function _setupMissionType(def) {
  clearEnemies();

  switch (def.type) {
    case 'elimination': _setupElimination(def); break;
    case 'assault':     _setupAssault(def);     break;
    case 'hvt':         _setupHVT(def);         break;
    case 'defense':     _setupDefense(def);      break;
    case 'survival':    _setupSurvival(def);     break;
    case 'stealth':     _setupStealth(def);      break;
  }
}

// ─── Mission type setup ───────────────────────────────────────────────────────
function _setupElimination(def) {
  let total = 0;
  for (const group of (def.enemies || [])) {
    _spawnEnemyGroup(group.type, group.count);
    total += group.count;
  }
  state.elimination.totalSpawned = total;
  state.elimination.remaining    = total;
}

function _setupAssault(def) {
  _setupElimination(def);
  const structCount = def.structures || 1;
  state.assault.structuresTotal     = structCount;
  state.assault.structuresRemaining = structCount;
}

function _setupHVT(def) {
  // Spawn escorts first
  for (const group of (def.enemies || [])) {
    if (group.type === 'cruiser' || group.type === 'carrier') continue;
    _spawnEnemyGroup(group.type, group.count);
  }

  // Spawn HVT (cruiser or carrier — last in list)
  const hvtGroup = (def.enemies || []).find(g => g.type === 'cruiser' || g.type === 'carrier');
  if (hvtGroup) {
    // HVT spawns at far edge, heading toward escape
    const spawnX = CONFIG.WORLD_WIDTH * 0.2 + Math.random() * CONFIG.WORLD_WIDTH * 0.6;
    const spawnY = 200;
    const hvt    = spawnEnemy(hvtGroup.type, spawnX, spawnY, { hpMult: 1.5 });
    if (hvt) {
      hvt.isHVT = true;
      state.hvt.target = hvt;
      // Flee toward bottom of map
      state.hvt.escapeEdge = { x: spawnX + (Math.random() - 0.5) * 400, y: CONFIG.WORLD_HEIGHT - 100 };
    }
  }
}

function _setupDefense(def) {
  const allyCount = def.allyCount || 3;
  const convoyStartX = 400;
  const convoyEndX   = CONFIG.WORLD_WIDTH - 400;
  const convoyY      = CONFIG.WORLD_HEIGHT * 0.5;

  state.defense.convoyShips = [];
  for (let i = 0; i < allyCount; i++) {
    state.defense.convoyShips.push({
      x:     convoyStartX + i * 60,
      y:     convoyY + (Math.random() - 0.5) * 80,
      hp:    800,
      maxHp: 800,
      alive: true,
      angle: 0,
      vx:    0.6,   // moving right across map
      vy:    (Math.random() - 0.5) * 0.1,
    });
  }
  state.defense.maxLoss  = 1;
  state.defense.waveTimer = 180;  // first wave in 3s

  // Queue enemy waves
  state.pendingWaves = _buildDefenseWaves(def);
}

function _buildDefenseWaves(def) {
  const waves = [];
  const groups = def.enemies || [];
  const batchSize = Math.ceil(groups.reduce((s, g) => s + g.count, 0) / 3);
  let batch = 0;
  for (const g of groups) {
    for (let i = 0; i < g.count; i++) {
      if (!waves[batch]) waves[batch] = [];
      waves[batch].push(g.type);
      if (waves[batch].length >= batchSize) batch++;
    }
  }
  return waves;
}

function _setupSurvival(def) {
  state.survival.totalMs = def.survivalTime || 180000;
  state.survival.timerMs = state.survival.totalMs;
  state.survival.zone    = {
    x:      getPlayerX(),
    y:      getPlayerY(),
    radius: 150,
  };
  state.survival.waveTimer = 120;
  state.survival.intensity = 1.0;
}

function _setupStealth(def) {
  // Spawn subs at random positions, all submerged
  const subGroup = (def.enemies || []).find(g => g.type === 'submarine');
  if (subGroup) {
    for (let i = 0; i < subGroup.count; i++) {
      const angle = (Math.PI * 2 * i) / subGroup.count + Math.random();
      const r     = 400 + Math.random() * 600;
      const sx    = clamp(getPlayerX() + Math.cos(angle) * r, 200, CONFIG.WORLD_WIDTH - 200);
      const sy    = clamp(getPlayerY() + Math.sin(angle) * r, 200, CONFIG.WORLD_HEIGHT - 200);
      spawnEnemy('submarine', sx, sy);
    }
    state.stealth.subsTotal     = subGroup.count;
    state.stealth.subsRemaining = subGroup.count;
  }
}

// ─── Spawn helpers ────────────────────────────────────────────────────────────
function _spawnEnemyGroup(type, count) {
  const px = getPlayerX(), py = getPlayerY();
  for (let i = 0; i < count; i++) {
    // Spawn off-screen from random edge
    const edge  = Math.floor(Math.random() * 4);
    let sx, sy;
    const margin = 200 + Math.random() * 300;
    switch (edge) {
      case 0: sx = Math.random() * CONFIG.WORLD_WIDTH;  sy = margin;                          break;
      case 1: sx = CONFIG.WORLD_WIDTH - margin;          sy = Math.random() * CONFIG.WORLD_HEIGHT; break;
      case 2: sx = Math.random() * CONFIG.WORLD_WIDTH;  sy = CONFIG.WORLD_HEIGHT - margin;    break;
      default:sx = margin;                               sy = Math.random() * CONFIG.WORLD_HEIGHT; break;
    }
    // Keep away from player start
    if (dist(sx, sy, px, py) < 300) {
      sx += (sx < px ? -1 : 1) * 200;
      sy += (sy < py ? -1 : 1) * 200;
    }
    spawnEnemy(type, sx, sy);
  }
}

// ─── Update ───────────────────────────────────────────────────────────────────
export function updateMission(dt) {
  if (state.status !== MISSION_STATUS.ACTIVE) {
    if (state.resultTimer > 0) {
      state.resultTimer--;
      if (state.resultTimer <= 0) {
        if (state.status === MISSION_STATUS.SUCCESS && state.onSuccess) state.onSuccess();
        if (state.status === MISSION_STATUS.FAILED  && state.onFailure) state.onFailure();
      }
    }
    return;
  }

  if (!isPlayerAlive()) {
    _failMission('SHIP DESTROYED');
    return;
  }

  // Update environment
  updateEnvironment(dt);

  // Update sonar ping cooldown
  if (state.stealth.sonarPingCooldown > 0) state.stealth.sonarPingCooldown--;

  // Type-specific update
  switch (state.missionDef?.type) {
    case 'elimination': _updateElimination(dt); break;
    case 'assault':     _updateAssault(dt);     break;
    case 'hvt':         _updateHVT(dt);         break;
    case 'defense':     _updateDefense(dt);     break;
    case 'survival':    _updateSurvival(dt);     break;
    case 'stealth':     _updateStealth(dt);     break;
  }

  // Spawn timer for wave-based missions
  if (state.pendingWaves.length > 0 && state.spawnTimer > 0) {
    state.spawnTimer--;
  }

  // Dynamic music
  const aliveCount = getAliveEnemyCount();
  if (aliveCount === 0) {
    setMusicLayer('base');
    stopCombatPerc();
  } else if (aliveCount > 4) {
    setMusicLayer('combat');
    startCombatPerc(state.missionDef?.difficulty > 4 ? 140 : 120);
  }
}

// ─── Type-specific updates ────────────────────────────────────────────────────
function _updateElimination(dt) {
  state.elimination.remaining = getAliveEnemyCount();
  if (state.elimination.remaining === 0) {
    _succeedMission();
  }
}

function _updateAssault(dt) {
  const structsLeft = getMissionObjectivesRemaining();
  state.assault.structuresRemaining = structsLeft;

  // Win when all structures AND all enemies destroyed
  if (structsLeft === 0 && getAliveEnemyCount() === 0) {
    _succeedMission();
  }
}

function _updateHVT(dt) {
  const hvt = state.hvt.target;
  if (!hvt) { _failMission('HVT UNKNOWN'); return; }

  // HVT drives toward escape point
  if (hvt.alive && !hvt.dying) {
    const ex = state.hvt.escapeEdge.x;
    const ey = state.hvt.escapeEdge.y;
    hvt.aiState = 'flee';
    hvt.fleeDir = { x: ex - hvt.x, y: ey - hvt.y };
    // Override normal AI: force movement toward escape
    const angle = angleTo(hvt.x, hvt.y, ex, ey);
    const def   = CONFIG.ENEMIES[hvt.defKey];
    hvt.vx = Math.cos(angle) * def.speed * 1.2;
    hvt.vy = Math.sin(angle) * def.speed * 1.2;
    hvt.angle = angle;
    hvt.x += hvt.vx;
    hvt.y += hvt.vy;

    // Escape check
    const escapeThreshold = 80;
    if (hvt.x < escapeThreshold || hvt.x > CONFIG.WORLD_WIDTH - escapeThreshold ||
        hvt.y < escapeThreshold || hvt.y > CONFIG.WORLD_HEIGHT - escapeThreshold) {
      state.hvt.escaped = true;
      _failMission('HVT ESCAPED');
      return;
    }
  }

  // Win if HVT is dead
  if (!hvt.alive) _succeedMission();
}

function _updateDefense(dt) {
  const def    = state.defense;
  const convoys = def.convoyShips;

  // Move convoy
  for (const c of convoys) {
    if (!c.alive) continue;
    c.x += c.vx;
    c.y += c.vy;
    c.angle = Math.atan2(c.vy, c.vx);

    // Convoy reached the far edge — that ship is safe
    if (c.x > CONFIG.WORLD_WIDTH - 200) {
      c.alive = false;
    }

    // Check enemies attacking convoy
    for (const e of getEnemies()) {
      if (!e.alive) continue;
      const d = dist(e.x, e.y, c.x, c.y);
      if (d < e.size + 40 && Math.random() > 0.97) {
        c.hp -= 15;
        if (c.hp <= 0) {
          c.alive = false;
          def.convoyLostCount++;
          showKillBanner('CONVOY SHIP LOST', `${def.maxLoss + 1 - def.convoyLostCount} LOSSES REMAINING`);
        }
      }
    }
  }

  // Spawn enemy waves
  def.waveTimer--;
  if (def.waveTimer <= 0 && state.pendingWaves.length > 0) {
    const wave = state.pendingWaves.shift();
    for (const type of wave) _spawnEnemyGroup(type, 1);
    def.waveTimer = 240;
  }

  // Fail condition
  if (def.convoyLostCount > def.maxLoss) {
    _failMission('CONVOY DESTROYED');
    return;
  }

  // All convoy ships either safe or destroyed — if not failed, success
  const allDone = convoys.every(c => !c.alive || c.x > CONFIG.WORLD_WIDTH - 200);
  if (allDone && def.convoyLostCount <= def.maxLoss) {
    _succeedMission();
  }
}

function _updateSurvival(dt) {
  const s  = state.survival;
  const px = getPlayerX(), py = getPlayerY();

  // Countdown timer
  s.timerMs -= dt * 1000;

  // Zone check
  if (s.zone) {
    const d = dist(px, py, s.zone.x, s.zone.y);
    s.inZone = d <= s.zone.radius;
    if (!s.inZone) {
      s.outOfZoneTimer += dt * 60;
      if (s.outOfZoneTimer > 300) {
        _failMission('ABANDONED POSITION');
        return;
      }
    } else {
      s.outOfZoneTimer = Math.max(0, s.outOfZoneTimer - 1);
    }
  }

  // Escalating waves
  s.waveTimer--;
  s.intensity = Math.min(3.0, 1.0 + (1 - s.timerMs / s.totalMs) * 2);
  if (s.waveTimer <= 0) {
    const waveSize = Math.ceil(s.intensity * 2);
    const types    = _getWaveTypesForDifficulty(state.missionDef?.difficulty || 1);
    for (let i = 0; i < waveSize; i++) {
      const type = types[Math.floor(Math.random() * types.length)];
      _spawnEnemyGroup(type, 1);
    }
    s.waveTimer = Math.max(120, 300 - Math.floor(s.intensity * 60));
  }

  if (s.timerMs <= 0) _succeedMission();
}

function _updateStealth(dt) {
  // Check subs remaining
  const subsAlive = getEnemies().filter(e => e.type === 'submarine' && e.alive).length;
  state.stealth.subsRemaining = subsAlive;
  if (subsAlive === 0) _succeedMission();
}

// ─── Sonar ping (stealth missions) ────────────────────────────────────────────
export function triggerMissionSonarPing() {
  if (!canSonarPing()) return false;
  fireSonarPing();
  playSonarPing();
  const px = getPlayerX(), py = getPlayerY();
  triggerSonarPing(px, py);
  revealEnemiesInRadius(px, py, 700, 300);
  return true;
}

// ─── Success / fail ───────────────────────────────────────────────────────────
function _succeedMission() {
  if (state.status !== MISSION_STATUS.ACTIVE) return;
  state.status      = MISSION_STATUS.SUCCESS;
  state.resultTimer = 180;
  setMusicLayer('base');
  stopCombatPerc();
  playVictoryStinger();
  showKillBanner('MISSION COMPLETE', `MISSION ${state.currentMissionIndex + 1} — SUCCESS`);

  // Bonus score for difficulty
  const bonus = (state.missionDef?.difficulty || 1) * 500;
  addScore(bonus);
}

function _failMission(reason) {
  if (state.status !== MISSION_STATUS.ACTIVE) return;
  state.status      = MISSION_STATUS.FAILED;
  state.resultTimer = 180;
  setMusicLayer('base');
  stopCombatPerc();
  playDefeatStinger();
  showKillBanner('MISSION FAILED', reason || '');
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function _getWaveTypesForDifficulty(diff) {
  if (diff <= 2) return ['patrol', 'patrol', 'destroyer'];
  if (diff <= 4) return ['patrol', 'destroyer', 'destroyer', 'cruiser'];
  return ['destroyer', 'cruiser', 'cruiser'];
}

// ─── Rendering pass (called from main render loop) ────────────────────────────
export function renderMissionOverlays(ctx, sw, sh) {
  const def = state.missionDef;
  if (!def) return;

  // Defense: draw convoy ships
  if (def.type === 'defense') {
    _renderConvoy(ctx);
  }

  // Survival: draw zone circle
  if (def.type === 'survival' && state.survival.zone) {
    _renderZone(ctx, state.survival);
  }
}

function _renderConvoy(ctx) {
  ctx.save();
  for (const c of state.defense.convoyShips) {
    if (!c.alive) continue;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);

    // Simple allied ship silhouette (green-tinted)
    ctx.fillStyle = '#2a5a3a';
    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.bezierCurveTo(20, -8, -20, -8, -30, -4);
    ctx.lineTo(-30, 4);
    ctx.bezierCurveTo(-20, 8, 20, 8, 30, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#3a8a4a';
    ctx.lineWidth = 1;
    ctx.stroke();

    // HP bar
    const bw  = 40, bh = 3;
    const hpT = c.hp / c.maxHp;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(-bw * 0.5, -16, bw, bh);
    ctx.fillStyle = '#44ff44';
    ctx.fillRect(-bw * 0.5, -16, bw * hpT, bh);

    ctx.restore();
  }
  ctx.restore();
}

function _renderZone(ctx, survivalState) {
  const z = survivalState.zone;
  const t = performance.now() * 0.001;
  const pulse = 0.6 + 0.4 * Math.sin(t * 2);
  const outside = !survivalState.inZone;

  ctx.save();
  // Zone fill
  ctx.globalAlpha = outsize => outside ? 0.06 + 0.04 * pulse : 0.04;
  ctx.globalAlpha = outside ? 0.08 + 0.04 * pulse : 0.04;
  ctx.fillStyle   = outside ? '#ff4422' : '#00aaff';
  ctx.beginPath();
  ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
  ctx.fill();

  // Zone ring
  ctx.globalAlpha = outside ? 0.7 * pulse : 0.35;
  ctx.strokeStyle = outside ? '#ff4422' : '#00e5ff';
  ctx.lineWidth   = outside ? 2.5 : 1.5;
  ctx.setLineDash([8, 4]);
  ctx.beginPath();
  ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// ─── Getters ──────────────────────────────────────────────────────────────────
export function getMissionStatus()       { return state.status; }
export function getMissionDef()          { return state.missionDef; }
export function getMissionIndex()        { return state.currentMissionIndex; }
export function getMissionTypeState()    { return state[state.missionDef?.type]; }

export function getMissionObjectiveText() {
  const def = state.missionDef;
  if (!def) return '';
  switch (def.type) {
    case 'elimination': {
      const rem = state.elimination.remaining;
      return `DESTROY ALL ENEMIES — ${rem} REMAINING`;
    }
    case 'assault': {
      const sRem = state.assault.structuresRemaining;
      const eRem = getAliveEnemyCount();
      return `STRUCTURES: ${sRem}  ENEMIES: ${eRem}`;
    }
    case 'hvt':
      return state.hvt.target?.alive
        ? 'ELIMINATE THE FLAGSHIP'
        : 'FLAGSHIP DESTROYED';
    case 'defense': {
      const lost = state.defense.convoyLostCount;
      const max  = state.defense.maxLoss + 1;
      return `PROTECT CONVOY — ${lost}/${max} LOSSES`;
    }
    case 'survival': {
      const rem = Math.max(0, state.survival.timerMs);
      const s   = Math.ceil(rem / 1000);
      const min = Math.floor(s / 60);
      const sec = String(s % 60).padStart(2, '0');
      return `SURVIVE ${min}:${sec}  ${state.survival.inZone ? 'IN ZONE' : '⚠ LEAVE ZONE'}`;
    }
    case 'stealth':
      return `HUNT SUBMARINES — ${state.stealth.subsRemaining} REMAINING`;
    default:
      return def.objective || '';
  }
}

export function getSurvivalProgress() {
  const s = state.survival;
  if (!s.totalMs) return 1;
  return 1 - (s.timerMs / s.totalMs);
}

export function getConvoyShips() { return state.defense.convoyShips; }

// END FILE

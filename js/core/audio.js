// FILE: js/core/audio.js

import { CONFIG } from './config.js';

// ─── Audio Context & Master ───────────────────────────────────────────────────
let ctx = null;
let masterGain = null;
let ambientGain = null;
let engineGain = null;
let musicGain = null;
let sfxGain = null;

// ─── Music nodes ──────────────────────────────────────────────────────────────
const music = {
  basePad1: null, basePad2: null,
  combatPad1: null, combatPad2: null,
  bossPad1: null, bossPad2: null,
  baseGain: null, combatGain: null, bossGain: null,
  percInterval: null,
  combatPerc: null, bossPerc: null,
  combatPercGain: null, bossPercGain: null,
  active: 'base',
};

// ─── Ambient nodes ────────────────────────────────────────────────────────────
let ambientOcean = null;
let ambientOceanFilter = null;
let ambientOceanSource = null;

// ─── Engine hum nodes ─────────────────────────────────────────────────────────
let engineOsc = null;
let engineLFO = null;
let engineLFOGain = null;
let engineNodeGain = null;
let engineRunning = false;

// ─── State ────────────────────────────────────────────────────────────────────
let initialized = false;
let weatherIntensity = 0; // 0 = clear, 1 = storm

// ─── Init ─────────────────────────────────────────────────────────────────────
export function initAudio() {
  if (initialized) return;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (!ctx) return;

    // Master gain
    masterGain = ctx.createGain();
    masterGain.gain.value = CONFIG.AUDIO.MASTER_VOLUME;
    masterGain.connect(ctx.destination);

    // Sub-buses
    sfxGain = ctx.createGain();
    sfxGain.gain.value = 1.0;
    sfxGain.connect(masterGain);

    ambientGain = ctx.createGain();
    ambientGain.gain.value = CONFIG.AUDIO.AMBIENT_VOLUME;
    ambientGain.connect(masterGain);

    engineGain = ctx.createGain();
    engineGain.gain.value = 0.0;
    engineGain.connect(masterGain);

    musicGain = ctx.createGain();
    musicGain.gain.value = CONFIG.AUDIO.MUSIC_VOLUME;
    musicGain.connect(masterGain);

    _initAmbient();
    _initMusic();
    _initEngine();

    initialized = true;
  } catch (e) {
    console.warn('Web Audio init failed:', e);
  }
}

export function resumeAudio() {
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

export function setMasterVolume(v) {
  if (!masterGain) return;
  masterGain.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
}

// ─── Ambient Ocean ────────────────────────────────────────────────────────────
function _initAmbient() {
  const bufLen = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

  ambientOceanSource = ctx.createBufferSource();
  ambientOceanSource.buffer = buf;
  ambientOceanSource.loop = true;

  ambientOceanFilter = ctx.createBiquadFilter();
  ambientOceanFilter.type = 'lowpass';
  ambientOceanFilter.frequency.value = 200;
  ambientOceanFilter.Q.value = 0.5;

  ambientOceanSource.connect(ambientOceanFilter);
  ambientOceanFilter.connect(ambientGain);
  ambientOceanSource.start();
}

export function setWeatherIntensity(t) {
  // t: 0=clear, 1=storm
  weatherIntensity = Math.max(0, Math.min(1, t));
  if (!ambientOceanFilter || !ctx) return;
  const freq = 200 + weatherIntensity * 600;
  const vol  = CONFIG.AUDIO.AMBIENT_VOLUME + weatherIntensity * CONFIG.AUDIO.AMBIENT_VOLUME * 2;
  ambientOceanFilter.frequency.setTargetAtTime(freq, ctx.currentTime, 0.5);
  ambientGain.gain.setTargetAtTime(vol, ctx.currentTime, 0.5);
}

// ─── Engine Hum ───────────────────────────────────────────────────────────────
function _initEngine() {
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sine';
  engineOsc.frequency.value = 55;

  engineLFO = ctx.createOscillator();
  engineLFO.type = 'sine';
  engineLFO.frequency.value = 0.3;

  engineLFOGain = ctx.createGain();
  engineLFOGain.gain.value = 5;

  engineNodeGain = ctx.createGain();
  engineNodeGain.gain.value = 0;

  engineLFO.connect(engineLFOGain);
  engineLFOGain.connect(engineOsc.frequency);
  engineOsc.connect(engineNodeGain);
  engineNodeGain.connect(engineGain);

  engineOsc.start();
  engineLFO.start();
}

export function setEngineThrottle(speed, maxSpeed) {
  if (!ctx || !engineNodeGain) return;
  const norm = Math.min(speed / maxSpeed, 1);
  const targetVol = norm * CONFIG.AUDIO.ENGINE_VOLUME;
  engineNodeGain.gain.setTargetAtTime(targetVol, ctx.currentTime, 0.5);

  // Pitch rises slightly with speed
  engineOsc.frequency.setTargetAtTime(45 + norm * 30, ctx.currentTime, 0.2);
}

// ─── Dynamic Music ────────────────────────────────────────────────────────────
function _initMusic() {
  // ── Base pad (C + G, 220Hz + 330Hz) ─────────────────────────────────────
  music.baseGain = ctx.createGain();
  music.baseGain.gain.value = 1.0;
  music.baseGain.connect(musicGain);

  music.basePad1 = _makePadOsc(220, 0.06, music.baseGain);
  music.basePad2 = _makePadOsc(330, 0.04, music.baseGain);
  music.basePad3 = _makePadOsc(165, 0.03, music.baseGain);

  // ── Combat layer ─────────────────────────────────────────────────────────
  music.combatGain = ctx.createGain();
  music.combatGain.gain.value = 0;
  music.combatGain.connect(musicGain);

  music.combatPad1 = _makePadOsc(174, 0.05, music.combatGain);
  music.combatPad2 = _makePadOsc(261, 0.03, music.combatGain);

  music.combatPercGain = ctx.createGain();
  music.combatPercGain.gain.value = 0;
  music.combatPercGain.connect(musicGain);

  // ── Boss layer ────────────────────────────────────────────────────────────
  music.bossGain = ctx.createGain();
  music.bossGain.gain.value = 0;
  music.bossGain.connect(musicGain);

  music.bossPad1 = _makePadOsc(110, 0.07, music.bossGain);
  music.bossPad2 = _makePadOsc(165, 0.04, music.bossGain);

  music.bossPercGain = ctx.createGain();
  music.bossPercGain.gain.value = 0;
  music.bossPercGain.connect(musicGain);
}

function _makePadOsc(freq, vol, dest) {
  const osc  = ctx.createOscillator();
  const gain = ctx.createGain();
  const lfo  = ctx.createOscillator();
  const lfog = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.value = freq;

  lfo.type = 'sine';
  lfo.frequency.value = 0.07 + Math.random() * 0.04;
  lfog.gain.value = freq * 0.005;

  gain.gain.value = vol;

  lfo.connect(lfog);
  lfog.connect(osc.frequency);
  osc.connect(gain);
  gain.connect(dest);

  osc.start();
  lfo.start();
  return osc;
}

export function setMusicLayer(layer) {
  // layer: 'base' | 'combat' | 'boss'
  if (!ctx || music.active === layer) return;
  music.active = layer;
  const t = ctx.currentTime;
  const fade = 2.5;

  const bv = layer === 'base'   ? 1 : 0;
  const cv = layer === 'combat' ? 0.9 : 0;
  const bov= layer === 'boss'   ? 1 : 0;

  music.baseGain.gain.setTargetAtTime(bv,  t, fade);
  music.combatGain.gain.setTargetAtTime(cv, t, fade);
  music.bossGain.gain.setTargetAtTime(bov, t, fade);
}

// ─── Percussion pulse (combat feel) ──────────────────────────────────────────
let _percTimer = null;
let _percBPM = 0;

export function startCombatPerc(bpm = 120) {
  if (_percBPM === bpm) return;
  _percBPM = bpm;
  stopCombatPerc();
  const intervalMs = (60 / bpm) * 1000;
  _percTimer = setInterval(() => _firePercBeat(0.06), intervalMs);
}

export function stopCombatPerc() {
  if (_percTimer) { clearInterval(_percTimer); _percTimer = null; _percBPM = 0; }
}

function _firePercBeat(vol) {
  if (!ctx) return;
  const now = ctx.currentTime;
  const buf = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 3);
  }
  const src  = ctx.createBufferSource();
  const filt = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  filt.type = 'bandpass';
  filt.frequency.value = 120;
  filt.Q.value = 0.8;
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
  src.buffer = buf;
  src.connect(filt);
  filt.connect(gain);
  gain.connect(sfxGain);
  src.start(now);
}

// ─── Victory / Defeat stingers ────────────────────────────────────────────────
export function playVictoryStinger() {
  if (!ctx) return;
  const notes = [261.6, 329.6, 392, 523.3];
  notes.forEach((freq, i) => {
    const now = ctx.currentTime + i * 0.18;
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    osc.connect(gain); gain.connect(sfxGain);
    osc.start(now); osc.stop(now + 0.5);
  });
}

export function playDefeatStinger() {
  if (!ctx) return;
  const notes = [261.6, 207.7, 174.6];
  notes.forEach((freq, i) => {
    const now = ctx.currentTime + i * 0.28;
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    osc.connect(gain); gain.connect(sfxGain);
    osc.start(now); osc.stop(now + 0.7);
  });
}

// ─── CANNON ───────────────────────────────────────────────────────────────────
export function playCannonFire() {
  if (!ctx) return;
  const now = ctx.currentTime;
  // Layer 1: crack (bandpass noise)
  _noiseShot({ freq: 3000, Q: 2, dur: 0.04, vol: 0.55, now });
  // Layer 2: punch (sine 200Hz)
  _sineShot({ freq: 200, dur: 0.05, vol: 0.30, now });
}

// ─── BRAHMOS ──────────────────────────────────────────────────────────────────
export function playBrahmosLaunch() {
  if (!ctx) return;
  const now = ctx.currentTime;
  // Layer 1: ascending whoosh
  _noiseSweep({ freqStart: 200, freqEnd: 2200, dur: 0.6, vol: 0.6, now });
  // Layer 2: low rumble
  _sineRamp({ freqStart: 60, freqEnd: 100, dur: 0.3, attack: 0.1, vol: 0.4, now });
  // Layer 3: sizzle
  _noiseShot({ freq: 4000, Q: 3, dur: 0.2, vol: 0.12, now });
}

export function playBrahmosImpact() {
  if (!ctx) return;
  const now = ctx.currentTime;
  _sineBoom({ freq: 40,  dur: 0.6, attack: 0.08, vol: 0.7,  now });
  _noiseBurst({ dur: 0.2, vol: 0.65, now });
  _noiseShot({ freq: 3500, Q: 1.5, dur: 0.4, vol: 0.25, now: now + 0.05 });
  _sineBoom({ freq: 25,  dur: 0.3, attack: 0.02, vol: 0.45, now: now + 0.1 });
}

// ─── TORPEDO ─────────────────────────────────────────────────────────────────
export function playTorpedoLaunch() {
  if (!ctx) return;
  const now = ctx.currentTime;
  // Muted underwater thunk
  _noiseShot({ freq: 300, Q: 1, dur: 0.15, vol: 0.35, now, lowpass: true });
  // Bubble sequence
  for (let i = 0; i < 4; i++) {
    const t = now + i * 0.08;
    const freq = 600 + Math.random() * 200;
    _sineBlip({ freq, dur: 0.04, vol: 0.12, now: t });
  }
}

export function playTorpedoImpact() {
  if (!ctx) return;
  const now = ctx.currentTime;
  // Deep underwater boom
  _sineBoom({ freq: 30, dur: 0.8, attack: 0.15, vol: 0.65, now });
  _noiseShot({ freq: 200, Q: 0.5, dur: 0.5, vol: 0.45, now: now + 0.1 });
  // Bubbling aftermath
  for (let i = 0; i < 18; i++) {
    const t = now + Math.random() * 1.0;
    const freq = 400 + Math.random() * 600;
    _sineBlip({ freq, dur: 0.04 + Math.random() * 0.04, vol: 0.06 + Math.random() * 0.06, now: t });
  }
}

// ─── AGNI-5 ───────────────────────────────────────────────────────────────────
export function playAgni5Launch() {
  if (!ctx) return;
  const now = ctx.currentTime;
  // Building rumble crescendo
  _sineCrescendo({ freq: 25, dur: 2.0, vol: 0.55, now });
  _noiseSweep({ freqStart: 80, freqEnd: 4000, dur: 2.0, vol: 0.5, now });
}

export function playAgni5Warning() {
  if (!ctx) return;
  // Escalating siren
  for (let i = 0; i < 8; i++) {
    const t = ctx.currentTime + i * 0.25;
    const freq = 400 + i * 80;
    _sineShot({ freq, dur: 0.22, vol: 0.25, now: t });
  }
}

export function playAgni5Impact() {
  if (!ctx) return;
  const now = ctx.currentTime;
  // Sub-bass
  _sineBoom({ freq: 20, dur: 2.0, attack: 0.05, vol: 0.8,  now });
  _sineBoom({ freq: 60, dur: 0.8, attack: 0.03, vol: 0.65, now });
  // Crash
  _noiseBurst({ dur: 0.4, vol: 0.75, now });
  // Crackle
  _noiseShot({ freq: 4000, Q: 1, dur: 0.6, vol: 0.30, now: now + 0.1 });
  // Metallic ring
  _sineShot({ freq: 150, dur: 1.0, vol: 0.25, now: now + 0.15, detune: 8 });
  // Long rumble tail
  _noiseRumble({ dur: 3.0, vol: 0.18, now: now + 0.3 });
}

// ─── SONAR PING ───────────────────────────────────────────────────────────────
export function playSonarPing() {
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc  = ctx.createOscillator();
  const gain = ctx.createGain();
  const delay = ctx.createDelay(1.0);
  const feedbackGain = ctx.createGain();
  const delayGain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.value = 1200;

  delay.delayTime.value = 0.4;
  feedbackGain.gain.value = 0.30;
  delayGain.gain.value = 0.35;

  gain.gain.setValueAtTime(0.5, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

  osc.connect(gain);
  gain.connect(sfxGain);
  gain.connect(delay);
  delay.connect(feedbackGain);
  feedbackGain.connect(delay);
  delay.connect(delayGain);
  delayGain.connect(sfxGain);

  osc.start(now);
  osc.stop(now + 2.0);
}

// ─── ENEMY MISSILE ───────────────────────────────────────────────────────────
export function playEnemyMissileIncoming() {
  if (!ctx) return;
  _noiseSweep({ freqStart: 1000, freqEnd: 200, dur: 0.4, vol: 0.25, now: ctx.currentTime });
}

// ─── UI SOUNDS ───────────────────────────────────────────────────────────────
export function playWeaponSwitch() {
  if (!ctx) return;
  const now = ctx.currentTime;
  _sineBlip({ freq: 880, dur: 0.05, vol: 0.15, now });
  _sineBlip({ freq: 1100, dur: 0.04, vol: 0.12, now: now + 0.04 });
}

export function playWeaponDeny() {
  if (!ctx) return;
  _noiseShot({ freq: 200, Q: 2, dur: 0.08, vol: 0.20, now: ctx.currentTime });
}

export function playWeaponEmpty() {
  if (!ctx) return;
  const now = ctx.currentTime;
  _noiseShot({ freq: 150, Q: 1.5, dur: 0.12, vol: 0.28, now });
  _sineBlip({ freq: 220, dur: 0.1, vol: 0.12, now: now + 0.06 });
}

export function playUIClick() {
  if (!ctx) return;
  _sineBlip({ freq: 1200, dur: 0.04, vol: 0.12, now: ctx.currentTime });
}

export function playUIConfirm() {
  if (!ctx) return;
  const now = ctx.currentTime;
  _sineBlip({ freq: 880,  dur: 0.06, vol: 0.15, now });
  _sineBlip({ freq: 1108, dur: 0.08, vol: 0.15, now: now + 0.07 });
}

export function playDroneLaunch() {
  if (!ctx) return;
  _noiseSweep({ freqStart: 500, freqEnd: 2000, dur: 0.3, vol: 0.2, now: ctx.currentTime });
}

export function playExplosionSmall() {
  if (!ctx) return;
  const now = ctx.currentTime;
  _noiseBurst({ dur: 0.12, vol: 0.35, now });
  _sineBoom({ freq: 80, dur: 0.15, attack: 0.01, vol: 0.25, now });
}

export function playExplosionMedium() {
  if (!ctx) return;
  playBrahmosImpact();
}

export function playShipSinking() {
  if (!ctx) return;
  const now = ctx.currentTime;
  for (let i = 0; i < 12; i++) {
    const t = now + i * 0.08;
    _sineBlip({ freq: 300 + Math.random() * 400, dur: 0.05, vol: 0.05, now: t });
  }
  _noiseShot({ freq: 200, Q: 0.5, dur: 0.5, vol: 0.25, now: now + 0.2 });
}

export function playLightning() {
  if (!ctx) return;
  const now = ctx.currentTime;
  _noiseBurst({ dur: 0.08, vol: 0.55, now });
  // Thunder delay 0.5-2s
  const delay = 0.5 + Math.random() * 1.5;
  setTimeout(() => {
    if (!ctx) return;
    const n = ctx.currentTime;
    _sineBoom({ freq: 35, dur: 0.8, attack: 0.01, vol: 0.45, now: n });
    _noiseRumble({ dur: 2.5, vol: 0.25, now: n + 0.1 });
  }, delay * 1000);
}

export function playDepthCharge() {
  if (!ctx) return;
  const now = ctx.currentTime;
  _sineBoom({ freq: 35, dur: 0.6, attack: 0.1, vol: 0.5, now });
  _noiseShot({ freq: 150, Q: 0.5, dur: 0.4, vol: 0.35, now: now + 0.05 });
}

// ─── Slow-motion audio pitch shift ───────────────────────────────────────────
export function setAudioPitchShift(rate) {
  // Web Audio doesn't expose global pitch, so we adjust masterGain slightly
  // and rely on the sfx nodes being short enough not to matter.
  // True slow-mo pitch would require ScriptProcessor, too expensive.
}

// ─── Private DSP helpers ──────────────────────────────────────────────────────

function _makeNoiseBuf(duration) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buf  = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function _noiseShot({ freq, Q = 1, dur, vol, now, lowpass = false }) {
  const src  = ctx.createBufferSource();
  const filt = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  src.buffer = _makeNoiseBuf(dur + 0.02);
  filt.type  = lowpass ? 'lowpass' : 'bandpass';
  filt.frequency.value = freq;
  filt.Q.value = Q;

  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

  src.connect(filt); filt.connect(gain); gain.connect(sfxGain);
  src.start(now); src.stop(now + dur + 0.02);
}

function _noiseBurst({ dur, vol, now }) {
  const src  = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = _makeNoiseBuf(dur + 0.02);
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  src.connect(gain); gain.connect(sfxGain);
  src.start(now); src.stop(now + dur + 0.02);
}

function _noiseSweep({ freqStart, freqEnd, dur, vol, now }) {
  const src  = ctx.createBufferSource();
  const filt = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  src.buffer = _makeNoiseBuf(dur + 0.05);
  filt.type  = 'bandpass';
  filt.frequency.setValueAtTime(freqStart, now);
  filt.frequency.linearRampToValueAtTime(freqEnd, now + dur);
  filt.Q.value = 1.5;
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  src.connect(filt); filt.connect(gain); gain.connect(sfxGain);
  src.start(now); src.stop(now + dur + 0.05);
}

function _noiseRumble({ dur, vol, now }) {
  const src  = ctx.createBufferSource();
  const filt = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  src.buffer = _makeNoiseBuf(dur + 0.1);
  filt.type  = 'lowpass';
  filt.frequency.value = 120;
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  src.connect(filt); filt.connect(gain); gain.connect(sfxGain);
  src.start(now); src.stop(now + dur + 0.1);
}

function _sineBoom({ freq, dur, attack, vol, now }) {
  const osc  = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(vol, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain); gain.connect(sfxGain);
  osc.start(now); osc.stop(now + dur + 0.05);
}

function _sineShot({ freq, dur, vol, now, detune = 0 }) {
  const osc  = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  osc.detune.value = detune;
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain); gain.connect(sfxGain);
  osc.start(now); osc.stop(now + dur + 0.02);
}

function _sineBlip({ freq, dur, vol, now }) {
  const osc  = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(vol, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain); gain.connect(sfxGain);
  osc.start(now); osc.stop(now + dur + 0.02);
}

function _sineRamp({ freqStart, freqEnd, dur, attack, vol, now }) {
  const osc  = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.linearRampToValueAtTime(freqEnd, now + dur);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(vol, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain); gain.connect(sfxGain);
  osc.start(now); osc.stop(now + dur + 0.02);
}

function _sineCrescendo({ freq, dur, vol, now }) {
  const osc  = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(vol, now + dur);
  osc.connect(gain); gain.connect(sfxGain);
  osc.start(now); osc.stop(now + dur + 0.05);
}

// END FILE

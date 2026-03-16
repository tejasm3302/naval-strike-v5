// FILE: js/core/config.js

export const CONFIG = {

  // ─── CANVAS / WORLD ────────────────────────────────────────────────────────
  WORLD_WIDTH:  4000,
  WORLD_HEIGHT: 4000,
  TARGET_FPS:   60,

  // ─── CAMERA ────────────────────────────────────────────────────────────────
  CAMERA: {
    FOLLOW_LERP:   0.06,
    ZOOM_LERP:     0.10,
    ZOOM_MIN:      0.40,
    ZOOM_MAX:      2.00,
    ZOOM_DEFAULT:  1.00,
    SHAKE_DECAY:   0.88,   // exponential decay factor per frame
  },

  // ─── PLAYER SHIP ───────────────────────────────────────────────────────────
  PLAYER: {
    // Movement
    SPEED_MAX:        4.0,     // px/frame at zoom 1.0
    ACCEL:            10.0,    // reach full speed in 0.4s = (SPEED_MAX / ACCEL) * 60
    DECEL:            6.67,    // glide stop in 0.6s
    TURN_RATE:        0.06,    // radians/frame
    TURN_TILT_MAX:    0.045,   // radians (≈2.6°) body tilt into turns
    DRIFT_FACTOR:     0.92,    // velocity bleeds off at this rate on direction change
    BOOST_MULT:       1.5,
    BOOST_DURATION:   180,     // frames (3 seconds at 60fps)
    BOOST_COOLDOWN:   480,     // frames (8 seconds)

    // Stats
    HP_MAX:           3000,
    REGEN_RATE:       0,       // base, upgrade adds 5/s
    SIZE:             55,      // collision radius

    // Turrets
    TURRET_TURN_RATE: 0.10,    // radians/frame — heavy, mechanical feel

    // Damage states
    DAMAGE_SMOKE_THRESHOLD:    0.66,   // below 66% HP → smoke
    DAMAGE_FIRE_THRESHOLD:     0.33,   // below 33% HP → fire
    DAMAGE_CRITICAL_THRESHOLD: 0.15,   // below 15% HP → critical state

    // Starting world position
    START_X: 2000,
    START_Y: 2800,
  },

  // ─── WEAPONS ───────────────────────────────────────────────────────────────
  WEAPONS: {
    CANNON: {
      id:           'cannon',
      name:         'NAVAL CANNON',
      key:          '1',
      ammo:         Infinity,
      cooldown:     9,          // frames (0.15s at 60fps)
      damage:       80,
      blastRadius:  15,
      speed:        22,         // px/frame
      range:        900,
      holdToFire:   true,
      color:        '#ffee44',
      crosshair:    'cannon',
    },
    BRAHMOS: {
      id:           'brahmos',
      name:         'BRAHMOS MISSILE',
      key:          '2',
      ammo:         8,
      cooldown:     90,         // 1.5s
      damage:       700,
      blastRadius:  100,
      speed:        20,
      range:        1200,
      holdToFire:   false,
      color:        '#ff7700',
      crosshair:    'missile',
    },
    TORPEDO: {
      id:           'torpedo',
      name:         'TORPEDO',
      key:          '3',
      ammo:         5,
      cooldown:     180,        // 3s
      damage:       1000,
      blastRadius:  70,
      speed:        4,
      range:        1100,
      holdToFire:   false,
      color:        '#44aaff',
      crosshair:    'torpedo',
    },
    AGNI5: {
      id:           'agni5',
      name:         'AGNI-5 ICBM',
      key:          '4',
      ammo:         2,
      cooldown:     480,        // 8s
      damage:       1800,
      blastRadius:  220,
      speed:        0,          // handled by special launch sequence
      range:        2000,
      holdToFire:   false,
      color:        '#ff2222',
      crosshair:    'icbm',
      launchFrames: 30,
      flightFrames: 150,
      impactFrames: 5,
      aftermathFrames: 120,
      slowmoFactor: 0.3,
      slowmoDuration: 90,
    },
  },

  // ─── WEAPON SLOT ORDER ─────────────────────────────────────────────────────
  WEAPON_ORDER: ['cannon', 'brahmos', 'torpedo', 'agni5'],

  // ─── ENEMIES ───────────────────────────────────────────────────────────────
  ENEMIES: {
    PATROL_BOAT: {
      id:        'patrol',
      name:      'PATROL BOAT',
      hp:        250,
      speed:     5.0,
      size:      18,
      color:     '#3a4a3a',
      fireRate:  20,           // frames between shots
      shotSpeed: 12,
      shotDmg:   15,
      score:     100,
      xp:        10,
      loot:      0,
    },
    DESTROYER: {
      id:        'destroyer',
      name:      'DESTROYER',
      hp:        1000,
      speed:     2.5,
      size:      38,
      color:     '#5a5a6a',
      fireRate:  120,
      burstCount: 3,
      burstDelay: 12,
      shotSpeed: 10,
      shotDmg:   60,
      score:     400,
      xp:        40,
      loot:      1,
      fleeThreshold: 0.30,
    },
    CRUISER: {
      id:        'cruiser',
      name:      'CRUISER',
      hp:        2000,
      speed:     1.5,
      size:      48,
      color:     '#4a4a5a',
      fireRate:  90,
      missileDmg: 120,
      missileSpeed: 10,
      missileHoming: 0.04,
      score:     900,
      xp:        90,
      loot:      2,
      preferRange: 500,
    },
    CARRIER: {
      id:        'carrier',
      name:      'CARRIER',
      hp:        4000,
      speed:     1.0,
      size:      90,
      color:     '#4a4a4a',
      fireRate:  240,
      missileDmg: 200,
      missileSpeed: 12,
      missileHoming: 0.07,
      pointDefenseChance: 0.30,
      score:     2500,
      xp:        250,
      loot:      5,
      preferRange: 700,
    },
    SUBMARINE: {
      id:        'submarine',
      name:      'SUBMARINE',
      hp:        600,
      speed:     2.5,
      size:      25,
      color:     '#2a3a2a',
      torpdoDmg: 400,
      torpedoSpeed: 5,
      score:     600,
      xp:        60,
      loot:      2,
      periscopeDepth: true,
      attackRange: 400,
    },
  },

  // ─── PARTICLES ─────────────────────────────────────────────────────────────
  PARTICLES: {
    POOL_SIZE:    600,
    MAX_ACTIVE:   500,
  },

  // ─── OCEAN ─────────────────────────────────────────────────────────────────
  OCEAN: {
    WAVE_LAYERS:       7,
    WAVE_BAND_WIDTH:   24,     // px
    FOAM_CLUSTERS:     40,
    SURFACE_DEBRIS:    150,
    SHALLOW_RADIUS:    80,     // px from island edge
    CAUSTICS_COUNT:    6,

    // Water colors per time-of-day
    COLORS: {
      DAY:        { base: '#0d2844', secondary: '#0f3050', highlight: '#1a4a70' },
      GOLDEN:     { base: '#1a3048', secondary: '#1e3858', highlight: '#2a5080' },
      DUSK:       { base: '#0a1830', secondary: '#0c1e38', highlight: '#162840' },
      NIGHT:      { base: '#050d1a', secondary: '#06101e', highlight: '#0a1828' },
      STORM:      { base: '#0a1a1a', secondary: '#0c1e1e', highlight: '#122424' },
    },
  },

  // ─── ENVIRONMENT ───────────────────────────────────────────────────────────
  ENVIRONMENT: {
    TRANSITION_DURATION: 1800, // frames (30s at 60fps)

    TIME_OF_DAY: {
      DAY:    { ambientLight: 1.00, shadowAngle: -0.785, starCount: 0,  moonVisible: false },
      GOLDEN: { ambientLight: 0.85, shadowAngle: -0.35,  starCount: 20, moonVisible: false },
      DUSK:   { ambientLight: 0.55, shadowAngle: -0.10,  starCount: 40, moonVisible: false },
      NIGHT:  { ambientLight: 0.15, shadowAngle:  1.57,  starCount: 60, moonVisible: true  },
    },

    WEATHER: {
      CLEAR:  { rainCount: 0,   waveAmp: 1.0, fogDensity: 0.0 },
      RAIN:   { rainCount: 200, waveAmp: 1.5, fogDensity: 0.0 },
      STORM:  { rainCount: 500, waveAmp: 2.0, fogDensity: 0.0 },
      FOG:    { rainCount: 0,   waveAmp: 1.0, fogDensity: 0.7 },
    },

    LIGHTNING: {
      MIN_INTERVAL: 480,  // frames
      MAX_INTERVAL: 900,
      FLASH_OPACITY: 0.6,
      FLASH_FRAMES:  3,
      GLOW_FRAMES:   8,
    },

    RAIN: {
      PARTICLE_LENGTH: 20,
      PARTICLE_ANGLE:  0.524,   // 30°
      RIPPLE_MAX_R:    8,
      RIPPLE_DURATION: 18,      // frames
      RIPPLE_COUNT:    45,
    },

    FOG: {
      CLEAR_RADIUS:   250,
      GRADIENT_END:   500,
      MAX_OPACITY:    0.70,
    },
  },

  // ─── SCREEN SHAKE PROFILES ─────────────────────────────────────────────────
  SHAKE: {
    CANNON_FIRE:    { amplitude: 1, duration: 2  },
    BRAHMOS_FIRE:   { amplitude: 2, duration: 3  },
    TORPEDO_FIRE:   { amplitude: 1, duration: 2  },
    AGNI5_LAUNCH:   { amplitude: 4, duration: 30 },
    HIT_CANNON:     { amplitude: 2, duration: 4  },
    HIT_BRAHMOS:    { amplitude: 4, duration: 24 },
    HIT_TORPEDO:    { amplitude: 3, duration: 30, biasY: true },
    HIT_AGNI5:      { amplitude: 8, duration: 72, chromAberr: true },
    HIT_MISSILE:    { amplitude: 2, duration: 20 },
    PLAYER_DEATH:   { amplitude: 10, duration: 120 },
  },

  // ─── BLOOM / POST PROCESSING ───────────────────────────────────────────────
  POST: {
    BLOOM_SCALE:        2.0,
    BLOOM_ALPHA:        0.25,
    BLOOM_NIGHT_MULT:   2.0,
    VIGNETTE_OPACITY:   0.35,
    VIGNETTE_DMG_OPACITY: 0.40,
    VIGNETTE_DMG_DURATION: 18,
    CA_OFFSET:          2,      // px chromatic aberration
    CA_DURATION:        30,
  },

  // ─── MISSIONS ──────────────────────────────────────────────────────────────
  MISSIONS: [
    {
      id: 1, name: 'FIRST CONTACT',
      type: 'elimination',
      timeOfDay: 'DAY', weather: 'CLEAR',
      enemies: [{ type: 'patrol', count: 4 }, { type: 'destroyer', count: 1 }],
      objective: 'Destroy all enemy vessels.',
      difficulty: 1,
    },
    {
      id: 2, name: 'HARBOR ASSAULT',
      type: 'assault',
      timeOfDay: 'DAY', weather: 'CLEAR',
      enemies: [{ type: 'patrol', count: 3 }, { type: 'destroyer', count: 2 }],
      structures: 2,
      objective: 'Destroy the enemy base. Neutralize all gun emplacements.',
      difficulty: 1,
    },
    {
      id: 3, name: 'HIGH VALUE TARGET',
      type: 'hvt',
      timeOfDay: 'GOLDEN', weather: 'CLEAR',
      enemies: [{ type: 'patrol', count: 3 }, { type: 'destroyer', count: 2 }, { type: 'cruiser', count: 1 }],
      objective: 'Eliminate the enemy flagship before it escapes.',
      difficulty: 2,
    },
    {
      id: 4, name: 'CONVOY DEFENSE',
      type: 'defense',
      timeOfDay: 'GOLDEN', weather: 'RAIN',
      enemies: [{ type: 'patrol', count: 5 }, { type: 'destroyer', count: 3 }],
      allyCount: 3,
      objective: 'Protect the allied convoy. Do not lose more than 1 vessel.',
      difficulty: 2,
    },
    {
      id: 5, name: 'STORM BREAKER',
      type: 'elimination',
      timeOfDay: 'DUSK', weather: 'RAIN',
      enemies: [{ type: 'destroyer', count: 3 }, { type: 'cruiser', count: 2 }],
      objective: 'Destroy all enemy vessels in the area.',
      difficulty: 3,
    },
    {
      id: 6, name: 'BASE SIEGE',
      type: 'assault',
      timeOfDay: 'DUSK', weather: 'STORM',
      enemies: [{ type: 'patrol', count: 4 }, { type: 'destroyer', count: 3 }, { type: 'cruiser', count: 1 }],
      structures: 3,
      objective: 'Level the enemy naval installation under heavy fire.',
      difficulty: 3,
    },
    {
      id: 7, name: 'IRONCLAD',
      type: 'survival',
      timeOfDay: 'NIGHT', weather: 'CLEAR',
      objective: 'Hold your position for 3 minutes against overwhelming forces.',
      survivalTime: 10800, // ms
      difficulty: 4,
    },
    {
      id: 8, name: 'SILENT HUNT',
      type: 'stealth',
      timeOfDay: 'NIGHT', weather: 'FOG',
      enemies: [{ type: 'submarine', count: 3 }],
      objective: 'Enemy submarines detected. Hunt them down with sonar.',
      difficulty: 4,
    },
    {
      id: 9, name: 'CARRIER STRIKE',
      type: 'hvt',
      timeOfDay: 'NIGHT', weather: 'CLEAR',
      enemies: [{ type: 'patrol', count: 4 }, { type: 'destroyer', count: 2 }, { type: 'carrier', count: 1 }],
      objective: 'Destroy the enemy carrier. It will not stop launching aircraft.',
      difficulty: 5,
    },
    {
      id: 10, name: 'STEEL RAIN',
      type: 'elimination',
      timeOfDay: 'NIGHT', weather: 'STORM',
      enemies: [{ type: 'destroyer', count: 4 }, { type: 'cruiser', count: 3 }],
      objective: 'Destroy all enemy vessels in the storm.',
      difficulty: 5,
    },
    {
      id: 11, name: 'RECKONING',
      type: 'defense',
      timeOfDay: 'NIGHT', weather: 'STORM',
      enemies: [{ type: 'patrol', count: 6 }, { type: 'destroyer', count: 3 }, { type: 'cruiser', count: 2 }],
      allyCount: 3,
      objective: 'Protect the allied fleet in storm conditions.',
      difficulty: 6,
    },
    {
      id: 12, name: 'FINAL RECKONING',
      type: 'assault',
      timeOfDay: 'NIGHT', weather: 'STORM',
      enemies: [
        { type: 'patrol', count: 6 },
        { type: 'destroyer', count: 4 },
        { type: 'cruiser', count: 2 },
        { type: 'carrier', count: 1 },
      ],
      structures: 4,
      objective: 'Assault the enemy naval fortress while defending against counterattack.',
      difficulty: 7,
    },
  ],

  // ─── LOADOUT OPTIONS ───────────────────────────────────────────────────────
  LOADOUT: {
    BRAHMOS_AMMO:  [6, 8, 10],
    TORPEDO_AMMO:  [3, 5, 7],
    AGNI5_AMMO:    [1, 2, 3],

    DRONE_MODULES: [
      { id: 'machinegun', name: 'Machine Gun',      desc: 'Rapid fire vs patrol boats',      color: '#ffaa00' },
      { id: 'hellfire',   name: 'Hellfire',          desc: '4 missiles vs destroyers',        color: '#ff5500' },
      { id: 'jammer',     name: 'EW Jammer',         desc: '-50% enemy accuracy, no damage',  color: '#00ffaa' },
    ],

    SHIP_UPGRADES: [
      { id: 'hull',       name: 'Hull Reinforcement', desc: '+500 max HP',                    color: '#4488ff' },
      { id: 'engine',     name: 'Engine Boost',       desc: '+20% top speed',                 color: '#ffaa00' },
      { id: 'targeting',  name: 'Targeting Computer', desc: '+15% weapon range',              color: '#00ffaa' },
      { id: 'repair',     name: 'Repair Nanobots',    desc: 'Passive +5 HP/sec',              color: '#44ff88' },
      { id: 'magazine',   name: 'Armored Magazine',   desc: '+30% ammo capacity',             color: '#ff6644' },
      { id: 'radar',      name: 'Radar Suite',        desc: '+30% minimap range',             color: '#00ddff' },
    ],
  },

  // ─── DRONE ─────────────────────────────────────────────────────────────────
  DRONE: {
    SPEED:        6.0,
    SIZE:         12,
    HP:           300,
    ORBIT_RADIUS: 120,
    COLOR:        '#00ddff',
    RETURN_DIST:  50,
    ATTACK_RANGE: 350,
  },

  // ─── UI ────────────────────────────────────────────────────────────────────
  HUD: {
    MINIMAP_RADIUS:  75,
    MINIMAP_X:       90,       // from left edge
    MINIMAP_Y_OFFSET: 90,      // from bottom edge
    MINIMAP_WORLD_SCALE: 0.025,
    SCAN_SPEED:      0.04,     // radians/frame
  },

  // ─── AUDIO ─────────────────────────────────────────────────────────────────
  AUDIO: {
    MASTER_VOLUME: 0.8,
    AMBIENT_VOLUME: 0.04,
    ENGINE_VOLUME: 0.03,
    MUSIC_VOLUME: 0.12,
  },

  // ─── SCORING ───────────────────────────────────────────────────────────────
  SCORING: {
    COMBO_WINDOW:   180,       // frames to maintain combo
    COMBO_BONUS:    [1, 1.5, 2, 2.5, 3, 4],   // multiplier per combo tier
  },

  // ─── ISLANDS ───────────────────────────────────────────────────────────────
  ISLANDS: [
    { x: 800,  y: 800,  radius: 140, structures: 1 },
    { x: 3200, y: 700,  radius: 110, structures: 1 },
    { x: 1500, y: 1600, radius: 90,  structures: 0 },
    { x: 2800, y: 2200, radius: 160, structures: 2 },
    { x: 600,  y: 3000, radius: 120, structures: 1 },
    { x: 3400, y: 3200, radius: 100, structures: 1 },
  ],

  // ─── DEBUG ─────────────────────────────────────────────────────────────────
  DEBUG: {
    SHOW_HITBOXES:   false,
    SHOW_FPS:        true,
    SHOW_WORLD_GRID: false,
    GOD_MODE:        false,
    INFINITE_AMMO:   false,
  },
};

// Convenience: weapon definitions as array in slot order
export const WEAPON_DEFS = CONFIG.WEAPON_ORDER.map(id =>
  CONFIG.WEAPONS[id.toUpperCase()] ?? CONFIG.WEAPONS[id.toUpperCase().replace('5','5')]
    ?? Object.values(CONFIG.WEAPONS).find(w => w.id === id)
);

// Helper: lerp
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Helper: clamp
export function clamp(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

// Helper: distance
export function dist(ax, ay, bx, by) {
  const dx = ax - bx, dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

// Helper: angle between two points
export function angleTo(ax, ay, bx, by) {
  return Math.atan2(by - ay, bx - ax);
}

// Helper: angle difference (shortest path)
export function angleDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Helper: hex color to RGB object
export function hexToRgb(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return { r, g, b };
}

// Helper: interpolate two hex colors
export function lerpColor(hexA, hexB, t) {
  const a = hexToRgb(hexA), b = hexToRgb(hexB);
  const r = Math.round(lerp(a.r, b.r, t));
  const g = Math.round(lerp(a.g, b.g, t));
  const bl = Math.round(lerp(a.b, b.b, t));
  return `rgb(${r},${g},${bl})`;
}

// END FILE

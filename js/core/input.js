// FILE: js/core/input.js

import { CONFIG } from './config.js';
import { screenToWorld } from './camera.js';
import { adjustZoom } from './camera.js';

// ─── Input State ──────────────────────────────────────────────────────────────
const keys = new Set();           // currently held keys (lowercase)
const justPressed  = new Set();   // keys pressed this frame
const justReleased = new Set();   // keys released this frame

const mouse = {
  screenX: 0,
  screenY: 0,
  worldX:  0,
  worldY:  0,
  leftDown:     false,
  rightDown:    false,
  leftJustDown: false,
  leftJustUp:   false,
  rightJustDown: false,
};

const scroll = {
  deltaY: 0,     // accumulated this frame, reset each update
  ctrlHeld: false,
};

// ─── Touch / Virtual Joystick State ──────────────────────────────────────────
const touch = {
  active: false,
  joystickId:    null,    // touch identifier for left joystick
  joystickOriginX: 0,
  joystickOriginY: 0,
  joystickDeltaX:  0,
  joystickDeltaY:  0,
  joystickRadius:  60,    // CSS pixels

  fireId:    null,        // touch identifier for right-side fire
  fireX:     0,
  fireY:     0,
  fireTap:   false,       // true for one frame on tap

  // Double-tap detection for drone assignment
  lastTapTime: 0,
  lastTapX: 0,
  lastTapY: 0,
  doubleTap: false,
  doubleTapX: 0,
  doubleTapY: 0,

  pinchId1: null,
  pinchId2: null,
  pinchStartDist: 0,
  pinchCurrentDist: 0,
};

// ─── Event dispatch hooks ─────────────────────────────────────────────────────
// Other modules can register listeners here
const listeners = {
  onWeaponSwitch: [],  // fn(direction: -1|1) or fn(slotIndex: 0-3)
  onDroneCommand: [],  // fn(type: 'toggle'|'target', worldX, worldY)
  onPause:        [],
  onSonarPing:    [],
};

// ─── Initialization ───────────────────────────────────────────────────────────
export function initInput() {
  // ── Keyboard ──────────────────────────────────────────────────────────────
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (!keys.has(k)) justPressed.add(k);
    keys.add(k);

    // Propagate ctrl state
    scroll.ctrlHeld = e.ctrlKey;

    // Weapon switch (1-4)
    if (k >= '1' && k <= '4') {
      const idx = parseInt(k) - 1;
      for (const fn of listeners.onWeaponSwitch) fn(idx);
    }

    // Drone command: D key
    if (k === 'd') {
      for (const fn of listeners.onDroneCommand) fn('toggle', 0, 0);
    }

    // Sonar ping: R key
    if (k === 'r') {
      for (const fn of listeners.onSonarPing) fn();
    }

    // Pause: Escape
    if (k === 'escape') {
      for (const fn of listeners.onPause) fn();
    }

    // Prevent default for game keys (space, arrows etc.)
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', e => {
    const k = e.key.toLowerCase();
    if (keys.has(k)) justReleased.add(k);
    keys.delete(k);
    scroll.ctrlHeld = e.ctrlKey;
  });

  // ── Mouse movement ────────────────────────────────────────────────────────
  window.addEventListener('mousemove', e => {
    mouse.screenX = e.clientX;
    mouse.screenY = e.clientY;
    // World pos is updated each frame in syncMouseWorld()
  });

  // ── Mouse buttons ─────────────────────────────────────────────────────────
  window.addEventListener('mousedown', e => {
    if (e.button === 0) {
      mouse.leftDown     = true;
      mouse.leftJustDown = true;
    }
    if (e.button === 2) {
      mouse.rightDown     = true;
      mouse.rightJustDown = true;
    }
  });

  window.addEventListener('mouseup', e => {
    if (e.button === 0) {
      mouse.leftDown  = false;
      mouse.leftJustUp = true;
    }
    if (e.button === 2) {
      mouse.rightDown = false;
    }
  });

  // ── Scroll wheel ──────────────────────────────────────────────────────────
  window.addEventListener('wheel', e => {
    e.preventDefault();
    scroll.ctrlHeld = e.ctrlKey;
    scroll.deltaY  += e.deltaY;
  }, { passive: false });

  // ── Touch events ──────────────────────────────────────────────────────────
  const canvas = document.getElementById('game-canvas');
  canvas.addEventListener('touchstart',  onTouchStart,  { passive: false });
  canvas.addEventListener('touchmove',   onTouchMove,   { passive: false });
  canvas.addEventListener('touchend',    onTouchEnd,    { passive: false });
  canvas.addEventListener('touchcancel', onTouchEnd,    { passive: false });
}

// ─── Per-frame update (call at START of each frame) ──────────────────────────
export function updateInput() {
  // Clear just-this-frame states
  justPressed.clear();
  justReleased.clear();
  mouse.leftJustDown  = false;
  mouse.leftJustUp    = false;
  mouse.rightJustDown = false;
  touch.fireTap    = false;
  touch.doubleTap  = false;

  // Process scroll wheel: without ctrl = weapon switch, with ctrl = zoom
  if (scroll.deltaY !== 0) {
    if (scroll.ctrlHeld) {
      // Zoom
      const zoomDelta = scroll.deltaY > 0 ? -0.15 : 0.15;
      adjustZoom(zoomDelta);
    } else {
      // Weapon cycle
      const dir = scroll.deltaY > 0 ? 1 : -1;
      for (const fn of listeners.onWeaponSwitch) fn(null, dir);
    }
    scroll.deltaY = 0;
  }
}

/**
 * Sync mouse world position — must be called AFTER camera has been updated.
 * Pass current camera state explicitly so there's no circular dependency issue.
 */
export function syncMouseWorld() {
  const w = screenToWorld(mouse.screenX, mouse.screenY);
  mouse.worldX = w.x;
  mouse.worldY = w.y;
}

// ─── Query API ────────────────────────────────────────────────────────────────

/** Is a key currently held down? Case-insensitive. */
export function isKeyDown(key) {
  return keys.has(key.toLowerCase());
}

/** Was a key pressed this frame (rising edge)? */
export function isKeyJustPressed(key) {
  return justPressed.has(key.toLowerCase());
}

/** Was a key released this frame (falling edge)? */
export function isKeyJustReleased(key) {
  return justReleased.has(key.toLowerCase());
}

/** Current mouse position in screen pixels */
export function getMouseScreen() {
  return { x: mouse.screenX, y: mouse.screenY };
}

/** Current mouse position in world coordinates */
export function getMouseWorld() {
  return { x: mouse.worldX, y: mouse.worldY };
}

/** Is left mouse button held down? */
export function isMouseLeftDown() { return mouse.leftDown; }

/** Was left mouse button pressed this frame? */
export function isMouseLeftJustDown() { return mouse.leftJustDown; }

/** Was left mouse button released this frame? */
export function isMouseLeftJustUp() { return mouse.leftJustUp; }

/** Movement direction from WASD / Arrow keys. Returns normalized vector. */
export function getMovementVector() {
  let dx = 0, dy = 0;

  if (isKeyDown('w') || isKeyDown('arrowup'))    dy -= 1;
  if (isKeyDown('s') || isKeyDown('arrowdown'))  dy += 1;
  if (isKeyDown('a') || isKeyDown('arrowleft'))  dx -= 1;
  if (isKeyDown('d') || isKeyDown('arrowright')) dx += 1;

  // Override with virtual joystick if on touch device
  if (touch.active && touch.joystickId !== null) {
    const jx = touch.joystickDeltaX / touch.joystickRadius;
    const jy = touch.joystickDeltaY / touch.joystickRadius;
    dx = Math.max(-1, Math.min(1, jx));
    dy = Math.max(-1, Math.min(1, jy));
  }

  // Normalize diagonal movement
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len > 1) { dx /= len; dy /= len; }

  return { x: dx, y: dy };
}

/** Is boost (SHIFT) held? */
export function isBoostDown() {
  return isKeyDown('shift');
}

/** Virtual joystick state for rendering */
export function getJoystickState() {
  return {
    active:   touch.joystickId !== null,
    originX:  touch.joystickOriginX,
    originY:  touch.joystickOriginY,
    deltaX:   touch.joystickDeltaX,
    deltaY:   touch.joystickDeltaY,
    radius:   touch.joystickRadius,
  };
}

/** Was a fire tap registered this frame (touch)? */
export function isTouchFireTap() { return touch.fireTap; }

/** Touch fire target position (world coords) */
export function getTouchFirePos() { return { x: touch.fireX, y: touch.fireY }; }

/** Was a double-tap registered this frame (for drone assignment)? */
export function isDoubleTap() { return touch.doubleTap; }
export function getDoubleTapPos() { return { x: touch.doubleTapX, y: touch.doubleTapY }; }

// ─── Event listener registration ─────────────────────────────────────────────
export function onWeaponSwitch(fn) { listeners.onWeaponSwitch.push(fn); }
export function onDroneCommand(fn) { listeners.onDroneCommand.push(fn); }
export function onPause(fn) { listeners.onPause.push(fn); }
export function onSonarPing(fn) { listeners.onSonarPing.push(fn); }

// ─── Touch handlers ───────────────────────────────────────────────────────────
function onTouchStart(e) {
  e.preventDefault();
  touch.active = true;
  const screenW = window.innerWidth;

  for (const t of e.changedTouches) {
    const isLeftSide = t.clientX < screenW * 0.45;

    if (isLeftSide && touch.joystickId === null) {
      // Left thumb — spawn joystick at touch origin
      touch.joystickId      = t.identifier;
      touch.joystickOriginX = t.clientX;
      touch.joystickOriginY = t.clientY;
      touch.joystickDeltaX  = 0;
      touch.joystickDeltaY  = 0;

      // Update visual
      updateJoystickVisual(0, 0);

    } else if (!isLeftSide && touch.fireId === null) {
      // Right thumb — fire
      touch.fireId = t.identifier;
      const w = screenToWorld(t.clientX, t.clientY);
      touch.fireX = w.x;
      touch.fireY = w.y;
      touch.fireTap = true;

      // Double-tap detection
      const now = performance.now();
      const dx = t.clientX - touch.lastTapX;
      const dy = t.clientY - touch.lastTapY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (now - touch.lastTapTime < 300 && dist < 40) {
        touch.doubleTap  = true;
        touch.doubleTapX = w.x;
        touch.doubleTapY = w.y;
        // Notify drone command
        for (const fn of listeners.onDroneCommand) fn('target', w.x, w.y);
      }

      touch.lastTapTime = now;
      touch.lastTapX    = t.clientX;
      touch.lastTapY    = t.clientY;
    }

    // Pinch zoom: track two fingers
    if (touch.pinchId1 === null) {
      touch.pinchId1 = t.identifier;
    } else if (touch.pinchId2 === null && t.identifier !== touch.pinchId1) {
      touch.pinchId2 = t.identifier;
      touch.pinchStartDist = getPinchDist(e.touches, touch.pinchId1, touch.pinchId2);
    }
  }
}

function onTouchMove(e) {
  e.preventDefault();

  for (const t of e.changedTouches) {
    if (t.identifier === touch.joystickId) {
      const dx = t.clientX - touch.joystickOriginX;
      const dy = t.clientY - touch.joystickOriginY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const maxR  = touch.joystickRadius;

      if (dist > maxR) {
        touch.joystickDeltaX = (dx / dist) * maxR;
        touch.joystickDeltaY = (dy / dist) * maxR;
      } else {
        touch.joystickDeltaX = dx;
        touch.joystickDeltaY = dy;
      }
      updateJoystickVisual(touch.joystickDeltaX, touch.joystickDeltaY);
    }

    if (t.identifier === touch.fireId) {
      const w = screenToWorld(t.clientX, t.clientY);
      touch.fireX = w.x;
      touch.fireY = w.y;
    }
  }

  // Pinch zoom
  if (touch.pinchId1 !== null && touch.pinchId2 !== null) {
    const curDist = getPinchDist(e.touches, touch.pinchId1, touch.pinchId2);
    if (touch.pinchStartDist > 0) {
      const ratio = curDist / touch.pinchStartDist;
      const deltaZoom = (ratio - 1) * 0.3;
      adjustZoom(deltaZoom);
      touch.pinchStartDist = curDist;
    }
  }
}

function onTouchEnd(e) {
  e.preventDefault();

  for (const t of e.changedTouches) {
    if (t.identifier === touch.joystickId) {
      touch.joystickId     = null;
      touch.joystickDeltaX = 0;
      touch.joystickDeltaY = 0;
      updateJoystickVisual(0, 0);
    }
    if (t.identifier === touch.fireId) {
      touch.fireId = null;
    }
    if (t.identifier === touch.pinchId1) touch.pinchId1 = null;
    if (t.identifier === touch.pinchId2) touch.pinchId2 = null;
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function getPinchDist(touchList, id1, id2) {
  let t1 = null, t2 = null;
  for (const t of touchList) {
    if (t.identifier === id1) t1 = t;
    if (t.identifier === id2) t2 = t;
  }
  if (!t1 || !t2) return 0;
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.sqrt(dx * dx + dy * dy);
}

function updateJoystickVisual(dx, dy) {
  const el     = document.getElementById('touch-left');
  const thumb  = document.getElementById('touch-left-thumb');
  if (!el || !thumb) return;

  if (dx === 0 && dy === 0) {
    thumb.style.transform = 'translate(0, 0)';
  } else {
    thumb.style.transform = `translate(${dx}px, ${dy}px)`;
  }
}

// END FILE

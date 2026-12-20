// main.js — Skylark Archipelago: boots the canvas, owns the game state
// machine (title → fly → debrief/crash), reads keyboard and mouse, and
// stages the deterministic screenshot scenes (?shot=chase|cockpit|title|
// storm). The flight model lives in physics.js, the world in world.js,
// rendering in render.js and every readable instrument in hud.js.

import { MISSIONS } from './missions.js';
import { newFlight, updateFlight } from './physics.js';
import { drawScene, setViewport } from './render.js';
import { drawHud, drawTitle, drawHelp, drawDebrief, drawCrash, drawPaused, setHudViewport } from './hud.js';
import { RINGS, clamp } from './world.js';
import { ensureAudio, updateEngine, setMuted, isMuted, sfx } from './audio.js';
import { scoreSortie } from './missions.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let W = 1280, H = 800;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  setViewport(ctx, W, H);
  setHudViewport(ctx, W, H);
}
window.addEventListener('resize', resize);
resize();

// Rings face along the course so the slalom reads from the cockpit.
{
  let prev = { x: 0, z: -900 };
  for (const ring of RINGS) {
    ring.face = Math.atan2(ring.x - prev.x, ring.z - prev.z);
    prev = ring;
  }
}

const completed = JSON.parse(localStorage.getItem('skylark-best') || '{}');
let selected = 0;
let showHelp = false;
let paused = false;

// Title state doubles as the orbiting backdrop flight.
let S = { ...newFlight(MISSIONS[0]), phase: 'title', completed };

function startMission(idx) {
  selected = clamp(idx, 0, MISSIONS.length - 1);
  S = { ...newFlight(MISSIONS[selected]), completed };
  paused = false; showHelp = false;
  statusEl.textContent = `${S.mission.name}. ${S.mission.brief}`;
  sfx.click();
}

function toTitle() {
  S = { ...newFlight(MISSIONS[selected]), phase: 'title', completed };
  paused = false;
}

// --- input ---------------------------------------------------------------------
const keys = new Set();
const mouse = { down: false, x: 0, y: 0 };
window.addEventListener('keydown', (e) => {
  ensureAudio();
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) { keys.add(k); return; }
  keys.add(k);
  if (k === 'h') { showHelp = !showHelp; return; }
  if (k === 'm') { setMuted(!isMuted()); return; }
  if (S.phase === 'title') {
    if (k === '1' || k === '2' || k === '3') selected = Number(k) - 1;
    if (k === 'arrowleft') selected = (selected + MISSIONS.length - 1) % MISSIONS.length;
    if (k === 'arrowright') selected = (selected + 1) % MISSIONS.length;
    if (k === 'enter' || k === ' ') startMission(selected);
    return;
  }
  if (k === 'escape') { if (showHelp) showHelp = false; else toTitle(); return; }
  if (k === 'p' && S.phase === 'fly') paused = !paused;
  if (k === 'r' && S.phase !== 'title') startMission(selected);
  if (k === 'enter' && S.phase === 'debrief') startMission(Math.min(selected + 1, MISSIONS.length - 1));
  if (S.phase !== 'fly' || paused) return;
  if (k === 'g') { S.gear = !S.gear; sfx.gear(); }
  if (k === 'f') { S.flaps = (S.flaps + 1) % 3; sfx.gear(); }
  if (k === 'c') S.camera = S.camera === 'chase' ? 'cockpit' : 'chase';
  if (k === 't') { S.autopilot = !S.autopilot; sfx.click(); }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => {
  ensureAudio();
  mouse.down = true; mouse.x = e.clientX; mouse.y = e.clientY;
  if (S.phase === 'title') {
    // Clicking a mission card selects it; clicking again flies.
    const cardW = Math.min(348, (W - 120) / 3), cardH = 196;
    const startX = W / 2 - (cardW * 3 + 36) / 2, cardY = H - cardH - 108;
    for (let i = 0; i < 3; i++) {
      const x = startX + i * (cardW + 18);
      if (e.clientX >= x && e.clientX <= x + cardW && e.clientY >= cardY && e.clientY <= cardY + cardH) {
        if (selected === i) startMission(i); else selected = i;
      }
    }
  }
});
window.addEventListener('pointerup', () => { mouse.down = false; });
window.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });

function readInput() {
  const input = { pitchIn: 0, rollIn: 0, throttleIn: 0, yawIn: 0 };
  if (keys.has('arrowup')) input.pitchIn += 1;
  if (keys.has('arrowdown')) input.pitchIn -= 1;
  if (keys.has('arrowleft')) input.rollIn -= 1;
  if (keys.has('arrowright')) input.rollIn += 1;
  if (keys.has('a')) input.yawIn -= 1;
  if (keys.has('d')) input.yawIn += 1;
  if (keys.has('w') || keys.has('shift')) input.throttleIn += 1;
  if (keys.has('s') || keys.has('control')) input.throttleIn -= 1;
  if (keys.has('b')) input.throttleIn -= 2.2;
  if (mouse.down && S.phase === 'fly') {
    input.rollIn += clamp((mouse.x - W / 2) / (W * 0.32), -1, 1);
    input.pitchIn += clamp((H * 0.44 - mouse.y) / (H * 0.3), -1, 1);
  }
  input.pitchIn = clamp(input.pitchIn, -1, 1);
  input.rollIn = clamp(input.rollIn, -1, 1);
  return input;
}

// --- deterministic screenshot staging -------------------------------------------
// ?shot=chase|cockpit|title|storm freezes a representative, honestly
// rendered moment of real gameplay for the dossier screenshots.
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
function stageShot(name) {
  if (name === 'title') {
    S = { ...newFlight(MISSIONS[0]), phase: 'title', completed: { rings: 2480 } };
    selected = 0;
  } else if (name === 'chase') {
    // Mid-circuit, banking toward ring 4 over the west peak.
    S = { ...newFlight(MISSIONS[0]), completed };
    Object.assign(S, {
      x: -1005, y: 366, z: 2240, heading: -0.94, pitch: 0.02, roll: -0.3,
      speed: 168, throttle: 0.8, fuel: 78, legIdx: 1, legScore: 820, legsDone: 1, time: 58,
    });
  } else if (name === 'cockpit') {
    // On final for runway 36: gear down, flaps 2, PAPI in view.
    S = { ...newFlight(MISSIONS[1]), completed };
    Object.assign(S, {
      x: -24, y: 108, z: -1380, heading: 0.02, pitch: -0.04, roll: 0.04,
      speed: 96, throttle: 0.42, fuel: 71, gear: true, flaps: 2, camera: 'cockpit', time: 74,
    });
  } else if (name === 'storm') {
    // Low over the squall, rescue beam ahead, rain on the windscreen.
    S = { ...newFlight(MISSIONS[2]), completed };
    Object.assign(S, {
      x: 1890, y: 178, z: -3760, heading: 0.74, pitch: -0.02, roll: 0.2,
      speed: 141, throttle: 0.74, fuel: 47, legIdx: 1, legScore: 420, legsDone: 1, time: 188,
    });
  }
  // A short trail so the chart shows where she has been.
  for (let i = 24; i >= 0; i--) {
    S.trail.push({ x: S.x - Math.sin(S.heading) * i * 85, z: S.z - Math.cos(S.heading) * i * 85 });
  }
}
if (shot) stageShot(shot);

// --- main loop ---------------------------------------------------------------------
let last = performance.now();
let recordedDebrief = null;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  const t = now / 1000;
  if (!shot && S.phase === 'fly' && !paused && !showHelp) {
    updateFlight(S, readInput(), dt);
    if (S.phase === 'debrief' && recordedDebrief !== S) {
      recordedDebrief = S;
      const total = scoreSortie(S).total;
      if (!completed[S.mission.id] || total > completed[S.mission.id]) {
        completed[S.mission.id] = total;
        localStorage.setItem('skylark-best', JSON.stringify(completed));
      }
      statusEl.textContent = `Sortie complete. Score ${total}.`;
    }
    if (S.phase === 'crash') statusEl.textContent = `Crashed. ${S.crashReason}`;
  }
  updateEngine(S);
  drawScene(S, shot ? 12.4 : t);
  if (S.phase === 'title') drawTitle(S, t, selected);
  else drawHud(S, shot ? 12.4 : t);
  if (S.phase === 'debrief') drawDebrief(S);
  if (S.phase === 'crash') drawCrash(S);
  if (paused) drawPaused();
  if (showHelp) drawHelp();
}
requestAnimationFrame(frame);

// Test hooks: the bot flies the real flight model on autopilot.
window.__skylark = {
  get S() { return S; },
  startMission,
  step(seconds) {
    const steps = Math.round(seconds * 30);
    for (let i = 0; i < steps && S.phase === 'fly'; i++) {
      updateFlight(S, { pitchIn: 0, rollIn: 0, throttleIn: 0, yawIn: 0 }, 1 / 30);
    }
    return { phase: S.phase, legIdx: S.legIdx, legsDone: S.legsDone, legScore: S.legScore,
      x: Math.round(S.x), y: Math.round(S.y), z: Math.round(S.z),
      speed: Math.round(S.speed), fuel: Math.round(S.fuel), hull: Math.round(S.hull),
      time: Math.round(S.time), crashReason: S.crashReason, touchdown: S.touchdownNote };
  },
};

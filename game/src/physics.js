// physics.js — the flight model. Arcade-honest: throttle fights drag and
// gravity, pitch trades speed for altitude, roll is how you turn, and
// below stall speed the wing gives up and the nose drops. Gear and flaps
// add drag; wind and storm turbulence push the aeroplane around; fuel
// burns and the hull remembers every hard arrival.

import { terrainHeight, onRunway, RUNWAY, clamp, wrapAngle } from './world.js';
import { legTarget } from './missions.js';
import { sfx } from './audio.js';

export const STALL_SPEED = 62; // knots, clean; flaps lower it
const KT_TO_MS = 0.514;

export function newFlight(mission) {
  const s = mission.start;
  return {
    phase: 'fly', mission, legIdx: 0, legScore: 0, time: 0,
    x: s.x, y: s.y, z: s.z, heading: s.heading, pitch: 0, roll: 0,
    speed: s.speed, throttle: s.throttle, vy: 0,
    fuel: s.fuel ?? 100, hull: 100, gear: false, flaps: 0,
    autopilot: false, camera: 'chase', stalled: false, landed: false,
    touchdownScore: 0, touchdownNote: '', message: '', messageT: 0,
    warnT: 0, shake: 0, particles: [], trail: [], ringFlash: 0,
    bestAccuracy: 0, legsDone: 0, result: null, crashReason: '',
  };
}

function say(S, text) { S.message = text; S.messageT = 3.2; }

// The autopilot (T) flies heading/altitude/speed to the current objective
// and lands the aeroplane: approach gate, gear, flaps, flare, rollout.
// It is a real aid for a lost pilot — and how the bot test flies.
function autopilotControls(S, dt) {
  if (S.landed) { // rollout: throttle idle, wings level, brake to a stop
    S.throttle = Math.max(0, S.throttle - dt * 2);
    return { pitchIn: clamp(-S.pitch * 3, -1, 1), rollIn: clamp(-S.roll * 3, -1, 1), throttleIn: -1 };
  }
  const target = legTarget(S);
  if (!target) return { pitchIn: 0, rollIn: 0, throttleIn: 0 };
  const leg = S.mission.legs[S.legIdx];
  const leg0 = S.mission.legs[S.legIdx];
  // On final, aim at a point up the centreline, not the threshold itself,
  // so cross-track error is corrected early and gently.
  const aim = leg0.kind === 'land' && target.kind === 'land'
    ? { x: 0, z: Math.max(S.z + 460, -260) }
    : target;
  const dx = aim.x - S.x, dz = aim.z - S.z;
  const dist = Math.hypot(target.x - S.x, target.z - S.z);
  const wantHeading = Math.atan2(dx, dz);
  const headingErr = wrapAngle(wantHeading - S.heading);
  const rollIn = clamp(headingErr * 1.6 - S.roll * 1.1, -1, 1);

  let wantAlt = target.y, wantSpeed = 155;
  if (leg.kind === 'ring') wantSpeed = 165;
  if (leg.kind === 'beacon') { wantAlt = target.y + 25; wantSpeed = 135; }
  if (leg.kind === 'land') {
    if (target.kind === 'gate') { wantSpeed = 118; if (!S.gear && dist < 2600) S.gear = true; }
    else {
      wantSpeed = 92; S.gear = true; S.flaps = 2;
      // Glidepath to the threshold, then flare over the numbers.
      wantAlt = RUNWAY.elev + clamp(((RUNWAY.z - 300) - S.z) * 0.068, 2, 150);
      if (S.z > RUNWAY.z - 420) wantAlt = RUNWAY.elev + 3;
      if (S.y < RUNWAY.elev + 16 && S.z > RUNWAY.z - 520) S.throttle = Math.max(0, S.throttle - dt * 0.8);
    }
  }
  // Terrain awareness: never command an altitude into a hillside ahead.
  if (!(leg.kind === 'land' && target.kind === 'land')) {
    for (const ahead of [350, 800, 1400]) {
      const gx = S.x + Math.sin(S.heading) * ahead;
      const gz = S.z + Math.cos(S.heading) * ahead;
      const clearance = leg.kind === 'beacon' ? 62 : 105;
      wantAlt = Math.max(wantAlt, terrainHeight(gx, gz) + clearance);
    }
  }
  const altErr = wantAlt - S.y;
  const wantPitch = clamp(altErr * 0.004 - S.vy * 0.012, -0.24, 0.24);
  const pitchIn = clamp((wantPitch - S.pitch) * 3.2, -1, 1);
  const throttleIn = clamp((wantSpeed - S.speed) * 0.03, -1, 1);
  if (S.landed) { S.throttle = Math.max(0, S.throttle - dt * 1.5); }
  return { pitchIn, rollIn, throttleIn };
}

export function updateFlight(S, input, dt) {
  if (S.phase !== 'fly') return;
  S.time += dt;
  S.messageT = Math.max(0, S.messageT - dt);
  S.ringFlash = Math.max(0, S.ringFlash - dt * 2);

  let { pitchIn, rollIn, throttleIn } = input;
  if (S.autopilot) ({ pitchIn, rollIn, throttleIn } = autopilotControls(S, dt));

  // --- controls -------------------------------------------------------
  S.throttle = clamp(S.throttle + throttleIn * dt * 0.55, 0, 1);
  if (S.fuel <= 0) S.throttle = 0;
  const authority = clamp(S.speed / 130, 0.25, 1.15);
  S.roll += (rollIn * 0.95 * authority - S.roll * (rollIn === 0 ? 1.6 : 0.35)) * dt * 2.2;
  S.roll = clamp(S.roll, -1.15, 1.15);
  const stallSpeed = STALL_SPEED - S.flaps * 7;
  S.stalled = !S.landed && S.speed < stallSpeed && S.y > terrainHeight(S.x, S.z) + 6;
  if (S.stalled) {
    S.pitch += (-0.34 - S.pitch) * dt * 1.4; // nose drops, wing unloads
    S.shake = Math.max(S.shake, 0.5);
  } else {
    S.pitch = clamp(S.pitch + pitchIn * dt * 0.62 * authority, -0.62, 0.55);
    if (pitchIn === 0) S.pitch += (0 - S.pitch) * dt * 0.22;
  }
  // Turning is banking: heading rate grows with roll, shrinks with speed.
  const turnRate = Math.tan(S.roll) * 9.81 / Math.max(28, S.speed * KT_TO_MS);
  S.heading = wrapAngle(S.heading + turnRate * dt + input.yawIn * dt * 0.22);

  // --- energy ---------------------------------------------------------
  const drag = 0.00042 * S.speed * S.speed + (S.gear ? 7 : 0) + S.flaps * 5.5 + Math.abs(S.roll) * 4;
  const thrust = S.throttle * 46;
  const gravityTrade = -Math.sin(S.pitch) * 34;
  S.speed = clamp(S.speed + (thrust - drag + gravityTrade) * dt, 0, 285);
  if (S.speed > 262) { S.hull -= dt * 2.2; S.shake = Math.max(S.shake, 0.35); }

  const fwd = S.speed * KT_TO_MS;
  const liftSink = S.stalled ? -9.5 : 0;
  S.vy = Math.sin(S.pitch) * fwd * 0.92 + liftSink;
  // Wind: a steady crosswind plus storm gusts that shove the airframe.
  const gust = S.mission.weather === 'storm'
    ? Math.sin(S.time * 1.7) * 5 + Math.sin(S.time * 4.3 + 2) * 3.4
    : Math.sin(S.time * 0.6) * 1.6;
  if (S.mission.weather === 'storm') S.shake = Math.max(S.shake, 0.16 + Math.abs(gust) * 0.02);
  const windX = (S.mission.wind + gust) * KT_TO_MS;
  if (S.landed) {
    // Nosewheel steering keeps the rollout honest down the strip.
    const runwayHeading = Math.abs(wrapAngle(S.heading)) < Math.PI / 2 ? 0 : Math.PI;
    S.heading = wrapAngle(S.heading + clamp(wrapAngle(runwayHeading - S.heading), -0.5, 0.5) * dt * 1.6);
  }
  S.x += (Math.sin(S.heading) * Math.cos(S.pitch) * fwd + (S.landed ? 0 : windX * 0.55)) * dt;
  S.z += Math.cos(S.heading) * Math.cos(S.pitch) * fwd * dt;
  S.y += S.vy * dt;
  S.y = Math.min(S.y, 2400);

  S.fuel = Math.max(0, S.fuel - dt * (0.035 + S.throttle * 0.17));
  S.shake = Math.max(0, S.shake - dt * 1.8);

  // Exhaust / wingtip trail particles for the renderer.
  if (Math.random() < 0.75 && !S.landed) {
    S.particles.push({
      x: S.x - Math.sin(S.heading) * 9, y: S.y - 1, z: S.z - Math.cos(S.heading) * 9,
      life: 0.9, size: 1.6 + S.throttle * 2.2,
    });
  }
  for (const p of S.particles) { p.life -= dt; p.y += dt * 2.4; p.size += dt * 5; }
  S.particles = S.particles.filter((p) => p.life > 0).slice(-90);
  S.trail.push({ x: S.x, z: S.z });
  if (S.trail.length > 420) S.trail.shift();

  checkLeg(S);
  checkGround(S, dt);

  // Warnings, throttled so the radio beep is information, not noise.
  S.warnT -= dt;
  const agl = S.y - terrainHeight(S.x, S.z);
  if (S.warnT <= 0 && !S.landed &&
      (S.stalled || (agl < 55 && S.vy < -7) || (S.mission.legs[S.legIdx]?.kind === 'land' && !S.gear && agl < 160))) {
    sfx.warn(); S.warnT = 1.15;
  }
}

function checkLeg(S) {
  const leg = S.mission.legs[S.legIdx];
  if (!leg || S.landed) return;
  if (leg.kind === 'ring') {
    const d = Math.hypot(S.x - leg.x, S.y - leg.y, S.z - leg.z);
    if (d < leg.r) {
      const accuracy = clamp(1 - d / leg.r, 0, 1);
      const points = Math.round(180 + accuracy * 320);
      S.legScore += points; S.legsDone++;
      S.bestAccuracy = Math.max(S.bestAccuracy, accuracy);
      S.ringFlash = 1; sfx.ring(accuracy);
      say(S, accuracy > 0.82 ? `Dead centre! +${points}` : `Ring cleared +${points}`);
      S.legIdx++;
    }
  } else if (leg.kind === 'beacon') {
    const d = Math.hypot(S.x - leg.x, S.z - leg.z);
    if (d < leg.r && S.y < leg.y + 95) {
      S.legScore += 420; S.legsDone++; sfx.beacon();
      say(S, `Supplies away — ${leg.name} safe. +420`);
      S.legIdx++;
    } else if (d < leg.r && S.messageT <= 0) {
      say(S, 'Too high — descend for the drop');
    }
  }
}

function checkGround(S, dt) {
  const ground = terrainHeight(S.x, S.z);
  const floorY = Math.max(ground, 0) + 3.2; // gear / fuselage clearance
  if (S.y > floorY) { if (S.landed && S.speed > 70) S.landed = false; return; }

  const overStrip = onRunway(S.x, S.z, 6);
  const sink = S.vy;
  if (!S.landed) {
    // First contact decides: a landing, a scrape, or a crash.
    const aligned = Math.abs(wrapAngle(S.heading)) < 0.42 || Math.abs(wrapAngle(S.heading - Math.PI)) < 0.42;
    const overField = Math.abs(S.x) < 280 && Math.abs(S.z) < 780 && ground > 2;
    if ((overStrip || overField) && aligned && S.speed < 138 && sink > -8.5 && Math.abs(S.roll) < 0.4) {
      S.landed = true;
      const firm = sink < -4.2;
      const centre = 1 - Math.abs(S.x) / (RUNWAY.width / 2);
      S.touchdownScore = Math.round(clamp(320 + centre * 220 - Math.max(0, -sink - 1.5) * 55 - (S.gear ? 0 : 260), 40, 560));
      if (!overStrip) { S.touchdownScore = Math.max(40, S.touchdownScore - 190); S.hull -= 12; }
      S.touchdownNote = !overStrip ? 'Down in the grass beside the strip — rough, but home'
        : !S.gear ? 'Belly landing — sparks, but she held together'
        : sink > -1.6 ? 'Greased it. The passengers applaud'
        : firm ? 'Firm arrival — the gear took it' : 'A tidy touchdown';
      if (!S.gear) S.hull -= 26;
      if (firm) S.hull -= 9;
      sfx.touchdown(firm);
      say(S, S.touchdownNote);
    } else {
      S.phase = 'crash';
      S.crashReason = ground < 1 && !overStrip ? 'Ditched in the sea'
        : overStrip && S.speed >= 138 ? 'Too fast — ran out of runway and luck'
        : sink <= -8.5 ? 'Flew into the ground at ' + Math.abs(Math.round(sink)) + ' m/s'
        : 'Struck the terrain';
      sfx.crash();
      return;
    }
  }
  // Rollout: stick to the surface, bleed speed, brake with B or throttle cut.
  S.y = floorY;
  S.pitch += (0 - S.pitch) * dt * 3;
  S.roll += (0 - S.roll) * dt * 3;
  S.vy = 0;
  const brake = S.throttle < 0.08 ? 26 : 7;
  S.speed = Math.max(0, S.speed - (brake + S.speed * 0.12) * dt);
  if (!overStrip && S.speed > 42) { // rolling off the strip into the rough
    S.hull -= dt * 14; S.shake = Math.max(S.shake, 0.45);
    if (S.hull <= 0) { S.phase = 'crash'; S.crashReason = 'Wrecked in the rough beyond the strip'; sfx.crash(); return; }
  }
  const leg = S.mission.legs[S.legIdx];
  if (S.landed && S.speed < 14 && leg?.kind === 'land') {
    S.legScore += 300; S.legsDone++;
    S.phase = 'debrief';
    sfx.success();
  } else if (S.landed && S.speed < 14 && leg && leg.kind !== 'land') {
    say(S, 'Down safe — take off again and finish the sortie (W throttle, ↑ climb)');
    if (S.throttle > 0.85) { S.landed = false; S.y += 1; }
  }
}

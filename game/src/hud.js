// hud.js — everything the pilot reads: compass tape with the objective
// bug, airspeed and altitude tapes, the objective panel with its arrow,
// fuel and hull, warnings, the minimap, and the title / help / debrief /
// crash screens. Big, high-contrast type: readable at a glance, and in
// a thumbnail.

import { MISSIONS, legTarget, scoreSortie, gradeFor } from './missions.js';
import { terrainHeight, clamp, wrapAngle, headingDeg, compassName } from './world.js';
import { isMuted } from './audio.js';

let W = 1280, H = 800, ctx = null;
export function setHudViewport(c, w, h) { ctx = c; W = w; H = h; }

const INK = '#f6efdd';
const PANEL = 'rgba(14,26,34,0.66)';
const AMBER = '#ffb02e';

function panel(x, y, w, h, r = 12) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL; ctx.fill();
  ctx.strokeStyle = 'rgba(246,239,221,0.28)'; ctx.lineWidth = 1.4; ctx.stroke();
}
function text(str, x, y, size, color = INK, align = 'left', weight = 'bold') {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillText(str, x, y);
}
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// --- flight HUD ---------------------------------------------------------------
export function drawHud(S, t) {
  if (S.phase === 'title') return;
  const deg = headingDeg(S.heading);
  const target = legTarget(S);

  // Compass tape across the top, objective bug in amber.
  const tapeW = Math.min(560, W * 0.52), tapeX = W / 2 - tapeW / 2;
  panel(tapeX, 14, tapeW, 52);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(tapeX, 14, tapeW, 52, 12); ctx.clip();
  for (let d = -70; d <= 70; d += 5) {
    const hd = Math.round((deg + d) / 5) * 5;
    const x = W / 2 + ((hd - deg + 540) % 360 - 180) * (tapeW / 140);
    if (x < tapeX + 8 || x > tapeX + tapeW - 8) continue;
    const major = ((hd % 45) + 360) % 45 === 0;
    ctx.strokeStyle = 'rgba(246,239,221,0.75)'; ctx.lineWidth = major ? 2.6 : 1.4;
    ctx.beginPath(); ctx.moveTo(x, 52); ctx.lineTo(x, major ? 38 : 45); ctx.stroke();
    if (major) text(compassName(((hd % 360) + 360) % 360), x, 34, 17, INK, 'center');
  }
  if (target) {
    const bugDeg = headingDeg(Math.atan2(target.x - S.x, target.z - S.z));
    const off = ((bugDeg - deg + 540) % 360) - 180;
    const bx = W / 2 + clamp(off, -68, 68) * (tapeW / 140);
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(bx, 60); ctx.lineTo(bx - 8, 46); ctx.lineTo(bx + 8, 46);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  text(`HDG ${String(Math.round(deg)).padStart(3, '0')}° ${compassName(deg)}`, W / 2, 88, 19, AMBER, 'center');

  // Airspeed tape (left) and altitude tape (right), big numerals.
  const tape = (x, label, value, unit, step, danger) => {
    panel(x, H * 0.3, 104, H * 0.34);
    text(label, x + 52, H * 0.3 + 26, 15, '#b9cdd6', 'center');
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, H * 0.3 + 32, 104, H * 0.34 - 40, 10); ctx.clip();
    const cy = H * 0.3 + H * 0.17;
    for (let v = Math.floor((value - step * 3.4) / step) * step; v < value + step * 3.6; v += step) {
      if (v < 0) continue;
      const y = cy - (v - value) * (H * 0.045 / step);
      ctx.strokeStyle = danger && danger(v) ? '#ff7a5c' : 'rgba(246,239,221,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x + 12, y); ctx.lineTo(x + 34, y); ctx.stroke();
      text(String(v), x + 68, y + 6, 16, danger && danger(v) ? '#ff9a7c' : INK, 'center');
    }
    ctx.restore();
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(x + (label === 'SPD' ? 104 : 0), H * 0.3 + H * 0.17);
    ctx.lineTo(x + (label === 'SPD' ? 88 : 16), H * 0.3 + H * 0.17 - 10);
    ctx.lineTo(x + (label === 'SPD' ? 88 : 16), H * 0.3 + H * 0.17 + 10);
    ctx.closePath(); ctx.fill();
    panel(x + 8, H * 0.3 + H * 0.34 + 8, 88, 46);
    text(`${Math.round(value)}`, x + 52, H * 0.3 + H * 0.34 + 34, 25, AMBER, 'center');
    text(unit, x + 52, H * 0.3 + H * 0.34 + 50, 12, '#b9cdd6', 'center');
  };
  tape(18, 'SPD', S.speed, 'KNOTS', 20, (v) => v < 70);
  tape(W - 122, 'ALT', S.y, 'METRES', 50, null);
  const agl = Math.max(0, S.y - Math.max(terrainHeight(S.x, S.z), 0));
  panel(W - 122, H * 0.3 + H * 0.34 + 62, 104, 52);
  text(`AGL ${Math.round(agl)} m`, W - 70, H * 0.3 + H * 0.34 + 86, 15, agl < 60 ? '#ff9a7c' : '#d8e8ee', 'center');
  text(`${S.vy >= 0 ? '▲' : '▼'} ${Math.abs(S.vy).toFixed(1)} m/s`, W - 70, H * 0.3 + H * 0.34 + 106, 15, '#d8e8ee', 'center');

  // Objective panel with a bearing arrow and distance.
  if (target && S.phase === 'fly') {
    panel(18, 14, 322, 96);
    text(S.mission.name.toUpperCase(), 34, 40, 14, '#b9cdd6');
    text(target.label, 34, 68, 21, INK);
    const dist = Math.hypot(target.x - S.x, target.z - S.z);
    const rel = wrapAngle(Math.atan2(target.x - S.x, target.z - S.z) - S.heading);
    ctx.save();
    ctx.translate(52, 92); ctx.rotate(rel);
    ctx.fillStyle = AMBER;
    ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(8, 9); ctx.lineTo(0, 4); ctx.lineTo(-8, 9);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    text(dist > 950 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`, 76, 99, 18, AMBER);
    const dy = Math.round(target.y - S.y);
    text(dy > 18 ? `climb ${dy} m` : dy < -18 ? `descend ${-dy} m` : 'level ✓', 190, 99, 16, '#b9cdd6');
  }

  // Fuel, hull, throttle, clock — bottom left, clear of the cockpit dash.
  const by = S.camera === 'cockpit' ? 124 : H - 118;
  panel(18, by, 252, 100);
  const bar = (y, label, frac, col) => {
    text(label, 34, y + 5, 14, '#b9cdd6');
    ctx.fillStyle = 'rgba(246,239,221,0.18)';
    ctx.beginPath(); ctx.roundRect(96, y - 8, 112, 13, 6); ctx.fill();
    ctx.fillStyle = frac < 0.22 ? '#ff6a55' : col;
    ctx.beginPath(); ctx.roundRect(96, y - 8, 112 * clamp(frac, 0, 1), 13, 6); ctx.fill();
    text(`${Math.round(frac * 100)}%`, 252, y + 5, 14, INK, 'right');
  };
  bar(by + 26, 'FUEL', S.fuel / 100, '#7be495');
  bar(by + 52, 'HULL', S.hull / 100, '#8ad4ff');
  bar(by + 78, 'THR', S.throttle, AMBER);
  panel(W - 196, 14, 178, 66);
  text(`⏱ ${fmtTime(S.time)}`, W - 180, 42, 20, INK);
  text(`SCORE ${S.legScore}`, W - 180, 68, 17, AMBER);
  if (S.autopilot) text('AUTOPILOT ON (T)', W - 107, 102, 14, '#8ad4ff', 'center');
  if (isMuted()) text('MUTED (M)', W - 107, 122, 13, '#b9cdd6', 'center');

  // Centre reticle + flight-path marker (chase view).
  if (S.camera === 'chase' && S.phase === 'fly') {
    ctx.strokeStyle = 'rgba(246,239,221,0.8)'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(W / 2, H * 0.44, 17, 0, 7); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W / 2 - 34, H * 0.44); ctx.lineTo(W / 2 - 22, H * 0.44);
    ctx.moveTo(W / 2 + 22, H * 0.44); ctx.lineTo(W / 2 + 34, H * 0.44);
    ctx.stroke();
  }

  // Warnings and radio messages.
  const warnings = [];
  if (S.stalled) warnings.push('⚠ STALL — nose down, add power');
  if (agl < 55 && S.vy < -7 && !S.landed) warnings.push('⚠ TERRAIN — pull up');
  if (S.mission.legs[S.legIdx]?.kind === 'land' && !S.gear && agl < 170 && !S.landed) warnings.push('⚠ GEAR — press G');
  if (S.fuel < 16 && S.phase === 'fly') warnings.push('⚠ LOW FUEL');
  if (S.speed > 258) warnings.push('⚠ OVERSPEED — hull stress');
  warnings.slice(0, 2).forEach((w, i) => {
    if (Math.sin(t * 7) > -0.35) {
      const y = 128 + i * 40;
      panel(W / 2 - 215, y - 26, 430, 36);
      text(w, W / 2, y, 20, '#ffb09a', 'center');
    }
  });
  if (S.messageT > 0 && S.phase === 'fly') {
    panel(W / 2 - 300, H - 178, 600, 44);
    text(S.message, W / 2, H - 149, 21, '#ffe2ae', 'center');
  }
  if (S.ringFlash > 0) {
    ctx.fillStyle = `rgba(255,190,80,${S.ringFlash * 0.13})`;
    ctx.fillRect(0, 0, W, H);
  }

  drawMinimap(S);
}

// A chart of the archipelago: islands, runway, objective, your trail.
function drawMinimap(S) {
  const size = 168, x0 = W - size - 18, y0 = H - size - 18;
  if (S.camera === 'cockpit') return;
  panel(x0, y0, size, size);
  const scale = size / 15000;
  const px = (x) => x0 + size / 2 + x * scale;
  const pz = (z) => y0 + size / 2 - z * scale;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0, y0, size, size, 12); ctx.clip();
  ctx.fillStyle = 'rgba(30,90,120,0.55)'; ctx.fillRect(x0, y0, size, size);
  for (let gx = -7200; gx <= 7200; gx += 480) {
    for (let gz = -7200; gz <= 7200; gz += 480) {
      const h = terrainHeight(gx, gz);
      if (h < 2) continue;
      ctx.fillStyle = h > 300 ? '#d8d2c8' : h > 120 ? '#a8a05e' : '#5d9a5e';
      ctx.fillRect(px(gx) - 3, pz(gz) - 3, 6, 6);
    }
  }
  ctx.strokeStyle = '#f6efdd'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(px(0), pz(-490)); ctx.lineTo(px(0), pz(490)); ctx.stroke();
  const target = legTarget(S);
  if (target) {
    ctx.fillStyle = AMBER;
    ctx.beginPath(); ctx.arc(px(target.x), pz(target.z), 6 + Math.sin(performance.now() / 180) * 1.6, 0, 7); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  S.trail.forEach((p, i) => (i ? ctx.lineTo(px(p.x), pz(p.z)) : ctx.moveTo(px(p.x), pz(p.z))));
  ctx.stroke();
  ctx.save();
  ctx.translate(px(S.x), pz(S.z)); ctx.rotate(S.heading);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  text('CHART', x0 + 12, y0 + 22, 13, '#d8e8ee');
}

// --- screens --------------------------------------------------------------------
export function drawTitle(S, t, selected) {
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  grad.addColorStop(0, 'rgba(10,24,36,0.55)');
  grad.addColorStop(1, 'rgba(10,24,36,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H * 0.62);
  text('✈ SKYLARK', W / 2, 104, 72, '#fff3d8', 'center');
  text('A R C H I P E L A G O', W / 2, 142, 26, AMBER, 'center');
  text('Three sorties over a sunset archipelago — rings, a crosswind landing, a storm rescue.',
    W / 2, 178, 19, INK, 'center', 'normal');

  const cardW = Math.min(348, (W - 120) / 3), cardH = 196;
  const startX = W / 2 - (cardW * 3 + 36) / 2, cardY = H - cardH - 108;
  MISSIONS.forEach((m, i) => {
    const x = startX + i * (cardW + 18);
    const isSel = i === selected;
    ctx.beginPath(); ctx.roundRect(x, cardY, cardW, cardH, 16);
    ctx.fillStyle = isSel ? 'rgba(24,44,56,0.92)' : 'rgba(14,26,34,0.78)';
    ctx.fill();
    ctx.strokeStyle = isSel ? AMBER : 'rgba(246,239,221,0.35)';
    ctx.lineWidth = isSel ? 3.4 : 1.6; ctx.stroke();
    text(m.name, x + 22, cardY + 42, 24, isSel ? AMBER : INK);
    wrapText(m.tag, x + 22, cardY + 76, cardW - 44, 20, 18, '#e8dfca');
    const done = S.completed?.[m.id];
    text(done ? `✓ flown · best ${done}` : `par ${fmtTime(m.parTime)} · wind ${m.wind} kt`,
      x + 22, cardY + cardH - 24, 16, done ? '#7be495' : '#b9cdd6');
    if (isSel) text('ENTER to fly ▸', x + cardW - 22, cardY + cardH - 24, 16, AMBER, 'right');
  });
  panel(W / 2 - 470, H - 84, 940, 58);
  text('←→ roll · ↑↓ pitch · W/S throttle · G gear · F flaps · C cockpit · T autopilot · H help',
    W / 2, H - 48, 19, INK, 'center');
  void t;
}

function wrapText(str, x, y, maxW, lineH, size, color) {
  ctx.font = `normal ${size}px system-ui, sans-serif`;
  const words = str.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    if (ctx.measureText(line + word).width > maxW && line) {
      text(line.trim(), x, yy, size, color, 'left', 'normal');
      line = ''; yy += lineH;
    }
    line += word + ' ';
  }
  if (line.trim()) text(line.trim(), x, yy, size, color, 'left', 'normal');
  return yy;
}

export function drawHelp() {
  ctx.fillStyle = 'rgba(8,18,26,0.72)'; ctx.fillRect(0, 0, W, H);
  const w = 640, h = 520, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(x, y, w, h, 18);
  text('HOW TO FLY THE SKYLARK', W / 2, y + 52, 27, AMBER, 'center');
  const rows = [
    ['← →  or  A / D', 'roll — banking is how you turn'],
    ['↑ ↓', 'pitch — climb trades speed, dive gains it'],
    ['W / S  or  Shift / Ctrl', 'throttle up / down'],
    ['Mouse (hold + move)', 'gentle steer toward the pointer'],
    ['G', 'landing gear up / down'],
    ['F', 'flaps 0 → 1 → 2 (slower, draggier)'],
    ['B', 'wheel brakes on the ground'],
    ['C', 'chase ⇄ cockpit camera'],
    ['T', 'autopilot to the objective (it lands, too)'],
    ['P / H / M / R', 'pause · help · mute · restart sortie'],
    ['1 2 3 + Enter', 'choose a sortie on the title screen'],
  ];
  rows.forEach(([key, what], i) => {
    text(key, x + 42, y + 102 + i * 34, 18, '#ffe2ae');
    text(what, x + 292, y + 102 + i * 34, 18, INK, 'left', 'normal');
  });
  text('Stall is 62 kt clean. Land at ~90 kt, gear down, sink under 4 m/s.',
    W / 2, y + h - 58, 17, '#b9cdd6', 'center', 'normal');
  text('Press H or Esc to return', W / 2, y + h - 28, 16, AMBER, 'center');
}

export function drawDebrief(S) {
  const { parts, total } = scoreSortie(S);
  const grade = gradeFor(total, S.mission);
  ctx.fillStyle = 'rgba(8,18,26,0.45)'; ctx.fillRect(0, 0, W, H);
  const w = 560, h = 512, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(x, y, w, h, 20);
  text('SORTIE COMPLETE', W / 2, y + 58, 34, '#fff3d8', 'center');
  text(S.mission.name, W / 2, y + 92, 20, AMBER, 'center');
  ctx.beginPath(); ctx.arc(W / 2, y + 172, 52, 0, 7);
  ctx.fillStyle = grade === 'S' ? AMBER : '#2c4a5a'; ctx.fill();
  ctx.strokeStyle = '#fff3d8'; ctx.lineWidth = 3; ctx.stroke();
  text(grade, W / 2, y + 192, 58, grade === 'S' ? '#40280a' : '#fff3d8', 'center');
  text(S.touchdownNote || 'Home safe', W / 2, y + 256, 18, '#e8dfca', 'center', 'normal');
  parts.forEach(([label, value], i) => {
    text(label, x + 70, y + 300 + i * 32, 19, '#b9cdd6', 'left', 'normal');
    text(String(value), x + w - 70, y + 300 + i * 32, 19, INK, 'right');
  });
  ctx.strokeStyle = 'rgba(246,239,221,0.4)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(x + 60, y + 452); ctx.lineTo(x + w - 60, y + 452); ctx.stroke();
  text('TOTAL', x + 70, y + 484, 22, AMBER);
  text(`${total}   ·   ⏱ ${fmtTime(S.time)}`, x + w - 70, y + 484, 22, AMBER, 'right');
  text('Enter — next sortie      R — fly it again      Esc — title', W / 2, y + h + 38, 18, INK, 'center');
}

export function drawCrash(S) {
  ctx.fillStyle = 'rgba(30,12,10,0.55)'; ctx.fillRect(0, 0, W, H);
  const w = 560, h = 330, x = W / 2 - w / 2, y = H / 2 - h / 2;
  panel(x, y, w, h, 20);
  text('THE SKYLARK IS DOWN', W / 2, y + 66, 33, '#ffb09a', 'center');
  text(S.crashReason, W / 2, y + 112, 21, INK, 'center', 'normal');
  text(`${S.mission.name} · ${S.legsDone} leg${S.legsDone === 1 ? '' : 's'} flown · ⏱ ${fmtTime(S.time)}`,
    W / 2, y + 158, 18, '#b9cdd6', 'center', 'normal');
  text('The archipelago forgives. The insurance company, less so.',
    W / 2, y + 198, 17, '#e8dfca', 'center', 'normal');
  text('R — fly it again      Esc — title', W / 2, y + 262, 19, AMBER, 'center');
}

export function drawPaused() {
  ctx.fillStyle = 'rgba(8,18,26,0.5)'; ctx.fillRect(0, 0, W, H);
  text('❚❚ PAUSED', W / 2, H / 2, 44, '#fff3d8', 'center');
  text('P to resume · H help · Esc title', W / 2, H / 2 + 44, 19, INK, 'center');
}

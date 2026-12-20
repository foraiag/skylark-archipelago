// render.js — a small software 3D renderer on canvas 2D. Terrain is a
// heightfield mesh of shaded polygons, the sea is the same mesh below
// zero, rings and the runway are projected geometry, and the Skylark
// herself is drawn as a lit polygon model in chase view or a full
// instrument panel in cockpit view. No assets: every pixel is code.

import { terrainHeight, onRunway, RUNWAY, RINGS, BEACONS, LANDMARKS, cellHash, clamp, lerp } from './world.js';

let W = 1280, H = 800, ctx = null;
export function setViewport(c, w, h) { ctx = c; W = w; H = h; }

// --- camera + projection -------------------------------------------------
// Camera basis from heading/pitch/roll; project() returns screen coords
// plus depth, or null behind the camera.
function makeCamera(S, t) {
  const shake = S.shake * 6;
  const sx = Math.sin(t * 47) * shake, sy = Math.cos(t * 53) * shake;
  let pos, heading = S.heading, pitch = S.pitch, roll = S.roll;
  if (S.phase === 'title') {
    const a = t * 0.045;
    pos = { x: Math.sin(a) * 2600, y: 620, z: -1400 + Math.cos(a) * 900 };
    heading = Math.atan2(0 - pos.x, 600 - pos.z); pitch = -0.14; roll = 0.05;
  } else if (S.camera === 'cockpit') {
    pos = { x: S.x, y: S.y + 3.4, z: S.z };
    pitch = S.pitch - 0.03;
  } else {
    const back = 46, up = 15;
    pos = {
      x: S.x - Math.sin(S.heading) * back,
      y: S.y + up - Math.sin(S.pitch) * 18,
      z: S.z - Math.cos(S.heading) * back,
    };
    pitch = S.pitch * 0.55 - 0.1;
    roll = S.roll * 0.55;
  }
  const fwd = { x: Math.sin(heading) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(heading) * Math.cos(pitch) };
  let right = { x: Math.cos(heading), y: 0, z: -Math.sin(heading) };
  let up = { // fwd × right: at heading north this is straight up
    x: fwd.y * right.z - fwd.z * right.y,
    y: fwd.z * right.x - fwd.x * right.z,
    z: fwd.x * right.y - fwd.y * right.x,
  };
  // Roll the basis around the forward axis.
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r2 = { x: right.x * cr + up.x * sr, y: right.y * cr + up.y * sr, z: right.z * cr + up.z * sr };
  const u2 = { x: up.x * cr - right.x * sr, y: up.y * cr - right.y * sr, z: up.z * cr - right.z * sr };
  right = r2; up = u2;
  const focal = (H / 2) / Math.tan(0.62);
  return {
    pos, heading, pitch, roll,
    project(x, y, z) {
      const dx = x - pos.x, dy = y - pos.y, dz = z - pos.z;
      const cz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
      if (cz < 3) return null;
      const cx = dx * right.x + dy * right.y + dz * right.z;
      const cy = dx * up.x + dy * up.y + dz * up.z;
      return { x: W / 2 + sx + focal * cx / cz, y: H / 2 + sy - focal * cy / cz, z: cz, s: focal / cz };
    },
  };
}

function poly(points, fill) {
  if (points.some((p) => !p)) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function mix(c1, c2, t) {
  return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
}

// --- sky, sun, clouds ------------------------------------------------------
function drawSky(S, cam, t) {
  const storm = S.mission?.weather === 'storm' && S.phase !== 'title';
  const g = ctx.createLinearGradient(0, 0, 0, H);
  if (storm) {
    g.addColorStop(0, '#2c3e4c'); g.addColorStop(0.55, '#51626e'); g.addColorStop(0.78, '#7d8b90'); g.addColorStop(1, '#5d6d72');
  } else {
    g.addColorStop(0, '#274b73'); g.addColorStop(0.38, '#5d86a8'); g.addColorStop(0.62, '#e8a56b');
    g.addColorStop(0.78, '#f7c489'); g.addColorStop(1, '#e8906a');
  }
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (!storm) {
    // The low sun, placed in the west so it rakes across the islands.
    const sun = cam.project(cam.pos.x - 9000, 900, cam.pos.z + 2600);
    if (sun) {
      const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 340);
      glow.addColorStop(0, 'rgba(255,236,190,0.95)');
      glow.addColorStop(0.18, 'rgba(255,190,110,0.55)');
      glow.addColorStop(1, 'rgba(255,170,90,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sun.x - 340, sun.y - 340, 680, 680);
      ctx.fillStyle = '#fff3d0';
      ctx.beginPath(); ctx.arc(sun.x, sun.y, 34, 0, 7); ctx.fill();
    }
  }
  // Billowing cloud puffs on a deterministic ring around the camera.
  for (let i = 0; i < 46; i++) {
    const a = cellHash(i, 77) * Math.PI * 2;
    const dist = 2600 + cellHash(i, 78) * 5200;
    const cx = cam.pos.x + Math.sin(a) * dist + Math.sin(t * 0.01 + i) * 60;
    const cz = cam.pos.z + Math.cos(a) * dist;
    const cy = 780 + cellHash(i, 79) * 620;
    const p = cam.project(cx, cy, cz);
    if (!p || p.x < -420 || p.x > W + 420) continue;
    const base = clamp(p.s * 620, 30, 330);
    ctx.fillStyle = storm ? 'rgba(38,50,60,0.82)' : 'rgba(255,214,178,0.78)';
    for (let k = 0; k < 5; k++) {
      const ox = (cellHash(i, k) - 0.5) * base * 1.7;
      const oy = (cellHash(k, i) - 0.5) * base * 0.34;
      ctx.beginPath();
      ctx.ellipse(p.x + ox, p.y + oy, base * (0.42 + cellHash(i, k + 9) * 0.4), base * 0.2, 0, 0, 7);
      ctx.fill();
    }
    if (!storm) {
      ctx.fillStyle = 'rgba(255,240,220,0.5)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y - base * 0.1, base * 0.55, base * 0.16, 0, 0, 7); ctx.fill();
    }
  }
}

// --- terrain + sea -----------------------------------------------------------
function terrainColor(h, slope, storm, t, x, z) {
  if (h < 1.5) { // sea: deep to lagoon turquoise, with a sun glitter path
    const depth = clamp(-h / 26, 0, 1);
    let c = storm ? mix([64, 92, 102], [30, 52, 66], depth) : mix([64, 178, 178], [22, 92, 138], depth);
    const glitter = Math.sin(x * 0.05 + t * 2.2) * Math.sin(z * 0.043 - t * 1.7);
    if (!storm && glitter > 0.86) c = mix([255, 196, 130], [64, 178, 178], 0.45);
    return c;
  }
  if (h < 9) return storm ? '#8a8a74' : '#e8cf9a'; // beach
  const green = storm ? [58, 92, 62] : [74, 138, 76];
  const dry = storm ? [104, 108, 78] : [168, 156, 92];
  const rock = storm ? [96, 98, 100] : [128, 104, 96];
  let c = h < 150 ? mix(green, dry, clamp((h - 40) / 130, 0, 1))
    : h < 330 ? mix(dry, rock, clamp((h - 150) / 180, 0, 1))
    : mix(rock, [246, 240, 238], clamp((h - 330) / 170, 0, 1)); // snow caps
  const shade = clamp(1 - slope * 0.55, 0.55, 1.08);
  const m = c.match(/\d+/g).map(Number);
  return `rgb(${Math.round(m[0] * shade)},${Math.round(m[1] * shade)},${Math.round(m[2] * shade)})`;
}

function drawTerrain(S, cam, t) {
  const storm = S.mission?.weather === 'storm' && S.phase !== 'title';
  const step = 190, extent = 4200;
  const cx = Math.round(cam.pos.x / step) * step;
  const cz = Math.round(cam.pos.z / step) * step;
  const quads = [];
  for (let gx = -extent; gx < extent; gx += step) {
    for (let gz = -extent; gz < extent; gz += step) {
      const x = cx + gx, z = cz + gz;
      const dist = Math.hypot(x - cam.pos.x, z - cam.pos.z);
      if (dist > extent) continue;
      const h00 = terrainHeight(x, z), h10 = terrainHeight(x + step, z);
      const h11 = terrainHeight(x + step, z + step), h01 = terrainHeight(x, z + step);
      quads.push({ x, z, dist, hs: [h00, h10, h11, h01] });
    }
  }
  quads.sort((a, b) => b.dist - a.dist);
  for (const q of quads) {
    const [h00, h10, h11, h01] = q.hs;
    const avg = (h00 + h10 + h11 + h01) / 4;
    const slope = clamp((Math.max(...q.hs) - Math.min(...q.hs)) / step, 0, 1);
    const y = (h) => Math.max(h, 0);
    const pts = [
      cam.project(q.x, y(h00), q.z),
      cam.project(q.x + step, y(h10), q.z),
      cam.project(q.x + step, y(h11), q.z + step),
      cam.project(q.x, y(h01), q.z + step),
    ];
    if (pts.some((p) => !p)) continue;
    // Distance haze melts the far islands into the sunset.
    const haze = clamp((q.dist - 2400) / 2600, 0, 0.62);
    poly(pts, terrainColor(avg, slope, storm, t, q.x, q.z));
    if (haze > 0.02) poly(pts, storm ? `rgba(110,125,130,${haze})` : `rgba(247,196,137,${haze * 0.8})`);
  }
}

// --- runway, landmarks, scatter ---------------------------------------------
function drawRunway(cam, t) {
  const hw = RUNWAY.width / 2, hl = RUNWAY.length / 2, y = RUNWAY.elev + 0.6;
  const corners = [
    cam.project(-hw, y, -hl), cam.project(hw, y, -hl),
    cam.project(hw, y, hl), cam.project(-hw, y, hl),
  ];
  poly(corners, '#33383e');
  // Threshold bars, centreline dashes and the big 36.
  for (let i = 0; i < 6; i++) {
    const x = -hw + 7 + i * (RUNWAY.width - 14) / 5;
    poly([cam.project(x - 2.4, y + 0.2, -hl + 8), cam.project(x + 2.4, y + 0.2, -hl + 8),
      cam.project(x + 2.4, y + 0.2, -hl + 58), cam.project(x - 2.4, y + 0.2, -hl + 58)], '#e9e4d8');
  }
  for (let z = -hl + 110; z < hl - 60; z += 90) {
    poly([cam.project(-1.6, y + 0.2, z), cam.project(1.6, y + 0.2, z),
      cam.project(1.6, y + 0.2, z + 42), cam.project(-1.6, y + 0.2, z + 42)], '#f2ead6');
  }
  const num = cam.project(0, y + 0.3, -hl + 120);
  if (num && num.s > 0.25) {
    ctx.save();
    ctx.translate(num.x, num.y);
    ctx.scale(num.s * 0.55, num.s * 0.55);
    ctx.fillStyle = '#f2ead6'; ctx.font = 'bold 64px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('36', 0, 22);
    ctx.restore();
  }
  // Edge lights and PAPI glidepath lights, lit for the golden hour.
  for (let z = -hl; z <= hl; z += 82) {
    for (const side of [-1, 1]) {
      const p = cam.project(side * (hw + 5), y + 1.6, z);
      if (!p) continue;
      ctx.fillStyle = '#ffd98a';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 1.5, 1.2, 4.5), 0, 7); ctx.fill();
    }
  }
  for (let i = 0; i < 4; i++) {
    const p = cam.project(-hw - 16 - i * 7, y + 1.8, -hl + 190);
    if (!p) continue;
    ctx.fillStyle = i < 2 ? '#ff5a4a' : '#fff6e0';
    ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 1.8, 1.6, 5.5), 0, 7); ctx.fill();
  }
  void t;
}

function drawBox(cam, x, z, w, d, h, wall, roof) {
  const base = terrainHeight(x, z);
  const c = [
    [x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2],
  ];
  const top = c.map(([px, pz]) => cam.project(px, base + h, pz));
  const bot = c.map(([px, pz]) => cam.project(px, base, pz));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    poly([bot[i], bot[j], top[j], top[i]], i % 2 ? wall : mix([0, 0, 0], [255, 255, 255], 0) === wall ? wall : wall);
  }
  poly(top, roof);
}

function drawLandmarks(S, cam, t) {
  const items = [...LANDMARKS].sort((a, b) =>
    Math.hypot(b.x - cam.pos.x, b.z - cam.pos.z) - Math.hypot(a.x - cam.pos.x, a.z - cam.pos.z));
  for (const lm of items) {
    const dist = Math.hypot(lm.x - cam.pos.x, lm.z - cam.pos.z);
    if (dist > 5200) continue;
    const base = terrainHeight(lm.x, lm.z);
    if (lm.kind === 'lighthouse') {
      for (let i = 0; i < 5; i++) {
        const y0 = base + i * 13, w = 9 - i * 0.9;
        const a = cam.project(lm.x - w, y0, lm.z), b = cam.project(lm.x + w, y0, lm.z);
        const c = cam.project(lm.x + w - 0.9, y0 + 13, lm.z), d = cam.project(lm.x - w + 0.9, y0 + 13, lm.z);
        poly([a, b, c, d], i % 2 ? '#c8433a' : '#f4ead8');
      }
      const lamp = cam.project(lm.x, base + 70, lm.z);
      if (lamp) {
        const beam = 0.5 + 0.5 * Math.sin(t * 1.4);
        const glow = ctx.createRadialGradient(lamp.x, lamp.y, 2, lamp.x, lamp.y, 90 * beam + 30);
        glow.addColorStop(0, 'rgba(255,240,180,0.9)'); glow.addColorStop(1, 'rgba(255,240,180,0)');
        ctx.fillStyle = glow; ctx.fillRect(lamp.x - 130, lamp.y - 130, 260, 260);
      }
    } else if (lm.kind === 'tower') {
      drawBox(cam, lm.x, lm.z, 26, 26, 62, '#d8cfc0', '#5a6a72');
      drawBox(cam, lm.x, lm.z, 36, 36, 74, '#9fd4dc', '#33424a');
    } else if (lm.kind === 'hangar') {
      drawBox(cam, lm.x, lm.z, 74, 96, 26, '#7d8a8e', '#b85c3e');
    } else if (lm.kind === 'crane') {
      const top = cam.project(lm.x, base + 78, lm.z);
      const foot = cam.project(lm.x, base, lm.z);
      const jib = cam.project(lm.x + 85, base + 74, lm.z);
      if (top && foot && jib) {
        ctx.strokeStyle = '#e07840'; ctx.lineWidth = clamp(top.s * 3, 1.5, 6);
        ctx.beginPath(); ctx.moveTo(foot.x, foot.y); ctx.lineTo(top.x, top.y); ctx.lineTo(jib.x, jib.y); ctx.stroke();
      }
    } else if (lm.kind === 'village') {
      for (let i = 0; i < 14; i++) {
        const hx = lm.x + (cellHash(i, lm.x) - 0.5) * 340;
        const hz = lm.z + (cellHash(lm.z, i) - 0.5) * 340;
        if (terrainHeight(hx, hz) < 4) continue;
        drawBox(cam, hx, hz, 20, 24, 13 + cellHash(i, 5) * 10, '#e6d9c2', i % 3 ? '#a8502f' : '#6a7d84');
      }
    }
  }
  // Trees and boats from the hashed scatter grid near the camera.
  const cell = 150, range = 16;
  const ccx = Math.round(cam.pos.x / cell), ccz = Math.round(cam.pos.z / cell);
  const scatter = [];
  for (let ix = ccx - range; ix <= ccx + range; ix++) {
    for (let iz = ccz - range; iz <= ccz + range; iz++) {
      const h1 = cellHash(ix, iz);
      if (h1 < 0.45) continue;
      const x = ix * cell + cellHash(ix, iz + 40) * cell;
      const z = iz * cell + cellHash(ix + 40, iz) * cell;
      const gh = terrainHeight(x, z);
      scatter.push({ x, z, gh, h1, dist: Math.hypot(x - cam.pos.x, z - cam.pos.z) });
    }
  }
  scatter.sort((a, b) => b.dist - a.dist);
  for (const s of scatter) {
    if (s.gh > 6 && s.gh < 300 && !onRunway(s.x, s.z, 130)) {
      const top = cam.project(s.x, s.gh + 17 + s.h1 * 13, s.z);
      const left = cam.project(s.x - 8, s.gh, s.z);
      const right = cam.project(s.x + 8, s.gh, s.z);
      poly([left, right, top], s.h1 > 0.8 ? '#2f6b3a' : '#3d7d43');
    } else if (s.gh < -4 && s.h1 > 0.93) { // a boat with a white sail
      const hull = cam.project(s.x, 2, s.z), bow = cam.project(s.x + 16, 2, s.z);
      const mast = cam.project(s.x + 4, 30, s.z);
      poly([hull, bow, mast], '#f6f0e2');
    }
  }
  void S;
}

// --- rings and beacons -------------------------------------------------------
function drawRing(cam, ring, state, t) {
  // The ring faces along the course: its plane is set by the direction
  // from the previous point, stored when the mission starts (ring.face).
  const face = ring.face ?? 0;
  const right = { x: Math.cos(face), z: -Math.sin(face) };
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const px = ring.x + right.x * Math.cos(a) * ring.r;
    const pz = ring.z + right.z * Math.cos(a) * ring.r;
    const py = ring.y + Math.sin(a) * ring.r;
    pts.push(cam.project(px, py, pz));
  }
  if (pts.some((p) => !p)) return;
  const pulse = state === 'next' ? 0.75 + 0.25 * Math.sin(t * 5) : 1;
  ctx.lineCap = 'round';
  const passes = state === 'next'
    ? [[15, `rgba(255,170,40,${0.35 * pulse})`], [8, '#ffb02e'], [3.5, '#fff0c0']]
    : state === 'done' ? [[6, 'rgba(120,220,150,0.55)']] : [[6, 'rgba(255,220,160,0.5)']];
  for (const [width, style] of passes) {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.strokeStyle = style;
    ctx.lineWidth = clamp(width * (pts[0].s * 0.55), 1.2, width);
    ctx.stroke();
  }
  if (state === 'next') {
    const c = cam.project(ring.x, ring.y + ring.r + 26, ring.z);
    if (c) {
      ctx.fillStyle = '#ffd98a';
      ctx.beginPath();
      ctx.moveTo(c.x, c.y + 14); ctx.lineTo(c.x - 10, c.y - 6); ctx.lineTo(c.x + 10, c.y - 6);
      ctx.closePath(); ctx.fill();
    }
  }
}

function drawBeacons(S, cam, t) {
  BEACONS.forEach((b, i) => {
    const legIdx = S.mission?.legs.findIndex((l) => l.kind === 'beacon' && l.name === b.name);
    const state = legIdx === -1 ? 'idle' : legIdx < S.legIdx ? 'done' : legIdx === S.legIdx ? 'next' : 'later';
    if (state === 'done') return;
    const base = Math.max(terrainHeight(b.x, b.z), 0);
    const foot = cam.project(b.x, base, b.z);
    const top = cam.project(b.x, b.y + 190, b.z);
    if (!foot || !top) return;
    const grad = ctx.createLinearGradient(foot.x, foot.y, top.x, top.y);
    const col = state === 'next' ? '255,90,70' : '255,180,90';
    grad.addColorStop(0, `rgba(${col},0.85)`);
    grad.addColorStop(1, `rgba(${col},0)`);
    ctx.strokeStyle = grad;
    ctx.lineWidth = clamp(foot.s * 7, 2, 13) * (0.8 + 0.3 * Math.sin(t * 6 + i));
    ctx.beginPath(); ctx.moveTo(foot.x, foot.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    // The stranded boat / keeper's cottage at the foot of the beam.
    const hull = cam.project(b.x - 17, base + 3, b.z);
    const bow = cam.project(b.x + 19, base + 5, b.z);
    const cabin = cam.project(b.x, base + 15, b.z);
    poly([hull, bow, cabin], '#e8e2d4');
    if (state === 'next') {
      ctx.fillStyle = '#ffd9d0'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('▼ RESCUE', top.x, top.y - 8);
    }
  });
}

// --- the Skylark herself ------------------------------------------------------
function drawAircraft(S, t) {
  // Drawn in screen space at the chase position: a low-wing tourer seen
  // from behind-above, banking with the roll, prop blurred, nav lights
  // blinking, gear and flaps where the pilot left them.
  const cx = W / 2, cy = H * 0.585 + Math.sin(t * 2.1) * 3;
  const scale = Math.min(W, H) / 760;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-S.roll * 0.82);
  ctx.scale(scale, scale);
  const bank = Math.sin(S.roll);
  const wingSpan = 330 - Math.abs(bank) * 46;
  // Soft shadow-side wing, then sun-side wing (sun is to port/west).
  const wing = (side, light) => {
    ctx.beginPath();
    ctx.moveTo(side * 16, 6);
    ctx.lineTo(side * wingSpan, -26 - bank * side * 30);
    ctx.lineTo(side * (wingSpan - 8), -8 - bank * side * 30);
    ctx.lineTo(side * 20, 30);
    ctx.closePath();
    ctx.fillStyle = light ? '#f2e7d3' : '#cdbfa6';
    ctx.fill();
    ctx.beginPath(); // coral tip + stripe
    ctx.moveTo(side * (wingSpan - 62), -21 - bank * side * 26);
    ctx.lineTo(side * wingSpan, -26 - bank * side * 30);
    ctx.lineTo(side * (wingSpan - 8), -8 - bank * side * 30);
    ctx.lineTo(side * (wingSpan - 56), -2 - bank * side * 26);
    ctx.closePath();
    ctx.fillStyle = '#e85d3d'; ctx.fill();
    if (S.flaps > 0) { // flap panels droop behind the trailing edge
      ctx.fillStyle = '#b8a888';
      ctx.fillRect(side > 0 ? 42 : -150, 24, 108, 7 + S.flaps * 4);
    }
  };
  wing(-1, true); wing(1, false);
  // Tailplane and fin.
  ctx.beginPath();
  ctx.moveTo(-92, 74); ctx.lineTo(92, 74); ctx.lineTo(70, 92); ctx.lineTo(-70, 92);
  ctx.closePath(); ctx.fillStyle = '#e2d4ba'; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-7, 88); ctx.lineTo(0, 22); ctx.lineTo(10, 88);
  ctx.closePath(); ctx.fillStyle = '#e85d3d'; ctx.fill();
  ctx.fillStyle = '#fff3d8'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('SKY', 1, 72);
  // Fuselage: a tapered body from tail (near) to nose (far, up-screen).
  const body = ctx.createLinearGradient(-34, 0, 34, 0);
  body.addColorStop(0, '#f7ecd6'); body.addColorStop(0.55, '#e8d9bc'); body.addColorStop(1, '#bfae90');
  ctx.beginPath();
  ctx.moveTo(0, -118);
  ctx.bezierCurveTo(27, -104, 35, -46, 30, 18);
  ctx.bezierCurveTo(26, 66, 14, 96, 0, 100);
  ctx.bezierCurveTo(-14, 96, -26, 66, -30, 18);
  ctx.bezierCurveTo(-35, -46, -27, -104, 0, -118);
  ctx.closePath(); ctx.fillStyle = body; ctx.fill();
  ctx.strokeStyle = 'rgba(90,70,50,0.35)'; ctx.lineWidth = 1.6; ctx.stroke();
  // Coral cheatline down the spine.
  ctx.beginPath(); ctx.moveTo(0, -112); ctx.lineTo(6, 96); ctx.lineTo(-6, 96); ctx.closePath();
  ctx.fillStyle = 'rgba(232,93,61,0.85)'; ctx.fill();
  // Canopy glass with a sunset glint.
  const glass = ctx.createLinearGradient(-20, -84, 20, -20);
  glass.addColorStop(0, '#bfe6ef'); glass.addColorStop(0.5, '#3d7d96'); glass.addColorStop(1, '#1d4256');
  ctx.beginPath();
  ctx.moveTo(0, -92);
  ctx.bezierCurveTo(19, -84, 22, -44, 15, -16);
  ctx.bezierCurveTo(8, -4, -8, -4, -15, -16);
  ctx.bezierCurveTo(-22, -44, -19, -84, 0, -92);
  ctx.closePath(); ctx.fillStyle = glass; ctx.fill();
  ctx.fillStyle = 'rgba(255,220,170,0.75)';
  ctx.beginPath(); ctx.ellipse(-7, -66, 5, 17, 0.25, 0, 7); ctx.fill();
  // Propeller blur disc at the nose.
  ctx.save();
  ctx.translate(0, -120);
  ctx.scale(1, 0.32);
  const prop = ctx.createRadialGradient(0, 0, 6, 0, 0, 86);
  prop.addColorStop(0, 'rgba(40,36,32,0.1)');
  prop.addColorStop(0.8, `rgba(40,36,32,${0.1 + S.throttle * 0.16})`);
  prop.addColorStop(1, 'rgba(40,36,32,0)');
  ctx.fillStyle = prop;
  ctx.beginPath(); ctx.arc(0, 0, 86, 0, 7); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#8a4a30';
  ctx.beginPath(); ctx.ellipse(0, -118, 9, 7, 0, 0, 7); ctx.fill();
  // Landing gear: legs and wheels when down.
  if (S.gear) {
    ctx.strokeStyle = '#4a4238'; ctx.lineWidth = 5;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 30, 22); ctx.lineTo(side * 44, 58); ctx.stroke();
      ctx.fillStyle = '#26221e';
      ctx.beginPath(); ctx.ellipse(side * 45, 64, 10, 14, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#cfc4ae';
      ctx.beginPath(); ctx.arc(side * 45, 64, 4.5, 0, 7); ctx.fill();
    }
    ctx.beginPath(); ctx.moveTo(0, -66); ctx.lineTo(0, -38); ctx.stroke();
    ctx.fillStyle = '#26221e';
    ctx.beginPath(); ctx.ellipse(0, -32, 7, 10, 0, 0, 7); ctx.fill();
  }
  // Nav lights: port red, starboard green, tail strobe.
  const blink = Math.sin(t * 6) > 0.55;
  ctx.fillStyle = '#ff4a3a';
  ctx.beginPath(); ctx.arc(-wingSpan + 4, -18 + bank * 30, 5, 0, 7); ctx.fill();
  ctx.fillStyle = '#3aff7a';
  ctx.beginPath(); ctx.arc(wingSpan - 4, -18 - bank * 30, 5, 0, 7); ctx.fill();
  if (blink) {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(0, 98, 5, 0, 7); ctx.fill();
  }
  ctx.restore();
}

function drawParticles(S, cam) {
  for (const p of S.particles) {
    const s = cam.project(p.x, p.y, p.z);
    if (!s) continue;
    ctx.fillStyle = `rgba(255,240,220,${0.16 * p.life})`;
    ctx.beginPath(); ctx.arc(s.x, s.y, clamp(p.size * s.s, 1, 26), 0, 7); ctx.fill();
  }
}

function drawRain(S, t) {
  if (S.mission?.weather !== 'storm' || S.phase === 'title') return;
  ctx.strokeStyle = 'rgba(210,228,238,0.4)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i < 170; i++) {
    const x = ((cellHash(i, 31) * W + t * 260) % W);
    const y = ((cellHash(i, 32) * H + t * 950) % H);
    ctx.moveTo(x, y); ctx.lineTo(x - 7, y + 24);
  }
  ctx.stroke();
  // A vignette of cloud gloom at the edges.
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.36, W / 2, H / 2, H * 0.95);
  v.addColorStop(0, 'rgba(20,32,40,0)'); v.addColorStop(1, 'rgba(20,32,40,0.42)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

// --- cockpit ------------------------------------------------------------------
export function drawCockpit(S, t) {
  const dashY = H * 0.7;
  // Windshield pillars and glareshield.
  ctx.fillStyle = '#20262b';
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, H * 0.34); ctx.lineTo(W * 0.13, dashY); ctx.lineTo(W * 0.16, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, H); ctx.lineTo(W, H * 0.34); ctx.lineTo(W * 0.87, dashY); ctx.lineTo(W * 0.84, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(W * 0.1, dashY - 14);
  ctx.quadraticCurveTo(W / 2, dashY - 52, W * 0.9, dashY - 14);
  ctx.lineTo(W, H); ctx.closePath();
  const dashGrad = ctx.createLinearGradient(0, dashY, 0, H);
  dashGrad.addColorStop(0, '#39424a'); dashGrad.addColorStop(1, '#171c20');
  ctx.fillStyle = dashGrad; ctx.fill();
  // The nose cowl ahead, coral with a cream stripe.
  ctx.beginPath();
  ctx.moveTo(W * 0.4, dashY - 26);
  ctx.quadraticCurveTo(W / 2, dashY - 108, W * 0.6, dashY - 26);
  ctx.quadraticCurveTo(W / 2, dashY - 2, W * 0.4, dashY - 26);
  ctx.closePath(); ctx.fillStyle = '#d85436'; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W * 0.487, dashY - 30);
  ctx.quadraticCurveTo(W / 2, dashY - 104, W * 0.513, dashY - 30);
  ctx.closePath(); ctx.fillStyle = '#f2e7d3'; ctx.fill();

  const gauge = (x, y, r, label, frac, text, redFrom = null) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = '#10151a'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#8a97a2'; ctx.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      ctx.strokeStyle = redFrom !== null && i / 10 >= redFrom ? '#ff6a55' : '#d8e2e8';
      ctx.lineWidth = i % 5 === 0 ? 3 : 1.6;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (r - 9), y + Math.sin(a) * (r - 9));
      ctx.lineTo(x + Math.cos(a) * (r - 3), y + Math.sin(a) * (r - 3));
      ctx.stroke();
    }
    const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = '#ffb02e'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(na) * (r - 13), y + Math.sin(na) * (r - 13)); ctx.stroke();
    ctx.fillStyle = '#f2ead6'; ctx.font = `bold ${Math.round(r * 0.34)}px system-ui`;
    ctx.textAlign = 'center'; ctx.fillText(text, x, y + r * 0.52);
    ctx.fillStyle = '#9fb2bd'; ctx.font = `bold ${Math.round(r * 0.24)}px system-ui`;
    ctx.fillText(label, x, y - r * 0.42);
  };

  const gy = H * 0.845, gr = Math.min(W, H) * 0.082;
  gauge(W * 0.3, gy, gr, 'AIRSPEED KT', S.speed / 280, String(Math.round(S.speed)), 0.9);
  gauge(W * 0.7, gy, gr, 'ALTITUDE M', (S.y % 1000) / 1000, String(Math.round(S.y)));
  gauge(W * 0.155, gy, gr * 0.82, 'FUEL', S.fuel / 100, `${Math.round(S.fuel)}%`, null);
  gauge(W * 0.845, gy, gr * 0.82, 'RPM', 0.18 + S.throttle * 0.78, `${Math.round(600 + S.throttle * 1900)}`, 0.92);

  // Artificial horizon in the centre: sky, ground, pitch ladder, wings.
  const hx = W / 2, hy = gy, hr = gr * 1.12;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7); ctx.clip();
  ctx.translate(hx, hy); ctx.rotate(-S.roll);
  const pitchPx = S.pitch * hr * 1.5;
  ctx.fillStyle = '#4a90c2'; ctx.fillRect(-hr * 1.6, -hr * 1.6 + pitchPx, hr * 3.2, hr * 1.6);
  ctx.fillStyle = '#8a6a44'; ctx.fillRect(-hr * 1.6, pitchPx, hr * 3.2, hr * 1.6);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-hr * 1.6, pitchPx); ctx.lineTo(hr * 1.6, pitchPx); ctx.stroke();
  for (const off of [-30, -15, 15, 30]) {
    ctx.beginPath();
    ctx.moveTo(-hr * 0.32, pitchPx + off * hr / 46);
    ctx.lineTo(hr * 0.32, pitchPx + off * hr / 46);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7);
  ctx.lineWidth = 3; ctx.strokeStyle = '#8a97a2'; ctx.stroke();
  ctx.strokeStyle = '#ffb02e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hx - hr * 0.62, hy); ctx.lineTo(hx - hr * 0.18, hy); ctx.lineTo(hx - hr * 0.18, hy + 9);
  ctx.moveTo(hx + hr * 0.62, hy); ctx.lineTo(hx + hr * 0.18, hy); ctx.lineTo(hx + hr * 0.18, hy + 9);
  ctx.stroke();
  ctx.fillStyle = '#ffb02e';
  ctx.beginPath(); ctx.arc(hx, hy, 4.5, 0, 7); ctx.fill();

  // Gear / flap / autopilot annunciators, lit.
  const lamp = (x, label, on, col) => {
    ctx.fillStyle = on ? col : '#2a3238';
    ctx.beginPath(); ctx.roundRect(x - 44, H * 0.705, 88, 26, 6); ctx.fill();
    ctx.fillStyle = on ? '#14202a' : '#77858f';
    ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(label, x, H * 0.705 + 18);
  };
  lamp(W * 0.36, S.gear ? 'GEAR ▼' : 'GEAR ▲', S.gear, '#7be495');
  lamp(W * 0.5, `FLAP ${S.flaps}`, S.flaps > 0, '#ffd98a');
  lamp(W * 0.64, 'AUTOPILOT', S.autopilot, '#8ad4ff');

  // The yoke, tilting with roll and pulling with pitch.
  ctx.save();
  ctx.translate(W / 2, H * 1.02);
  ctx.rotate(-S.roll * 0.55);
  ctx.strokeStyle = '#11161a'; ctx.lineWidth = 17; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-118, -34 + S.pitch * 46);
  ctx.quadraticCurveTo(0, -74 + S.pitch * 60, 118, -34 + S.pitch * 46);
  ctx.stroke();
  ctx.lineWidth = 13;
  ctx.beginPath(); ctx.moveTo(0, -52 + S.pitch * 54); ctx.lineTo(0, 30); ctx.stroke();
  ctx.restore();
  void t;
}

// --- scene entry point ----------------------------------------------------------
export function drawScene(S, t) {
  const cam = makeCamera(S, t);
  drawSky(S, cam, t);
  drawTerrain(S, cam, t);
  drawRunway(cam, t);
  drawLandmarks(S, cam, t);
  if (S.phase !== 'title') {
    if (S.mission.id === 'rings') {
      RINGS.forEach((ring, i) => {
        const state = i < S.legIdx ? 'done' : i === S.legIdx ? 'next' : 'later';
        drawRing(cam, ring, state, t);
      });
    }
    if (S.mission.id === 'storm') drawBeacons(S, cam, t);
    drawParticles(S, cam);
    if (S.camera === 'cockpit' && S.phase !== 'debrief') drawCockpit(S, t);
    else if (S.phase !== 'crash') drawAircraft(S, t);
  }
  drawRain(S, t);
  return cam;
}

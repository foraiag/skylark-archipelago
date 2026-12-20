// world.js — the archipelago: deterministic island terrain, the home runway,
// ring gates, rescue beacons and scattered landmarks. Pure data + maths,
// no rendering, so physics and the renderer share one ground truth.

export const RUNWAY = { x: 0, z: 0, length: 980, width: 64, heading: 0, elev: 8 };

// Island peaks: [x, z, radius, height]. The home island holds the runway;
// the ring circuit weaves between the others.
const ISLANDS = [
  [0, -300, 2700, 230],
  [-3100, 1900, 1650, 460],
  [3300, 2700, 1850, 380],
  [500, 5600, 2200, 540],
  [-2600, -3400, 1500, 300],
  [3600, -2600, 1600, 330],
  [-600, -6200, 1900, 260],
];

function ridgeNoise(x, z) {
  // Layered sines make ridges and valleys without any asset or RNG state.
  return (
    Math.sin(x * 0.0016 + z * 0.0009) * 0.45 +
    Math.sin(x * 0.0042 - z * 0.0031 + 1.7) * 0.3 +
    Math.sin((x + z) * 0.009 + 4.1) * 0.16 +
    Math.sin(x * 0.021) * Math.sin(z * 0.019) * 0.09
  );
}

export function terrainHeight(x, z) {
  let h = -26; // seabed
  for (const [ix, iz, r, peak] of ISLANDS) {
    const d = Math.hypot(x - ix, z - iz) / r;
    if (d < 1.35) {
      const dome = Math.max(0, 1 - d * d);
      const rough = 1 + ridgeNoise(x, z) * 0.55 * Math.min(1, dome * 2);
      h = Math.max(h, -18 + peak * dome * dome * rough);
    }
  }
  // Flatten the airfield plateau around the runway so landings are fair.
  const ax = Math.abs(x - RUNWAY.x), az = Math.abs(z - RUNWAY.z);
  const flatX = 260, flatZ = RUNWAY.length / 2 + 260;
  if (ax < flatX + 700 && az < flatZ + 700) {
    const tx = Math.max(0, (ax - flatX) / 700);
    const tz = Math.max(0, (az - flatZ) / 700);
    const t = Math.min(1, Math.hypot(tx, tz));
    const blend = t * t * (3 - 2 * t);
    h = RUNWAY.elev * (1 - blend) + h * blend;
  }
  // The southern approach corridor: low beach and water under final,
  // so a 3-degree glidepath to runway 36 clears the ground honestly.
  if (z < -300 && z > -4200 && Math.abs(x) < 900) {
    const tx = Math.max(0, (Math.abs(x) - 380) / 520);
    const tz = Math.max(0, (-z - 3400) / 800);
    const t = Math.min(1, Math.hypot(tx, tz));
    const blend = t * t * (3 - 2 * t);
    h = Math.min(h, 10) * (1 - blend) + h * blend;
  }
  return h;
}

export function onRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + margin &&
    Math.abs(z - RUNWAY.z) <= RUNWAY.length / 2 + margin;
}

// The eight ring gates of the circuit, in order. Each ring faces the
// previous one, so the course reads as a slalom over the water and peaks.
export const RINGS = [
  { x: 0, y: 300, z: 1500, r: 85 },
  { x: -1500, y: 380, z: 2600, r: 85 },
  { x: -2900, y: 520, z: 1500, r: 90 },
  { x: -2100, y: 430, z: -600, r: 85 },
  { x: -500, y: 340, z: -2100, r: 85 },
  { x: 1400, y: 400, z: -2400, r: 85 },
  { x: 3000, y: 500, z: -900, r: 90 },
  { x: 2100, y: 380, z: 900, r: 85 },
];

// Rescue beacons for the storm sortie: stranded boats and a lighthouse
// keeper, each wanting a low pass. y is the fly-through altitude band centre.
export const BEACONS = [
  { x: -1500, y: 135, z: -3600, name: 'Fishing boat Kestrel' },
  { x: 2400, y: 125, z: -3200, name: 'Yacht Aurelia' },
  { x: 2000, y: 155, z: 3600, name: 'Lighthouse keeper' },
];

// Landmarks the renderer plants: harbour cranes, a lighthouse, villages.
// Heights sit on terrainHeight at draw time.
export const LANDMARKS = [
  { kind: 'lighthouse', x: 2000, z: 3600 },
  { kind: 'tower', x: 190, z: -420 },
  { kind: 'hangar', x: -190, z: 180 },
  { kind: 'hangar', x: -190, z: -60 },
  { kind: 'hangar', x: 200, z: 320 },
  { kind: 'village', x: 850, z: -900 },
  { kind: 'village', x: -1150, z: 700 },
  { kind: 'village', x: 2400, z: 1900 },
  { kind: 'crane', x: 620, z: -1750 },
  { kind: 'crane', x: 760, z: -1620 },
];

// Deterministic scatter (trees, rocks, boats) from a hashed grid cell, so
// the world is identical every flight and needs no stored asset list.
export function cellHash(ix, iz) {
  let n = (ix * 374761393 + iz * 668265263) | 0;
  n = (n ^ (n >> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
export const headingDeg = (h) => ((h * 180 / Math.PI) % 360 + 360) % 360;
export const compassName = (deg) =>
  ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

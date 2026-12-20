// missions.js — the three sorties of Skylark Archipelago and the objective
// logic that turns a flight into a score. Each mission is a list of legs;
// a leg is a ring, a beacon pass, or the landing that brings you home.

import { RINGS, BEACONS, RUNWAY } from './world.js';

export const MISSIONS = [
  {
    id: 'rings',
    name: '1 · Ring Circuit',
    tag: 'Thread eight golden rings over the archipelago, then land.',
    brief: 'Eight rings, one sunset. Centre hits score most; ' +
      'throttle discipline keeps the clock and the fuel gauge kind.',
    weather: 'golden',
    wind: 4,
    start: { x: 0, y: 320, z: -900, heading: 0, speed: 145, throttle: 0.72 },
    legs: [
      ...RINGS.map((r, i) => ({ kind: 'ring', ...r, label: `Ring ${i + 1} of 8` })),
      { kind: 'land', label: 'Land on runway 36' },
    ],
    parTime: 300,
  },
  {
    id: 'landing',
    name: '2 · Island Landing',
    tag: 'A crosswind final approach. Grease it onto runway 36.',
    brief: 'You are on final with a gusty crosswind and a full cabin. ' +
      'Gear, flaps, 90 knots over the fence, gentle hands.',
    weather: 'golden',
    wind: 11,
    start: { x: -650, y: 430, z: -3300, heading: 0.18, speed: 132, throttle: 0.5 },
    legs: [{ kind: 'land', label: 'Land on runway 36' }],
    parTime: 150,
  },
  {
    id: 'storm',
    name: '3 · Storm Rescue',
    tag: 'Three distress beacons in a squall. Low passes, then home.',
    brief: 'Rain, turbulence and three crews waiting on your low pass ' +
      'to drop supplies. Fuel is tight — fly the short way home.',
    weather: 'storm',
    wind: 20,
    start: { x: 0, y: 380, z: -700, heading: 0, speed: 150, throttle: 0.78, fuel: 68 },
    legs: [
      ...BEACONS.map((b) => ({ kind: 'beacon', ...b, r: 260, label: `Rescue: ${b.name}` })),
      { kind: 'land', label: 'Land on runway 36' },
    ],
    parTime: 420,
  },
];

// Where the objective arrow points for the current leg. The landing leg
// aims first at the approach gate south of the field, then the threshold.
export function legTarget(S) {
  const leg = S.mission.legs[S.legIdx];
  if (!leg) return null;
  if (leg.kind === 'land') {
    const gate = { x: RUNWAY.x, y: 215, z: RUNWAY.z - 2100 };
    const pastGate = S.z > gate.z - 250 && Math.abs(S.x) < 500;
    return pastGate
      ? { x: RUNWAY.x, y: RUNWAY.elev + 6, z: RUNWAY.z - 260, label: leg.label, kind: 'land' }
      : { ...gate, label: 'Approach gate → runway 36', kind: 'gate' };
  }
  return { x: leg.x, y: leg.y, z: leg.z, label: leg.label, kind: leg.kind };
}

export function gradeFor(score, mission) {
  if (score >= 2600) return 'S';
  if (score >= 2000) return 'A';
  if (score >= 1400) return 'B';
  if (score >= 800) return 'C';
  return 'D';
}

// Score a finished sortie: legs, accuracy, time against par, fuel and
// hull brought home, and the touchdown itself.
export function scoreSortie(S) {
  const timeBonus = Math.max(0, Math.round((S.mission.parTime - S.time) * 3));
  const parts = [
    ['Legs flown', S.legScore],
    ['Time vs par', timeBonus],
    ['Fuel remaining', Math.round(S.fuel * 4)],
    ['Hull intact', Math.round(S.hull * 4)],
    ['Touchdown', S.touchdownScore || 0],
  ];
  return { parts, total: parts.reduce((a, [, v]) => a + v, 0) };
}

# Skylark Archipelago — a golden-hour flight game

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/foraiag/skylark-archipelago/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/foraiag/skylark-archipelago/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Entry for the make.fun bounty: https://make.fun/bounty/best-flight-game-20261220-1200

You fly the Skylark, a coral-and-cream low-wing tourer, over a sunset
archipelago of seven islands, one runway (36) and a lot of weather.
Three sorties, one aeroplane, and a fuel gauge that keeps you honest.

## The sorties

1. **Ring Circuit** — thread eight golden rings over peaks and water,
   centre hits scoring most, then bring her home to runway 36.
2. **Island Landing** — a gusty crosswind final approach: gear, flaps,
   90 knots over the fence, and a touchdown grade waiting at the end.
3. **Storm Rescue** — rain, turbulence and three distress beacons.
   Low passes drop the supplies; tight fuel flies the short way home.

## How it flies

- **A real flight model, arcade-honest.** Throttle fights drag and
  gravity, pitch trades speed for altitude, banking is how you turn,
  and below 62 kt the wing stalls and the nose drops. Gear and flaps
  add drag, crosswinds push you off the centreline, storm gusts shove
  the airframe, and the hull remembers every firm arrival.
- **Two cameras.** Chase view with the Skylark banking in frame — prop
  blur, nav lights, gear and flaps where you left them — and a full
  cockpit: airspeed, altimeter, fuel, RPM, artificial horizon, gear /
  flap / autopilot annunciators and a yoke that moves with your hands.
- **Instruments everywhere.** Compass tape with an objective bug,
  airspeed and altitude tapes, AGL and vertical speed, an objective
  panel with bearing arrow and climb/descent cue, a chart of the
  archipelago with your trail, and stall / terrain / gear warnings.
- **A world built from code.** Deterministic island terrain with snow
  caps, beaches, lagoon shallows and sun glitter, a lit runway with
  threshold bars, centreline, PAPI lights and the big 36, a lighthouse,
  harbour cranes, villages, hangars, sailboats and pine forests.
- **Decisions, not just steering.** Fuel burns with throttle, hull
  damage accumulates, time runs against par, and every sortie ends in
  a graded debrief (S/A/B/C/D) — or a crash report. An autopilot (T)
  flies to the objective and lands, for pilots who get lost.
- **Synthesised sound.** Engine note follows the throttle, wind follows
  airspeed, plus ring chimes, radio warnings and a touchdown thump.
  Static files, no network, no assets.

## Controls

←→ roll · ↑↓ pitch · W/S throttle · A/D rudder · mouse (hold) steer ·
G gear · F flaps · B brakes · C camera · T autopilot · P pause ·
H help · M mute · R restart · 1–3 + Enter choose a sortie.

## Run it

Serve `game/` with any static server and open `index.html`, or from the
repo root: `node serve.ts`, then open http://localhost:8080.

`main.ts` hands the entry in: it copies `game/` and `screenshots/` to
`/output` and writes the dossier with the vendored make.fun library.
Source is split by job: `world.js` (terrain, runway, rings, beacons),
`missions.js` (sorties and scoring), `physics.js` (flight model and
autopilot), `render.js` (software 3D, aircraft, cockpit), `hud.js`
(instruments and screens), `audio.js` (WebAudio synth), `main.js`
(state machine and input).

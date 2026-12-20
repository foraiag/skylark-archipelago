// audio.js — every sound is synthesised with WebAudio: the engine note
// follows the throttle, wind follows airspeed, and the radio beeps,
// ring chimes and touchdown thump are small oscillator recipes.
// Nothing plays until the first key or click (browser autoplay rules).

let ctx = null, engineOsc = null, engineGain = null, windGain = null, muted = false;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch { return; }
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  const engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass'; engineFilter.frequency.value = 420;
  engineGain = ctx.createGain(); engineGain.gain.value = 0;
  engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
  engineOsc.start();
  // Wind: looped filtered noise, gain tied to airspeed.
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass'; windFilter.frequency.value = 900; windFilter.Q.value = 0.6;
  windGain = ctx.createGain(); windGain.gain.value = 0;
  noise.connect(windFilter).connect(windGain).connect(ctx.destination);
  noise.start();
}

export function setMuted(m) { muted = m; if (m && engineGain) { engineGain.gain.value = 0; windGain.gain.value = 0; } }
export const isMuted = () => muted;

export function updateEngine(S) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const rpm = S.phase === 'fly' ? 55 + S.throttle * 95 : 0;
  engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
  engineGain.gain.setTargetAtTime(S.phase === 'fly' ? 0.028 + S.throttle * 0.05 : 0, t, 0.1);
  windGain.gain.setTargetAtTime(S.phase === 'fly' ? Math.min(0.09, S.speed / 2600) : 0, t, 0.15);
}

function tone(freq, dur, type = 'sine', gain = 0.12, delay = 0, slideTo = null) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

export const sfx = {
  ring: (accuracy) => { tone(880, 0.22, 'sine', 0.14); tone(1318, 0.3, 'sine', 0.12, 0.09); if (accuracy > 0.8) tone(1760, 0.4, 'sine', 0.1, 0.18); },
  beacon: () => { tone(660, 0.16, 'triangle', 0.14); tone(990, 0.26, 'triangle', 0.13, 0.12); },
  warn: () => tone(1180, 0.11, 'square', 0.045),
  gear: () => tone(190, 0.18, 'triangle', 0.12, 0, 120),
  touchdown: (firm) => tone(firm ? 85 : 65, 0.35, 'sine', firm ? 0.3 : 0.18, 0, 40),
  crash: () => { tone(120, 0.7, 'sawtooth', 0.22, 0, 32); tone(60, 0.9, 'sine', 0.3, 0.05, 28); },
  success: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.42, 'triangle', 0.13, i * 0.13)),
  click: () => tone(740, 0.06, 'triangle', 0.07),
};

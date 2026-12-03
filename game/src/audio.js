// audio.js — Dusk Velocity GP: procedural WebAudio only. No audio files.
// Engine hum follows speed, skid is filtered noise, chimes mark checkpoints.
export function createAudio() {
  let ctx = null, master = null, engineOsc = null, engineOsc2 = null;
  let engineGain = null, engineFilter = null, skidSrc = null, skidGain = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    // Engine: two detuned saws through a low-pass filter.
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 55;
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 27;
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    engineOsc.start();
    engineOsc2.start();
    // Skid: looped white noise through a band-pass.
    const len = ctx.sampleRate * 1;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    skidSrc = ctx.createBufferSource();
    skidSrc.buffer = buf;
    skidSrc.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 900;
    skidFilter.Q.value = 0.8;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSrc.connect(skidFilter);
    skidFilter.connect(skidGain);
    skidGain.connect(master);
    skidSrc.start();
  }

  function blip(freq, dur, vol, when = 0, type = 'sine') {
    if (!ctx || muted) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  return {
    unlock() { ensure(); if (ctx && ctx.state === 'suspended') ctx.resume(); started = true; },
    get ready() { return started && !!ctx; },
    setMuted(m) {
      muted = m;
      if (master) master.gain.value = m ? 0 : 0.5;
    },
    get muted() { return muted; },
    // speed01: 0..1 of top speed. skid01: 0..1 drift intensity.
    engine(speed01, throttle, skid01) {
      if (!ctx || !started) return;
      const t = ctx.currentTime;
      const f = 55 + speed01 * 165 + (throttle ? 14 : 0);
      engineOsc.frequency.setTargetAtTime(f, t, 0.06);
      engineOsc2.frequency.setTargetAtTime(f * 0.5, t, 0.06);
      engineFilter.frequency.setTargetAtTime(380 + speed01 * 1600, t, 0.08);
      engineGain.gain.setTargetAtTime(0.05 + speed01 * 0.10 + (throttle ? 0.02 : 0), t, 0.09);
      skidGain.gain.setTargetAtTime(skid01 * 0.16, t, 0.05);
    },
    chime() { blip(880, 0.18, 0.22); blip(1318, 0.24, 0.18, 0.07); },
    count(final) {
      if (final) { blip(1046, 0.5, 0.3); blip(1568, 0.5, 0.2, 0.02); }
      else blip(660, 0.16, 0.28);
    },
    fanfare() {
      [523, 659, 784, 1046].forEach((f, i) => blip(f, 0.35, 0.25, i * 0.12));
    },
    bump() { blip(140, 0.12, 0.3, 0, 'triangle'); },
  };
}

// ACE Senseless sounds: every sound is made here in the browser (Web Audio), no files. See SPEC.md section 4.
//
//   const snd = makeSounds({ deaf, occlusion(x, z) -> { gain, cutoff } , onRipple(at, label) });
//   await snd.start();               // needs a click first (browsers only start audio after one)
//   snd.play("door_open", [x, y, z], { range: 14, volume: 1 });
//   const stop = snd.loop("beam_hum", [x, y, z]);  ... stop();
//   snd.listener(x, z, yaw);         // every frame
//
// For the deaf player nothing is ever made or played: play()/loop() only call onRipple (a picture of the noise).
// Add a sound: SOUNDS.name = (ctx, out, opts) => stopFunction | null. `out` is already placed in the world.

const NOTE = { circle: 523.25, triangle: 587.33, square: 659.25, star: 783.99, moon: 880.0, wave: 1046.5,
  red: 523.25, yellow: 587.33, green: 659.25, blue: 783.99, white: 880.0, purple: 1046.5 };
export const TONE_OF = NOTE;

let noiseBuf = null;
function noise(ctx) {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  const len = ctx.sampleRate * 2;
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

function env(ctx, node, t, a, peak, hold, rel) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.setValueAtTime(Math.max(0.0002, peak), t + a + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  node.connect(g);
  return g;
}

function osc(ctx, type, freq, t, dur) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

function burst(ctx, t, dur, filterType, freq, q = 1) {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  s.start(t, Math.random() * 1.5);
  s.stop(t + dur + 0.05);
  const f = ctx.createBiquadFilter();
  f.type = filterType; f.frequency.value = freq; f.Q.value = q;
  s.connect(f);
  return f;
}

// A soft bell: two sines, the second an octave and a bit up, fast attack, long tail.
function bell(ctx, out, t, freq, vol = 0.5, len = 1.4) {
  env(ctx, osc(ctx, "sine", freq, t, len), t, 0.005, vol, 0.02, len).connect(out);
  env(ctx, osc(ctx, "sine", freq * 2.01, t, len * 0.6), t, 0.005, vol * 0.25, 0.01, len * 0.5).connect(out);
  env(ctx, osc(ctx, "triangle", freq * 3.0, t, 0.2), t, 0.002, vol * 0.08, 0, 0.15).connect(out);
}

export const SOUNDS = {
  step: (ctx, out, o) => {
    const t = ctx.currentTime;
    env(ctx, burst(ctx, t, 0.08, "bandpass", 900 + Math.random() * 300, 1.2), t, 0.004, 0.22 * (o.volume ?? 1), 0.01, 0.07).connect(out);
    env(ctx, osc(ctx, "sine", 90 + Math.random() * 20, t, 0.08), t, 0.003, 0.18 * (o.volume ?? 1), 0, 0.07).connect(out);
  },
  step_water: (ctx, out, o) => {
    const t = ctx.currentTime;
    env(ctx, burst(ctx, t, 0.25, "bandpass", 1400 + Math.random() * 600, 2), t, 0.01, 0.35 * (o.volume ?? 1), 0.03, 0.2).connect(out);
    const g = env(ctx, osc(ctx, "sine", 500, t, 0.15), t, 0.01, 0.08, 0, 0.12);
    g.connect(out);
  },
  step_grate: (ctx, out, o) => {
    const t = ctx.currentTime;
    env(ctx, osc(ctx, "square", 180 + Math.random() * 40, t, 0.1), t, 0.002, 0.05 * (o.volume ?? 1), 0, 0.08).connect(out);
    env(ctx, burst(ctx, t, 0.1, "highpass", 2500), t, 0.002, 0.2 * (o.volume ?? 1), 0, 0.09).connect(out);
  },
  clap: (ctx, out) => {
    const t = ctx.currentTime;
    for (const d of [0, 0.012, 0.022]) env(ctx, burst(ctx, t + d, 0.06, "bandpass", 1500, 0.8), t + d, 0.001, 0.7, 0, 0.06).connect(out);
    env(ctx, burst(ctx, t, 0.6, "bandpass", 1100, 0.6), t + 0.03, 0.02, 0.07, 0.05, 0.5).connect(out);   // the room's answer
  },
  bump: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, osc(ctx, "sine", 70, t, 0.18), t, 0.002, 0.5, 0, 0.16).connect(out);
    env(ctx, burst(ctx, t, 0.08, "lowpass", 500), t, 0.002, 0.4, 0, 0.07).connect(out);
  },
  door_open: (ctx, out) => {
    const t = ctx.currentTime;
    const f = burst(ctx, t, 1.3, "bandpass", 220, 3);
    env(ctx, f, t, 0.15, 0.45, 0.8, 0.3).connect(out);
    const o = osc(ctx, "sawtooth", 55, t, 1.3);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 260; o.connect(lp);
    env(ctx, lp, t, 0.1, 0.12, 0.9, 0.3).connect(out);
    env(ctx, osc(ctx, "sine", 60, t + 1.2, 0.3), t + 1.2, 0.005, 0.5, 0, 0.25).connect(out);    // thunk
  },
  door_close: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, burst(ctx, t, 0.6, "bandpass", 300, 2), t, 0.05, 0.3, 0.3, 0.2).connect(out);
    env(ctx, osc(ctx, "sine", 48, t + 0.5, 0.4), t + 0.5, 0.004, 0.8, 0, 0.35).connect(out);
    env(ctx, burst(ctx, t + 0.5, 0.2, "lowpass", 700), t + 0.5, 0.002, 0.5, 0, 0.18).connect(out);
  },
  plate_on: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, osc(ctx, "sine", 140, t, 0.12), t, 0.002, 0.4, 0, 0.1).connect(out);
    bell(ctx, out, t + 0.03, 392, 0.12, 0.4);
  },
  plate_off: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, osc(ctx, "sine", 110, t, 0.1), t, 0.002, 0.3, 0, 0.08).connect(out);
  },
  button: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, osc(ctx, "square", 1200, t, 0.03), t, 0.001, 0.05, 0, 0.03).connect(out);
    env(ctx, osc(ctx, "sine", 300, t + 0.04, 0.06), t + 0.04, 0.001, 0.25, 0, 0.05).connect(out);
  },
  lever: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, burst(ctx, t, 0.3, "bandpass", 600, 4), t, 0.02, 0.35, 0.1, 0.15).connect(out);
    env(ctx, osc(ctx, "triangle", 160, t + 0.25, 0.15), t + 0.25, 0.002, 0.4, 0, 0.12).connect(out);
  },
  dial_tick: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, burst(ctx, t, 0.03, "highpass", 3000), t, 0.0005, 0.6, 0, 0.025).connect(out);
    env(ctx, osc(ctx, "sine", 2200, t, 0.02), t, 0.0005, 0.08, 0, 0.02).connect(out);
  },
  keypad_ok: (ctx, out) => {
    const t = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(ctx, out, t + i * 0.09, f, 0.18, 0.7));
  },
  keypad_bad: (ctx, out) => {
    const t = ctx.currentTime;
    const o = osc(ctx, "square", 110, t, 0.5);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 600; o.connect(lp);
    env(ctx, lp, t, 0.01, 0.25, 0.35, 0.1).connect(out);
  },
  checkpoint: (ctx, out) => {
    const t = ctx.currentTime;
    bell(ctx, out, t, 659.25, 0.2, 1.2); bell(ctx, out, t + 0.14, 987.77, 0.18, 1.4);
  },
  level_done: (ctx, out) => {
    const t = ctx.currentTime;
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(ctx, out, t + i * 0.12, f, 0.2, 1.6));
  },
  level_start: (ctx, out) => {
    const t = ctx.currentTime;
    const o = osc(ctx, "sine", 55, t, 2.5);
    env(ctx, o, t, 0.6, 0.3, 1, 0.9).connect(out);
    bell(ctx, out, t + 0.4, 293.66, 0.12, 2.0);
  },
  fall: (ctx, out) => {
    const t = ctx.currentTime;
    const o = osc(ctx, "sine", 600, t, 0.7);
    o.frequency.exponentialRampToValueAtTime(80, t + 0.7);
    env(ctx, o, t, 0.01, 0.25, 0.4, 0.3).connect(out);
    env(ctx, burst(ctx, t, 0.8, "lowpass", 400), t, 0.05, 0.2, 0.4, 0.3).connect(out);
  },
  zap: (ctx, out) => {
    const t = ctx.currentTime;
    const o = osc(ctx, "sawtooth", 1400, t, 0.35);
    o.frequency.exponentialRampToValueAtTime(200, t + 0.35);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1500; o.connect(bp);
    env(ctx, bp, t, 0.002, 0.3, 0.1, 0.2).connect(out);
    env(ctx, burst(ctx, t, 0.3, "highpass", 4000), t, 0.002, 0.25, 0.05, 0.2).connect(out);
  },
  knock: (ctx, out) => {
    const t = ctx.currentTime;
    for (const d of [0, 0.18]) {
      env(ctx, osc(ctx, "sine", 180, t + d, 0.1), t + d, 0.001, 0.5, 0, 0.09).connect(out);
      env(ctx, burst(ctx, t + d, 0.05, "bandpass", 800, 1.5), t + d, 0.001, 0.4, 0, 0.05).connect(out);
    }
  },
  tap: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, burst(ctx, t, 0.05, "bandpass", 1200, 1), t, 0.001, 0.3, 0, 0.05).connect(out);
  },
  ping: (ctx, out) => {
    const t = ctx.currentTime;
    bell(ctx, out, t, 1318.5, 0.15, 0.6);
    bell(ctx, out, t + 0.1, 1760, 0.12, 0.8);
  },
  crate: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, burst(ctx, t, 0.45, "bandpass", 350, 1.5), t, 0.02, 0.4, 0.25, 0.15).connect(out);
  },
  beam_on: (ctx, out) => {
    const t = ctx.currentTime;
    const o = osc(ctx, "sine", 200, t, 0.4); o.frequency.exponentialRampToValueAtTime(900, t + 0.35);
    env(ctx, o, t, 0.01, 0.15, 0.2, 0.15).connect(out);
  },
  beam_off: (ctx, out) => {
    const t = ctx.currentTime;
    const o = osc(ctx, "sine", 900, t, 0.4); o.frequency.exponentialRampToValueAtTime(120, t + 0.35);
    env(ctx, o, t, 0.01, 0.15, 0.2, 0.15).connect(out);
  },
  lights_off: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, osc(ctx, "sine", 55, t, 0.5), t, 0.003, 0.6, 0, 0.45).connect(out);
    env(ctx, burst(ctx, t, 0.2, "lowpass", 900), t, 0.002, 0.5, 0, 0.18).connect(out);
    const o = osc(ctx, "sawtooth", 120, t, 0.8); o.frequency.exponentialRampToValueAtTime(30, t + 0.8);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 300; o.connect(lp);
    env(ctx, lp, t, 0.01, 0.15, 0.3, 0.4).connect(out);
  },
  lights_on: (ctx, out) => {
    const t = ctx.currentTime;
    env(ctx, osc(ctx, "sine", 70, t, 0.4), t, 0.003, 0.5, 0, 0.3).connect(out);
    for (let i = 0; i < 3; i++) env(ctx, burst(ctx, t + 0.1 + i * 0.07, 0.04, "highpass", 3000), t + 0.1 + i * 0.07, 0.001, 0.25, 0, 0.04).connect(out);
    const o = osc(ctx, "sine", 100, t + 0.2, 1.2); o.frequency.exponentialRampToValueAtTime(120, t + 1.2);
    env(ctx, o, t + 0.2, 0.3, 0.06, 0.4, 0.4).connect(out);
  },
  note: () => {},
  near: (ctx, out) => {               // something you can use is in reach (a quiet cue for the blind)
    const t = ctx.currentTime;
    bell(ctx, out, t, 1567.98, 0.05, 0.25);
  },
  // Loops: return a stop function.
  beam_hum: (ctx, out) => {
    const t = ctx.currentTime;
    const a = osc(ctx, "sawtooth", 120, t, 3600), b = osc(ctx, "sine", 240.7, t, 3600);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 500;
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(0.06, t, 0.2);
    a.connect(lp); b.connect(lp); lp.connect(g).connect(out);
    return () => { g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.1); setTimeout(() => { a.stop(); b.stop(); }, 600); };
  },
  exit_hum: (ctx, out) => {
    const t = ctx.currentTime;
    const a = osc(ctx, "sine", 196, t, 3600), b = osc(ctx, "sine", 293.66, t, 3600), lfo = osc(ctx, "sine", 0.4, t, 3600);
    const lg = ctx.createGain(); lg.gain.value = 0.03; lfo.connect(lg);
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(0.05, t, 0.5);
    lg.connect(g.gain);
    a.connect(g); b.connect(g); g.connect(out);
    return () => { g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2); setTimeout(() => { a.stop(); b.stop(); lfo.stop(); }, 900); };
  },
  hum_machine: (ctx, out) => {
    const t = ctx.currentTime;
    const a = osc(ctx, "sawtooth", 50, t, 3600);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 180;
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(0.12, t, 0.4);
    a.connect(lp).connect(g).connect(out);
    return () => { g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2); setTimeout(() => a.stop(), 900); };
  },
  drip: (ctx, out) => {
    let on = true;
    const drop = () => {
      if (!on) return;
      const t = ctx.currentTime;
      const o = osc(ctx, "sine", 1400 + Math.random() * 800, t, 0.12);
      o.frequency.exponentialRampToValueAtTime(500, t + 0.1);
      env(ctx, o, t, 0.002, 0.12, 0, 0.1).connect(out);
      setTimeout(drop, 700 + Math.random() * 2200);
    };
    drop();
    return () => { on = false; };
  },
  wind: (ctx, out) => {
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true; s.start(t);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 500; bp.Q.value = 0.7;
    const lfo = osc(ctx, "sine", 0.13, t, 3600); const lg = ctx.createGain(); lg.gain.value = 250; lfo.connect(lg).connect(bp.frequency);
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(0.08, t, 1);
    s.connect(bp).connect(g).connect(out);
    return () => { g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.3); setTimeout(() => { s.stop(); lfo.stop(); }, 1500); };
  },
  alarm: (ctx, out) => {
    const t = ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const o = osc(ctx, "triangle", i % 2 ? 660 : 880, t + i * 0.25, 0.22);
      env(ctx, o, t + i * 0.25, 0.01, 0.15, 0.18, 0.03).connect(out);
    }
  },
  ambience: (ctx, out, o) => {         // the facility's room tone, by palette
    const stops = [];
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true; s.start(t);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = o.palette === "deep" ? 220 : o.palette === "garden" ? 900 : 380;
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(o.palette === "garden" ? 0.025 : 0.04, t, 1.5);
    s.connect(lp).connect(g).connect(out);
    stops.push(() => { g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.4); setTimeout(() => s.stop(), 2000); });
    if (o.palette === "deep") stops.push(SOUNDS.drip(ctx, out, o));
    if (o.palette === "works" || o.palette === "vault") stops.push(SOUNDS.hum_machine(ctx, out, o));
    return () => stops.forEach(f => f && f());
  },
};

// tone:<symbol> and tone:<digit> (digits are clicks)
function toneSound(name) {
  const sym = name.slice(5);
  if (/^\d$/.test(sym)) {
    return (ctx, out) => {
      const t = ctx.currentTime;
      for (let i = 0; i < +sym; i++) env(ctx, burst(ctx, t + i * 0.22, 0.04, "highpass", 2500), t + i * 0.22, 0.001, 0.7, 0, 0.04).connect(out);
    };
  }
  const f = NOTE[sym];
  if (!f) return null;
  return (ctx, out) => bell(ctx, out, ctx.currentTime, f, 0.32, 1.3);
}

export function makeSounds({ deaf = false, occlusion = null, onRipple = null } = {}) {
  let ctx = null, master = null, verb = null;
  const loops = new Set();
  const lis = { x: 0, z: 0, yaw: 0 };
  let volume = 1;

  async function start() {
    if (deaf || ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    // a short dark room reverb so things sound like they're in concrete rooms
    verb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.6), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * 0.5;
    }
    verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.22;
    verb.connect(wet).connect(master);
    master.connect(ctx.destination);
    await ctx.resume().catch(() => {});
  }

  function setVolume(v) { volume = v; if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05); }

  function place(at, o) {
    // source -> [gain (distance fade + walls)] -> [lowpass (walls)] -> panner -> master (+ reverb send)
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 18000;
    const vol = o.volume ?? 1;
    g.gain.value = vol;
    g.connect(lp);
    let tail = lp;
    let p = null;
    if (at) {
      p = new PannerNode(ctx, { panningModel: "HRTF", distanceModel: "linear", refDistance: 1.5, maxDistance: o.range || 16, rolloffFactor: 1 });
      p.positionX.value = at[0]; p.positionY.value = at[1] ?? 1.2; p.positionZ.value = at[2];
      lp.connect(p);
      tail = p;
    }
    tail.connect(master);
    const send = ctx.createGain(); send.gain.value = 0.6; tail.connect(send).connect(verb);
    const item = { g, lp, p, at, vol, range: o.range || 16 };
    occlude(item);
    return item;
  }

  function occlude(item) {
    if (!item.at || !occlusion) return;
    const oc = occlusion(item.at[0], item.at[2]);
    const t = ctx.currentTime;
    item.g.gain.setTargetAtTime(item.vol * oc.gain, t, 0.08);
    item.lp.frequency.setTargetAtTime(oc.cutoff, t, 0.08);
  }

  function play(name, at = null, o = {}) {
    if (deaf) { if (onRipple && at && !o.noRipple) onRipple(at, o.label || ""); return; }
    if (!ctx) return;
    const fn = SOUNDS[name] || (name.startsWith("tone:") ? toneSound(name) : null);
    if (!fn) return;
    if (at) {
      const d = Math.hypot(at[0] - lis.x, at[2] - lis.z);
      if (d > (o.range || 16) + 1) return;
    }
    const item = place(at, o);
    try { fn(ctx, item.g, o); } catch (e) { console.warn("Senseless sound", name, e); }
    setTimeout(() => { try { item.g.disconnect(); } catch { /* gone */ } }, 4000);
  }

  function loop(name, at = null, o = {}) {
    if (deaf || !ctx) return () => {};
    const fn = SOUNDS[name];
    if (!fn) return () => {};
    const item = place(at, o);
    const stop = fn(ctx, item.g, o) || (() => {});
    const rec = { item, stop };
    loops.add(rec);
    return () => { if (!loops.has(rec)) return; loops.delete(rec); stop(); setTimeout(() => { try { item.g.disconnect(); } catch { /* gone */ } }, 2500); };
  }

  function listener(x, z, yaw) {
    lis.x = x; lis.z = z; lis.yaw = yaw;
    if (!ctx) return;
    const L = ctx.listener, t = ctx.currentTime;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (L.positionX) {
      L.positionX.setTargetAtTime(x, t, 0.03); L.positionY.setTargetAtTime(1.6, t, 0.03); L.positionZ.setTargetAtTime(z, t, 0.03);
      L.forwardX.setTargetAtTime(fx, t, 0.03); L.forwardY.setTargetAtTime(0, t, 0.03); L.forwardZ.setTargetAtTime(fz, t, 0.03);
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
      L.setPosition(x, 1.6, z); L.setOrientation(fx, 0, fz, 0, 1, 0);
    }
    for (const rec of loops) occlude(rec.item);
  }

  function stopAll() { for (const rec of [...loops]) { loops.delete(rec); rec.stop(); } }

  return { start, play, loop, listener, stopAll, setVolume, get ctx() { return ctx; }, get on() { return !!ctx; }, deaf };
}

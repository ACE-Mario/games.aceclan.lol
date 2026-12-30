// ACE Senseless machine sounds, all made in Web Audio (no files): the clock tick, the chime lock's tunes and key
// tones, the rattle box's buzzes, knocks, fuse snaps, valve clicks, switches, the mistake buzzer, the "safe" ding and
// the explosion. The deaf player's page never makes one of these (machine.js doesn't even create this for them).
//
//   const A = makeAudio();  await A.start();
//   A.play("strike")  A.tune(["low","mid","high"], pan)  A.rattle("sls", pan)  A.key("star", pan)  A.hiss(7)

// The chime lock's tune notes: three clearly different pitches (a wide spread so "mid" never sounds like "high").
const NOTE = { low: 196.0, mid: 329.6, high: 587.3 };
// Each key shape's own tone when pressed (a different set from the tune notes, so a key press is never mistaken for
// part of the tune).
const KEY = { circle: 440, triangle: 494, square: 554, star: 659, moon: 740, wave: 880 };

export function makeAudio() {
  let ctx = null, master = null, comp = null;
  const A = {};

  A.start = async () => {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(comp).connect(ctx.destination);
    await ctx.resume().catch(() => {});
    A.ctx = ctx;
  };
  A.setVolume = v => { if (master) master.gain.value = v; };
  A.stop = () => { try { ctx && ctx.close(); } catch { /* closed */ } ctx = null; };

  // ---- building blocks ----
  const now = () => ctx.currentTime;
  function out(pan = 0) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(master);
    return p;
  }
  /** an envelope'd oscillator */
  function tone(freq, t, dur, { type = "sine", gain = 0.3, attack = 0.005, pan = 0, to = null, dest = null } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest || out(pan));
    o.start(t); o.stop(t + dur + 0.05);
  }
  let noiseBuf = null;
  function noise(t, dur, { gain = 0.3, type = "bandpass", freq = 1000, q = 1, pan = 0, attack = 0.002, release = null } = {}) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.setValueAtTime(gain, t + Math.max(attack, dur - (release ?? dur * 0.7)));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out(pan));
    s.start(t); s.stop(t + dur + 0.05);
    return { f, g };
  }
  /** a struck bell: a few partials, long tail */
  function bell(freq, t, { gain = 0.28, pan = 0, dur = 1.4 } = {}) {
    for (const [mult, g, d] of [[1, 1, 1], [2.01, 0.35, 0.6], [3.02, 0.15, 0.35], [4.2, 0.06, 0.2]])
      tone(freq * mult, t, dur * d, { gain: gain * g, pan, attack: 0.003 });
  }

  // ---- the machine ----
  const SFX = {
    tick: (t, o) => noise(t, 0.035, { gain: o.urgent ? 0.22 : 0.12, type: "highpass", freq: o.urgent ? 3200 : 2400 }),
    cut: (t, o) => { noise(t, 0.12, { gain: 0.5, freq: 3500, q: 0.8, pan: o.pan }); tone(1400, t, 0.15, { type: "square", gain: 0.05, to: 300, pan: o.pan }); },
    click: (t, o) => { noise(t, 0.03, { gain: 0.45, freq: 2600, q: 3, pan: o.pan }); tone(900, t, 0.04, { type: "triangle", gain: 0.12, pan: o.pan }); },
    clunk: (t, o) => { noise(t, 0.12, { gain: 0.5, type: "lowpass", freq: 500, pan: o.pan }); tone(90, t, 0.15, { gain: 0.25, pan: o.pan }); },
    lock: (t, o) => { SFX.clunk(t, o); noise(t + 0.08, 0.2, { gain: 0.25, freq: 1200, pan: o.pan }); },
    spin: (t, o) => { for (let i = 0; i < 7; i++) SFX.click(t + i * 0.045, o); },
    flip: (t, o) => { noise(t, 0.02, { gain: 0.6, freq: 4000, q: 2, pan: o.pan }); tone(240, t, 0.05, { type: "square", gain: 0.06, pan: o.pan }); },
    press: (t, o) => { noise(t, 0.08, { gain: 0.5, type: "lowpass", freq: 700, pan: o.pan }); tone(140, t, 0.09, { gain: 0.2, pan: o.pan }); },
    knock: (t, o) => { noise(t, 0.09, { gain: 0.9, freq: 260, q: 2.5, pan: o.pan || 0 }); tone(120, t, 0.1, { gain: 0.35, to: 70, pan: o.pan || 0 }); },
    strike: t => { tone(110, t, 0.5, { type: "sawtooth", gain: 0.16 }); tone(116, t, 0.5, { type: "sawtooth", gain: 0.16 }); noise(t, 0.4, { gain: 0.08, freq: 600 }); },
    solved: (t, o) => { [784, 988, 1319].forEach((f, i) => bell(f, t + i * 0.09, { gain: 0.16, pan: o.pan, dur: 1.1 })); },
    boom: t => {
      noise(t, 2.6, { gain: 1.0, type: "lowpass", freq: 900, release: 2.3 });
      tone(60, t, 1.4, { gain: 0.6, to: 28 });
      noise(t + 0.05, 3.5, { gain: 0.35, type: "highpass", freq: 2500, release: 3.2 });   // the steam after
    },
    go: t => { tone(880, t, 0.25, { type: "triangle", gain: 0.18 }); tone(1320, t + 0.18, 0.35, { type: "triangle", gain: 0.18 }); },
    clear: t => { [523, 659, 784, 1047].forEach((f, i) => bell(f, t + i * 0.12, { gain: 0.2, dur: 1.6 })); },
    dark: t => { tone(220, t, 0.9, { type: "sawtooth", gain: 0.12, to: 40 }); noise(t, 0.3, { gain: 0.3, type: "lowpass", freq: 300 }); },
    light: t => { tone(60, t, 0.6, { type: "sawtooth", gain: 0.08, to: 180 }); },
    nudge: t => { noise(t, 0.12, { gain: 0.6, type: "lowpass", freq: 900 }); tone(180, t, 0.1, { gain: 0.25, to: 90 }); },
    brief: t => { tone(523, t, 0.3, { type: "triangle", gain: 0.12 }); },
    calm: () => {},
    vent: (t, o) => noise(t, 0.9, { gain: 0.5, type: "highpass", freq: 1500, pan: o.pan, release: 0.6 }),
    lever: (t, o) => { SFX.clunk(t, o); tone(300, t, 0.08, { type: "square", gain: 0.05, pan: o.pan }); },
    plug: (t, o) => { SFX.click(t, o); tone(1200, t + 0.05, 0.12, { type: "sine", gain: 0.1, pan: o.pan }); },
    spark: (t, o) => { noise(t, 0.25, { gain: 0.6, freq: 5000, q: 0.5, pan: o.pan }); },
    beep: (t, o) => tone(1000, t, 0.08, { type: "square", gain: 0.06, pan: o.pan }),
  };
  A.play = (name, o = {}) => { if (ctx && SFX[name]) SFX[name](now() + 0.01, o); };

  /** one chime tune: three bell notes */
  A.tune = (notes, pan = 0) => {
    if (!ctx) return 0;
    const t = now() + 0.02;
    notes.forEach((n, i) => bell(NOTE[n] || 330, t + i * 0.62, { gain: 0.3, pan, dur: 1.3 }));
    return notes.length * 0.62 + 0.8;
  };
  /** a key's tone (chime lock) */
  A.key = (sym, pan = 0) => { if (ctx) bell(KEY[sym] || 500, now() + 0.01, { gain: 0.22, pan, dur: 0.9 }); };
  /** a rattle: three buzzes, s = short, l = long */
  A.rattle = (pattern, pan = 0) => {
    if (!ctx) return 0;
    let t = now() + 0.02;
    for (const ch of pattern) {
      const d = ch === "l" ? 0.65 : 0.2;
      tone(98, t, d, { type: "sawtooth", gain: 0.2, attack: 0.01, pan });
      tone(147, t, d, { type: "square", gain: 0.06, attack: 0.01, pan });
      noise(t, d, { gain: 0.12, freq: 220, q: 1.5, pan, release: 0.05 });
      t += d + 0.3;
    }
    return t - now();
  };
  // Steam whistle notes 1-7 (a major scale), and the hum the machine plays for the target note.
  const WHISTLE = [0, 392, 440, 494, 523, 587, 659, 740];
  /** the hum: the target note, soft and steady, ~1.6 s */
  A.hum = (n, pan = 0) => {
    if (!ctx) return 0;
    const t = now() + 0.02, f = WHISTLE[n] || 440;
    tone(f, t, 1.6, { type: "sine", gain: 0.2, attack: 0.25, pan });
    tone(f * 2, t, 1.6, { type: "sine", gain: 0.05, attack: 0.25, pan });
    return 1.8;
  };
  /** the whistle at knob position n (0 = off: just a puff) */
  A.whistle = (n, pan = 0) => {
    if (!ctx) return;
    const t = now() + 0.01;
    if (!n) { noise(t, 0.25, { gain: 0.2, type: "highpass", freq: 2000, pan }); return; }
    const f = WHISTLE[n];
    tone(f, t, 0.7, { type: "triangle", gain: 0.2, attack: 0.04, pan });
    noise(t, 0.6, { gain: 0.06, freq: f * 2, q: 6, pan });
  };
  /** telegraph beeps: . short, - long */
  A.morse = (code, pan = 0) => {
    if (!ctx) return 0;
    let t = now() + 0.02;
    for (const c of code) {
      const d = c === "-" ? 0.48 : 0.16;
      tone(760, t, d, { type: "square", gain: 0.09, attack: 0.005, pan });
      t += d + 0.22;
    }
    return t - now();
  };
  /** steam: a loud hiss for `secs` */
  A.hiss = secs => { if (ctx) noise(now(), secs, { gain: 0.45, type: "highpass", freq: 1800, attack: 0.4, release: 1.2 }); };
  return A;
}

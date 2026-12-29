// ACE Senseless sounds. See SPEC.md section 4 and audio/README.md.
//
//   const snd = makeSounds({ deaf, occlusion(x, z) -> { gain, cutoff }, onRipple(at, label) });
//   await snd.start();               // needs a click first (browsers only start audio after one)
//   snd.play("door_open", [x, y, z], { range: 14, volume: 1 });
//   const stop = snd.loop("hum_machine", [x, y, z]);  ... stop();
//   snd.loop("ambience", null, { palette, level })  // the room tone, far-off noises, water and the music for a level
//   snd.listener(x, z, yaw);         // every frame
//   snd.setVolume(v)                 // master;  snd.setMix({ sfx, ambience, music, ui })  (each 0..1, saved)
//   snd.ui("click")                  // menu sounds (hover, click, back, open, close, toggle, error, confirm, ready, tick)
//
// For the deaf player nothing is ever made or played: there is no AudioContext at all. play() only calls onRipple (a
// picture of the noise), loop()/ui()/music do nothing.
//
// Real recordings (Kenney's CC0 packs, audio/CREDITS.md) come from one sound sheet loaded by audio/bank.js; music,
// room tone, rain, water, hums and the code tones are made here in Web Audio. Until the sheet has loaded (or if it
// can't), every sound falls back to a made-up version, so nothing is ever silent.
//
// Signal chain of a 3D sound: source -> gain (volume x distance fade x walls) -> low-pass (walls + air) -> HRTF panner
// -> its bus (sfx / ambience) -> master -> limiter -> speakers, plus a send from before the panner into the room's
// reverb (more of it the further away or more muffled a sound is, so far things sound far).
//
// Add a sound: SOUNDS.name = (ctx, out, opts) => stopFunction | null. `out` is already placed in the world.

import { loadBank, clip, hasClip, loopBuf } from "./audio/bank.js?v=20261223s";
import { makeRoom } from "./audio/space.js?v=20261223s";
import { makeMusic } from "./audio/music.js?v=20261223s";
import { makeAmbience } from "./audio/ambience.js?v=20261223s";

const NOTE = { circle: 523.25, triangle: 587.33, square: 659.25, star: 783.99, moon: 880.0, wave: 1046.5,
  red: 523.25, yellow: 587.33, green: 659.25, blue: 783.99, white: 880.0, purple: 1046.5 };
export const TONE_OF = NOTE;

const MIX_KEY = "ace-senseless-mix";
export const MIX_DEFAULTS = { sfx: 1, ambience: 0.8, music: 0.45, ui: 0.7 };

// ---- small synth helpers (fallbacks and the sounds that are better made than recorded) ---------------------------------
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
  o.type = type; o.frequency.setValueAtTime(freq, t);
  o.start(t); o.stop(t + dur + 0.05);
  return o;
}
function burst(ctx, t, dur, filterType, freq, q = 1) {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  const f = ctx.createBiquadFilter();
  f.type = filterType; f.frequency.value = freq; f.Q.value = q;
  s.connect(f);
  return f;
}
// A struck glass/metal bar for the code tones: clear pitch, short bright strike, warm tail. Easy to tell apart by ear.
function bar(ctx, out, t, f, vol = 0.3, len = 1.5) {
  const parts = [[1, 1, len], [2.0, 0.22, len * 0.55], [3.01, 0.07, len * 0.3], [4.2, 0.05, 0.12]];
  for (const [m, a, d] of parts) env(ctx, osc(ctx, "sine", f * m, t, d), t, 0.004, vol * a, 0.01, d).connect(out);
  env(ctx, burst(ctx, t, 0.02, "bandpass", f * 4, 2), t, 0.001, vol * 0.15, 0, 0.02).connect(out);   // the mallet
}
function sweep(ctx, out, t, f0, f1, dur, vol, type = "sine") {
  const o = osc(ctx, type, f0, t, dur);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(ctx, o, t, 0.01, vol, dur * 0.4, dur * 0.6).connect(out);
}

const v = o => o.volume ?? 1;
const now = ctx => ctx.currentTime;
const ch = (p = 0.5) => Math.random() < p;

// ---- the sound table ------------------------------------------------------------------------------------------------------
export const SOUNDS = {
  // Footsteps. opts.surface: concrete (default) | grate | water | grass | wood; opts.volume already says walk/sneak.
  step: (ctx, out, o) => {
    const t = now(ctx), vol = v(o), surf = o.surface || "concrete";
    if (surf === "water") return SOUNDS.step_water(ctx, out, o);
    if (surf === "grate") return SOUNDS.step_grate(ctx, out, o);
    const grp = surf === "grass" ? "step_grass" : surf === "wood" ? "step_wood" : "step_concrete";
    if (clip(ctx, out, grp, { gain: 0.9 * vol, jitter: 0.06, lp: vol < 0.4 ? 2500 : null })) {
      env(ctx, osc(ctx, "sine", 70 + Math.random() * 15, t, 0.06), t, 0.003, 0.12 * vol, 0, 0.05).connect(out);   // weight
      return null;
    }
    env(ctx, burst(ctx, t, 0.08, "bandpass", 900 + Math.random() * 300, 1.2), t, 0.004, 0.22 * vol, 0.01, 0.07).connect(out);
    env(ctx, osc(ctx, "sine", 90 + Math.random() * 20, t, 0.08), t, 0.003, 0.18 * vol, 0, 0.07).connect(out);
  },
  step_water: (ctx, out, o) => {
    const t = now(ctx), vol = v(o);
    // a splash: a slosh of noise that opens and closes, then droplets falling back
    const f = burst(ctx, t, 0.35, "bandpass", 700, 0.9);
    f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(2200, t + 0.06); f.frequency.exponentialRampToValueAtTime(900, t + 0.3);
    env(ctx, f, t, 0.012, 1.0 * vol, 0.04, 0.25).connect(out);
    for (let i = 0; i < 4; i++) {
      const tt = t + 0.08 + Math.random() * 0.25, fr = 900 + Math.random() * 1400;
      const ob = osc(ctx, "sine", fr, tt, 0.05); ob.frequency.exponentialRampToValueAtTime(fr * 1.8, tt + 0.04);
      env(ctx, ob, tt, 0.002, 0.12 * vol, 0, 0.04).connect(out);
    }
    clip(ctx, out, "sink_water", { gain: 0.8 * vol, offset: Math.random() * 0.4, dur: 0.3, fadeIn: 0.02, fadeOut: 0.15, jitter: 0.1 });
  },
  step_grate: (ctx, out, o) => {
    const t = now(ctx), vol = v(o);
    const a = clip(ctx, out, "metal_light", { gain: 0.5 * vol, rate: 1.05, jitter: 0.08, lp: 6000 });
    clip(ctx, out, "step_concrete", { gain: 0.55 * vol, t: t + 0.006 });
    if (!a) {
      env(ctx, osc(ctx, "square", 180 + Math.random() * 40, t, 0.1), t, 0.002, 0.05 * vol, 0, 0.08).connect(out);
      env(ctx, burst(ctx, t, 0.1, "highpass", 2500), t, 0.002, 0.2 * vol, 0, 0.09).connect(out);
    }
  },
  // A hand clap (the blind player's echo). Several slaps a few ms apart; the room's reverb gives the answer.
  clap: (ctx, out, o) => {
    const t = now(ctx), vol = v(o);
    [0, 0.009, 0.017, 0.028].forEach((d, i) => env(ctx, burst(ctx, t + d, 0.05, "bandpass", 1150 + i * 180, 1.1), t + d, 0.0008, (i === 3 ? 2.4 : 1.4) * vol, 0.002, i === 3 ? 0.09 : 0.03).connect(out));
    env(ctx, burst(ctx, t, 0.03, "lowpass", 600), t, 0.001, 0.8 * vol, 0, 0.03).connect(out);   // palm body
  },
  echo: (ctx, out, o) => SOUNDS.clap(ctx, out, { volume: 0.4 * v(o) }),
  bump: (ctx, out, o) => {
    if (clip(ctx, out, "soft_heavy", { gain: 0.8 * v(o), rate: 1.1 })) return null;
    const t = now(ctx);
    env(ctx, osc(ctx, "sine", 70, t, 0.18), t, 0.002, 0.5, 0, 0.16).connect(out);
    env(ctx, burst(ctx, t, 0.08, "lowpass", 500), t, 0.002, 0.4, 0, 0.07).connect(out);
  },
  // Heavy doors: a latch clunk, a motor and the door grinding along its track, then the stop. Bridges slide out on rails.
  door_open: (ctx, out, o) => {
    const t = now(ctx);
    if (/slides|retracts/.test(o.label || "")) return SOUNDS.bridge(ctx, out, o);
    if (!hasClip("stone_drag")) return synthDoor(ctx, out, true);
    clip(ctx, out, "metal_latch", { gain: 0.8, rate: 0.75 });
    clip(ctx, out, "metal_heavy", { gain: 0.6, rate: 0.6, t: t + 0.05 });
    motor(ctx, out, t + 0.1, 1.25, 0.3);
    clip(ctx, out, "stone_drag", { gain: 0.75, rate: 0.7, t: t + 0.12, dur: 1.2, fadeIn: 0.1, fadeOut: 0.3, lp: 2200 });
    clip(ctx, out, "plate_heavy", { gain: 0.7, rate: 0.55, t: t + 1.3 });
    clip(ctx, out, "soft_heavy", { gain: 0.6, rate: 0.7, t: t + 1.3 });
  },
  door_close: (ctx, out, o) => {
    const t = now(ctx);
    if (/slides|retracts/.test(o.label || "")) return SOUNDS.bridge(ctx, out, { ...o, back: true });
    if (!hasClip("stone_drag")) return synthDoor(ctx, out, false);
    motor(ctx, out, t, 0.55, 0.25);
    clip(ctx, out, "stone_drag", { gain: 0.6, rate: 0.85, dur: 0.55, fadeIn: 0.05, fadeOut: 0.15, lp: 2200 });
    clip(ctx, out, "metal_heavy", { gain: 1, rate: 0.5, t: t + 0.55 });
    clip(ctx, out, "soft_heavy", { gain: 0.9, rate: 0.6, t: t + 0.55 });
    clip(ctx, out, "sf_metal", { gain: 0.35, rate: 0.6, t: t + 0.57 });
  },
  bridge: (ctx, out, o) => {
    const t = now(ctx);
    motor(ctx, out, t, 1.0, 0.22, 1.4);
    if (!clip(ctx, out, "plates_slide", { gain: 0.6, rate: o.back ? 0.8 : 0.7, dur: 1.0, fadeOut: 0.2, lp: 3500 })) synthDoor(ctx, out, !o.back);
    clip(ctx, out, "metal_medium", { gain: 0.7, rate: 0.7, t: t + 1.0 });
  },
  plate_on: (ctx, out, o) => {
    const t = now(ctx);
    if (clip(ctx, out, "plate_heavy", { gain: 0.65 * v(o), rate: 0.95 })) {
      clip(ctx, out, "metal_click", { gain: 1.2, rate: 0.9, t: t + 0.02 });
      env(ctx, osc(ctx, "sine", 110, t, 0.12), t, 0.002, 0.25, 0, 0.1).connect(out);
      return null;
    }
    env(ctx, osc(ctx, "sine", 140, t, 0.12), t, 0.002, 0.4, 0, 0.1).connect(out);
    bar(ctx, out, t + 0.03, 392, 0.12, 0.4);
  },
  plate_off: (ctx, out, o) => {
    const t = now(ctx);
    if (clip(ctx, out, "plate_light", { gain: 0.45 * v(o), rate: 1.15 })) { clip(ctx, out, "metal_click", { gain: 1, rate: 1.2 }); return null; }
    env(ctx, osc(ctx, "sine", 110, t, 0.1), t, 0.002, 0.3, 0, 0.08).connect(out);
  },
  button: (ctx, out) => {
    const t = now(ctx);
    if (clip(ctx, out, "ui_switch", { gain: 0.8 })) { clip(ctx, out, "metal_latch", { gain: 0.5, rate: 1.4, t: t + 0.01 }); return null; }
    env(ctx, osc(ctx, "square", 1200, t, 0.03), t, 0.001, 0.05, 0, 0.03).connect(out);
    env(ctx, osc(ctx, "sine", 300, t + 0.04, 0.06), t + 0.04, 0.001, 0.25, 0, 0.05).connect(out);
  },
  lever: (ctx, out) => {
    const t = now(ctx);
    if (clip(ctx, out, "creak", { gain: 0.6, rate: 1.3, dur: 0.25, fadeOut: 0.08 })) {
      clip(ctx, out, "metal_latch", { gain: 0.8, rate: 0.8, t: t + 0.18 });
      clip(ctx, out, "metal_medium", { gain: 0.8, rate: 0.75, t: t + 0.22 });
      return null;
    }
    env(ctx, burst(ctx, t, 0.3, "bandpass", 600, 4), t, 0.02, 0.35, 0.1, 0.15).connect(out);
    env(ctx, osc(ctx, "triangle", 160, t + 0.25, 0.15), t + 0.25, 0.002, 0.4, 0, 0.12).connect(out);
  },
  dial_tick: (ctx, out) => {
    const t = now(ctx);
    if (clip(ctx, out, "metal_click", { gain: 1.3, rate: 1.6 })) { clip(ctx, out, "ui_tick", { gain: 0.5 }); return null; }
    env(ctx, burst(ctx, t, 0.03, "highpass", 3000), t, 0.0005, 0.6, 0, 0.025).connect(out);
  },
  keypad_ok: (ctx, out) => {
    const t = now(ctx);
    clip(ctx, out, "metal_medium", { gain: 0.6, rate: 0.8 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bar(ctx, out, t + 0.05 + i * 0.085, f, 0.16, 0.8));
  },
  keypad_bad: (ctx, out) => {
    const t = now(ctx);
    // a dull double buzz: clearly "no", not shrill
    for (const d of [0, 0.2]) {
      const o = osc(ctx, "sawtooth", 98, t + d, 0.16);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 520; o.connect(lp);
      env(ctx, lp, t + d, 0.008, 0.22, 0.1, 0.05).connect(out);
    }
    clip(ctx, out, "metal_click", { gain: 1, rate: 0.7, t: t + 0.4 });
  },
  checkpoint: () => {},          // played by the music (stinger), see makeSounds
  level_done: () => {},
  level_start: (ctx, out) => {   // a far boom as the works wake up (the music adds a swell)
    const t = now(ctx);
    if (!clip(ctx, out, "lowboom", { gain: 0.18, rate: 0.6, lp: 900, which: 0 })) env(ctx, osc(ctx, "sine", 55, t, 2.5), t, 0.6, 0.08, 1, 0.9).connect(out);
  },
  fall: (ctx, out) => {
    const t = now(ctx);
    if (clip(ctx, out, "woosh", { gain: 0.8, rate: 0.7 })) {
      clip(ctx, out, "soft_heavy", { gain: 0.5, rate: 0.6, t: t + 0.55, lp: 600 });
      sweep(ctx, out, t, 500, 90, 0.7, 0.08);
      return null;
    }
    sweep(ctx, out, t, 600, 80, 0.7, 0.25);
    env(ctx, burst(ctx, t, 0.8, "lowpass", 400), t, 0.05, 0.2, 0.4, 0.3).connect(out);
  },
  zap: (ctx, out) => {
    const t = now(ctx);
    clip(ctx, out, "forcefield", { gain: 0.3, rate: 1.5, dur: 0.4, fadeOut: 0.15 });
    clip(ctx, out, "laser_small", { gain: 0.2, rate: 0.7 });
    for (let i = 0; i < 6; i++) env(ctx, burst(ctx, t + i * 0.035 + Math.random() * 0.02, 0.02, "highpass", 3500), t + i * 0.035, 0.001, 0.1, 0, 0.02).connect(out);
    sweep(ctx, out, t, 900, 150, 0.35, 0.06, "triangle");
  },
  // Body sounds (mostly the mute player talking to the blind one). One knock per call: the signals give the rhythm.
  knock: (ctx, out, o) => {
    const t = now(ctx), vol = v(o);
    if (clip(ctx, out, ch(0.6) ? "wood_medium" : "plank", { gain: 0.9 * vol, rate: 0.95, dur: 0.3, fadeOut: 0.12 })) {
      env(ctx, osc(ctx, "sine", 150, t, 0.08), t, 0.001, 0.2 * vol, 0, 0.07).connect(out);
      return null;
    }
    env(ctx, osc(ctx, "sine", 180, t, 0.1), t, 0.001, 0.5, 0, 0.09).connect(out);
    env(ctx, burst(ctx, t, 0.05, "bandpass", 800, 1.5), t, 0.001, 0.4, 0, 0.05).connect(out);
  },
  tap: (ctx, out, o) => {
    if (clip(ctx, out, "soft_medium", { gain: 0.55 * v(o), rate: 1.35 })) return null;
    const t = now(ctx);
    env(ctx, burst(ctx, t, 0.05, "bandpass", 1200, 1), t, 0.001, 0.3, 0, 0.05).connect(out);
  },
  stomp: (ctx, out, o) => {
    const t = now(ctx), vol = v(o);
    clip(ctx, out, "soft_heavy", { gain: 1 * vol, rate: 0.65 });
    clip(ctx, out, "plate_heavy", { gain: 0.35 * vol, rate: 0.5, lp: 1200 });
    sweep(ctx, out, t, 95, 42, 0.2, 0.35 * vol);
  },
  snap: (ctx, out, o) => {
    const t = now(ctx), vol = v(o);
    env(ctx, burst(ctx, t, 0.04, "bandpass", 2600, 1.6), t, 0.0008, 0.8 * vol, 0, 0.04).connect(out);
    env(ctx, burst(ctx, t, 0.015, "highpass", 5000), t, 0.0005, 0.3 * vol, 0, 0.012).connect(out);
  },
  nudge: (ctx, out, o) => {
    if (clip(ctx, out, "woosh", { gain: 0.3 * v(o), rate: 1.5, lp: 2500 })) return null;
    const t = now(ctx), f = burst(ctx, t, 0.3, "bandpass", 700, 0.8);
    f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(1600, t + 0.22);
    env(ctx, f, t, 0.06, 0.5, 0, 0.2).connect(out);
  },
  lead: (ctx, out, o) => {   // a warm two-beat pulse, like a hand squeeze
    const t = now(ctx);
    for (const [dt, f] of [[0, 220], [0.14, 196]]) env(ctx, osc(ctx, "triangle", f, t + dt, 0.2), t + dt, 0.015, 0.2 * v(o), 0, 0.12).connect(out);
  },
  ping: (ctx, out, o) => {
    if (clip(ctx, out, "ui_glass", { gain: 0.7 * v(o), which: 0 })) return null;
    const t = now(ctx);
    bar(ctx, out, t, 1318.5, 0.15, 0.6); bar(ctx, out, t + 0.1, 1760, 0.12, 0.8);
  },
  crate: (ctx, out) => {
    if (clip(ctx, out, "stone_drag", { gain: 0.7, rate: 0.9, dur: 0.5, fadeOut: 0.15 })) return null;
    const t = now(ctx);
    env(ctx, burst(ctx, t, 0.45, "bandpass", 350, 1.5), t, 0.02, 0.4, 0.25, 0.15).connect(out);
  },
  beam_on: (ctx, out) => {
    const t = now(ctx);
    clip(ctx, out, "forcefield", { gain: 0.5 });
    sweep(ctx, out, t, 200, 900, 0.35, 0.1);
  },
  beam_off: (ctx, out) => {
    const t = now(ctx);
    clip(ctx, out, "forcefield", { gain: 1.0, rate: 0.6, reverse: true, dur: 0.6, fadeOut: 0.2 });
    sweep(ctx, out, t, 900, 120, 0.4, 0.2);
  },
  lights_off: (ctx, out) => {
    const t = now(ctx);
    clip(ctx, out, "metal_heavy", { gain: 0.9, rate: 0.55 });
    clip(ctx, out, "lowboom", { gain: 0.3, rate: 0.9, lp: 700, which: 1 });
    const o = osc(ctx, "sawtooth", 120, t, 0.9); o.frequency.exponentialRampToValueAtTime(28, t + 0.9);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 300; o.connect(lp);
    env(ctx, lp, t, 0.01, 0.12, 0.3, 0.5).connect(out);
  },
  lights_on: (ctx, out) => {
    const t = now(ctx);
    clip(ctx, out, "metal_latch", { gain: 0.9, rate: 0.7 });
    for (let i = 0; i < 3; i++) clip(ctx, out, "metal_click", { gain: 0.9, rate: 1.4 + i * 0.1, t: t + 0.12 + i * 0.09 + Math.random() * 0.03 });
    const o = osc(ctx, "sine", 100, t + 0.2, 1.2); o.frequency.exponentialRampToValueAtTime(120, t + 1.2);
    env(ctx, o, t + 0.2, 0.3, 0.06, 0.4, 0.4).connect(out);
  },
  note: () => {},
  near: (ctx, out, o) => {           // something you can use is in reach (a quiet cue for the blind)
    if (clip(ctx, out, "ui_pluck", { gain: 0.5 * v(o), which: 0, jitter: 0 })) return null;
    bar(ctx, out, now(ctx), 1567.98, 0.05, 0.25);
  },
  alarm: (ctx, out) => {             // one-shot: a two-tone klaxon, twice (loop("alarm") repeats it)
    const t = now(ctx);
    for (let i = 0; i < 4; i++) {
      const f = i % 2 ? 622 : 830;
      const o1 = osc(ctx, "triangle", f, t + i * 0.32, 0.3), o2 = osc(ctx, "sine", f * 1.5, t + i * 0.32, 0.3);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2200; o1.connect(lp); o2.connect(lp);
      env(ctx, lp, t + i * 0.32, 0.02, 0.26, 0.24, 0.05).connect(out);
    }
  },

  // ---- far-off ambience one-shots (audio/ambience.js picks them) --------------------------------------------------------
  far_clank: (ctx, out, o) => { clip(ctx, out, ch() ? "metal_heavy" : "sf_metal", { gain: 0.5 * v(o), rate: 0.45 + Math.random() * 0.25, lp: 1400 }); },
  far_tick: (ctx, out, o) => { const t = now(ctx); for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) clip(ctx, out, "metal_light", { gain: 0.2 * v(o), rate: 1.4 + Math.random() * 0.4, t: t + i * (0.15 + Math.random() * 0.2), lp: 5000 }); },
  far_hiss: (ctx, out, o) => { const t = now(ctx); env(ctx, burst(ctx, t, 1.6, "highpass", 2500, 0.5), t, 0.05, 0.05 * v(o), 0.8, 0.7).connect(out); },
  far_chain: (ctx, out, o) => { clip(ctx, out, "plates_slide", { gain: 0.3 * v(o), rate: 0.6, lp: 2000 }); },
  far_thud: (ctx, out, o) => { clip(ctx, out, "soft_heavy", { gain: 0.6 * v(o), rate: 0.45, lp: 500 }); },
  far_creak: (ctx, out, o) => { clip(ctx, out, "creak", { gain: 0.45 * v(o), rate: 0.45 + Math.random() * 0.2, lp: 2000 }); },
  far_relay: (ctx, out, o) => { const t = now(ctx); clip(ctx, out, "metal_click", { gain: 0.7 * v(o), rate: 1 }); clip(ctx, out, "metal_click", { gain: 0.5 * v(o), rate: 1.2, t: t + 0.09 }); },
  far_buzz: (ctx, out, o) => {
    const t = now(ctx), d = 0.4 + Math.random() * 0.8;
    const a = osc(ctx, "sawtooth", 120, t, d), lp = ctx.createBiquadFilter(); lp.type = "bandpass"; lp.frequency.value = 900; lp.Q.value = 2; a.connect(lp);
    env(ctx, lp, t, 0.02, 0.15 * v(o), d * 0.6, d * 0.4).connect(out);
  },
  far_boom: (ctx, out, o) => { clip(ctx, out, "lowboom", { gain: 0.18 * v(o), rate: 0.5, lp: 500 }); },
  far_drip: (ctx, out, o) => { clip(ctx, out, "drip", { gain: 0.5 * v(o), rate: 0.8 + Math.random() * 0.5, jitter: 0 }); },
  far_glass: (ctx, out, o) => { clip(ctx, out, "glass_light", { gain: 0.12 * v(o), rate: 0.55, lp: 4000 }); },
  far_rustle: (ctx, out, o) => { clip(ctx, out, "woosh", { gain: 0.12 * v(o), rate: 0.5, lp: 3000, hp: 400 }); },
  far_splash: (ctx, out, o) => { clip(ctx, out, "sink_water", { gain: 0.8 * v(o), offset: Math.random() * 0.3, dur: 0.6, fadeIn: 0.05, fadeOut: 0.3 }); },
  far_stone: (ctx, out, o) => { clip(ctx, out, "stone_draghit", { gain: 0.35 * v(o), rate: 0.6, lp: 1500 }); },
  far_groan: (ctx, out, o) => { clip(ctx, out, "creak", { gain: 0.2 * v(o), rate: 0.3, lp: 900 }); },

  // ---- loops: return a stop function ------------------------------------------------------------------------------------
  beam_hum: (ctx, out) => {          // laser fence: electric hum with a crackle
    const t = now(ctx);
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(1, t, 0.2);
    const parts = [[100, 0.05, "sine"], [200, 0.03, "sine"], [300.5, 0.02, "triangle"], [1500, 0.004, "sine"]].map(([f, a, ty]) => {
      const o = osc(ctx, ty, f, t, 3600), og = ctx.createGain(); og.gain.value = a; o.connect(og).connect(g); return o;
    });
    const lfo = osc(ctx, "sine", 7.3, t, 3600), lg = ctx.createGain(); lg.gain.value = 0.25; lfo.connect(lg).connect(g.gain);
    const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true; s.start(t);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 4200; bp.Q.value = 1.5;
    const ng = ctx.createGain(); ng.gain.value = 0.012; s.connect(bp).connect(ng).connect(g);
    g.connect(out);
    return () => { g.gain.setTargetAtTime(0.0001, now(ctx), 0.08); setTimeout(() => { [...parts, lfo].forEach(o => o.stop()); s.stop(); }, 600); };
  },
  exit_hum: (ctx, out) => {          // the way out: a warm chord that slowly breathes, and a soft chime every few seconds
    const t = now(ctx);
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(1, t, 0.5);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1400;
    const os = [[196, 0.03], [293.66, 0.024], [392, 0.016], [587.33, 0.008]].map(([f, a]) => {
      const o = osc(ctx, "triangle", f, t, 3600); o.detune.value = Math.random() * 8 - 4;
      const og = ctx.createGain(); og.gain.value = a; o.connect(og).connect(lp); return o;
    });
    const lfo = osc(ctx, "sine", 0.35, t, 3600), lg = ctx.createGain(); lg.gain.value = 0.35; lfo.connect(lg).connect(g.gain);
    lp.connect(g).connect(out);
    let on = true;
    const chime = () => { if (!on) return; bar(ctx, out, now(ctx), 784, 0.05, 1.6); setTimeout(() => on && bar(ctx, out, now(ctx), 1174.66, 0.035, 1.8), 220); setTimeout(chime, 4200); };
    setTimeout(chime, 900);
    return () => { on = false; g.gain.setTargetAtTime(0.0001, now(ctx), 0.2); setTimeout(() => { [...os, lfo].forEach(o => o.stop()); }, 900); };
  },
  hum_machine: (ctx, out, o) => {    // a working machine: motor loop + a pump knock every so often
    const t = now(ctx);
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(1, t, 0.4);
    g.connect(out);
    const buf = loopBuf("engine_low");
    let src = null, a = null;
    if (buf) {
      src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.playbackRate.value = 0.55 + Math.random() * 0.15;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900;
      const sg = ctx.createGain(); sg.gain.value = 0.22;
      src.connect(lp).connect(sg).connect(g); src.start(t, Math.random() * buf.duration);
    } else {
      a = osc(ctx, "sawtooth", 50, t, 3600);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 180;
      const sg = ctx.createGain(); sg.gain.value = 0.12; a.connect(lp).connect(sg).connect(g);
    }
    let on = true;
    const beat = 1.1 + Math.random() * 0.5;
    const knock = () => { if (!on) return; clip(ctx, g, "metal_medium", { gain: 0.16, rate: 0.5, lp: 1200 }); setTimeout(knock, beat * 1000); };
    setTimeout(knock, 400);
    return () => { on = false; g.gain.setTargetAtTime(0.0001, now(ctx), 0.2); setTimeout(() => { try { src && src.stop(); a && a.stop(); } catch { /* */ } }, 900); };
  },
  pump: (ctx, out, o) => SOUNDS.hum_machine(ctx, out, o),
  computer: (ctx, out) => {          // a control panel's busy chatter
    const buf = loopBuf(ch() ? "computer" : "computer2");
    if (!buf) return null;
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3500;
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(0.12, now(ctx), 0.3);
    s.connect(lp).connect(g).connect(out); s.start(now(ctx), Math.random() * buf.duration);
    return () => { g.gain.setTargetAtTime(0.0001, now(ctx), 0.2); setTimeout(() => s.stop(), 900); };
  },
  drip: (ctx, out) => {
    let on = true;
    const drop = () => {
      if (!on) return;
      if (!clip(ctx, out, "drip", { gain: 0.8, rate: 0.85 + Math.random() * 0.4, jitter: 0 })) {
        const t = now(ctx), o = osc(ctx, "sine", 1400 + Math.random() * 800, t, 0.12);
        o.frequency.exponentialRampToValueAtTime(500, t + 0.1);
        env(ctx, o, t, 0.002, 0.12, 0, 0.1).connect(out);
      }
      setTimeout(drop, 700 + Math.random() * 2200);
    };
    drop();
    return () => { on = false; };
  },
  water_lap: (ctx, out) => {         // a pool: slow lapping and the odd trickle
    let on = true;
    const lap = () => {
      if (!on) return;
      const t = now(ctx), f = burst(ctx, t, 1.4, "bandpass", 500, 0.8);
      f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(800 + Math.random() * 500, t + 0.6); f.frequency.linearRampToValueAtTime(350, t + 1.3);
      env(ctx, f, t, 0.4, 0.06, 0.3, 0.6).connect(out);
      if (ch(0.4)) clip(ctx, out, "drip", { gain: 0.4, rate: 1.2 + Math.random() * 0.5, t: t + Math.random() });
      setTimeout(lap, 1400 + Math.random() * 1800);
    };
    lap();
    return () => { on = false; };
  },
  wind: (ctx, out) => {
    const t = now(ctx);
    const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true; s.start(t);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 500; bp.Q.value = 0.7;
    const bp2 = ctx.createBiquadFilter(); bp2.type = "bandpass"; bp2.frequency.value = 1300; bp2.Q.value = 3;
    const lfo = osc(ctx, "sine", 0.13, t, 3600); const lg = ctx.createGain(); lg.gain.value = 250; lfo.connect(lg).connect(bp.frequency);
    const lfo2 = osc(ctx, "sine", 0.07, t, 3600); const lg2 = ctx.createGain(); lg2.gain.value = 500; lfo2.connect(lg2).connect(bp2.frequency);
    const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(0.3, t, 1);
    const g2 = ctx.createGain(); g2.gain.value = 0.02;
    s.connect(bp).connect(g); s.connect(bp2).connect(g2).connect(g); g.connect(out);
    return () => { g.gain.setTargetAtTime(0.0001, now(ctx), 0.3); setTimeout(() => { s.stop(); lfo.stop(); lfo2.stop(); }, 1500); };
  },
};
SOUNDS.alarm_loop = (ctx, out) => {
  let on = true;
  const go = () => { if (!on) return; SOUNDS.alarm(ctx, out); setTimeout(go, 1900); };
  go();
  return () => { on = false; };
};

function motor(ctx, out, t, dur, gain, rate = 1) {    // a door motor whining up and down
  const buf = loopBuf("engine_circ");
  if (!buf) { sweep(ctx, out, t, 55, 70, dur, gain * 0.4, "triangle"); return; }
  const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
  s.playbackRate.setValueAtTime(0.5 * rate, t); s.playbackRate.linearRampToValueAtTime(0.8 * rate, t + dur * 0.5); s.playbackRate.linearRampToValueAtTime(0.55 * rate, t + dur);
  const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1500;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.15); g.gain.setValueAtTime(gain, t + dur - 0.2); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  s.connect(lp).connect(g).connect(out);
  s.start(t, Math.random() * buf.duration); s.stop(t + dur + 0.05);
}

function synthDoor(ctx, out, open) {
  const t = now(ctx);
  if (open) {
    env(ctx, burst(ctx, t, 1.3, "bandpass", 220, 3), t, 0.15, 0.45, 0.8, 0.3).connect(out);
    env(ctx, osc(ctx, "sine", 60, t + 1.2, 0.3), t + 1.2, 0.005, 0.5, 0, 0.25).connect(out);
  } else {
    env(ctx, burst(ctx, t, 0.6, "bandpass", 300, 2), t, 0.05, 0.3, 0.3, 0.2).connect(out);
    env(ctx, osc(ctx, "sine", 48, t + 0.5, 0.4), t + 0.5, 0.004, 0.8, 0, 0.35).connect(out);
  }
}

// tone:<symbol> and tone:<digit> (digits are that many clicks)
// Seconds between the clicks of one digit. game.js reads it too (codeLength) so the next digit waits for this one.
export const CLICK_GAP = 0.42;
function toneSound(name) {
  const sym = name.slice(5);
  if (/^\d$/.test(sym)) {
    return (ctx, out) => {
      const t = now(ctx);
      // CLICK_GAP apart so a 7, 8 or 9 can be counted by ear (they used to blur together at 0.24 s).
      for (let i = 0; i < +sym; i++) {
        const at = t + i * CLICK_GAP;
        if (!clip(ctx, out, "metal_click", { gain: 1.4, rate: 1.3, jitter: 0, t: at }))
          env(ctx, burst(ctx, at, 0.04, "highpass", 2500), at, 0.001, 0.7, 0, 0.04).connect(out);
      }
    };
  }
  const f = NOTE[sym];
  if (!f) return null;
  return (ctx, out) => bar(ctx, out, now(ctx), f, 0.55, 1.5);
}

// UI sounds: [clip group, gain, rate]. Not in the world, on the "ui" volume.
const UI = {
  hover: ["ui_rollover", 0.2, 1], click: ["ui_click", 0.3, 1], back: ["ui_back", 0.3, 1], open: ["ui_open", 0.25, 1],
  close: ["ui_close", 0.25, 1], toggle: ["ui_toggle", 0.2, 1], error: ["ui_error", 0.22, 1], confirm: ["ui_confirm", 0.25, 1],
  ready: ["ui_confirm", 0.3, 1], tick: ["ui_tick", 0.3, 1], select: ["ui_select", 0.3, 1], drop: ["ui_drop", 0.3, 1],
  join: ["ui_glass", 0.3, 1], leave: ["ui_drop", 0.25, 0.8], bong: ["ui_bong", 0.3, 1],
};

function loadMix() {
  try { return { ...MIX_DEFAULTS, ...(JSON.parse(localStorage.getItem(MIX_KEY) || "{}")) }; } catch { return { ...MIX_DEFAULTS }; }
}

export function makeSounds({ deaf = false, occlusion = null, onRipple = null } = {}) {
  let ctx = null, master = null, limiter = null, room = null, music = null, amb = null;
  const bus = {};
  const loops = new Set();
  const lis = { x: 0, z: 0, yaw: 0 };
  let volume = 1, mix = loadMix(), lastOcc = 0;

  async function start() {
    if (deaf || ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: "interactive" });
    master = ctx.createGain(); master.gain.value = volume;
    limiter = ctx.createDynamicsCompressor();          // keeps a door slam next to your ear from clipping
    limiter.threshold.value = -6; limiter.knee.value = 6; limiter.ratio.value = 10; limiter.attack.value = 0.003; limiter.release.value = 0.2;
    const makeup = ctx.createGain(); makeup.gain.value = 1.8;   // the mix is built quiet with headroom; bring it up to game loudness
    master.connect(makeup).connect(limiter).connect(ctx.destination);
    for (const k of ["sfx", "ambience", "music", "ui"]) { bus[k] = ctx.createGain(); bus[k].gain.value = mix[k]; bus[k].connect(master); }
    room = makeRoom(ctx, bus.sfx);
    music = makeMusic(ctx, bus.music, bus.ui);
    amb = makeAmbience({ ctx, bus: bus.ambience, emit: (n, at, o) => play(n, at, o), loopAt: (n, at, o) => loop(n, at, o), listener: () => lis });
    await ctx.resume().catch(() => {});
    // wait up to 2.5 s for the recordings; after that carry on (sounds fall back to made-up ones until they arrive)
    await Promise.race([loadBank(ctx), new Promise(r => setTimeout(r, 2500))]);
  }

  function setVolume(x) { volume = x; if (master) master.gain.setTargetAtTime(x, ctx.currentTime, 0.05); }
  function setMix(m = {}) {
    for (const [k, x] of Object.entries(m)) if (k in MIX_DEFAULTS && Number.isFinite(+x) && x !== null && x !== "") mix[k] = Math.max(0, Math.min(1.5, +x));
    try { localStorage.setItem(MIX_KEY, JSON.stringify(mix)); } catch { /* private mode */ }
    if (ctx) for (const k of Object.keys(bus)) if (mix[k] !== undefined) bus[k].gain.setTargetAtTime(mix[k], ctx.currentTime, 0.05);
  }

  // distance fade on top of the panner's natural fall-off, so a sound reaches silence exactly at its range
  const fadeAt = (d, range) => d <= range * 0.6 ? 1 : d >= range ? 0 : 1 - ((d - range * 0.6) / (range * 0.4)) ** 2;

  function place(at, o) {
    const cat = o.cat === "amb" ? "ambience" : o.cat === "ui" ? "ui" : "sfx";
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 20000; lp.Q.value = 0.5;
    const vol = o.volume ?? 1, range = o.range || 16;
    g.gain.value = vol;
    g.connect(lp);
    let p = null;
    const send = ctx.createGain(); send.gain.value = o.wet ?? 0.35;
    lp.connect(send).connect(room.input);
    if (at) {
      p = new PannerNode(ctx, { panningModel: "HRTF", distanceModel: "inverse", refDistance: 1.6, rolloffFactor: 0.85, maxDistance: 10000 });
      p.positionX.value = at[0]; p.positionY.value = at[1] ?? 1.2; p.positionZ.value = at[2];
      lp.connect(p).connect(bus[cat]);
    } else {
      lp.connect(bus[cat]);
    }
    const item = { g, lp, p, send, at, vol, range, wet: o.wet ?? 0.35 };
    occlude(item, true);
    return item;
  }

  function occlude(item, first = false) {
    if (!item.at) return;
    const d = Math.hypot(item.at[0] - lis.x, item.at[2] - lis.z);
    const oc = occlusion ? occlusion(item.at[0], item.at[2]) : { gain: 1, cutoff: 20000 };
    const air = 20000 - Math.min(1, d / 30) * 14000;                // far sounds lose their top end
    const gain = item.vol * oc.gain * fadeAt(d, item.range);
    const cut = Math.max(200, Math.min(oc.cutoff, air));
    const wet = item.wet * (0.6 + Math.min(1, d / item.range) * 0.8) * (oc.gain < 0.9 ? 1.4 : 1);
    const t = ctx.currentTime, k = first ? 0.005 : 0.08;
    item.g.gain.setTargetAtTime(gain, t, k);
    item.lp.frequency.setTargetAtTime(cut, t, k);
    item.send.gain.setTargetAtTime(wet, t, k);
  }

  function play(name, at = null, o = {}) {
    if (deaf) { if (onRipple && at && !o.noRipple) onRipple(at, o.label || ""); return; }
    if (!ctx) return;
    if (name === "checkpoint") { music.stinger("checkpoint"); return; }
    if (name === "level_done") { music.stinger("done"); return; }
    if (name === "level_start") music.stinger("start");
    if (name === "fall" && !at) music.stinger("fall");
    const fn = SOUNDS[name] || (name.startsWith("tone:") ? toneSound(name) : null);
    if (!fn) return;
    if (at) {
      const d = Math.hypot(at[0] - lis.x, at[2] - lis.z);
      if (d > (o.range || 16) + 1) return;
    }
    const item = place(at, o);
    try { fn(ctx, item.g, o); } catch (e) { console.warn("Senseless sound", name, e); }
    setTimeout(() => { try { item.g.disconnect(); item.send.disconnect(); } catch { /* gone */ } }, 6000);
  }

  function loop(name, at = null, o = {}) {
    if (deaf || !ctx) return () => {};
    if (name === "ambience") {
      amb.start(o.palette || "works", o.level || null);
      room.set(o.palette || "works");
      music.start(o.palette || "works");
      return () => { amb.stop(); music.stop(); };
    }
    if (name === "alarm") name = "alarm_loop";
    const fn = SOUNDS[name];
    if (!fn) return () => {};
    const item = place(at, o);
    let stop = () => {};
    try { stop = fn(ctx, item.g, o) || (() => {}); } catch (e) { console.warn("Senseless loop", name, e); }
    const rec = { item, stop };
    loops.add(rec);
    return () => { if (!loops.has(rec)) return; loops.delete(rec); stop(); setTimeout(() => { try { item.g.disconnect(); item.send.disconnect(); } catch { /* gone */ } }, 2500); };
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
    const ms = performance.now();
    if (ms - lastOcc > 100) { lastOcc = ms; for (const rec of loops) occlude(rec.item); }   // walls: 10 times a second is plenty
  }

  function ui(name) {
    if (deaf || !ctx) return;
    const u = UI[name];
    if (!u || !clip(ctx, bus.ui, u[0], { gain: u[1], rate: u[2], jitter: 0.02 })) {
      if (name !== "hover") { const t = ctx.currentTime; env(ctx, osc(ctx, "sine", name === "error" ? 220 : 880, t, 0.05), t, 0.002, 0.08, 0, 0.05).connect(bus.ui); }
    }
  }

  function stopAll() {
    for (const rec of [...loops]) { loops.delete(rec); rec.stop(); }
    if (amb) amb.stop();
    if (music) music.stop(0.6);
  }

  return {
    start, setVolume, setMix, getMix: () => ({ ...mix }), play, loop, listener, ui, stopAll,
    duckMusic: on => music && music.duck(on),
    get ctx() { return ctx; }, get ready() { return !!ctx; }, get _out() { return limiter; },   // _out: tests listen here
  };
}

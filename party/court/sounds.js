// ACE Kangaroo Court sound: recorded hits from the ACE Senseless sound sheet (Kenney, CC0: ../senseless/audio/) for the
// gavel, footsteps, cards and stamps, plus sounds made here in the browser: the gallery's murmur, gasps and laughs,
// the Objection! sting, the verdict drum roll and chords. Nothing third-party beyond the CC0 sheet.
const SHEET = "../senseless/audio/sprite.ogg?v=20261223", MAP = "../senseless/audio/sprite.json?v=20261223";

export function makeSounds() {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, buf = null, groups = {}, out = null, sfx = null, amb = null, murmur = null, noise = null;
  let vol = 1;

  async function start() {
    if (ctx) { await ctx.resume().catch(() => {}); return; }
    ctx = new AC();
    await ctx.resume().catch(() => {});
    out = ctx.createGain(); out.gain.value = vol; out.connect(ctx.destination);
    sfx = ctx.createGain(); sfx.gain.value = 0.9; sfx.connect(out);
    amb = ctx.createGain(); amb.gain.value = 0.0; amb.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    roomTone();
    try {
      const [j, a] = await Promise.all([fetch(MAP).then(r => r.json()), fetch(SHEET).then(r => r.arrayBuffer())]);
      groups = j.groups || {};
      buf = await ctx.decodeAudioData(a);
    } catch (e) { console.warn("Court sounds:", e); }
  }

  // the gallery: a soft, always-on murmur (filtered noise with slow swells), louder in the gaps
  function roomTone() {
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 520; bp.Q.value = 0.7;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1400;
    const g = ctx.createGain(); g.gain.value = 0.05;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lg = ctx.createGain(); lg.gain.value = 0.025;
    lfo.connect(lg).connect(g.gain);
    src.connect(bp).connect(lp).connect(g).connect(amb);
    src.start(); lfo.start();
    murmur = g;
    amb.gain.setTargetAtTime(0.5, ctx.currentTime, 1.5);
  }

  function hit(group, { vol: v = 1, rate = 1, at = 0 } = {}) {
    if (!ctx || !buf || !groups[group]) return;
    const list = groups[group], [o, len] = list[Math.floor(Math.random() * list.length)];
    const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    const g = ctx.createGain(); g.gain.value = v;
    s.connect(g).connect(sfx);
    s.start(ctx.currentTime + at, o, len);
  }

  function tone(f, { dur = 0.3, type = "sine", v = 0.1, at = 0, f2 = 0, attack = 0.01 } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(sfx); o.start(t); o.stop(t + dur + 0.05);
  }

  function hiss({ dur = 0.5, v = 0.2, f = 900, f2 = 0, q = 0.8, at = 0, type = "bandpass", attack = 0.02 } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const s = ctx.createBufferSource(); s.buffer = noise;
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur); fl.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  // a brassy chord: detuned saws through a lowpass that opens
  function brass(freqs, { dur = 0.9, v = 0.05, at = 0 } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(400, t); lp.frequency.exponentialRampToValueAtTime(2600, t + 0.12); lp.frequency.exponentialRampToValueAtTime(900, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lp.connect(g).connect(sfx);
    for (const f of freqs) for (const d of [-6, 6]) {
      const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = d;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
    }
  }

  const SOUNDS = {
    gavel: () => { hit("wood_medium", { vol: 1, rate: 0.72 }); hit("plank", { vol: 0.5, rate: 0.8 }); },
    gavel3: () => { for (let i = 0; i < 3; i++) { hit("wood_medium", { vol: 1, rate: 0.72, at: i * 0.32 }); hit("plank", { vol: 0.45, rate: 0.8, at: i * 0.32 }); } },
    step: () => hit("step_wood", { vol: 0.35 }),
    card: () => { hit("woosh", { vol: 0.35, rate: 1.3 }); hit("soft_medium", { vol: 0.8, at: 0.12 }); },
    stamp: () => { hit("soft_heavy", { vol: 1, rate: 0.85 }); hit("wood_medium", { vol: 0.5, rate: 0.6 }); },
    objection: () => { hit("plate_heavy", { vol: 0.6, rate: 0.7 }); brass([233, 349, 466], { dur: 1.0, v: 0.05 }); hiss({ dur: 0.9, v: 0.16, f: 700, f2: 300, at: 0.05 }); },
    sustained: () => { brass([392, 494, 587], { dur: 0.6, v: 0.04 }); },
    overruled: () => { brass([311, 370], { dur: 0.7, v: 0.04 }); tone(160, { dur: 0.5, type: "triangle", v: 0.08, f2: 110 }); },
    nod: () => { tone(880, { dur: 0.25, type: "triangle", v: 0.06 }); tone(1320, { dur: 0.3, type: "triangle", v: 0.04, at: 0.07 }); },
    gasp: () => { hiss({ dur: 1.1, v: 0.28, f: 1500, f2: 2600, q: 0.6, attack: 0.08 }); },
    laugh: () => { for (let i = 0; i < 9; i++) hiss({ dur: 0.18, v: 0.12 + Math.random() * 0.08, f: 600 + Math.random() * 500, q: 3, at: i * 0.14 + Math.random() * 0.05 }); },
    murmurUp: () => { if (murmur) { const t = ctx.currentTime; murmur.gain.cancelScheduledValues(t); murmur.gain.setTargetAtTime(0.16, t, 0.2); murmur.gain.setTargetAtTime(0.05, t + 2.2, 1.2); } },
    drumroll: () => { for (let i = 0; i < 28; i++) hiss({ dur: 0.09, v: 0.05 + i * 0.004, f: 180, q: 1.5, type: "lowpass", at: i * 0.075 }); tone(65, { dur: 2.2, type: "sine", v: 0.12, attack: 1.6 }); },
    guilty: () => { hit("lowboom", { vol: 0.9 }); brass([131, 156, 196], { dur: 1.6, v: 0.06 }); },
    notguilty: () => { brass([262, 330, 392, 523], { dur: 1.4, v: 0.05 }); tone(1047, { dur: 0.9, type: "triangle", v: 0.05, at: 0.2 }); },
    // the crowd buttons: a short ripple of claps (sharp noise bursts) and a low "booo" from a few voices
    clap: () => { for (let i = 0; i < 7; i++) hiss({ dur: 0.06, v: 0.16 + Math.random() * 0.08, f: 1500 + Math.random() * 900, q: 1.2, attack: 0.003, at: i * 0.11 + Math.random() * 0.04 }); },
    boo: () => { for (const f of [150, 178, 205]) tone(f + Math.random() * 12, { dur: 0.9, type: "sawtooth", v: 0.022, f2: f * 0.82, attack: 0.12 }); hiss({ dur: 0.8, v: 0.05, f: 420, q: 2, attack: 0.1 }); },
    cheer: () => { for (let i = 0; i < 16; i++) hiss({ dur: 0.35, v: 0.1, f: 900 + Math.random() * 1200, q: 2, at: i * 0.07 }); },
    tick: () => hit("ui_tick", { vol: 0.5 }),
    click: () => hit("ui_click", { vol: 0.6 }),
    open: () => hit("ui_open", { vol: 0.5 }),
    door: () => hit("rpg_door_close", { vol: 0.4 }),
    chime: () => { tone(660, { dur: 0.5, type: "triangle", v: 0.06 }); tone(990, { dur: 0.6, type: "triangle", v: 0.05, at: 0.1 }); },
  };

  return {
    start,
    play(name) { try { SOUNDS[name] && SOUNDS[name](); } catch (e) { /* nice to have */ } },
    setVolume(v) { vol = v; if (out) out.gain.setTargetAtTime(v, ctx.currentTime, 0.05); },
    get ctx() { return ctx; },
    stop() { try { ctx && ctx.close(); } catch { /* gone */ } ctx = null; },
  };
}

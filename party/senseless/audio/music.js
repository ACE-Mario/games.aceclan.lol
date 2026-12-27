// ACE Senseless music: a slow score made in the browser while you play. Soft pads that change chord every ~15 s,
// a low drone, and a few far-off glass notes, in a different key and mood for each kind of place. It stays quiet and
// sparse on purpose: the blind player plays by ear, so the music must never cover a footstep or a knock.
// Plus short stingers (level start, checkpoint, level clear, someone fell) on the same instruments.
//
//   const m = makeMusic(ctx, musicBus, stingerBus);  m.start("works"); m.stop(); m.stinger("checkpoint");

import { impulse } from "./space.js?v=20261223s";

const MOODS = {
  //        root (Hz)  scale (semitones)          chords (scale degrees, roots)   pad cutoff  bell octave  chord s
  works:  { root: 146.83, scale: [0, 2, 3, 5, 7, 9, 10], chords: [0, 5, 3, 4, 0, 6, 3, 4], cut: 900, bell: 2, len: 15 },  // D dorian, warm
  vault:  { root: 123.47, scale: [0, 2, 3, 5, 7, 8, 10], chords: [0, 5, 2, 6, 0, 3, 5, 4], cut: 1300, bell: 3, len: 17 }, // B minor, cold
  garden: { root: 174.61, scale: [0, 2, 4, 6, 7, 9, 11], chords: [0, 1, 5, 4, 0, 3, 1, 4], cut: 1500, bell: 2, len: 13 }, // F lydian, airy
  deep:   { root: 130.81, scale: [0, 1, 3, 5, 7, 8, 10], chords: [0, 1, 0, 6, 0, 5, 1, 0], cut: 650, bell: 2, len: 19 },  // C phrygian, low
  lobby:  { root: 146.83, scale: [0, 2, 4, 7, 9, 11, 14], chords: [0, 3, 5, 4], cut: 1100, bell: 2, len: 12 },
};

const LEVEL = 0.28;   // the score sits well under the game: footsteps and knocks must always win
const hz = (root, semis) => root * Math.pow(2, semis / 12);

export function makeMusic(ctx, out, stingOut) {
  const bus = ctx.createGain(); bus.gain.value = 0;
  bus.connect(out);
  // pads and glass notes play into `bus` (faded in/out, LEVEL), stingers straight into stingOut
  // its own big soft hall (music lives "everywhere", not in the room you're in)
  const ir = impulse(ctx, { decay: 5.5, bright: 0.35, pre: 0.03, early: 0, wet: 1, width: 1 });
  const hall = ctx.createConvolver(); hall.buffer = ir;            // the score's own (follows the music volume)
  const hallOut = ctx.createGain(); hallOut.gain.value = 0.55;
  hall.connect(hallOut).connect(bus);
  const hallS = ctx.createConvolver(); hallS.buffer = ir;          // the stingers' (on their own bus)
  const stingHall = ctx.createGain(); stingHall.gain.value = 0.5;
  hallS.connect(stingHall).connect(stingOut);
  const hallFor = dest => dest === stingOut ? hallS : hall;

  let mood = MOODS.works, timer = null, step = 0, running = false;

  function voice(dest, f, t, len, gain, cut) {
    // two detuned triangles + a sine, low-passed with a slow breathing filter
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = cut; lp.Q.value = 0.4;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + Math.random() * 0.06;
    const lg = ctx.createGain(); lg.gain.value = cut * 0.35;
    lfo.connect(lg).connect(lp.frequency);
    const oscs = [["triangle", -7], ["triangle", 6], ["sine", 0]].map(([type, cents]) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = cents + (Math.random() * 4 - 2);
      o.connect(lp); return o;
    });
    const atk = Math.min(4, len * 0.3), rel = Math.min(6, len * 0.45);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + atk);
    g.gain.setValueAtTime(gain, t + len - 0.01);
    g.gain.linearRampToValueAtTime(0.0001, t + len + rel);
    lp.connect(g).connect(dest);
    const sendG = ctx.createGain(); sendG.gain.value = 0.7; g.connect(sendG).connect(hallFor(dest));
    for (const o of [...oscs, lfo]) { o.start(t); o.stop(t + len + rel + 0.1); }
    oscs[0].onended = () => { try { g.disconnect(); sendG.disconnect(); } catch { /* gone */ } };
  }

  function glass(dest, f, t, gain, pan = 0, len = 3) {
    // a far-off glass bell: sine + two inharmonic partials, all through the hall
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    const g = ctx.createGain(); g.gain.value = 1;
    for (const [mul, a, d] of [[1, 1, len], [2.76, 0.28, len * 0.4], [5.4, 0.08, len * 0.18]]) {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f * mul;
      const e = ctx.createGain();
      e.gain.setValueAtTime(0.0001, t);
      e.gain.exponentialRampToValueAtTime(gain * a, t + 0.008);
      e.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(e).connect(g); o.start(t); o.stop(t + d + 0.05);
    }
    g.connect(p).connect(dest);
    const s = ctx.createGain(); s.gain.value = 0.9; p.connect(s).connect(hallFor(dest));
    setTimeout(() => { try { g.disconnect(); p.disconnect(); s.disconnect(); } catch { /* gone */ } }, (t - ctx.currentTime + len + 1) * 1000);
  }

  function chordNotes(deg) {
    const sc = mood.scale, n = sc.length;
    const pick = k => { const i = deg + k; return sc[((i % n) + n) % n] + 12 * Math.floor(i / n); };
    return [pick(0), pick(2), pick(4), pick(6)];
  }

  function bar() {
    if (!running) return;
    const t = ctx.currentTime + 0.1, len = mood.len;
    const deg = mood.chords[step % mood.chords.length];
    const notes = chordNotes(deg);
    // pad: 3 or 4 notes, spread over two octaves
    notes.forEach((s, i) => { if (i < 3 || step % 2) voice(bus, hz(mood.root, s - (i === 0 ? 12 : 0)), t, len, i === 0 ? 0.05 : 0.035, mood.cut); });
    // drone on the root, an octave or two down, every other chord
    if (step % 2 === 0) voice(bus, hz(mood.root, -24), t, len * 2, 0.06, 300);
    // a few far glass notes from the chord + scale, at random times in this chord
    const count = 1 + Math.floor(Math.random() * 3);
    for (let k = 0; k < count; k++) {
      const s = notes[Math.floor(Math.random() * notes.length)] + 12 * mood.bell;
      glass(bus, hz(mood.root, s), t + 1.5 + Math.random() * (len - 3), 0.025 + Math.random() * 0.02, Math.random() * 1.4 - 0.7, 3.5);
    }
    step++;
    timer = setTimeout(bar, len * 1000);
  }

  function start(palette = "works") {
    mood = MOODS[palette] || MOODS.works;
    const t = ctx.currentTime;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setTargetAtTime(LEVEL, t, 3);
    if (running) return;
    running = true; step = 0;
    bar();
  }
  function stop(fade = 2.5) {
    running = false;
    clearTimeout(timer);
    bus.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
  }
  function duck(on) { bus.gain.setTargetAtTime(on ? LEVEL * 0.35 : (running ? LEVEL : 0), ctx.currentTime, on ? 0.15 : 1.2); }

  function stinger(kind) {
    const t = ctx.currentTime + 0.02, r = mood.root, sc = mood.scale;
    if (kind === "checkpoint") {
      glass(stingOut, hz(r, 12 * 2 + sc[4]), t, 0.12, -0.2, 2.4);
      glass(stingOut, hz(r, 12 * 3), t + 0.16, 0.1, 0.2, 2.8);
      voice(stingOut, hz(r, sc[4]), t, 1.2, 0.03, 1400);
      voice(stingOut, hz(r, 12), t, 1.2, 0.03, 1400);
    } else if (kind === "done") {
      [0, sc[2], sc[4], 12, 12 + sc[2]].forEach((n, i) => glass(stingOut, hz(r, 24 + n), t + i * 0.13, 0.11, -0.5 + i * 0.25, 3));
      for (const s of [0, sc[2], sc[4], 12]) voice(stingOut, hz(r, s), t + 0.3, 2.2, 0.035, 1800);
      voice(stingOut, hz(r, -12), t + 0.3, 3, 0.05, 400);
    } else if (kind === "start") {
      voice(stingOut, hz(r, -12), t, 2.5, 0.035, 500);
      voice(stingOut, hz(r, sc[4] - 12), t + 0.4, 2.2, 0.03, 700);
      glass(stingOut, hz(r, 24), t + 1.2, 0.06, 0, 3.5);
    } else if (kind === "fall") {
      voice(stingOut, hz(r, sc[1] - 12), t, 0.9, 0.035, 800);
      voice(stingOut, hz(r, -12), t, 0.9, 0.035, 800);
    }
  }

  return { start, stop, duck, stinger, get playing() { return running; } };
}

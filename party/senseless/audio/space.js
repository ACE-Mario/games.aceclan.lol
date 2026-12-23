// ACE Senseless room acoustics: a reverb made in the browser for each kind of place (no files).
// Each space has early reflections (the first bounces off nearby walls, which is what tells the ears "small concrete
// room" vs "big tank") and a tail that gets darker as it fades, like real rooms where walls swallow the highs first.

export const SPACES = {
  //            tail (s)  bright 0-1  pre-delay  early taps  wet level  width
  works:  { decay: 1.7, bright: 0.45, pre: 0.012, early: 6, wet: 0.30, width: 0.8 },   // warm concrete halls
  vault:  { decay: 2.6, bright: 0.70, pre: 0.018, early: 8, wet: 0.34, width: 0.9 },   // hard steel, ringing
  garden: { decay: 1.3, bright: 0.80, pre: 0.020, early: 5, wet: 0.26, width: 1.0 },   // glass roof, plants soak it up
  deep:   { decay: 3.4, bright: 0.32, pre: 0.026, early: 9, wet: 0.40, width: 1.0 },   // long flooded tunnels
  lobby:  { decay: 1.0, bright: 0.50, pre: 0.008, early: 4, wet: 0.18, width: 0.7 },
};

/** Build a stereo impulse response for a space. */
export function impulse(ctx, sp) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * (sp.decay + sp.pre + 0.1));
  const ir = ctx.createBuffer(2, len, sr);
  const pre = Math.floor(sp.pre * sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    // early reflections: a handful of clear taps in the first ~60 ms, alternating sides
    let seed = ch * 7919 + 17;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let k = 0; k < sp.early; k++) {
      const at = pre + Math.floor((0.004 + rnd() * 0.055) * sr);
      const amp = (0.55 - k * 0.04) * (rnd() < 0.5 ? -1 : 1) * (ch === (k & 1) ? 1 : sp.width * 0.7);
      if (at < len) d[at] += amp;
    }
    // diffuse tail: noise, decaying exponentially, run through a low-pass that closes as time goes on
    let lp = 0;
    const tau = sp.decay / 6.9;                    // -60 dB at `decay`
    for (let i = pre; i < len; i++) {
      const tt = (i - pre) / sr;
      const env = Math.exp(-tt / tau) * Math.min(1, tt / 0.012);
      const cut = sp.bright * Math.exp(-tt * (1.6 - sp.bright)) + 0.03;   // 0..1 one-pole coefficient
      lp += (Math.random() * 2 - 1 - lp) * Math.min(1, cut);
      d[i] += lp * env * 0.55;
    }
  }
  return ir;
}

/**
 * A reverb bus you can switch between spaces with a crossfade.
 * const room = makeRoom(ctx, outNode); room.input (send here); room.set("deep");
 */
export function makeRoom(ctx, out) {
  const input = ctx.createGain();
  const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 140;   // no muddy low-end in the tail
  input.connect(hp);
  let cur = null, name = null;
  function set(nm) {
    const sp = SPACES[nm] || SPACES.works;
    if (nm === name) return;
    name = nm;
    const conv = ctx.createConvolver();
    conv.buffer = impulse(ctx, sp);
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(sp.wet, t + 0.8);
    hp.connect(conv).connect(g).connect(out);
    if (cur) {
      const old = cur;
      old.g.gain.setTargetAtTime(0.0001, t, 0.25);
      setTimeout(() => { try { hp.disconnect(old.conv); old.g.disconnect(); } catch { /* gone */ } }, 2000);
    }
    cur = { conv, g, sp };
  }
  set("works");
  return { input, set, get space() { return cur ? cur.sp : SPACES.works; }, get name() { return name; } };
}

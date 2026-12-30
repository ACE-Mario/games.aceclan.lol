// Card Room sounds, made live in the browser (no sound files): a soft card flick when cards are dealt or land, a short
// chip clack when points go into a bet or the pot, a riffle when a new hand is shuffled, and a quiet two-note chime when
// it's your turn. Everything plays through the Hangout's own sound (hangout/audio.js), so the Effects slider in Settings
// and Mute work, and a table across the room is quieter (and to the left or right) than the one you sit at.
// Nothing loops, nothing crackles: each sound is a short noise or tone that fades out.

export function makeCardSound() {
  const H = () => window.hangout || null;
  const A = () => (H() && H().audio) || null;
  const C = () => { const a = A(); return a && a.ctx; };             // null until the browser lets sound start

  /** How loud and how far left/right a sound at (x, z) is from you: fades to nothing about 16 m away. */
  function place(x, z, reach = 16) {
    const h = H(), p = h && h.player, cam = h && h.cam;
    if (!p || x == null) return { g: 1, pan: 0 };
    const dx = x - p.x, dz = z - p.z, dist = Math.hypot(dx, dz);
    const yaw = cam ? cam.yaw : 0;
    const pan = dist > 0.4 ? Math.max(-1, Math.min(1, (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / dist)) * 0.7 : 0;
    const f = Math.max(0, 1 - dist / reach);
    return { g: f * f, pan };
  }
  /** The output for one sound: its volume and pan, into the Hangout's effects bus. */
  function out(ctx, gain, pan) {
    const g = ctx.createGain();
    g.gain.value = gain;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(A().sfxOut); }
    else g.connect(A().sfxOut);
    return g;
  }
  /** A short burst of filtered noise (the hiss of a card, the click of a chip). */
  function burst(ctx, dest, t, { type = "bandpass", f = 2000, f2 = null, q = 1, a = 0.002, len = 0.05, peak = 0.3 }) {
    if (!A().noiseBuffer) return;
    const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = A().noiseBuffer;
    fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + len);
    s.connect(fl); fl.connect(g); g.connect(dest);
    s.start(t, Math.random() * 0.8); s.stop(t + a + len + 0.05);
  }
  /** A short tone. */
  function ping(ctx, dest, t, { type = "sine", f = 440, a = 0.003, len = 0.1, peak = 0.2 }) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + len);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + a + len + 0.05);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);

  return {
    /** n cards dealt or moved at a table at (x, z), one flick every `gap` seconds (capped so a big deal isn't a buzz). */
    cards(x, z, n = 1, gap = 0.07) {
      const ctx = C(); if (!ctx || n <= 0) return;
      const { g, pan } = place(x, z);
      if (g < 0.02) return;
      const dest = out(ctx, 0.5 * g, pan);
      const t0 = ctx.currentTime + 0.02;
      for (let i = 0; i < Math.min(n, 10); i++) burst(ctx, dest, t0 + i * gap, { type: "bandpass", f: rnd(3000, 4200), f2: rnd(1400, 1900), q: 0.9, len: 0.06, peak: 0.22 });
    },
    /** Chips going into a stack: a few quick clacks. */
    chips(x, z, n = 3) {
      const ctx = C(); if (!ctx) return;
      const { g, pan } = place(x, z);
      if (g < 0.02) return;
      const dest = out(ctx, 0.55 * g, pan);
      const t0 = ctx.currentTime + 0.02;
      for (let i = 0; i < Math.min(Math.max(1, n), 6); i++) {
        const t = t0 + i * rnd(0.035, 0.06);
        burst(ctx, dest, t, { type: "bandpass", f: rnd(4800, 6200), q: 6, len: 0.025, peak: 0.25 });
        ping(ctx, dest, t, { type: "triangle", f: rnd(2300, 2900), len: 0.04, peak: 0.04 });
      }
    },
    /** A new hand: the deck being riffled. */
    shuffle(x, z) {
      const ctx = C(); if (!ctx) return;
      const { g, pan } = place(x, z);
      if (g < 0.02) return;
      const dest = out(ctx, 0.4 * g, pan);
      const t0 = ctx.currentTime + 0.02;
      for (let i = 0; i < 16; i++) burst(ctx, dest, t0 + i * 0.022 + rnd(0, 0.008), { type: "highpass", f: rnd(2500, 3500), q: 0.7, len: 0.018, peak: 0.12 });
    },
    /** Your turn: two soft notes (no bell, no buzz). */
    turn() {
      const ctx = C(); if (!ctx) return;
      const dest = out(ctx, 0.5, 0);
      const t0 = ctx.currentTime + 0.02;
      ping(ctx, dest, t0, { f: 659, a: 0.02, len: 0.6, peak: 0.12 });
      ping(ctx, dest, t0 + 0.12, { f: 880, a: 0.02, len: 0.6, peak: 0.1 });
    },
  };
}

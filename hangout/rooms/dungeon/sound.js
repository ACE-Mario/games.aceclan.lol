// Sounds for the Walk-in Dungeon, all made live in the browser (no sound files, no licensed audio): footsteps that
// change with what you walk on (stone, wood, grass, dirt, gravel, rugs, water), doors that creak and thud, traps that
// snap and clang, dice that clack where they land, a fight drum when initiative starts, a soft chime on your turn, and
// the room itself: a low cave hum, slow wind, the odd drip, and the quiet hush of torches when you stand near one.
// No crackle anywhere (the person asked for none), and nothing that flutters: everything swells and fades smoothly.
//
// It plays through the Hangout's own sound (hangout/audio.js), so the Music and Effects sliders in Settings work.

export function makeDungeonSound(engine) {
  const A = () => (engine && engine.audio) || null;
  const C = () => A() && A().ctx;                    // null until the browser lets sound start (after a click or key)
  let amb = null;                                     // the room's ambience nodes while you're in the level
  let dripT = 2;

  // ---- where a sound is, for left/right and distance ---------------------------------------------------------------
  function place(x, z, reach = 18) {
    const p = engine && engine.player, cam = engine && engine.cam;
    if (!p || x == null) return { g: 1, pan: 0 };
    const dx = x - p.x, dz = z - p.z, dist = Math.hypot(dx, dz);
    const yaw = cam ? cam.yaw : 0;
    const pan = dist > 0.3 ? Math.max(-1, Math.min(1, (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / dist)) * 0.8 : 0;
    const f = Math.max(0, 1 - dist / reach);
    return { g: f * f, pan };
  }
  function out(ctx, gain, pan, to) {
    const g = ctx.createGain();
    g.gain.value = gain;
    let node = g;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); node = p; }
    node.connect(to || A().sfxOut);
    return g;
  }

  // ---- building blocks ------------------------------------------------------------------------------------------
  function burst(ctx, dest, t, { type = "bandpass", f = 2000, f2 = null, q = 1, a = 0.002, len = 0.05, peak = 0.3 }) {
    const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = A().noiseBuffer;
    fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + len);
    s.connect(fl); fl.connect(g); g.connect(dest);
    s.start(t, Math.random() * 1.5); s.stop(t + a + len + 0.05);
  }
  function ping(ctx, dest, t, { type = "sine", f = 440, f2 = null, a = 0.002, len = 0.1, peak = 0.2 }) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + len);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + a + len + 0.05);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---- footsteps --------------------------------------------------------------------------------------------------
  /** One footstep on a surface: vol 0..1 (already quieter for far-away people), pan -1..1, soft = crouching. */
  function step(surface, vol, pan, soft) {
    const ctx = C();
    if (!ctx || vol < 0.004) return;
    // soft surfaces are quieter by nature, so they get a lift to sit level with stone and wood
    const lift = { grass: 1.9, dirt: 1.8, gravel: 1.7, rug: 1.8, water: 1.8 }[surface] || 1;
    const d = out(ctx, vol * (soft ? 0.45 : 1) * 0.9 * lift, pan), t = ctx.currentTime + 0.005;
    switch (surface) {
      case "wood":                                    // a hollow knock on boards
        ping(ctx, d, t, { type: "triangle", f: rnd(150, 190), f2: 110, len: 0.09, peak: 0.22 });
        burst(ctx, d, t, { f: rnd(700, 950), q: 1.4, len: 0.04, peak: 0.16 });
        break;
      case "grass":                                   // a soft swish
        burst(ctx, d, t, { type: "highpass", f: rnd(2600, 3400), a: 0.02, len: 0.11, peak: 0.07 });
        burst(ctx, d, t + 0.01, { f: 900, q: 0.6, a: 0.01, len: 0.06, peak: 0.05 });
        break;
      case "dirt":                                    // a dull crunch
        burst(ctx, d, t, { type: "lowpass", f: rnd(700, 950), a: 0.004, len: 0.07, peak: 0.24 });
        burst(ctx, d, t + 0.008, { f: 3200, q: 1.2, len: 0.03, peak: 0.05 });
        break;
      case "gravel":                                  // little stones shifting
        burst(ctx, d, t, { type: "lowpass", f: 800, len: 0.05, peak: 0.15 });
        for (let i = 0; i < 5; i++) burst(ctx, d, t + i * rnd(0.01, 0.022), { type: "highpass", f: rnd(3000, 5200), len: 0.012, peak: rnd(0.05, 0.11) });
        break;
      case "rug":                                     // muffled
        burst(ctx, d, t, { type: "lowpass", f: 480, a: 0.008, len: 0.06, peak: 0.16 });
        break;
      case "water": {                                 // a splash, and a bubble or two
        burst(ctx, d, t, { f: 700, f2: 2600, q: 0.9, a: 0.01, len: 0.16, peak: 0.2 });
        burst(ctx, d, t + 0.03, { type: "highpass", f: 4000, a: 0.02, len: 0.12, peak: 0.05 });
        ping(ctx, d, t + rnd(0.04, 0.09), { f: rnd(500, 800), f2: rnd(1100, 1500), len: 0.05, peak: 0.05 });
        break;
      }
      case "hot":                                     // stone that hisses (lava squares)
        stoneStep(ctx, d, t);
        burst(ctx, d, t + 0.02, { type: "highpass", f: 5000, a: 0.05, len: 0.35, peak: 0.04 });
        break;
      default:
        stoneStep(ctx, d, t);
    }
  }
  function stoneStep(ctx, d, t) {                    // a hard heel on flagstones, with a low thump
    burst(ctx, d, t, { f: rnd(1700, 2500), q: 1.6, len: 0.04, peak: 0.2 });
    burst(ctx, d, t + 0.012, { f: rnd(3800, 4600), q: 2, len: 0.02, peak: 0.06 });
    ping(ctx, d, t, { f: rnd(85, 105), f2: 55, len: 0.06, peak: 0.25 });
  }

  // ---- doors -----------------------------------------------------------------------------------------------------
  function creak(ctx, d, t, len, from, to) {
    const o = ctx.createOscillator(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(from, t);
    o.frequency.linearRampToValueAtTime((from + to) / 2 + 8, t + len * 0.5);
    o.frequency.linearRampToValueAtTime(to, t + len);
    bp.type = "bandpass"; bp.frequency.value = 1100; bp.Q.value = 6;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.45, t + len * 0.25);
    g.gain.linearRampToValueAtTime(0.32, t + len * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(bp); bp.connect(g); g.connect(d);
    o.start(t); o.stop(t + len + 0.05);
  }
  function thud(ctx, d, t, peak = 0.4) {
    ping(ctx, d, t, { f: 90, f2: 45, len: 0.25, peak });
    burst(ctx, d, t, { type: "lowpass", f: 500, len: 0.12, peak: peak * 0.6 });
  }
  /** A door starts to open or shut at (x, z). */
  function door(open, x, z) {
    const ctx = C();
    if (!ctx) return;
    const p = place(x, z, 22);
    if (p.g < 0.01) return;
    const d = out(ctx, p.g, p.pan), t = ctx.currentTime + 0.01;
    if (open) { creak(ctx, d, t, 0.85, rnd(68, 78), rnd(104, 118)); burst(ctx, d, t, { f: 3000, q: 3, len: 0.02, peak: 0.12 }); }
    else creak(ctx, d, t, 0.5, rnd(110, 120), rnd(80, 88));
  }
  /** The door has swung shut: a heavy thud and the latch. */
  function doorShut(x, z) {
    const ctx = C();
    if (!ctx) return;
    const p = place(x, z, 24);
    if (p.g < 0.01) return;
    const d = out(ctx, p.g, p.pan), t = ctx.currentTime + 0.005;
    thud(ctx, d, t, 0.45);
    burst(ctx, d, t + 0.07, { f: 3400, q: 4, len: 0.02, peak: 0.12 });
  }

  // ---- traps and things giving way -----------------------------------------------------------------------------------
  function trap(kind) {
    const ctx = C();
    if (!ctx) return;
    const d = out(ctx, 0.9, 0), t = ctx.currentTime + 0.01;
    if (kind === "crash") {                           // a floor or wall giving way: a long low rumble with falling stone
      burst(ctx, d, t, { type: "lowpass", f: 260, a: 0.05, len: 1.4, peak: 0.45 });
      for (let i = 0; i < 6; i++) thud(ctx, d, t + 0.1 + i * rnd(0.12, 0.2), 0.3 - i * 0.03);
      return;
    }
    // a snap, a metal clang that rings out, and a rush of air
    burst(ctx, d, t, { type: "highpass", f: 5000, len: 0.015, peak: 0.35 });
    for (const [f, peak, len] of [[523, 0.1, 0.9], [1187, 0.07, 0.7], [1793, 0.05, 0.5], [2550, 0.03, 0.35]]) ping(ctx, d, t + 0.02, { f: f * rnd(0.98, 1.02), len, peak });
    burst(ctx, d, t + 0.03, { f: 600, f2: 2400, q: 0.8, a: 0.03, len: 0.3, peak: 0.12 });
  }

  // ---- dice ----------------------------------------------------------------------------------------------------------
  /** A die hits the floor at (x, z), speed in m/s. */
  function dieHit(x, z, speed) {
    const ctx = C();
    if (!ctx) return;
    const p = place(x, z, 20), v = Math.min(1, speed / 6);
    if (p.g * v < 0.01) return;
    const d = out(ctx, p.g * (0.2 + v * 0.55), p.pan), t = ctx.currentTime + 0.003;
    burst(ctx, d, t, { type: "highpass", f: rnd(3500, 5000), len: 0.012, peak: 0.25 });
    ping(ctx, d, t, { f: rnd(2200, 3600), len: 0.035, peak: 0.08 });
    ping(ctx, d, t, { f: rnd(380, 520), len: 0.03, peak: 0.12 });
  }

  // ---- fight cues ----------------------------------------------------------------------------------------------------
  /** Initiative starts: one big drum and a low horn swelling under it. */
  function fightStart() {
    const ctx = C();
    if (!ctx) return;
    const d = out(ctx, 0.8, 0), t = ctx.currentTime + 0.02;
    ping(ctx, d, t, { f: 70, f2: 38, len: 1.1, peak: 0.6 });
    burst(ctx, d, t, { type: "lowpass", f: 300, len: 0.4, peak: 0.25 });
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = "sawtooth"; o.frequency.value = 73.4;
    f.type = "lowpass"; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(900, t + 1.2);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.12, t + 0.6); g.gain.linearRampToValueAtTime(0.0001, t + 2.2);
    o.connect(f); f.connect(g); g.connect(d); o.start(t); o.stop(t + 2.3);
  }
  /** It's your turn: two soft bell notes. */
  function yourTurn() {
    const ctx = C();
    if (!ctx) return;
    const d = out(ctx, 0.7, 0), t = ctx.currentTime + 0.02;
    ping(ctx, d, t, { f: 784, len: 0.9, peak: 0.12 });
    ping(ctx, d, t + 0.18, { f: 1175, len: 1.1, peak: 0.1 });
  }

  // ---- the room: hum, wind, drips, and the hush of torches ---------------------------------------------------------------
  function startAmbience(outdoor) {
    stopAmbience();
    const ctx = C();
    if (!ctx) return false;
    const t = ctx.currentTime, a = A();
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t); bus.gain.linearRampToValueAtTime(1, t + 4);       // everything fades in
    bus.connect(a.ambOut);
    const nodes = [];
    // a low cave hum: two sines a little apart, so it slowly swells and dips (no flutter)
    if (!outdoor) for (const f of [55, 55.35]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; g.gain.value = 0.05;
      o.connect(g); g.connect(bus); o.start(); nodes.push(o);
    }
    // wind: soft filtered noise that rises and falls very slowly
    const w = ctx.createBufferSource(), wf = ctx.createBiquadFilter(), wg = ctx.createGain();
    w.buffer = a.noiseBuffer; w.loop = true;
    wf.type = "bandpass"; wf.frequency.value = outdoor ? 700 : 380; wf.Q.value = 0.7;
    wg.gain.value = outdoor ? 0.05 : 0.035;
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 0.045; lg.gain.value = outdoor ? 0.035 : 0.025;
    lfo.connect(lg); lg.connect(wg.gain);
    const lfo2 = ctx.createOscillator(), lg2 = ctx.createGain();
    lfo2.frequency.value = 0.031; lg2.gain.value = 160;
    lfo2.connect(lg2); lg2.connect(wf.frequency);
    w.connect(wf); wf.connect(wg); wg.connect(bus);
    w.start(); lfo.start(); lfo2.start(); nodes.push(w, lfo, lfo2);
    // the hush of fire, louder near torches (its volume is set each frame from the nearest torch)
    const fsrc = ctx.createBufferSource(), ff = ctx.createBiquadFilter(), ff2 = ctx.createBiquadFilter(), fg = ctx.createGain();
    fsrc.buffer = a.noiseBuffer; fsrc.loop = true;
    ff.type = "lowpass"; ff.frequency.value = 900; ff2.type = "highpass"; ff2.frequency.value = 120;
    fg.gain.value = 0.0001;
    const fpan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    fsrc.connect(ff); ff.connect(ff2); ff2.connect(fg);
    if (fpan) { fg.connect(fpan); fpan.connect(bus); } else fg.connect(bus);
    fsrc.start(); nodes.push(fsrc);
    // drips echo: a short feedback delay only the drips go through
    const dl = ctx.createDelay(1), fb = ctx.createGain(), dlf = ctx.createBiquadFilter();
    dl.delayTime.value = 0.23; fb.gain.value = 0.35; dlf.type = "lowpass"; dlf.frequency.value = 2400;
    dl.connect(dlf); dlf.connect(fb); fb.connect(dl); dlf.connect(bus);
    amb = { bus, nodes, fire: fg, fpan, echo: dl, outdoor };
    return true;
  }
  function stopAmbience() {
    if (!amb) return;
    const ctx = C(), a = amb;
    amb = null;
    if (ctx) { const t = ctx.currentTime; a.bus.gain.cancelScheduledValues(t); a.bus.gain.setValueAtTime(a.bus.gain.value, t); a.bus.gain.linearRampToValueAtTime(0.0001, t + 1.5); }
    setTimeout(() => { for (const n of a.nodes) { try { n.stop(); } catch { /* done */ } } try { a.bus.disconnect(); } catch { /* gone */ } }, 1800);
  }
  /** Each frame while you're in the level: torches = [{x, z}] that are lit. */
  function tick(dt, torches) {
    const ctx = C();
    if (!amb || !ctx) return;
    let best = 0, pan = 0;
    for (const f of torches) {
      const p = place(f.x, f.z, f.big ? 10 : 7);
      if (p.g > best) { best = p.g; pan = p.pan; }
    }
    const t = ctx.currentTime;
    amb.fire.gain.setTargetAtTime(0.0001 + best * 0.3, t, 0.4);
    if (amb.fpan) amb.fpan.pan.setTargetAtTime(pan, t, 0.3);
    if (amb.outdoor) return;
    dripT -= dt;
    if (dripT < 0) {                                  // a drop of water somewhere off in the dark
      dripT = rnd(3, 9);
      const g = ctx.createGain(), at = t + 0.01;
      g.gain.value = rnd(0.03, 0.07);
      if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = rnd(-0.8, 0.8); g.connect(p); p.connect(amb.bus); p.connect(amb.echo); }
      else { g.connect(amb.bus); g.connect(amb.echo); }
      const f = rnd(1300, 2100);
      ping(ctx, g, at, { f, f2: f * 0.55, a: 0.001, len: 0.07, peak: 1 });
      ping(ctx, g, at + 0.02, { f: f * 1.5, f2: f * 0.9, a: 0.001, len: 0.04, peak: 0.4 });
    }
  }

  return { step, door, doorShut, trap, dieHit, fightStart, yourTurn, startAmbience, stopAmbience, tick, get ambOn() { return !!amb; } };
}

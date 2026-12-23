// ACE Senseless ambience: what the Quiet Works sounds like when nobody is doing anything.
// Three layers per kind of place (level palette):
//   1. a bed: the room tone (air, vents, electrical hum, rain on glass, running water), made in the browser, 2D
//   2. far-off one-shots placed at real spots of the map 6-18 m away (a clank in the next hall, a drip, a creak), so they
//      come through walls muffled like everything else and give the blind player a sense of the building
//   3. emitters from the map itself: water cells lap and trickle where they are
// Everything is quiet on purpose and goes to the "ambience" volume.
//
//   const amb = makeAmbience({ ctx, bus, emit, loopAt, listener });   amb.start(palette, level);  amb.stop();
//   emit(name, [x,y,z], opts) plays a SOUNDS one-shot in 3D; loopAt(name, at, opts) -> stop()

let cache = new Map();
function made(ctx, key, secs, fill) {
  const k = key + ctx.sampleRate;
  if (cache.has(k)) return cache.get(k);
  const n = Math.floor(ctx.sampleRate * secs), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) fill(b.getChannelData(ch), ctx.sampleRate, ch);
  // make the loop seamless: fade the last 0.25 s into the first
  const x = Math.floor(ctx.sampleRate * 0.25);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < x; i++) { const w = i / x; d[i] = d[i] * w + d[n - x + i] * (1 - w); }
    for (let i = n - x; i < n; i++) d[i] = d[i - (n - x)];
  }
  cache.set(k, b);
  return b;
}

// brown-ish noise (the rumble of a big building)
const brown = (d) => { let l = 0; for (let i = 0; i < d.length; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.2; } };
// rain on glass: soft hiss + lots of tiny ticks
function rain(d, sr) {
  let l = 0;
  for (let i = 0; i < d.length; i++) { l = l * 0.6 + (Math.random() * 2 - 1) * 0.4; d[i] = l * 0.05; }
  const drops = Math.floor(d.length / sr * 140);
  for (let k = 0; k < drops; k++) {
    const at = Math.floor(Math.random() * d.length), f = 1800 + Math.random() * 4200, a = 0.02 + Math.random() ** 3 * 0.25;
    const len = Math.floor(sr * (0.004 + Math.random() * 0.01));
    for (let i = 0; i < len && at + i < d.length; i++) d[at + i] += Math.sin(i / sr * f * 6.283) * a * Math.exp(-i / len * 4);
  }
}
// running water: rushing noise + bubbles rising in pitch
function water(d, sr) {
  let l = 0, b = 0;
  for (let i = 0; i < d.length; i++) { l = l * 0.92 + (Math.random() * 2 - 1) * 0.08; b = b * 0.5 + (Math.random() * 2 - 1) * 0.5; d[i] = l * 0.5 + b * 0.012; }
  const n = Math.floor(d.length / sr * 18);
  for (let k = 0; k < n; k++) {
    const at = Math.floor(Math.random() * d.length), f0 = 250 + Math.random() * 700, len = Math.floor(sr * (0.02 + Math.random() * 0.05));
    const a = 0.03 + Math.random() * 0.07;
    let ph = 0;
    for (let i = 0; i < len && at + i < d.length; i++) {
      const f = f0 * (1 + 1.4 * i / len);
      ph += f / sr * 6.283;
      d[at + i] += Math.sin(ph) * a * Math.sin(Math.PI * i / len);
    }
  }
}

function bed(ctx, dest, buf, { lp = 20000, hp = 20, gain = 0.1, rate = 1, lfo = 0, lfoDepth = 0 } = {}) {
  const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
  const f1 = ctx.createBiquadFilter(); f1.type = "lowpass"; f1.frequency.value = lp;
  const f2 = ctx.createBiquadFilter(); f2.type = "highpass"; f2.frequency.value = hp;
  const g = ctx.createGain(); g.gain.value = 0.0001;
  s.connect(f1).connect(f2).connect(g).connect(dest);
  const t = ctx.currentTime;
  g.gain.setTargetAtTime(gain, t, 2);
  s.start(t, Math.random() * buf.duration);
  let o = null;
  if (lfo) {
    o = ctx.createOscillator(); o.frequency.value = lfo;
    const og = ctx.createGain(); og.gain.value = lfoDepth;
    o.connect(og).connect(f1.frequency); o.start();
  }
  return () => { g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.6); setTimeout(() => { try { s.stop(); o && o.stop(); g.disconnect(); } catch { /* gone */ } }, 3000); };
}

function hum(ctx, dest, base, gain) {       // mains hum: a few harmonics, slightly wobbling
  const g = ctx.createGain(); g.gain.value = 0.0001;
  const os = [1, 2, 3, 5].map((m, i) => {
    const o = ctx.createOscillator(); o.frequency.value = base * m; o.detune.value = Math.random() * 6 - 3;
    const og = ctx.createGain(); og.gain.value = [1, 0.5, 0.25, 0.08][i];
    o.connect(og).connect(g); o.start(); return o;
  });
  g.connect(dest);
  g.gain.setTargetAtTime(gain, ctx.currentTime, 2);
  return () => { g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.5); setTimeout(() => { os.forEach(o => { try { o.stop(); } catch { /* */ } }); g.disconnect(); }, 2500); };
}

// Far-off one-shots per palette: [name, weight]. Names are SOUNDS entries (made in sounds.js) so they get 3D + walls.
const FAR = {
  works: [["far_clank", 4], ["far_tick", 3], ["far_hiss", 2], ["far_chain", 1], ["far_thud", 1]],
  vault: [["far_creak", 3], ["far_relay", 3], ["far_buzz", 2], ["far_boom", 1], ["far_tick", 2]],
  garden: [["far_drip", 3], ["far_glass", 2], ["far_rustle", 3], ["far_creak", 1]],
  deep: [["far_drip", 5], ["far_splash", 2], ["far_stone", 2], ["far_groan", 1], ["far_boom", 1]],
  lobby: [["far_tick", 1]],
};
const GAP = { works: [4, 10], vault: [5, 12], garden: [3, 8], deep: [2.5, 7], lobby: [12, 20] };

export function makeAmbience({ ctx, bus, emit, loopAt, listener }) {
  let stops = [], timer = null, floor = [], running = false, pal = "works";

  function far() {
    if (!running) return;
    const list = FAR[pal] || FAR.works;
    const tot = list.reduce((a, [, w]) => a + w, 0);
    let r = Math.random() * tot, name = list[0][0];
    for (const [n, w] of list) { if ((r -= w) <= 0) { name = n; break; } }
    const L = listener();
    let at = null;
    if (floor.length) {      // a real floor spot 6-18 m away
      for (let k = 0; k < 12 && !at; k++) {
        const [x, z] = floor[Math.floor(Math.random() * floor.length)];
        const d = Math.hypot(x - L.x, z - L.z);
        if (d > 6 && d < 18) at = [x, 0.5 + Math.random() * 2.2, z];
      }
    }
    if (!at) { const a = Math.random() * 6.283, d = 7 + Math.random() * 9; at = [L.x + Math.cos(a) * d, 1 + Math.random() * 2, L.z + Math.sin(a) * d]; }
    emit(name, at, { range: 22, volume: 0.6 + Math.random() * 0.4, cat: "amb", noRipple: true, wet: 0.9 });
    const [a, b] = GAP[pal] || GAP.works;
    timer = setTimeout(far, (a + Math.random() * (b - a)) * 1000);
  }

  function start(palette = "works", level = null) {
    stop();
    running = true; pal = palette;
    floor = [];
    const waters = [];
    if (level && Array.isArray(level.map)) {
      level.map.forEach((row, r) => [...row].forEach((ch, c) => {
        if (ch !== "#" && ch !== " " && ch !== "x") floor.push([c * 2 + 1, r * 2 + 1]);
        if (ch === "~") waters.push([c, r]);
      }));
    }
    const B = made(ctx, "brown", 6, brown);
    if (palette === "works") {
      stops.push(bed(ctx, bus, B, { lp: 240, gain: 0.22, lfo: 0.07, lfoDepth: 60 }));
      stops.push(bed(ctx, bus, B, { lp: 1400, hp: 500, gain: 0.025, rate: 1.7, lfo: 0.11, lfoDepth: 500 }));    // vents
      stops.push(hum(ctx, bus, 50, 0.006));
    } else if (palette === "vault") {
      stops.push(bed(ctx, bus, B, { lp: 380, gain: 0.16, lfo: 0.05, lfoDepth: 90 }));
      stops.push(hum(ctx, bus, 60, 0.012));
      stops.push(bed(ctx, bus, B, { lp: 3200, hp: 1600, gain: 0.012, rate: 2, lfo: 0.2, lfoDepth: 1200 }));  // cold air
    } else if (palette === "garden") {
      stops.push(bed(ctx, bus, made(ctx, "rain", 7, rain), { lp: 7000, hp: 300, gain: 0.2 }));
      stops.push(bed(ctx, bus, B, { lp: 600, gain: 0.08, lfo: 0.09, lfoDepth: 300 }));                          // wind on the glass
    } else if (palette === "deep") {
      stops.push(bed(ctx, bus, B, { lp: 160, gain: 0.3, lfo: 0.04, lfoDepth: 40 }));
      stops.push(bed(ctx, bus, made(ctx, "water", 8, water), { lp: 2200, hp: 120, gain: 0.07, rate: 0.8 }));      // far rushing water
    } else {
      stops.push(bed(ctx, bus, B, { lp: 300, gain: 0.12 }));
    }
    // water cells: a lapping, trickling emitter at the middle of each pool (up to 6, biggest first)
    if (waters.length && loopAt) {
      for (const [c, r] of pools(waters).slice(0, 6)) stops.push(loopAt("water_lap", [c * 2 + 1, 0.1, r * 2 + 1], { range: 9, volume: 0.6, cat: "amb" }));
    }
    timer = setTimeout(far, 2500 + Math.random() * 3000);
  }

  function stop() {
    running = false;
    clearTimeout(timer);
    stops.forEach(f => { try { f && f(); } catch { /* gone */ } });
    stops = [];
  }

  return { start, stop };
}

// group water cells into pools (4-neighbour), return each pool's middle cell, biggest first
function pools(cells) {
  const key = (c, r) => c + "," + r, left = new Set(cells.map(([c, r]) => key(c, r))), out = [];
  for (const [c0, r0] of cells) {
    if (!left.has(key(c0, r0))) continue;
    const q = [[c0, r0]], got = [];
    left.delete(key(c0, r0));
    while (q.length) {
      const [c, r] = q.pop(); got.push([c, r]);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (left.has(key(c + dc, r + dr))) { left.delete(key(c + dc, r + dr)); q.push([c + dc, r + dr]); }
    }
    const mc = got.reduce((a, p) => a + p[0], 0) / got.length, mr = got.reduce((a, p) => a + p[1], 0) / got.length;
    let best = got[0], bd = 1e9;
    for (const p of got) { const d = (p[0] - mc) ** 2 + (p[1] - mr) ** 2; if (d < bd) { bd = d; best = p; } }
    out.push({ at: best, n: got.length });
  }
  return out.sort((a, b) => b.n - a.n).map(p => p.at);
}


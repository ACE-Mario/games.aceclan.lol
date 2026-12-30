// ACE Hangout sound: footsteps and landings (Kenney Impact Sounds, CC0, in assets/sfx/), a jump whoosh, room
// ambience, and music for each room that's made live in the browser (so there are no music files to download).
// Rooms pick a mood with kit.music("lounge" | "arcade" | "trophies" | "casino" | "chill" | "off"); by default a room
// gets the mood with its own id, or "chill".
const SFX = new URL("assets/sfx/", import.meta.url).href;
const mtof = n => 440 * Math.pow(2, (n - 69) / 12);

// Chords are MIDI notes. Each mood: tempo, chord loop (one chord a bar), and which parts play.
const MOODS = {
  lounge: { bpm: 76, swing: 0.16, chords: [[50, 53, 57, 60, 64], [43, 53, 57, 59, 64], [48, 52, 55, 59, 62], [45, 52, 55, 60, 64]],
    keys: "rhodes", bass: "round", drums: "lofi", crackle: false, lead: false },
  arcade: { bpm: 112, swing: 0, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
    keys: "arp", bass: "chip", drums: "chip", crackle: false, lead: true },
  trophies: { bpm: 60, swing: 0, chords: [[48, 55, 60, 64], [45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59]],
    keys: "pad", bass: "pad", drums: null, crackle: false, bells: true },
  casino: { bpm: 100, swing: 0.22, chords: [[50, 53, 57, 60], [43, 47, 53, 57], [48, 52, 55, 59], [45, 49, 55, 59]],
    keys: "rhodes", bass: "walk", drums: "brush", crackle: false },
  // the lounge jukebox's other songs
  anthem: { bpm: 126, swing: 0, chords: [[45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59], [40, 47, 52, 55]],
    keys: "pad", bass: "chip", drums: "chip", crackle: false, lead: true },
  baron: { bpm: 92, swing: 0, chords: [[45, 48, 52], [46, 50, 53], [45, 48, 52], [44, 47, 52]],
    keys: "arp", bass: "pad", drums: "lofi", crackle: false },
  funk: { bpm: 104, swing: 0.12, chords: [[50, 53, 57, 60], [55, 59, 62, 65], [50, 53, 57, 60], [57, 61, 64, 67]],
    keys: "rhodes", bass: "walk", drums: "chip", crackle: false },
  waltz: { bpm: 84, swing: 0, chords: [[48, 52, 55, 60], [53, 57, 60, 64], [55, 59, 62, 65], [48, 52, 55, 60]],
    keys: "pad", bass: "round", drums: "brush", crackle: false, bells: true },
  // the Walk-in Dungeon: a slow dark drone while you explore, and a driving fight when initiative starts
  delve: { bpm: 52, swing: 0, chords: [[38, 50, 53, 57], [34, 50, 53, 58], [36, 48, 51, 55], [33, 49, 52, 57]],
    keys: "drone", bass: "pad", drums: null, crackle: false, bells: 0.28, fadeIn: 5 },
  battle: { bpm: 128, swing: 0, chords: [[38, 50, 53, 57], [38, 50, 53, 57], [34, 50, 53, 58], [36, 48, 52, 55]],
    keys: "ostinato", bass: "pad", drums: "war", crackle: false, fadeIn: 1.2 },
  // the Tabletop room: a slow tavern tune, a lute-like broken chord over a soft bass, with the fire crackling
  tavern: { bpm: 84, swing: 0.08, chords: [[50, 57, 62, 65], [48, 55, 60, 64], [46, 53, 58, 62], [45, 52, 57, 61]],
    keys: "pluck", bass: "round", drums: null, crackle: true },
  chill: { bpm: 70, swing: 0.1, chords: [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 53, 59]],
    keys: "pad", bass: "round", drums: null, crackle: false },
};

export function makeAudio() {
  let ctx = null, master, music, sfx, amb, verb, noiseBuf, buffers = {}, started = false, bus = null, stepVoice = null;
  let vol = { music: 0.35, sfx: 0.8 };
  let mood = null, moodName = "off", nextBar = 0, bar = 0, timer = 0, ambNodes = [];

  function start() {
    if (started) { if (ctx.state === "suspended") ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    started = true;
    // "playback" asks for a bigger audio buffer: a busy 3D page can't starve it, which is what made the music crackle
    try { ctx = new AC({ latencyHint: "playback" }); } catch { ctx = new AC(); }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3;
    // a soft safety limiter after it, so many notes at once never clip
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1;
    comp.connect(lim); lim.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(comp);
    music = ctx.createGain(); music.gain.value = vol.music * 0.5; music.connect(master);
    sfx = ctx.createGain(); sfx.gain.value = vol.sfx; sfx.connect(master);
    amb = ctx.createGain(); amb.gain.value = vol.music * 0.6; amb.connect(master);
    // a soft room reverb
    verb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.4, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.32; verb.connect(wet); wet.connect(music);
    // (each mood plays into its own pair of gains, so changing mood fades one song out while the next fades in)
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    for (const n of ["step", "land"]) fetch(SFX + n + ".ogg").then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(b => { buffers[n] = b; }).catch(() => {});
    if (moodName !== "off") setMood(moodName, true);
    timer = setInterval(schedule, 100);
  }
  ["pointerdown", "keydown", "touchstart"].forEach(ev => addEventListener(ev, start, { passive: true }));
  document.addEventListener("visibilitychange", () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else ctx.resume(); });

  // ---- little instruments ----------------------------------------------------------------------------------------------
  function env(g, t, a, peak, d, sus, r, end) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setTargetAtTime(peak * sus, t + a, d);
    g.gain.setTargetAtTime(0.0001, end, r);
  }
  function tone(type, freq, t, dur, peak, o = {}) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    if (o.detune) osc.detune.value = o.detune;
    let out = osc;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = o.lp; f.Q.value = o.q || 0.7; osc.connect(f); out = f; }
    out.connect(g);
    env(g, t, o.a ?? 0.01, peak, o.d ?? 0.2, o.s ?? 0.4, o.r ?? 0.15, t + dur);
    g.connect(o.to || bus.dry);
    if (o.verb) g.connect(o.to ? verb : bus.wet);
    osc.start(t); osc.stop(t + dur + (o.r ?? 0.15) * 6);
  }
  function noise(t, dur, peak, o = {}) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = o.type || "highpass"; f.frequency.value = o.f || 6000; f.Q.value = o.q || 0.7;
    s.connect(f); f.connect(g); g.connect(o.to || bus.dry);
    env(g, t, o.a ?? 0.002, peak, o.d ?? 0.04, o.s ?? 0.1, o.r ?? 0.03, t + dur);
    s.start(t, Math.random()); s.stop(t + dur + 0.3);
    return f;
  }
  function kick(t, peak, from = 120, to = 42, len = 0.32) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.frequency.setValueAtTime(from, t); osc.frequency.exponentialRampToValueAtTime(to, t + len * 0.4);
    g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    osc.connect(g); g.connect(bus.dry); osc.start(t); osc.stop(t + len + 0.03);
  }

  // ---- the music: one bar at a time, scheduled a little ahead ------------------------------------------------------------
  function schedule() {
    if (!ctx || !mood || !bus || ctx.state !== "running") return;
    const barLen = 4 * 60 / mood.bpm, now = ctx.currentTime;
    // If the page stalled and a bar's start has already passed, skip it rather than start notes mid-way (that clicks).
    while (nextBar < now + 0.05) { nextBar += barLen; bar++; }
    // Schedule well ahead (about a second) so a slow frame or a hitch in the 3D world can't make notes late.
    while (nextBar < now + 1.2) { playBar(nextBar, bar++); nextBar += barLen; }
  }
  function playBar(t0, n) {
    const M = mood, beat = 60 / M.bpm, ch = M.chords[n % M.chords.length], barLen = beat * 4;
    const sw = i => t0 + i * beat / 2 + (i % 2 ? M.swing * beat : 0);          // eighth notes, swung
    const fill = n % 8 === 7;
    // keys
    if (M.keys === "rhodes") {
      const hits = n % 2 ? [0, 2.5] : [0, 1.5, 3];
      hits.forEach(h => ch.slice(1).forEach((m, i) => tone("sine", mtof(m + 12), t0 + h * beat + i * 0.012, beat * 1.2, 0.05, { a: 0.005, d: 0.4, s: 0.25, r: 0.3, verb: true })));
      hits.forEach(h => ch.slice(1).forEach(m => tone("triangle", mtof(m + 24), t0 + h * beat, beat * 0.4, 0.008, { a: 0.003, d: 0.1, s: 0.1 })));
    } else if (M.keys === "pad") {
      ch.forEach(m => { tone("sawtooth", mtof(m + 12), t0, barLen, 0.018, { a: 1.2, d: 1, s: 0.9, r: 1.2, lp: 900, detune: -7, verb: true }); tone("sawtooth", mtof(m + 12), t0, barLen, 0.018, { a: 1.2, d: 1, s: 0.9, r: 1.2, lp: 900, detune: 7, verb: true }); });
    } else if (M.keys === "arp") {
      const notes = [...ch, ch[0] + 12, ch[1] + 12];
      for (let i = 0; i < 16; i++) tone("square", mtof(notes[(i * 3 + (i >> 2)) % notes.length] + 12), t0 + i * beat / 4, beat / 5, 0.022, { a: 0.002, d: 0.06, s: 0.3, r: 0.04, lp: 3200 });
    } else if (M.keys === "drone") {
      // low and dark: the chord's root held under slow swells, the rest of it soft and muffled above
      tone("sawtooth", mtof(ch[0]), t0, barLen, 0.02, { a: 2.2, d: 1.5, s: 0.9, r: 2, lp: 380, detune: -5 });
      tone("sawtooth", mtof(ch[0]), t0, barLen, 0.02, { a: 2.2, d: 1.5, s: 0.9, r: 2, lp: 380, detune: 5 });
      ch.slice(1).forEach((m, i) => tone("triangle", mtof(m), t0 + i * beat * 0.5, barLen - i * beat * 0.5, 0.016, { a: 2.5, d: 1.5, s: 0.85, r: 2.2, lp: 700, verb: true }));
    } else if (M.keys === "pluck") {
      // a lute or harp: the chord picked up and back down in eighths, each note a short bright pluck that rings out
      const notes = [ch[0] + 12, ...ch.slice(1), ch[1] + 12, ...ch.slice(1).reverse()].slice(0, 8);
      notes.forEach((m, i) => tone("triangle", mtof(m + 12), sw(i), beat * 1.4, 0.03, { a: 0.003, d: 0.35, s: 0.12, r: 0.4, lp: 2400, verb: true }));
      if (n % 4 === 3) tone("sine", mtof(ch[2] + 24), t0 + beat * 3, beat, 0.02, { a: 0.004, d: 0.5, s: 0.1, r: 0.6, verb: true });   // a little turn at the end of the phrase
    } else if (M.keys === "ostinato") {
      // a fight: low strings driving sixteenths, a brass stab on the bar, the tune climbing every other bar
      const pat = [0, 0, 12, 0, 7, 0, 12, 0, 0, 0, 12, 0, 7, 12, 10, 7];
      for (let i = 0; i < 16; i++) tone("sawtooth", mtof(ch[0] + 12 + pat[i]), t0 + i * beat / 4, beat / 5, i % 4 ? 0.016 : 0.024, { a: 0.004, d: 0.07, s: 0.35, r: 0.05, lp: 1300 });
      if (n % 2 === 0) ch.slice(1).forEach(m => tone("sawtooth", mtof(m), t0, beat * 0.9, 0.022, { a: 0.03, d: 0.25, s: 0.4, r: 0.2, lp: 1700, verb: true }));
      else [ch[1], ch[2], ch[3], ch[2] + 12].forEach((m, i) => tone("triangle", mtof(m + 12), t0 + i * beat, beat * 0.8, 0.03, { a: 0.02, d: 0.2, s: 0.6, r: 0.15, lp: 2600, verb: true }));
    }
    // bass
    const root = ch[0] - 12;
    if (M.bass === "round") [0, 2.5].forEach((h, i) => tone("sine", mtof(root + (i && n % 2 ? 7 : 0)), t0 + h * beat, beat * 1.3, 0.16, { a: 0.01, d: 0.3, s: 0.6, r: 0.1 }));
    else if (M.bass === "chip") for (let i = 0; i < 8; i++) tone("triangle", mtof(root + (i % 4 === 3 ? 12 : 0)), t0 + i * beat / 2, beat * 0.35, 0.16, { a: 0.003, d: 0.1, s: 0.5, r: 0.03 });
    else if (M.bass === "walk") [0, 1, 2, 3].forEach(i => tone("triangle", mtof(root + [0, 4, 7, 9][i] - (i === 3 && n % 2 ? 1 : 0)), sw(i * 2), beat * 0.8, 0.15, { a: 0.008, d: 0.2, s: 0.4, r: 0.06, lp: 900 }));
    else if (M.bass === "pad") tone("sine", mtof(root), t0, barLen, 0.08, { a: 0.8, d: 1, s: 0.9, r: 1 });
    // drums
    if (M.drums === "lofi") {
      kick(t0, 0.35); kick(t0 + beat * 2.5, 0.25);
      noise(t0 + beat, 0.12, 0.05, { type: "bandpass", f: 1800, q: 0.8, d: 0.08 }); noise(t0 + beat * 3, 0.12, 0.05, { type: "bandpass", f: 1800, q: 0.8, d: 0.08 });
      for (let i = 0; i < 8; i++) noise(sw(i), 0.03, i % 2 ? 0.012 : 0.02, { f: 7000 });
    } else if (M.drums === "chip") {
      [0, 2].forEach(h => kick(t0 + h * beat, 0.3));
      [1, 3].forEach(h => noise(t0 + h * beat, 0.08, 0.06, { type: "bandpass", f: 2500, d: 0.05 }));
      for (let i = 0; i < 8; i++) noise(t0 + i * beat / 2, 0.02, 0.012, { f: 8000 });
      if (fill) for (let i = 0; i < 4; i++) noise(t0 + beat * 3 + i * beat / 4, 0.05, 0.05, { type: "bandpass", f: 1500 + i * 400 });
    } else if (M.drums === "brush") {
      for (let i = 0; i < 4; i++) noise(sw(i * 2), beat * 0.5, 0.014, { type: "bandpass", f: 4000, a: 0.05, d: 0.2, s: 0.3 });
      [1, 3].forEach(h => noise(t0 + h * beat, 0.1, 0.03, { type: "bandpass", f: 3000, d: 0.06 }));
      kick(t0, 0.12);
    } else if (M.drums === "war") {
      // big low drums: a pattern of floor toms, the last bar of eight rolls into the next
      [0, 0.75, 1.5, 2, 3].forEach((h, i) => kick(t0 + h * beat, i === 0 ? 0.42 : 0.26, 95, 48, 0.42));
      [1, 3].forEach(h => noise(t0 + h * beat, 0.12, 0.045, { type: "bandpass", f: 1500, q: 0.9, d: 0.07 }));
      if (fill) for (let i = 0; i < 6; i++) kick(t0 + beat * 2.5 + i * beat / 4, 0.18 + i * 0.03, 150 - i * 12, 60, 0.25);
    }
    // extras
    if (M.lead && n % 4 >= 2) {
      const scale = [0, 3, 5, 7, 10, 12];
      for (let i = 0; i < 8; i++) if (Math.random() < 0.55) tone("square", mtof(ch[0] + 12 + scale[Math.floor(Math.random() * scale.length)]), t0 + i * beat / 2, beat * 0.4, 0.018, { a: 0.003, d: 0.1, s: 0.6, r: 0.05, lp: 2400 });
    }
    if (M.bells && n % 2 === 0) [0, 1.5, 3].forEach(h => { if (Math.random() < (M.bells === true ? 0.6 : M.bells)) tone("sine", mtof(ch[1 + Math.floor(Math.random() * (ch.length - 1))] + 24), t0 + h * beat, beat * 2, 0.025, { a: 0.002, d: 0.6, s: 0.1, r: 0.8, verb: true }); });
  }

  // ---- ambience: a quiet room tone, vinyl crackle in the lounge, bleeps in the arcade ---------------------------------
  function setAmbience(name) {
    ambNodes.forEach(n => { try { n.stop(); } catch { /* already stopped */ } });
    ambNodes = [];
    if (!ctx || name === "off") return;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = "lowpass"; f.frequency.value = name === "casino" ? 600 : 220;
    g.gain.value = name === "casino" ? 0.05 : 0.035;
    s.connect(f); f.connect(g); g.connect(amb); s.start();
    ambNodes.push(s);
    if (MOODS[name]?.crackle) {
      const c = ctx.createBufferSource(), cb = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = cb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() < 0.0009 ? (Math.random() * 2 - 1) * 0.6 : (Math.random() * 2 - 1) * 0.004;
      c.buffer = cb; c.loop = true;
      const cg = ctx.createGain(); cg.gain.value = 0.25; c.connect(cg); cg.connect(amb); c.start();
      ambNodes.push(c);
    }
  }
  let bleepT = 0;
  function tickAmbience(dt) {
    if (!ctx || moodName !== "arcade") return;
    bleepT -= dt;
    if (bleepT < 0) {
      bleepT = 0.6 + Math.random() * 2.5;
      const t = ctx.currentTime, b = 60 + Math.floor(Math.random() * 30);
      for (let i = 0; i < 3; i++) tone("square", mtof(b + i * 5), t + i * 0.06, 0.05, 0.012, { a: 0.002, d: 0.03, s: 0.4, r: 0.02, to: amb });
    }
  }

  function fade(param, t, to, secs) {
    param.cancelScheduledValues(t);
    param.setValueAtTime(Math.max(0.0001, param.value), t);
    param.linearRampToValueAtTime(to, t + secs);
  }
  function setMood(name, force) {
    if (!MOODS[name] && name !== "off") name = "chill";
    if (name === moodName && !force) return;
    moodName = name;
    if (!ctx) return;
    mood = MOODS[name] || null;
    const t = ctx.currentTime;
    // the song that was playing fades out (its notes already on the way fade with it) while the new one fades in
    const old = bus, out = 2.2;
    if (old) {
      fade(old.dry.gain, t, 0.0001, out); fade(old.wet.gain, t, 0.0001, out);
      setTimeout(() => { try { old.dry.disconnect(); old.wet.disconnect(); } catch { /* gone */ } }, (out + 4) * 1000);
    }
    bus = null;
    if (mood) {
      bus = { dry: ctx.createGain(), wet: ctx.createGain() };
      bus.dry.connect(music); bus.wet.connect(verb);
      bus.dry.gain.value = bus.wet.gain.value = 0.0001;
      const at = t + (old ? 0.3 : 0), len = mood.fadeIn || 2.5;
      bus.dry.gain.setValueAtTime(0.0001, at); bus.dry.gain.linearRampToValueAtTime(1, at + len);
      bus.wet.gain.setValueAtTime(0.0001, at); bus.wet.gain.linearRampToValueAtTime(1, at + len);
      nextBar = at + 0.1; bar = 0;
    }
    setAmbience(name);
  }

  // ---- effects ------------------------------------------------------------------------------------------------------
  function sample(name, gain, rate, pan) {
    if (!ctx || !buffers[name] || ctx.state !== "running") return;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buffers[name];
    s.playbackRate.value = rate;
    g.gain.value = gain;
    s.connect(g);
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(sfx); }
    else g.connect(sfx);
    s.start();
  }

  return {
    start,
    setMood,
    get mood() { return moodName; },
    setVolume(kind, v) {
      vol[kind] = v;
      if (!ctx) return;
      if (kind === "music") { music.gain.setTargetAtTime(v * 0.5, ctx.currentTime, 0.1); amb.gain.setTargetAtTime(v * 0.6, ctx.currentTime, 0.1); }
      else sfx.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    },
    /** A footstep: how hard (0..1), and for other people how far away (metres) and left/right (-1..1). */
    step(power = 0.6, dist = 0, pan = 0, soft = false, x, z) {
      const fall = dist ? Math.max(0, 1 - dist / 14) : 1;
      if (fall <= 0.02) return;
      if (stepVoice && x != null && ctx && ctx.state === "running" && stepVoice(power * fall * fall, pan, soft, x, z, dist) !== false) return;
      sample("step", (soft ? 0.25 : 0.5) * power * fall * fall, 0.85 + Math.random() * 0.3 - (soft ? 0.15 : 0), pan);
    },
    land(power = 0.6, dist = 0, pan = 0) {
      const fall = dist ? Math.max(0, 1 - dist / 14) : 1;
      sample("land", 0.7 * power * fall * fall, 0.9 + Math.random() * 0.15, pan);
    },
    jump() {
      if (!ctx || ctx.state !== "running") return;
      const f = noise(ctx.currentTime, 0.14, 0.05, { type: "bandpass", f: 900, q: 1.5, a: 0.01, d: 0.08, s: 0.2, to: sfx });
      f.frequency.setValueAtTime(700, ctx.currentTime); f.frequency.exponentialRampToValueAtTime(2400, ctx.currentTime + 0.14);
    },
    /** A soft two-note chime: someone said your name in chat. */
    ping() {
      if (!ctx || ctx.state !== "running") return;
      const t = ctx.currentTime;
      tone("sine", 880, t, 0.09, 0.12, { a: 0.005, d: 0.08, s: 0.3, r: 0.08, to: sfx });
      tone("sine", 1320, t + 0.09, 0.14, 0.1, { a: 0.005, d: 0.1, s: 0.3, r: 0.12, to: sfx });
    },
    tick(dt) { tickAmbience(dt); },
    // For rooms that make their own sounds (rooms/dungeon/sound.js): the audio context once it's running, the effects
    // and ambience volumes to play into, a second of white noise, and a way to take over the footsteps.
    get ctx() { return ctx && ctx.state === "running" ? ctx : null; },
    get sfxOut() { return sfx; },
    get ambOut() { return amb; },
    get noiseBuffer() { return noiseBuf; },
    /** fn(volume 0..1, pan -1..1, soft, x, z, dist) plays a footstep at world (x, z) instead of the usual one (return
     *  false to let the usual one play). null puts the usual ones back. */
    setStepVoice(fn) { stepVoice = fn || null; },
  };
}

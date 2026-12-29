// ACE Dub Off engine: draws the scenes, plays them, records the mic, and scores takes.
//
//   DubEngine.audio()                         the shared AudioContext (call from a click first)
//   new DubEngine.Screen(canvas)              draws a scene (ACE original) or a clip (video) at any moment
//   DubEngine.play(screen, opts)              plays a scene with takes, sound effects and (clips) the video
//   DubEngine.Mic                             the microphone: open(), level/pitch live, capture(from, to) for scoring,
//                                             take(from, to) for scoring plus the full-quality sound
//   DubEngine.analyze(pcm, rate)              loudness + pitch, 50 frames a second
//   DubEngine.scoreLine(...)                  { sync, tone } 0..100 for one take
//   DubEngine.wav(pcm, rate) / resample()     what gets uploaded
//   DubEngine.record(screen, opts)            plays a scene and records it to a video file (MediaRecorder)
//
// Everything is drawn and synthesised here: the characters, the backdrops and the sound effects are made for ACE.
window.DubEngine = (() => {
  "use strict";
  const W = 1280, H = 720, FPS = 50, RATE = 22050;   // RATE: what takes are scored at
  const TAKE_RATE = 48000;                           // takes are played and uploaded at the mic's own rate, up to this
  const HERE = (document.currentScript && document.currentScript.src) || location.href;   // where engine.js came from
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = k => k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k);

  // ---- Audio context -------------------------------------------------------------------------------------------
  let ctx = null, master = null;
  function audio() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
      master = ctx.createGain();
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  // ---- Analysis --------------------------------------------------------------------------------------------------
  function resample(pcm, from, to = RATE) {
    if (from === to) return pcm;
    const ratio = from / to, n = Math.floor(pcm.length / ratio), out = new Float32Array(n);
    const span = Math.max(1, Math.round(ratio));
    for (let i = 0; i < n; i++) {           // box filter over the source samples, then pick
      const c = i * ratio, a = Math.floor(c);
      let sum = 0, cnt = 0;
      for (let j = a - (span >> 1); j <= a + (span >> 1); j++) if (j >= 0 && j < pcm.length) { sum += pcm[j]; cnt++; }
      out[i] = cnt ? sum / cnt : 0;
    }
    return out;
  }
  // resample() is quick and fine for measuring, but too rough for sound people hear. This uses the browser's own
  // filtered resampler instead (only needed when the sound card runs faster than TAKE_RATE).
  async function rerate(pcm, from, to) {
    try {
      const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(pcm.length * to / from)), to);
      const b = off.createBuffer(1, Math.max(1, pcm.length), from);
      b.copyToChannel(pcm, 0);
      const s = off.createBufferSource();
      s.buffer = b;
      s.connect(off.destination);
      s.start();
      return (await off.startRendering()).getChannelData(0);
    } catch {
      return resample(pcm, from, to);
    }
  }

  // Pitch of one window by YIN (difference function + cumulative mean normalisation). Hz, or 0 when unvoiced.
  function yin(buf, off, size, rate) {
    const minLag = Math.floor(rate / 520), maxLag = Math.min(Math.floor(rate / 70), size >> 1);
    const d = new Float32Array(maxLag + 1);
    for (let tau = 1; tau <= maxLag; tau++) {
      let s = 0;
      for (let i = 0; i < size - maxLag; i++) {
        const x = buf[off + i] - buf[off + i + tau];
        s += x * x;
      }
      d[tau] = s;
    }
    let run = 0, best = -1;
    for (let tau = 1; tau <= maxLag; tau++) {
      run += d[tau];
      d[tau] = run ? d[tau] * tau / run : 1;
    }
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (d[tau] < 0.18) {
        while (tau + 1 <= maxLag && d[tau + 1] < d[tau]) tau++;
        best = tau;
        break;
      }
    }
    if (best < 0) return 0;
    const a = d[best - 1] ?? d[best], b = d[best], c = d[best + 1] ?? d[best];   // parabolic refinement
    const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
    return rate / (best + (Math.abs(shift) < 1 ? shift : 0));
  }

  // { db: [], pitch: [] (Hz or 0) } at 50 frames a second.
  function analyze(pcm, rate = RATE) {
    const hop = Math.round(rate / FPS), size = Math.round(rate * 0.046);
    const n = Math.max(0, Math.floor((pcm.length - size) / hop) + 1);
    const db = new Float32Array(n), pitch = new Float32Array(n);
    for (let f = 0; f < n; f++) {
      const off = f * hop;
      let s = 0;
      for (let i = 0; i < size; i++) s += pcm[off + i] * pcm[off + i];
      const rms = Math.sqrt(s / size);
      db[f] = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
      pitch[f] = db[f] > -52 ? yin(pcm, off, size, rate) : 0;
    }
    return { db, pitch, n };
  }

  const toSt = hz => 12 * Math.log2(hz / 440);
  const median = arr => {
    const a = [...arr].sort((x, y) => x - y);
    return a.length ? a[a.length >> 1] : 0;
  };
  const pct = (arr, p) => {
    const a = [...arr].sort((x, y) => x - y);
    return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : -80;
  };

  // Which frames have a voice: louder than the noise floor, gaps under a quarter second filled, blips dropped.
  function voiceMask(feat, floorDb) {
    const n = feat.n, on = new Uint8Array(n);
    const floor = floorDb ?? pct(feat.db, 0.15);
    const peak = pct(feat.db, 0.97);
    const thr = Math.max(-50, Math.min(floor + 9, peak - 14));
    for (let i = 0; i < n; i++) on[i] = feat.db[i] > thr ? 1 : 0;
    let gap = -1;
    for (let i = 0; i < n; i++) {                   // fill short gaps (between words)
      if (on[i]) {
        if (gap >= 0 && i - gap <= 13) for (let j = gap; j < i; j++) on[j] = 1;
        gap = -1;
      } else if (gap < 0 && i > 0 && on[i - 1]) gap = i;
    }
    let start = -1;
    for (let i = 0; i <= n; i++) {                  // drop blips (clicks, breaths)
      if (i < n && on[i]) { if (start < 0) start = i; continue; }
      if (start >= 0 && i - start < 5) for (let j = start; j < i; j++) on[j] = 0;
      start = -1;
    }
    return on;
  }

  // How each tone should sound: pitch in semitones against your normal voice (5 points across the line), loudness
  // in dB against your normal voice, and whether it's whispered (no pitch at all).
  const TONES = {
    normal: { pts: [0.5, 0.5, 0, -0.5, -1.5], loud: 0, label: "Say it straight" },
    question: { pts: [0, -0.5, -0.5, 1.5, 4], loud: 0, label: "Rise at the end" },
    shout: { pts: [3, 4, 4, 3.5, 3], loud: 8, label: "SHOUT IT" },
    whisper: { pts: null, loud: -12, label: "Whisper" },
    sad: { pts: [1, 0, -1, -2, -3.5], loud: -3, label: "Sad, falling" },
    excited: { pts: [2, 5, 3, 6, 4], loud: 4, label: "Excited, bouncy" },
    evil: { pts: [-3, -3.5, -3, -2.5, -4], loud: 0, label: "Low and evil" },
    announce: { pts: [1, 3, 2, 4, 5], loud: 5, label: "Big announcer voice" },
  };
  const tone = name => TONES[name] || TONES.normal;
  const sampleCurve = (pts, k) => {
    const x = clamp01(k) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(x));
    return lerp(pts[i], pts[i + 1], x - i);
  };

  // Score one take. feat = analyze() of the recording, which starts at scene time `at`.
  //   line: { t, d, tone }       (an ACE original; judged against the tone)
  //   line: { t, d, ref }        (a clip; judged against the original voice, ref.env/ref.pitch from t - 0.4)
  //   base: { db, st }           your normal voice (mic check)
  function scoreLine(feat, at, line, base) {
    base = base || { db: -26, st: toSt(150) };
    const mask = voiceMask(feat);
    const fr = t => Math.round((t - at) * FPS);
    const a = Math.max(0, fr(line.t - 0.6)), b = Math.min(feat.n, fr(line.t + line.d + 0.8));
    let first = -1, last = -1;
    for (let i = a; i < b; i++) if (mask[i]) { if (first < 0) first = i; last = i; }
    if (first < 0) return { sync: 0, tone: 0, said: false, tips: ["I didn't hear you: check your mic, then speak when the words light up"] };
    const w0 = Math.max(0, fr(line.t)), w1 = Math.min(feat.n, fr(line.t + line.d));
    let cov = 0;
    for (let i = w0; i < w1; i++) cov += mask[i];
    const coverage = cov / Math.max(1, w1 - w0);
    const onset = at + first / FPS, offset = at + (last + 1) / FPS;
    const onErr = Math.abs(onset - line.t), offErr = Math.abs(offset - (line.t + line.d));
    // Coaching: what cost this take the most points, as short tips ({ cost, text }, the biggest shown first).
    // `cost` is roughly how many points out of 100 the problem took, so the tips come out in a useful order.
    const tips = [];
    const tip = (cost, text) => { if (cost >= 4) tips.push({ cost: Math.round(cost), text }); };
    const secs = x => `${Math.abs(x).toFixed(1)}s`;
    let sync;
    if (line.ref) {
      const ref = line.ref, r0 = fr(line.t - 0.4);
      const refOn = ref.env.map(v => v > 0.28 ? 1 : 0);
      let both = 0, either = 0;
      for (let k = 0; k < refOn.length; k++) {
        const i = r0 + k;
        const mine = i >= 0 && i < feat.n && (mask[i] || mask[i - 3] || mask[i + 3]) ? 1 : 0;   // ±60 ms slack
        if (mine && refOn[k]) both++;
        if (mine || refOn[k]) either++;
      }
      const iou = either ? both / either : 0;
      const refFirst = refOn.indexOf(1);
      const refOnset = refFirst >= 0 ? line.t - 0.4 + refFirst / FPS : line.t;
      sync = 100 * (0.6 * clamp01(iou / 0.72) + 0.4 * clamp01(1 - Math.max(0, Math.abs(onset - refOnset) - 0.08) / 0.8));
      const late = onset - refOnset;
      tip(0.55 * 40 * (1 - clamp01(1 - Math.max(0, Math.abs(late) - 0.08) / 0.8)),
        late > 0 ? `Came in ${secs(late)} late` : `Started ${secs(late)} early`);
      tip(0.55 * 60 * (1 - clamp01(iou / 0.72)), "Talk and pause where the original does (hear it with 👂)");
    } else {
      sync = 100 * (0.45 * clamp01(1 - Math.max(0, onErr - 0.1) / 0.9) +
        0.25 * clamp01(1 - Math.max(0, offErr - 0.15) / 1.1) + 0.30 * clamp01(coverage / 0.7));
      const late = onset - line.t, over = offset - (line.t + line.d);
      tip(0.55 * 45 * (1 - clamp01(1 - Math.max(0, onErr - 0.1) / 0.9)),
        late > 0 ? `Came in ${secs(late)} late: start as the words light up` : `Started ${secs(late)} early: wait for the playhead`);
      tip(0.55 * 25 * (1 - clamp01(1 - Math.max(0, offErr - 0.15) / 1.1)),
        over > 0 ? `Ran ${secs(over)} past the end: speed up a little` : `Finished ${secs(over)} early: stretch it to fill the box`);
      tip(0.55 * 30 * (1 - clamp01(coverage / 0.7)), "Keep talking right through the line (no long gaps)");
    }
    // Tone: loudness and pitch of the voiced part.
    const dbs = [], sts = [];
    let unpitched = 0, spoken = 0;
    for (let i = first; i <= last; i++) {
      if (!mask[i]) continue;
      spoken++;
      dbs.push(feat.db[i]);
      if (feat.pitch[i] > 0) sts.push({ k: (i - first) / Math.max(1, last - first), st: toSt(feat.pitch[i]) - base.st });
      else unpitched++;
    }
    const loud = dbs.length ? dbs.reduce((x, y) => x + y, 0) / dbs.length - base.db : 0;
    let toneScore;
    if (line.ref) {
      const ref = line.ref, r0 = fr(line.t - 0.4);
      const refSt = ref.pitch.filter(v => v != null), refMid = median(refSt);
      const mine = sts.map(x => x.st), myMid = median(mine);
      // Pitch: 6 slices across the line, average pitch in each (against each voice's own middle).
      const bins = 6, A = new Array(bins).fill(null).map(() => []), B = new Array(bins).fill(null).map(() => []);
      const refIdx = ref.pitch.map((v, k) => v == null ? -1 : k).filter(k => k >= 0);
      if (refIdx.length) {
        const s0 = refIdx[0], s1 = refIdx[refIdx.length - 1];
        refIdx.forEach(k => A[Math.min(bins - 1, Math.floor((k - s0) / Math.max(1, s1 - s0 + 1) * bins))].push(ref.pitch[k] - refMid));
      }
      sts.forEach(x => B[Math.min(bins - 1, Math.floor(x.k * bins))].push(x.st - myMid));
      let diff = 0, cnt = 0;
      for (let k = 0; k < bins; k++) {
        if (A[k].length && B[k].length) {
          diff += Math.abs(A[k].reduce((x, y) => x + y, 0) / A[k].length - B[k].reduce((x, y) => x + y, 0) / B[k].length);
          cnt++;
        }
      }
      const pitchScore = refSt.length < 6 ? clamp01(0.4 + 0.6 * (1 - unpitched / Math.max(1, spoken)) * 0 + 0.5)
        : cnt ? clamp01(1 - (diff / cnt) / 5) : 0.15;
      // Loudness shape: correlation of the two loudness curves over the line.
      const xs = [], ys = [];
      for (let k = 0; k < ref.env.length; k++) {
        const i = r0 + k;
        if (i < 0 || i >= feat.n) continue;
        xs.push(ref.env[k]);
        ys.push(Math.max(0, feat.db[i] + 60) / 60);
      }
      const r = corr(xs, ys);
      toneScore = 100 * (0.6 * pitchScore + 0.4 * clamp01((r + 0.1) / 0.8));
      tip(0.45 * 60 * (1 - pitchScore), "Copy the original's ups and downs in pitch");
      tip(0.45 * 40 * (1 - clamp01((r + 0.1) / 0.8)), "Hit the loud words where the original does");
    } else {
      const want = tone(line.tone);
      let tonePitch = { level: 1, mg: 0, mt: 0 };     // (filled in by the pitch check below, for the tips)
      const loudScore = clamp01(1 - Math.abs(loud - want.loud) / 12);
      let pitchScore;
      if (!want.pts) {
        pitchScore = clamp01((unpitched / Math.max(1, spoken)) / 0.6);
      } else if (sts.length < 6) {
        pitchScore = 0.15;
      } else {
        const bins = 5, sums = new Array(bins).fill(0), cnts = new Array(bins).fill(0);
        sts.forEach(x => { const k = Math.min(bins - 1, Math.floor(x.k * bins)); sums[k] += x.st; cnts[k]++; });
        const got = [], tgt = [];
        for (let k = 0; k < bins; k++) if (cnts[k]) { got.push(sums[k] / cnts[k]); tgt.push(sampleCurve(want.pts, (k + 0.5) / bins)); }
        const mean = v => v.reduce((x, y) => x + y, 0) / v.length;
        const mg = mean(got), mt = mean(tgt);
        const level = clamp01(1 - Math.abs(mg - mt) / 7);
        const shape = clamp01(1 - got.reduce((s, g, k) => s + Math.abs((g - mg) - (tgt[k] - mt)), 0) / got.length / 3.5);
        // Lines with a clear movement (a question rising, a sad fall) also need the pitch to move the same way.
        const range = Math.max(...want.pts) - Math.min(...want.pts), w = clamp01((range - 1) / 4) * 0.4;
        const moved = Math.max(...got) - Math.min(...got);
        const follow = clamp01(corr(got, tgt)) * clamp01(moved / (range * 0.6));
        pitchScore = 0.35 * level + (0.65 - w) * shape + w * follow;
        tonePitch = { level, mg, mt };
      }
      toneScore = 100 * (0.45 * loudScore + 0.55 * pitchScore);
      const gap = want.loud - loud;                    // dB louder the line wanted than you were
      tip(0.45 * 45 * (1 - loudScore), gap > 0
        ? (line.tone === "shout" ? `Not loud enough: really SHOUT it (about ${Math.round(gap)} dB more)` : `A bit louder (about ${Math.round(gap)} dB)`)
        : (line.tone === "whisper" ? "Too loud for a whisper: drop right down" : `Too loud for this line: bring it down (about ${Math.round(-gap)} dB)`));
      if (!want.pts) tip(0.45 * 55 * (1 - pitchScore), "That had voice in it: breathe the words, no voice, for a whisper");
      else if (sts.length >= 6) {
        const lvl = tonePitch.level, d = tonePitch.mg - tonePitch.mt;
        if (lvl < 0.7) tip(0.45 * 55 * 0.35 * (1 - lvl), d < 0 ? "Pitch it higher" : "Pitch it lower (deeper)");
        tip(0.45 * 55 * (1 - pitchScore) * 0.6, {
          question: "Let it rise at the end, like a question", sad: "Let your voice fall away at the end",
          excited: "Bounce it: more up and down", evil: "Keep it low and steady", announce: "Build it up, louder and higher as it goes",
          shout: "Keep it high and strong the whole way", normal: "Say it naturally, settling down at the end",
        }[line.tone] || "Follow the dotted line's shape");
      } else tip(0.45 * 55 * (1 - pitchScore), "Use more voice: I couldn't hear a clear pitch");
    }
    tips.sort((a, b) => b.cost - a.cost);
    return { sync: Math.round(sync), tone: Math.round(toneScore), said: true, loud, coverage,
      tips: tips.slice(0, 2).map(x => x.text), onset, offset };
  }

  function corr(xs, ys) {
    const n = xs.length;
    if (n < 4) return 0;
    const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - mx, dy = ys[i] - my;
      sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
    }
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
  }

  // The original voice on one clip line, for scoring: loudness 0..1 and pitch (semitones) from t - 0.4 to t + d + 0.4.
  function reference(pcm, rate, t, d) {
    const a = Math.max(0, Math.floor((t - 0.4) * rate)), b = Math.min(pcm.length, Math.ceil((t + d + 0.4) * rate));
    const feat = analyze(pcm.subarray(a, b), rate);
    const lead = Math.round((a / rate - (t - 0.4)) * FPS);    // frames missing before the clip starts
    const peak = Math.max(...feat.db, -60), floor = pct(feat.db, 0.1);
    const env = [], pitch = [];
    for (let k = 0; k < lead; k++) { env.push(0); pitch.push(null); }
    for (let i = 0; i < feat.n; i++) {
      const e = clamp01((feat.db[i] - floor) / Math.max(6, peak - floor));
      env.push(+e.toFixed(3));
      pitch.push(feat.pitch[i] > 0 && e > 0.3 ? +toSt(feat.pitch[i]).toFixed(2) : null);
    }
    return { env, pitch };
  }

  // Lines in a clip: stretches where the loudness is well over the background, split at pauses, 0.5-8 s each.
  function findLines(pcm, rate) {
    const feat = analyze(resample(pcm, rate, 11025), 11025);
    const floor = pct(feat.db, 0.2), peak = pct(feat.db, 0.98);
    const thr = floor + Math.max(5, (peak - floor) * 0.42);
    const out = [];
    let start = -1, quiet = 0;
    for (let i = 0; i <= feat.n; i++) {
      const on = i < feat.n && feat.db[i] > thr;
      if (on) { if (start < 0) start = i; quiet = 0; continue; }
      if (start < 0) continue;
      quiet++;
      if (quiet > 18 || i === feat.n) {              // a pause over a third of a second ends a line
        const end = i - quiet + 1;
        if (end - start >= 25) out.push({ t: start / FPS, d: (end - start) / FPS });
        start = -1; quiet = 0;
      }
    }
    const lines = [];
    for (const ln of out) {                          // long stretches become several lines
      let t = ln.t, left = ln.d;
      while (left > 8) { lines.push({ t, d: 6 }); t += 6; left -= 6; }
      lines.push({ t, d: Math.max(0.6, left) });
    }
    return lines.slice(0, 12).map(x => ({ t: +Math.max(0, x.t - 0.05).toFixed(2), d: +(x.d + 0.1).toFixed(2), text: "" }));
  }

  // ---- WAV -------------------------------------------------------------------------------------------------------
  function wav(pcm, rate = RATE) {
    const buf = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data");
    v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return new Blob([buf], { type: "audio/wav" });
  }

  // ---- Microphone --------------------------------------------------------------------------------------------------
  // One open mic for the page. Keeps the last 30 seconds of sound with the audio clock time of each chunk, so a
  // take can be cut out exactly between two moments of the scene.
  // Settings (saved per browser by the page): which mic, a boost for quiet mics, the browser's auto level, and
  // headphones. The browser's call filters (echo cancelling and noise suppression) keep the scene's own sound out of
  // a take when it plays through speakers, but they squash the voice; with headphones on nothing leaks into the mic,
  // so they're turned off and the voice comes through as the mic hears it.
  // The sound is collected on the audio thread by an AudioWorklet (mic-worklet.js), so a busy page (drawing the
  // scene, playing the video) can't drop pieces of it. Browsers without AudioWorklet use a ScriptProcessor instead.
  const MIC_CHUNK = 2048;                     // samples a chunk; the live level and pitch are worked out per chunk
  let tapModule = null;
  function micTap(c) {
    if (!c.audioWorklet || !window.AudioWorkletNode) return Promise.resolve(false);
    if (!tapModule) tapModule = c.audioWorklet.addModule(new URL("mic-worklet.js?v=20261208a", HERE).href).then(() => true, () => false);
    return tapModule;
  }
  const Mic = {
    stream: null, node: null, gainNode: null, src: null, chunks: [], level: -90, peak: 0, clipAt: 0, hz: 0, error: null,
    listeners: new Set(), settings: { deviceId: "", gain: 1, auto: false, phones: false },
    opening: null, gen: 0,
    keep: 30,                                  // seconds of sound kept (the Voice Booth raises it for long lines)
    // Open the mic (once: asking again while it opens waits for the same answer). True when it's on.
    open() {
      if (this.stream) return Promise.resolve(true);
      if (!this.opening) {
        const p = this.start().finally(() => { if (this.opening === p) this.opening = null; });
        this.opening = p;
      }
      return this.opening;
    },
    async start() {
      const gen = this.gen;
      const c = audio();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this.error = "nomedia";
        return false;
      }
      const st = this.settings;
      const filters = !st.phones;
      const want = { echoCancellation: filters, noiseSuppression: filters, autoGainControl: !!st.auto, channelCount: 1 };
      let stream;
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: st.deviceId ? { ...want, deviceId: { exact: st.deviceId } } : want });
        } catch (e) {
          if (!st.deviceId || (e && e.name === "NotAllowedError")) throw e;
          stream = await navigator.mediaDevices.getUserMedia({ audio: want });     // that mic has gone: use the default
        }
      } catch (e) {
        this.error = e && e.name || "error";
        return false;
      }
      const worklet = await micTap(c);
      if (gen !== this.gen) {                  // closed while it was opening
        stream.getTracks().forEach(t => t.stop());
        return false;
      }
      this.stream = stream;
      this.error = null;
      const src = c.createMediaStreamSource(stream);
      const boost = c.createGain();
      boost.gain.value = Math.max(0.5, Math.min(8, +st.gain || 1));
      let node;
      if (worklet) {
        node = new AudioWorkletNode(c, "ace-mic-tap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
          channelCount: 1, channelCountMode: "explicit", processorOptions: { size: MIC_CHUNK } });
        node.port.onmessage = e => this.chunk(e.data.start, e.data.data, c.sampleRate);
      } else {
        node = c.createScriptProcessor(MIC_CHUNK, 1, 1);
        node.onaudioprocess = e => this.chunk(e.playbackTime - 2 * e.inputBuffer.duration,     // when it reached the mic
          new Float32Array(e.inputBuffer.getChannelData(0)), e.inputBuffer.sampleRate);
      }
      const sink = c.createGain();
      sink.gain.value = 0;
      src.connect(boost); boost.connect(node); node.connect(sink); sink.connect(c.destination);
      this.node = node; this.gainNode = boost; this.src = src; this.sink = sink;
      return true;
    },
    // One chunk of mic sound; `start` is the audio clock time of its first sample.
    chunk(start, data, rate) {
      let pk = 0;
      for (let i = 0; i < data.length; i++) {
        const a = Math.abs(data[i]);
        if (a > pk) pk = a;
        if (a > 1) data[i] = data[i] > 0 ? 1 : -1;                   // boosted past the top: keep it in range
      }
      this.peak = pk;
      if (pk >= 0.99) this.clipAt = performance.now();
      this.chunks.push({ start, data, rate });
      const keep = (this.keep || 30) * rate;
      let total = this.chunks.reduce((s, x) => s + x.data.length, 0);
      while (total > keep && this.chunks.length > 1) total -= this.chunks.shift().data.length;
      let s = 0;
      for (let i = 0; i < data.length; i++) s += data[i] * data[i];
      this.level = 10 * Math.log10(s / data.length + 1e-12);
      const small = resample(data, rate, 11025);
      this.hz = this.level > -50 ? yin(small, 0, Math.min(small.length, 900), 11025) : 0;
      this.listeners.forEach(fn => fn(this.level, this.hz, start));
    },
    // Close the mic (to open another one, or switch the auto level or headphones).
    close() {
      this.gen++;                              // a mic still opening is closed as soon as it arrives
      this.opening = null;
      if (this.stream) this.stream.getTracks().forEach(t => t.stop());
      [this.src, this.gainNode, this.node, this.sink].forEach(n => { try { n && n.disconnect(); } catch { /* gone */ } });
      if (this.node) {
        this.node.onaudioprocess = null;
        if (this.node.port) this.node.port.onmessage = null;
      }
      this.stream = null; this.node = null; this.gainNode = null; this.src = null; this.sink = null;
      this.chunks = []; this.level = -90; this.peak = 0;
    },
    setGain(x) {
      this.settings.gain = Math.max(0.5, Math.min(8, +x || 1));
      if (this.gainNode) this.gainNode.gain.setTargetAtTime(this.settings.gain, audio().currentTime, 0.02);
    },
    async reopen(changes) {
      Object.assign(this.settings, changes || {});
      const was = !!(this.stream || this.opening);
      this.close();
      return was ? this.open() : true;
    },
    // The microphones this browser can use (names show once the mic has been allowed).
    async devices() {
      try {
        return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput" && d.deviceId !== "communications");
      } catch { return []; }
    },
    get label() { const t = this.stream && this.stream.getAudioTracks()[0]; return t ? t.label : ""; },
    get clipping() { return performance.now() - this.clipAt < 1200; },
    // The sound between two audio clock times, at the audio clock's own rate.
    raw(from, to) {
      const c = audio(), rate = c.sampleRate, n = Math.max(0, Math.round((to - from) * rate));
      const out = new Float32Array(n);
      for (const ch of this.chunks) {
        const off = Math.round((ch.start - from) * rate);
        for (let i = 0; i < ch.data.length; i++) {
          const j = off + i;
          if (j >= 0 && j < n) out[j] = ch.data[i];
        }
      }
      return out;
    },
    // The same at RATE, for scoring.
    cut(from, to) { return resample(this.raw(from, to), audio().sampleRate, RATE); },
    // Wait until the clock passes `to` (and the last chunk has come in).
    wait(to) {
      const c = audio();
      // If the audio clock stops (the browser suspended sound), give up instead of waiting forever.
      return new Promise((resolve, reject) => {
        let last = c.currentTime, still = Date.now();
        const check = () => {
          if (c.currentTime >= to + 0.25) return resolve();
          if (c.currentTime !== last) { last = c.currentTime; still = Date.now(); }
          else if (Date.now() - still > 2500) return reject(new Error("clock"));
          setTimeout(check, 60);
        };
        check();
      });
    },
    // The sound between two times at RATE, for scoring (the mic check).
    async capture(from, to) {
      await this.wait(to);
      return this.cut(from, to);
    },
    // A take: { pcm } at RATE for scoring, and { full, rate }: the sound at full quality (the mic's own rate, up to
    // TAKE_RATE) for playing back and uploading.
    async take(from, to) {
      await this.wait(to);
      const src = audio().sampleRate, raw = this.raw(from, to), rate = Math.min(src, TAKE_RATE);
      return { pcm: resample(raw, src, RATE), full: rate === src ? raw : await rerate(raw, src, rate), rate };
    },
    listen(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  };

  // ---- Sound effects (synthesised) ---------------------------------------------------------------------------------
  let noiseBuf = null;
  function noise() {
    const c = audio();
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = c.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    return s;
  }
  function tone1(dest, when, type, f0, f1, dur, vol = 0.2, attack = 0.01) {
    const c = audio(), o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, when);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + dur);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g); g.connect(dest);
    o.start(when); o.stop(when + dur + 0.05);
    return o;
  }
  function noise1(dest, when, dur, type, f0, f1, vol = 0.3, q = 1, attack = 0.01) {
    const c = audio(), n = noise(), f = c.createBiquadFilter(), g = c.createGain();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, when);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + dur);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    n.connect(f); f.connect(g); g.connect(dest);
    n.start(when, Math.random()); n.stop(when + dur + 0.05);
    return n;
  }
  const SFX = {
    ding: (d, w) => { tone1(d, w, "sine", 1320, 1320, 0.9, 0.25); tone1(d, w, "sine", 2640, 2640, 0.5, 0.06); },
    boing: (d, w) => { const o = tone1(d, w, "sine", 180, 180, 0.7, 0.3); o.frequency.setValueAtTime(180, w); o.frequency.exponentialRampToValueAtTime(620, w + 0.12); o.frequency.exponentialRampToValueAtTime(240, w + 0.6); },
    sting: (d, w) => { [[0, 0.18], [0.22, 0.18], [0.46, 0.9]].forEach(([o, l], i) => tone1(d, w + o, "sawtooth", i < 2 ? 98 : 82, i < 2 ? 98 : 80, l, 0.14)); },
    alarm: (d, w) => { for (let i = 0; i < 6; i++) tone1(d, w + i * 0.26, "square", i % 2 ? 660 : 880, i % 2 ? 660 : 880, 0.24, 0.07, 0.005); },
    fanfare: (d, w) => { [392, 523, 659, 784].forEach((f, i) => tone1(d, w + i * 0.14, "sawtooth", f, f, i === 3 ? 0.9 : 0.16, 0.09)); tone1(d, w + 0.42, "sawtooth", 523, 523, 0.9, 0.06); },
    crash: (d, w) => { noise1(d, w, 1.2, "lowpass", 3000, 300, 0.45, 0.7); tone1(d, w, "sine", 70, 40, 0.5, 0.4); },
    news: (d, w) => { [523, 659, 784, 1046, 784].forEach((f, i) => tone1(d, w + i * 0.12, "triangle", f, f, i === 4 ? 0.6 : 0.14, 0.12)); },
    wind: (d, w) => { noise1(d, w, 2.6, "bandpass", 400, 1400, 0.25, 2, 0.8); },
    honk: (d, w) => { tone1(d, w, "sawtooth", 330, 290, 0.32, 0.16); tone1(d, w + 0.36, "sawtooth", 350, 300, 0.28, 0.14); },
    snap: (d, w) => { noise1(d, w, 0.08, "highpass", 2000, 2000, 0.6, 0.5, 0.002); noise1(d, w + 0.05, 0.06, "highpass", 1500, 1500, 0.4, 0.5, 0.002); },
    whoosh: (d, w) => { noise1(d, w, 0.7, "bandpass", 300, 3000, 0.35, 3, 0.2); },
    thunder: (d, w) => { noise1(d, w, 2.2, "lowpass", 800, 60, 0.6, 0.5, 0.02); },
    sword: (d, w) => { noise1(d, w, 0.25, "highpass", 3000, 6000, 0.2, 1); [2100, 3170, 4300].forEach(f => tone1(d, w + 0.05, "sine", f, f, 0.8, 0.05)); },
    clang: (d, w) => { [440, 693, 1021, 1460].forEach(f => tone1(d, w, "triangle", f, f * 0.98, 1.0, 0.07, 0.003)); },
    ring: (d, w) => { for (let i = 0; i < 2; i++) { tone1(d, w + i * 0.5, "sine", 1000, 1000, 0.35, 0.08); tone1(d, w + i * 0.5, "sine", 1250, 1250, 0.35, 0.06); } },
    purr: (d, w) => { const c = audio(), g = c.createGain(), lfo = c.createOscillator(); lfo.frequency.value = 24; const lg = c.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(g.gain); g.gain.value = 0.5; g.connect(d); noise1(g, w, 1.8, "lowpass", 260, 200, 0.5, 1, 0.2); lfo.start(w); lfo.stop(w + 1.9); },
    drumroll: (d, w) => { for (let i = 0; i < 30; i++) noise1(d, w + i * 0.05, 0.05, "bandpass", 1800, 1800, 0.2 + i * 0.004, 1, 0.003); noise1(d, w + 1.55, 1.0, "highpass", 5000, 5000, 0.25, 0.5, 0.005); },
    applause: (d, w) => { for (let i = 0; i < 90; i++) noise1(d, w + Math.random() * 2.2, 0.05, "bandpass", 1500 + Math.random() * 2000, 1500, 0.08 + Math.random() * 0.08, 2, 0.002); },
    waves: (d, w) => { noise1(d, w, 3.2, "lowpass", 500, 900, 0.3, 0.7, 1.2); },
    magic: (d, w) => { [660, 880, 1100, 1320, 1760, 2200].forEach((f, i) => tone1(d, w + i * 0.07, "sine", f, f * 1.02, 0.5, 0.08)); noise1(d, w, 0.8, "highpass", 6000, 9000, 0.06, 1, 0.1); },
    croak: (d, w) => { for (let i = 0; i < 2; i++) tone1(d, w + i * 0.3, "sawtooth", 140, 95, 0.22, 0.16); },
    count: (d, w) => tone1(d, w, "sine", 880, 880, 0.12, 0.15),
    go: (d, w) => tone1(d, w, "sine", 1320, 1320, 0.22, 0.18),
  };
  function sfx(name, when, dest) {
    const c = audio();
    const fn = SFX[name];
    if (fn) try { fn(dest || master, Math.max(c.currentTime, when ?? c.currentTime)); } catch { /* an old browser without one node type */ }
  }

  // ---- Drawing ---------------------------------------------------------------------------------------------------
  const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
  const hash = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

  const BG = {
    kitchen(g, t) {
      g.fillStyle = "#f6e7c8"; g.fillRect(0, 0, W, H);
      for (let y = 0; y < 430; y += 46) for (let x = (y / 46) % 2 ? -23 : 0; x < W; x += 46) { g.fillStyle = (x / 46 + y / 46) % 2 ? "#efdcb5" : "#f8ecd2"; g.fillRect(x + 2, y + 2, 42, 42); }
      g.fillStyle = "#8a5a3c"; g.fillRect(0, 430, W, 30);
      g.fillStyle = "#6b4329"; g.fillRect(0, 460, W, 260);
      g.fillStyle = "#cfd5de"; rr(g, 880, 250, 300, 180, 12); g.fill();             // oven hood + pots
      g.fillStyle = "#9aa3b0"; rr(g, 930, 380, 90, 50, 8); g.fill(); rr(g, 1050, 395, 70, 35, 8); g.fill();
      for (let i = 0; i < 3; i++) { g.globalAlpha = 0.25; g.fillStyle = "#fff"; g.beginPath(); g.arc(975 + Math.sin(t * 2 + i) * 10, 350 - ((t * 40 + i * 30) % 90), 14, 0, 7); g.fill(); g.globalAlpha = 1; }
      g.fillStyle = "#c84b31"; rr(g, 120, 300, 200, 130, 10); g.fill();                // lasagne dish
      g.fillStyle = "#f2c14e"; rr(g, 135, 300, 170, 30, 6); g.fill();
      g.fillStyle = "#ffd23f"; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(150 + i * 32, 300); g.lineTo(162 + i * 32, 282); g.lineTo(174 + i * 32, 300); g.fill(); }
    },
    space(g, t) {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#090b25"); gr.addColorStop(1, "#1b1446");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 120; i++) { g.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(t * 1.5 + i)); g.fillStyle = "#fff"; g.fillRect(hash(i) * W, hash(i + 9) * 460, 2, 2); }
      g.globalAlpha = 1;
      g.fillStyle = "#e0785a"; g.beginPath(); g.arc(1080, 140, 70, 0, 7); g.fill();
      g.strokeStyle = "rgba(255,220,180,.6)"; g.lineWidth = 6; g.beginPath(); g.ellipse(1080, 140, 120, 22, -0.3, 0, 7); g.stroke();
      g.fillStyle = "#2a2f4a"; g.fillRect(0, 470, W, 250);                             // control deck
      g.fillStyle = "#3a4166"; rr(g, 60, 420, W - 120, 80, 14); g.fill();
      for (let i = 0; i < 14; i++) { g.fillStyle = ["#41e07a", "#ffd23f", "#5eb3f2"][i % 3]; g.globalAlpha = 0.5 + 0.5 * Math.sin(t * 3 + i); g.beginPath(); g.arc(120 + i * 75, 445, 7, 0, 7); g.fill(); }
      g.globalAlpha = 1;
      g.fillStyle = "#ff3b47"; g.beginPath(); g.arc(W / 2, 470, 26, Math.PI, 0); g.fill();            // THE button
      g.fillStyle = "#c71f2b"; g.fillRect(W / 2 - 34, 468, 68, 10);
    },
    castle(g, t) {
      g.fillStyle = "#4b4f61"; g.fillRect(0, 0, W, H);
      for (let y = 0; y < 520; y += 40) for (let x = (y / 40) % 2 ? -40 : 0; x < W; x += 80) { g.fillStyle = hash(x + y) > 0.5 ? "#555a6e" : "#50556a"; g.fillRect(x + 2, y + 2, 76, 36); }
      [[200, "#b3263a"], [W - 200, "#2b55b3"]].forEach(([x, c]) => { g.fillStyle = c; g.beginPath(); g.moveTo(x - 60, 40); g.lineTo(x + 60, 40); g.lineTo(x + 60, 300); g.lineTo(x, 260); g.lineTo(x - 60, 300); g.fill(); g.fillStyle = "#f5c542"; g.beginPath(); g.arc(x, 140, 26, 0, 7); g.fill(); });
      [380, W - 380].forEach((x, i) => { g.fillStyle = "#6b4329"; g.fillRect(x - 6, 200, 12, 50); const f = 1 + 0.15 * Math.sin(t * 12 + i * 3); g.fillStyle = "#ffb347"; g.beginPath(); g.ellipse(x, 188, 14 * f, 26 * f, 0, 0, 7); g.fill(); g.fillStyle = "#fff3b0"; g.beginPath(); g.ellipse(x, 194, 6, 12 * f, 0, 0, 7); g.fill(); });
      g.fillStyle = "#7a2230"; g.fillRect(0, 520, W, 200);
      g.fillStyle = "#992b3c"; g.fillRect(W / 2 - 200, 520, 400, 200);
      g.fillStyle = "#c9a227"; rr(g, W / 2 + 140, 330, 160, 200, 18); g.fill();          // throne
      g.fillStyle = "#8f1d2c"; rr(g, W / 2 + 160, 350, 120, 160, 12); g.fill();
    },
    news(g, t) {
      const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, "#0e2a5c"); gr.addColorStop(1, "#1d4c9a");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.strokeStyle = "rgba(255,255,255,.07)"; g.lineWidth = 2;
      for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(300, 260, 60 + i * 50, 0, 7); g.stroke(); }
      g.fillStyle = "#c8102e"; g.fillRect(0, 640, W, 50);                               // ticker
      g.fillStyle = "#fff"; g.font = "700 28px Rajdhani, sans-serif"; g.textBaseline = "middle";
      g.fillText("ACE NEWS", 18, 665);
      g.fillStyle = "#0b1730"; g.fillRect(150, 642, W - 150, 46); g.fillStyle = "#fff"; g.font = "600 24px Rajdhani, sans-serif";
      const tick = "LOCAL MAN STILL STUCK IN BRONZE  ·  GOOSE PROMOTED TO PRODUCER  ·  WEATHER: YES  ·  ";
      g.save(); g.beginPath(); g.rect(150, 642, W - 150, 46); g.clip(); const w = g.measureText(tick).width; const x = 160 - (t * 90) % w; g.fillText(tick + tick, x, 665); g.restore();
    },
    forest(g, t) {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#07101f"); gr.addColorStop(1, "#132a2a");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.fillStyle = "#f6f1d0"; g.beginPath(); g.arc(1040, 110, 46, 0, 7); g.fill();
      for (let i = 0; i < 60; i++) { g.fillStyle = "rgba(255,255,255,.7)"; g.fillRect(hash(i) * W, hash(i + 3) * 300, 2, 2); }
      for (let i = 0; i < 9; i++) { const x = i * 160 + 30, h = 300 + hash(i) * 120; g.fillStyle = i % 2 ? "#0c2219" : "#10291f"; g.beginPath(); g.moveTo(x, 560 - h); g.lineTo(x - 90, 560); g.lineTo(x + 90, 560); g.fill(); }
      g.fillStyle = "#16301f"; g.fillRect(0, 540, W, 180);
      const fx = W / 2, fy = 600;                                                        // campfire
      const glow = g.createRadialGradient(fx, fy, 10, fx, fy, 380); glow.addColorStop(0, "rgba(255,150,60,.45)"); glow.addColorStop(1, "rgba(255,150,60,0)");
      g.fillStyle = glow; g.fillRect(0, 0, W, H);
      g.fillStyle = "#5a3820"; g.save(); g.translate(fx, fy + 20); g.rotate(0.3); g.fillRect(-60, -8, 120, 16); g.rotate(-0.6); g.fillRect(-60, -8, 120, 16); g.restore();
      for (let i = 0; i < 3; i++) { const f = 1 + 0.2 * Math.sin(t * 10 + i * 2); g.fillStyle = ["#ff6a2b", "#ffb347", "#fff1a8"][i]; g.beginPath(); g.ellipse(fx, fy - 20 + i * 6, (40 - i * 12) * f, (60 - i * 16) * f, 0, 0, 7); g.fill(); }
    },
    tower(g, t) {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#1a0f2e"); gr.addColorStop(1, "#3a1d4a");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.fillStyle = "#2a1f3d"; g.beginPath(); g.arc(W / 2, 300, 230, Math.PI, 0); g.lineTo(W / 2 + 230, 300); g.lineTo(W / 2 - 230, 300); g.fill();    // window
      g.fillStyle = "#0b0716"; g.beginPath(); g.arc(W / 2, 300, 200, Math.PI, 0); g.fill(); g.fillRect(W / 2 - 200, 300, 400, 120);
      g.strokeStyle = "#2a1f3d"; g.lineWidth = 14; g.beginPath(); g.moveTo(W / 2, 100); g.lineTo(W / 2, 420); g.moveTo(W / 2 - 200, 300); g.lineTo(W / 2 + 200, 300); g.stroke();
      if (t % 7 > 6.75) { g.fillStyle = "rgba(200,180,255,.45)"; g.beginPath(); g.arc(W / 2, 300, 200, Math.PI, 0); g.fill(); g.fillRect(W / 2 - 200, 300, 400, 120); }
      g.fillStyle = "#33274a"; g.fillRect(0, 520, W, 200);
      for (let x = 0; x < W; x += 120) { g.fillStyle = "#3d2f57"; g.fillRect(x + 3, 523, 114, 60); }
      for (let i = 0; i < 18; i++) { const k = (t * 0.15 + hash(i)) % 1; g.globalAlpha = 0.6 * (1 - k); g.fillStyle = "#b48df0"; g.beginPath(); g.arc(hash(i + 2) * W, 520 - k * 400, 3, 0, 7); g.fill(); }
      g.globalAlpha = 1;
    },
    office(g, t) {
      g.fillStyle = "#dfe6ee"; g.fillRect(0, 0, W, H);
      g.fillStyle = "#c9d3de"; for (let x = 0; x < W; x += 160) g.fillRect(x, 0, 6, 480);
      g.fillStyle = "#b0bccb"; rr(g, 120, 60, 240, 150, 6); g.fill(); g.fillStyle = "#fff"; g.font = "700 30px Rajdhani, sans-serif"; g.textAlign = "center"; g.fillText("ACE HELPDESK", 240, 120); g.font = "600 20px Rajdhani, sans-serif"; g.fillText("Days without incident: 0", 240, 160); g.textAlign = "left";
      g.fillStyle = "#8c6a4a"; g.fillRect(0, 480, W, 30); g.fillStyle = "#6e5138"; g.fillRect(0, 510, W, 210);
      g.fillStyle = "#3a4558"; rr(g, 420, 380, 150, 100, 8); g.fill(); g.fillStyle = "#79e0ff"; rr(g, 430, 390, 130, 76, 4); g.fill();
      g.fillStyle = "#2a8a4a"; g.beginPath(); g.ellipse(660, 430, 30, 50, 0, 0, 7); g.fill(); g.fillStyle = "#b5651d"; g.fillRect(640, 450, 40, 30);
    },
    stage(g, t) {
      g.fillStyle = "#120a1e"; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 2; i++) { const x = i ? W - 160 : 0; const gr = g.createLinearGradient(x, 0, x + 160, 0); gr.addColorStop(0, i ? "#5a0f1d" : "#8a1a2e"); gr.addColorStop(1, i ? "#8a1a2e" : "#5a0f1d"); g.fillStyle = gr; g.fillRect(x, 0, 160, 600); }
      g.fillStyle = "#8a1a2e"; for (let x = 0; x < W; x += 80) { g.beginPath(); g.arc(x + 40, 0, 50, 0, Math.PI); g.fill(); }
      for (let i = 0; i < 2; i++) { const x = W / 2 + (i ? 1 : -1) * Math.sin(t * 0.8 + i) * 300; const gr = g.createRadialGradient(x, 520, 10, x, 520, 260); gr.addColorStop(0, "rgba(255,240,200,.28)"); gr.addColorStop(1, "rgba(255,240,200,0)"); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
      g.fillStyle = "#6b4329"; g.fillRect(0, 560, W, 160); g.fillStyle = "#7d5134"; for (let x = 0; x < W; x += 90) g.fillRect(x, 560, 4, 160);
      g.fillStyle = "#0b0712"; for (let i = 0; i < 18; i++) { g.beginPath(); g.arc(i * 76 + 20, 720, 40 + hash(i) * 10, Math.PI, 0); g.fill(); }
      g.fillStyle = "#f5c542"; g.font = "700 46px Rajdhani, sans-serif"; g.textAlign = "center"; g.fillText("★ ACE'S GOT TALENT ★", W / 2, 60); g.textAlign = "left";
    },
    ship(g, t) {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#7fc8f0"); gr.addColorStop(1, "#d8f0ff");
      g.fillStyle = gr; g.fillRect(0, 0, W, 380);
      g.fillStyle = "#fff6c2"; g.beginPath(); g.arc(1100, 90, 50, 0, 7); g.fill();
      g.fillStyle = "#e8c77a"; g.beginPath(); g.ellipse(980, 360, 180, 40, 0, Math.PI, 0); g.fill();    // island + a big shed
      g.fillStyle = "#e4572e"; g.fillRect(930, 300, 110, 50); g.fillStyle = "#fff"; g.fillRect(950, 312, 70, 10);
      g.fillStyle = "#2f7a3a"; g.beginPath(); g.ellipse(870, 325, 26, 12, -0.4, 0, 7); g.fill(); g.fillStyle = "#6b4329"; g.fillRect(866, 325, 6, 30);
      for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? "#2d7fb8" : "#2470a6"; g.beginPath(); g.moveTo(0, 360 + i * 12); for (let x = 0; x <= W; x += 40) g.lineTo(x, 360 + i * 12 + Math.sin(x / 60 + t * 2 + i) * 6); g.lineTo(W, 720); g.lineTo(0, 720); g.fill(); }
      g.fillStyle = "#8a5a3c"; g.fillRect(0, 470, W, 250);                               // deck
      g.fillStyle = "#6b4329"; for (let x = 0; x < W; x += 70) g.fillRect(x, 470, 4, 250);
      g.fillStyle = "#5a3820"; g.fillRect(0, 450, W, 24);
      g.fillStyle = "#5a3820"; g.fillRect(560, 0, 22, 470);
    },
  };

  // Things in front of the characters (the news desk).
  const FG = {
    news(g) {
      g.fillStyle = "#e8edf5"; rr(g, 60, 500, 520, 160, 10); g.fill();
      g.fillStyle = "#c8102e"; g.fillRect(60, 500, 520, 22);
    },
  };

  // One character. o: { x, y, s (scale), face (1 right, -1 left), mood, mouth (0..1), color, shape, hat, blink, look }
  function puppet(g, ch, o, t) {
    const s = o.s, c = ch.color || "#a78bfa";
    g.save();
    g.translate(o.x, o.y);
    g.rotate(o.rot || 0);
    g.scale(s * (o.squash ? 1 + o.squash : 1), s * (o.squash ? 1 - o.squash : 1));
    const shade = shadeOf(c, -0.22), lite = shadeOf(c, 0.25);
    g.fillStyle = "rgba(0,0,0,.22)"; g.beginPath(); g.ellipse(0, 4, 90, 16, 0, 0, 7); g.fill();     // shadow
    if (o.frog) { frog(g, o, t); g.restore(); return; }
    // Body
    const bodyGrad = g.createLinearGradient(0, -260, 0, 0); bodyGrad.addColorStop(0, lite); bodyGrad.addColorStop(1, shade);
    g.fillStyle = bodyGrad;
    let headY = -170, eyeY = -175, mouthY = -120;
    if (ch.shape === "box") {
      rr(g, -78, -230, 156, 230, 26); g.fill();
      g.fillStyle = shadeOf(c, -0.35); rr(g, -50, -238, 40, 12, 4); g.fill(); rr(g, 10, -238, 40, 12, 4); g.fill();   // toaster slots / visor top
      eyeY = -160; mouthY = -100; headY = -170;
    } else if (ch.shape === "tall") {
      rr(g, -62, -300, 124, 300, 60); g.fill();
      eyeY = -230; mouthY = -178; headY = -240;
    } else if (ch.shape === "bird") {
      g.beginPath(); g.ellipse(0, -110, 80, 110, 0, 0, 7); g.fill();
      g.fillStyle = shade; g.beginPath(); g.ellipse(-o.face * 40, -100, 46, 70, o.face * 0.5, 0, 7); g.fill();   // wing
      g.fillStyle = "#f2a33a"; g.fillRect(-26, -4, 10, 8); g.fillRect(16, -4, 10, 8);
      eyeY = -165; mouthY = -128; headY = -170;
    } else {
      g.beginPath(); g.ellipse(0, -115, 92, 115, 0, 0, 7); g.fill();
      eyeY = -150; mouthY = -95; headY = -160;
    }
    // Arms (a little wave while talking)
    if (ch.shape !== "bird") {
      g.strokeStyle = shade; g.lineWidth = 16; g.lineCap = "round";
      const wave = o.mouth * 0.6 + (o.arm || 0);
      const ax = ch.shape === "tall" ? 58 : ch.shape === "box" ? 76 : 84, ay = ch.shape === "tall" ? -150 : -100;
      g.beginPath(); g.moveTo(-ax, ay); g.quadraticCurveTo(-ax - 30, ay + 40, -ax - 14, ay + 80 - wave * 60); g.stroke();
      g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(ax + 30, ay + 40 - wave * 50, ax + 18, ay + 80 - wave * 110); g.stroke();
    }
    // Face
    const fx = o.face * 12 + (o.look || 0) * 6;
    const mood = o.mood || "calm";
    const eyeH = mood === "surprised" || mood === "scared" ? 30 : mood === "evil" ? 13 : 24;
    const blink = o.blink ? 0.12 : 1;
    [-28, 28].forEach(dx => {
      g.fillStyle = "#fff"; g.beginPath(); g.ellipse(fx + dx, eyeY, 20, eyeH * blink, 0, 0, 7); g.fill();
      g.fillStyle = "#1b1b24"; g.beginPath(); g.arc(fx + dx + o.face * 6, eyeY + (mood === "sad" ? 6 : 2), 9 * Math.min(1, blink * 2), 0, 7); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(fx + dx + o.face * 6 + 3, eyeY - 2, 3, 0, 7); g.fill();
    });
    // Brows
    g.strokeStyle = "#1b1b24"; g.lineWidth = 7; g.lineCap = "round";
    const br = { angry: 0.35, evil: 0.3, sad: -0.35, scared: -0.3, surprised: 0, happy: -0.1, calm: 0 }[mood] ?? 0;
    const by = eyeY - eyeH - 14 - (mood === "surprised" ? 10 : 0);
    [-1, 1].forEach(side => {
      g.save(); g.translate(fx + side * 28, by); g.rotate(side * br);
      g.beginPath(); g.moveTo(-16, 0); g.lineTo(16, 0); g.stroke(); g.restore();
    });
    // Beak or mouth
    const open = clamp01(o.mouth);
    if (ch.shape === "bird") {
      g.fillStyle = "#f2a33a";
      g.beginPath(); g.moveTo(fx + o.face * 4 - 18, mouthY - 6); g.lineTo(fx + o.face * 52, mouthY - 2 - open * 4); g.lineTo(fx + o.face * 4 + 18, mouthY - 6); g.fill();
      g.fillStyle = "#d9822b";
      g.beginPath(); g.moveTo(fx + o.face * 4 - 14, mouthY); g.lineTo(fx + o.face * 44, mouthY + 2 + open * 22); g.lineTo(fx + o.face * 4 + 14, mouthY); g.fill();
    } else {
      const mw = 26 + open * 10, mh = 4 + open * 34;
      if (open > 0.06) {
        g.fillStyle = "#3a1020"; g.beginPath(); g.ellipse(fx, mouthY + mh / 3, mw, mh / 2 + 3, 0, 0, 7); g.fill();
        g.fillStyle = "#f06a7a"; g.beginPath(); g.ellipse(fx, mouthY + mh / 2 + 2, mw * 0.55, mh / 4 + 1, 0, 0, 7); g.fill();
      } else {
        g.strokeStyle = "#1b1b24"; g.lineWidth = 6; g.beginPath();
        const curve = { happy: 14, sad: -12, angry: -6, scared: -8, evil: 10, surprised: 0, calm: 5 }[mood] ?? 4;
        if (mood === "surprised") { g.arc(fx, mouthY + 4, 9, 0, 7); } else { g.moveTo(fx - 24, mouthY); g.quadraticCurveTo(fx, mouthY + curve, fx + 24, mouthY + (mood === "evil" ? -8 : 0)); }
        g.stroke();
      }
    }
    if (mood === "scared" || o.sweat) { g.fillStyle = "#8fd3ff"; g.beginPath(); g.ellipse(fx + 64, eyeY - 10 + (t * 30) % 20, 7, 11, 0, 0, 7); g.fill(); }
    hat(g, ch.hat, fx, headY, ch, t, o);
    g.restore();
  }

  function frog(g, o, t) {
    g.fillStyle = "#4cbf5a"; g.beginPath(); g.ellipse(0, -50, 80, 52, 0, 0, 7); g.fill();
    [-34, 34].forEach(dx => { g.fillStyle = "#4cbf5a"; g.beginPath(); g.arc(dx, -100, 26, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(dx, -102, 16, 0, 7); g.fill(); g.fillStyle = "#111"; g.beginPath(); g.arc(dx + o.face * 4, -102, 8, 0, 7); g.fill(); });
    g.strokeStyle = "#1e5a26"; g.lineWidth = 6; g.beginPath(); g.moveTo(-40, -50 + o.mouth * 10); g.quadraticCurveTo(0, -30 + o.mouth * 30, 40, -50 + o.mouth * 10); g.stroke();
    g.fillStyle = "#3b4cc0"; g.beginPath(); g.moveTo(-40, -118); g.lineTo(0, -210); g.lineTo(40, -118); g.fill();          // the wizard hat survived
  }

  function hat(g, kind, x, y, ch, t, o) {
    const top = ch.shape === "tall" ? -300 : ch.shape === "box" ? -238 : ch.shape === "bird" ? -220 : -228;
    g.save();
    switch (kind) {
      case "chef":
        g.fillStyle = "#fff"; g.fillRect(x - 50, top - 30, 100, 36);
        [-36, 0, 36].forEach(dx => { g.beginPath(); g.arc(x + dx, top - 46, 32, 0, 7); g.fill(); }); break;
      case "crown":
        g.fillStyle = "#f5c542"; g.beginPath(); g.moveTo(x - 55, top + 8); g.lineTo(x - 55, top - 36); g.lineTo(x - 28, top - 10); g.lineTo(x, top - 50); g.lineTo(x + 28, top - 10); g.lineTo(x + 55, top - 36); g.lineTo(x + 55, top + 8); g.fill();
        g.fillStyle = "#e0245e"; g.beginPath(); g.arc(x, top - 8, 8, 0, 7); g.fill(); break;
      case "headset":
        g.strokeStyle = "#2b2f3a"; g.lineWidth = 10; g.beginPath(); g.arc(x, top + 70, 80, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
        g.fillStyle = "#2b2f3a"; rr(g, x - 92, top + 50, 22, 48, 8); g.fill(); rr(g, x + 70, top + 50, 22, 48, 8); g.fill();
        g.strokeStyle = "#2b2f3a"; g.lineWidth = 5; g.beginPath(); g.moveTo(x + 80, top + 96); g.quadraticCurveTo(x + 70, top + 150, x + 30, top + 150); g.stroke(); break;
      case "helmet":
        g.strokeStyle = "rgba(200,230,255,.8)"; g.lineWidth = 6; g.fillStyle = "rgba(180,220,255,.18)";
        g.beginPath(); g.arc(x - 12 * (o.face || 1), top + 110, 118, 0, 7); g.fill(); g.stroke();
        g.fillStyle = "rgba(255,255,255,.5)"; g.beginPath(); g.ellipse(x - 60, top + 40, 18, 34, 0.5, 0, 7); g.fill(); break;
      case "feather":
        g.fillStyle = "#3b5bdb"; g.beginPath(); g.ellipse(x, top + 2, 70, 18, 0, 0, 7); g.fill(); rr(g, x - 46, top - 30, 92, 34, 12); g.fill();
        g.fillStyle = "#ff6b6b"; g.save(); g.translate(x + 30, top - 30); g.rotate(0.5 + Math.sin(t * 3) * 0.1); g.beginPath(); g.ellipse(0, -40, 12, 44, 0, 0, 7); g.fill(); g.restore(); break;
      case "hood":
        g.fillStyle = "#ffd23f"; g.beginPath(); g.arc(x, top + 70, 98, Math.PI, 0); g.fill(); break;
      case "scout":
        g.fillStyle = "#7a5c2e"; g.beginPath(); g.ellipse(x, top + 6, 86, 16, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(x - 46, top + 4); g.lineTo(x, top - 48); g.lineTo(x + 46, top + 4); g.fill(); break;
      case "beanie":
        g.fillStyle = "#e0245e"; g.beginPath(); g.arc(x, top + 26, 70, Math.PI, 0); g.fill(); g.fillStyle = "#fff"; g.fillRect(x - 72, top + 16, 144, 16); g.beginPath(); g.arc(x, top - 50, 16, 0, 7); g.fill(); break;
      case "knight":
        g.fillStyle = "#9aa3b0"; rr(g, x - 70, top - 20, 140, 70, 18); g.fill();
        g.fillStyle = "#e0245e"; g.beginPath(); g.ellipse(x, top - 40, 14, 30, 0, 0, 7); g.fill(); break;
      case "horns":
        g.fillStyle = "#1b1030"; [-1, 1].forEach(sd => { g.beginPath(); g.moveTo(x + sd * 30, top + 20); g.quadraticCurveTo(x + sd * 80, top - 10, x + sd * 64, top - 64); g.quadraticCurveTo(x + sd * 56, top - 10, x + sd * 10, top + 20); g.fill(); }); break;
      case "tophat":
        g.fillStyle = "#1b1b24"; g.fillRect(x - 70, top - 6, 140, 14); g.fillRect(x - 44, top - 86, 88, 82);
        g.fillStyle = "#e0245e"; g.fillRect(x - 44, top - 26, 88, 14); break;
      case "pirate":
        g.fillStyle = "#1b1b24"; g.beginPath(); g.moveTo(x - 100, top + 10); g.quadraticCurveTo(x, top - 80, x + 100, top + 10); g.quadraticCurveTo(x, top - 10, x - 100, top + 10); g.fill();
        g.fillStyle = "#fff"; g.beginPath(); g.arc(x, top - 18, 10, 0, 7); g.fill(); break;
      case "wizard":
        g.fillStyle = "#3b4cc0"; g.beginPath(); g.moveTo(x - 76, top + 14); g.lineTo(x + 10, top - 120); g.lineTo(x + 76, top + 14); g.fill();
        g.fillStyle = "#f5c542"; [[-20, -30], [20, -60], [0, -10]].forEach(([dx, dy]) => { g.beginPath(); g.arc(x + dx, top + dy, 6, 0, 7); g.fill(); }); break;
    }
    g.restore();
  }

  function shadeOf(hex, k) {
    const n = parseInt(hex.slice(1), 16);
    let r = n >> 16, gg = (n >> 8) & 255, b = n & 255;
    const f = v => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
    return `rgb(${f(r)},${f(gg)},${f(b)})`;
  }

  // ---- Screen: draws one moment of a scene or a clip -----------------------------------------------------------------
  class Screen {
    constructor(canvas) {
      this.canvas = canvas;
      canvas.width = W; canvas.height = H;
      this.g = canvas.getContext("2d");
      this.scene = null; this.clip = null; this.video = null;
      this.over = null;                // what to draw on top: { lane, countdown, label, subtitles }
    }
    setScene(scene) { this.scene = scene; this.clip = null; }
    setClip(clip, video) { this.clip = clip; this.scene = null; this.video = video; }

    // Character positions and moods at scene time t (beats: jump, shake, lean, enter, exit, fall, frog, zoom ...).
    pose(t, mouths) {
      const sc = this.scene, out = {};
      const n = sc.cast.length;
      sc.cast.forEach((ch, i) => {
        const o = { x: (ch.x ?? (i + 1) / (n + 1)) * W, y: 600, s: 0.95 * (ch.size || 1), face: ch.face || 1, mood: "calm", mouth: 0, rot: 0, look: 0 };
        if (ch.screen) { o.y = 470; o.s *= 0.62; }
        o.y += Math.sin(t * 2.2 + i * 1.7) * 3;                 // breathing
        o.blink = (t * 0.9 + i * 0.37) % 3.2 < 0.12;
        for (const ln of sc.lines) if (ln.who === ch.id && ln.t <= t + 0.2 && ln.mood) o.mood = ln.mood;
        for (const b of sc.beats || []) {
          if (b.who && b.who !== ch.id) continue;
          const k = t - b.t;
          if (k < 0 && b.do !== "enter") continue;
          if (b.do === "jump" && k < 0.55) { o.y -= Math.sin(k / 0.55 * Math.PI) * 90; o.squash = k < 0.1 ? 0.12 : 0; }
          if (b.do === "shake" && k < 0.7) o.x += Math.sin(k * 60) * 12 * (1 - k / 0.7);
          if (b.do === "lean" && k < 1.6) o.rot = o.face * 0.18 * Math.sin(Math.min(1, k / 0.25) * Math.PI / 2) * (k > 1.2 ? (1.6 - k) / 0.4 : 1);
          if (b.do === "enter") o.x += (o.face > 0 ? -1 : 1) * (1 - ease((t - b.t) / 0.7)) * 700;
          if (b.do === "exit" && k > 0) o.x += (o.face > 0 ? -1 : 1) * -1 * ease(k / 0.8) * 900;
          if (b.do === "fall" && k > 0) { o.rot = -o.face * Math.min(1.45, k * 4); o.y += Math.min(1, k * 4) * 30; }
          if (b.do === "frog" && k > 0) o.frog = true;
        }
        if (mouths && mouths[ch.id] != null) o.mouth = mouths[ch.id];
        out[ch.id] = o;
      });
      return out;
    }

    // Who is talking at time t (for preview mouths when there's no audio).
    speaker(t) {
      const lines = this.scene ? this.scene.lines : this.clip ? this.clip.lines : [];
      return lines.findIndex(ln => t >= ln.t && t <= ln.t + ln.d);
    }

    draw(t, mouths = {}) {
      const g = this.g;
      g.save();
      g.clearRect(0, 0, W, H);
      if (this.scene) this.drawScene(g, t, mouths);
      else if (this.clip) this.drawClip(g, t);
      else { g.fillStyle = "#0b0a14"; g.fillRect(0, 0, W, H); }
      g.restore();
      this.drawOver(g, t);
    }

    drawScene(g, t, mouths) {
      const sc = this.scene;
      // Camera: zoom on a character for a beat
      let zoom = 1, zx = W / 2, zy = H / 2;
      for (const b of sc.beats || []) {
        if (b.do === "zoom" && t >= b.t) {
          const end = (sc.beats.find(x => x.do === "unzoom" && x.t > b.t) || { t: 1e9 }).t;
          if (t < end + 0.4) {
            const k = t < end ? ease((t - b.t) / 0.35) : 1 - ease((t - end) / 0.4);
            const ch = sc.cast.find(c => c.id === b.who);
            zoom = 1 + 0.35 * k; zx = lerp(W / 2, (ch.x ?? 0.5) * W, k); zy = lerp(H / 2, 400, k);
          }
        }
      }
      g.translate(W / 2, H / 2); g.scale(zoom, zoom); g.translate(-zx, -zy);
      (BG[sc.bg] || BG.stage)(g, t);
      const poses = this.pose(t, mouths);
      // Screen characters sit inside a monitor (the reporter in the storm, the caller)
      for (const ch of sc.cast) if (ch.screen) this.monitor(g, ch, poses[ch.id], t);
      for (const ch of sc.cast) if (!ch.screen) puppet(g, ch, poses[ch.id], t);
      if (FG[sc.bg]) FG[sc.bg](g, t);
      // Extras that beats bring in
      for (const b of sc.beats || []) {
        const k = t - b.t;
        if (b.do === "goose" && k > 0) {
          const ch = sc.cast.find(c => c.screen) || sc.cast[1];
          const p = poses[ch.id];
          goose(g, p.x + 110, p.y - 20 - Math.abs(Math.sin(t * 3)) * 6, t);
        }
        if (b.do === "cat" && k > 0) {
          const ch = sc.cast.find(c => c.screen) || sc.cast[1];
          const p = poses[ch.id];
          cat(g, p.x - 40, p.y - 120, t);
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      for (const b of sc.beats || []) {
        const k = t - b.t;
        if (b.do === "flash" && k >= 0 && k < 0.5) { g.fillStyle = `rgba(255,255,255,${0.85 * (1 - k / 0.5)})`; g.fillRect(0, 0, W, H); }
        if (b.do === "spot" && k >= 0 && k < 2.2) {
          const ch = sc.cast.find(c => c.id === b.who), x = (ch.x ?? 0.5) * W;
          const gr = g.createRadialGradient(x, 420, 60, x, 420, 360);
          gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, `rgba(0,0,0,${0.75 * Math.min(1, k * 4, (2.2 - k) * 3)})`);
          g.fillStyle = gr; g.fillRect(0, 0, W, H);
        }
      }
      g.fillStyle = "rgba(0,0,0,.0)";
    }

    monitor(g, ch, o, t) {
      const x = o.x, y = 300, w = 400, h = 260;
      g.fillStyle = "#1c2230"; rr(g, x - w / 2 - 14, y - h / 2 - 14, w + 28, h + 28, 16); g.fill();
      g.save(); rr(g, x - w / 2, y - h / 2, w, h, 8); g.clip();
      const stormy = this.scene.bg === "news";
      const gr = g.createLinearGradient(0, y - h / 2, 0, y + h / 2);
      gr.addColorStop(0, stormy ? "#4a5568" : "#f2e6d8"); gr.addColorStop(1, stormy ? "#1f2937" : "#d9c6b0");
      g.fillStyle = gr; g.fillRect(x - w / 2, y - h / 2, w, h);
      if (stormy) {
        g.strokeStyle = "rgba(200,220,255,.55)"; g.lineWidth = 2;
        for (let i = 0; i < 40; i++) { const rx = x - w / 2 + ((hash(i) * w + t * 500) % w), ry = y - h / 2 + ((hash(i + 5) * h + t * 700) % h); g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx - 14, ry + 22); g.stroke(); }
      }
      const p = { ...o, y: y + h / 2 + 10, s: o.s * 1.0, x: x + Math.sin(t * (stormy ? 9 : 1)) * (stormy ? 4 : 0) };
      puppet(g, ch, p, t);
      g.restore();
      g.fillStyle = "#e0245e"; rr(g, x - w / 2 + 12, y - h / 2 + 12, 70, 26, 6); g.fill();
      g.fillStyle = "#fff"; g.font = "700 18px Rajdhani, sans-serif"; g.textBaseline = "middle"; g.fillText(stormy ? "LIVE" : "CALL", x - w / 2 + 24, y - h / 2 + 26);
      g.fillStyle = "#fff"; rr(g, x - w / 2, y + h / 2 + 18, w, 34, 6); g.fill();
      g.fillStyle = "#1b1b24"; g.font = "700 20px Rajdhani, sans-serif"; g.fillText(ch.name.toUpperCase(), x - w / 2 + 12, y + h / 2 + 36);
    }

    drawClip(g, t) {
      g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
      const v = this.video;
      if (v && v.isYT) {                              // the player sits over this box (see YT_BOX); strip below
        g.fillStyle = "#0b0a12"; g.fillRect(0, YT_BOX.h, W, H - YT_BOX.h);
        return;
      }
      if (v && v.readyState >= 2 && v.videoWidth) {
        const k = Math.min(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k;
        try { g.drawImage(v, (W - w) / 2, (H - h) / 2, w, h); } catch { /* not ready */ }
      }
    }

    // Subtitles, the recording lane, a countdown or a label on top.
    drawOver(g, t) {
      const ov = this.over || {};
      const lines = this.scene ? this.scene.lines : this.clip ? this.clip.lines : [];
      if (ov.subtitles !== false && !ov.lane) {
        const i = lines.findIndex(ln => t >= ln.t - 0.1 && t <= ln.t + ln.d + 0.3);
        const said = i >= 0 ? this.lineText(i, lines[i]) : "";
        if (said) subtitle(g, said, this.who(lines[i]), this.scene && this.scene.bg === "news" ? -64 : 0);
      }
      if (ov.lane) this.lane(g, t, ov.lane);
      if (ov.label) {
        g.font = "700 30px Rajdhani, sans-serif";
        const w = g.measureText(ov.label).width + 44, y = this.clip && this.video && this.video.isYT ? YT_BOX.h + 12 : 22;
        g.fillStyle = "rgba(10,9,18,.78)"; rr(g, 24, y, w, 50, 25); g.fill();
        g.fillStyle = "#ff4655"; g.beginPath(); g.arc(48, y + 25, 8, 0, 7); g.fill();
        g.fillStyle = "#fff"; g.textBaseline = "middle"; g.fillText(ov.label, 64, y + 26);
      }
      if (ov.countdown && this.video && this.video.isYT && this.clip) {     // never over the YouTube player
        g.fillStyle = "rgba(8,7,16,.92)"; g.fillRect(0, YT_BOX.h, W, H - YT_BOX.h);
        g.fillStyle = "#fff"; g.font = "700 150px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText(ov.countdown, W / 2, (YT_BOX.h + H) / 2 + 6); g.textAlign = "left";
      } else if (ov.countdown) {
        g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#fff"; g.font = "700 220px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText(ov.countdown, W / 2, H / 2); g.textAlign = "left";
      }
      if (ov.rec) {
        g.fillStyle = `rgba(255,70,85,${0.6 + 0.4 * Math.sin(t * 8)})`; g.beginPath(); g.arc(W - 46, 46, 14, 0, 7); g.fill();
        g.fillStyle = "#fff"; g.font = "700 26px Rajdhani, sans-serif"; g.textBaseline = "middle"; g.textAlign = "right"; g.fillText("REC", W - 70, 47); g.textAlign = "left";
      }
    }

    // A gag dub's own words for line i (screen.script = { "0": "...", ... }), else the line as written.
    lineText(i, ln) {
      const own = this.script && this.script[String(i)];
      return own || (ln && ln.text) || "";
    }

    who(ln) {
      if (!this.scene) return { name: "", color: "#a78bfa" };
      return this.scene.cast.find(c => c.id === ln.who) || { name: "", color: "#a78bfa" };
    }

    // The recording lane: the line you're dubbing scrolls towards the playhead, with the pitch shape to aim for and
    // your voice drawn live over it.
    lane(g, t, lane) {
      const y0 = H - 200, h = 180, span = 5, px = 360;
      const xOf = tt => px + (tt - t) / span * (W - 120);
      g.fillStyle = "rgba(8,7,16,.82)"; g.fillRect(0, y0, W, h + 20);
      g.strokeStyle = "rgba(255,255,255,.08)"; g.lineWidth = 1;
      for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(0, y0 + h / 2 + k * 30); g.lineTo(W, y0 + h / 2 + k * 30); g.stroke(); }
      const lines = this.scene ? this.scene.lines : this.clip.lines;
      lines.forEach((ln, i) => {
        const x0 = xOf(ln.t), x1 = xOf(ln.t + ln.d);
        if (x1 < 0 || x0 > W) return;
        const mine = i === lane.line;
        const ch = this.who(ln);
        g.globalAlpha = mine ? 1 : 0.3;
        g.fillStyle = mine ? hexA(ch.color || "#a78bfa", 0.28) : "rgba(255,255,255,.08)";
        rr(g, x0, y0 + 16, x1 - x0, h - 32, 14); g.fill();
        g.strokeStyle = mine ? (ch.color || "#a78bfa") : "rgba(255,255,255,.2)"; g.lineWidth = 3; g.stroke();
        // the shape to aim for
        const pts = mine ? (ln.ref ? refCurve(ln.ref) : tone(ln.tone).pts) : null;
        if (pts) {
          g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = 10; g.lineCap = "round"; g.setLineDash([2, 16]);
          g.beginPath();
          for (let k = 0; k <= 40; k++) { const kk = k / 40, x = lerp(x0 + 16, x1 - 16, kk), y = y0 + h / 2 - sampleCurve(pts, kk) * 12; k ? g.lineTo(x, y) : g.moveTo(x, y); }
          g.stroke(); g.setLineDash([]);
        }
        // words, lit as the line goes
        g.save(); rr(g, x0, y0 + 16, x1 - x0, h - 32, 14); g.clip();
        g.font = "700 30px Rajdhani, sans-serif"; g.textBaseline = "top";
        const text = this.lineText(i, ln) || (mine ? "(your line)" : "");
        const done = clamp01((t - ln.t) / ln.d);
        g.fillStyle = "rgba(255,255,255,.55)"; g.fillText(text, x0 + 16, y0 + 26);
        g.save(); g.beginPath(); g.rect(x0, y0, (x1 - x0) * done, h); g.clip(); g.fillStyle = "#ffd23f"; g.fillText(text, x0 + 16, y0 + 26); g.restore();
        if (mine && !ln.ref && ln.tone) { g.font = "600 20px Rajdhani, sans-serif"; g.fillStyle = "rgba(255,255,255,.75)"; g.fillText(tone(ln.tone).label.toUpperCase(), x0 + 16, y0 + h - 50); }
        g.restore();
        g.globalAlpha = 1;
      });
      // your voice so far
      const trail = lane.trail || [];
      for (const p of trail) {
        const x = xOf(p.t);
        if (x < 0 || x > px + 4) continue;
        const y = p.st == null ? y0 + h - 26 : y0 + h / 2 - Math.max(-6, Math.min(6, p.st)) * 12;
        g.fillStyle = p.st == null ? "rgba(255,255,255,.35)" : "#41e07a";
        g.beginPath(); g.arc(x, y, p.st == null ? 3 : 5 + p.lvl * 4, 0, 7); g.fill();
      }
      g.strokeStyle = "#ff4655"; g.lineWidth = 4; g.beginPath(); g.moveTo(px, y0 + 6); g.lineTo(px, y0 + h + 14); g.stroke();
      g.fillStyle = "#ff4655"; g.beginPath(); g.moveTo(px - 10, y0); g.lineTo(px + 10, y0); g.lineTo(px, y0 + 12); g.fill();
    }
  }

  function refCurve(ref) {
    const vals = ref.pitch.filter(v => v != null);
    if (vals.length < 6) return null;
    const mid = median(vals), out = [];
    for (let k = 0; k < 8; k++) {
      const part = vals.slice(Math.floor(k / 8 * vals.length), Math.max(Math.floor(k / 8 * vals.length) + 1, Math.floor((k + 1) / 8 * vals.length)));
      out.push(part.reduce((a, b) => a + b, 0) / part.length - mid);
    }
    return out;
  }

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function subtitle(g, text, ch, dy = 0) {
    g.font = "700 36px Rajdhani, sans-serif";
    const w = Math.min(W - 80, g.measureText(text).width + 60), y = H - 92 + dy;
    g.fillStyle = "rgba(6,6,12,.72)"; rr(g, (W - w) / 2, y, w, 60, 14); g.fill();
    g.fillStyle = ch.color || "#a78bfa"; rr(g, (W - w) / 2, y, 8, 60, 4); g.fill();
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, W / 2, y + 31, W - 120); g.textAlign = "left";
  }

  function goose(g, x, y, t) {
    g.save(); g.translate(x, y); g.scale(0.9, 0.9);
    g.fillStyle = "#fafafa"; g.beginPath(); g.ellipse(0, 0, 44, 30, 0, 0, 7); g.fill();
    g.save(); g.translate(26, -20); g.rotate(-0.4 + Math.sin(t * 4) * 0.15); g.fillRect(-7, -60, 14, 64); g.beginPath(); g.arc(0, -62, 14, 0, 7); g.fill();
    g.fillStyle = "#f2a33a"; g.beginPath(); g.moveTo(10, -66); g.lineTo(32, -60); g.lineTo(10, -54); g.fill();
    g.fillStyle = "#111"; g.beginPath(); g.arc(4, -66, 3, 0, 7); g.fill(); g.restore();
    g.fillStyle = "#1b1b24"; g.fillRect(-30, -8, 24, 16);                    // tiny headphones: producer
    g.restore();
  }
  function cat(g, x, y, t) {
    g.save(); g.translate(x, y);
    g.fillStyle = "#f2994a"; g.beginPath(); g.ellipse(0, 0, 60, 34, 0, 0, 7); g.fill();
    g.beginPath(); g.arc(-50, -18, 26, 0, 7); g.fill();
    [-66, -36].forEach(dx => { g.beginPath(); g.moveTo(dx - 10, -34); g.lineTo(dx, -56); g.lineTo(dx + 10, -34); g.fill(); });
    g.strokeStyle = "#1b1b24"; g.lineWidth = 3; [-58, -42].forEach(dx => { g.beginPath(); g.arc(dx, -20, 5, 0.2, Math.PI - 0.2); g.stroke(); });
    g.strokeStyle = "#f2994a"; g.lineWidth = 10; g.lineCap = "round"; g.beginPath(); g.moveTo(56, 0); g.quadraticCurveTo(90, -20 + Math.sin(t * 3) * 10, 80, -50); g.stroke();
    g.fillStyle = "#e0245e"; g.font = "700 22px Rajdhani, sans-serif"; g.fillText("prrr", 20, -40 - (t * 20) % 20);
    g.restore();
  }

  // ---- YouTube clips ----------------------------------------------------------------------------------------------
  // A clip can be a part of a YouTube video instead of an uploaded file. It plays in YouTube's own embedded player
  // (the IFrame Player API): nothing is downloaded. The page only seeks, plays, pauses and turns the volume down on
  // dubbed lines. Nothing is drawn over the player: subtitles and the recording lane sit in the strip below it, and
  // the player is hidden (its thumbnail shows) whenever it isn't playing, so cards and score pops never cover it.
  const YT_BOX = { x: 186, y: 0, w: 908, h: 510 };       // where the player sits on the 1280 x 720 screen
  let ytApi = null;
  function ytLoad() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (!ytApi) {
      ytApi = new Promise((ok, fail) => {
        const prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => { if (typeof prev === "function") prev(); ok(window.YT); };
        const s = document.createElement("script");
        s.src = "https://www.youtube.com/iframe_api";
        s.onerror = () => fail(new Error("blocked"));
        document.head.appendChild(s);
        setTimeout(() => fail(new Error("timeout")), 12000);
      }).catch(e => { ytApi = null; throw e; });
    }
    return ytApi;
  }
  // The 11-character video id from any YouTube link (watch, youtu.be, shorts, embed, live) or a bare id.
  function ytId(text) {
    const s = String(text || "").trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    let u;
    try { u = new URL(/^https?:/i.test(s) ? s : "https://" + s); } catch { return null; }
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    let id = null;
    if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id = u.searchParams.get("v") || (u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/) || [])[1];
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  }
  // "1:23", "83", "1m23s" -> seconds (the t= in a shared link)
  function ytTime(text) {
    const s = String(text || "").trim();
    if (!s) return 0;
    if (/^\d+(\.\d+)?$/.test(s)) return +s;
    const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    const parts = s.split(":").map(Number);
    if (parts.every(n => isFinite(n))) return parts.reduce((a, b) => a * 60 + b, 0);
    return 0;
  }
  // Looks like a <video> to the rest of the engine: currentTime (clip time, from the part's start), play(), pause().
  class YTClip {
    constructor(host) {
      this.host = host; this.p = null; this.v = null; this.start = 0; this.end = 0; this.vol = 100; this.state = -1;
      this.isYT = true; this.error = null;
    }
    async load(v, start, end, opts = {}) {
      const YT = await ytLoad();
      this.start = start; this.end = end; this.error = null;
      this.host.style.backgroundImage = `url("https://i.ytimg.com/vi/${v}/hqdefault.jpg")`;
      if (!this.p) {
        const el = document.createElement("div");
        this.host.appendChild(el);
        await new Promise((ok, fail) => {
          this.p = new YT.Player(el, {
            videoId: v, width: "100%", height: "100%",
            playerVars: { start: Math.floor(start), controls: opts.controls ? 1 : 0, disablekb: opts.controls ? 0 : 1, rel: 0,
              playsinline: 1, iv_load_policy: 3, fs: 0, origin: location.origin },
            events: {
              onReady: () => ok(),
              onError: e => { this.error = e.data; },
              onStateChange: e => { this.state = e.data; this.host.classList.toggle("live", e.data === 1 || e.data === 3); },
            },
          });
          setTimeout(() => fail(new Error("timeout")), 15000);
        });
        this.v = v;
      } else if (this.v !== v) {
        this.p.cueVideoById({ videoId: v, startSeconds: start });
        this.v = v;
      }
      for (let k = 0; k < 60 && !(this.p.getDuration() > 0) && this.error == null; k++) await new Promise(r => setTimeout(r, 100));
      if (this.error != null) throw new Error(this.error === 101 || this.error === 150 ? "noembed" : this.error === 100 ? "gone" : "error");
      this.p.setVolume(this.vol);
    }
    get readyState() { return this.p ? 4 : 0; }
    get full() { return this.p ? this.p.getDuration() : 0; }           // the whole YouTube video
    get duration() { return this.end - this.start; }
    get currentTime() { return this.p ? Math.max(0, this.p.getCurrentTime() - this.start) : 0; }
    set currentTime(t) {
      if (!this.p) return;
      const wasPaused = this.paused;
      this.p.seekTo(this.start + Math.max(0, t), true);
      if (wasPaused) this.p.pauseVideo();
    }
    get paused() { return !this.p || this.p.getPlayerState() !== 1; }
    play() { if (this.p) this.p.playVideo(); return Promise.resolve(); }
    pause() { if (this.p) this.p.pauseVideo(); }
    volume(x) { const v = Math.round(clamp01(x) * 100); if (v !== this.vol) { this.vol = v; if (this.p) this.p.setVolume(v); } }
    get muted() { return !!(this.p && this.p.isMuted()); }
    mute(on) { if (this.p) on ? this.p.mute() : this.p.unMute(); }
  }

  // ---- Playing a scene ------------------------------------------------------------------------------------------
  // opts: { def: {from, to, lines}, takes: {lineIndex: {buffer, at}}, start (audio clock time when `from` plays),
  //         mute (line index whose original sound/take to leave out: the one being recorded), lane, onFrame(t), onEnd,
  //         dest (extra audio node to send everything to, for saving a video), sfx (default true), preview (flap mouths) }
  function play(screen, opts) {
    const c = audio();
    const def = opts.def, from = def.from, to = def.to;
    const start = opts.start ?? c.currentTime + 0.15;
    const bus = c.createGain();
    bus.connect(master);
    if (opts.dest) bus.connect(opts.dest);
    const nodes = [], analysers = {};
    const sc = screen.scene, clip = screen.clip;
    const lineList = sc ? sc.lines : clip.lines;
    const charOf = i => sc ? lineList[i].who : "clip";
    // opts.mute: the line (or lines, for a whole-scene take) being recorded now: no old take plays there, the clip's
    // own sound is turned down there, and the speaking character's mouth follows the mic.
    const muted = new Set([].concat(opts.mute ?? []));
    // Takes: each through its character's analyser (mouths follow the voice)
    for (const [k, tk] of Object.entries(opts.takes || {})) {
      const i = +k;
      if (!tk || !tk.buffer || muted.has(i)) continue;
      const who = charOf(i);
      if (!analysers[who]) {
        const an = c.createAnalyser(); an.fftSize = 512;
        const gn = c.createGain(); gn.gain.value = 1.15;
        gn.connect(an); an.connect(bus);
        analysers[who] = { an, gn, data: new Float32Array(512) };
      }
      const src = c.createBufferSource();
      src.buffer = tk.buffer;
      src.connect(analysers[who].gn);
      // A take can begin before `from` (recorded with a lead-in): never play it before the scene starts.
      const when = start + (tk.at - from);
      const at = Math.max(c.currentTime, start, when);
      const skip = at - when;
      if (skip < tk.buffer.duration) { src.start(at, skip); nodes.push(src); }
    }
    // Sound effects (ACE originals)
    if (sc && opts.sfx !== false) {
      const fx = c.createGain(); fx.gain.value = 0.8; fx.connect(bus); nodes.push({ stop() { try { fx.disconnect(); } catch { /* gone */ } } });
      for (const s of sc.sfx || []) if (s.t >= from && s.t < to) {
        const when = start + (s.t - from);
        if (when >= c.currentTime - 0.05) sfx(s.s, when, fx);
      }
    }
    // Clip video: original sound ducked under every dubbed line
    let stopped = false;
    let video = null, duck = null, ytv = null, ytWin = [], ytFix = 0;
    if (clip && screen.video && screen.video.isYT) {       // YouTube: volume down on dubbed lines
      ytv = screen.video;
      def.lines.forEach(i => {
        const ln = lineList[i];
        if (ln && ((opts.takes && opts.takes[i]) || muted.has(i))) ytWin.push([ln.t - 0.15, ln.t + ln.d + 0.25]);
      });
      ytv.volume(1);
      const sceneNow = from + (c.currentTime - start);
      ytv.currentTime = Math.max(from, sceneNow - 0.05);
      const go = () => { if (!stopped) ytv.play(); };
      if (start > c.currentTime + 0.25) setTimeout(go, (start - c.currentTime - 0.2) * 1000); else go();
    } else if (clip && screen.video) {
      video = screen.video;
      duck = clipGain(video);
      duck.disconnect(); duck.connect(bus);
      const g = duck.gain;
      g.cancelScheduledValues(0);
      g.setValueAtTime(1, c.currentTime);
      def.lines.forEach(i => {
        const ln = lineList[i];
        if (!ln) return;
        const dubbed = (opts.takes && opts.takes[i]) || muted.has(i);
        if (!dubbed) return;
        const a = start + (ln.t - 0.15 - from), b = start + (ln.t + ln.d + 0.25 - from);
        if (b < c.currentTime) return;
        g.setValueAtTime(1, Math.max(c.currentTime, a - 0.06));
        g.linearRampToValueAtTime(0.06, Math.max(c.currentTime, a));
        g.setValueAtTime(0.06, Math.max(c.currentTime, b));
        g.linearRampToValueAtTime(1, Math.max(c.currentTime, b + 0.08));
      });
      const sceneNow = from + (c.currentTime - start);
      video.currentTime = Math.max(from, sceneNow);
      const go = () => video.play().catch(() => {});
      if (start > c.currentTime) setTimeout(go, (start - c.currentTime) * 1000); else go();
    }
    let raf = 0;
    const mouths = {};
    const frame = () => {
      if (stopped) return;
      const t = from + (c.currentTime - start);
      for (const [who, a] of Object.entries(analysers)) {
        a.an.getFloatTimeDomainData(a.data);
        let s = 0;
        for (let i = 0; i < a.data.length; i++) s += a.data[i] * a.data[i];
        const lvl = clamp01((10 * Math.log10(s / a.data.length + 1e-12) + 48) / 30);
        mouths[who] = lerp(mouths[who] || 0, lvl, 0.6);
      }
      if (opts.preview && sc) {                         // no voices yet: flap whoever's line it is
        sc.cast.forEach(ch => { if (!analysers[ch.id]) mouths[ch.id] = 0; });
        const i = screen.speaker(t);
        if (i >= 0 && !analysers[charOf(i)]) mouths[charOf(i)] = 0.25 + 0.55 * Math.abs(Math.sin(t * 13)) * Math.abs(Math.sin(t * 5.3));
      }
      if (opts.liveMouth && sc) {                       // recording: the line's character follows your mic
        for (const i of muted) {
          const ln = lineList[i];
          if (ln && t >= ln.t - 0.3 && t <= ln.t + ln.d + 0.5) mouths[ln.who] = lerp(mouths[ln.who] || 0, clamp01((Mic.level + 48) / 30), 0.6);
        }
      }
      if (video && Math.abs(video.currentTime - Math.max(from, t)) > 0.25 && t > from && t < to) video.currentTime = t;
      if (ytv) {
        ytv.volume(ytWin.some(([a, b]) => t >= a && t <= b) ? 0.05 : 1);
        const now = performance.now();
        if (t > from + 0.4 && t < to - 0.3 && now - ytFix > 1500 && !ytv.paused && Math.abs(ytv.currentTime - t) > 0.4) { ytFix = now; ytv.currentTime = t; }
        if (t > from + 0.2 && t < to - 0.3 && ytv.paused && ytv.state !== 3 && now - ytFix > 1500) { ytFix = now; ytv.currentTime = t; ytv.play(); }
      }
      screen.draw(Math.max(from, Math.min(to, t)), mouths);
      if (opts.onFrame) opts.onFrame(t);
      if (t >= to) { end(); return; }
      raf = requestAnimationFrame(frame);
    };
    function end() {
      if (stopped) return;
      stop();
      if (opts.onEnd) opts.onEnd();
    }
    function stop() {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(raf);
      nodes.forEach(n => { try { n.stop(); } catch { /* done already */ } });
      if (video) { video.pause(); if (duck) { duck.gain.cancelScheduledValues(0); duck.gain.value = 1; } }
      if (ytv) { ytv.pause(); ytv.volume(1); }
      setTimeout(() => { try { bus.disconnect(); } catch { /* gone */ } }, 300);
    }
    raf = requestAnimationFrame(frame);
    // rAF stops in a background tab; keep time anyway so the end still fires
    const bg = setInterval(() => { if (stopped) clearInterval(bg); else if (document.hidden) { const t = from + (c.currentTime - start); if (t >= to) end(); } }, 250);
    return { stop, start, get time() { return from + (c.currentTime - start); } };
  }

  const clipNodes = new WeakMap();
  function clipGain(video) {
    let g = clipNodes.get(video);
    if (!g) {
      const c = audio();
      const src = c.createMediaElementSource(video);
      g = c.createGain();
      src.connect(g);
      g.connect(master);
      clipNodes.set(video, g);
    }
    return g;
  }

  // ---- Saving a dub as a video ----------------------------------------------------------------------------------
  // Plays the scene once (in real time) and records the canvas and the sound. Resolves to { blob, ext }.
  function recordVideo(screen, opts) {
    const c = audio();
    const dest = c.createMediaStreamDestination();
    const stream = screen.canvas.captureStream(30);
    dest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
    const types = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const type = types.find(x => window.MediaRecorder && MediaRecorder.isTypeSupported(x)) || "";
    if (!window.MediaRecorder) return Promise.reject(new Error("This browser can't save videos."));
    const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 4_000_000 } : {});
    const parts = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
    return new Promise((resolve, reject) => {
      rec.onstop = () => {
        const mime = rec.mimeType || type || "video/webm";
        resolve({ blob: new Blob(parts, { type: mime }), ext: mime.includes("mp4") ? "mp4" : "webm" });
      };
      rec.onerror = e => reject(e.error || new Error("Recording failed"));
      rec.start(500);
      const p = play(screen, { ...opts, start: c.currentTime + 0.3, dest, onEnd: () => setTimeout(() => rec.stop(), 300) });
      if (opts.onPlayer) opts.onPlayer(p);
    });
  }

  return {
    W, H, FPS, RATE, audio, analyze, resample, scoreLine, reference, findLines, wav, Mic, sfx, Screen, play,
    recordVideo, TONES, tone, toSt, median, voiceMask, YTClip, ytLoad, ytId, ytTime, YT_BOX,
    get master() { audio(); return master; },
  };
})();

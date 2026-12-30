// Mic Drop, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
//
// The server (server/games/micdrop.py) pairs players, deals topics and lines, runs the clocks and scores.
// This page draws each phase and does the show:
//
//   Beat     a drum machine + bass + keys made with Web Audio from beats.json (no samples: all our own sounds)
//   Rapper   reads the bars with the browser's text-to-speech ("robot MC"), or lights the words up on the beat
//            for the rappers to perform themselves ("self"), or just shows them ("text")
//   Host     the announcer: plays recorded lines from voice/<id>.ogg (or .mp3 / .webm) if they exist, and always
//            shows the line as a caption, so the game works the same before any lines are recorded
//   Stage    the performance view. It's built ONCE per battle and kept between server updates (render() runs on
//            every update, e.g. each fire tap, and rebuilding the stage would restart the animation), then a
//            requestAnimationFrame loop moves it along from the shared clock
//
// Timing: the server's perform phase lasts exactly intro + verse + gap + verse (+1 bar) bars of the battle's tempo.
// Every screen works out "how far into the show are we" from the phase clock (s.clock - s.remaining), so all
// phones and the shared screen stay on the same bar without any extra messages.
(() => {
  "use strict";

  // ==============================================================================================================
  // Small helpers
  // ==============================================================================================================
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode: settings just don't stick */ } },
  };
  const soundOn = () => !(window.AceFX && AceFX.muted) && store.get("micdrop-speaker") !== "off";
  const pick = list => list[Math.floor(Math.random() * list.length)];

  // The same rough "do these rhyme" ear as the server's rhyme_key (micdrop.py), so the box can say "rhymes!"
  // while you type. The server's check is the one that scores.
  // Kept the same as _SOUNDS / _ODD / rhyme_key in micdrop.py: long vowel sounds become capitals (A E I O U),
  // so "late / eight / great" meet as "At" and "hat" (short a) doesn't.
  const SOUNDS = [["eigh", "A"], ["aigh", "A"], ["igh", "I"], ["ough", "O"], ["ay", "A"], ["ai", "A"], ["ey", "A"],
    ["ee", "E"], ["ea", "E"], ["oa", "O"], ["oo", "U"], ["ew", "U"], ["ue", "U"], ["ou", "W"], ["ow", "W"],
    ["ph", "f"], ["ck", "k"], ["c", "k"], ["q", "k"], ["z", "s"]];
  const ODD = { great: "grAt", break: "brAk", steak: "stAk", through: "thrU", you: "jU", two: "tU", do: "dU", to: "tU",
    who: "hU", shoe: "shU", said: "sed", says: "sez", again: "agen", one: "wun", done: "dun", none: "nun", son: "sun",
    won: "wun", ton: "tun", come: "kum", some: "sum", love: "luv", of: "uv", what: "wut", was: "wuz", eye: "I",
    buy: "bI", bye: "bI", high: "hI" };
  // A line's words, lower case, apostrophes trimmed off the ends (same as words_of in micdrop.py).
  function wordsOf(text) {
    return (String(text || "").toLowerCase().match(/[a-z0-9']+/g) || []).map(w => w.replace(/^'+|'+$/g, "")).filter(Boolean);
  }
  function lastWord(text) {
    const w = wordsOf(text);
    return w.length ? w[w.length - 1] : "";
  }
  function rhymeKey(word) {
    let w = word.toLowerCase().replace(/[^a-z]/g, "");
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    w = ODD[w] || w;
    const m = w.match(/([aeiouy])([^aeiouy]{1,2})e$/);
    if (m) w = w.slice(0, m.index) + (m[1] === "y" ? "I" : m[1].toUpperCase()) + m[2];
    if (/[^aeiou]y$/.test(w)) w = w.slice(0, -1) + (w.length <= 3 ? "I" : "E");
    for (const [a, b] of SOUNDS) w = w.split(a).join(b);
    const end = w.match(/[aeiouyAEIOUW]+[^aeiouyAEIOUW]*$/);
    return end ? end[0] : w;
  }
  function rhymes(word, target, hints) {
    if (!word || !target || word === target) return false;
    if ((hints || []).includes(word)) return true;
    const a = rhymeKey(word), b = rhymeKey(target);
    return !!a && (a === b || (a.length >= 3 && b.length >= 3 && a.slice(-3) === b.slice(-3)));
  }

  // Extra points the server gives (micdrop.py inner_rhymes / callout_words): kept the same here so the box can
  // show "+1 extra rhyme" and "callout!" while you type. The server's count is the one that scores.
  const SMALL = new Set(["the", "and", "for", "with", "you", "your", "are", "but", "not", "that", "this", "all", "out",
    "off", "one", "cut", "first", "life", "being", "people", "made", "real", "on", "in", "a", "an", "of", "to", "no"]);
  const INNER_CAP = 2;
  function innerRhymes(text, target, hints) {
    const seen = new Set();
    let n = 0;
    for (const w of wordsOf(text).slice(0, -1)) {
      if (w.length < 3 || seen.has(w) || SMALL.has(w)) continue;
      seen.add(w);
      if (rhymes(w, target, hints)) n++;
    }
    return Math.min(n, INNER_CAP);
  }
  function calloutWords(oppName, theirSide, mySide) {
    const out = new Set();
    for (const w of wordsOf(oppName)) if (w.length >= 3) { out.add(w); out.add(w + "'s"); }
    const mine = new Set(wordsOf(mySide));
    for (const w of wordsOf(theirSide)) {
      if (w.length >= 3 && !mine.has(w) && !SMALL.has(w)) { out.add(w); out.add(w + "s"); out.add(w.replace(/s+$/, "")); }
    }
    out.delete("");
    return out;
  }
  // Rough syllable count (vowel groups, a silent e at the end doesn't count). Only used for the "flow" hint: a line
  // about as long as the one above it sits on the beat nicely. Never scored.
  function syllables(text) {
    let n = 0;
    for (let w of wordsOf(text)) {
      w = w.replace(/'/g, "");
      if (/^\d+$/.test(w)) { n += w.length; continue; }
      if (w.length <= 3) { n += 1; continue; }
      w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
      n += Math.max(1, (w.match(/[aeiouy]{1,2}/g) || []).length);
    }
    return n;
  }

  // ==============================================================================================================
  // Beat: a small drum machine. Each beat in beats.json is a 16-step bar of kick / snare / hat / clap patterns, a
  // bass line and a chord per bar, all played with oscillators and filtered noise.
  // ==============================================================================================================
  const Beat = (() => {
    let ctx = null, master = null, noiseBuf = null;
    let beats = [];
    fetch("beats.json", { cache: "no-cache" }).then(r => r.json()).then(d => { beats = d.beats || []; }).catch(() => {});

    function audio() {
      if (!ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        ctx = new C();
        master = ctx.createGain();
        master.gain.value = 0.55;
        // A gentle compressor glues the drums together and stops loud bits clipping on phone speakers.
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14; comp.ratio.value = 4;
        master.connect(comp).connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      return ctx;
    }
    // Browsers only allow sound after a click or key press on the page.
    addEventListener("pointerdown", () => { if (soundOn()) audio(); }, { passive: true });
    addEventListener("keydown", () => { if (soundOn()) audio(); });

    const midi = n => 440 * Math.pow(2, (n - 69) / 12);

    // ---- Instruments (t = when, in AudioContext seconds) ----
    function kick(t, vol) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(130, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      o.connect(g).connect(master); o.start(t); o.stop(t + 0.4);
    }
    function noise(t, { dur, vol, freq, type = "bandpass", q = 1 }) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noiseBuf;
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(f).connect(g).connect(master);
      s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
    }
    function snare(t, vol) {
      noise(t, { dur: 0.18, vol: vol * 0.8, freq: 1800, q: 0.7 });
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "triangle"; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
      g.gain.setValueAtTime(vol * 0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(g).connect(master); o.start(t); o.stop(t + 0.12);
    }
    function clap(t, vol) {                       // three quick bursts, like hands not quite together
      for (let i = 0; i < 3; i++) noise(t + i * 0.011, { dur: i === 2 ? 0.16 : 0.03, vol: vol * 0.7, freq: 1300, q: 1.4 });
    }
    function hat(t, vol, open) { noise(t, { dur: open ? 0.22 : 0.045, vol: vol * 0.35, freq: 8000, type: "highpass" }); }
    function bass(t, note, len) {
      const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = "sawtooth"; o.frequency.value = midi(note);
      f.type = "lowpass"; f.frequency.setValueAtTime(420, t); f.frequency.exponentialRampToValueAtTime(160, t + len);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.01);
      g.gain.setValueAtTime(0.32, t + len * 0.8); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + len + 0.02);
    }
    function chord(t, notes, len, kind) {
      for (const n of notes) {
        const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = kind === "brass" ? "sawtooth" : kind === "bell" ? "sine" : "triangle";
        o.frequency.value = midi(n + (kind === "bell" ? 24 : 12));
        f.type = "lowpass"; f.frequency.value = kind === "brass" ? 1800 : 2600;
        const peak = kind === "pad" ? 0.05 : kind === "bell" ? 0.06 : 0.07;
        const hold = kind === "pad" ? len : kind === "bell" ? 0.6 : 0.16;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak, t + (kind === "pad" ? 0.25 : 0.01));
        g.gain.exponentialRampToValueAtTime(0.001, t + hold);
        o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + hold + 0.05);
      }
    }
    function crackle(t, len) {                     // a little vinyl dust on the lo-fi beats
      for (let i = 0; i < 6; i++) noise(t + Math.random() * len, { dur: 0.01, vol: 0.05, freq: 3000 + Math.random() * 4000, q: 4 });
    }

    // ---- Playing a beat from a given point (so a late joiner drops in on the right bar) ----
    let timer = null, playing = null;
    function stop() {
      if (timer) clearInterval(timer);
      timer = null; playing = null;
    }
    // startMs: Date.now() at bar 0. bars: how many bars to play (the beat stops itself after that).
    function play(beatId, bpm, startMs, bars) {
      stop();
      const a = soundOn() ? audio() : null;
      const b = beats.find(x => x.id === beatId);
      if (!a || !b) return;
      const step = 60 / bpm / 4;                   // one sixteenth note
      const total = bars * 16;
      // Date.now() -> AudioContext time, worked out once now.
      const ctxAt = ms => a.currentTime + (ms - Date.now()) / 1000;
      let next = Math.max(0, Math.ceil(((Date.now() - startMs) / 1000) / step));
      playing = { b, startMs, step };
      timer = setInterval(() => {                   // schedule 0.25 s ahead: smooth even if the tab is busy
        if (!soundOn()) return;
        const until = (Date.now() - startMs) / 1000 + 0.25;
        while (next < total && next * step < until) {
          const i = next % 16, bar = Math.floor(next / 16);
          let t = ctxAt(startMs + next * step * 1000);
          if (i % 2 === 1) t += (b.swing || 0) * step;   // swing: push the off-beat sixteenths late
          if (t >= a.currentTime - 0.01) hit(b, i, bar, t, step, bars);
          next++;
        }
        if (next >= total) stop();
      }, 60);
    }
    function hit(b, i, bar, t, step, bars) {
      const at = (pat, k) => (pat || "")[k];
      const last = bar === bars - 1;
      if (at(b.kick, i) === "x") kick(t, 0.95);
      if (at(b.snare, i) === "x") snare(t, 0.7);
      if (at(b.snare, i) === "o") snare(t, 0.3);
      if (at(b.clap, i) === "x") clap(t, 0.6);
      if (at(b.hat, i) === "x" || at(b.hat, i) === "o") hat(t, at(b.hat, i) === "o" ? 0.6 : 1, at(b.hat, i) === "o");
      if (b.rolls && bar % 2 === 1 && i >= 12) hat(t + step / 2, 0.6);   // trap hat rolls on every other bar
      const line = (b.bass || [])[bar % Math.max(1, (b.bass || []).length)] || "";
      const c = line[i];
      if (c && c !== "-" && c !== "~") {
        let len = 1;
        while (line[i + len] === "~") len++;
        bass(t, b.root + parseInt(c, 36), len * step);
      }
      if (i === 0 && b.chords && b.chords.length) {
        const ch = b.chords[bar % b.chords.length].map(n => b.root + n);
        chord(t, ch, step * 16, b.keys || "stab");
        if (b.keys === "stab") chord(t + step * 6, ch, step * 4, "stab");
      }
      if (b.crackle && i === 0) crackle(t, step * 16);
      if (last && i === 15) kick(t + step, 0.9);   // a last thump to end on
    }
    return { play, stop, audio, get playing() { return playing; } };
  })();

  // ==============================================================================================================
  // Host: recorded announcer lines (voice/lines.json, and voice/howto.json for "How to play"), recorded in the
  // Voice Booth (games.aceclan.lol/voicebooth), which saves them as voice/<id>.ogg. Missing files are fine: the
  // caption still shows. Each id is tried as .ogg, then .mp3, then .webm, and the answer is remembered.
  // ==============================================================================================================
  const Host = (() => {
    let lines = [], howto = [];
    fetch("voice/lines.json", { cache: "no-cache" }).then(r => r.json()).then(d => { lines = d; }).catch(() => {});
    fetch("voice/howto.json", { cache: "no-cache" }).then(r => r.json()).then(d => { howto = d; }).catch(() => {});
    const found = new Map();                        // id -> url, or null when no file exists
    let current = null, captionAt = 0, caption = "";
    const EXTS = ["ogg", "mp3", "webm"];

    function resolve(id) {
      if (found.has(id)) return Promise.resolve(found.get(id));
      return (async () => {
        for (const ext of EXTS) {
          const url = `voice/${id}.${ext}`;
          try {
            const r = await fetch(url, { method: "HEAD", cache: "force-cache" });
            if (r.ok) { found.set(id, url); return url; }
          } catch { /* offline */ }
        }
        found.set(id, null);
        return null;
      })();
    }
    // Say a line from a group ("vote_call" -> vote_call_1, vote_call_2 ...). Returns the text shown.
    function say(group) {
      const options = lines.filter(l => l.id.startsWith(group + "_") && /^\d+$/.test(l.id.slice(group.length + 1)));
      if (!options.length) return "";
      const line = pick(options);
      caption = line.text; captionAt = Date.now();
      paintCaption();
      if (soundOn() && !(window.AceVoice && !AceVoice.enabled)) resolve(line.id).then(url => {
        if (!url) return;
        if (current) current.pause();
        current = new Audio(url);
        current.volume = 0.95;
        current.play().catch(() => {});
      });
      return line.text;
    }
    // Play the how-to-play lines one after another (title screen button). Text shows even with no recordings.
    async function explain(onLine) {
      const parts = howto;                          // already in order: howto-1, howto-2 ...
      for (const p of parts) {
        onLine(p.text);
        const url = soundOn() ? await resolve(p.id) : null;
        await new Promise(done => {
          if (!url) { setTimeout(done, 1500 + p.text.length * 55); return; }   // reading time
          const a = new Audio(url);
          a.onended = a.onerror = done;
          a.play().catch(done);
        });
      }
      onLine("");
    }
    function paintCaption() {
      const el = document.querySelector(".md-host");
      if (!el) return;
      const fresh = caption && Date.now() - captionAt < 6000;
      el.textContent = fresh ? caption : "";
      el.classList.toggle("on", !!fresh);
    }
    setInterval(paintCaption, 500);
    // True while a caption is still fresh (a line was said in the last few seconds): used to keep ad-libs sparse.
    const busy = () => Date.now() - captionAt < 3000;
    return { say, explain, paintCaption, busy };
  })();

  // ==============================================================================================================
  // Rapper: the robot MC (speechSynthesis). Two different voices/pitches, one per side of the battle.
  // ==============================================================================================================
  const Rapper = (() => {
    const synth = window.speechSynthesis;
    let voices = [];
    // Two different voices for the two sides: prefer two different accents (en-US vs en-GB etc.), so the battle
    // sounds like two rappers even on machines with only a couple of voices. Pitch splits them further.
    let pair = [null, null];
    const load = () => {
      voices = synth ? synth.getVoices().filter(v => /^en/i.test(v.lang)) : [];
      const a = voices.find(v => /en[-_]US/i.test(v.lang)) || voices[0] || null;
      const b = voices.find(v => v !== a && v.lang !== (a && a.lang)) || voices.find(v => v !== a) || a;
      pair = [a, b];
    };
    if (synth) { load(); synth.onvoiceschanged = load; }
    // Fit the line into its slot: rate goes up with the number of words (people speak ~2.8 words a second).
    function rap(text, verse, slotSeconds) {
      if (!synth || !soundOn() || !text) return;
      const words = text.split(/\s+/).length;
      const u = new SpeechSynthesisUtterance(text);
      if (pair[verse ? 1 : 0]) u.voice = pair[verse ? 1 : 0];
      u.pitch = verse ? 1.3 : 0.75;
      u.rate = Math.max(0.95, Math.min(1.7, words / (2.8 * 0.8 * slotSeconds)));
      u.volume = 1;
      synth.speak(u);
    }
    const hush = () => { if (synth) synth.cancel(); };
    return { rap, hush };
  })();

  // ==============================================================================================================
  // Stage: the performance view, kept for the whole battle and moved along by an animation loop.
  // ==============================================================================================================
  let stage = null;                                  // { key, el, parts..., startMs, battle }
  let raf = 0;

  function showTimes(b) {
    // The bar each line starts on, from the server's timing: intro, verse 1 lines, a gap, verse 2 lines.
    const t = b.timing, slots = [];
    for (let v = 0; v < 2; v++) {
      const base = t.intro + v * (t.lines * t.perLine + t.switch);
      for (let l = 0; l < t.lines; l++) slots.push({ v, l, at: base + l * t.perLine, len: t.perLine });
    }
    return slots;
  }

  function buildStage(s, ui) {
    const b = ui.pub.battle;
    const key = `${s.round}-${b.n}`;
    const startMs = Date.now() - Math.max(0, (s.clock || 0) - (s.remaining || 0)) * 1000;
    if (stage && stage.key === key) {
      // Same battle: only nudge the start time if this update says we drifted (a slow phone, a sleeping tab).
      if (Math.abs(stage.startMs - startMs) > 400) { stage.startMs = startMs; restartBeat(); }
      return stage;
    }
    stopStage();
    const { h } = ui;
    const plates = b.verses.map((v, i) => h("div", { class: "md-plate md-side" + i },
      window.AceFX ? AceFX.avatar(ui.name(v.seat), v.seat) : null,
      h("b", {}, ui.name(v.seat)), h("small", {}, v.side)));
    const lyric = h("div", { class: "md-lyric" });
    const prev = h("div", { class: "md-prev" });
    const cue = h("div", { class: "md-cue" });
    const pulse = h("div", { class: "md-pulse" }, [0, 1, 2, 3].map(() => h("i")));
    const fireBtn = h("button", { type: "button", class: "md-fire" }, "🔥 Fire");
    const fireCount = [h("span", { class: "md-flames" }), h("span", { class: "md-flames" })];
    plates[0].appendChild(fireCount[0]);
    plates[1].appendChild(fireCount[1]);
    fireBtn.addEventListener("click", () => {
      ui.send("fire", {});
      fireBtn.classList.remove("pop"); void fireBtn.offsetWidth; fireBtn.classList.add("pop");
    });
    const el = h("div", { class: "md-stage" },
      h("header", { class: "md-topic" }, h("span", { class: "ace-eyebrow" }, `Battle ${b.n + 1} of ${ui.pub.battles} · ${b.beat.name} · ${b.beat.bpm} bpm`),
        h("h2", {}, b.verses[0].side, h("em", {}, " vs "), b.verses[1].side)),
      h("div", { class: "md-plates" }, plates[0], h("span", { class: "md-vs" }, "VS"), plates[1]),
      pulse, cue, prev, lyric,
      h("div", { class: "md-stage-foot" }, fireBtn, speakerButton(ui)));
    stage = { key, el, b, plates, lyric, prev, cue, pulse, fireBtn, fireCount, startMs, slots: showTimes(b),
      said: new Set(), voice: ui.pub.voice, mySeat: s.mySeat, lastBeat: -1, rhymed: new Set(), fireSeen: [0, 0],
      calledOut: new Set() };
    // The club set's crowd and speakers move on this battle's beat (scene.css reads --md-beat: one beat, in seconds).
    document.body.style.setProperty("--md-beat", (b.timing.bar / 4).toFixed(3) + "s");
    document.body.classList.add("md-live");
    restartBeat();
    // Host: the first battle of a round opens with "pens down", later ones with a battle intro. verse_one comes on
    // the last intro bar (scheduled in tick), so the two never talk over each other.
    Host.say(b.n === 0 ? "write_done" : "battle_intro");
    raf = requestAnimationFrame(tick);
    return stage;
  }
  function restartBeat() {
    const b = stage.b;
    const bars = b.timing.intro + 2 * b.timing.lines * b.timing.perLine + b.timing.switch + 1;
    Beat.play(b.beat.id, b.beat.bpm, stage.startMs, bars);
  }
  function stopStage() {
    document.body.classList.remove("md-live");
    cancelAnimationFrame(raf);
    Beat.stop();
    Rapper.hush();
    stage = null;
  }

  // One frame of the show: which line is on, which word is lit, the beat lights, the rhyme flash.
  function tick() {
    if (!stage) return;
    raf = requestAnimationFrame(tick);
    const b = stage.b, barLen = b.timing.bar;
    const t = (Date.now() - stage.startMs) / 1000;
    const bars = t / barLen;
    // Beat lights: one per beat of the bar.
    const beatN = Math.floor(bars * 4);
    if (beatN !== stage.lastBeat && beatN >= 0) {
      stage.lastBeat = beatN;
      [...stage.pulse.children].forEach((i, k) => i.classList.toggle("on", k === beatN % 4));
    }
    const slot = stage.slots.find(x => bars >= x.at && bars < x.at + x.len);
    const verseOn = slot ? slot.v : null;
    stage.plates.forEach((p, i) => p.classList.toggle("live", i === verseOn));
    stage.fireBtn.disabled = verseOn == null || stage.mySeat === (verseOn != null ? b.verses[verseOn].seat : -1);
    // Some host lines are only said while the words are on screen, never over the robot MC (it would talk over it).
    const robot = stage.voice === "robot";
    if (!robot && bars >= b.timing.intro - 1 && bars < b.timing.intro && !stage.said.has("v1")) { stage.said.add("v1"); Host.say("verse_one"); }
    if (!slot) {
      const intro = bars < b.timing.intro;
      const done = bars >= stage.slots[stage.slots.length - 1].at + 2;
      stage.cue.textContent = intro ? `Beat drops… ${b.verses[0].side} goes first`
        : done ? "That's the battle!" : `${b.verses[1].side} hits back…`;
      stage.lyric.replaceChildren(); stage.prev.textContent = "";
      if (!intro && !done && !stage.said.has("switch")) { stage.said.add("switch"); Host.say("verse_two"); }
      return;
    }
    const verse = b.verses[slot.v], line = verse.lines[slot.l];
    const id = slot.v * 10 + slot.l;
    const mine = stage.mySeat === verse.seat;
    stage.cue.textContent = stage.voice === "self"
      ? (mine ? "🎤 YOUR VERSE: rap it now!" : `🎤 ${ui0.name(verse.seat)} is on the mic`)
      : `${ui0.name(verse.seat)} for ${verse.side}`;
    stage.cue.classList.toggle("me", mine && stage.voice === "self");
    if (!stage.said.has(id)) {                       // a new line starts: draw its words, speak it
      stage.said.add(id);
      stage.prev.textContent = slot.l ? verse.lines[slot.l - 1].text : "";
      stage.words = line.text.split(/\s+/).map(w => ui0.h("span", {}, w + " "));
      stage.lyric.replaceChildren(...stage.words);
      stage.lyric.className = "md-lyric" + (line.mine ? " written" : "") + (line.house ? " house" : "");
      if (line.house) {
        stage.lyric.appendChild(ui0.h("small", { class: "md-tag" }, "the house wrote this"));
        if (!robot && !stage.said.has("house")) { stage.said.add("house"); Host.say("house_line"); }
      }
      if (stage.voice === "robot") Rapper.rap(line.text, slot.v, slot.len * barLen);
    }
    // Words light up across the first 80% of the slot (a karaoke sweep, also the timing cue for live rappers).
    const into = (bars - slot.at) / slot.len;
    const lit = Math.floor((into / 0.8) * stage.words.length);
    stage.words.forEach((w, k) => w.classList.toggle("lit", k <= lit));
    if (into > 0.8 && !stage.rhymed.has(id)) {
      stage.rhymed.add(id);
      // The bonuses land as the line finishes: the rhyme, extra rhymes inside the line, and a callout (once a verse,
      // on the first line of yours that names your opponent or their side).
      if (line.rhymes) stage.lyric.appendChild(ui0.h("b", { class: "md-rhyme" }, "RHYME +25"));
      // A short ad-lib ("Yeah!") now and then after a written line lands a rhyme (not over the robot MC).
      if (line.rhymes && line.mine && !robot && Math.random() < 0.35 && !Host.busy()) Host.say("adlib");
      if (line.inner) stage.lyric.appendChild(ui0.h("b", { class: "md-rhyme md-inner" }, `${line.inner > 1 ? "DOUBLE" : "EXTRA"} RHYME +${line.inner * 10}`));
      if (line.inner > 1 && !stage.said.has("double")) { stage.said.add("double"); Host.say("double"); }
      if (line.mine && !line.house && verse.callout && !stage.calledOut.has(slot.v) && calledOutHere(verse, slot.l)) {
        stage.calledOut.add(slot.v);
        stage.lyric.appendChild(ui0.h("b", { class: "md-rhyme md-call" }, "CALLOUT +15"));
        if (!stage.said.has("callout")) { stage.said.add("callout"); Host.say("callout"); }
      }
    }
  }
  // Is this written line the one that called the opponent out? (The server only says the verse has a callout.)
  function calledOutHere(verse, l) {
    const b = stage.b, other = b.verses[b.verses[0] === verse ? 1 : 0];
    const targets = calloutWords(ui0.name(other.seat), other.side, verse.side);
    return wordsOf(verse.lines[l].text).some(w => targets.has(w));
  }

  // Fire taps: a few flames float up off the rapper's name plate whenever their count goes up.
  function flames(i, count) {
    if (!stage) return;
    const more = count - stage.fireSeen[i];
    stage.fireSeen[i] = count;
    if (more <= 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (let k = 0; k < Math.min(more, 4); k++) {
      const f = ui0.h("i", { class: "md-flame", style: `--x:${Math.round(Math.random() * 70 - 35)}px;--d:${k * 90}ms` }, "🔥");
      stage.plates[i].appendChild(f);
      setTimeout(() => f.remove(), 1400 + k * 90);
    }
  }
  let ui0 = null;                                    // the newest ui, for names inside the animation loop

  function speakerButton(ui) {
    const on = store.get("micdrop-speaker") !== "off";
    const b = ui.h("button", { type: "button", class: "btn md-speaker", title: "Several phones in one room? Turn the beat off on all but the big screen." },
      on ? "🔊 Beat on this device" : "🔇 Beat off here");
    b.addEventListener("click", () => {
      store.set("micdrop-speaker", on ? "off" : "on");
      if (on) { Beat.stop(); Rapper.hush(); } else if (stage) { Beat.audio(); restartBeat(); }
      b.replaceWith(speakerButton(ui));
    });
    return b;
  }

  // ==============================================================================================================
  // Writing your bars: one box per line you write.
  //   Saving   Enter or leaving the box saves the line for real ("done"). While you type, the line is also sent as
  //            a draft a moment after you stop (draft: true), so a half-finished line still gets performed if the
  //            clock runs out, instead of the house writing it. Drafts never count as done (see bar() in micdrop.py).
  //   Help     the rhyme words under the game's line are buttons: tap one to drop it on the end of your line. The
  //            note under the box says if you rhyme, any extra rhymes or a callout, and how your flow compares
  //            with the line above (syllables: about the same length sits on the beat best).
  // The boxes are kept between redraws (like ui.field), so other people's moves never wipe what you're typing.
  // ==============================================================================================================
  const boxes = new Map();
  const DRAFT_MS = 700;                              // quiet time after the last key before a draft is sent
  function boxKey(ui, verse, i) { return `${ui.s.round}-${verse.battle}-${i}`; }
  function lineBox(ui, verse, i, above) {
    const key = boxKey(ui, verse, i);
    let f = boxes.get(key);
    if (!f) {
      const input = ui.h("input", { type: "text", maxlength: 70, autocomplete: "off", enterkeyhint: "done",
        autocapitalize: "sentences", placeholder: `Finish it… rhyme with "${lastWord(above.text)}"` });
      const note = ui.h("small", { class: "md-note" });
      const flow = ui.h("small", { class: "md-flow" });
      let timer = 0;
      // final: a real save (counts as done). Otherwise a draft, only sent when the text changed.
      const send = final => {
        clearTimeout(timer);
        const v = input.value.trim();
        if (final) {
          if (v && v !== f.sent) { ui0.send("bar", { battle: verse.battle, line: i, value: v }); f.sent = v; f.drafted = v; }
        } else if (v !== f.drafted && v !== f.sent) {
          ui0.send("bar", { battle: verse.battle, line: i, value: v, draft: true });
          f.drafted = v;
          if (f.sent) f.sent = "";                     // the saved line was changed: it's a draft again until saved
        }
        paint();
      };
      const paint = () => {
        const text = input.value.trim();
        const target = lastWord(above.text);
        const w = lastWord(text);
        const ok = w && rhymes(w, target, above.rhymes);
        const inner = text ? innerRhymes(text, target, above.rhymes) : 0;
        const theirs = (verse.topic || "").split(" vs ").find(x => x !== verse.side) || "";
        const call = text && wordsOf(text).some(x => calloutWords(ui0.name(verse.opp), theirs, verse.side).has(x));
        const bits = [];
        if (text) {
          bits.push(ok ? "✓ rhymes +25" : "doesn't rhyme yet");
          if (inner) bits.push(`+${inner} extra rhyme${inner > 1 ? "s" : ""}`);
          if (call) bits.push("callout!");
          bits.push(f.sent && f.sent === text ? "saved" : "press Enter to save");
        }
        note.textContent = bits.join(" · ");
        note.className = "md-note" + (ok ? " good" : "");
        const mine = syllables(text), want = syllables(above.text);
        flow.textContent = text ? `flow: ${mine} beats (line above: ${want})` : "";
        flow.className = "md-flow" + (text && Math.abs(mine - want) <= 3 ? " good" : text && mine > want + 5 ? " long" : "");
      };
      input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); send(true); } });
      input.addEventListener("input", () => { paint(); clearTimeout(timer); timer = setTimeout(() => send(false), DRAFT_MS); });
      // Leaving the box saves the line. But every server update redraws the board, which takes the box out of the
      // page for a moment, and the browser calls that a blur too (kit.js puts the cursor straight back). So wait a
      // moment and only save if the cursor really went somewhere else, or half-typed lines get sent mid-word.
      input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== input) send(true); }, 0));
      // A rhyme chip was tapped: put the word on the end (replacing a last word that was already a hint).
      const drop = word => {
        const parts = input.value.replace(/\s+$/, "").split(/\s+/).filter(Boolean);
        if (parts.length && (above.rhymes || []).includes(lastWord(parts[parts.length - 1]))) parts.pop();
        input.value = (parts.join(" ") + " " + word).trim().slice(0, 70);
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        paint(); clearTimeout(timer); timer = setTimeout(() => send(false), DRAFT_MS);
      };
      f = { input, note, flow, sent: "", drafted: "", paint, drop,
        box: ui.h("div", { class: "md-box" }, input, ui.h("div", { class: "md-notes" }, note, flow)) };
      boxes.set(key, f);
    }
    const saved = verse.lines[i].text;
    if (saved && !f.input.value) { f.input.value = saved; f.drafted = saved; if (verse.lines[i].saved) f.sent = saved; }
    f.paint();
    return f.box;
  }

  // The game's line with its rhyme words as tap-to-use chips for the line you write under it.
  function givenLine(ui, v, i, l) {
    const { h } = ui;
    const chips = (l.rhymes || []).slice(0, 10).map(word => h("button", { type: "button", class: "md-chip",
      title: `Put "${word}" on the end of your line`,
      onpointerdown: e => e.preventDefault(),      // keep the cursor in your box (no blur, so no early "save")
      onclick: () => { const f = boxes.get(boxKey(ui, v, i + 1)); if (f) f.drop(word); } }, word));
    return h("div", { class: "md-given" }, h("span", { class: "md-n" }, i + 1), l.text,
      h("div", { class: "md-hints" }, h("small", { class: "muted" }, "tap a rhyme:"), chips));
  }

  function writeView(s, ui) {
    const { h } = ui;
    if (ui.watching) {
      return h("div", { class: "md-wait" }, h("h2", {}, "The rappers are writing"),
        h("p", { class: "muted" }, "Their bars stay secret until the beat drops. Get ready to vote."),
        lineup(ui), ui.clock(), ui.waiting());
    }
    const verses = (ui.me.verses || []);
    const cards = verses.map(v => h("section", { class: "md-verse" },
      h("header", {}, h("span", { class: "ace-eyebrow" }, v.topic),
        h("h3", {}, "You're for ", h("b", {}, v.side)), h("small", { class: "muted" }, "vs " + ui.name(v.opp))),
      v.lines.map((l, i) => l.by == null
        ? givenLine(ui, v, i, l)
        : h("div", { class: "md-yours" }, h("span", { class: "md-n" }, i + 1), lineBox(ui, v, i, v.lines[i - 1])))));
    const done = s.myAnswer != null;
    return h("div", { class: "md-write" },
      h("div", { class: "md-write-head" },
        h("div", {}, h("span", { class: "ace-eyebrow" }, `Round ${s.round} of ${ui.pub.rounds}${ui.pub.final ? " · FINAL: double votes" : ""}`),
          h("h2", {}, verses.length > 1 ? "Write your bars (you battle twice this round)" : "Write your bars")),
        ui.clock()),
      h("p", { class: "md-tips muted" }, "End on a rhyme (+25). Extra rhymes inside the line +10 each. Name your opponent or their side for a callout (+15)."),
      cards,
      done ? h("p", { class: "md-done" }, "All your lines are in. Change one and press Enter again if you think of something better, while the others finish.") : null,
      ui.waiting());
  }

  function lineup(ui) {
    return ui.h("ol", { class: "md-lineup" }, (ui.pub.lineup || []).map(([a, b, topic]) =>
      ui.h("li", {}, ui.h("b", {}, ui.name(a)), ui.h("em", {}, " vs "), ui.h("b", {}, ui.name(b)), ui.h("small", {}, topic))));
  }

  // ==============================================================================================================
  // Voting, results, and the end of the night
  // ==============================================================================================================
  let crowdPick = null;                              // a watcher's own vote (the server doesn't send it back)
  function verseCard(ui, v, i, extra) {
    const { h } = ui;
    return h("div", { class: "md-card md-side" + i + (extra && extra.cls ? " " + extra.cls : "") },
      h("header", {}, window.AceFX ? AceFX.avatar(ui.name(v.seat), v.seat, "sm") : null,
        h("b", {}, ui.name(v.seat)), h("small", {}, "for " + v.side)),
      h("ol", {}, v.lines.map(l => h("li", { class: (l.mine ? "written" : "given") + (l.house ? " house" : "") },
        l.text, l.rhymes ? h("i", { class: "md-r", title: "Rhymes" }, "✓") : null))),
      extra && extra.foot);
  }

  function voteView(s, ui) {
    const { h } = ui;
    const b = ui.pub.battle;
    const inIt = b.verses.some(v => v.seat === ui.seat);
    const mine = ui.watching ? crowdPick : (typeof s.myAnswer === "number" ? s.myAnswer : null);
    return h("div", { class: "md-vote" },
      h("header", { class: "md-topic" }, h("span", { class: "ace-eyebrow" }, "Who won it?"),
        h("h2", {}, b.verses[0].side, h("em", {}, " vs "), b.verses[1].side), ui.clock()),
      h("div", { class: "md-cards" }, b.verses.map((v, i) => verseCard(ui, v, i, {
        cls: mine === i ? "picked" : "",
        foot: inIt ? null : h("button", { type: "button", class: "btn primary big", disabled: mine === i,
          onclick: () => { if (ui.watching) crowdPick = i; ui.send("vote", { verse: i }); } },
        mine === i ? "Your vote ✓" : `Vote ${ui.name(v.seat)}`),
      }))),
      inIt ? h("p", { class: "muted md-center" }, "You're in this battle. The crowd decides.") : null,
      h("p", { class: "muted md-center" }, s.crowdVotes ? `${s.crowdVotes} watcher vote${s.crowdVotes > 1 ? "s" : ""} in` : ""),
      ui.waiting());
  }

  function resultView(s, ui) {
    const { h } = ui;
    const b = ui.pub.battle, r = ui.pub.result || { rows: [] };
    return h("div", { class: "md-result" },
      h("header", { class: "md-topic" }, h("span", { class: "ace-eyebrow" }, r.mult > 1 ? "Final round · double votes" : "The crowd has spoken"),
        h("h2", {}, b.verses[0].side, h("em", {}, " vs "), b.verses[1].side)),
      h("div", { class: "md-cards" }, b.verses.map((v, i) => {
        const row = r.rows[i] || {};
        return verseCard(ui, v, i, { cls: row.won ? "won" : "", foot: h("div", { class: "md-tally" },
          row.won ? h("b", { class: "md-crown" }, "🎤 MIC DROP") : null,
          h("span", {}, `${row.votes || 0} vote${row.votes === 1 ? "" : "s"}`),
          h("span", {}, `${row.rhymes || 0} rhyme${row.rhymes === 1 ? "" : "s"}`),
          row.inner ? h("span", {}, `+${row.inner} extra`) : null,
          row.callout ? h("span", { title: "Named their opponent or the other side" }, "callout") : null,
          h("span", {}, `🔥 ${row.fire || 0}`),
          row.half ? h("small", { class: "muted", title: "Battled twice this round, so each battle scores half" }, "half (2 battles)") : null,
          h("strong", {}, `+${row.gain || 0}`)) });
      })),
      ui.scores());
  }

  function overView(s, ui) {
    const { h } = ui;
    const hist = ui.pub.history || [];
    // Best bars of the night: the written line from the verse with the most votes (fire breaks a tie).
    let best = null;
    for (const bt of hist) bt.rows.forEach((row, i) => {
      const score = row.votes * 100 + row.fire;
      if (!best || score > best.score) best = { score, seat: row.seat, verse: bt.verses[i], topic: bt.topic };
    });
    return h("div", { class: "md-over" },
      ui.scores(),
      awards(ui, hist),
      best ? h("section", { class: "md-best" }, h("span", { class: "ace-eyebrow" }, "Verse of the night · " + best.topic),
        verseCard(ui, best.verse, 0)) : null,
      h("h3", {}, "Every battle"),
      h("div", { class: "md-history" }, hist.map(bt => h("details", {},
        h("summary", {}, `Round ${bt.round}: ${bt.topic} · `,
          bt.rows.map((row, i) => h("span", { class: row.won ? "won" : "" }, (i ? " vs " : "") + `${ui.name(row.seat)} (${row.votes})`))),
        h("div", { class: "md-cards" }, bt.verses.map((v, i) => verseCard(ui, v, i, { cls: bt.rows[i] && bt.rows[i].won ? "won" : "" })))))));
  }

  // End of the night awards, from every battle's result rows. Each award goes to the one player with the most
  // (ties share it); an award nobody earned (no fire taps all night, say) isn't shown.
  function awards(ui, hist) {
    const { h } = ui;
    const per = {};
    for (const bt of hist) for (const row of bt.rows) {
      const p = per[row.seat] || (per[row.seat] = { votes: 0, rhymes: 0, inner: 0, fire: 0, callouts: 0, wins: 0, battles: 0 });
      p.votes += row.votes; p.rhymes += row.rhymes; p.inner += row.inner || 0; p.fire += row.fire;
      p.callouts += row.callout ? 1 : 0; p.wins += row.won ? 1 : 0; p.battles += 1;
    }
    const list = [
      ["🎤", "Crowd Favourite", "most votes all night", p => p.votes],
      ["🔁", "Rhyme Machine", "most lines that rhymed, extra rhymes included", p => p.rhymes + p.inner],
      ["🔥", "Set the Room on Fire", "most fire taps", p => p.fire],
      ["🎯", "No Mercy", "most callouts", p => p.callouts],
      ["🏆", "Undefeated", "won every battle", p => (p.wins === p.battles && p.battles > 1 ? p.wins : 0)],
    ];
    const cards = [];
    for (const [icon, title, why, f] of list) {
      const seats = Object.keys(per);
      const top = Math.max(0, ...seats.map(k => f(per[k])));
      if (!top) continue;
      const who = seats.filter(k => f(per[k]) === top).map(k => ui.name(+k));
      cards.push(h("div", { class: "md-award" }, h("span", { class: "md-award-icon" }, icon),
        h("div", {}, h("b", {}, title), h("span", {}, who.join(" & ")), h("small", { class: "muted" }, `${why} (${top})`))));
    }
    return cards.length ? h("section", { class: "md-awards" }, h("h3", {}, "Awards"), h("div", { class: "md-award-grid" }, cards)) : null;
  }

  // The lobby: how to play, read out by the host (recorded lines if there are any, captions always).
  let lobbyHello = false;                            // the lobby host line is said once per visit
  function lobbyView(ui) {
    const { h } = ui;
    // (Only if the game hasn't started in the meantime, or it would cover the game's first line.)
    if (!lobbyHello) { lobbyHello = true; setTimeout(() => { if (!(ui0 && ui0.s && ui0.s.started)) Host.say("lobby"); }, 1200); }
    const out = h("p", { class: "md-explain" });
    const btn = h("button", { type: "button", class: "btn" }, "▶ Hear how to play");
    btn.addEventListener("click", () => { btn.disabled = true; Host.explain(t => { out.textContent = t; if (!t) btn.disabled = false; }); });
    return h("div", { class: "md-lobby" }, h("p", { class: "muted" }, "Take a seat (3 or more, bots count). The leader starts the game from the bar above."),
      btn, out);
  }

  // ==============================================================================================================
  // Host cues: say the right line once when the game moves to a new part
  // ==============================================================================================================
  let lastCue = "";
  function cues(s, ui) {
    const b = ui.pub.battle;
    const key = s.over ? "over" : `${s.round}:${s.phase}:${b ? b.n : "-"}`;
    if (key !== lastCue) {
      const first = lastCue === "";
      lastCue = key;
      if (first && !s.started) return;
      if (s.over) {
        Host.say("game_over");
        setTimeout(() => Host.say("champion"), 3500);
        if ((ui.pub.history || []).length) setTimeout(() => Host.say("awards"), 8000);
        setTimeout(() => Host.say("play_again"), 15000);
        return;
      }
      if (s.phase === "write") Host.say(ui.pub.final && s.round > 1 ? "final_round" : s.round === 1 ? "game_start" : "round_start");
      else if (s.phase === "vote") { Host.say("beat_stop"); setTimeout(() => Host.say("vote_call"), 1600); }
      else if (s.phase === "result") {
        const rows = (ui.pub.result || {}).rows || [];
        const won = rows.filter(r => r.won);
        const total = rows.reduce((n, r) => n + r.votes, 0);
        Host.say(!total ? "no_votes" : won.length > 1 ? "tie" : won.length && won[0].votes === total && total > 1 ? "landslide" : "winner");
        // A second line a moment later about the rhymes: someone rhymed every line they wrote, or nobody rhymed at all.
        const b2 = ui.pub.battle;
        const allRhymed = b2 && b2.verses.some(v => v.lines.filter(l => l.mine && !l.house).length === 2 && v.lines.every(l => !l.mine || l.rhymes));
        const none = rows.length && rows.every(r => !r.rhymes);
        if (allRhymed || none) setTimeout(() => Host.say(none ? "no_rhymes" : "rhyme_bonus"), 3200);
      }
    }
    if (s.phase === "write" && s.remaining != null && s.remaining < 20 && lastCue.indexOf(":hurry") < 0) {
      lastCue += ":hurry";
      Host.say("write_hurry");
    }
    if (s.phase === "vote" && s.remaining != null && s.remaining <= 6 && s.remaining > 1 && lastCue.indexOf(":hurry") < 0) {
      lastCue += ":hurry";
      Host.say("vote_hurry");
    }
  }

  // ==============================================================================================================
  // The page
  // ==============================================================================================================
  AceKit.start({
    game: "micdrop",
    render(s, ui) {
      ui0 = ui;
      const { h } = ui;
      if (!s.started) {
        stopStage();
        return h("div", { class: "kit-board micdrop-board" }, h("div", { class: "md-host", "aria-live": "polite" }), lobbyView(ui));
      }
      cues(s, ui);
      if (s.phase !== "vote") crowdPick = s.phase === "result" ? crowdPick : null;
      let body;
      if (s.over) { stopStage(); body = overView(s, ui); }
      else if (s.phase === "write") { stopStage(); body = writeView(s, ui); }
      else if (s.phase === "perform" && ui.pub.battle) {
        const st = buildStage(s, ui);
        st.mySeat = s.mySeat;
        const fire = ui.pub.fire || {};
        st.fireCount.forEach((el, i) => { el.textContent = fire[i] ? `🔥 ${fire[i]}` : ""; flames(i, fire[i] || 0); });
        body = st.el;
      } else if (s.phase === "vote") { stopStage(); body = voteView(s, ui); }
      else if (s.phase === "result") { stopStage(); body = resultView(s, ui); }
      else body = h("p", { class: "muted" }, "…");
      return h("div", { class: "kit-board micdrop-board" }, h("div", { class: "md-host", "aria-live": "polite" }), body);
    },
  });
  setInterval(() => Host.paintCaption(), 300);
})();

// The game-show kit for the Game Show shelf: studio sounds, lighting cues, the host's lines, the clock
// dial, buzzers, contestant desks and the podium. Pair it with shared/showtime.css and, on the server,
// server/games/showtime.py (ShowGame), whose cues this file plays.
//
//   <body class="stage-studio show-page">     + AceShow.studio(gameViewEl) once (lights rig, haze, floor)
//   AceShow.play(state)                // plays the server's new cues once each: {n, sound, light, host}
//   AceShow.sound("correct")           // sting, suspense, lockin, correct, wrong, applause, buzzer, whoosh,
//                                      // tick, ding, heartbeat, fanfare, wheel, reveal (+ every AceFX sound)
//   AceShow.lights("tension", 2000)    // idle, tension, reveal, right, wrong, win, dark; ms = back to idle after
//   AceShow.host(el, "Let's play!")    // the host's line, typed out in a speech bubble
//   AceShow.clock(el, left, total)     // a ring dial that empties; total null = just text
//   AceShow.buzzer(button, fn)         // a big buzzer: click, tap or the space bar
//   AceShow.desks(listEl, rows, opts)  // contestant desks: rows [{id, name, score, seat, lamp, me, away, tag}]
//   AceShow.podium(el, rows)           // the top three on steps
//   AceShow.money(n)                   // 1000000 -> "1,000,000"
window.AceShow = (() => {
  "use strict";
  const FX = window.AceFX;
  const still = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- Sound: a studio's worth, made in the browser like AceFX's -------------------------------
  let ctx = null, master = null;
  function audio() {
    if (FX && FX.muted) return null;
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      try { ctx = new C(); master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination); } catch { return null; }
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }
  function tone(a, { f = 440, f2 = null, type = "sine", dur = 0.15, vol = 0.2, at = 0, attack = 0.01, glide = "exp" }) {
    const t = a.currentTime + at;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) glide === "lin" ? o.frequency.linearRampToValueAtTime(f2, t + dur) : o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  let noiseBuf = null;
  function noise(a, { dur = 0.2, vol = 0.2, at = 0, freq = 1500, q = 0.8, type = "bandpass", f2 = null, attack = 0.005 }) {
    if (!noiseBuf) {
      noiseBuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = a.currentTime + at;
    const src = a.createBufferSource(), flt = a.createBiquadFilter(), g = a.createGain();
    src.buffer = noiseBuf;
    flt.type = type;
    flt.frequency.setValueAtTime(freq, t);
    if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
    flt.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(g).connect(master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }
  const chord = (a, fs, o) => fs.forEach(f => tone(a, { f, ...o }));
  const SOUNDS = {
    // A short brass-ish stab: a new question, a new contestant.
    sting: a => { chord(a, [220, 277, 330, 440], { type: "sawtooth", dur: 0.5, vol: 0.035, attack: 0.02 }); noise(a, { dur: 0.25, vol: 0.12, freq: 180, type: "lowpass" }); },
    // Low pulses and a rising drone while a final answer hangs.
    suspense: a => {
      for (let i = 0; i < 6; i++) tone(a, { f: 55, type: "sine", dur: 0.35, vol: 0.32, at: i * 0.5 });
      tone(a, { f: 110, f2: 220, type: "sawtooth", dur: 3, vol: 0.025, attack: 0.6, glide: "lin" });
      tone(a, { f: 165, f2: 330, type: "triangle", dur: 3, vol: 0.03, attack: 0.6, glide: "lin" });
    },
    heartbeat: a => { tone(a, { f: 60, dur: 0.16, vol: 0.4 }); tone(a, { f: 55, dur: 0.2, vol: 0.32, at: 0.22 }); },
    lockin: a => { tone(a, { f: 880, type: "square", dur: 0.06, vol: 0.05 }); tone(a, { f: 1320, type: "square", dur: 0.1, vol: 0.05, at: 0.07 }); noise(a, { dur: 0.15, vol: 0.12, freq: 300, type: "lowpass", at: 0.02 }); },
    correct: a => { chord(a, [523, 659, 784], { type: "triangle", dur: 0.9, vol: 0.07, attack: 0.02 }); tone(a, { f: 1046, type: "triangle", dur: 0.9, vol: 0.06, at: 0.12 }); noise(a, { dur: 0.6, vol: 0.06, freq: 6000, type: "highpass", at: 0.05 }); },
    wrong: a => { tone(a, { f: 233, f2: 116, type: "sawtooth", dur: 0.9, vol: 0.06 }); tone(a, { f: 220, f2: 110, type: "sawtooth", dur: 0.9, vol: 0.05, at: 0.03 }); noise(a, { dur: 0.5, vol: 0.18, freq: 140, type: "lowpass" }); },
    buzzer: a => { tone(a, { f: 150, type: "square", dur: 0.45, vol: 0.07 }); tone(a, { f: 151.5, type: "sawtooth", dur: 0.45, vol: 0.05 }); },
    whoosh: a => noise(a, { dur: 0.45, vol: 0.2, freq: 400, f2: 4000, q: 1.2, attack: 0.15 }),
    reveal: a => { noise(a, { dur: 0.35, vol: 0.18, freq: 800, f2: 5000, q: 0.8, attack: 0.1 }); tone(a, { f: 392, f2: 784, type: "triangle", dur: 0.35, vol: 0.06 }); },
    tick: a => tone(a, { f: 1500, type: "square", dur: 0.03, vol: 0.05 }),
    // One bright bell per letter as it lights on a puzzle board (short, so a run of them stays a run of dings).
    ding: a => { tone(a, { f: 1568, dur: 0.55, vol: 0.09, attack: 0.004 }); tone(a, { f: 2352, dur: 0.3, vol: 0.035, attack: 0.004 }); tone(a, { f: 3136, dur: 0.15, vol: 0.02, attack: 0.004 }); },
    wheel: a => { noise(a, { dur: 0.03, vol: 0.4, freq: 3500, q: 3 }); tone(a, { f: 2200, type: "triangle", dur: 0.02, vol: 0.05 }); },
    // Crowd: lots of short noise claps spread out.
    applause: a => {
      for (let i = 0; i < 90; i++) noise(a, { dur: 0.05, vol: 0.06 + Math.random() * 0.08, freq: 1200 + Math.random() * 2500, q: 1.5, at: Math.random() * 2.2 * (i / 90 + 0.2) });
      noise(a, { dur: 2.6, vol: 0.05, freq: 2000, q: 0.4, attack: 0.3 });
    },
    fanfare: a => {
      [[392, 0], [523, 0.14], [659, 0.28], [784, 0.42]].forEach(([f, at]) => tone(a, { f, type: "sawtooth", dur: 0.2, vol: 0.04, at }));
      chord(a, [523, 659, 784, 1046], { type: "sawtooth", dur: 1.3, vol: 0.03, at: 0.56, attack: 0.03 });
      SOUNDS.applause(a);
    },
  };
  function sound(name) {
    if (FX && FX.muted) return;
    if (!SOUNDS[name]) { FX && FX.sound(name); return; }
    const a = audio();
    if (!a) return;
    try { SOUNDS[name](a); } catch { /* sound is a nice-to-have */ }
  }

  // ---- Lighting --------------------------------------------------------------------------------
  let lightTimer = 0;
  function lights(mode = "idle", ms = 0) {
    clearTimeout(lightTimer);
    document.body.dataset.light = mode;
    if (ms) lightTimer = setTimeout(() => { document.body.dataset.light = "idle"; }, ms);
  }

  // The rig: moving beams, coloured wash and a haze layer, put behind the game once.
  function studio(root) {
    if (document.querySelector(".show-rig")) return;
    const rig = document.createElement("div");
    rig.className = "show-rig";
    rig.setAttribute("aria-hidden", "true");
    rig.innerHTML = '<i class="beam b1"></i><i class="beam b2"></i><i class="beam b3"></i><i class="beam b4"></i><i class="wash"></i><i class="haze"></i><i class="floor"></i>';
    (root || document.body).prepend(rig);
    if (!document.body.dataset.light) lights("idle");
  }

  // ---- Server cues -----------------------------------------------------------------------------
  let seen = null, hostEl = null;
  function play(s) {
    const cues = (s && s.cues) || [];
    const top = cues.length ? cues[cues.length - 1].n : 0;
    if (seen === null || top < seen) { seen = top; if (cues.length) quiet(cues[cues.length - 1]); return; }   // joining: no replay
    cues.filter(c => c.n > seen).forEach(c => {
      if (c.sound) String(c.sound).split(",").forEach((n, i) => setTimeout(() => sound(n.trim()), i * 350));
      if (c.light) lights(c.light, c.light === "right" || c.light === "wrong" ? 2400 : 0);
      if (c.host != null && hostEl) host(hostEl, c.host);
    });
    seen = top;
  }
  function quiet(c) { if (c.light) lights(c.light === "right" || c.light === "wrong" ? "idle" : c.light); }
  function hostBox(el) { hostEl = el; }

  // ---- The host --------------------------------------------------------------------------------
  function host(el, text) {
    if (!el) return;
    text = String(text || "");
    if (el.dataset.text === text) return;
    el.dataset.text = text;
    clearInterval(el._type);
    const line = el.querySelector(".host-line") || el;
    el.hidden = !text;
    el.classList.remove("talking");
    if (!text) { line.textContent = ""; return; }
    void el.offsetWidth;
    el.classList.add("talking");
    if (still()) { line.textContent = text; return; }
    let i = 0;
    line.textContent = "";
    el._type = setInterval(() => {
      i += 2;
      line.textContent = text.slice(0, i);
      if (i >= text.length) { clearInterval(el._type); el.classList.remove("talking"); }
    }, 22);
  }

  // ---- The clock dial ----------------------------------------------------------------------------
  function clock(el, left, total, opts = {}) {
    if (!el) return;
    if (!el.querySelector("svg")) {
      el.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="ring-bg" cx="22" cy="22" r="19"/><circle class="ring-fg" cx="22" cy="22" r="19"/></svg><span></span>';
    }
    const show = left != null;
    el.classList.toggle("off", !show);
    if (!show) return;
    const sec = Math.ceil(left);
    const span = el.querySelector("span"), text = total ? String(sec) : (opts.text || "");
    if (span.textContent !== text) span.textContent = text;
    el.classList.toggle("ringed", !!total);
    const low = total && left < Math.min(5, total / 3) && left > 0;
    el.classList.toggle("low", !!low);
    const c = 2 * Math.PI * 19, fg = el.querySelector(".ring-fg");
    fg.style.strokeDasharray = c;
    fg.style.strokeDashoffset = String(c * (1 - Math.max(0, Math.min(1, total ? left / total : 0))));
    if (low && el.dataset.sec !== String(sec)) { sound("tick"); FX && FX.pulse && FX.pulse(el, "beat"); }
    el.dataset.sec = String(sec);
  }

  // ---- Buzzer ----------------------------------------------------------------------------------
  function buzzer(btn, fn) {
    if (!btn || btn._buzz) return;
    btn._buzz = true;
    btn.classList.add("show-buzzer");
    const go = () => { if (btn.disabled) return; btn.classList.remove("hit"); void btn.offsetWidth; btn.classList.add("hit"); fn(); };
    btn.addEventListener("click", go);
    document.addEventListener("keydown", e => {
      if (e.code !== "Space" || e.repeat || /input|textarea|select/i.test(e.target.tagName) || !btn.isConnected || btn.offsetParent === null) return;
      e.preventDefault();
      go();
    });
  }

  // ---- Desks and podium --------------------------------------------------------------------------
  const shown = new WeakMap();
  function desks(box, rows, opts = {}) {
    if (!box) return;
    const before = FX && FX.snap ? FX.snap(box) : null;
    const was = shown.get(box) || {};
    const now = {};
    box.innerHTML = "";
    if (!rows.length) box.innerHTML = `<li class="muted">${opts.empty || "Nobody has a seat yet."}</li>`;
    rows.forEach((r, i) => {
      const li = document.createElement("li");
      li.className = "desk" + (r.me ? " me" : "") + (r.away ? " away" : "") + (r.lamp ? " " + r.lamp : "");
      li.dataset.key = r.id;
      li.innerHTML = `<span class="desk-tag"></span><span class="desk-rank"></span><span class="desk-gain"></span><div class="desk-top"></div>
        <div class="desk-front"><span class="desk-name"></span><span class="desk-pts"></span></div>`;
      li.insertBefore(FX ? FX.avatar(r.name, r.seat ?? i) : document.createElement("span"), li.querySelector(".desk-top"));
      li.querySelector(".desk-name").textContent = r.name;
      li.querySelector(".desk-tag").textContent = r.tag || "";
      if (opts.ranks && r.rank) li.querySelector(".desk-rank").textContent = r.rank; else li.querySelector(".desk-rank").remove();
      li.querySelector(".desk-gain").textContent = r.gain || "";
      const pts = li.querySelector(".desk-pts");
      const fmt = opts.format || (v => String(v));
      if (r.score == null) pts.remove();
      else if (FX && was[r.id] != null && was[r.id] !== r.score && typeof r.score === "number") FX.countUp(pts, was[r.id], r.score, fmt);
      else pts.textContent = fmt(r.score);
      now[r.id] = r.score;
      box.appendChild(li);
    });
    shown.set(box, now);
    if (before) FX.slide(box, before);
  }

  function podium(box, rows, fmt = v => `${v} pts`) {
    if (!box) return;
    box.innerHTML = "";
    const top = rows.slice(0, 3);
    [1, 0, 2].forEach(k => {
      const r = top[k];
      if (!r) return;
      const d = document.createElement("div");
      d.className = "step p" + (k + 1);
      if (FX) d.appendChild(FX.avatar(r.name, r.seat ?? k, "lg"));
      const name = document.createElement("b");
      name.textContent = r.name;
      const pts = document.createElement("span");
      pts.textContent = fmt(r.score);
      const block = document.createElement("div");
      block.className = "block";
      block.textContent = k + 1;
      d.append(name, pts, block);
      box.appendChild(d);
    });
  }

  const money = n => Number(n || 0).toLocaleString("en-GB");

  return { sound, lights, studio, play, hostBox, host, clock, buzzer, desks, podium, money };
})();

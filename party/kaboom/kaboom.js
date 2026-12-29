// ACE Kaboom, online. The server (server/games/kaboom.py) lights the bombs, keeps each fuse a
// secret, picks the letters and checks every word against the dictionary. This page draws the
// table, the bomb and its burning fuse (which only shows how long it has burned, never how long is
// left), the live typing, the on-screen keyboard for phones, and the blast.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const still = () => AceFX.still();
  const touch = matchMedia("(pointer: coarse)").matches;

  let apiRef = null, st = null;
  let lastEvent = null;             // event number already shown
  let litAt = 0, heldAt = 0;        // local clock (ms) when the bomb was lit / reached its holder
  let mine = "", wrong = false;     // what I've typed, and whether it was just refused
  let typing = {};                  // seat -> what they're typing (from the live relay)
  let lastSent = "", sendTimer = 0;
  let busy = false;
  let fuseLen = 0, fuseSeed = 0, lastTick = 0, idleDrawn = false, beatPhase = 0, lastFrame = 0;
  // The optional 3D table (table3d.js): off by default, a switch over the table turns it on (remembered).
  let view = null, viewLoading = null, burnNow = { f: 0, heat: 0, lit: false };
  const KEY3D = "ace-kaboom-3d";
  const want3d = () => { try { return localStorage.getItem(KEY3D) === "1"; } catch { return false; } };
  const canGL = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } })();

  // ---- Sound: a few of our own on top of AceFX ---------------------------------------------
  let actx = null;
  function audio() {
    if (AceFX.muted) return null;
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (actx.state === "suspended") actx.resume().catch(() => {});
    return actx.state === "running" ? actx : null;
  }
  addEventListener("pointerdown", () => audio(), { passive: true });
  addEventListener("keydown", () => audio());
  let noiseBuf = null;
  function noise(a, dur, vol, f1, f2, type = "lowpass", at = 0) {
    if (!noiseBuf) {
      noiseBuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = a.currentTime + at, src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = noiseBuf; f.type = type;
    f.frequency.setValueAtTime(f1, t); f.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(a.destination); src.start(t); src.stop(t + dur + .05);
  }
  function tone(a, f1, f2, dur, vol, type = "sine", at = 0) {
    const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + .05);
  }
  const SND = {
    boom(a) { noise(a, 1.8, 1.2, 1800, 60); noise(a, .25, .8, 5000, 400, "bandpass"); tone(a, 90, 28, 1.2, .9); tone(a, 55, 22, 1.6, .6, "triangle", .05); },
    toss(a) { noise(a, .22, .35, 600, 3200, "bandpass"); tone(a, 380, 760, .16, .08, "triangle"); },
    tick(a) { tone(a, 1900, 1700, .025, .07, "square"); },
    tock(a) { tone(a, 1300, 1150, .03, .06, "square"); },
    nope(a) { tone(a, 180, 110, .25, .09, "square"); },
    key(a) { noise(a, .03, .15, 4000, 2500, "bandpass"); },
    light(a) { noise(a, .5, .4, 2500, 6000, "highpass"); tone(a, 300, 900, .3, .05, "sawtooth"); },
    heal(a) { [660, 880, 1175, 1568].forEach((f, i) => tone(a, f, f, .25, .1, "triangle", i * .07)); },
  };
  function sfx(name) { const a = audio(); if (a) try { SND[name](a); } catch { /* sound is a nice-to-have */ } }

  // ---- The bomb (built once) ---------------------------------------------------------------
  function buildBomb() {
    $("bomb").innerHTML = `
      <svg viewBox="0 0 200 220" class="kb-bomb-art" aria-hidden="true">
        <defs>
          <radialGradient id="kbBody" cx="38%" cy="34%" r="70%">
            <stop offset="0" stop-color="#5a5f73"/><stop offset=".35" stop-color="#262a38"/><stop offset="1" stop-color="#07080d"/>
          </radialGradient>
          <radialGradient id="kbHeat" cx="50%" cy="55%" r="55%">
            <stop offset="0" stop-color="#ff5a1f" stop-opacity=".0"/><stop offset=".75" stop-color="#ff3b1f" stop-opacity=".0"/><stop offset="1" stop-color="#ff2a10" stop-opacity=".55"/>
          </radialGradient>
          <linearGradient id="kbCap" x1="0" x2="1"><stop offset="0" stop-color="#3c4152"/><stop offset=".45" stop-color="#9aa1b5"/><stop offset="1" stop-color="#2a2e3b"/></linearGradient>
          <radialGradient id="kbSpark"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="#ffe680"/><stop offset=".7" stop-color="#ff8a1f" stop-opacity=".6"/><stop offset="1" stop-color="#ff5a1f" stop-opacity="0"/></radialGradient>
        </defs>
        <path id="kbFuseBurnt" class="kb-fuse-burnt" d="M128 58 C 136 40, 150 30, 160 34 S 176 20, 170 10 S 186 -2, 192 6"/>
        <path id="kbFuse" class="kb-fuse" d="M128 58 C 136 40, 150 30, 160 34 S 176 20, 170 10 S 186 -2, 192 6"/>
        <g transform="rotate(32 122 64)"><rect x="104" y="50" width="36" height="24" rx="5" fill="url(#kbCap)" stroke="#05060a" stroke-width="2"/>
          <rect x="104" y="56" width="36" height="3" fill="rgba(255,255,255,.18)"/></g>
        <circle cx="96" cy="130" r="80" fill="url(#kbBody)" stroke="#05060a" stroke-width="3"/>
        <circle class="kb-heat" cx="96" cy="130" r="80" fill="url(#kbHeat)"/>
        <ellipse cx="66" cy="92" rx="24" ry="14" fill="rgba(255,255,255,.22)" transform="rotate(-35 66 92)"/>
        <ellipse cx="56" cy="104" rx="5" ry="3" fill="rgba(255,255,255,.35)" transform="rotate(-35 56 104)"/>
        <g id="kbSparkG" class="kb-spark">
          <circle r="16" fill="url(#kbSpark)"/>
          <path d="M0 -13 L2 -2 L13 0 L2 2 L0 13 L-2 2 L-13 0 L-2 -2 Z" fill="#fff6c8"/>
        </g>
      </svg>
      <div class="kb-prompt"><span id="prompt"></span></div>`;
    fuseLen = $("kbFuse").getTotalLength();
  }

  // The fuse shows how long the bomb has burned on a curve that never reaches the end, so it
  // looks more and more urgent without giving away when it will go.
  function animate(now) {
    requestAnimationFrame(animate);
    if (!st || !fuseLen) return;
    const lit = st.phase === "lit";
    if (lit) { const b = (now - litAt) / 1000; burnNow = { lit: true, f: Math.min(.94, (1 - Math.exp(-b / (13 + fuseSeed * 6))) * .96), heat: Math.min(1, b / 30) }; }
    else burnNow = { lit: false, f: 0, heat: 0 };
    if (!lit && idleDrawn) { lastFrame = 0; return; }   // nothing moves until it's lit again: don't restyle every frame
    idleDrawn = !lit;
    const burned = lit ? (now - litAt) / 1000 : 0;
    const f = lit ? Math.min(.94, (1 - Math.exp(-burned / (13 + fuseSeed * 6))) * .96) : 0;
    const p = $("kbFuse").getPointAtLength(fuseLen * (1 - f));
    const spark = $("kbSparkG");
    const jig = 0.85 + Math.random() * .35;
    spark.setAttribute("transform", `translate(${p.x} ${p.y}) scale(${lit ? jig : 0}) rotate(${(now / 6) % 360})`);
    $("kbFuse").style.strokeDasharray = `${fuseLen * (1 - f)} ${fuseLen * 2}`;
    // Heat: glow and a heartbeat that quicken the longer it burns.
    const heat = lit ? Math.min(1, burned / 30) : 0;
    const bomb = $("bomb");
    bomb.style.setProperty("--heat", heat.toFixed(3));
    // The heartbeat quickens smoothly. (A CSS animation whose duration changes every frame jumps
    // about, because the browser recomputes where in the beat it is from the new length.)
    const beat = 1100 - heat * 800, art = bomb.firstElementChild;
    if (lit && !still()) {
      beatPhase = (beatPhase + Math.min(100, now - (lastFrame || now)) / beat) % 1;
      const k = beatPhase < .12 ? (1 - Math.cos(Math.PI * beatPhase / .12)) / 2
        : (1 + Math.cos(Math.PI * (beatPhase - .12) / .88)) / 2;
      art.style.transform = `scale(${(1 + k * (heat * .06 + .015)).toFixed(4)})`;
    } else { art.style.transform = ""; beatPhase = 0; }
    lastFrame = now;
    if (lit && !still()) {
      const held = (now - heldAt) / 1000;
      const gap = Math.max(170, 900 - burned * 22 - held * 25);
      if (now - lastTick > gap) { lastTick = now; sfx(Math.floor(now / gap) % 2 ? "tick" : "tock"); }
    }
    if (lit && st.turn === st.mySeat) {
      const held = String(Math.floor((now - heldAt) / 1000)), who = $("entryWho");
      if (who.dataset.held !== held) who.dataset.held = held;
    }
  }

  // ---- Seats round the table ---------------------------------------------------------------
  function seatXY(i, n) {
    // Start at the bottom (you, if you're playing) and go round clockwise.
    const me = st && st.mySeat != null ? st.mySeat : 0;
    const k = ((i - me) % n + n) % n;
    const a = Math.PI / 2 + (k / n) * Math.PI * 2;
    return { x: 50 + 41 * Math.cos(a), y: 50 + 38 * Math.sin(a) };
  }
  function hearts(n, max) {
    let h = "";
    for (let i = 0; i < max; i++) h += `<i class="${i < n ? "full" : "gone"}"></i>`;
    return h;
  }
  function renderSeats(s) {
    const box = $("seats");
    const n = s.seats.length;
    // Rebuilt when who sits where changes too (the leader gave a seat to someone else or a bot), so the faces match the names.
    const who = s.seats.map(p => p.id + ":" + p.name).join("|");
    if (box.dataset.n !== String(n) || box.dataset.me !== String(s.mySeat) || box.dataset.who !== who) {
      box.dataset.n = n; box.dataset.me = s.mySeat; box.dataset.who = who;
      box.innerHTML = "";
      s.seats.forEach((p, i) => {
        const d = document.createElement("div");
        d.className = "kb-seat";
        d.dataset.seat = i;
        d.appendChild(AceFX.avatar(p.name, i, "lg kb-av"));
        d.insertAdjacentHTML("beforeend", `<b class="kb-name"></b><span class="kb-hearts"></span><span class="kb-meter" aria-hidden="true"><i></i></span><span class="kb-bubble"></span>`);
        box.appendChild(d);
      });
    }
    [...box.children].forEach((d, i) => {
      const p = s.seats[i];
      if (!view) { const { x, y } = seatXY(i, n); d.style.left = x + "%"; d.style.top = y + "%"; d.style.zIndex = ""; }
      d.querySelector(".kb-name").textContent = p.name + (i === s.mySeat ? " (you)" : "");
      d.querySelector(".kb-hearts").innerHTML = hearts(s.lives[i], s.maxLives);
      const meter = d.querySelector(".kb-meter");
      meter.hidden = !s.alphabet || s.lives[i] <= 0;
      if (s.alphabet) meter.firstChild.style.width = ((s.letters[i] || "").length / s.alphabet.length * 100) + "%";
      d.classList.toggle("holding", s.phase === "lit" && s.turn === i);
      d.classList.toggle("out", s.lives[i] <= 0);
      d.classList.toggle("away", !p.online);
      d.classList.toggle("me", i === s.mySeat);
      d.classList.toggle("winner", s.over && s.winner === i);
      d.title = `${p.name}: ${s.words[i]} word${s.words[i] === 1 ? "" : "s"}${s.best[i] ? `, longest ${s.best[i].toUpperCase()}` : ""}` +
        (s.alphabet ? `, alphabet ${(s.letters[i] || "").length} of ${s.alphabet.length}` : "");
      const bub = d.querySelector(".kb-bubble");
      const t = s.phase === "lit" && s.turn === i ? (i === s.mySeat ? mine : typing[i] ?? s.typing) : "";
      bub.textContent = t ? t.toUpperCase() : "";
      bub.hidden = !t || i === s.mySeat;
    });
  }

  // Slide the bomb toward whoever holds it.
  function placeBomb(s, toss) {
    const wrap = $("bombWrap");
    const n = s.seats.length;
    const holder = s.phase === "boom" || s.phase === "ready" ? null : s.turn;
    let dx = 0, dy = 0;
    if (holder != null && n) {
      const { x, y } = seatXY(holder, n);
      dx = (x - 50) * .3; dy = (y - 50) * .26;
    }
    wrap.style.setProperty("--dx", dx + "%");
    wrap.style.setProperty("--dy", dy + "%");
    if (toss && !still()) {
      wrap.classList.remove("toss");
      void wrap.offsetWidth;
      wrap.classList.add("toss");
    }
  }

  // ---- The word being typed ----------------------------------------------------------------
  function marked(word, prompt) {
    const w = String(word || "").toUpperCase(), p = String(prompt || "").toUpperCase();
    const i = p ? w.indexOf(p) : -1;
    if (i < 0) return esc(w);
    return `${esc(w.slice(0, i))}<mark>${esc(p)}</mark>${esc(w.slice(i + p.length))}`;
  }
  function renderEntry(s) {
    const myTurn = s.phase === "lit" && s.turn === s.mySeat;
    const who = apiRef.seatName(s.turn);
    const e = $("entry");
    const text = myTurn ? mine : s.phase === "lit" ? (typing[s.turn] ?? s.typing ?? "") : "";
    e.classList.toggle("mine", myTurn);
    e.classList.toggle("wrong", myTurn && wrong);
    e.classList.toggle("empty", !text);
    if (myTurn && !text) e.innerHTML = `<span class="ph">A word with <mark>${esc(s.prompt.toUpperCase())}</mark></span><span class="caret"></span>`;
    else e.innerHTML = marked(text === "..." ? "" : text, s.prompt) + (myTurn ? '<span class="caret"></span>' : "");
    const wh = $("entryWho");
    wh.className = "kb-entry-who" + (myTurn ? " mine" : "");
    if (!s.started) wh.textContent = "";
    else if (s.over) wh.textContent = s.winner != null ? `${apiRef.seatName(s.winner)} survived the blast` : "Game over";
    else if (s.phase === "ready") wh.textContent = "Lighting the fuse…";
    else if (s.phase === "boom") wh.textContent = "Next bomb coming…";
    else if (myTurn) wh.textContent = "Your bomb! Type it, then press Enter";
    else if (s.mySeat != null && s.lives[s.mySeat] <= 0) wh.textContent = `You're out. ${who} has the bomb`;
    else wh.textContent = `${who} has the bomb`;
    if (!myTurn && !$("entryMsg").dataset.keep) $("entryMsg").textContent = "";
    renderKeys(s, myTurn);
    renderAbc(s);
  }

  // My alphabet: which bonus letters I've used so far. The letters in what I'm typing glow.
  function renderAbc(s) {
    const box = $("abc");
    const show = !!(s.started && !s.over && s.alphabet && s.mySeat != null && s.lives[s.mySeat] > 0);
    box.hidden = !show;
    if (!show) return;
    const have = s.letters[s.mySeat] || "";
    const typingNow = s.phase === "lit" && s.turn === s.mySeat ? mine.toUpperCase() : "";
    box.innerHTML = `<span class="kb-abc-label">Alphabet ${have.length}/${s.alphabet.length}</span>` +
      [...s.alphabet].map(ch => `<i class="${have.includes(ch) ? "got" : typingNow.includes(ch) ? "new" : ""}">${ch}</i>`).join("") +
      `<span class="kb-abc-label">♥</span>`;
    box.title = "Use all of these letters across your words to win back a heart";
  }

  function setMsg(text, cls) {
    const m = $("entryMsg");
    m.textContent = text || "";
    m.className = "kb-msg " + (cls || "");
    m.dataset.keep = text ? "1" : "";
    clearTimeout(setMsg.t);
    setMsg.t = setTimeout(() => { m.dataset.keep = ""; if (m.textContent === text) m.textContent = ""; }, 2600);
  }

  function myTurnNow() { return st && st.started && !st.over && st.phase === "lit" && st.turn === st.mySeat; }

  function typed(ch) {
    if (!myTurnNow() || busy) return;
    if (ch === "back") { mine = wrong ? "" : mine.slice(0, -1); wrong = false; }
    else if (ch === "enter") { submit(); return; }
    else {
      if (wrong) { mine = ""; wrong = false; }
      if (mine.length >= 30) return;
      mine += ch;
      sfx("key");
    }
    renderEntry(st);
    renderSeats(st);
    shareTyping();
  }
  function shareTyping() {
    if (sendTimer) return;
    sendTimer = setTimeout(() => {
      sendTimer = 0;
      if (!myTurnNow() || mine === lastSent || !apiRef) return;
      lastSent = mine;
      apiRef.socket.emit("live", { t: "type", text: mine });
    }, 70);
  }
  async function submit() {
    if (!myTurnNow() || busy) return;
    const word = mine.trim();
    if (word.length < 2) { nope("Type a word first."); return; }
    busy = true;
    const bomb = st.bomb, prompt = st.prompt;
    const ok = await new Promise(resolve => {
      apiRef.socket.timeout(5000).emit("action", { type: "word", word }, (err, res) => {
        if (err) resolve("The server didn't answer. Try again.");
        else resolve(res && res.error ? res.error : true);
      });
    });
    busy = false;
    if (ok === true) return;
    if (st.bomb === bomb && st.prompt === prompt && myTurnNow()) nope(ok);
  }
  function nope(msg) {
    wrong = true;
    sfx("nope");
    setMsg(msg, "bad");
    const e = $("entry");
    e.classList.remove("shake");
    void e.offsetWidth;
    e.classList.add("shake");
    renderEntry(st);
  }

  document.addEventListener("keydown", e => {
    if (!myTurnNow() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select, .stage-drawer")) return;
    if (/^[a-zA-Z]$/.test(e.key)) { e.preventDefault(); typed(e.key.toLowerCase()); }
    else if (e.key === "Backspace") { e.preventDefault(); typed("back"); }
    else if (e.key === "Enter") { e.preventDefault(); typed("enter"); }
  });

  // On-screen keyboard for phones and tablets (and anyone who taps the keyboard button).
  const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
  let keysOn = touch;
  function buildKeys() {
    const k = $("keys");
    k.innerHTML = ROWS.map((r, i) => `<div class="kb-row">${i === 2 ? '<button type="button" class="key wide" data-k="enter">Throw</button>' : ""}${[...r].map(c => `<button type="button" class="key" data-k="${c}">${c}</button>`).join("")}${i === 2 ? '<button type="button" class="key wide" data-k="back" aria-label="Delete">⌫</button>' : ""}</div>`).join("");
    k.addEventListener("pointerdown", e => {
      const b = e.target.closest(".key");
      if (!b) return;
      e.preventDefault();
      b.classList.add("down");
      setTimeout(() => b.classList.remove("down"), 110);
      typed(b.dataset.k);
    });
  }
  function renderKeys(s, myTurn) {
    const k = $("keys");
    k.hidden = !keysOn || !s.started || s.over || s.mySeat == null || s.lives[s.mySeat] <= 0;
    k.classList.toggle("live", myTurn);
    if (!k.hidden && s.prompt) {
      const set = new Set(s.prompt);
      k.querySelectorAll(".key").forEach(b => b.classList.toggle("hot", set.has(b.dataset.k)));
    }
  }

  // ---- Events: lit, pass, boom -------------------------------------------------------------
  function seatEl(i) { return $("seats").querySelector(`[data-seat="${i}"]`); }

  function showEvent(s, ev) {
    if (!ev) return;
    if (ev.kind === "lit") {
      sfx("light");
      // stuck letters: the ones that just blew someone up are back on the bomb
      if (ev.stuck) flashNote(`Same letters: ${String(s.prompt || "").toUpperCase()}`, "stuck");
      else flashNote(s.bomb === 1 ? "Bomb 1" : `Bomb ${s.bomb}`, "lit");
    } else if (ev.kind === "pass" || ev.kind === "skip") {
      sfx("toss");
      if (ev.kind === "pass") wordPop(ev.seat, ev.word, ev.heal);
      if (ev.heal) { sfx("heal"); heartPop(ev.seat); }
      if (ev.alpha) flashNote(`${apiRef.seatName(ev.seat)} finished the alphabet!`, "lit");
    } else if (ev.kind === "boom") {
      blast(ev.seat, ev.out, ev.could, ev.prompt, ev.escaped, ev.sticks);
    }
  }

  function flashNote(text, cls) {
    const n = $("centerNote");
    n.textContent = text;
    n.className = "kb-center-note " + (cls || "");
    n.hidden = false;
    clearTimeout(flashNote.t);
    flashNote.t = setTimeout(() => { n.hidden = true; }, 1500);
  }

  function wordPop(seat, word, heal) {
    const from = seatEl(seat);
    if (!from || still()) return;
    const r = from.getBoundingClientRect(), a = $("arena").getBoundingClientRect();
    const w = document.createElement("div");
    w.className = "kb-pop" + (heal ? " heal" : "");
    w.textContent = word.toUpperCase();
    w.style.left = ((r.left + r.width / 2 - a.left) / a.width * 100) + "%";
    w.style.top = ((r.top - a.top) / a.height * 100) + "%";
    $("arena").appendChild(w);
    setTimeout(() => w.remove(), 1500);
  }
  function heartPop(seat) {
    const d = seatEl(seat);
    if (!d) return;
    d.classList.remove("healed"); void d.offsetWidth; d.classList.add("healed");
  }

  function blast(seat, out, could, prompt, escaped, sticks) {
    sfx("boom");
    const b = $("blast");
    const victim = seatEl(seat);
    const name = apiRef.seatName(seat);
    if (victim) { victim.classList.remove("hit"); void victim.offsetWidth; victim.classList.add("hit"); }
    if (navigator.vibrate && seat === st.mySeat) navigator.vibrate([90, 40, 160]);
    // Where the bomb was: the blast centres there.
    const br = $("bomb").getBoundingClientRect();
    // in 3D the blast happens on the table, so the card sits low in the view, out of its way
    const ar = $("arena").getBoundingClientRect();
    const at = view ? { x: ar.left + ar.width / 2, y: ar.top + ar.height * .74 } : null;
    const cx = at ? at.x : br.left + br.width / 2, cy = at ? at.y : br.top + br.height * .58;
    b.classList.toggle("k3", !!view);
    b.style.setProperty("--cx", cx + "px");
    b.style.setProperty("--cy", cy + "px");
    let bits = "";
    if (!still()) {
      for (let i = 0; i < 26; i++) {
        const ang = Math.random() * Math.PI * 2, dist = 120 + Math.random() * 380;
        bits += `<i class="bit" style="--x:${Math.cos(ang) * dist}px;--y:${Math.sin(ang) * dist}px;--r:${Math.random() * 720 - 360}deg;--s:${.5 + Math.random()};--d:${Math.random() * 120}ms"></i>`;
      }
      for (let i = 0; i < 9; i++) {
        const ang = Math.random() * Math.PI * 2, dist = 40 + Math.random() * 140;
        bits += `<i class="puff" style="--x:${Math.cos(ang) * dist}px;--y:${Math.sin(ang) * dist - 30}px;--s:${1 + Math.random() * 1.6};--d:${80 + Math.random() * 200}ms"></i>`;
      }
    }
    b.innerHTML = `<div class="flash"></div><div class="ring"></div><div class="ring r2"></div>${bits}
      <div class="burst"><svg viewBox="0 0 200 140" aria-hidden="true"><polygon points="100,4 116,40 152,14 146,52 196,46 158,74 194,104 144,98 150,136 112,110 96,138 84,108 46,132 54,96 6,102 42,72 4,40 54,48 48,8 84,38"/></svg>
        <span class="boom-word">KABOOM!</span><span class="boom-who">${esc(out ? `${name} is out!` : `${name} loses a heart`)}</span>
        ${could && could.length ? `<span class="boom-could">Could have played: ${could.map(w => marked(w, prompt)).join(" · ")}</span>` : ""}
        ${sticks ? `<span class="boom-could">The letters <mark>${esc(String(prompt || "").toUpperCase())}</mark> stick for the next bomb</span>` : ""}
        ${escaped && escaped.seat !== seat ? `<span class="boom-shave">${esc(apiRef.seatName(escaped.seat))} got rid of it with ${escaped.left.toFixed(1)} s to spare</span>` : ""}</div>`;
    b.classList.remove("go");
    void b.offsetWidth;
    b.classList.add("go");
    if (!still() && !view) {
      document.body.classList.remove("kb-shake");
      void document.body.offsetWidth;
      document.body.classList.add("kb-shake");
    }
    clearTimeout(blast.t);
    blast.t = setTimeout(() => { b.classList.remove("go"); b.innerHTML = ""; document.body.classList.remove("kb-shake"); }, 2900);
  }

  // ---- Recent words ------------------------------------------------------------------------
  function renderRecent(s) {
    const ol = $("recent");
    const list = s.recent || [];
    ol.innerHTML = list.slice(0, 8).map(r => `<li style="--av:${AceFX.color(r.seat)}" title="${esc(apiRef.seatName(r.seat))}">${marked(r.word, r.prompt)}</li>`).join("");
    ol.hidden = !s.started || !list.length;
  }

  // ---- Results -----------------------------------------------------------------------------
  function renderResults(s) {
    const box = $("results");
    const rows = s.over && s.results;
    box.hidden = !rows;
    if (!rows) { box.innerHTML = ""; return; }
    const key = JSON.stringify(rows);
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    const PLACE = ["1st", "2nd", "3rd"];
    const lvName = ["easy", "warm", "hot", "very hot", "brutal"];
    const cell = (v, empty = "–") => v == null || v === "" ? `<span class="dim">${empty}</span>` : v;
    // Little awards across the table, only when someone actually earned them.
    const by = (f, cmp) => rows.filter(r => f(r) != null).sort((a, b) => cmp(f(a), f(b)))[0];
    const awards = [];
    const fast = by(r => r.fast && r.fast.t, (a, b) => a - b);
    if (fast) awards.push(["Quickest throw", fast.seat, `${fast.fast.word.toUpperCase()} in ${fast.fast.t.toFixed(1)} s`]);
    const long = by(r => r.best ? r.best.length : null, (a, b) => b - a);
    if (long) awards.push(["Longest word", long.seat, `${long.best.toUpperCase()} (${long.best.length})`]);
    const hard = by(r => r.hardest ? r.hardest.lv * 10 + r.hardest.prompt.length : null, (a, b) => b - a);
    if (hard) awards.push(["Toughest letters", hard.seat, `${hard.hardest.prompt.toUpperCase()} → ${hard.hardest.word.toUpperCase()}`]);
    const most = by(r => r.words || null, (a, b) => b - a);
    if (most) awards.push(["Most words", most.seat, `${most.words}`]);
    // Closest shave: who passed a bomb on with the least fuse left (only told now the game is over).
    const shave = by(r => r.shave ? r.shave.left : null, (a, b) => a - b);
    if (shave && shave.shave.left < 3) awards.push(["Closest shave", shave.seat, `${shave.shave.word.toUpperCase()} with ${shave.shave.left.toFixed(2)} s left`]);
    box.innerHTML = `<h2>Final standings</h2>
      <table><thead><tr><th></th><th>Player</th><th>Words</th><th>Longest</th><th>Fastest</th><th>Hardest letters</th>${s.alphabet ? "<th>Alphabets</th>" : ""}</tr></thead><tbody>
      ${rows.map(r => `<tr class="${r.place === 1 ? "first" : ""}">
        <td class="pl">${PLACE[r.place - 1] || r.place + "th"}</td>
        <td class="who"><i style="--av:${AceFX.color(r.seat)}"></i>${esc(apiRef.seatName(r.seat))}</td>
        <td>${r.words}</td>
        <td>${cell(r.best && marked(r.best, ""))}</td>
        <td>${cell(r.fast && `${r.fast.t.toFixed(1)} s`)}</td>
        <td>${cell(r.hardest && `<mark>${esc(r.hardest.prompt.toUpperCase())}</mark> <small>${lvName[r.hardest.lv] || ""}</small>`)}</td>
        ${s.alphabet ? `<td>${r.alphas || cell(null)}</td>` : ""}</tr>`).join("")}
      </tbody></table>
      ${awards.length ? `<div class="kb-awards">${awards.map(([t, seat, v]) => `<div><small>${t}</small><b>${esc(apiRef.seatName(seat))}</b><span>${esc(v)}</span></div>`).join("")}</div>` : ""}
      ${feats(s.feats)}${story(s.history)}`;
  }

  // All-time records this game broke (the Hall of Fame button has the whole book).
  function feats(list) {
    if (!list || !list.length) return "";
    return `<div class="kb-feats"><b>New all-time record${list.length === 1 ? "" : "s"}</b>${list.map(f =>
      `<span>${esc(f.feat)}: <i>${esc(f.name)}</i> ${esc(f.value)}</span>`).join("")}</div>`;
  }

  // "How it went": every bomb as a line of the words that passed it, ending with who it blew up.
  function story(history) {
    if (!history || !history.length) return "";
    const rows = history.map(b => {
      const chain = b.chain.map(([seat, word, prompt]) =>
        `<span class="w" style="--av:${AceFX.color(seat)}" title="${esc(apiRef.seatName(seat))}">${marked(word, prompt)}</span>`).join("");
      const more = b.words > b.chain.length ? `<span class="dim">+${b.words - b.chain.length} earlier</span>` : "";
      return `<li><small>Bomb ${b.n} · ${b.secs.toFixed(0)} s</small><div class="chain">${more}${chain || '<span class="dim">no words</span>'}` +
        `<span class="bang" style="--av:${AceFX.color(b.boom)}">💥 ${esc(apiRef.seatName(b.boom))}${b.out ? " out" : ""} on <mark>${esc(b.prompt.toUpperCase())}</mark></span></div></li>`;
    }).join("");
    return `<details class="kb-story"><summary>How it went, bomb by bomb (${history.length})</summary><ol>${rows}</ol></details>`;
  }

  // ---- The 3D table (optional) -------------------------------------------------------------------
  function viewToggle() {
    let t = $("viewToggle");
    if (!t) {
      t = document.createElement("button");
      t.type = "button"; t.id = "viewToggle"; t.className = "kb-view-toggle";
      t.addEventListener("click", () => {
        try { localStorage.setItem(KEY3D, want3d() ? "0" : "1"); } catch { /* private mode: just this time */ }
        if (st) render(st, apiRef);
      });
      $("arena").appendChild(t);
    }
    const on = want3d();
    t.innerHTML = on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/></svg><span>2D table</span>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12L4 7.5"/></svg><span>3D table</span>';
    t.title = on ? "Back to the flat table" : "Sit round a 3D table (needs a graphics card that does WebGL)";
    t.setAttribute("aria-pressed", on ? "true" : "false");
    t.hidden = !canGL;
  }
  function sync3d(s) {
    const on = canGL && want3d() && s.started;
    if (!on) {
      if (view) { view.unmount(); view = null; }
      $("arena").classList.remove("k3");
      return;
    }
    if (view || viewLoading) return;
    viewLoading = import("./table3d.js?v=20261224p").then(m => {
      if (!want3d() || !st || !st.started) return;
      view = m.mount({ root: $("arena"), seatEl, burn: () => burnNow });
      if (!view) { try { localStorage.setItem(KEY3D, "0"); } catch { /* ignore */ } return; }
      $("arena").classList.add("k3");
      try { if (localStorage.getItem("ace-kaboom-debug")) window.__k3 = view; } catch { /* no storage */ }
      render(st, apiRef);
    }).catch(e => { console.error(e); try { localStorage.setItem(KEY3D, "0"); } catch { /* ignore */ } viewToggle(); })
      .finally(() => { viewLoading = null; });
  }

  // ---- Main render -------------------------------------------------------------------------
  function render(s, api) {
    apiRef = api;
    const prev = st;
    st = s;
    if (!$("bomb").firstChild) { buildBomb(); buildKeys(); requestAnimationFrame(animate); }
    if (!api.socket.__kb) {
      api.socket.__kb = true;
      api.socket.on("live", m => {
        if (!m || m.t !== "type" || !st || m.bomb !== st.bomb || m.prompt !== st.prompt) return;
        typing[m.seat] = m.text;
        renderEntry(st);
        renderSeats(st);
      });
    }
    document.body.classList.toggle("kb-live", !!(s.started && !s.over));
    if (window.AceShowbook) AceShowbook.update(s, "ACE Kaboom", { noun: "game", top: "Most words in a game", sub: "bots don't count" });   // Hall of Fame button (lobby + end) and record ribbon
    viewToggle();
    sync3d(s);
    if (!s.started) {
      // Lobby: the table with whoever has a seat round it and the bomb waiting, unlit, in the middle.
      $("arena").classList.add("lobby");
      const sat = s.players.filter(p => p.role === "player");
      const box = $("seats"), who = "lobby|" + sat.map(p => p.id + ":" + p.name).join("|");
      if (box.dataset.who !== who) {
        box.dataset.who = who; box.dataset.n = "";
        box.innerHTML = "";
        sat.forEach((p, i) => {
          const d = document.createElement("div");
          d.className = "kb-seat" + (p.id === s.you ? " me" : "") + (p.online ? "" : " away");
          const { x, y } = seatXY(i, Math.max(sat.length, 2));
          d.style.left = x + "%"; d.style.top = y + "%";
          d.appendChild(AceFX.avatar(p.name, i, "lg kb-av"));
          d.insertAdjacentHTML("beforeend", '<b class="kb-name"></b>');
          d.querySelector(".kb-name").textContent = p.name + (p.id === s.you ? " (you)" : "");
          box.appendChild(d);
        });
      }
      $("bomb").classList.add("unlit");
      $("bomb").style.setProperty("--heat", "0");
      $("prompt").textContent = "ING";
      $("centerNote").hidden = true;
      $("recent").hidden = true;
      $("entry").innerHTML = "";
      $("entryWho").textContent = "";
      $("keys").hidden = true;
      $("abc").hidden = true;
      $("results").hidden = true;
      api.status("ACE Kaboom", "Pass the bomb with words before the fuse runs out.");
      api.hint("");
      $("entryWho").textContent = "How it works";
      $("entryMsg").innerHTML = "The bomb shows a few letters, like <b>ING</b>. Holding it? Type any word with those letters in it" +
        " (<b>SING</b>, <b>KINGDOM</b>) and press Enter to pass it on. Still holding it when the fuse runs out? You lose a heart.";
      return;
    }
    $("arena").classList.remove("lobby");

    // New holder or new prompt: reset the typing, restart the clocks.
    const now = performance.now();
    const fresh = !prev || prev.bomb !== s.bomb || prev.prompt !== s.prompt || prev.turn !== s.turn || prev.phase !== s.phase;
    if (fresh) {
      typing = {};
      if (s.turn === s.mySeat) { mine = ""; wrong = false; lastSent = ""; }
      heldAt = now - (s.heldFor || 0) * 1000;
    }
    if (!prev || prev.bomb !== s.bomb || prev.phase !== s.phase) {
      litAt = now - (s.litFor || 0) * 1000;
      fuseSeed = Math.random();
    }
    if (s.typing && s.turn !== s.mySeat && typing[s.turn] == null) typing[s.turn] = s.typing;

    $("prompt").textContent = s.phase === "lit" ? s.prompt.toUpperCase() : s.phase === "boom" || s.phase === "over" ? "" : "…";
    $("bomb").classList.toggle("unlit", s.phase !== "lit");
    $("bomb").className = $("bomb").className.replace(/\blv\d\b/g, "").trim() + ` lv${s.promptLevel}`;
    $("bomb").classList.toggle("gone", s.phase === "boom" || s.over);
    renderSeats(s);
    const ev = s.event;
    const isNew = ev && lastEvent !== null && ev.no !== lastEvent;
    placeBomb(s, isNew && (ev.kind === "pass" || ev.kind === "skip" || ev.kind === "lit"));
    renderEntry(s);
    renderRecent(s);
    renderResults(s);
    if (view) view.update(s);
    if (isNew) { showEvent(s, ev); if (view) view.event(ev, s); }
    if (ev) lastEvent = ev.no;
    else if (lastEvent === null) lastEvent = 0;

    const myTurn = s.phase === "lit" && s.turn === s.mySeat;
    const level = `Heat ${s.level} of 5 · Bomb ${s.bomb || 1} · ${s.count} word${s.count === 1 ? "" : "s"}` +
      (s.stuck ? " · stuck letters" : "");
    if (s.over) api.status(s.winner != null ? `${api.seatName(s.winner)} wins` : "Game over", s.result, "win");
    else if (myTurn) api.status("Your bomb!", level, "go");
    else if (s.phase === "boom") api.status("KABOOM!", level, "bad");
    else if (s.phase === "ready") api.status("Get ready…", level, "");
    else api.status(`${api.seatName(s.turn)} has the bomb`, level, "");
    api.hint("");
  }

  AceRoom.start({
    game: "kaboom",
    title: "ACE Kaboom",
    blurb: "A lit bomb goes round the call. When it lands on you, type a word with the letters on the bomb to throw it on. Nobody knows when it will blow. 2 to 10 players, bots welcome.",
    players: "2 to 10 players. The leader can add bots.",
    canSkip: true,
    options: [
      { key: "lives", label: "Hearts each", choices: [["3", "3 hearts"], ["2", "2 hearts (quick)"], ["4", "4 hearts"], ["5", "5 hearts (long game)"]] },
      { key: "fuse", label: "Fuse", choices: [["normal", "Normal fuse"], ["short", "Short fuse (frantic)"], ["long", "Long fuse (relaxed)"]] },
      { key: "start", label: "Letters", choices: [["1", "Start easy, get harder"], ["0", "Start very easy (kids, new players)"], ["2", "Start hard"], ["3", "Brutal from the start"]] },
      { key: "alphabet", label: "Alphabet bonus", choices: [["on", "Alphabet bonus on"], ["off", "Alphabet bonus off"]] },
      { key: "stick", label: "After a blast", choices: [["new", "New letters after a blast"], ["stick", "Letters stick after a blast (up to 2 blasts)"]] },
      { key: "dict", label: "Words", choices: [["english", "English words"], ["clan", "English + League champions + VALORANT agents"]] },
      { key: "bots", label: "Bots", choices: [["normal", "Normal bots"], ["easy", "Easy bots"], ["sharp", "Sharp bots"]] },
      { key: "hold", label: "Time after a pass", choices: [["auto", "Fuse's own (4 s normal, 3 short, 5 long)"], ["2", "At least 2 s after a pass"], ["3", "At least 3 s"], ["4", "At least 4 s"], ["5", "At least 5 s"], ["6", "At least 6 s"], ["8", "At least 8 s"], ["10", "At least 10 s"], ["0", "None (it can blow the moment it lands)"]] },
    ],
    myTurn: s => s.phase === "lit" && s.turn === s.mySeat,
    seatTag: (i, s) => s.started && s.lives ? (s.lives[i] > 0 ? "♥".repeat(s.lives[i]) : "out") : "",
    lobbyText: (s, text) => text,
    rules: `<ol>
      <li>A lit bomb is handed to someone round the table. It has <b>letters on it</b>, like <b>AN</b> or <b>RTH</b>.</li>
      <li>If it's yours, type a real English word with those letters <b>together, in that order</b> (ANT, MONTH, EARTHLY…) and press <b>Enter</b> (or <b>Throw</b> on a phone). The bomb flies to the next player with new letters.</li>
      <li>The fuse is <b>secret</b>. It could go after 6 seconds or after 40. Whoever is holding it when it blows <b>loses a heart</b>. Lose them all and you're out.</li>
      <li>When the bomb reaches you, you always get a few seconds before it can blow (the leader picks how long under <b>Time after a pass</b>).</li>
      <li>No word can be used twice in a game. Everyone can see what the holder is typing.</li>
      <li>A word of <b>11 or more letters</b> wins back a heart (up to what you started with).</li>
      <li><b>Alphabet bonus</b> (if the leader leaves it on): the strip under the word shows 18 common letters. Use every one of them across your words and you win back a heart too, then the strip starts again.</li>
      <li>When the bomb blows, everyone sees a few words that would have worked, and who got rid of it just in time. At the end there's a table of who played what and the whole game bomb by bomb.</li>
      <li><b>After a blast</b> (leader's choice): new letters, or the letters that blew someone up <b>stick</b> on the next bomb (up to 2 blasts in a row, and the answers stay hidden).</li>
      <li><b>Words</b> (leader's choice): plain English, or English plus every League champion and VALORANT agent name (KAISA, JINX, KAYO…). Gaming words like NERFED and RESPAWN always count.</li>
      <li>Every game goes in the <b>Hall of Fame</b> (button at the top): most wins, most words in a game and all-time feats like the longest word and the closest shave. Bots don't count.</li>
      <li>It gets hotter as you go: rarer letters, and shorter fuses after every blast. Last one standing wins.</li>
    </ol>`,
    render,
  });
})();

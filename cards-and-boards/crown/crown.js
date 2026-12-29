// ACE Crown Quest, online. The server (server/games/crown.py) rolls the die, works out where you
// can go, picks the questions and keeps the right answer to itself until you've answered. This page
// draws the round board, tumbles the die, hops counters along their path and shows the questions.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const NS = "http://www.w3.org/2000/svg";
  const LETTERS = "ABCD";
  const RING = 36, THRONE = 48;
  const COLORS = { geo: "#3e7bfa", ent: "#9b5cf6", arts: "#e5484d", sport: "#f2b632", science: "#2fc178", history: "#e8833a" };
  const GEM_PATH = "M-3.2,-1.2 L-1.7,-3 L1.7,-3 L3.2,-1.2 L0,3.2 Z";

  let cats = [], catByKey = {}, pathFrom = [0, 12, 24], kinds = [];
  let built = false, tokens = [], squares = [], tokenNames = "";
  let shown = [], latest = null, apiRef = null;
  let lastMove = null, lastRoll = null, animating = 0, queue = Promise.resolve();
  let guess = null, guessKey = "", overlayKey = "", soundKey = "", timerEnd = 0, timerLimit = 30, timerFrame = 0;
  // Dec 29: a right/wrong reveal first holds the locked-in answer for a beat (HOLD_MS) before the right one lights up.
  // held = the question whose hold is over; lastPhaseKey = the question we last drew still being answered.
  const HOLD_MS = 1000;
  let held = "", holding = "", lastAskKey = "";

  // ---- Geometry: node -> centre in board percent ---------------------------------------------
  const ang = i => (-90 + i * 10) * Math.PI / 180;
  const PATH_R = [30.5, 25, 19.5, 14];
  function xy(n) {
    if (n === THRONE) return { x: 50, y: 50 };
    if (n < RING) return { x: 50 + 41 * Math.cos(ang(n)), y: 50 + 41 * Math.sin(ang(n)) };
    const j = Math.floor((n - RING) / 4), i = (n - RING) % 4, a = ang(pathFrom[j]);
    return { x: 50 + PATH_R[i] * Math.cos(a), y: 50 + PATH_R[i] * Math.sin(a) };
  }
  const deg = (a, r) => ({ x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) });
  function sector(a0, a1, r0, r1) {
    const p = deg(a0, r1), q = deg(a1, r1), u = deg(a1, r0), v = deg(a0, r0);
    return `M${p.x},${p.y} A${r1},${r1} 0 0 1 ${q.x},${q.y} L${u.x},${u.y} A${r0},${r0} 0 0 0 ${v.x},${v.y} Z`;
  }

  // ---- The board ------------------------------------------------------------------------------
  function add(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }
  function gem(parent, x, y, s, color) {
    const g = add("g", { transform: `translate(${x} ${y}) scale(${s})`, class: "gem" }, parent);
    add("path", { d: GEM_PATH, fill: color, stroke: "rgba(255,255,255,.85)", "stroke-width": .35, "stroke-linejoin": "round" }, g);
    add("path", { d: "M-3.2,-1.2 L3.2,-1.2 M-1.7,-3 L-1,-1.2 L0,3.2 L1,-1.2 L1.7,-3", fill: "none", stroke: "rgba(255,255,255,.55)", "stroke-width": .25 }, g);
    add("path", { d: "M-1.7,-3 L-1,-1.2 L-3.2,-1.2 Z", fill: "rgba(255,255,255,.45)" }, g);
    return g;
  }
  function crownIcon(parent, x, y, s, fill) {
    const g = add("g", { transform: `translate(${x} ${y}) scale(${s})` }, parent);
    add("path", { d: "M-5,2.6 L-5.6,-3 L-2.6,-0.6 L0,-4.2 L2.6,-0.6 L5.6,-3 L5,2.6 Z", fill, stroke: "#5b3a08", "stroke-width": .35, "stroke-linejoin": "round" }, g);
    add("rect", { x: -5, y: 2.6, width: 10, height: 1.6, rx: .4, fill, stroke: "#5b3a08", "stroke-width": .35 }, g);
    for (const [cx, c] of [[-2.6, "#e5484d"], [0, "#3e7bfa"], [2.6, "#2fc178"]]) add("circle", { cx, cy: 1.2, r: .65, fill: c }, g);
    return g;
  }

  function build(s) {
    cats = s.cats; kinds = s.kinds; pathFrom = s.pathFrom || pathFrom;
    catByKey = Object.fromEntries(cats.map(c => [c.key, c]));
    const board = $("board");
    board.innerHTML = "";
    const svg = add("svg", { viewBox: "0 0 100 100", class: "cq-art", role: "img", "aria-label": "The Crown Quest board" });
    const defs = add("defs", {}, svg);
    const velvet = add("radialGradient", { id: "cqVelvet", cx: "50%", cy: "45%", r: "60%" }, defs);
    add("stop", { offset: "0", "stop-color": "#2a2152" }, velvet);
    add("stop", { offset: ".7", "stop-color": "#151033" }, velvet);
    add("stop", { offset: "1", "stop-color": "#0b0820" }, velvet);
    const gold = add("linearGradient", { id: "cqGold", x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
    add("stop", { offset: "0", "stop-color": "#fff1b8" }, gold);
    add("stop", { offset: ".45", "stop-color": "#e0b64a" }, gold);
    add("stop", { offset: "1", "stop-color": "#8a6420" }, gold);
    const shine = add("linearGradient", { id: "cqShine", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    add("stop", { offset: "0", "stop-color": "rgba(255,255,255,.35)" }, shine);
    add("stop", { offset: ".5", "stop-color": "rgba(255,255,255,0)" }, shine);
    const wild = add("linearGradient", { id: "cqWild", x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
    ["#3e7bfa", "#9b5cf6", "#e5484d", "#f2b632", "#2fc178"].forEach((c, i) => add("stop", { offset: i / 4, "stop-color": c }, wild));
    const throne = add("radialGradient", { id: "cqThrone", cx: "50%", cy: "40%", r: "60%" }, defs);
    add("stop", { offset: "0", "stop-color": "#4b3a8f" }, throne);
    add("stop", { offset: "1", "stop-color": "#1d1545" }, throne);
    add("path", { id: "cqArc", d: "M50,50 m-27,0 a27,27 0 1,1 54,0" }, defs);
    add("path", { id: "cqArc2", d: "M50,50 m-28.6,0 a28.6,28.6 0 1,0 57.2,0" }, defs);

    // Velvet disc with a gold rim and a scatter of stars.
    add("circle", { cx: 50, cy: 50, r: 49.4, fill: "url(#cqGold)" }, svg);
    add("circle", { cx: 50, cy: 50, r: 48.4, fill: "#100c26" }, svg);
    add("circle", { cx: 50, cy: 50, r: 47.6, fill: "url(#cqVelvet)" }, svg);
    for (let k = 0; k < 46; k++) {
      const a = k * 2.399, r = 6 + (k * 37 % 27);
      if (r > 11 && r < 33) add("circle", { cx: 50 + r * Math.cos(a), cy: 50 + r * Math.sin(a), r: .18 + (k % 3) * .08, fill: "rgba(255,240,200,.5)" }, svg);
    }
    add("circle", { cx: 50, cy: 50, r: 33.4, fill: "none", stroke: "rgba(224,182,74,.35)", "stroke-width": .25, "stroke-dasharray": ".6 .8" }, svg);
    const t1 = add("text", { class: "cq-arc-text" }, svg);
    const tp = add("textPath", { href: "#cqArc", startOffset: "50%", "text-anchor": "middle" }, t1);
    tp.textContent = "ACE · CROWN · QUEST";
    const t2 = add("text", { class: "cq-arc-text small" }, svg);
    const tp2 = add("textPath", { href: "#cqArc2", startOffset: "50%", "text-anchor": "middle" }, t2);
    tp2.textContent = "six gems · one throne";

    // Paths to the Throne: a gold carpet under the squares.
    pathFrom.forEach(start => {
      const a = ang(start), p = deg(a, 34), q = deg(a, 9);
      add("line", { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: "cq-carpet" }, svg);
    });

    squares = [];
    const squareG = add("g", {}, svg);
    for (let n = 0; n <= THRONE; n++) {
      const kind = kinds[n];
      const g = add("g", { class: "cq-sq k-" + kind, "data-node": n }, squareG);
      const color = COLORS[kind] || (kind === "wild" ? "url(#cqWild)" : "#e9e4f5");
      const isVault = n < RING && n % 6 === 0;
      if (n === THRONE) {
        const pts = Array.from({ length: 6 }, (_, k) => deg(Math.PI / 6 + k * Math.PI / 3, 10.2)).map(p => `${p.x},${p.y}`).join(" ");
        add("polygon", { points: pts, fill: "url(#cqGold)" }, g);
        const inner = Array.from({ length: 6 }, (_, k) => deg(Math.PI / 6 + k * Math.PI / 3, 9)).map(p => `${p.x},${p.y}`).join(" ");
        add("polygon", { points: inner, fill: "url(#cqThrone)", class: "cq-face" }, g);
        crownIcon(g, 50, 49, 1.05, "url(#cqGold)");
        const tt = add("text", { x: 50, y: 55.6, class: "cq-sq-label" }, g);
        tt.textContent = "THRONE";
      } else if (n < RING) {
        const a = ang(n), w = isVault ? 5.1 : 4.55;
        const r0 = isVault ? 34.2 : 36.6, r1 = isVault ? 47.6 : 45.4;
        add("path", { d: sector(a - w * Math.PI / 180, a + w * Math.PI / 180, r0, r1), fill: color, class: "cq-face" }, g);
        add("path", { d: sector(a - w * Math.PI / 180, a + w * Math.PI / 180, r0, r1), fill: "url(#cqShine)", class: "cq-gloss" }, g);
        const c = xy(n);
        if (isVault) {
          add("circle", { cx: c.x, cy: c.y, r: 3.9, fill: "rgba(10,8,30,.55)", stroke: "url(#cqGold)", "stroke-width": .5 }, g);
          gem(g, c.x, c.y + .1, .95, color);
        } else if (kind === "again") {
          const t = add("text", { x: c.x, y: c.y + 1.3, class: "cq-sq-icon" }, g);
          t.textContent = "↻";
        } else if (kind === "wild") {
          const t = add("text", { x: c.x, y: c.y + 1.2, class: "cq-sq-icon" }, g);
          t.textContent = "★";
        }
      } else {
        const c = xy(n);
        add("rect", { x: c.x - 2.55, y: c.y - 2.55, width: 5.1, height: 5.1, rx: 1, fill: color, class: "cq-face",
          transform: `rotate(${(-90 + pathFrom[Math.floor((n - RING) / 4)] * 10) + 45} ${c.x} ${c.y})` }, g);
        add("circle", { cx: c.x, cy: c.y, r: 1, fill: "rgba(255,255,255,.35)" }, g);
      }
      g.addEventListener("click", () => {
        if (g.classList.contains("opt") && apiRef) apiRef.send("move", { to: n });
      });
      squares[n] = g;
    }
    board.appendChild(svg);
    built = true;
  }

  // ---- The die ---------------------------------------------------------------------------------
  const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  const SHOW = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
  let spins = 0;
  (function buildDie() {
    const cube = document.createElement("div");
    cube.className = "cube";
    for (let v = 1; v <= 6; v++) {
      const f = document.createElement("div");
      f.className = "face f" + v;
      for (let k = 1; k <= 9; k++) {
        const p = document.createElement("i");
        if (PIPS[v].includes(k)) p.className = "on";
        f.appendChild(p);
      }
      cube.appendChild(f);
    }
    $("die").appendChild(cube);
  })();
  function showDie(v, spin) {
    const cube = $("die").querySelector(".cube");
    const [x, y] = SHOW[v] || [0, 0];
    if (spin) spins += 1;
    cube.style.transform = `rotateX(${x + spins * 360}deg) rotateY(${y + spins * 720}deg)`;
    cube.classList.toggle("rolling", !!spin);
    $("die").setAttribute("aria-label", v ? `The die shows ${v}` : "");
  }

  // ---- Counters --------------------------------------------------------------------------------
  function layout(pos) {
    pos.forEach((n, i) => {
      const t = tokens[i];
      if (!t) return;
      const same = pos.map((m, j) => [m, j]).filter(([m]) => m === n);
      const k = same.findIndex(([, j]) => j === i), c = xy(n);
      let dx = 0, dy = 0;
      if (same.length > 1) {
        const r = n === THRONE ? 4.6 : 2.2, a = (k / same.length) * Math.PI * 2 - Math.PI / 2;
        dx = r * Math.cos(a); dy = r * Math.sin(a);
      }
      t.style.left = (c.x + dx) + "%";
      t.style.top = (c.y + dy) + "%";
    });
  }
  function paintTokens(s) {
    tokens.forEach((t, i) => {
      const box = t.querySelector(".tk-gems");
      box.innerHTML = (s.gems && s.gems[i] || []).map(k => `<i style="--c:${COLORS[k]}"></i>`).join("");
      t.classList.toggle("mine", i === s.mySeat);
      t.classList.toggle("turn", !!apiRef?.inGame && i === s.turn);
      t.title = s.seats[i]?.name || "";
    });
  }

  async function animateMove(m) {
    const tok = tokens[m.seat];
    if (m.jump) {                                       // knocked off the Throne
      await sleep(400);
      if (tok) tok.classList.add("flung");
      shown[m.seat] = m.path[0];
      layout(shown);
      AceFX.sound("slide");
      await sleep(800);
      if (tok) tok.classList.remove("flung");
      return;
    }
    await sleep(700);                                    // let the die settle
    if (tok) tok.classList.add("moving");
    for (const n of m.path) {
      shown[m.seat] = n;
      layout(shown);
      if (tok) AceFX.pulse(tok, "hop");
      AceFX.sound("hop");
      const sq = squares[n];
      if (sq) AceFX.pulse(sq, "stepped");
      await sleep(190);
    }
    if (tok) tok.classList.remove("moving");
    await sleep(250);
  }
  function queueAnim(fn) {
    animating++;
    queue = queue.then(fn).catch(() => {}).then(() => {
      animating--;
      if (!animating && latest) { shown = (latest.pos || []).slice(); layout(shown); drawOverlay(latest, apiRef); drawOptions(latest, apiRef); }
    });
  }

  // ---- Highlighted squares you can move to ---------------------------------------------------
  function drawOptions(s, api) {
    const myMove = api.inGame && s.phase === "move" && s.turn === s.mySeat && !animating;
    const opts = new Set(s.phase === "move" && !animating ? s.moves || [] : []);
    squares.forEach((g, n) => {
      g.classList.toggle("opt", opts.has(n));
      g.classList.toggle("mine", myMove && opts.has(n));
    });
  }

  // ---- The question card and the category picker ---------------------------------------------
  function stopTimer() { cancelAnimationFrame(timerFrame); timerFrame = 0; }
  function runTimer() {
    stopTimer();
    const step = () => {
      const bar = $("cqTimer"), num = $("cqClock");
      if (!bar) return;
      const left = Math.max(0, (timerEnd - performance.now()) / 1000);
      bar.style.width = (100 * left / timerLimit) + "%";
      bar.classList.toggle("low", left < 6);
      if (num) num.textContent = Math.ceil(left);
      if (left > 0) timerFrame = requestAnimationFrame(step);
    };
    step();
  }

  function drawOverlay(s, api) {
    const box = $("overlay");
    const q = s.question;
    const inGame = api.inGame;
    const myTurn = inGame && s.turn === s.mySeat;
    if (!inGame || animating || !(s.phase === "question" || s.phase === "reveal" || s.phase === "pick" || s.phase === "rivalpick")) {
      box.hidden = true;
      box.innerHTML = "";
      overlayKey = "";
      stopTimer();
      return;
    }
    const who = api.seatName(s.turn);
    if (s.phase === "pick") {
      const key = "pick" + s.turn + s.rolls;
      if (overlayKey === key) return;
      overlayKey = key;
      stopTimer();
      box.hidden = false;
      box.className = "cq-overlay";
      const onThrone = s.pos[s.turn] === THRONE;
      box.innerHTML = `<div class="cq-card pick">
          <p class="cq-kicker">${onThrone ? "On the Throne" : "Wild square"}</p>
          <h2 class="cq-q">${myTurn ? "Pick a category" : api.esc(who) + " is picking a category"}</h2>
          <div class="cq-cats">${cats.map(c => `<button type="button" class="cq-cat" data-cat="${c.key}" style="--c:${COLORS[c.key]}"${myTurn ? "" : " disabled"}>
            <svg viewBox="-4 -4 8 8" aria-hidden="true"><path d="${GEM_PATH}" fill="${COLORS[c.key]}" stroke="#fff" stroke-width=".35"/></svg>
            <span>${api.esc(c.name)}</span></button>`).join("")}</div>
          <p class="cq-note">No gem from this one, but a right answer still means you roll again.</p>
        </div>`;
      box.querySelectorAll(".cq-cat").forEach(b => b.addEventListener("click", () => api.send("pick", { cat: b.dataset.cat })));
      return;
    }
    if (s.phase === "rivalpick") {
      // Dec 29 ("table picks" option): the next player chooses the Crown question's category. They see how the
      // crowned player has done in each category this game, so they can pick the one that hurts most.
      const picker = s.picker, mine = s.mySeat != null && picker === s.mySeat;
      const key = "rival" + s.turn + s.rolls + "|" + mine;
      if (overlayKey === key) return;
      overlayKey = key;
      box.hidden = false;
      box.className = "cq-overlay final";
      const rec = (s.record || [])[s.turn] || {};
      box.innerHTML = `<div class="cq-card pick fresh" style="--c:#e0b64a">
          <div class="cq-card-head"><span><b>The Crown question</b><small>${api.esc(who)} has every gem</small></span><span id="cqClock" class="cq-clock"></span></div>
          <div class="cq-timer"><i id="cqTimer"></i></div>
          <h2 class="cq-q">${mine ? `Pick ${api.esc(who)}'s Crown question` : `${api.esc(api.seatName(picker))} is picking ${api.esc(who)}'s Crown question`}</h2>
          <div class="cq-cats">${cats.map(c => {
            const [r, w] = rec[c.key] || [0, 0];
            return `<button type="button" class="cq-cat" data-cat="${c.key}" style="--c:${COLORS[c.key]}"${mine ? "" : " disabled"}>
              <svg viewBox="-4 -4 8 8" aria-hidden="true"><path d="${GEM_PATH}" fill="${COLORS[c.key]}" stroke="#fff" stroke-width=".35"/></svg>
              <span>${api.esc(c.name)}<small class="cq-cat-rec">${r + w ? `${r} of ${r + w} right` : "not asked yet"}</small></span></button>`;
          }).join("")}</div>
          <p class="cq-note">${mine ? "Their record this game is under each one. If the clock runs out, they get their weakest." : "Right answer and they win the game."}</p>
        </div>`;
      box.querySelectorAll(".cq-cat").forEach(b => b.addEventListener("click", () => api.send("rivalpick", { cat: b.dataset.cat })));
      timerLimit = 20;
      timerEnd = performance.now() + Math.min(20, s.remaining ?? 20) * 1000;
      runTimer();
      AceFX.sound("flip");
      if (window.AceTableVoice) AceTableVoice.say(mine ? "rival-pick-you" : "rival-pick", { now: true });
      return;
    }
    if (!q) { box.hidden = true; return; }
    const cat = catByKey[q.cat] || { name: q.cat, gem: "" };
    const qKey = q.q + "|" + s.rolls + "|" + s.turn;
    if (guessKey !== qKey) { guessKey = qKey; guess = null; }
    if (guess == null && s.myGuess != null && s.mySeat != null && !myTurn) guess = s.myGuess;   // after a reload
    // The suspense beat: when the answer has just been locked in, show it locked for HOLD_MS before the reveal.
    if (s.phase === "question") lastAskKey = qKey;
    let reveal = s.phase === "reveal";
    if (reveal && held !== qKey && lastAskKey === qKey) {
      if (holding !== qKey) {
        holding = qKey;
        setTimeout(() => {                              // keep the card (no flip-in again), just redraw it revealed
          held = qKey; holding = ""; overlayKey = qKey + "|held";
          if (latest && apiRef) drawOverlay(latest, apiRef);
        }, HOLD_MS);
      }
      reveal = false;                                   // drawn as "locked in" until the hold ends
    }
    const locked = s.phase === "reveal" && !reveal;
    const key = qKey + (reveal ? "|r" + s.answer : locked ? "|l" : "") + "|" + guess + "|" + (s.guessed || []).join(",");
    if (overlayKey === key) return;
    const fresh = !overlayKey.startsWith(qKey);
    overlayKey = key;
    box.hidden = false;
    box.className = "cq-overlay" + (q.final ? " final" : "");
    const kicker = q.final ? "The Crown question: get it right to win" : q.vault ? `${cat.gem} vault: answer right to win the gem`
      : q.gem ? `Answer right to win the ${cat.gem} gem` : "Answer right to roll again";
    const picked = reveal ? s.answer : null;
    let note = "";
    if (reveal) {
      const o = s.outcome;
      note = o === "crown" ? `<p class="cq-note win">👑 ${api.esc(who)} wins the Crown!</p>`
        : o === "gem" ? `<p class="cq-note good">Right! ${api.esc(who)} wins the ${api.esc(cat.gem)} gem and rolls again.</p>`
        : o === "right" ? `<p class="cq-note good">Right! ${api.esc(who)} rolls again.</p>`
        : o === "timeout" ? `<p class="cq-note bad">Out of time.${q.final ? " Knocked off the Throne!" : ""}</p>`
        : `<p class="cq-note bad">Wrong.${q.final ? " Knocked off the Throne!" : ""}</p>`;
      if (!myTurn && guess != null) note += `<p class="cq-note small">${guess === q.right ? (s.mySeat != null ? "You got it too: +1 play-along point." : "You got it too!") : "Your guess was wrong."}</p>`;
      const also = Object.entries(s.guesses || {}).filter(([g, c]) => c === q.right && +g !== s.mySeat).map(([g]) => api.seatName(+g));
      if (also.length) note += `<p class="cq-note small">Also right: ${also.map(api.esc).join(", ")}</p>`;
      // Dec 29: how ACE has done on this question over every game, and a streak worth shouting about
      if (q.rate != null) note += `<p class="cq-note small cq-rate">${Math.round(q.rate * 100)}% of ACE get this one right${q.rate < .35 ? ". A tough one!" : ""}</p>`;
      const streak = (s.streak || [])[s.turn] || 0;
      if (streak >= 3 && (o === "right" || o === "gem")) note += `<p class="cq-note small cq-streak">🔥 ${api.esc(who)}: ${streak} right in a row</p>`;
    } else if (locked) {
      note = `<p class="cq-note">${s.answer == null ? "Time's up…" : "Locked in…"}</p>`;
    } else {
      note = myTurn ? `<p class="cq-note">${q.final ? "Get this right to win the game." : "Your question. Right answer, roll again."}</p>`
        : `<p class="cq-note">${api.esc(who)} is answering. ${s.mySeat != null ? (guess == null ? "Lock in a guess to play along: right guesses score play-along points." : "Guess locked in.") : "Tap an answer to guess along."}</p>`;
    }
    box.innerHTML = `<div class="cq-card${fresh ? " fresh" : ""}" style="--c:${q.final ? "#e0b64a" : COLORS[q.cat]}">
        <div class="cq-card-head">
          <svg class="cq-head-gem" viewBox="-4 -4 8 8" aria-hidden="true"><path d="${GEM_PATH}" fill="currentColor" stroke="#fff" stroke-width=".35"/></svg>
          <span><b>${api.esc(cat.name)}${q.hard ? ' <i class="cq-hard">Hard</i>' : ""}</b><small>${api.esc(kicker)}</small></span>
          <span id="cqClock" class="cq-clock"></span>
        </div>
        <div class="cq-timer"><i id="cqTimer"></i></div>
        <h2 class="cq-q">${api.esc(q.q)}</h2>
        <div class="cq-answers">${q.answers.map((a, i) => {
          let cls = "cq-ans";
          if (reveal) cls += i === q.right ? " right" : i === picked ? " wrong" : " dim";
          else if (locked) cls += i === s.answer ? " locking" : " dim";
          if (!myTurn && guess === i) cls += " guess";
          return `<button type="button" class="${cls}" data-i="${i}"${reveal || locked ? " disabled" : ""}><b>${LETTERS[i]}</b><span>${api.esc(a)}</span></button>`;
        }).join("")}</div>
        ${note}
        ${!reveal && !locked ? lockedInRow(s, api) : ""}
      </div>`;
    box.querySelectorAll(".cq-ans").forEach(b => b.addEventListener("click", () => {
      const i = +b.dataset.i;
      if (myTurn) { api.send("answer", { choice: i }); b.classList.add("locking"); box.querySelectorAll(".cq-ans").forEach(x => { x.disabled = true; }); }
      else if (guess == null && s.mySeat != null) { guess = i; api.send("guess", { choice: i }); drawOverlay(latest, api); }
      else if (s.mySeat == null) { guess = i; drawOverlay(latest, api); }
    }));
    if (locked) {
      stopTimer();
      AceFX.sound("tick");
    } else if (!reveal) {
      timerLimit = s.limit || 30;
      timerEnd = performance.now() + Math.min(timerLimit, s.remaining ?? timerLimit) * 1000;
      runTimer();
      if (fresh) {
        AceFX.sound("flip");
        // Dec 27: the host names the category (or announces the Crown question) as the card turns over
        if (window.AceTableVoice) AceTableVoice.say(q.final ? "crown-question" : q.vault ? "vault-" + q.cat : "cat-" + q.cat, { now: true });
      }
    } else {
      stopTimer();
      const bar = $("cqTimer");
      if (bar) bar.style.width = "0%";
      if (soundKey !== qKey) {
        soundKey = qKey;
        AceFX.sound(s.outcome === "crown" || s.outcome === "gem" ? "win" : s.outcome === "right" ? "chime" : "buzz");
        if (window.AceTableVoice) AceTableVoice.say(s.outcome === "crown" ? "crown-won" : s.outcome === "gem" ? "gem-won"
          : s.outcome === "right" ? "right" : s.outcome === "timeout" ? "timeout" : q.final ? "throne-lost" : "wrong");
      }
    }
  }

  // Dec 29: who has locked in a play-along guess so far (everyone can see the table filling up, not what they picked)
  function lockedInRow(s, api) {
    const others = s.seats.map((x, i) => i).filter(i => i !== s.turn);
    if (!others.length) return "";
    const done = new Set(s.guessed || []);
    return `<div class="cq-lockins" aria-label="Play-along guesses locked in">${others.map(i =>
      `<span class="cq-lockin${done.has(i) ? " in" : ""}" style="--av:${AceFX.color(i)}" title="${api.esc(api.seatName(i))}${done.has(i) ? " has locked in a guess" : ""}">${api.esc((api.seatName(i).trim()[0] || "?").toUpperCase())}</span>`).join("")}
      <small>${done.size} of ${others.length} guessed along</small></div>`;
  }

  // ---- Keyboard: 1-4 / A-D answer, 1-6 picks a category, Space or R rolls (Dec 29) -------------------------
  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || !apiRef || !latest) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;     // typing in chat
    const box = $("overlay"), k = e.key.toLowerCase();
    if (!box.hidden) {
      const cats = box.querySelectorAll(".cq-cat:not([disabled])");
      const answers = box.querySelectorAll(".cq-ans:not([disabled])");
      let i = /^[1-6]$/.test(k) ? +k - 1 : "abcd".indexOf(k);
      if (cats.length && /^[1-6]$/.test(k) && cats[i]) { e.preventDefault(); cats[i].click(); return; }
      if (answers.length && i >= 0 && i < 4 && answers[i]) { e.preventDefault(); answers[i].click(); return; }
    }
    if ((k === " " || k === "r") && !$("rollBtn").disabled && !$("rollBtn").hidden) { e.preventDefault(); $("rollBtn").click(); }
  });

  // ---- After the game: awards ----------------------------------------------------------------------
  function drawAwards(s, api) {
    const box = $("cqAwards");
    const list = s.over && s.awards ? s.awards : [];
    box.hidden = !list.length;
    if (!list.length) return;
    box.innerHTML = `<h3>Awards</h3><ul>${list.map(a => `<li><b>${api.esc(a.title)}</b><span>${a.who.map(i => api.esc(api.seatName(i))).join(" & ")}</span><small>${api.esc(a.what)}</small></li>`).join("")}</ul>`;
  }

  // ---- ACE brains: everyone's all-time Crown Quest record (lobby and after a game) --------------------------
  function drawBrains(s, api) {
    const box = $("cqBrains");
    const r = s.records;
    const show = !api.inGame && r && (r.top.length || r.me);
    box.hidden = !show;
    if (!show) return;
    const kings = cats.filter(c => r.kings && r.kings[c.key]).map(c => {
      const k = r.kings[c.key];
      return `<li style="--c:${COLORS[c.key]}" title="${api.esc(c.name)}: ${k.pct}% of ${k.n} answers"><svg viewBox="-4 -4 8 8" aria-hidden="true"><path d="${GEM_PATH}"/></svg><span>${api.esc(k.name)}</span><small>${k.pct}%</small></li>`;
    }).join("");
    box.innerHTML = `<h3>ACE brains</h3>
      <ol class="cq-brains-top">${r.top.map((x, i) => `<li><i>${i + 1}</i><b>${api.esc(x.name)}</b><em>${x.wins} ${x.wins === 1 ? "crown" : "crowns"}</em><small>${x.pct == null ? "–" : x.pct + "%"}</small></li>`).join("")}</ol>
      ${kings ? `<p class="cq-brains-h">Category kings</p><ul class="cq-kings">${kings}</ul>` : ""}
      ${r.me ? `<p class="cq-brains-me">You: #${r.me.rank} · ${r.me.games} game${r.me.games === 1 ? "" : "s"} · ${r.me.wins} crown${r.me.wins === 1 ? "" : "s"}${r.me.pct == null ? "" : ` · ${r.me.pct}% right`}${r.me.streak ? ` · best streak ${r.me.streak}` : ""}</p>` : ""}`;
  }

  // ---- Players' crowns -------------------------------------------------------------------------
  function drawCrowns(s, api) {
    const list = $("crowns");
    list.innerHTML = "";
    s.seats.forEach((x, i) => {
      const li = document.createElement("li");
      const turn = api.inGame && i === s.turn;
      li.className = (turn ? "turn " : "") + (i === s.mySeat ? "me" : "");
      li.style.setProperty("--av", AceFX.color(i));
      li.appendChild(AceFX.avatar(x.name, i, turn ? "turn" : ""));
      const b = document.createElement("b");
      b.textContent = x.name + (i === s.mySeat ? " (you)" : "");
      const have = s.started && s.gems ? s.gems[i] : [];
      const em = document.createElement("em");
      em.textContent = s.started ? `${have.length}/${s.need}` : "";
      if (s.started && s.along && s.alongN && s.alongN[i]) {
        const al = document.createElement("small");
        al.className = "along";
        al.textContent = `★${s.along[i]}`;
        al.title = `Play-along: ${s.along[i]} of ${s.alongN[i]} right on other people's questions`;
        b.appendChild(al);
      }
      const row = document.createElement("span");
      row.className = "sockets";
      row.innerHTML = cats.map(c => `<svg viewBox="-4 -4 8 8" class="${have.includes(c.key) ? "on" : ""}" style="--c:${COLORS[c.key]}" aria-label="${c.gem}${have.includes(c.key) ? "" : " (not yet)"}"><path d="${GEM_PATH}"/></svg>`).join("");
      li.append(b, em, row);
      list.appendChild(li);
    });
  }

  // ---- After the game: who knows what --------------------------------------------------------------
  function drawSummary(s, api) {
    const box = $("cqSummary");
    const show = s.started && s.over && s.record;
    box.hidden = !show;
    if (!show) return;
    const pct = (r, n) => n ? Math.round(r / n * 100) + "%" : "–";
    box.innerHTML = `<h3>Who knows what</h3><table><thead><tr><th></th>${cats.map(c => `<th title="${api.esc(c.name)}"><svg viewBox="-4 -4 8 8" style="--c:${COLORS[c.key]}"><path d="${GEM_PATH}"/></svg></th>`).join("")}<th>All</th><th title="Right guesses on other people's questions">★</th></tr></thead><tbody></tbody></table>`;
    const tb = box.querySelector("tbody");
    s.seats.forEach((x, i) => {
      const rec = s.record[i];
      const tr = document.createElement("tr");
      if (i === s.winner) tr.className = "won";
      const th = document.createElement("th");
      th.textContent = x.name;
      tr.appendChild(th);
      let R = 0, N = 0;
      cats.forEach(c => {
        const [r, w] = rec[c.key] || [0, 0];
        R += r; N += r + w;
        const td = document.createElement("td");
        td.textContent = r + w ? `${r}/${r + w}` : "–";
        if (r + w && r === r + w) td.className = "perfect";
        tr.appendChild(td);
      });
      const all = document.createElement("td");
      all.textContent = pct(R, N);
      const al = document.createElement("td");
      al.textContent = s.alongN && s.alongN[i] ? `${s.along[i]}/${s.alongN[i]}` : "–";
      tr.append(all, al);
      tb.appendChild(tr);
    });
  }

  // ---- Main render -----------------------------------------------------------------------------
  function render(s, api) {
    apiRef = api;
    latest = s;
    if (!built && s.kinds) build(s);
    const board = $("board");
    const n = s.seats.length;
    const names = s.seats.map(x => x.name).join("|");       // a seat handed to someone else gets their letter
    if (tokens.length !== n || !s.started || names !== tokenNames) {
      tokenNames = names;
      tokens.forEach(t => t.remove());
      tokens = s.seats.map((x, i) => {
        const t = document.createElement("div");
        t.className = "cq-token";
        t.style.setProperty("--av", AceFX.color(i));
        t.innerHTML = `<span class="tk-face"></span><span class="tk-gems"></span>`;
        const num = x.name.match(/(\d+)\s*$/);              // "Bot 1", "Bot 2": B1, B2, not three Bs
        t.querySelector(".tk-face").textContent = (x.name.trim()[0] || "?").toUpperCase() + (num ? num[1] : "");
        board.appendChild(t);
        return t;
      });
      shown = s.started ? (s.pos || []).slice() : s.seats.map(() => THRONE);
      layout(shown);
    }
    paintTokens(s);

    // Rolls and moves animate in order; new state that arrives meanwhile waits.
    if (s.started && s.rolls !== lastRoll && lastRoll !== null && s.die) {
      queueAnim(async () => { showDie(s.die, true); AceFX.sound("roll"); await sleep(200); });
    }
    if (s.move && lastMove !== null && s.move.n !== lastMove) {
      const m = s.move;
      queueAnim(() => animateMove(m));
    } else if (!animating) {
      shown = (s.pos || shown).slice();
      layout(shown);
      if (lastRoll === null && s.die) showDie(s.die, false);
    }
    lastRoll = s.started ? s.rolls : null;
    lastMove = s.move ? s.move.n : 0;
    if (!s.started) { lastRoll = 0; }

    drawOptions(s, api);
    drawOverlay(s, api);
    drawCrowns(s, api);
    drawSummary(s, api);
    drawAwards(s, api);
    drawBrains(s, api);

    const myTurn = api.inGame && s.mySeat === s.turn;
    const canRoll = myTurn && s.phase === "roll";
    if (window.AceTableVoice) {                       // Dec 27: host lines for the start, your roll and the end
      AceTableVoice.cue("started", s.started ? "on" : "off", s.started ? "game-start" : null);
      AceTableVoice.cue("myroll", canRoll ? "me:" + s.rolls : "-", canRoll ? "your-roll" : null);
      AceTableVoice.cue("pick", s.phase === "pick" && myTurn ? "p:" + s.rolls : "-", s.phase === "pick" && myTurn ? "pick-category" : null);
    }
    $("rollBtn").hidden = !api.inGame;
    $("rollBtn").disabled = !canRoll;
    $("tray").disabled = !canRoll;
    const who = api.seatName(s.turn);
    $("rollBtn").textContent = canRoll ? "Roll the die" : !api.inGame ? "" : myTurn ? (s.phase === "move" ? "Pick a glowing square" : "Your turn") : `${who}'s turn`;
    const note = $("dockNote");
    note.textContent = !api.inGame ? "" : s.phase === "move" ? (myTurn ? `You rolled a ${s.die}. Tap a glowing square to move there.` : `${who} rolled a ${s.die} and is choosing where to go.`)
      : s.phase === "roll" ? (myTurn ? (s.gems[s.mySeat].length >= s.need ? "You have every gem. Head for the Throne!"
          : s.fastGems ? "Answer right on any colour you still need to win its gem." : "Land on a vault and answer right to win its gem.") : `Waiting for ${who} to roll.`)
      : s.phase === "rivalpick" ? `${api.seatName(s.picker)} picks ${who}'s Crown question.`
      : "";
    const tag = $("turnTag");
    tag.className = "cq-turn" + (myTurn ? " mine" : "");
    tag.replaceChildren();
    if (api.inGame) {
      tag.appendChild(AceFX.avatar(who, s.turn, "lg"));
      tag.append(myTurn ? "Your turn!" : `${who}'s turn`);
    } else if (s.over && s.winner != null) {
      tag.append(`👑 ${api.seatName(s.winner)} wins`);
    }

    if (!s.started) {
      api.status("ACE Crown Quest", "Everyone starts on the Throne. Win the gems, then come back and claim it.");
      api.hint("");
    } else if (s.over) {
      api.status(s.winner != null ? `${api.seatName(s.winner)} wins` : "Game over", s.result, "win");
      api.hint("");
    } else {
      const sub = s.phase === "question" || s.phase === "reveal" ? (s.question && s.question.final ? "The Crown question!" : "Answering a question")
        : s.phase === "pick" ? "Picking a category" : s.phase === "rivalpick" ? "The table picks the Crown question"
        : s.phase === "move" ? `Rolled a ${s.die}` : "Rolling";
      api.status(myTurn ? "Your turn" : `${who}'s turn`, sub, myTurn ? "go" : "");
      api.hint("");
    }
  }

  $("rollBtn").addEventListener("click", () => apiRef && apiRef.send("roll"));
  $("tray").addEventListener("click", () => apiRef && apiRef.send("roll"));

  AceRoom.start({
    game: "crown",
    title: "ACE Crown Quest",
    blurb: "Roll, move and answer trivia to win a gem from each of six categories, then race back to the Throne and claim the Crown. 2 to 6 players, bots welcome.",
    players: "2 to 6 players. The leader can add bots.",
    canSkip: true,
    options: [
      { key: "gems", label: "To win", choices: [["6", "All 6 gems"], ["4", "Any 4 gems (quicker)"], ["3", "Any 3 gems (quick game)"]] },
      { key: "time", label: "Answer time", choices: [["30", "30 seconds to answer"], ["20", "20 seconds"], ["45", "45 seconds"], ["60", "60 seconds"]] },
      { key: "gemrule", label: "Gems", choices: [["vault", "Only from the vaults (classic)"], ["any", "Any right answer on a colour (fast)"]] },
      { key: "crown", label: "Crown question", choices: [["weakest", "From your weakest category"], ["table", "The next player picks the category"]] },
      { key: "bots", label: "Bots", choices: [["normal", "About 6 in 10 right"], ["easy", "Easy"], ["sharp", "Sharp"]] },
      { key: "away", label: "Someone away", choices: [["120", "The house plays their go after 2 min"], ["60", "After 1 minute"], ["300", "After 5 minutes"], ["off", "Always wait for everyone"]] },
    ],
    myTurn: s => (s.turn === s.mySeat && (s.phase === "roll" || s.phase === "move" || s.phase === "pick" || s.phase === "question"))
      || (s.phase === "rivalpick" && s.picker === s.mySeat),
    seatTag: (i, s) => s.started && s.gems ? `${s.gems[i].length}/${s.need} gems` : "",
    rules: `<ol>
      <li>Everyone starts on the <b>Throne</b> in the middle. On your turn, roll the die, then tap one of the glowing squares that many steps away (you can't double back during a move).</li>
      <li>Answer a question from the colour you land on: <b style="color:#3e7bfa">Geography</b>, <b style="color:#9b5cf6">Entertainment</b>, <b style="color:#e5484d">Arts &amp; Literature</b>, <b style="color:#f2b632">Sport &amp; Leisure</b>, <b style="color:#2fc178">Science &amp; Nature</b> or <b style="color:#e8833a">History</b>. Right: roll again. Wrong: next player.</li>
      <li>The six big squares are <b>gem vaults</b>. Answer right on one and you win its gem.</li>
      <li><b>↻</b> squares roll again straight away. <b>★</b> Wild squares (and the Throne before you're ready) let you pick the category.</li>
      <li>Got every gem? Get back to the Throne (any roll that reaches it will do) and answer the <b>Crown question</b>, from your weakest category. Right and you win. Wrong and you're knocked off to a random vault.</li>
      <li>Everyone else can lock in a guess to <b>play along</b>: each right guess is a ★ on the scoreboard (it doesn't move anyone). The leader can pick a quicker game (3 or 4 gems) and the answer time.</li>
      <li>Questions you've had in earlier games are kept back until the rest of that category has been asked, so repeats are rare.</li>
      <li><b>Fast gems</b> (an option): a right answer on any square of a colour you still need wins that gem, not just on the vaults. It cuts a game to about a quarter of the time. Categories you pick yourself on ★ squares still don't win gems.</li>
      <li><b>The next player picks</b> (an option): when someone reaches the Throne with every gem, the player after them chooses the Crown question's category, seeing how they've done in each one.</li>
      <li>After each answer you see how often ACE gets that question right, over every game. The <b>ACE brains</b> board keeps everyone's all-time crowns, accuracy and the king of each category.</li>
      <li>Keys: <b>1-4</b> or <b>A-D</b> to answer, <b>1-6</b> to pick a category, <b>Space</b> or <b>R</b> to roll.</li>
    </ol>`,
    render,
  });
})();

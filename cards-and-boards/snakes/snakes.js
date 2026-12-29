// Snakes & Ladders, online. The server (server/games/snakes.py) rolls the die and moves the
// counters; this page draws the board, spins the die and hops each counter square by square.
// Dec 29: live chance to win per player (odds.js plays the rest of the game out thousands of times), "about N
// turns left" on the pick buttons, the squares in reach lit on your turn, hover a ladder/snake end to see where it
// goes, Space/Enter to roll and 1/2 to pick, swap places + three 6s animations, and the end-of-game story chart.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const COLOR_NAMES = ["Red", "Blue", "Green", "Orange", "Purple", "Pink"];
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Square n (1-100) -> centre in board percent. Row 1 runs left to right along the bottom.
  function xy(n) {
    if (n <= 0) return { x: 5, y: 94 };       // not on the board yet: wait on the START square
    const row = Math.floor((n - 1) / 10), col = (n - 1) % 10;
    const c = row % 2 ? 9 - col : col;
    return { x: c * 10 + 5, y: 100 - (row * 10 + 5) };
  }

  let built = "", tokens = [], lastRoll = null, shown = [];
  let queue = Promise.resolve(), pending = 0, latest = [];

  // ---- The board ----------------------------------------------------------------------------
  function build(s) {
    const board = $("board");
    board.innerHTML = "";
    tokens = [];
    const sq = document.createElement("div");
    sq.className = "squares";
    for (let r = 9; r >= 0; r--) {
      for (let c = 0; c < 10; c++) {
        const n = r * 10 + (r % 2 ? 9 - c : c) + 1;
        const d = document.createElement("div");
        d.className = "sq" + (n === 100 ? " end" : n === 1 ? " start" : (n % 7 === 0 ? " c" + (n % 4 + 1) : ""));
        d.textContent = n;
        d.dataset.n = n;
        // A ladder foot / snake head says where it goes, and hovering it lights the other end.
        if (s.ladders[n] != null) { d.dataset.goes = s.ladders[n]; d.title = `Ladder: up to ${s.ladders[n]}`; d.classList.add("foot"); }
        else if (s.snakes[n] != null) { d.dataset.goes = s.snakes[n]; d.title = `Snake: down to ${s.snakes[n]}`; d.classList.add("head"); }
        sq.appendChild(d);
      }
    }
    board.appendChild(sq);
    sq.addEventListener("mouseover", e => {
      const d = e.target.closest(".sq");
      document.querySelectorAll(".sq.other-end").forEach(x => x.classList.remove("other-end"));
      if (d && d.dataset.goes) document.querySelector(`.sq[data-n="${d.dataset.goes}"]`)?.classList.add("other-end");
    });
    sq.addEventListener("mouseleave", () => document.querySelectorAll(".sq.other-end").forEach(x => x.classList.remove("other-end")));
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("class", "art");
    svg.setAttribute("aria-hidden", "true");
    const add = (tag, attrs, parent = svg) => {
      const e = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      parent.appendChild(e);
      return e;
    };
    const defs = add("defs", {});
    const wood = add("linearGradient", { id: "wood", x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
    add("stop", { offset: "0", "stop-color": "#c98a4b" }, wood);
    add("stop", { offset: ".5", "stop-color": "#9a5f2a" }, wood);
    add("stop", { offset: "1", "stop-color": "#7a4518" }, wood);

    // Ladders: a shadow, two wooden rails and rungs.
    for (const [a, b] of Object.entries(s.ladders)) {
      const p = xy(+a), q = xy(b);
      const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy);
      const nx = -dy / len * 2, ny = dx / len * 2;
      const g = add("g", { class: "ladder" });
      for (const sgn of [1, -1]) {
        add("line", { x1: p.x + nx * sgn + .6, y1: p.y + ny * sgn + .8, x2: q.x + nx * sgn + .6, y2: q.y + ny * sgn + .8, class: "shadow" }, g);
      }
      for (let t = 0.07; t < 0.97; t += 3 / len) {
        const x = p.x + dx * t, y = p.y + dy * t;
        add("line", { x1: x + nx, y1: y + ny, x2: x - nx, y2: y - ny, class: "rung" }, g);
      }
      for (const sgn of [1, -1]) {
        add("line", { x1: p.x + nx * sgn, y1: p.y + ny * sgn, x2: q.x + nx * sgn, y2: q.y + ny * sgn, class: "rail" }, g);
        add("line", { x1: p.x + nx * sgn, y1: p.y + ny * sgn, x2: q.x + nx * sgn, y2: q.y + ny * sgn, class: "rail-hi" }, g);
      }
    }
    // Snakes: a fat, wiggly, tapering body with stripes, then a head with eyes and a tongue.
    const hues = [["#3fa34d", "#1f6f2c"], ["#e8590c", "#a83c00"], ["#7950f2", "#4c2bb0"], ["#d6336c", "#931e48"],
      ["#1098ad", "#0b6575"], ["#f59f00", "#b07000"], ["#74b816", "#4b7a0b"], ["#ae3ec9", "#76248c"]];
    Object.entries(s.snakes).forEach(([a, b], i) => {
      const h = xy(+a), t = xy(b);
      const dx = t.x - h.x, dy = t.y - h.y, len = Math.hypot(dx, dy);
      const nx = -dy / len, ny = dx / len, w = Math.min(7, len / 4);
      const [light, dark] = hues[i % hues.length];
      const pts = [];
      for (let k = 0; k <= 40; k++) {
        const u = k / 40, wig = Math.sin(u * Math.PI * 3) * w * (1 - u * .4);
        pts.push({ x: h.x + dx * u + nx * wig, y: h.y + dy * u + ny * wig, u });
      }
      const g = add("g", { class: "snake" });
      // Body as short segments that get thinner towards the tail.
      for (const [cls, extra] of [["snake-shadow", 1.1], ["snake-edge", 0.7], ["", 0]]) {
        for (let k = 0; k < pts.length - 1; k++) {
          const p0 = pts[k], p1 = pts[k + 1];
          add("line", {
            x1: p0.x + (cls === "snake-shadow" ? .5 : 0), y1: p0.y + (cls === "snake-shadow" ? .7 : 0), x2: p1.x + (cls === "snake-shadow" ? .5 : 0), y2: p1.y + (cls === "snake-shadow" ? .7 : 0),
            stroke: cls === "snake-edge" ? dark : cls ? "rgba(0,0,0,.28)" : (k % 4 < 2 ? light : dark),
            "stroke-width": (3.1 - p0.u * 2.2) + extra, "stroke-linecap": "round",
          }, g);
        }
      }
      // Belly shine down the middle.
      add("path", { d: "M" + pts.map(p => `${p.x},${p.y}`).join(" L"), class: "snake-shine" }, g);
      const ang = Math.atan2(pts[0].y - pts[2].y, pts[0].x - pts[2].x);
      const hx = h.x + Math.cos(ang) * .6, hy = h.y + Math.sin(ang) * .6;
      const tx = hx + Math.cos(ang) * 3.4, ty = hy + Math.sin(ang) * 3.4;
      add("path", {
        d: `M${hx + Math.cos(ang) * 2},${hy + Math.sin(ang) * 2} L${tx},${ty} M${tx},${ty} l${Math.cos(ang + .5) * .9},${Math.sin(ang + .5) * .9} M${tx},${ty} l${Math.cos(ang - .5) * .9},${Math.sin(ang - .5) * .9}`,
        class: "tongue",
      }, g);
      add("ellipse", { cx: hx, cy: hy, rx: 2.9, ry: 2.3, fill: light, stroke: dark, "stroke-width": .5, transform: `rotate(${ang * 180 / Math.PI} ${hx} ${hy})` }, g);
      for (const side of [1, -1]) {
        const ex = hx + Math.cos(ang) * .8 + Math.cos(ang + Math.PI / 2) * side * 1.1;
        const ey = hy + Math.sin(ang) * .8 + Math.sin(ang + Math.PI / 2) * side * 1.1;
        add("circle", { cx: ex, cy: ey, r: .7, class: "snake-eye" }, g);
        add("circle", { cx: ex + Math.cos(ang) * .2, cy: ey + Math.sin(ang) * .2, r: .35, class: "snake-pupil" }, g);
      }
    });
    board.appendChild(svg);
  }
  const boardKey = s => JSON.stringify([s.ladders, s.snakes]);

  // ---- The die: a 3D cube that tumbles to the rolled face ----------------------------------
  const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  const SHOW = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
  const spins = {};
  function buildDie(id) {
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
    $(id).appendChild(cube);
  }
  buildDie("die");
  buildDie("die2");
  function showDie(v, spin, id = "die") {
    const cube = $(id).querySelector(".cube");
    const [x, y] = SHOW[v] || [0, 0];
    spins[id] = (spins[id] || 0) + (spin ? 1 : 0);
    cube.style.transform = `rotateX(${x + spins[id] * 360}deg) rotateY(${y + spins[id] * 720}deg)`;
    cube.classList.toggle("rolling", !!spin);
    $(id).setAttribute("aria-label", v ? `The die shows ${v}` : "");
  }

  // ---- Counters ---------------------------------------------------------------------------
  function place(tok, n, sameCount, idx) {
    const p = xy(n);
    const off = sameCount > 1 ? (idx - (sameCount - 1) / 2) * 2.2 : 0;
    tok.style.left = (p.x + off) + "%";
    tok.style.top = (p.y + (sameCount > 1 ? (idx % 2 ? 1.4 : -1.4) : 0)) + "%";
  }
  function layout(posList) {
    posList.forEach((n, i) => {
      if (!tokens[i]) return;
      const same = posList.map((m, j) => [m, j]).filter(([m]) => m === n);
      place(tokens[i], n, same.length, same.findIndex(([, j]) => j === i));
    });
  }

  // The squares a roll passes through: forward, and back again after bouncing off 100.
  function path(last) {
    const out = [];
    const end = Math.min(100, last.from + last.die);
    if (last.land === last.from) return out;                 // needed an exact roll: stays put
    for (let n = last.from + 1; n <= end; n++) out.push(n);
    if (last.land < end) for (let n = end - 1; n >= last.land; n--) out.push(n);
    return out;
  }

  async function animateRoll(last) {
    const fast = pending > 1;
    const pair = last.pair && last.pair[0] !== last.pair[1] ? last.pair : null;
    if (last.pair && !pair) { showDie(last.die, true); showDie(last.die, true, "die2"); }
    else if (!pair) showDie(last.die, true);
    else if (!pickShown) { showDie(pair[0], true); showDie(pair[1], true, "die2"); }
    pickShown = false;
    AceFX.sound("roll");
    await sleep(fast ? 250 : 650);
    const tok = tokens[last.seat];
    if (tok) tok.classList.add("moving");
    for (const n of path(last)) {
      shown[last.seat] = n;
      layout(shown);
      if (tok) AceFX.pulse(tok, "hop");
      AceFX.sound("hop");
      await sleep(fast ? 90 : 170);
    }
    if (tok) tok.classList.remove("moving");
    if (last.via === "three") {
      // Three 6s in a row: the turn is cancelled and the counter slides back to where the turn began.
      await sleep(fast ? 120 : 260);
      if (tok) tok.classList.add("sliding");
      AceFX.sound("slide");
      if (window.AceTableVoice && !fast) AceTableVoice.say("three-sixes");
      shown[last.seat] = last.to;
      layout(shown);
      await sleep(fast ? 400 : 750);
      if (tok) tok.classList.remove("sliding");
    } else if (last.via) {
      await sleep(fast ? 120 : 260);
      if (tok) tok.classList.add(last.via === "ladder" ? "climbing" : "sliding");
      AceFX.sound(last.via === "ladder" ? "climb" : "slide");
      if (window.AceTableVoice && !fast) AceTableVoice.say(last.via === "ladder" ? "ladder" : "snake");   // Dec 27: host's line
      shown[last.seat] = last.to;
      layout(shown);
      await sleep(fast ? 400 : 750);
      if (tok) tok.classList.remove("climbing", "sliding");
    }
    if (last.bumped && last.bumped.length) {
      // Swap places: whoever was on that square goes back to where the mover came from.
      await sleep(fast ? 80 : 220);
      AceFX.sound("slide");
      if (window.AceTableVoice && !fast) AceTableVoice.say("swap");
      for (const j of last.bumped) {
        shown[j] = last.from;
        if (tokens[j]) { tokens[j].classList.add("bumped"); setTimeout(() => tokens[j] && tokens[j].classList.remove("bumped"), 800); }
      }
      layout(shown);
      await sleep(fast ? 250 : 600);
    }
    shown = latest.slice();                       // wherever everyone is now
    layout(shown);
  }

  let pickShown = false, pickKey = "", tokenNames = "";
  // Dec 27: the host's recorded lines (../voice.js); silent until the person records them.
  function hostVoice(s, myTurn) {
    if (!window.AceTableVoice) return;
    AceTableVoice.cue("started", s.started ? "on" : "off", s.started ? "game-start" : null);
    AceTableVoice.cue("myturn", s.started && !s.over && myTurn ? "me:" + (s.last ? s.last.n : 0) : "-", myTurn ? "your-turn" : null);
    const won = s.winner != null ? s.winner : null;
    AceTableVoice.cue("winner", won == null ? "-" : "w" + won, won == null ? null : won === s.mySeat ? "you-win" : "someone-wins");
  }

  function render(s, api) {
    if (built !== boardKey(s)) { build(s); built = boardKey(s); }
    const board = $("board");
    const n = s.seats.length;
    const names = s.seats.map(x => x.name).join("|");       // a seat handed to someone else gets their letter
    if (tokens.length !== n || !s.started || names !== tokenNames) {
      tokenNames = names;
      tokens.forEach(t => t.remove());
      tokens = s.seats.map((x, i) => {
        const t = document.createElement("div");
        t.className = "token";
        t.style.setProperty("--av", AceFX.color(i));
        const num = x.name.match(/(\d+)\s*$/);              // "Bot 1", "Bot 2": B1, B2, not three Bs
        t.textContent = (x.name.trim()[0] || "?").toUpperCase() + (num ? num[1] : "");
        board.appendChild(t);
        return t;
      });
      shown = (s.pos || []).slice();
      layout(shown);
    }
    const pos = s.pos || [];
    tokens.forEach((t, i) => {
      t.classList.toggle("mine", i === s.mySeat);
      t.classList.toggle("turn", api.inGame && i === s.turn);
      t.title = s.seats[i].name;
    });

    // Animate the latest roll; rolls that arrive mid-animation wait their turn (and go faster).
    const last = s.last;
    latest = pos.slice();
    if (last && lastRoll !== null && last.n !== lastRoll && pending < 2) {
      pending++;
      queue = queue.then(() => animateRoll(last)).catch(() => {}).then(() => { pending--; });
    } else if (!pending) {
      shown = pos.slice();
      layout(shown);
      if (!(s.phase === "pick" && s.dice)) showDie(last ? last.die : 1, false);
    }
    lastRoll = last ? last.n : 0;

    // Two dice ("Roll two, pick one"): show both, and where each would take the counter.
    const pickMode = (s.options || {}).dice === "pick";
    const myTurn = api.inGame && s.mySeat === s.turn;
    hostVoice(s, myTurn);
    $("tray").classList.toggle("two", pickMode);
    $("die2").hidden = !pickMode;
    document.querySelectorAll(".sq.target").forEach(e => e.classList.remove("target", "up", "down"));
    const picking = api.inGame && s.phase === "pick" && s.dice && s.options_for;
    if (picking) {
      const key = s.turn + ":" + s.dice.join(",") + ":" + lastRoll;
      if (pickKey !== key) {                       // a fresh pair: tumble both dice
        pickKey = key;
        showDie(s.dice[0], true);
        showDie(s.dice[1], true, "die2");
        AceFX.sound("roll");
        pickShown = true;
      }
      for (const o of s.options_for) {
        const el = document.querySelector(`.sq[data-n="${o.land}"]`);
        if (el) el.classList.add("target", o.via === "ladder" ? "up" : o.via === "snake" ? "down" : "x");
      }
    }
    const row = $("pickRow");
    row.hidden = !picking;
    row.replaceChildren();
    if (picking) {
      s.options_for.forEach((o, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn pick-btn" + (o.via === "ladder" ? " up" : o.via === "snake" ? " down" : "");
        b.disabled = !myTurn;
        const where = o.via === "ladder" ? `${o.land} 🪜 up to ${o.to}` : o.via === "snake" ? `${o.land} 🐍 down to ${o.to}`
          : o.to === s.pos[s.turn] ? "stay put" : `to ${o.to}`;
        b.innerHTML = `<b>${o.die}</b><span></span>`;
        b.lastChild.textContent = where;
        // "about N turns left" from the server's exact turns-left table; the lower one gets a star.
        if (o.turns != null) {
          const t = document.createElement("small");
          const other = s.options_for[1 - i];
          const best = other && other.turns != null && o.turns < other.turns - 0.05;
          t.textContent = `about ${o.turns} turn${o.turns === 1 ? "" : "s"} left` + (best ? " ★" : "");
          t.title = "How many turns you'd need on average from that square (fewer is better)";
          b.appendChild(t);
          if (best) b.classList.add("best");
        }
        b.addEventListener("click", () => send && send("pick", { die: i }));
        b.addEventListener("mouseenter", () => document.querySelector(`.sq[data-n="${o.land}"]`)?.classList.add("hot"));
        b.addEventListener("mouseleave", () => document.querySelectorAll(".sq.hot").forEach(e => e.classList.remove("hot")));
        row.appendChild(b);
      });
    }

    // The race: an avatar per player with a progress bar, glowing on their turn.
    const racers = $("racers");
    racers.innerHTML = "";
    const best = Math.max(0, ...pos);
    s.seats.forEach((x, i) => {
      const li = document.createElement("li");
      li.className = (api.inGame && i === s.turn ? "turn " : "") + (i === s.mySeat ? "me " : "") + (s.started && best > 0 && pos[i] === best ? "lead" : "");
      li.style.setProperty("--av", AceFX.color(i));
      li.appendChild(AceFX.avatar(x.name, i, api.inGame && i === s.turn ? "turn" : ""));
      const b = document.createElement("b");
      b.textContent = x.name + (i === s.mySeat ? " (you)" : "");
      const em = document.createElement("em");
      em.textContent = !s.started ? COLOR_NAMES[i] : pos[i] ? pos[i] : "start";
      const st = s.started && s.stats && s.stats[i];
      if (st && (st.climbs || st.bites)) {
        const tally = document.createElement("small");
        tally.className = "tally";
        tally.textContent = `🪜${st.climbs} 🐍${st.bites}`;
        tally.title = `${st.climbs} ladder${st.climbs === 1 ? "" : "s"} climbed, ${st.bites} snake${st.bites === 1 ? "" : "s"} slid down`;
        b.appendChild(tally);
      }
      const bar = document.createElement("span");
      bar.className = "bar";
      bar.innerHTML = "<i></i>";
      bar.firstChild.style.setProperty("--p", (s.started ? pos[i] || 0 : 0) + "%");
      const odds = document.createElement("i");
      odds.className = "odds";
      odds.dataset.seat = i;
      odds.title = "Chance to win from here (the rest of the game played out a few thousand times)";
      li.append(b, em, odds, bar);
      racers.appendChild(li);
    });

    reach(s, myTurn && !picking && s.phase === "roll");
    oddsFor(s);
    story(s, api);
    $("rollBtn").hidden = !api.inGame || !!picking;
    $("rollBtn").disabled = !myTurn;
    $("tray").disabled = !myTurn || !!picking;
    $("rollBtn").textContent = myTurn ? (pickMode ? "Roll two dice" : "Roll the die") : `${api.seatName(s.turn)} is rolling`;
    renderStats(s, api);
    $("tray").hidden = !!(s.over && s.started);
    document.body.classList.toggle("sn-bar", !api.inGame);   // the lobby bar sits above the board: shrink it to fit
    const tag = $("turnTag");
    tag.className = "sn-turn" + (myTurn ? " mine" : "");
    $("oddsBtn").hidden = !s.started;
    tag.replaceChildren();
    if (api.inGame) {
      tag.appendChild(AceFX.avatar(api.seatName(s.turn), s.turn, "lg"));
      tag.append(picking ? (myTurn ? "Pick a die!" : `${api.seatName(s.turn)} is picking`)
        : myTurn ? "Your roll!" : `${api.seatName(s.turn)}'s roll`);
    } else if (s.over && s.winner != null) {
      tag.append(`🏆 ${api.seatName(s.winner)} wins`);
    }

    if (!s.started) {
      api.status("Lobby", "Everyone starts off the board. First to square 100 wins.");
      api.hint(s.players.find(p => p.id === s.you)?.role === "player"
        ? "You've got a seat. Waiting for the game to start." : "Take a seat in the Players panel to play.");
    } else if (s.over) {
      api.status(s.winner != null ? `${api.seatName(s.winner)} wins` : "Game over", s.result, "win");
      api.hint(s.isHost ? "Press Play again for a rematch." : "Waiting for the leader to start a rematch.");
    } else {
      api.status(`${api.seatName(s.turn)}'s turn`, `${COLOR_NAMES[s.turn]} counter · ${s.boardName || "Classic"} board`, myTurn ? "go" : "");
      api.hint(s.mySeat == null ? "You're watching this game."
        : myTurn && picking ? "Pick which die to move by. The board shows where each one lands."
        : myTurn ? (pickMode ? "Your turn: roll two dice, then pick one." : "Your turn: roll the die.")
        : `You're ${COLOR_NAMES[s.mySeat]}. Waiting for ${api.seatName(s.turn)}.`,
      myTurn ? "go" : "");
    }
  }

  // ---- In reach: on your turn, light the squares each die would land on -----------------------
  function reach(s, on) {
    document.querySelectorAll(".sq.reach").forEach(e => { e.classList.remove("reach", "up", "down"); delete e.dataset.die; });
    if (!on || !window.SnakesOdds || !s.pos) return;
    const rules = SnakesOdds.rulesOf(s), from = s.pos[s.mySeat] || 0;
    for (let d = 1; d <= 6; d++) {
      let land = from + d;
      if (land > 100) land = rules.finish === "bounce" ? 200 - land : rules.finish === "exact" ? -1 : 100;
      const el = land > 0 && document.querySelector(`.sq[data-n="${land}"]`);
      if (!el) continue;
      el.classList.add("reach");
      if (rules.ladders[land] != null) el.classList.add("up");
      if (rules.snakes[land] != null) el.classList.add("down");
      el.dataset.die = el.dataset.die ? el.dataset.die + "," + d : d;
    }
  }

  // ---- Chance to win: shown next to each racer, worked out after the counters stop -------------
  let oddsKey = "", oddsOn = localStorage.getItem("ace-snakes-odds") !== "off";
  function oddsFor(s) {
    const key = JSON.stringify([s.boardId, s.pos, s.turn, s.run, s.phase, s.dice, s.over]);
    document.body.classList.toggle("sn-odds-off", !oddsOn);
    if (key === oddsKey) { paintOdds(lastOdds); return; }
    oddsKey = key;
    const odds = window.SnakesOdds ? SnakesOdds.chances(s, 3000) : null;
    // Wait for the dice and counters to finish moving, or the number gives the roll away.
    queue = queue.then(() => { if (oddsKey === key) { lastOdds = odds; paintOdds(odds); } }).catch(() => {});
  }
  let lastOdds = null;
  function paintOdds(odds) {
    document.querySelectorAll(".racers .odds").forEach(el => {
      const v = odds && odds[+el.dataset.seat];
      el.textContent = v == null ? "" : v >= 0.995 ? "99%" : v < 0.005 ? "<1%" : Math.round(v * 100) + "%";
      el.style.setProperty("--o", v == null ? 0 : v);
    });
  }

  // ---- The story of the game: chance to win (or square) after every move ---------------------
  let storyKey = "", storyPts = null, storyView = "odds", storyShut = false;
  function story(s, api) {
    const box = $("snStory");
    if (!(s.started && s.over && s.history && s.history.length > 1 && window.SnakesOdds)) {
      box.hidden = true; storyKey = ""; storyPts = null; storyShut = false;
      return;
    }
    const key = s.boardId + ":" + s.history.length;
    if (key !== storyKey) {
      storyKey = key; storyPts = null; storyShut = false;
      box.hidden = true;
      // The board stays on screen for the winning move, then the story slides in.
      queue = queue.then(() => sleep(1200)).then(() => new Promise(done => SnakesOdds.story(s, pts => {
        if (storyKey !== key) return done();
        storyPts = pts;
        drawStory(s, api);
        done();
      }))).catch(() => {});
      return;
    }
    if (storyPts) drawStory(s, api);
  }

  function drawStory(s, api) {
    const box = $("snStory");
    box.hidden = storyShut;
    const pts = storyPts, n = s.seats.length, W = 600, H = 260, L = 34, R = 92, T = 14, B = 26;
    const val = (p, i) => storyView === "odds" ? p.odds[i] : p.pos[i] / 100;
    const X = k => L + (W - L - R) * (pts.length > 1 ? k / (pts.length - 1) : 0);
    const Y = v => T + (H - T - B) * (1 - v);
    const name = i => api.seatName(i);
    const dash = ["", "6 3", "2 3", "8 3 2 3", "1 4", "10 4"];   // a second cue next to colour (counter colours are close for some eyes)

    // Headlines: the winner's lowest point, and the biggest single-move swings for whoever moved.
    const w = s.winner;
    let low = 1, lowAt = 0, up = null, down = null;
    pts.forEach((p, k) => {
      // the winner's low point, once everyone has had a go (the first few moves are all coin flips)
      if (w != null && k >= n && p.odds[w] < low && k < pts.length - 1) { low = p.odds[w]; lowAt = k; }
      if (!k) return;
      const mover = pts[k - 1].turn, d = p.odds[mover] - pts[k - 1].odds[mover];
      if (!up || d > up.d) up = { d, k, mover };
      if (!down || d < down.d) down = { d, k, mover };
    });
    const pc = v => Math.round(v * 100) + "%";
    const heads = [];
    if (w != null) heads.push(low < 0.25 ? `<b>Comeback:</b> ${esc(name(w))} was down to ${pc(low)} at move ${lowAt} and still won`
      : `<b>${esc(name(w))}</b> never dropped below ${pc(low)}`);
    if (up && up.d > 0.05) heads.push(`<b>Luckiest move:</b> ${esc(name(up.mover))}, move ${up.k} (+${pc(up.d)})`);
    if (down && down.d < -0.05) heads.push(`<b>Cruellest move:</b> ${esc(name(down.mover))}, move ${down.k} (${pc(down.d)})`);

    let grid = "";
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      grid += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/>` +
        `<text class="ax" x="${L - 6}" y="${Y(v) + 3}" text-anchor="end">${storyView === "odds" ? pc(v) : Math.round(v * 100)}</text>`;
    }
    grid += `<text class="ax" x="${L}" y="${H - 6}">move 0</text><text class="ax" x="${W - R}" y="${H - 6}" text-anchor="end">move ${pts.length - 1}</text>`;
    // End labels: names at the right end of each line, nudged apart so they never sit on top of each other.
    const ends = s.seats.map((_, i) => ({ i, y: Y(val(pts[pts.length - 1], i)) })).sort((a, b) => a.y - b.y);
    for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 13) ends[k].y = ends[k - 1].y + 13;
    const over = ends.length ? ends[ends.length - 1].y - (H - B) : 0;     // pushed off the bottom: slide them all up
    if (over > 0) ends.forEach(e => { e.y -= over; });
    let lines = "";
    for (let i = 0; i < n; i++) {
      const d = pts.map((p, k) => `${k ? "L" : "M"}${X(k).toFixed(1)},${Y(val(p, i)).toFixed(1)}`).join("");
      lines += `<path class="line" d="${d}" stroke="${AceFX.color(i)}" stroke-dasharray="${dash[i % dash.length]}"/>`;
    }
    for (const e of ends) {
      lines += `<text class="end" x="${W - R + 6}" y="${e.y + 4}"><tspan fill="${AceFX.color(e.i)}">●</tspan> ${esc(name(e.i))}</text>`;
    }
    box.innerHTML = `<div class="st-head"><h3>How the race went</h3>
        <div class="st-tabs" role="tablist"><button type="button" data-v="odds" class="${storyView === "odds" ? "on" : ""}">Chance to win</button><button type="button" data-v="pos" class="${storyView === "pos" ? "on" : ""}">Square</button></div>
        <button type="button" class="st-x" aria-label="Close">✕</button></div>
      <ul class="st-lines">${heads.map(h => `<li>${h}</li>`).join("")}</ul>
      <div class="st-plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${storyView === "odds" ? "Each player's chance to win after every move" : "Each player's square after every move"}">${grid}${lines}<line class="cross" y1="${T}" y2="${H - B}" x1="-10" x2="-10"/></svg><div class="st-tip" hidden></div></div>
      <details><summary>As a table</summary><table><thead><tr><th>Move</th>${s.seats.map((_, i) => `<th>${esc(name(i))}</th>`).join("")}</tr></thead><tbody>${pts.map((p, k) => `<tr><td>${k}</td>${p.pos.map((q, i) => `<td>${q || "start"} · ${pc(p.odds[i])}</td>`).join("")}</tr>`).join("")}</tbody></table></details>`;
    box.querySelectorAll(".st-tabs button").forEach(b => b.addEventListener("click", () => { storyView = b.dataset.v; drawStory(s, api); }));
    box.querySelector(".st-x").addEventListener("click", () => { storyShut = true; box.hidden = true; });
    // Hover: a crosshair at the nearest move and everyone's square + chance there.
    const svg = box.querySelector("svg"), tip = box.querySelector(".st-tip"), cross = box.querySelector(".cross");
    svg.addEventListener("pointermove", e => {
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W;
      const k = Math.max(0, Math.min(pts.length - 1, Math.round((x - L) / (W - L - R) * (pts.length - 1))));
      cross.setAttribute("x1", X(k)); cross.setAttribute("x2", X(k));
      const p = pts[k];
      tip.innerHTML = `<b>Move ${k}</b>` + (k ? ` <small>${esc(name(pts[k - 1].turn))} moved</small>` : "") +
        s.seats.map((_, i) => `<div><i style="background:${AceFX.color(i)}"></i>${esc(name(i))}<span>${p.pos[i] || "start"} · ${pc(p.odds[i])}</span></div>`).join("");
      tip.hidden = false;
      tip.style.left = Math.min(r.width - 170, Math.max(0, (X(k) / W) * r.width + 12)) + "px";
    });
    svg.addEventListener("pointerleave", () => { tip.hidden = true; cross.setAttribute("x1", -10); cross.setAttribute("x2", -10); });
  }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  // ---- After the game: who climbed, who got bitten -------------------------------------------
  function renderStats(s, api) {
    const box = $("snStats");
    const show = s.started && s.over && s.stats && s.stats.length;
    box.hidden = !show;
    if (!show) return;
    const st = s.stats;
    const most = (k) => { const m = Math.max(...st.map(x => x[k] || 0)); return m ? st.map((x, i) => x[k] === m ? i : -1).filter(i => i >= 0) : []; };
    const names = idx => idx.map(i => api.seatName(i)).join(" & ");
    const lines = [];
    const add = (label, idx, val) => { if (idx.length) lines.push([label, names(idx), val]); };
    add("Most ladders", most("climbs"), Math.max(...st.map(x => x.climbs)));
    add("Biggest climb", most("best_climb"), "+" + Math.max(...st.map(x => x.best_climb)));
    add("Most snakes", most("bites"), Math.max(...st.map(x => x.bites)));
    add("Worst slide", most("worst_bite"), "-" + Math.max(...st.map(x => x.worst_bite)));
    add("Most sixes", most("sixes"), Math.max(...st.map(x => x.sixes)));
    add("Longest in the lead", most("lead"), Math.max(...st.map(x => x.lead)) + " rolls");
    add("Most swaps", most("swaps"), Math.max(...st.map(x => x.swaps || 0)));
    add("Three 6s, cancelled", most("cancels"), Math.max(...st.map(x => x.cancels || 0)));
    box.innerHTML = `<h3>How it went</h3><table><thead><tr><th></th><th title="Rolls">🎲</th><th title="Ladders climbed">🪜</th><th title="Snakes slid down">🐍</th><th title="Squares gained on ladders minus squares lost on snakes">+/-</th></tr></thead><tbody></tbody></table><ul></ul>`;
    const tb = box.querySelector("tbody");
    s.seats.forEach((x, i) => {
      const tr = document.createElement("tr");
      if (i === s.winner) tr.className = "won";
      const net = (st[i].up || 0) - (st[i].down || 0);
      [x.name, st[i].rolls, st[i].climbs, st[i].bites, (net > 0 ? "+" : "") + net].forEach((v, k) => {
        const td = document.createElement(k ? "td" : "th");
        td.textContent = v;
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    const ul = box.querySelector("ul");
    for (const [label, who, val] of lines) {
      const li = document.createElement("li");
      li.innerHTML = "<span></span><b></b><em></em>";
      li.children[0].textContent = label;
      li.children[1].textContent = who;
      li.children[2].textContent = val;
      ul.appendChild(li);
    }
    if (s.history && s.history.length > 1) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn ghost st-open";
      b.textContent = "How the race went";
      b.addEventListener("click", () => { storyShut = false; if (storyPts) $("snStory").hidden = false; });
      box.appendChild(b);
    }
  }

  let send = null;
  $("rollBtn").addEventListener("click", () => send && send("roll"));
  $("tray").addEventListener("click", () => send && send("roll"));
  // Keys: Space or Enter rolls, 1 / 2 pick a die (not while typing in chat or a box).
  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea, select, [contenteditable]")) return;
    if ((e.key === " " || e.key === "Enter") && !$("rollBtn").hidden && !$("rollBtn").disabled && !e.target.closest("button, a")) {
      e.preventDefault();
      $("rollBtn").click();
    } else if (e.key === "1" || e.key === "2") {
      const b = document.querySelectorAll("#pickRow .pick-btn")[+e.key - 1];
      if (b && !b.disabled && !$("pickRow").hidden) b.click();
    }
  });
  $("oddsBtn").addEventListener("click", () => {
    oddsOn = !oddsOn;
    localStorage.setItem("ace-snakes-odds", oddsOn ? "on" : "off");
    document.body.classList.toggle("sn-odds-off", !oddsOn);
    $("oddsBtn").setAttribute("aria-pressed", oddsOn);
  });
  $("oddsBtn").setAttribute("aria-pressed", oddsOn);

  AceRoom.start({
    game: "snakes",
    title: "Snakes & Ladders",
    blurb: "The classic race to square 100. Climb the ladders, dodge the snakes. 2 to 6 players.",
    players: "2 to 6 players.",
    canSkip: true,
    options: [
      { key: "board", label: "Board", choices: [["classic", "Classic board"], ["random", "A new random board"], ["quick", "Ladder Land (quick)"], ["long", "The Long Way Round (long)"]] },
      { key: "dice", label: "Dice", choices: [["one", "One die"], ["pick", "Roll two dice, pick one"]] },
      { key: "finish", label: "Finishing", choices: [["bounce", "Exact roll, bounce back"], ["exact", "Exact roll, or stay put"], ["any", "Any roll reaches 100"]] },
      { key: "six", label: "Rolling a 6", choices: [["again", "Roll a 6, roll again"], ["three", "Roll a 6, roll again (three 6s cancels the turn)"], ["no", "No extra turns"]] },
      { key: "bump", label: "Landing on someone", choices: [["share", "Share the square"], ["swap", "Swap places"]] },
      { key: "away", label: "Someone away", choices: [["120", "The house plays their go after 2 min"], ["60", "After 1 minute"], ["300", "After 5 minutes"], ["off", "Always wait for everyone"]] },
    ],
    seatTag: (i, s) => s.started ? (s.pos[i] ? "square " + s.pos[i] : "start") : "",
    rules: `<ol>
      <li>Everyone starts off the board. On your turn press <b>Roll the die</b> and move your counter that many squares.</li>
      <li>Land at the foot of a ladder and you climb to the top. Land on a snake's head and you slide down to its tail.</li>
      <li>The first player to reach square 100 wins.</li>
      <li>The leader picks the board: the Classic one, Ladder Land (quick), The Long Way Round (more snakes), or a brand new random board every game.</li>
      <li><b>Roll two dice, pick one:</b> you roll two dice and choose which one to move by. The board lights up where each would land, so you can grab a ladder or dodge a snake. Doubles just move.</li>
      <li>The leader also picks whether you need an exact roll to finish, and whether a 6 gives another roll. With <b>three 6s cancels the turn</b>, a third 6 in a row sends you back to where your turn began.</li>
      <li><b>Swap places:</b> land on someone's square and they go back to the square you came from.</li>
      <li>The <b>%</b> next to each player is their chance to win from here, worked out by playing the rest of the game thousands of times. Turn it off with the % button. After the game, <b>How the race went</b> shows how it swung.</li>
      <li>Keys: <b>Space</b> rolls, <b>1</b> / <b>2</b> pick a die.</li>
    </ol>`,
    render(s, api) {
      send = api.send;
      render(s, api);
    },
  });
})();

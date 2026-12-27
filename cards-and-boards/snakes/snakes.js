// Snakes & Ladders, online. The server (server/games/snakes.py) rolls the die and moves the
// counters; this page draws the board, spins the die and hops each counter square by square.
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
        sq.appendChild(d);
      }
    }
    board.appendChild(sq);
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
    if (last.via) {
      await sleep(fast ? 120 : 260);
      if (tok) tok.classList.add(last.via === "ladder" ? "climbing" : "sliding");
      AceFX.sound(last.via === "ladder" ? "climb" : "slide");
      if (window.AceTableVoice && !fast) AceTableVoice.say(last.via === "ladder" ? "ladder" : "snake");   // Dec 27: host's line
      shown[last.seat] = last.to;
      layout(shown);
      await sleep(fast ? 400 : 750);
      if (tok) tok.classList.remove("climbing", "sliding");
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
      li.append(b, em, bar);
      racers.appendChild(li);
    });

    $("rollBtn").hidden = !api.inGame || !!picking;
    $("rollBtn").disabled = !myTurn;
    $("tray").disabled = !myTurn || !!picking;
    $("rollBtn").textContent = myTurn ? (pickMode ? "Roll two dice" : "Roll the die") : `${api.seatName(s.turn)} is rolling`;
    renderStats(s, api);
    $("tray").hidden = !!(s.over && s.started);
    document.body.classList.toggle("sn-bar", !api.inGame);   // the lobby bar sits above the board: shrink it to fit
    const tag = $("turnTag");
    tag.className = "sn-turn" + (myTurn ? " mine" : "");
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
  }

  let send = null;
  $("rollBtn").addEventListener("click", () => send && send("roll"));
  $("tray").addEventListener("click", () => send && send("roll"));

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
      { key: "six", label: "Rolling a 6", choices: [["again", "Roll a 6, roll again"], ["no", "No extra turns"]] },
      { key: "away", label: "Someone away", choices: [["120", "The house plays their go after 2 min"], ["60", "After 1 minute"], ["300", "After 5 minutes"], ["off", "Always wait for everyone"]] },
    ],
    seatTag: (i, s) => s.started ? (s.pos[i] ? "square " + s.pos[i] : "start") : "",
    rules: `<ol>
      <li>Everyone starts off the board. On your turn press <b>Roll the die</b> and move your counter that many squares.</li>
      <li>Land at the foot of a ladder and you climb to the top. Land on a snake's head and you slide down to its tail.</li>
      <li>The first player to reach square 100 wins.</li>
      <li>The leader picks the board: the Classic one, Ladder Land (quick), The Long Way Round (more snakes), or a brand new random board every game.</li>
      <li><b>Roll two dice, pick one:</b> you roll two dice and choose which one to move by. The board lights up where each would land, so you can grab a ladder or dodge a snake. Doubles just move.</li>
      <li>The leader also picks whether you need an exact roll to finish, and whether a 6 gives another roll.</li>
    </ol>`,
    render(s, api) {
      send = api.send;
      render(s, api);
    },
  });
})();

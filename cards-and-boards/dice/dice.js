// ACE Dice, online. The server (server/games/dice.py) rolls the dice, checks the rules and keeps the
// scorecards. This page throws the 3D dice across the tray, lets you tap dice to hold them, and draws the
// shared scorecard with what your dice would score in every empty box.
// Dec 29: the Coach (server/games/dice_solver.py works out perfect play; only you see your advice: the dice it would
// hold glow, the best box gets a star and every other box shows what it costs), and the end-of-game review (accuracy,
// points left on the table, biggest slip and luck for every player).
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const SHORT = { ones: "1s", twos: "2s", threes: "3s", fours: "4s", fives: "5s", sixes: "6s", three: "3 kind",
    four: "4 kind", house: "Full house", small: "Sm straight", large: "Lg straight", ace: "ACE", chance: "Chance" };
  const HINT = { ones: "Add up the 1s", twos: "Add up the 2s", threes: "Add up the 3s", fours: "Add up the 4s",
    fives: "Add up the 5s", sixes: "Add up the 6s", three: "3 the same: all five dice", four: "4 the same: all five dice",
    house: "3 + 2 the same: 25", small: "4 in a row: 30", large: "5 in a row: 40", ace: "5 the same: 50",
    chance: "Anything: all five dice" };
  const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  const SHOW = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
  const ROLL_MS = 1050;
  const XY = { 1: [7, 7], 3: [17, 7], 4: [7, 12], 5: [12, 12], 6: [17, 12], 7: [7, 17], 9: [17, 17] };
  const mini = v => `<svg class="pipdie" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5"/>${
    PIPS[v].map(k => `<circle cx="${XY[k][0]}" cy="${XY[k][1]}" r="${v === 1 ? 3 : 2.1}"${v === 1 ? ' class="one"' : ""}/>`).join("")}</svg>`;

  let apiRef = null, latest = null;
  let slots = [], spin = [0, 0, 0, 0, 0], shownDice = [1, 2, 3, 4, 5];
  let held = [false, false, false, false, false], heldKey = "";
  let lastRollN = null, lastScoreN = null, settling = 0, settleTimer = 0, popCell = null, coachAsked = "";

  // ---- The dice -------------------------------------------------------------------------------
  function buildDice() {
    const box = $("dice");
    box.innerHTML = "";
    slots = [];
    for (let i = 0; i < 5; i++) {
      const slot = document.createElement("button");
      slot.type = "button";
      slot.className = "ad-slot";
      slot.dataset.i = i;
      const die = document.createElement("div");
      die.className = "ad-die";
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
      die.appendChild(cube);
      const tag = document.createElement("span");
      tag.className = "ad-held-tag";
      tag.textContent = "Held";
      slot.append(die, tag);
      slot.addEventListener("click", () => toggleHold(i));
      box.appendChild(slot);
      slots.push(slot);
      face(i, shownDice[i], false);
    }
  }
  function face(i, v, roll) {
    const cube = slots[i].querySelector(".cube");
    const [x, y] = SHOW[v] || [0, 0];
    if (roll) spin[i] += 1 + (Math.random() < .5 ? 1 : 0);
    const sx = spin[i] * 360 * (i % 2 ? -1 : 1);
    cube.style.transform = `rotateX(${x + sx}deg) rotateY(${y + spin[i] * 360}deg)`;
    cube.classList.toggle("rolling", !!roll);
    slots[i].setAttribute("aria-label", `Die ${i + 1}: ${v}${held[i] ? " (held)" : ""}`);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function throwDice(s) {
    const rolled = s.rolled || [];
    settling++;
    clearTimeout(settleTimer);
    $("tray").classList.add("shaking");
    rolled.forEach((i, k) => {
      const slot = slots[i];
      slot.classList.remove("throw");
      void slot.offsetWidth;                           // restart the animation
      slot.style.setProperty("--tx", rnd(-140, 140).toFixed(0) + "%");
      slot.style.setProperty("--ty", rnd(-260, -160).toFixed(0) + "%");
      slot.style.setProperty("--tr", rnd(-200, 200).toFixed(0) + "deg");
      slot.style.setProperty("--jx", rnd(-8, 8).toFixed(1) + "%");
      slot.style.setProperty("--jy", rnd(-10, 10).toFixed(1) + "%");
      slot.style.setProperty("--jr", rnd(-14, 14).toFixed(1) + "deg");
      slot.querySelector(".ad-die").style.animationDelay = (k * 45) + "ms";
      slot.classList.add("throw");
      shownDice[i] = s.dice[i];
      face(i, s.dice[i], true);
    });
    AceFX.sound("roll");
    setTimeout(() => AceFX.sound("roll"), 380);
    settleTimer = setTimeout(() => {
      settling = 0;
      $("tray").classList.remove("shaking");
      slots.forEach(sl => sl.querySelector(".cube").classList.remove("rolling"));
      if (s.dice.length && new Set(s.dice).size === 1) celebrate();
      if (latest && apiRef) render(latest, apiRef, true);
    }, ROLL_MS);
  }
  function celebrate() {
    const b = $("burst");
    b.innerHTML = "<b>ACE!</b><small>Five of a kind</small>";
    b.hidden = false;
    b.classList.remove("go");
    void b.offsetWidth;
    b.classList.add("go");
    AceFX.sound("win");
    AceFX.confetti(120);
    if (window.AceTableVoice) AceTableVoice.say("five-of-a-kind", { now: true });   // Dec 27: host line
    setTimeout(() => { b.hidden = true; }, 2400);
  }

  function canHold(s) {
    return apiRef && apiRef.inGame && s.turn === s.mySeat && s.dice && s.dice.length && s.rollsLeft > 0 && !settling;
  }
  function toggleHold(i) {
    const s = latest;
    if (!s || !canHold(s)) return;
    held[i] = !held[i];
    AceFX.sound("tick");
    paintHeld(s);
    if (oddsOn) drawCard(s, apiRef);
    apiRef.send("hold", { held });
  }
  function paintHeld(s) {
    const active = !!(s.dice && s.dice.length);
    const tip = coachTip(s);
    slots.forEach((sl, i) => {
      sl.classList.toggle("held", active && held[i]);
      // Coach: glow on the dice perfect play would hold (only while it says "hold", and only once they've landed)
      sl.classList.toggle("coach-keep", !!(tip && tip.held && tip.held[i]));
      sl.disabled = !canHold(s);
    });
  }
  // The Coach's advice for this exact moment, or null (not my turn, switch off, dice still rolling).
  // The server works it out for the holds it last heard about; if I've tapped since, it catches up on the next update.
  function coachTip(s) {
    const c = s && s.coach;
    if (!c || !apiRef || !apiRef.inGame || s.turn !== s.mySeat || settling || !(s.dice && s.dice.length)) return null;
    return c;
  }
  const fmt = v => (Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v)).toString();

  // ---- Odds: what one more roll (keeping the held dice) would bring in each box -----------------
  const UPPER_KEYS = ["ones", "twos", "threes", "fours", "fives", "sixes"];
  function rawScore(cat, d) {
    const c = [0, 0, 0, 0, 0, 0, 0];
    d.forEach(v => c[v]++);
    const total = d.reduce((a, b) => a + b, 0), top = Math.max(...c);
    const f = UPPER_KEYS.indexOf(cat) + 1;
    if (f) return f * c[f];
    const has = v => c[v] > 0;
    switch (cat) {
      case "three": return top >= 3 ? total : 0;
      case "four": return top >= 4 ? total : 0;
      case "house": return c.filter(x => x === 3).length === 1 && c.filter(x => x === 2).length === 1 ? 25 : 0;
      case "small": return [1, 2, 3].some(a => has(a) && has(a + 1) && has(a + 2) && has(a + 3)) ? 30 : 0;
      case "large": return (has(2) && has(3) && has(4) && has(5) && (has(1) || has(6)) && top === 1) ? 40 : 0;
      case "ace": return top === 5 ? 50 : 0;
      case "chance": return total;
    }
    return 0;
  }
  let oddsOn = localStorage.getItem("ace-dice-odds") === "1", oddsKey = "", oddsVal = {};
  function odds(s) {
    const key = s.dice.join("") + "|" + held.map(Number).join("");
    if (key === oddsKey) return oddsVal;
    const free = [0, 1, 2, 3, 4].filter(i => !held[i]);
    const cats = (s.cats || []).map(c => c.key);
    const hit = {}, sum = {};
    cats.forEach(k => { hit[k] = 0; sum[k] = 0; });
    const n = 6 ** free.length;
    const d = s.dice.slice();
    for (let m = 0; m < n; m++) {
      let x = m;
      for (const i of free) { d[i] = x % 6 + 1; x = Math.floor(x / 6); }
      for (const k of cats) { const v = rawScore(k, d); if (v) { hit[k]++; sum[k] += v; } }
    }
    oddsVal = {};
    cats.forEach(k => { oddsVal[k] = { p: hit[k] / n, avg: sum[k] / n }; });
    oddsKey = key;
    return oddsVal;
  }

  // ---- Hall of fame (lobby and after a game) ------------------------------------------------------
  function drawRecords(s, api) {
    const box = $("records");
    const r = s.records;
    const show = !api.inGame && r && (r.top.length || r.me);
    box.hidden = !show;
    if (!show) return;
    box.replaceChildren();
    const h = document.createElement("h3");
    h.textContent = "ACE Dice hall of fame";
    box.appendChild(h);
    if (r.top.length) {
      const ol = document.createElement("ol");
      r.top.forEach((x, i) => {
        const li = document.createElement("li");
        li.innerHTML = "<i></i><b></b><em></em><small></small>";
        li.children[0].textContent = i + 1;
        li.children[1].textContent = x.name;
        li.children[2].textContent = x.score;
        li.children[3].textContent = x.day ? new Date(x.day + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
        ol.appendChild(li);
      });
      box.appendChild(ol);
    }
    if (r.me) {
      const p = document.createElement("p");
      p.className = "ad-me";
      const m = r.me;
      p.textContent = `You: best ${m.best} · average ${m.avg} · ${m.games} game${m.games === 1 ? "" : "s"}`
        + (m.wins ? ` · ${m.wins} win${m.wins === 1 ? "" : "s"}` : "") + (m.aces ? ` · ${m.aces} ACE${m.aces === 1 ? "" : "s"}` : "")
        + (m.bonus ? ` · bonus ${m.bonus}×` : "") + (m.lost != null ? ` · leaves ${m.lost} on the table a game` : "");
      box.appendChild(p);
    }
  }

  // ---- The Coach line under the tray --------------------------------------------------------------
  function drawCoach(s, api) {
    const box = $("coach");
    const on = !!s.coachOn && api.inGame && s.mySeat != null;
    box.hidden = !on;
    if (!on) return;
    box.replaceChildren();
    const lab = document.createElement("b");
    lab.textContent = "Coach";
    box.appendChild(lab);
    const c = s.coach;
    const tip = coachTip(s);
    const say = document.createElement("span");
    if (tip && tip.say) {
      // "hold 6 6 6" or "score 18 in Sixes", then the next best alternative and what it costs
      say.textContent = tip.say.charAt(0).toUpperCase() + tip.say.slice(1);
      const alt = (tip.holds || []).find(h => !(tip.best.kind === "hold" && h.keep.join() === tip.best.keep.join()));
      if (alt && alt.loss < 6) {
        const small = document.createElement("small");
        small.textContent = ` · next best: ${alt.keep.length ? "hold " + alt.keep.join(" ") : "roll all five"} (−${fmt(alt.loss)})`;
        say.appendChild(small);
      }
    } else if (s.turn === s.mySeat && !settling) {
      say.textContent = "Roll first. I'll tell you what perfect play would do.";
    } else {
      say.textContent = settling ? "…" : "I'll help on your turn.";
    }
    box.appendChild(say);
    if (c && c.expect) {
      const ex = document.createElement("em");
      ex.textContent = `on track for ~${c.expect}`;
      ex.title = "Your score now plus what perfect play averages from here";
      box.appendChild(ex);
    }
    const last = s.coachLast;
    if (last && last.n) {
      const l = document.createElement("i");
      l.className = last.loss < .05 ? "ok" : last.loss >= 5 ? "bad" : "";
      l.textContent = last.loss < .05 ? "last pick: perfect" : `last pick: −${fmt(last.loss)}`;
      box.appendChild(l);
    }
  }

  // ---- The review after a game: everyone's play against perfect play ----------------------------------
  function drawReview(s, api) {
    const box = $("review");
    const rows = (s.over && s.review) || [];
    box.hidden = !rows.length;
    if (!rows.length) return;
    box.replaceChildren();
    const h = document.createElement("h3");
    h.textContent = "How everyone played";
    const sub = document.createElement("p");
    sub.className = "ad-review-sub";
    sub.textContent = "Every hold and box checked against perfect play (which averages 255 a game).";
    box.append(h, sub);
    const tbl = document.createElement("table");
    tbl.innerHTML = "<thead><tr><th></th><th>Score</th><th title='Picks that matched perfect play'>Spot on</th><th title='Average points given away by your picks'>Left on table</th><th title='Your score against what your picks would average. Plus = the dice were kind'>Luck</th></tr></thead>";
    const tb = document.createElement("tbody");
    const best = Math.min(...rows.filter(r => r.n).map(r => r.loss));
    rows.forEach(r => {
      const tr = document.createElement("tr");
      if (r.seat === s.mySeat) tr.className = "me";
      const name = document.createElement("th");
      name.appendChild(AceFX.avatar(api.seatName(r.seat), r.seat, "sm"));
      name.append(api.seatName(r.seat));
      const t = (s.totals || [])[r.seat] || { total: 0 };
      const cell = (txt, cls, title) => { const c = document.createElement("td"); c.textContent = txt; if (cls) c.className = cls; if (title) c.title = title; return c; };
      tr.append(name, cell(t.total, "sc"),
        cell(r.acc == null ? "–" : r.acc + "%", r.acc === 100 ? "ok" : ""),
        cell(r.n ? fmt(r.loss) : "–", r.n && r.loss === best ? "ok" : ""),
        cell(r.luck == null ? "–" : (r.luck > 0 ? "+" : "") + r.luck, r.luck > 15 ? "lucky" : r.luck < -15 ? "unlucky" : ""));
      tb.appendChild(tr);
      if (r.worst) {
        const w = document.createElement("tr");
        w.className = "slip" + (r.seat === s.mySeat ? " me" : "");
        const td2 = document.createElement("td");
        td2.colSpan = 5;
        td2.textContent = `Biggest slip, round ${r.worst.round}: ${r.worst.what}. Best was ${r.worst.better} (−${fmt(r.worst.loss)}).`;
        w.appendChild(td2);
        tb.appendChild(w);
      }
    });
    tbl.appendChild(tb);
    box.appendChild(tbl);
  }

  // ---- The scorecard ----------------------------------------------------------------------------
  function td(cls, text) {
    const c = document.createElement("td");
    if (cls) c.className = cls;
    if (text != null) c.textContent = text;
    return c;
  }
  function drawCard(s, api) {
    const table = $("card");
    const cats = s.cats || [];
    const n = s.seats.length;
    table.style.setProperty("--cols", Math.max(1, n));
    table.classList.toggle("many", n > 4);
    table.innerHTML = "";
    const myTurn = api.inGame && s.turn === s.mySeat;
    const preview = api.inGame && s.dice && s.dice.length && !settling;
    const choices = preview ? s.can || {} : {};
    const showOdds = oddsOn && myTurn && preview && s.rollsLeft > 0;
    const od = showOdds ? odds(s) : null;

    const head = document.createElement("thead");
    const hr = document.createElement("tr");
    const corner = document.createElement("th");
    corner.className = "ad-corner";
    corner.innerHTML = s.started && !s.over ? `<span>Round</span><b>${s.round || 1}<small>/13</small></b>` : "<span>Scorecard</span>";
    hr.appendChild(corner);
    s.seats.forEach((x, i) => {
      const th = document.createElement("th");
      th.className = "ad-player" + (api.inGame && i === s.turn ? " turn" : "") + (i === s.mySeat ? " me" : "")
        + (s.over && (s.winners || []).includes(i) ? " won" : "") + (x.online ? "" : " away");
      th.style.setProperty("--av", AceFX.color(i));
      th.appendChild(AceFX.avatar(x.name, i, "sm"));
      const nm = document.createElement("span");
      nm.textContent = x.name;
      th.title = x.name;
      th.appendChild(nm);
      hr.appendChild(th);
    });
    head.appendChild(hr);
    table.appendChild(head);

    const body = document.createElement("tbody");
    const row = (cls, label, sub) => {
      const tr = document.createElement("tr");
      tr.className = cls || "";
      const th = document.createElement("th");
      th.scope = "row";
      th.innerHTML = `<span class="full">${label}</span><span class="short">${sub || label}</span>`;
      tr.appendChild(th);
      body.appendChild(tr);
      return tr;
    };
    const cards = s.cards || [];
    const tots = s.totals || [];
    const box = (tr, c) => {
      s.seats.forEach((x, i) => {
        const v = cards[i] ? cards[i][c.key] : null;
        const cell = td("ad-box" + (api.inGame && i === s.turn ? " turn" : ""));
        if (v != null) {
          cell.textContent = v;
          cell.classList.add(v ? "done" : "zero");
          if (popCell && popCell.seat === i && popCell.cat === c.key) cell.classList.add("pop");
        } else if (i === s.turn && preview) {
          if (c.key in choices) {
            const pts = choices[c.key];
            if (myTurn) {
              const b = document.createElement("button");
              b.type = "button";
              b.className = "ad-pick" + (pts ? "" : " nil") + (pts >= 25 || (c.upper && pts >= 3 * (cats.indexOf(c) + 1)) ? " good" : "");
              b.textContent = pts;
              b.title = `Score ${pts} in ${c.name}`;
              b.addEventListener("click", () => { b.disabled = true; api.send("score", { cat: c.key }); });
              cell.appendChild(b);
              const tip = coachTip(s);
              if (tip && tip.boxes && c.key in tip.boxes) {       // Coach: star on the best box, cost on the rest
                const cost = tip.boxes[c.key];
                const isBest = tip.best && tip.best.kind === "score" && tip.best.cat === c.key;
                if (isBest) b.classList.add("coach-best");
                b.title += isBest ? " (Coach: best pick)" : cost < .05 ? " (Coach: as good as the best)" : ` (Coach: costs ${fmt(cost)} points on average)`;
                if (!od) {
                  const sm = document.createElement("small");
                  sm.className = "ad-odds ad-cost" + (isBest ? " best" : cost < .05 ? " hi" : cost >= 8 ? " lo" : "");
                  sm.textContent = isBest ? "★ best" : cost < .05 ? "same" : "−" + fmt(cost);
                  cell.appendChild(sm);
                }
              }
              if (od && od[c.key] && !s.joker) {
                const o = od[c.key], sm = document.createElement("small");
                const chancey = ["three", "four", "house", "small", "large", "ace"].includes(c.key);
                sm.className = "ad-odds" + (chancey ? (o.p >= .5 ? " hi" : o.p < .1 ? " lo" : "") : "");
                sm.textContent = chancey ? (o.p >= .995 ? "100%" : o.p < .005 && o.p > 0 ? "<1%" : Math.round(o.p * 100) + "%") : "~" + o.avg.toFixed(o.avg < 10 ? 1 : 0);
                sm.title = chancey ? `Chance of making ${c.name} on your next roll, keeping the held dice`
                  : `Average score in ${c.name} after your next roll, keeping the held dice`;
                cell.appendChild(sm);
              }
            } else {
              cell.innerHTML = `<span class="ad-ghost${pts ? "" : " nil"}">${pts}</span>`;
            }
          } else {
            cell.innerHTML = '<span class="ad-ghost nil">–</span>';
            cell.title = "The joker rule says this one can't be used";
          }
        }
        tr.appendChild(cell);
      });
    };
    cats.filter(c => c.upper).forEach((c, k) => {
      const tr = row("up", mini(k + 1) + c.name, mini(k + 1));
      tr.firstChild.title = HINT[c.key];
      box(tr, c);
    });
    const sub = row("sum", "Top half", "Top");
    s.seats.forEach((x, i) => {
      const t = tots[i] || { upper: 0 };
      const card = cards[i] || {};
      const par = cats.filter(c => c.upper && card[c.key] != null).reduce((a, c, k) => a + 3 * (cats.indexOf(c) + 1), 0);
      const diff = t.upper - par;
      const cell = td("", "");
      cell.innerHTML = `${t.upper}<small class="${diff >= 0 ? "up" : "down"}">${par ? (diff >= 0 ? "+" : "") + diff : ""}</small>`;
      cell.title = `${t.upper} of ${s.bonusAt || 63} for the bonus (${diff >= 0 ? "+" : ""}${diff} against three of each)`;
      sub.appendChild(cell);
    });
    const bonus = row("bonus", `Bonus <small>63+ = ${s.bonus || 35}</small>`, "Bonus");
    s.seats.forEach((x, i) => {
      const t = tots[i] || { upper: 0, bonus: 0 };
      const card = cards[i] || {};
      const full = cats.filter(c => c.upper).every(c => card[c.key] != null);
      const cell = td(t.bonus ? "got" : full ? "zero" : "", t.bonus ? "+" + t.bonus : full ? "0" : "");
      if (!t.bonus && !full) cell.innerHTML = `<small class="need">${Math.max(0, (s.bonusAt || 63) - t.upper)}<i> to go</i></small>`;
      bonus.appendChild(cell);
    });
    cats.filter(c => !c.upper).forEach(c => {
      const tr = row("low" + (c.key === "ace" ? " acerow" : ""), c.name, SHORT[c.key]);
      tr.firstChild.title = HINT[c.key];
      box(tr, c);
    });
    if ((s.aces || []).some(a => a > 0)) {
      const extra = row("extra", `Extra ACEs <small>+${s.aceBonus || 100} each</small>`, "+ACE");
      s.seats.forEach((x, i) => extra.appendChild(td((s.aces[i] ? "got" : ""), s.aces[i] ? "+" + s.aces[i] * (s.aceBonus || 100) : "")));
    }
    const tot = row("total", "Total", "Total");
    const best = Math.max(0, ...tots.map(t => t.total || 0));
    s.seats.forEach((x, i) => {
      const t = tots[i] || { total: 0 };
      tot.appendChild(td(s.started && t.total === best && best > 0 ? "lead" : "", s.started ? t.total : ""));
    });
    table.appendChild(body);
  }

  // ---- Main render -----------------------------------------------------------------------------
  function render(s, api, fromSettle) {
    apiRef = api;
    latest = s;
    if (!slots.length) buildDice();
    const myTurn = api.inGame && s.turn === s.mySeat;
    if (window.AceTableVoice) {                       // Dec 27: start, your turn, your last roll, the end
      AceTableVoice.cue("started", s.started ? "on" : "off", s.started ? "game-start" : null);
      AceTableVoice.cue("myturn", myTurn && !s.over ? "me:" + s.turnN : "-", myTurn ? "your-turn" : null);
      AceTableVoice.cue("lastroll", myTurn && s.rollsLeft === 1 ? "l:" + s.turnN : "-", myTurn && s.rollsLeft === 1 ? "last-roll" : null);
      AceTableVoice.cue("over", s.over ? "over" : "on", s.over ? ((s.winners || []).includes(s.mySeat) ? "you-win" : "game-over") : null);
    }

    if (s.over || !s.started) coachAsked = "";
    // The Coach switch lives on the server (it only sends advice to you); turn it back on if you had it on last game.
    if (api.inGame && s.mySeat != null && !s.coachOn && localStorage.getItem("ace-dice-coach") === "1" && coachAsked !== s.turnN + ":" + s.seats.length) {
      coachAsked = s.turnN + ":" + s.seats.length;
      if (s.turnN === 0) api.send("coach", { on: true });
    }

    // Holds: take the server's copy unless it's my turn and I've been tapping (mine are newer).
    const hk = [s.turnN, s.rollN].join(":");
    if (!myTurn || hk !== heldKey) held = (s.held || [false, false, false, false, false]).slice();
    heldKey = hk;

    // A new roll: throw the dice that were rolled.
    if (s.started && lastRollN !== null && s.rollN !== lastRollN && s.dice && s.dice.length) {
      lastRollN = s.rollN;
      throwDice(s);
    } else if (!settling) {
      if (s.dice && s.dice.length) s.dice.forEach((v, i) => { if (v !== shownDice[i]) { shownDice[i] = v; face(i, v, false); } });
      lastRollN = s.started ? s.rollN : null;
    }
    if (!s.started) lastRollN = 0;
    $("tray").classList.toggle("idle", !(s.dice && s.dice.length));
    $("tray").classList.toggle("mine", !!myTurn);
    paintHeld(s);

    // A box just got filled: make it pop.
    if (s.last && lastScoreN !== null && s.last.n !== lastScoreN) {
      popCell = { seat: s.last.seat, cat: s.last.cat };
      AceFX.sound(s.last.score >= 25 ? "chime" : s.last.score ? "chip" : "buzz");
      // Dec 27: the host reacts to the big boxes and to a zero (a scratched box)
      if (window.AceTableVoice && s.last.cat !== "ace") {
        const big = { house: "full-house", small: "small-straight", large: "large-straight", four: "four-kind" }[s.last.cat];
        if (!s.last.score) AceTableVoice.say("scratch"); else if (big) AceTableVoice.say(big);
      }
      setTimeout(() => { popCell = null; }, 900);
    }
    lastScoreN = s.last ? s.last.n : 0;
    drawCard(s, api);
    drawRecords(s, api);
    drawCoach(s, api);
    drawReview(s, api);
    $("coachBtn").hidden = !api.inGame || s.mySeat == null;
    $("coachBtn").classList.toggle("on", !!s.coachOn);
    $("coachBtn").setAttribute("aria-pressed", !!s.coachOn);
    $("oddsBtn").hidden = !api.inGame || s.mySeat == null;
    $("oddsBtn").classList.toggle("on", oddsOn);
    $("oddsBtn").setAttribute("aria-pressed", oddsOn);

    // Rolls left and the button
    const left = s.started ? s.rollsLeft : 3;
    $("rollsLeft").querySelectorAll("i").forEach((p, k) => p.classList.toggle("on", api.inGame && k < left));
    const who = api.seatName(s.turn);
    const btn = $("rollBtn");
    btn.hidden = !api.inGame;
    const allHeld = s.dice && s.dice.length && held.every(Boolean);
    btn.disabled = !(myTurn && left > 0 && !settling && !allHeld);
    btn.textContent = !api.inGame ? "" : !myTurn ? `${who}'s turn`
      : left === 3 ? "Roll the dice" : left > 0 ? (allHeld ? "Let a die go to roll" : `Roll again (${left} left)`) : "Pick a box";
    const note = $("note");
    note.textContent = !api.inGame ? "" : settling ? ""
      : myTurn ? (left === 3 ? "Your turn. Roll, tap dice to hold them, then pick a box on your scorecard."
        : s.joker ? "Joker! Five of a kind with the ACE box already filled."
        : left > 0 ? "Tap dice to hold them and roll again, or tap a box to score." : "Out of rolls. Tap a box on your scorecard.")
      : (left === 3 ? `Waiting for ${who} to roll.` : `${who} is deciding${left ? ` (${left} roll${left === 1 ? "" : "s"} left)` : ""}.`);

    const tag = $("turnTag");
    tag.className = "ad-turn" + (myTurn ? " mine" : "");
    tag.replaceChildren();
    if (api.inGame) {
      tag.appendChild(AceFX.avatar(who, s.turn, "lg"));
      tag.append(myTurn ? "Your turn!" : `${who}'s turn`);
    } else if (s.over && s.started) {
      tag.append(s.result || "Game over");
    }

    if (!s.started) {
      api.status("ACE Dice", "Five dice, three rolls, thirteen boxes. Highest total wins.");
    } else if (s.over) {
      api.status((s.winners || []).length > 1 ? "It's a tie!" : `${api.seatName(s.winner)} wins`, s.result, "win");
    } else {
      api.status(myTurn ? "Your turn" : `${who}'s turn`, `Round ${s.round} of 13`, myTurn ? "go" : "");
    }
    api.hint("");
  }

  $("oddsBtn").addEventListener("click", () => {
    oddsOn = !oddsOn;
    localStorage.setItem("ace-dice-odds", oddsOn ? "1" : "0");
    if (latest && apiRef) render(latest, apiRef, true);
  });
  $("coachBtn").addEventListener("click", () => {
    if (!apiRef || !latest) return;
    const on = !latest.coachOn;
    localStorage.setItem("ace-dice-coach", on ? "1" : "0");     // remembered for your next game
    apiRef.send("coach", { on });
  });
  $("rollBtn").addEventListener("click", () => {
    if (!apiRef || !latest || settling) return;
    apiRef.send("roll", { held });
  });
  document.addEventListener("keydown", e => {
    if (!latest || !apiRef || e.target.closest("input, textarea, select")) return;
    if (/^[1-5]$/.test(e.key)) { toggleHold(+e.key - 1); e.preventDefault(); }
    else if (e.key === " " || e.key === "r" || e.key === "R") {
      if (!$("rollBtn").disabled && !$("rollBtn").hidden) { $("rollBtn").click(); e.preventDefault(); }
    }
  });

  AceRoom.start({
    game: "dice",
    title: "ACE Dice",
    blurb: "Five dice, three rolls, thirteen boxes. Hold the ones you like, chase straights and full houses, and hunt for an ACE: five of a kind. Highest total wins. 1 to 8 players, bots welcome.",
    players: "1 to 8 players. The leader can add bots.",
    canSkip: true,
    options: [
      { key: "bots", label: "Bots", choices: [["good", "Bots play well"], ["perfect", "Bots play perfectly"], ["easy", "Bots play casually"]] },
      { key: "dice", label: "Dice", choices: [["own", "Everyone rolls their own dice"], ["same", "Same dice: hold the same, roll the same"]] },
      { key: "away", label: "Someone away", choices: [["120", "The house plays their go after 2 min"], ["60", "After 1 minute"], ["300", "After 5 minutes"], ["off", "Always wait for everyone"]] },
    ],
    myTurn: s => s.turn === s.mySeat,
    iWon: s => (s.winners || []).includes(s.mySeat),
    seatTag: (i, s) => s.started && s.totals ? `${s.totals[i].total} pts` : "",
    rules: `<ol>
      <li>On your turn roll all five dice. Tap any dice to <b>hold</b> them, then roll the rest again. You get up to <b>three rolls</b>.</li>
      <li>Then score your dice in <b>one empty box</b> on your scorecard (you can stop after any roll). The card shows what your dice would score in every box. If nothing fits, you have to put a 0 somewhere.</li>
      <li><b>Top half:</b> Ones to Sixes score the total of that number. Get <b>63 or more</b> (three of each) and you get a <b>35 point bonus</b>.</li>
      <li><b>Bottom half:</b> Three and Four of a kind score all five dice. Full house (3 + 2) 25. Small straight (4 in a row) 30. Large straight (5 in a row) 40. <b>ACE</b> (five of a kind) 50. Chance scores all five dice, anything goes.</li>
      <li><b>Extra ACEs:</b> roll five of a kind again after scoring 50 in the ACE box and you get <b>+100</b>. It also works as a joker: it must go in the matching top box if that's empty, otherwise any bottom box scores in full (even the straights), otherwise a 0 in a top box.</li>
      <li>Everyone fills all 13 boxes, one per turn. Highest total wins. Keys on a PC: <b>1</b> to <b>5</b> hold dice, <b>Space</b> rolls.</li>
      <li><b>Odds</b> (your own switch, nobody else sees it): your scorecard shows the chance of making each bottom box on your next roll with the dice you're holding, and the average you'd get in the others. Change your holds and the numbers change.</li>
      <li><b>Coach</b> (also just yours): on your turn it shows the perfect play for your dice. The dice it would hold glow, the best box gets a ★ and every other box shows how many points it costs on average. It plays for the highest average score, the same maths as the perfect bots.</li>
      <li>After every game, <b>How everyone played</b> checks each hold and box against perfect play: how often you were spot on, how many points your picks gave away, your biggest slip, and luck (your score against what your picks would average).</li>
      <li><b>Same dice</b> (leader's option): everyone's rolls come from the same shared dice each round, so if you hold what someone else held, you roll what they rolled. Luck mostly cancels out and the better decisions win.</li>
      <li>Every finished game goes on the <b>hall of fame</b> (best scores ever, and your own best and average). Bots don't count.</li>
    </ol>`,
    render: (s, api) => render(s, api, false),
  });
})();

// ACE Casino craps: one shooter, everyone bets on their dice.
// The layout follows a real table: Don't Come + the six numbers along the top (click a number to place it; come
// bets that travel there sit in its bottom corner, don't come bets at the top), the dice and the middle bets,
// then Come, the Field, Don't Pass (+ lay odds) and the Pass Line (+ odds).
Casino.register("craps", {
  mount(root, ctx) {
    "use strict";
    const POINTS = [4, 5, 6, 8, 9, 10];
    const PLACE = { 4: "9 to 5", 10: "9 to 5", 5: "7 to 5", 9: "7 to 5", 6: "7 to 6", 8: "7 to 6" };
    const MULT = { 4: 3, 10: 3, 5: 4, 9: 4, 6: 5, 8: 5 };
    const word = n => n === 6 ? "SIX" : n === 9 ? "NINE" : String(n);
    const die = n => `<div class="die" data-n="${n}">${"<i></i>".repeat(9)}</div>`;
    const label = k => {
      const base = { pass: "Pass Line", dontpass: "Don't Pass", odds: "Pass Odds", dpodds: "Lay Odds", come: "Come", dontcome: "Don't Come",
        field: "Field", any7: "Any 7", anycraps: "Any Craps", yo: "Yo 11" }[k];
      if (base) return base;
      const m = /^(hard|place|codds|dcodds|come|dc)(\d+)$/.exec(k);
      return m ? { hard: "Hard ", place: "Place ", codds: "Odds on Come ", dcodds: "Lay on Don't Come ", come: "Come ", dc: "Don't Come " }[m[1]] + m[2] : k;
    };
    root.stage.classList.add("felt", "cr-felt");
    root.stage.innerHTML = `
      <div class="cr">
        <div class="cr-top">
          <button class="cr-spot dc" data-k="dontcome" type="button"><b>Don't<br>Come</b><small>bar 12</small></button>
          <div class="cr-points">${POINTS.map(n => `<div class="cr-pt" data-p="${n}">
            <button class="cr-spot place" data-k="place${n}" type="button" title="Place the ${n}: pays ${PLACE[n]}, stays up after a win"><b>${word(n)}</b><small>place ${PLACE[n]}</small></button>
            <button class="cr-spot podds" data-k="codds${n}" type="button" hidden title="Odds on your Come bet on ${n} (up to ${MULT[n]}x)">+ Odds</button>
            <button class="cr-spot podds lay" data-k="dcodds${n}" type="button" hidden title="Lay odds on your Don't Come bet on ${n} (up to 6x)">+ Lay</button>
          </div>`).join("")}</div>
        </div>
        <div class="cr-mid">
          <div class="cr-dice-box">
            <div class="cr-shooter"></div>
            <div class="dice">${die(6)}${die(6)}</div>
            <div class="cr-total"></div>
          </div>
          <div class="cr-props">
            <button class="cr-spot prop" data-k="any7" type="button"><b>Any 7</b><small>4 to 1</small></button>
            <div class="cr-hard">
              ${[[6, 3], [8, 4], [4, 2], [10, 5]].map(([n, d]) => `<button class="cr-spot prop hard" data-k="hard${n}" type="button">
                <span class="mini-dice">${die(d)}${die(d)}</span><b>Hard ${n}</b><small>${n === 4 || n === 10 ? "7" : "9"} to 1</small></button>`).join("")}
            </div>
            <div class="cr-row2">
              <button class="cr-spot prop" data-k="anycraps" type="button"><b>Any craps</b><small>2·3·12 · 7 to 1</small></button>
              <button class="cr-spot prop" data-k="yo" type="button"><b>Yo 11</b><small>15 to 1</small></button>
            </div>
          </div>
        </div>
        <button class="cr-spot come" data-k="come" type="button"><b>COME</b><small>once a point is on · 7 or 11 wins, then the bet moves to its number</small></button>
        <button class="cr-spot field" data-k="field" type="button">
          <span class="fnums"><i class="dbl">2</i>3·4·9·10·11<i class="trp">12</i></span><b>FIELD</b><small>2 pays double · 12 pays triple</small></button>
        <div class="cr-passrow">
          <button class="cr-spot dont" data-k="dontpass" type="button"><b>Don't Pass Bar</b><small>12 is a push</small></button>
          <button class="cr-spot odds lay" data-k="dpodds" type="button"><b>Lay odds</b><small>true odds · up to 6x</small></button>
        </div>
        <div class="cr-passrow">
          <button class="cr-spot pass" data-k="pass" type="button"><b>PASS LINE</b><small>7 or 11 wins on the come-out · then hit the point before a 7</small></button>
          <button class="cr-spot odds" data-k="odds" type="button"><b>Odds</b><small>true odds · 3-4-5x</small></button>
        </div>
        <div class="layer"></div>
        <div class="cr-foot"><div class="hist cr-hist"></div><div class="cr-stats"></div></div>
      </div>`;
    root.stage.querySelector(".status")?.remove();
    const status = document.createElement("div");
    status.className = "status";
    root.stage.append(status);
    const table = root.stage.querySelector(".cr");
    const layer = table.querySelector(".layer");
    table.addEventListener("click", e => {
      const b = e.target.closest(".cr-spot");
      if (!b || b.disabled) return;
      ctx.toss(b);
      ctx.send("bet", { key: b.dataset.k, amount: ctx.chip });
    });
    // Right-click (or long-press menu) on a bet takes just that one down.
    table.addEventListener("contextmenu", e => {
      const b = e.target.closest(".cr-spot");
      if (!b || !last || !last.mine[b.dataset.k]) return;
      e.preventDefault();
      ctx.send("clear", { key: b.dataset.k });
    });
    // Where each bet's chips sit: [x, y] in px inside the table (+ a class for the small chips on the numbers).
    const place = k => {
      const at = (el, fx, fy, cls) => { const r = Casino.rect(el, table); return [r.l + r.w * fx + "px", r.t + r.h * fy + "px", cls]; };
      const m = /^(place|come|codds|dc|dcodds)(\d+)$/.exec(k);
      if (m) {
        const box = table.querySelector(`.cr-pt[data-p="${m[2]}"]`);
        if (!box) return null;
        return at(box, ...{ place: [0.66, 0.36], come: [0.18, 0.72], codds: [0.38, 0.72], dc: [0.18, 0.28], dcodds: [0.38, 0.28] }[m[1]], "sm");
      }
      const el = table.querySelector(`[data-k="${k}"]`);
      if (!el) return null;
      // Chips sit to the side of a bet's name, never on it: the long lines on the right, the small one-roll and
      // hardway boxes in their top-right corner (the name and the dice stay readable with a bet on).
      if (["pass", "dontpass", "field", "come"].includes(k)) return at(el, 0.82, 0.5);
      if (/^hard/.test(k)) return at(el, 0.88, 0.16);
      if (el.closest(".cr-props")) return at(el, 0.86, 0.5);
      return at(el, 0.5, 0.5);
    };

    root.dock.innerHTML = `
      <div class="group"><div class="tmr"></div><div class="mybets"><small class="muted">On the table</small><b>$0</b></div></div>
      <div class="group chips-row"></div>
      <div class="group"><button class="btn ghost" data-a="clear" type="button" title="Take down every bet that's allowed to come off (right-click a bet for just that one)">Take down</button>
        <button class="btn big red" data-a="roll" type="button">Roll</button></div>
      <p class="hint"></p>`;
    const t = ctx.timer(root.dock.querySelector(".tmr"));
    const rack = ctx.rack(root.dock.querySelector(".chips-row"));
    root.dock.querySelector('[data-a="clear"]').onclick = () => ctx.send("clear");
    root.dock.querySelector('[data-a="roll"]').onclick = () => ctx.send("roll");

    const dice = [...table.querySelectorAll(".cr-dice-box .die")];
    let rolledAt = -1, resultFor = -1, last = null;
    // Dec 27: what the stickman calls when the dice land (lines in ../voice/lines.json, silent until recorded).
    // Come-out: 7 or 11 win, 2 / 3 / 12 are craps, anything else sets the point. With a point on: 7 is a seven-out,
    // the point is a winner, anything else is just called.
    function stickCall(total, point) {
      if (point) return total === 7 ? "cr-seven-out" : total === point ? "cr-point-hit" : "cr-" + total;
      if (total === 7 || total === 11) return "cr-natural-" + total;
      if (total === 2 || total === 3 || total === 12) return "cr-craps-" + total;
      return "cr-point-" + total;
    }

    function render(s, prev) {
      last = s;
      const mine = s.mine || {}, room = s.oddsRoom || {}, fixed = new Set(s.fixed || []);
      const staked = Object.values(mine).reduce((a, b) => a + b, 0);
      const comeout = !s.point;
      rack.draw(s.balance);
      root.dock.querySelector(".mybets b").textContent = ctx.money(staked);
      const roll = root.dock.querySelector('[data-a="roll"]');
      roll.disabled = !(s.phase === "bets" && s.iShoot);
      roll.textContent = s.iShoot ? "Roll the dice" : s.shooterName ? `${s.shooterName} rolls` : "Roll";
      const canDown = Object.keys(mine).some(k => !fixed.has(k));
      root.dock.querySelector('[data-a="clear"]').disabled = !canDown || s.phase === "roll";
      t.set(s.phase === "bets" ? s.left : null, s.duration);
      table.classList.toggle("comeout", comeout);
      table.querySelectorAll(".cr-pt").forEach(p => {
        const n = Number(p.dataset.p);
        p.classList.toggle("on", n === s.point);
        const co = p.querySelector('[data-k^="codds"]'), lay = p.querySelector('[data-k^="dcodds"]');
        co.hidden = !mine["come" + n];
        co.disabled = !room["codds" + n];
        lay.hidden = !mine["dc" + n];
        lay.disabled = !room["dcodds" + n];
        p.classList.toggle("off", comeout && !!(mine["place" + n] || mine["codds" + n]));
      });
      const spot = k => table.querySelector(`[data-k="${k}"]`);
      spot("pass").disabled = !comeout;
      spot("dontpass").disabled = !comeout;
      spot("come").disabled = comeout;
      spot("dontcome").disabled = comeout;
      spot("odds").disabled = !room.odds;
      spot("dpodds").disabled = !room.dpodds;
      spot("odds").querySelector("small").textContent = room.odds ? `up to ${ctx.money(room.odds)} more` : s.point && mine.pass ? "at the most" : "true odds · 3-4-5x";
      spot("dpodds").querySelector("small").textContent = room.dpodds ? `up to ${ctx.money(room.dpodds)} more` : s.point && mine.dontpass ? "at the most" : "true odds · up to 6x";
      table.querySelectorAll(".hard").forEach(h => h.classList.toggle("off", comeout && !!mine[h.dataset.k]));
      table.querySelector(".cr-shooter").innerHTML = s.shooterName
        ? `<small>Shooter</small><b>${ctx.esc(s.shooterName)}${s.iShoot ? " (you)" : ""}</b>` : `<small>No shooter yet</small><b>Bet to get the dice</b>`;
      status.textContent = s.phase === "roll" ? "Dice are rolling…"
        : s.point ? `The point is ${s.point}` : s.phase === "open" ? "Coming out · place your bets" : "Coming out";
      const hint = root.dock.querySelector(".hint");
      hint.textContent = s.phase === "roll" ? ""
        : comeout && Object.keys(mine).some(k => /^(place|hard|codds)/.test(k)) ? "Place bets, hardways and come odds are off on the come-out roll."
        : s.point && mine.pass && room.odds ? `Back your Pass bet with odds: they pay true odds, no house edge.`
        : s.point && !Object.keys(mine).length ? "A point's on: bet Come, Don't Come or place a number." : "";
      ctx.holdBalance(s.phase === "roll");
      if (s.phase === "roll" && rolledAt !== s.rolls) {
        rolledAt = s.rolls;
        dice.forEach(d => { d.classList.remove("land"); d.classList.add("rolling"); });
        ctx.FX.sound("roll");
        table.querySelector(".cr-total").textContent = "";
        const land = Math.max(400, (s.left - 0.4) * 1000);
        const pointBefore = prev ? prev.point : null;     // the point as it stood when the dice left the hand
        setTimeout(() => {
          dice.forEach((d, i) => { d.classList.remove("rolling"); d.dataset.n = s.dice[i]; void d.offsetWidth; d.classList.add("land"); });
          table.querySelector(".cr-total").textContent = s.dice[0] + s.dice[1];
          ctx.FX.sound("flick");
          if (window.AceTableVoice) AceTableVoice.say(stickCall(s.dice[0] + s.dice[1], pointBefore), { now: true });   // Dec 27
        }, land);
      } else if (s.phase !== "roll" && s.dice) {
        dice.forEach((d, i) => { d.classList.remove("rolling"); d.dataset.n = s.dice[i]; });
        table.querySelector(".cr-total").textContent = s.dice[0] + s.dice[1];
      }
      if (prev && prev.phase === "roll" && s.phase !== "roll" && resultFor !== s.rolls) {
        resultFor = s.rolls;
        const r = s.myResult;
        if (r && (r.won.length || r.lost.length)) {
          const decided = Object.values(prev.mine || {}).reduce((a, b) => a + b, 0) - staked;
          const net = r.back - Math.max(0, decided);
          if (net > 0) ctx.pop("+" + ctx.money(net), r.won.join(" · "), net >= 1000 ? "big" : true);
          else if (net < 0) ctx.pop(ctx.money(net), r.lost.join(" · ") || "Lost", false);
        }
        if (r && r.moved && r.moved.length) ctx.toast(r.moved.join(", ") + ".");
      }
      root.stage.querySelector(".cr-hist").innerHTML = `<small class="muted">Rolls</small>` +
        s.history.map(d => `<span class="h ${d[0] + d[1] === 7 ? "red" : ""}">${d[0] + d[1]}</span>`).join("");
      drawStats(s.stats);
      Casino.drawBets(layer, s, ctx, place);
    }
    // How the dice have fallen at this table: a bar per total, this shooter's rolls and the longest hand.
    let statsKey = "";
    function drawStats(st) {
      if (!st) return;
      const key = JSON.stringify(st);
      if (key === statsKey) return;
      statsKey = key;
      const tot = st.totals.slice(2), n = tot.reduce((a, b) => a + b, 0), top = Math.max(1, ...tot);
      table.querySelector(".cr-stats").innerHTML = n ? `<div class="bars" title="Every roll at this table since it opened">${tot.map((c, i) =>
        `<span class="${i + 2 === 7 ? "seven" : ""}" title="${i + 2}: ${c} (${Math.round(c / n * 100)}%)"><i style="height:${Math.round(c / top * 100)}%"></i><small>${i + 2}</small></span>`).join("")}</div>
        <div class="nums"><span><small>Rolls</small><b>${n}</b></span><span><small>This shooter</small><b>${st.now}</b></span><span><small>Longest hand</small><b>${Math.max(st.best, st.now)}</b></span></div>` : "";
    }
    return { render };
  },
});

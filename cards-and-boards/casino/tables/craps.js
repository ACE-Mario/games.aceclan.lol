// ACE Casino craps: one shooter, everyone bets on their dice.
Casino.register("craps", {
  mount(root, ctx) {
    "use strict";
    const die = n => `<div class="die" data-n="${n}">${"<i></i>".repeat(9)}</div>`;
    root.stage.classList.add("felt", "cr-felt");
    root.stage.innerHTML = `
      <div class="cr">
        <div class="cr-points">${[4, 5, 6, 8, 9, 10].map(n => `<div class="cr-pt" data-p="${n}"><b>${n === 6 ? "SIX" : n === 9 ? "NINE" : n}</b></div>`).join("")}</div>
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
        <button class="cr-spot field" data-k="field" type="button">
          <span class="fnums"><i class="dbl">2</i>3·4·9·10·11<i class="trp">12</i></span><b>FIELD</b><small>2 pays double · 12 pays triple</small></button>
        <button class="cr-spot dont" data-k="dontpass" type="button"><b>Don't Pass Bar</b><small>12 is a push</small></button>
        <div class="cr-passrow">
          <button class="cr-spot pass" data-k="pass" type="button"><b>PASS LINE</b><small>7 or 11 wins on the come-out · then hit the point before a 7</small></button>
          <button class="cr-spot odds" data-k="odds" type="button"><b>Odds</b><small>true odds · up to 3x</small></button>
        </div>
        <div class="layer"></div>
        <div class="hist cr-hist"></div>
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
    const place = k => {
      const el = table.querySelector(`[data-k="${k}"]`);
      if (!el) return null;
      const br = table.getBoundingClientRect(), r = el.getBoundingClientRect();
      const fx = k === "pass" || k === "dontpass" || k === "field" ? 0.82 : 0.5;
      return [r.left - br.left + r.width * fx + "px", r.top - br.top + r.height / 2 + "px"];
    };

    root.dock.innerHTML = `
      <div class="group"><div class="tmr"></div><div class="mybets"><small class="muted">On the table</small><b>$0</b></div></div>
      <div class="group chips-row"></div>
      <div class="group"><button class="btn ghost" data-a="clear" type="button">Take down</button>
        <button class="btn big red" data-a="roll" type="button">Roll</button></div>`;
    const t = ctx.timer(root.dock.querySelector(".tmr"));
    const rack = ctx.rack(root.dock.querySelector(".chips-row"));
    root.dock.querySelector('[data-a="clear"]').onclick = () => ctx.send("clear");
    root.dock.querySelector('[data-a="roll"]').onclick = () => ctx.send("roll");

    const dice = [...table.querySelectorAll(".cr-dice-box .die")];
    let rolledAt = -1, resultFor = -1;
    function render(s, prev) {
      const staked = Object.values(s.mine || {}).reduce((a, b) => a + b, 0);
      rack.draw(s.balance);
      root.dock.querySelector(".mybets b").textContent = ctx.money(staked);
      const roll = root.dock.querySelector('[data-a="roll"]');
      roll.disabled = !(s.phase === "bets" && s.iShoot);
      roll.textContent = s.iShoot ? "Roll the dice" : s.shooterName ? `${s.shooterName} rolls` : "Roll";
      root.dock.querySelector('[data-a="clear"]').disabled = !staked || s.phase === "roll";
      t.set(s.phase === "bets" ? s.left : null, s.duration);
      table.querySelectorAll(".cr-pt").forEach(p => p.classList.toggle("on", Number(p.dataset.p) === s.point));
      table.querySelector('[data-k="pass"]').disabled = !!s.point;
      table.querySelector('[data-k="dontpass"]').disabled = !!s.point;
      table.querySelector('[data-k="odds"]').disabled = !s.point || !(s.mine && s.mine.pass);
      table.querySelector(".cr-shooter").innerHTML = s.shooterName
        ? `<small>Shooter</small><b>${ctx.esc(s.shooterName)}${s.iShoot ? " (you)" : ""}</b>` : `<small>No shooter yet</small><b>Bet to get the dice</b>`;
      status.textContent = s.phase === "roll" ? "Dice are rolling…"
        : s.point ? `The point is ${s.point}` : s.phase === "open" ? "Coming out · place your bets" : "Coming out";
      ctx.holdBalance(s.phase === "roll");
      if (s.phase === "roll" && rolledAt !== s.rolls) {
        rolledAt = s.rolls;
        dice.forEach(d => { d.classList.remove("land"); d.classList.add("rolling"); });
        ctx.FX.sound("roll");
        table.querySelector(".cr-total").textContent = "";
        const land = Math.max(400, (s.left - 0.4) * 1000);
        setTimeout(() => {
          dice.forEach((d, i) => { d.classList.remove("rolling"); d.dataset.n = s.dice[i]; void d.offsetWidth; d.classList.add("land"); });
          table.querySelector(".cr-total").textContent = s.dice[0] + s.dice[1];
          ctx.FX.sound("flick");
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
      }
      root.stage.querySelector(".cr-hist").innerHTML = `<small class="muted">Rolls</small>` +
        s.history.map(d => `<span class="h ${d[0] + d[1] === 7 ? "red" : ""}">${d[0] + d[1]}</span>`).join("");
      Casino.drawBets(layer, s, ctx, place);
    }
    return { render };
  },
});

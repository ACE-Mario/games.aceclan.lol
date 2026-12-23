// ACE Casino roulette: the wheel on the left, the betting layout on the right. Click a number for a straight bet,
// a line between numbers for a split, a corner for four numbers, the bottom edge of a column for a street.
Casino.register("roulette", {
  mount(root, ctx) {
    "use strict";
    const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
    const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
    const colour = n => n === 0 ? "green" : REDS.has(n) ? "red" : "black";
    const N = WHEEL.length, STEP = 360 / N;

    // ---- Wheel (SVG) ---------------------------------------------------------------------------
    const pt = (r, deg) => [150 + r * Math.sin(deg * Math.PI / 180), 150 - r * Math.cos(deg * Math.PI / 180)];
    let pockets = "", labels = "";
    WHEEL.forEach((n, i) => {
      const a = i * STEP - STEP / 2, b = a + STEP;
      const [x1, y1] = pt(132, a), [x2, y2] = pt(132, b), [x3, y3] = pt(96, b), [x4, y4] = pt(96, a);
      const fill = n === 0 ? "#16934f" : REDS.has(n) ? "#c8102e" : "#141419";
      pockets += `<path d="M${x1} ${y1}A132 132 0 0 1 ${x2} ${y2}L${x3} ${y3}A96 96 0 0 0 ${x4} ${y4}Z" fill="${fill}" stroke="#d9b45a" stroke-width=".8"/>`;
      const [tx, ty] = pt(118, i * STEP);
      labels += `<text x="${tx}" y="${ty}" transform="rotate(${i * STEP} ${tx} ${ty})" text-anchor="middle" dominant-baseline="central">${n}</text>`;
    });
    const spokes = [0, 45, 90, 135].map(d => `<rect x="146" y="72" width="8" height="156" rx="4" fill="url(#rlGold)" transform="rotate(${d} 150 150)"/>`).join("");
    root.stage.classList.add("felt");
    root.stage.innerHTML = `
      <div class="rl">
        <div class="rl-wheel">
          <svg viewBox="0 0 300 300" aria-label="Roulette wheel">
            <defs>
              <radialGradient id="rlWood"><stop offset=".7" stop-color="#5a2e0e"/><stop offset="1" stop-color="#2a1305"/></radialGradient>
              <linearGradient id="rlGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0c2"/><stop offset=".5" stop-color="#d9a83f"/><stop offset="1" stop-color="#7a5212"/></linearGradient>
            </defs>
            <circle cx="150" cy="150" r="149" fill="url(#rlWood)"/>
            <circle cx="150" cy="150" r="140" fill="#1a0c03" stroke="#d9b45a" stroke-width="2"/>
            <g class="rl-spin">${pockets}<g class="rl-nums">${labels}</g>
              <circle cx="150" cy="150" r="96" fill="#6d4a10"/><circle cx="150" cy="150" r="84" fill="url(#rlWood)" stroke="#d9b45a"/>
              ${spokes}<circle cx="150" cy="150" r="20" fill="url(#rlGold)" stroke="#6d4a10"/><circle cx="150" cy="150" r="7" fill="#fff4d0"/></g>
            <g class="rl-ball"><circle class="ball" cx="150" cy="14" r="6.5" fill="#fbfbfb" stroke="#999" stroke-width=".8"/></g>
          </svg>
          <div class="rl-last"></div>
        </div>
        <div class="rl-board-wrap">
          <div class="rl-board"></div>
          <div class="hist rl-hist"></div>
        </div>
      </div>`;
    const spin = root.stage.querySelector(".rl-spin");
    const ball = root.stage.querySelector(".rl-ball");
    const ballDot = root.stage.querySelector(".ball");
    let wheelAngle = 0;

    // ---- Betting layout ------------------------------------------------------------------------------
    const board = root.stage.querySelector(".rl-board");
    let html = `<div class="cell zero green" data-n="0" style="grid-row:1/4;grid-column:1">0</div>`;
    for (let n = 1; n <= 36; n++) {
      const col = Math.floor((n - 1) / 3) + 2, row = 3 - ((n - 1) % 3);
      html += `<div class="cell num ${colour(n)}" data-n="${n}" style="grid-row:${row};grid-column:${col}"><span>${n}</span></div>`;
    }
    for (let r = 1; r <= 3; r++) html += `<div class="cell out" data-k="col${4 - r}" style="grid-row:${r};grid-column:14">2 to 1</div>`;
    ["1st 12", "2nd 12", "3rd 12"].forEach((t, i) => { html += `<div class="cell out" data-k="dozen${i + 1}" style="grid-row:4;grid-column:${2 + i * 4}/span 4">${t}</div>`; });
    [["low", "1 to 18"], ["even", "Even"], ["red", "<i class=\"dia red\"></i>"], ["black", "<i class=\"dia black\"></i>"], ["odd", "Odd"], ["high", "19 to 36"]]
      .forEach(([k, t], i) => { html += `<div class="cell out" data-k="${k}" style="grid-row:5;grid-column:${2 + i * 2}/span 2">${t}</div>`; });
    board.innerHTML = html + `<div class="layer"></div>`;
    const layer = board.querySelector(".layer");

    const key = nums => "n:" + [...nums].sort((a, b) => a - b).join("-");
    function betAt(cell, e) {
      if (cell.dataset.k) return cell.dataset.k;
      const n = Number(cell.dataset.n);
      if (n === 0) return key([0]);
      const r = cell.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      const top = n % 3 === 0, bottom = n % 3 === 1, first = n <= 3;
      const E = 0.24;
      if (bottom && fy > 1 - E) {
        if (first && fx < E) return key([0, 1, 2, 3]);
        if (fx > 1 - E && n <= 31) return key([n, n + 1, n + 2, n + 3, n + 4, n + 5]);
        return key([n, n + 1, n + 2]);
      }
      if (!top && fy < E && fx > 1 - E && n <= 32) return key([n, n + 1, n + 3, n + 4]);
      if (!top && fy < E && first && fx < E) return key([0, n, n + 1]);
      if (!top && fy < E) return key([n, n + 1]);
      if (fx > 1 - E && n <= 33) return key([n, n + 3]);
      if (fx < E && first) return key([0, n]);
      return key([n]);
    }
    board.addEventListener("click", e => {
      const cell = e.target.closest(".cell");
      if (!cell) return;
      const k = betAt(cell, e);
      ctx.toss(cell);
      ctx.send("bet", { key: k, amount: ctx.chip });
    });
    // Show which bet a click would make as the mouse moves over the layout.
    board.addEventListener("mousemove", e => {
      const cell = e.target.closest(".cell");
      board.querySelectorAll(".hot").forEach(c => c.classList.remove("hot"));
      if (!cell) return;
      const k = betAt(cell, e);
      if (k.startsWith("n:")) k.slice(2).split("-").forEach(n => board.querySelector(`[data-n="${n}"]`)?.classList.add("hot"));
      else hotOutside(k);
    });
    board.addEventListener("mouseleave", () => board.querySelectorAll(".hot").forEach(c => c.classList.remove("hot")));
    function hotOutside(k) {
      board.querySelector(`[data-k="${k}"]`)?.classList.add("hot");
      for (let n = 1; n <= 36; n++) if (wins(k, n)) board.querySelector(`[data-n="${n}"]`).classList.add("hot");
    }
    function wins(k, n) {
      if (!n) return false;
      return { red: REDS.has(n), black: !REDS.has(n), odd: n % 2 === 1, even: n % 2 === 0, low: n <= 18, high: n >= 19,
        dozen1: n <= 12, dozen2: n > 12 && n <= 24, dozen3: n > 24, col1: n % 3 === 1, col2: n % 3 === 2, col3: n % 3 === 0 }[k];
    }
    // Where a bet's chips sit, as [x, y] in px inside the board.
    function place(k) {
      const br = board.getBoundingClientRect();
      const box = el => { const r = el.getBoundingClientRect(); return { l: r.left - br.left, t: r.top - br.top, w: r.width, h: r.height }; };
      if (!k.startsWith("n:")) {
        const el = board.querySelector(`[data-k="${k}"]`);
        if (!el) return null;
        const b = box(el);
        return [b.l + b.w / 2 + "px", b.t + b.h / 2 + "px"];
      }
      const nums = k.slice(2).split("-").map(Number);
      const cells = nums.filter(n => n > 0).map(n => box(board.querySelector(`[data-n="${n}"]`)));
      if (!cells.length) { const z = box(board.querySelector('[data-n="0"]')); return [z.l + z.w / 2 + "px", z.t + z.h / 2 + "px"]; }
      let x = cells.reduce((a, c) => a + c.l + c.w / 2, 0) / cells.length;
      let y = cells.reduce((a, c) => a + c.t + c.h / 2, 0) / cells.length;
      if (nums.includes(0)) x = cells[0].l;
      if ((nums.length === 3 && !nums.includes(0)) || nums.length === 6) y = Math.max(...cells.map(c => c.t + c.h));
      if (nums.length === 4 && nums.includes(0)) y = Math.max(...cells.map(c => c.t + c.h));
      return [x + "px", y + "px"];
    }

    const ui = Casino.roundUI(root, ctx, { goLabel: "Spin now", spinWord: "No more bets",
      resultText: o => o.n == null ? "" : `${o.n} ${o.colour}` });

    // ---- Spin ----------------------------------------------------------------------------------------
    function spinTo(o, seconds) {
      const target = -o.pocket * STEP;
      const turns = seconds > 1 ? 4 : 0;
      const from = wheelAngle;
      let to = target - 360 * turns;
      while (to > from - 360 * turns) to -= 360;
      wheelAngle = to % 360;
      const ms = Math.max(200, seconds * 1000);
      spin.animate([{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }],
        { duration: ms, easing: "cubic-bezier(.15,.55,.25,1)", fill: "forwards" });
      // The ball runs the other way round the rim, then drops into the pocket that ends at the top.
      ball.animate([{ transform: "rotate(0deg)" }, { transform: `rotate(${360 * (turns + 3)}deg)` }],
        { duration: ms, easing: "cubic-bezier(.1,.6,.2,1)", fill: "forwards" });
      ballDot.animate([{ transform: "translateY(0)" }, { transform: "translateY(0)", offset: .7 }, { transform: "translateY(12px)", offset: .85 },
        { transform: "translateY(8px)", offset: .92 }, { transform: "translateY(20px)" }], { duration: ms, fill: "forwards" });
      if (seconds > 1) ctx.FX.sound("roll");
    }
    function settle(o) {
      wheelAngle = (-o.pocket * STEP) % 360;
      spin.getAnimations().forEach(a => a.cancel());
      ball.getAnimations().forEach(a => a.cancel());
      ballDot.getAnimations().forEach(a => a.cancel());
      spin.style.transform = `rotate(${wheelAngle}deg)`;
      ballDot.style.transform = "translateY(20px)";
    }

    const onResize = () => last && Casino.drawBets(layer, last, ctx, place);
    window.addEventListener("resize", onResize);
    let last = null;
    function render(s, prev) {
      last = s;
      const r = ui.render(s, prev);
      if (r.spinning && s.outcome) spinTo(s.outcome, r.entering ? Math.min(0.3, s.left) : Math.max(0.5, s.left - 1.2));
      else if (r.entering && s.outcome) settle(s.outcome);
      if (s.phase === "open" && prev && prev.phase === "result") ballDot.style.transform = "";
      board.querySelectorAll(".cell.won").forEach(c => c.classList.remove("won"));
      const lastBox = root.stage.querySelector(".rl-last");
      if (s.phase === "result" && s.outcome) {
        board.querySelector(`[data-n="${s.outcome.n}"]`).classList.add("won");
        lastBox.innerHTML = `<b class="${s.outcome.colour}">${s.outcome.n}</b>`;
        lastBox.hidden = false;
      } else lastBox.hidden = true;
      root.stage.querySelector(".rl-hist").innerHTML = `<small class="muted">Last spins</small>` +
        s.history.map(h => `<span class="h ${h.colour}">${h.n}</span>`).join("");
      Casino.drawBets(layer, s, ctx, place);
    }
    return { render, leave: () => { window.removeEventListener("resize", onResize); } };
  },
});

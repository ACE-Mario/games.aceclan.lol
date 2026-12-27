// ACE Casino money wheel: 54 segments, bet on the number you think the pointer stops on.
Casino.register("wheel", {
  mount(root, ctx) {
    "use strict";
    const PAYS = { "1": 1, "2": 2, "5": 5, "10": 10, "20": 20, ace: 40, crown: 40 };
    const LOOK = {
      "1": { fill: "#e9e2d0", ink: "#1b1b22", label: "$1" }, "2": { fill: "#3e7bfa", ink: "#fff", label: "$2" },
      "5": { fill: "#2fc178", ink: "#04210f", label: "$5" }, "10": { fill: "#d93a40", ink: "#fff", label: "$10" },
      "20": { fill: "#7c3aed", ink: "#fff", label: "$20" }, ace: { fill: "#f0c560", ink: "#3a1505", label: "ACE" },
      crown: { fill: "#ff4fa0", ink: "#fff", label: "♛" },
    };
    const SEG = 360 / 54;
    const pt = (r, deg) => [200 + r * Math.sin(deg * Math.PI / 180), 200 - r * Math.cos(deg * Math.PI / 180)];
    root.stage.classList.add("felt", "mw-felt");
    root.stage.innerHTML = `
      <div class="mw">
        <div class="mw-wheel"><svg viewBox="0 0 400 400" aria-label="Money wheel"><g class="mw-spin"></g>
          <path class="mw-ptr" d="M186 0h28l-14 34z" fill="#e5484d" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg></div>
        <div class="mw-side">
          <div class="mw-bets"></div>
          <div class="hist mw-hist"></div>
        </div>
      </div>`;
    const spin = root.stage.querySelector(".mw-spin");
    const ptr = root.stage.querySelector(".mw-ptr");
    let angle = 0, built = false;

    function build(segs) {
      let out = `<circle cx="200" cy="200" r="196" fill="#f0c560"/><circle cx="200" cy="200" r="188" fill="#2a1505"/>`;
      segs.forEach((sym, i) => {
        const a = i * SEG - SEG / 2, b = a + SEG, L = LOOK[sym];
        const [x1, y1] = pt(184, a), [x2, y2] = pt(184, b), [x3, y3] = pt(70, b), [x4, y4] = pt(70, a);
        out += `<path d="M${x1} ${y1}A184 184 0 0 1 ${x2} ${y2}L${x3} ${y3}A70 70 0 0 0 ${x4} ${y4}Z" fill="${L.fill}" stroke="#2a1505" stroke-width="1.2"/>`;
        const [tx, ty] = pt(150, i * SEG);
        out += `<text x="${tx}" y="${ty}" fill="${L.ink}" transform="rotate(${i * SEG - 90} ${tx} ${ty})" text-anchor="middle" dominant-baseline="central" font-size="${sym.length > 2 ? 13 : 15}">${L.label}</text>`;
      });
      out += `<circle cx="200" cy="200" r="70" fill="#13163a" stroke="#f0c560" stroke-width="4"/>
        <circle cx="200" cy="200" r="52" fill="#1b2a6b"/><text x="200" y="196" text-anchor="middle" class="hub">ACE</text><text x="200" y="218" text-anchor="middle" class="hub2">MONEY WHEEL</text>`;
      out += segs.map((_, i) => { const [x, y] = pt(190, i * SEG - SEG / 2); return `<circle cx="${x}" cy="${y}" r="2.6" fill="#fff6d8"/>`; }).join("");
      spin.innerHTML = out;
      built = true;
    }

    const betsBox = root.stage.querySelector(".mw-bets");
    betsBox.innerHTML = Object.keys(PAYS).map(k => `<button class="mw-bet" type="button" data-k="${k}" style="--f:${LOOK[k].fill};--i:${LOOK[k].ink}">
      <b>${LOOK[k].label}</b><small>pays ${PAYS[k]} to 1</small><span class="slot"></span></button>`).join("");
    betsBox.onclick = e => {
      const b = e.target.closest(".mw-bet");
      if (!b) return;
      ctx.toss(b);
      ctx.send("bet", { key: b.dataset.k, amount: ctx.chip });
    };
    const place = k => {
      const b = betsBox.querySelector(`[data-k="${k}"] .slot`);
      if (!b) return null;
      const r = Casino.rect(b, betsBox);
      return [r.l + r.w / 2 + "px", r.t + r.h / 2 + "px"];
    };
    const layer = document.createElement("div");
    layer.className = "layer";
    betsBox.append(layer);
    const ui = Casino.roundUI(root, ctx, { goLabel: "Spin now", spinWord: "Round she goes",
      resultText: o => !o.sym ? "" : o.sym === "ace" ? "The ACE! 40 to 1" : o.sym === "crown" ? "The Crown! 40 to 1" : `$${o.sym}`,
      voice: "mw", resultVoice: o => "mw-" + o.sym });   // Dec 27: host calls where it stopped

    function spinTo(i, seconds) {
      const from = angle;
      let to = -i * SEG + (Math.random() - .5) * SEG * .6;
      const turns = seconds > 1 ? 3 : 0;
      while (to > from - 360 * turns) to -= 360;
      angle = to;
      const ms = Math.max(200, seconds * 1000);
      spin.animate([{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }],
        { duration: ms, easing: "cubic-bezier(.12,.6,.18,1)", fill: "forwards" });
      if (seconds > 1) {                                        // the clacker flicks as pegs pass, slowing down
        let tm = 0;
        for (let k = 0; k < 60; k++) {
          tm += 30 + k * k * 1.6;
          if (tm > ms) break;
          setTimeout(() => { ctx.FX.sound("tick"); ptr.animate([{ transform: "rotate(0)" }, { transform: "rotate(-9deg)" }, { transform: "rotate(0)" }], { duration: 90 }); }, tm);
        }
      }
    }

    let last = null;
    const onResize = () => last && Casino.drawBets(layer, last, ctx, place);
    window.addEventListener("resize", onResize);
    function render(s, prev) {
      last = s;
      if (!built && s.segments) build(s.segments);
      const r = ui.render(s, prev);
      if (r.spinning && s.outcome) spinTo(s.outcome.i, r.entering ? 0.3 : Math.max(0.5, s.left - 1.2));
      else if (r.entering && s.outcome) spinTo(s.outcome.i, 0.2);
      betsBox.querySelectorAll(".mw-bet").forEach(b => b.classList.toggle("won", s.phase === "result" && s.outcome && s.outcome.sym === b.dataset.k));
      root.stage.querySelector(".mw-hist").innerHTML = `<small class="muted">Last spins</small>` +
        s.history.map(h => `<span class="h" style="background:${LOOK[h].fill};color:${LOOK[h].ink}">${LOOK[h].label}</span>`).join("");
      Casino.drawBets(layer, s, ctx, place);
    }
    return { render, leave: () => { window.removeEventListener("resize", onResize); } };
  },
});

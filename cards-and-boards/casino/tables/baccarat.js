// ACE Casino baccarat (punto banco): bet Player, Banker or Tie (or a pair), then watch the deal.
Casino.register("baccarat", {
  mount(root, ctx) {
    "use strict";
    const STEP = 1.1;            // seconds between cards
    root.stage.classList.add("felt", "bc-felt");
    root.stage.innerHTML = `
      <div class="bc">
        <div class="bc-deal">
          <div class="bc-hand p"><h3>Player <b class="tot"></b></h3><div class="cards"></div></div>
          <div class="bc-shoe" aria-hidden="true"></div>
          <div class="bc-hand b"><h3>Banker <b class="tot"></b></h3><div class="cards"></div></div>
        </div>
        <div class="bc-bets">
          <button class="bc-spot pair p" data-k="ppair" type="button"><b>Player pair</b><small>11 to 1</small></button>
          <button class="bc-spot main p" data-k="player" type="button"><b>Player</b><small>1 to 1</small></button>
          <button class="bc-spot tie" data-k="tie" type="button"><b>Tie</b><small>8 to 1</small></button>
          <button class="bc-spot main b" data-k="banker" type="button"><b>Banker</b><small>0.95 to 1</small></button>
          <button class="bc-spot pair b" data-k="bpair" type="button"><b>Banker pair</b><small>11 to 1</small></button>
          <div class="layer"></div>
        </div>
        <div class="bc-road"><small class="muted">Last deals</small><div class="hist"></div></div>
      </div>`;
    const bets = root.stage.querySelector(".bc-bets");
    const layer = bets.querySelector(".layer");
    const hand = { p: root.stage.querySelector(".bc-hand.p"), b: root.stage.querySelector(".bc-hand.b") };
    bets.onclick = e => {
      const b = e.target.closest(".bc-spot");
      if (!b) return;
      ctx.toss(b);
      ctx.send("bet", { key: b.dataset.k, amount: ctx.chip });
    };
    const place = k => {
      const el = bets.querySelector(`[data-k="${k}"]`);
      if (!el) return null;
      const br = bets.getBoundingClientRect(), r = el.getBoundingClientRect();
      return [r.left - br.left + r.width / 2 + "px", r.top - br.top + r.height * 0.72 + "px"];
    };
    const ui = Casino.roundUI(root, ctx, { goLabel: "Deal now", spinWord: "Cards are out",
      resultText: o => !o.winner ? "" : o.winner === "tie" ? `Tie ${o.pt} to ${o.bt}` : `${o.winner === "player" ? "Player" : "Banker"} wins ${Math.max(o.pt, o.bt)} to ${Math.min(o.pt, o.bt)}` });

    const val = c => c[0] === "A" ? 1 : "TJQK".includes(c[0]) ? 0 : Number(c[0]);
    let timers = [], dealtFor = -1;
    function clearHands() {
      timers.forEach(clearTimeout);
      timers = [];
      for (const h of Object.values(hand)) { h.querySelector(".cards").innerHTML = ""; h.querySelector(".tot").textContent = ""; h.classList.remove("won"); }
    }
    function deal(o, already) {
      clearHands();
      const shown = { p: [], b: [] };
      o.order.forEach(([who, card], k) => {
        const show = () => {
          shown[who].push(card);
          const c = AceCards.make(card, { w: 74 });
          if (shown[who].length === 3) c.classList.add("third");
          c.classList.add(already > k * STEP ? "x" : "flip-in");
          hand[who].querySelector(".cards").append(c);
          hand[who].querySelector(".tot").textContent = shown[who].reduce((a, x) => a + val(x), 0) % 10;
          if (already <= k * STEP) ctx.FX.sound("flip");
        };
        const at = k * STEP - already;
        if (at <= 0) show(); else timers.push(setTimeout(show, at * 1000));
      });
    }

    let last = null;
    const onResize = () => last && Casino.drawBets(layer, last, ctx, place);
    window.addEventListener("resize", onResize);
    function render(s, prev) {
      last = s;
      ui.render(s, prev);
      const o = s.outcome;
      if (o && dealtFor !== s.round) {
        dealtFor = s.round;
        deal(o, s.phase === "spin" ? Math.max(0, s.duration - s.left) : 99);
      }
      if (!o && (s.phase === "open" || s.phase === "bets") && prev && prev.phase === "result") clearHands();
      if (s.phase === "result" && o) {
        hand.p.classList.toggle("won", o.winner === "player");
        hand.b.classList.toggle("won", o.winner === "banker");
      }
      bets.querySelectorAll(".bc-spot").forEach(b => b.classList.toggle("won", s.phase === "result" && !!o &&
        (o.winner === b.dataset.k || (b.dataset.k === "ppair" && o.ppair) || (b.dataset.k === "bpair" && o.bpair))));
      root.stage.querySelector(".bc-road .hist").innerHTML = s.history.map(h => `<span class="h bead ${h.w}">${h.w === "t" ? "T" : h.w === "p" ? "P" : "B"}<sub>${h.w === "b" ? h.bt : h.pt}</sub></span>`).join("");
      Casino.drawBets(layer, s, ctx, place);
    }
    return { render, leave: () => { timers.forEach(clearTimeout); window.removeEventListener("resize", onResize); } };
  },
});

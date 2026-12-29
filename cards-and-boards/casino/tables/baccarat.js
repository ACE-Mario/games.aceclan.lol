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
          <button class="bc-spot main b" data-k="banker" type="button"><b>Banker</b><small>0.95 to 1</small><i class="carry" hidden></i></button>
          <button class="bc-spot pair b" data-k="bpair" type="button"><b>Banker pair</b><small>11 to 1</small></button>
          <div class="layer"></div>
        </div>
        <div class="bc-road">
          <div class="bc-count"></div>
          <div class="bc-boards"><div class="bead" title="Bead plate: every deal, oldest first, down then across"></div>
            <div class="big" title="Big road: a column per streak; a green line marks a tie"></div></div>
        </div>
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
      const r = Casino.rect(el, bets);
      return [r.l + r.w / 2 + "px", r.t + r.h * 0.72 + "px"];
    };
    const ui = Casino.roundUI(root, ctx, { goLabel: "Deal now", spinWord: "Cards are out",
      resultText: o => !o.winner ? "" : o.winner === "tie" ? `Tie ${o.pt} to ${o.bt}` : `${o.winner === "player" ? "Player" : "Banker"} wins ${Math.max(o.pt, o.bt)} to ${Math.min(o.pt, o.bt)}`,
      voice: "bc", resultVoice: o => "bc-" + o.winner });   // Dec 27: dealer calls the winner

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

    // The scoreboards every baccarat table has: a count, the bead plate (each deal in order, six to a column)
    // and the big road (a column per streak of Player or Banker, ties marked on the deal before).
    let roadKey = "";
    function drawRoads(hist) {
      const key = JSON.stringify(hist[0] || null) + hist.length;
      if (key === roadKey) return;
      roadKey = key;
      const all = hist.slice().reverse();
      const n = { p: 0, b: 0, t: 0 }, pairs = { p: 0, b: 0 };
      all.forEach(h => { n[h.w]++; if (h.pp) pairs.p++; if (h.bp) pairs.b++; });
      const box = root.stage.querySelector(".bc-road");
      box.querySelector(".bc-count").innerHTML = all.length ? `<span class="p">Player <b>${n.p}</b></span><span class="b">Banker <b>${n.b}</b></span><span class="t">Tie <b>${n.t}</b></span>
        <span class="muted">Pairs ${pairs.p} / ${pairs.b}</span><span class="muted">${all.length} deal${all.length === 1 ? "" : "s"}</span>` : `<span class="muted">Scoreboards fill in as the shoe is dealt.</span>`;
      const ROWS = 6;
      const bead = all.slice(-ROWS * 14);
      box.querySelector(".bead").innerHTML = bead.map((h, i) => `<span class="${h.w}" style="grid-row:${i % ROWS + 1};grid-column:${Math.floor(i / ROWS) + 1}">${h.w === "b" ? h.bt : h.pt}${h.pp ? '<i class="pp"></i>' : ""}${h.bp ? '<i class="bp"></i>' : ""}</span>`).join("");
      const cells = [];          // {c, r, w, ties}
      let col = -1, row = 0, prev = null;
      for (const h of all) {
        if (h.w === "t") { if (cells.length) cells[cells.length - 1].ties++; continue; }
        if (h.w !== prev) { col = cells.length ? Math.max(...cells.filter(x => x.start).map(x => x.c)) + 1 : 0; row = 0; prev = h.w; cells.push({ c: col, r: 0, w: h.w, ties: 0, start: true }); continue; }
        const last = cells[cells.length - 1];
        const down = last.r + 1 < ROWS && !cells.some(x => x.c === last.c && x.r === last.r + 1);
        cells.push(down ? { c: last.c, r: last.r + 1, w: h.w, ties: 0 } : { c: last.c + 1, r: last.r, w: h.w, ties: 0 });   // the dragon's tail runs right
      }
      const from = Math.max(0, Math.max(0, ...cells.map(x => x.c)) - 19);
      box.querySelector(".big").innerHTML = cells.filter(x => x.c >= from).map(x => `<span class="${x.w}" style="grid-row:${x.r + 1};grid-column:${x.c - from + 1}">${x.ties ? `<i class="tie">${x.ties > 1 ? x.ties : ""}</i>` : ""}</span>`).join("");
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
      drawRoads(s.history);
      Casino.drawBets(layer, s, ctx, place);
      // Dec 29: the 5% commission's leftover cents (server keeps them for you, paid with your next Banker win)
      const carry = bets.querySelector(".carry");
      carry.hidden = !s.carry;
      carry.textContent = s.carry ? `+${s.carry}¢ owed to you` : "";
      carry.title = "Banker wins pay 95 cents on the dollar. Whole dollars only, so the leftover cents are kept for you and added to your next Banker win.";
    }
    return { render, leave: () => { timers.forEach(clearTimeout); window.removeEventListener("resize", onResize); } };
  },
});

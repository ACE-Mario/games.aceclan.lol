// ACE Casino video poker: your own draw-poker machine (Jacks or Better or Deuces Wild).
// Deal, tap the cards to hold (or keys 1-5), draw. The server deals and pays; the "Best hold" hint and the trainer
// are worked out here, exactly, by trying every possible draw (tables/vp-worker.js + vp-rules.js).
Casino.register("videopoker", {
  mount(root, ctx) {
    "use strict";
    const R = window.VPRules;
    const store = AceLive.store;
    let game = store.get("casino-vp-game") === "deuces" ? "deuces" : "jacks";
    let coins = Math.min(5, Math.max(1, Number(store.get("casino-vp-coins")) || 5));
    let denom = Number(store.get("casino-vp-denom")) || 1;
    let trainer = store.get("casino-vp-trainer") === "1";
    let held = [false, false, false, false, false];
    let last = null, shownId = null, busy = false, advice = null, adviceFor = null, hintOn = false;
    const tally = JSON.parse(store.get("casino-vp-trainer-tally") || '{"hands":0,"perfect":0,"lost":0}');

    root.stage.classList.add("vp-room");
    root.stage.innerHTML = `
      <div class="vp">
        <div class="vp-machine">
          <div class="vp-tabs" role="tablist">
            <button type="button" data-g="jacks">Jacks or Better</button>
            <button type="button" data-g="deuces">Deuces Wild</button>
          </div>
          <table class="vp-pays"></table>
          <div class="vp-screen">
            <div class="vp-msg"></div>
            <div class="vp-cards">${[0, 1, 2, 3, 4].map(i => `<div class="vp-slot" data-i="${i}"><span class="vp-held">HELD</span><div class="vp-card"></div><span class="vp-key">${i + 1}</span></div>`).join("")}</div>
            <div class="vp-advice" hidden></div>
          </div>
          <div class="vp-controls">
            <div class="vp-denom"><small>Coin</small><div class="vp-denoms"></div></div>
            <div class="vp-coins"><small>Bet</small><b class="vp-bet">$5</b><span class="vp-coinrow"></span></div>
            <button type="button" class="btn ghost vp-one">Bet one</button>
            <button type="button" class="btn ghost vp-max">Bet max</button>
            <button type="button" class="btn ghost vp-hint2">Hint</button>
            <button type="button" class="vp-go">DEAL</button>
          </div>
        </div>
        <aside class="vp-side">
          <section class="panel vp-help"><h2>Best hold</h2>
            <p class="muted">Stuck? The machine works out every possible draw and shows the hold that pays back the most on average.</p>
            <div class="row"><button type="button" class="btn ghost vp-hint">Show best hold</button>
            <label class="vp-train"><input type="checkbox"> Trainer</label></div>
            <p class="vp-train-note muted"></p>
          </section>
          <section class="panel"><h2>This sitting</h2><div class="vp-tally"></div></section>
          <section class="panel"><h2>Video poker room</h2><ul class="feed vp-recent"></ul></section>
        </aside>
      </div>`;
    root.dock.innerHTML = `<p class="hint">Tap cards to hold them (or press 1-5), then Draw. Space deals and draws. A royal pays 800 a coin on a 5-coin bet.</p>
      <button class="btn ghost vp-side-btn" type="button">Hints and stats</button>`;
    const q = sel => root.stage.querySelector(sel);
    root.dock.querySelector(".vp-side-btn").onclick = e => {
      const on = root.stage.classList.toggle("show-side");
      e.currentTarget.textContent = on ? "Back to the machine" : "Hints and stats";
    };
    const slots = [...root.stage.querySelectorAll(".vp-slot")];
    q(".vp-train input").checked = trainer;

    // ---- The worker that finds the best hold ---------------------------------------------------------
    let worker = null, jobs = 0;
    const waiting = new Map();
    try {
      worker = new Worker("tables/vp-worker.js?v=20261208v");
      worker.onmessage = e => { const f = waiting.get(e.data.id); waiting.delete(e.data.id); f && f(e.data); };
      worker.onerror = () => { worker = null; };
    } catch { worker = null; }
    function analyse(g, cards, c) {
      return new Promise(resolve => {
        if (worker) { const id = ++jobs; waiting.set(id, resolve); worker.postMessage({ id, game: g, cards, coins: c }); }
        else setTimeout(() => resolve(R.analyse(g, cards, c)), 20);       // no worker: work it out here
      });
    }
    // Starts working the moment a hand is dealt, so the hint and trainer are ready by the time you want them.
    function prepare(h) {
      if (adviceFor === h.id) return advice;
      adviceFor = h.id;
      advice = analyse(h.game, h.dealt, h.coins);
      return advice;
    }

    const maskOf = arr => arr.reduce((m, on, i) => m | (on ? 1 << i : 0), 0);
    const holdWords = (cards, mask) => {
      const kept = cards.filter((_, i) => mask & (1 << i));
      return kept.length ? kept.map(AceCards.pretty).join(" ") : "nothing (draw five)";
    };
    const per = ev => ev.toFixed(ev >= 10 ? 1 : 3);

    // ---- Controls ------------------------------------------------------------------------------------
    function saveBet() {
      store.set("casino-vp-coins", String(coins));
      store.set("casino-vp-denom", String(denom));
      store.set("casino-vp-game", game);
    }
    function dealing() { return last && last.hand && last.hand.phase === "dealt"; }
    function drawControls() {
      const d = dealing();
      root.stage.querySelectorAll(".vp-tabs button").forEach(b => { b.classList.toggle("on", b.dataset.g === game); b.disabled = d; });
      const denoms = (last && last.denoms) || [1, 5, 25, 100];
      q(".vp-denoms").innerHTML = denoms.map(v => `<button type="button" class="${v === denom ? "on" : ""}" data-d="${v}" ${d ? "disabled" : ""}>$${v}</button>`).join("");
      q(".vp-bet").textContent = ctx.money(coins * denom);
      q(".vp-coinrow").innerHTML = [1, 2, 3, 4, 5].map(n => `<i class="${n <= coins ? "on" : ""}"></i>`).join("");
      q(".vp-one").disabled = d;
      q(".vp-max").disabled = d;
      q(".vp-go").textContent = d ? "DRAW" : "DEAL";
      q(".vp-go").disabled = busy;
      q(".vp-hint").disabled = q(".vp-hint2").disabled = !d;
      drawPays();
    }
    root.stage.querySelector(".vp-tabs").onclick = e => {
      const b = e.target.closest("button");
      if (!b || dealing()) return;
      game = b.dataset.g;
      saveBet();
      ctx.FX.sound("chip");
      drawControls();
      drawCards();
    };
    q(".vp-denoms").onclick = e => {
      const b = e.target.closest("button");
      if (!b || dealing()) return;
      denom = Number(b.dataset.d);
      saveBet();
      ctx.FX.sound("chip");
      drawControls();
    };
    q(".vp-one").onclick = () => { coins = coins % 5 + 1; saveBet(); ctx.FX.sound("chip"); drawControls(); };
    q(".vp-max").onclick = () => { coins = 5; saveBet(); drawControls(); go(); };
    q(".vp-go").onclick = () => go();
    q(".vp-hint").onclick = q(".vp-hint2").onclick = () => { hintOn = true; showAdvice(); };
    q(".vp-train input").onchange = e => { trainer = e.target.checked; store.set("casino-vp-trainer", trainer ? "1" : "0"); drawTally(); };
    slots.forEach((el, i) => { el.onclick = () => toggle(i); });
    function toggle(i) {
      if (!dealing() || busy) return;
      held[i] = !held[i];
      ctx.FX.sound("flick");
      drawHeld();
      if (hintOn) showAdvice();
    }
    const onKey = e => {
      if (!root.stage.isConnected || e.target.closest("input, textarea, select")) return;
      if (/^[1-5]$/.test(e.key)) { toggle(Number(e.key) - 1); e.preventDefault(); }
      else if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); go(); }
    };
    document.addEventListener("keydown", onKey);

    function go() {
      if (busy || !last) return;
      if (dealing()) {
        busy = true;
        const h = last.hand;
        const mine = held.slice();
        if (trainer) judge(h, mine);
        ctx.holdBalance(true);
        ctx.send("draw", { held: mine }).then(ok => { if (!ok) { busy = false; ctx.holdBalance(false); drawControls(); } });
      } else {
        if (last.balance < coins * denom) return ctx.toast("Not enough for that bet. Lower it, or wait for your next $100.", "err");
        busy = true;
        held = [false, false, false, false, false];
        hintOn = false;
        ctx.FX.sound("chip");
        ctx.holdBalance(true);
        ctx.send("deal", { game, coins, denom }).then(ok => { if (!ok) { busy = false; ctx.holdBalance(false); drawControls(); } });
      }
      drawControls();
    }

    // ---- The trainer: was that the best hold? ------------------------------------------------------------
    function judge(h, mine) {
      prepare(h).then(a => {
        const m = maskOf(mine), best = a.best;
        const lost = Math.max(0, a.evs[best] - a.evs[m]);
        tally.hands++;
        if (lost < 1e-9) tally.perfect++;
        tally.lost += lost * h.coins * h.denom;
        store.set("casino-vp-trainer-tally", JSON.stringify(tally));
        const box = q(".vp-advice");
        box.hidden = false;
        box.className = "vp-advice " + (lost < 1e-9 ? "good" : lost < 0.05 ? "close" : "bad");
        box.innerHTML = lost < 1e-9
          ? `<b>Perfect hold.</b> Worth ${per(a.evs[best])} a coin on average.`
          : `<b>Best was ${ctx.esc(holdWords(h.dealt, best))}</b> (${per(a.evs[best])} a coin). Yours: ${per(a.evs[m])}, costing about ${ctx.money(lost * h.coins * h.denom) === "$0" ? "a few cents" : ctx.money(lost * h.coins * h.denom)} on average.`;
        drawTally();
      });
    }
    function showAdvice() {
      const h = last && last.hand;
      if (!h || h.phase !== "dealt") return;
      const box = q(".vp-advice");
      box.hidden = false;
      box.className = "vp-advice";
      box.textContent = "Working out every draw…";
      prepare(h).then(a => {
        if (!last.hand || last.hand.id !== h.id || last.hand.phase !== "dealt") return;
        const order = a.evs.map((ev, m) => [ev, m]).sort((x, y) => y[0] - x[0]);
        const mine = maskOf(held);
        slots.forEach((el, i) => el.classList.toggle("best", !!(a.best & (1 << i))));
        box.innerHTML = `<b>Best: hold ${ctx.esc(holdWords(h.dealt, a.best))}</b> · pays back ${per(a.evs[a.best])} a coin on average` +
          (mine !== a.best ? `<br><span class="muted">Your hold right now: ${per(a.evs[mine])}. Next best: ${ctx.esc(holdWords(h.dealt, order[1][1]))} (${per(order[1][0])}).</span>` : "");
      });
    }

    // ---- Drawing -----------------------------------------------------------------------------------------
    function drawPays() {
      const g = last && last.games && last.games[game];
      if (!g) return;
      const h = last.hand;
      const now = h && h.game === game ? h.hand : null;
      const royalMax = last.royalMax || 800;
      q(".vp-pays").innerHTML = g.pays.map(([k, name, pay]) => `<tr class="${k === now ? (h.phase === "done" ? "won" : "now") : ""}"><th>${ctx.esc(name)}</th>${[1, 2, 3, 4, 5].map(n =>
        `<td class="${n === coins ? "col" : ""}">${k === "royal" && n === 5 ? royalMax * 5 : pay * n}</td>`).join("")}</tr>`).join("");
    }
    function drawCards(animate) {
      const h = last && last.hand;
      const cards = h ? h.cards : ["??", "??", "??", "??", "??"];
      slots.forEach((el, i) => {
        const box = el.querySelector(".vp-card");
        if (box.dataset.c === cards[i] && !animate) return;
        const changed = box.dataset.c !== cards[i];
        box.dataset.c = cards[i];
        box.innerHTML = "";
        const c = AceCards.make(cards[i], { w: 96 });
        if (animate && changed) { c.classList.add("deal-in"); c.style.animationDelay = i * 0.09 + "s"; }
        if (h && h.game === "deuces" && cards[i][0] === "2") el.classList.add("wild"); else el.classList.remove("wild");
        box.append(c);
      });
      if (animate) ctx.FX.sound("deal");
    }
    function drawHeld() {
      slots.forEach((el, i) => el.classList.toggle("held", !!held[i] && (dealing() || (last.hand && last.hand.held[i]))));
    }
    function drawTally() {
      const t = last && last.hand && last.hand.tally;
      const net = t ? t.back - t.bet : 0;
      q(".vp-tally").innerHTML = t && t.hands ? `<div class="vp-stats">
          <span><small>Hands</small><b>${t.hands}</b></span><span><small>Bet</small><b>${ctx.money(t.bet)}</b></span>
          <span><small>Paid</small><b>${ctx.money(t.back)}</b></span><span><small>Net</small><b class="${net >= 0 ? "up" : "down"}">${net >= 0 ? "+" : ""}${ctx.money(net)}</b></span>
          <span><small>Returned</small><b>${t.bet ? Math.round(t.back / t.bet * 100) : 0}%</b></span>${t.best ? `<span><small>Best hand</small><b>${ctx.esc(t.best[1])}</b></span>` : ""}</div>`
        : `<p class="muted">Nothing played yet. Perfect play pays back about 99.5% on Jacks or Better and 99.7% on Deuces Wild.</p>`;
      q(".vp-train-note").textContent = trainer
        ? (tally.hands ? `Trainer: ${tally.perfect} of ${tally.hands} holds perfect (${Math.round(tally.perfect / tally.hands * 100)}%), about ${ctx.money(tally.lost)} given away.` : "Trainer on: after each draw it tells you if your hold was the best one.")
        : "Turn the trainer on to be told after each draw if your hold was the best one.";
    }
    function message(h) {
      const m = q(".vp-msg");
      if (!h) { m.innerHTML = "Pick a game and a bet, then <b>Deal</b>"; return; }
      const name = h.hand ? last.games[h.game].pays.find(p => p[0] === h.hand)[1] : null;
      if (h.phase === "dealt") m.innerHTML = name ? `Dealt <b>${ctx.esc(name)}</b>. Hold and draw.` : "Pick the cards to hold, then <b>Draw</b>";
      else if (h.won) m.innerHTML = `<b>${ctx.esc(name)}</b> · pays ${ctx.money(h.won)}`;
      else m.textContent = name ? `${name}` : "No win. Deal again?";
    }

    function render(s) {
      last = s;
      const h = s.hand;
      const fresh = h && h.id + h.phase !== shownId;
      if (fresh) {
        const wasNull = shownId === null;
        shownId = h.id + h.phase;
        busy = false;
        ctx.holdBalance(false);
        if (h.phase === "dealt") {
          game = h.game; coins = h.coins; denom = h.denom;
          if (!wasNull || !held.some(Boolean)) held = h.held.slice();
          slots.forEach(el => el.classList.remove("best"));
          q(".vp-advice").hidden = true;
          prepare(h);
          drawCards(!wasNull);
        } else {
          held = h.held.slice();
          slots.forEach(el => el.classList.remove("best"));
          drawCards(!wasNull);
          // Dec 27: the machine's announcer names the hand (vp-full, vp-royal...); silent until recorded
          if (!wasNull && window.AceTableVoice) AceTableVoice.say(h.won && h.hand ? "vp-" + h.hand : "vp-no-win");
          if (!wasNull && h.won) {
            const big = h.won >= h.stake * 25;
            if (big) ctx.pop("+" + ctx.money(h.won), last.games[h.game].pays.find(p => p[0] === h.hand)[1], "big");
            else ctx.FX.sound(h.won > h.stake ? "win" : "chime");
          }
          if (!trainer) q(".vp-advice").hidden = true;
        }
        message(h);
      } else if (shownId === null) {
        shownId = "none";
        drawCards(false);
        message(null);
      }
      drawControls();
      drawHeld();
      drawTally();
      q(".vp-recent").innerHTML = (s.recent || []).map(r => `<li><b>${ctx.money(r.won)}</b> ${ctx.esc(r.name)} <small>${ctx.esc(r.hand)} on ${ctx.money(r.bet)}</small></li>`).join("")
        || `<li class="muted">No wins yet. Be the first.</li>`;
    }
    return {
      render,
      leave() { document.removeEventListener("keydown", onKey); if (worker) worker.terminate(); },
    };
  },
});

// ACE Casino blackjack: five seats round the dealer.
Casino.register("blackjack", {
  mount(root, ctx) {
    "use strict";
    const POS = [[12, 56], [30, 74], [50, 82], [70, 74], [88, 56]];      // seat spots (% of the table), left to right
    root.stage.classList.add("bj-room");
    root.stage.innerHTML = `
      <div class="bj">
        <div class="bj-table felt">
          <div class="bj-dealer"><div class="cards"></div><b class="tot" hidden></b></div>
          <div class="bj-shoe" aria-hidden="true"></div>
          <svg class="bj-arc" viewBox="0 0 1000 400" aria-hidden="true"><path id="bjArc" d="M230 64 Q500 250 770 64" fill="none"/>
            <text><textPath href="#bjArc" startOffset="50%" text-anchor="middle">BLACKJACK PAYS 3 TO 2</textPath></text>
            <path id="bjArc2" d="M300 116 Q500 258 700 116" fill="none"/>
            <text class="small"><textPath href="#bjArc2" startOffset="50%" text-anchor="middle">DEALER STANDS ON ALL 17s</textPath></text>
            <path id="bjArc3" d="M350 156 Q500 262 650 156" fill="none"/>
            <text class="small"><textPath href="#bjArc3" startOffset="50%" text-anchor="middle">INSURANCE PAYS 2 TO 1</textPath></text></svg>
          <div class="bj-seats"></div>
        </div>
      </div>`;
    const status = document.createElement("div");
    status.className = "status";
    root.stage.append(status);
    const seatsBox = root.stage.querySelector(".bj-seats");
    const dealerBox = root.stage.querySelector(".bj-dealer");
    seatsBox.innerHTML = POS.map(([x, y], i) => `<div class="bj-seat" data-i="${i}" style="left:${x}%;top:${y}%">
      <div class="hands"></div><button class="spot" type="button" aria-label="Seat ${i + 1}"></button><div class="plate"></div></div>`).join("");
    seatsBox.addEventListener("click", e => {
      const seat = e.target.closest(".bj-seat");
      if (!seat || !e.target.closest(".spot, .sit")) return;
      const i = Number(seat.dataset.i);
      if (last && last.mySeat === i) {
        if (["open", "bets", "done"].includes(last.phase)) { ctx.toss(seat.querySelector(".spot")); ctx.send("bet", { amount: ctx.chip }); }
      } else ctx.send("sit", { seat: i }).then(ok => ok && ctx.FX.sound("chip"));
    });

    root.dock.innerHTML = `
      <div class="group"><div class="tmr"></div></div>
      <div class="group bet-ui"><div class="chips-row"></div>
        <button class="btn ghost" data-a="clear" type="button">Clear</button>
        <button class="btn ghost" data-a="rebet" type="button">Rebet</button>
        <button class="btn green" data-a="deal" type="button">Deal</button></div>
      <div class="group play-ui">
        <button class="btn green big" data-a="hit" type="button">Hit</button>
        <button class="btn red big" data-a="stand" type="button">Stand</button>
        <button class="btn blue" data-a="double" type="button">Double</button>
        <button class="btn blue" data-a="split" type="button">Split</button>
        <button class="btn ghost" data-a="surrender" type="button" title="Give up this hand and get half your bet back">Surrender</button></div>
      <div class="group ins-ui">
        <button class="btn green big" data-a="insure" type="button">Insurance</button>
        <button class="btn ghost" data-a="noinsure" type="button">No thanks</button></div>
      <p class="hint"></p>
      <div class="group">
        <button class="btn ghost coach-btn" type="button" aria-pressed="false" title="Coach: lights up the book move (basic strategy for this table's rules) and keeps score of how often you played it. Keys: H hit, S stand, D double, P split, R surrender, Space deal">Coach</button>
        <span class="coach-score" hidden></span>
        <button class="btn ghost" data-a="leave" type="button">Stand up</button></div>`;
    const t = ctx.timer(root.dock.querySelector(".tmr"));
    // One circle each, so a chip tapped while you can bet goes straight onto your circle (tap your circle to add it again).
    const rack = ctx.rack(root.dock.querySelector(".chips-row"), () => {
      if (!last || last.mySeat == null || !["open", "bets", "done"].includes(last.phase)) return false;
      ctx.toss(seatsBox.querySelector(`.bj-seat[data-i="${last.mySeat}"] .spot`));
      ctx.send("bet", { amount: ctx.chip });
      return true;
    });
    root.dock.querySelectorAll("[data-a]").forEach(b => {
      b.onclick = () => {
        judge(b.dataset.a);                                 // the coach scores the move before it's sent
        ctx.send(b.dataset.a).then(ok => ok && ["hit", "double", "split"].includes(b.dataset.a) && ctx.FX.sound("deal"));
      };
    });
    const $d = a => root.dock.querySelector(`[data-a="${a}"]`);

    // ---- Coach (Dec 29): the book move for your hand, lit up on its button, and a running score this sitting ----
    // Off by default and only for you. bj-coach.js has the chart; `advice` is what it says for the hand whose turn it is.
    const Coach = window.AceBJCoach;
    const coachBtn = root.dock.querySelector(".coach-btn"), coachScore = root.dock.querySelector(".coach-score");
    let coachOn = AceLive.store.get("casino-bj-coach") === "1", advice = null;
    const score = { right: 0, all: 0 };
    coachBtn.hidden = !Coach;
    coachBtn.onclick = () => {
      coachOn = !coachOn;
      AceLive.store.set("casino-bj-coach", coachOn ? "1" : "0");
      if (last) render(last, null);
    };
    // Called with the move you pressed: counts it against the book, and (Coach on) says so when it wasn't.
    function judge(move) {
      const want = advice && advice.move;
      if (!want || !["hit", "stand", "double", "split", "surrender", "insure", "noinsure"].includes(move)) return;
      score.all++;
      if (move === want) score.right++;
      else if (coachOn) ctx.toast(`The book says ${Coach.NAME[want] || "No insurance"} there. ${advice.why}`);
      advice = null;                                        // one score per decision
    }

    // ---- Keys (Dec 29): H hit, S stand, D double, P split, R surrender, I insurance, N no thanks, Space / Enter deal,
    // B rebet. A key only presses a button you could click (shown and not greyed out).
    const KEYS = { h: "hit", s: "stand", d: "double", p: "split", r: "surrender", i: "insure", n: "noinsure", b: "rebet", " ": "deal", enter: "deal" };
    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea, select, [contenteditable]")) return;
      const a = KEYS[e.key.toLowerCase()];
      const b = a && $d(a);
      if (!b || b.disabled || b.closest("[hidden]") || b.hidden) return;
      e.preventDefault();
      b.click();
    }
    document.addEventListener("keydown", onKey);

    const cardKey = cards => cards.join(",");
    let last = null, poppedFor = -1;
    function drawCards(box, cards, prevCards, w) {
      const before = prevCards || [];
      if (cardKey(cards) === box.dataset.k) return;
      box.dataset.k = cardKey(cards);
      box.innerHTML = "";
      cards.forEach((c, i) => {
        const el = AceCards.make(c, { w });
        if (before[i] !== c) {
          el.classList.add(before[i] === "??" ? "flip-in" : "deal-in");
          el.style.animationDelay = (before[i] === "??" ? 0 : Math.max(0, i - before.length) * 0.12) + "s";
          ctx.FX.sound(before[i] === "??" ? "flip" : "deal");
        }
        box.append(el);
      });
    }

    function render(s, prev) {
      last = s;
      const me = s.mySeat;
      const myTurn = s.phase === "play" && s.turn && s.turn[0] === me;
      const betting = ["open", "bets", "done"].includes(s.phase);
      // Dealer
      drawCards(dealerBox.querySelector(".cards"), s.dealer, prev && prev.dealer, 76);
      const dt = dealerBox.querySelector(".tot");
      dt.hidden = !s.dealer.length;
      dt.textContent = s.dealerTotal ?? "";
      dt.classList.toggle("bust", s.dealerTotal > 21 && !s.dealer.includes("??"));
      // Seats
      s.seats.forEach((p, i) => {
        const el = seatsBox.children[i];
        const pp = prev && prev.seats[i];
        el.classList.toggle("mine", i === me);
        el.classList.toggle("empty", !p.id);
        el.classList.toggle("turn", !!(s.turn && s.turn[0] === i && s.phase === "play"));
        el.classList.toggle("away", !!p.away);
        const plate = el.querySelector(".plate");
        const ins = p.ins && p.ins.amount ? `<small class="ins ${p.ins.result || ""}">Insured ${ctx.money(p.ins.amount)}${p.ins.result === "won" ? " · paid" : p.ins.result === "lost" ? " · lost" : ""}</small>` : "";
        plate.innerHTML = p.id ? `<b>${ctx.esc(p.name)}</b>${p.ready && betting ? '<small class="ok">Ready</small>' : ""}${ins}`
          : (me == null ? `<button class="sit btn ghost" type="button">Sit here</button>` : "");
        const spot = el.querySelector(".spot");
        spot.innerHTML = "";
        const amount = p.bet || (p.hands.length && !betting ? p.hands.reduce((a, h) => a + h.bet, 0) : 0) ||
          (s.phase === "done" ? p.hands.reduce((a, h) => a + h.bet, 0) : 0);
        if (amount) ctx.stack(spot, amount, "50%", "50%", s.phase === "done" && p.hands.some(h => h.paid > h.bet) ? "win" : "");
        spot.disabled = !(i === me ? betting : !p.id && me == null);
        const hb = el.querySelector(".hands");
        const want = p.hands.length;
        while (hb.children.length > want) hb.lastChild.remove();
        while (hb.children.length < want) hb.insertAdjacentHTML("beforeend", `<div class="hand"><div class="cards"></div><span class="tot"></span><span class="res"></span></div>`);
        p.hands.forEach((h, k) => {
          const hEl = hb.children[k];
          drawCards(hEl.querySelector(".cards"), h.cards, pp && pp.hands[k] && pp.hands[k].cards, 58);
          // a soft hand shows both ways it counts, "7 / 17" (an ace as 1 or 11), like the tables online
          hEl.querySelector(".tot").textContent = h.soft && h.total < 21 ? `${h.total - 10} / ${h.total}` : h.total;
          hEl.classList.toggle("active", !!(s.turn && s.turn[0] === i && s.turn[1] === k && s.phase === "play"));
          const res = { win: "Win", blackjack: "Blackjack!", push: "Push", lose: "Lose", bust: "Bust", surrender: "Surrendered" }[h.result] || "";
          const rEl = hEl.querySelector(".res");
          rEl.textContent = h.result === "blackjack" || h.result === "bust" || h.result === "surrender" || s.phase === "done" ? res : "";
          rEl.className = "res " + (h.result || "");
          hEl.classList.toggle("doubled", h.doubled);
        });
      });
      // Dock
      root.dock.querySelector(".bet-ui").hidden = me == null || !betting;
      root.dock.querySelector(".play-ui").hidden = !myTurn;
      const offer = s.insure && !s.insure.decided;
      root.dock.querySelector(".ins-ui").hidden = !offer;
      if (offer) {
        $d("insure").textContent = s.insure.evenMoney ? `Even money` : `Insurance ${ctx.money(s.insure.cost)}`;
        $d("insure").disabled = !s.insure.cost || s.insure.cost > s.balance;
        $d("insure").title = s.insure.evenMoney ? "Take a sure 1 to 1 on your blackjack now" : "Pays 2 to 1 if the dealer has blackjack";
      }
      $d("leave").hidden = me == null;
      rack.draw(s.balance);
      if (me != null) {
        const mine = s.seats[me];
        $d("clear").disabled = !mine.bet;
        $d("rebet").disabled = !!mine.bet || !s.lastBet;
        $d("rebet").textContent = s.lastBet ? `Rebet ${ctx.money(s.lastBet)}` : "Rebet";
        $d("deal").disabled = !mine.bet || mine.ready;
        $d("deal").textContent = mine.ready ? "Waiting…" : "Deal";
        $d("double").hidden = !s.can.double;
        $d("split").hidden = !s.can.split;
        $d("surrender").hidden = !s.can.surrender;
      }
      // Coach: what the book says right now (your hand on your turn, or the insurance offer), lit on its button
      root.dock.querySelectorAll(".book").forEach(b => b.classList.remove("book"));
      advice = null;
      if (Coach && me != null) {
        if (offer) advice = { move: "noinsure", why: "Insurance loses in the long run (it pays 2 to 1 on what's about a 1 in 3.3 shot), even on your own blackjack." };
        else if (myTurn) {
          const h = s.seats[me].hands[s.turn[1]];
          if (h) advice = Coach.advise(h.cards, s.dealer[0], s.can || {});
        }
        if (coachOn && advice) $d(advice.move)?.classList.add("book");
      }
      coachBtn.classList.toggle("on", coachOn);
      coachBtn.setAttribute("aria-pressed", String(coachOn));
      coachBtn.hidden = !Coach || me == null;
      coachScore.hidden = !coachOn || !score.all || me == null;
      coachScore.textContent = `By the book ${score.right} of ${score.all}`;
      const turnName = s.turn ? s.seats[s.turn[0]].name : "";
      const hint = root.dock.querySelector(".hint");
      hint.textContent = me == null ? "Pick an empty seat to play. Everyone else can watch."
        : offer ? (s.insure.evenMoney ? "You have blackjack. Take even money (1 to 1, guaranteed) or play on for 3 to 2?"
          : `The dealer shows an ace. Insurance costs half your bet and pays 2 to 1 if they have blackjack.`)
        : s.phase === "insure" ? "Waiting for the table to decide on insurance…"
        : betting && !s.seats[me].bet ? "Tap a chip to bet it. Tap your circle to add the same chip again." : !myTurn && s.phase === "play" ? `${turnName} is playing…`
        : myTurn && coachOn && advice ? "Coach: " + advice.why : "";
      t.set(s.phase === "bets" || s.phase === "play" || s.phase === "insure" ? s.left : null, s.duration);
      status.textContent = { open: "Place your bets", bets: "Place your bets", insure: "Insurance?", play: myTurn ? "Your move" : `${turnName}'s turn`,
        dealer: "Dealer's turn", done: "Next hand coming up" }[s.phase] || "";
      ctx.holdBalance(s.phase === "dealer");
      if (s.phase === "done" && poppedFor !== s.round && me != null && s.seats[me].hands.length) {
        poppedFor = s.round;
        const hs = s.seats[me].hands;
        let net = hs.reduce((a, h) => a + h.paid - h.bet, 0);
        const ins = s.seats[me].ins;
        const insNet = ins && ins.amount ? (ins.result === "won" ? ins.amount * 2 : -ins.amount) : 0;
        net += insNet;
        if (hs.some(h => h.result === "blackjack")) ctx.pop("Blackjack!", (net >= 0 ? "+" : "") + ctx.money(net), "big");
        else if (insNet > 0) ctx.pop(net >= 0 ? "Insurance pays" : ctx.money(net), net >= 0 ? "Saved by insurance" : "Insurance paid", net >= 0);
        else if (hs.every(h => h.result === "surrender")) ctx.pop(ctx.money(net), "Surrendered", false);
        else if (net > 0) ctx.pop("+" + ctx.money(net), "You win", true);
        else if (net < 0) ctx.pop(ctx.money(net), hs.every(h => h.result === "bust") ? "Bust" : "Dealer wins", false);
        else ctx.pop("Push", "Money back", true);
      }
      if (myTurn && !(prev && prev.turn && prev.phase === "play" && prev.turn[0] === me)) ctx.FX.sound("ding");
      // Dec 27: the dealer's recorded lines (../../voice.js), silent until recorded.
      if (window.AceTableVoice) {
        const betting = s.phase === "open" || s.phase === "bets";
        AceTableVoice.cue("bj-phase", (betting ? "bets" : s.phase) + ":" + s.round,
          betting ? "bj-place-bets" : s.phase === "insure" ? "bj-insurance" : s.phase === "dealer" ? "bj-dealer-turn" : null);
        AceTableVoice.cue("bj-myturn", myTurn ? "me:" + s.round + ":" + s.turn[1] : "-", myTurn ? "bj-your-move" : null);
        const shown = !s.dealer.includes("??") && s.dealer.length;
        AceTableVoice.cue("bj-dealer", s.phase === "done" && shown ? "d" + s.round : "-", s.phase === "done" && shown
          ? (s.dealerTotal > 21 ? "bj-dealer-bust" : s.dealer.length === 2 && s.dealerTotal === 21 ? "bj-dealer-blackjack" : "bj-dealer-" + Math.min(21, s.dealerTotal)) : null);
        if (me != null) (s.seats[me].hands || []).forEach((h, k) =>
          AceTableVoice.cue("bj-hand" + k, s.round + ":" + (h.result || ""), h.result === "blackjack" ? "bj-blackjack" : h.result === "bust" ? "bj-bust" : null));
      }
      if (offer && !(prev && prev.insure && !prev.insure.decided)) ctx.FX.sound("ding");
    }
    return { render, leave: () => { document.removeEventListener("keydown", onKey); if (last && last.mySeat != null) ctx.send("leave"); } };
  },
});

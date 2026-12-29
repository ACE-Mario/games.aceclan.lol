// ACE Casino hold'em: a no-limit cash table. Buy in from your wallet, stand up to cash out.
Casino.register("holdem", {
  mount(root, ctx) {
    "use strict";
    const POS = [[50, 92], [10, 70], [10, 26], [50, 6], [90, 26], [90, 70]];   // seats round the oval (% of the table)
    root.stage.classList.add("bj-room", "pk-room");
    root.stage.innerHTML = `
      <div class="pk">
        <div class="pk-table">
          <div class="pk-rail"></div>
          <div class="pk-felt felt">
            <div class="pk-logo">ACE<small>HOLD'EM</small></div>
            <div class="pk-board"></div>
            <div class="pk-pot"></div>
          </div>
          <div class="pk-seats">${POS.map(([x, y], i) => `<div class="pk-seat" data-i="${i}" style="left:${x}%;top:${y}%">
            <div class="cards"></div><div class="plate"><b class="nm"></b><span class="ch"></span><span class="act"></span></div>
            <div class="bet"></div><span class="btn-d" hidden>D</span>
            <button class="sit btn ghost" type="button">Sit down</button></div>`).join("")}</div>
        </div>
      </div>`;
    const status = document.createElement("div");
    status.className = "status";
    root.stage.append(status);
    const seats = [...root.stage.querySelectorAll(".pk-seat")];
    root.stage.querySelector(".pk-seats").addEventListener("click", e => {
      const b = e.target.closest(".sit");
      if (b) buyIn(Number(b.closest(".pk-seat").dataset.i));
    });

    function buyIn(seat, topup) {
      const s = last;
      const have = topup ? s.seats[s.mySeat].chips : 0;
      const most = Math.min(s.maxBuy - have, s.balance);
      const least = topup ? 1 : s.minBuy;
      if (most < least) return ctx.toast(topup ? "You're at the table maximum (or your wallet's empty)." : `You need ${ctx.money(s.minBuy)} to sit here.`, "err");
      const start = topup ? most : Math.min(most, s.big * 100);
      const back = document.createElement("div");
      back.className = "modal-back";
      back.innerHTML = `<form class="modal"><h2>${topup ? "Top up" : "Buy in"}</h2>
        <p>${topup ? "Add chips from your wallet." : `Take ${ctx.money(s.minBuy)} to ${ctx.money(s.maxBuy)} to the table. It all goes back to your wallet when you stand up.`}</p>
        <input type="range" min="${least}" max="${most}" step="${Math.max(1, s.big / 2)}" value="${start}">
        <p style="text-align:center;margin:10px 0 0"><b class="amt" style="font:700 2rem var(--display);color:var(--gold)">${ctx.money(start)}</b></p>
        <div class="row"><button class="btn ghost" type="button" value="no">Cancel</button><button class="btn" type="submit">${topup ? "Add chips" : "Sit down"}</button></div></form>`;
      document.body.append(back);
      const r = back.querySelector("input");
      r.oninput = () => { back.querySelector(".amt").textContent = ctx.money(r.value); };
      back.querySelector('[value="no"]').onclick = () => back.remove();
      back.onclick = e => { if (e.target === back) back.remove(); };
      back.querySelector("form").onsubmit = e => {
        e.preventDefault();
        back.remove();
        (topup ? ctx.send("topup", { amount: Number(r.value) }) : ctx.send("sit", { seat, amount: Number(r.value) })).then(ok => ok && ctx.FX.sound("chip"));
      };
    }

    root.dock.innerHTML = `
      <div class="group"><div class="tmr"></div></div>
      <div class="group act-ui">
        <button class="btn red" data-a="fold" type="button">Fold</button>
        <button class="btn ghost" data-a="check" type="button">Check</button>
        <button class="btn green" data-a="call" type="button">Call</button>
        <div class="raise">
          <div class="presets"><button type="button" data-p="min">Min</button><button type="button" data-p="half">½ pot</button><button type="button" data-p="pot">Pot</button><button type="button" data-p="all">All in</button></div>
          <input type="range" class="rs"><input type="number" class="rn" inputmode="numeric">
        </div>
        <button class="btn" data-a="raise" type="button">Raise</button>
      </div>
      <div class="group idle-ui">
        <button class="btn ghost" data-a="show" type="button">Show cards</button>
        <button class="btn ghost" data-a="topup" type="button">Top up</button>
        <button class="btn ghost" data-a="sitout" type="button">Sit out</button>
        <button class="btn ghost" data-a="leave" type="button">Stand up</button>
        <button class="btn ghost" data-a="add_bot" type="button" title="A house bot with its own chips (not anyone's wallet)">Add bot</button>
        <button class="btn ghost" data-a="remove_bots" type="button">Bots leave</button>
      </div>
      <p class="hint"></p>
      <p class="odds-line" hidden></p>
      <div class="group"><button class="btn ghost odds-btn" type="button" aria-pressed="false" title="Odds (just for you): names your best hand, your chance of winning against everyone still in, and when you face a bet, what share of the pot the call costs. Keys: F fold, C check / call, R raise box">Odds</button></div>`;
    const t = ctx.timer(root.dock.querySelector(".tmr"));
    const $d = a => root.dock.querySelector(`[data-a="${a}"]`);
    const rs = root.dock.querySelector(".rs"), rn = root.dock.querySelector(".rn");
    rs.oninput = () => { rn.value = rs.value; };
    rn.oninput = () => { rs.value = rn.value; };
    root.dock.querySelector(".presets").onclick = e => {
      const p = e.target.dataset.p;
      if (!p || !last) return;
      const y = last.act, pot = last.pot + (y.owe || 0);
      const v = { min: y.minTo, half: last.toCall + Math.round(pot / 2), pot: last.toCall + pot, all: y.maxTo }[p];
      rs.value = rn.value = Math.max(y.minTo, Math.min(y.maxTo, v));
    };
    ["fold", "check", "call"].forEach(a => { $d(a).onclick = () => ctx.send(a).then(ok => ok && ctx.FX.sound(a === "fold" ? "flick" : "chip")); });
    $d("raise").onclick = () => {
      const to = Number(rn.value);
      ctx.send(to >= last.act.maxTo ? "allin" : "raise", { to }).then(ok => ok && ctx.FX.sound("chip"));
    };
    // ---- Odds (Dec 29): the same switch as Poker Night, for you only (holdem-odds.js does the maths)
    const Odds = window.AceHoldemOdds;
    const oddsBtn = root.dock.querySelector(".odds-btn"), oddsLine = root.dock.querySelector(".odds-line");
    let oddsOn = AceLive.store.get("casino-holdem-odds") === "1";
    oddsBtn.onclick = () => { oddsOn = !oddsOn; AceLive.store.set("casino-holdem-odds", oddsOn ? "1" : "0"); if (last) render(last, null); };
    function drawOdds(s) {
      const me = s.mySeat, mine = me != null ? s.seats[me] : null;
      oddsBtn.hidden = !Odds || !mine;
      oddsBtn.classList.toggle("on", oddsOn);
      oddsBtn.setAttribute("aria-pressed", String(oddsOn));
      const real = mine && mine.cards && mine.cards.length === 2 && !mine.cards.includes("??");
      const opps = s.seats.filter((p, i) => p && i !== me && p.inhand && !p.folded).length;
      const show = Odds && oddsOn && real && !mine.folded && s.phase === "betting" && opps > 0;
      oddsLine.hidden = !show;
      if (!show) return;
      const eq = Odds.equity(mine.cards, s.board || [], opps), pct = Math.round(eq * 100);
      let txt = `${Odds.handName(mine.cards, s.board || [])} · ${pct}% to win against ${opps}`;
      oddsLine.className = "odds-line";
      const y = s.act || {};
      if (s.turn === me && y.callAmount && !y.canCheck) {
        const need = Math.round(y.callAmount / (s.pot + y.callAmount) * 100);
        txt += ` · calling ${ctx.money(y.callAmount)} needs ${need}%`;
        oddsLine.classList.add(pct >= need ? "good" : "bad");
      }
      oddsLine.textContent = txt;
    }

    // ---- Keys (Dec 29): F fold, C check or call, R jumps to the raise box (Enter there raises)
    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target === rn && e.key === "Enter") { e.preventDefault(); $d("raise").click(); return; }
      if (e.target.closest("input, textarea, select, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      const pick = k === "f" ? $d("fold") : k === "c" ? (!$d("check").hidden ? $d("check") : $d("call")) : k === "r" ? rn : null;
      if (!pick || pick.disabled || pick.hidden || pick.closest("[hidden]")) return;
      e.preventDefault();
      if (pick === rn) { rn.focus(); rn.select(); } else pick.click();
    }
    document.addEventListener("keydown", onKey);

    $d("show").onclick = () => ctx.send("show");
    $d("topup").onclick = () => buyIn(last.mySeat, true);
    $d("sitout").onclick = () => ctx.send("sitout", { out: !last.seats[last.mySeat].out });
    $d("leave").onclick = () => ctx.send("leave");
    $d("add_bot").onclick = () => ctx.send("add_bot").then(ok => ok && ctx.FX.sound("chip"));
    $d("remove_bots").onclick = () => ctx.send("remove_bots");

    let last = null, resultFor = -1;
    const key = c => (c || []).join(",");
    function cards(box, list, w, win) {
      const k = key(list) + (win ? "|" + win.join(",") : "");
      if (box.dataset.k === k) return;
      const before = (box.dataset.k || "").split("|")[0].split(",");
      box.dataset.k = k;
      box.innerHTML = "";
      (list || []).forEach((c, i) => {
        const el = AceCards.make(c, { w });
        if (before[i] !== c) el.classList.add(before[i] === "??" ? "flip-in" : "deal-in");
        if (win && c !== "??") el.classList.add(win.includes(c) ? "win" : "lose");
        el.style.animationDelay = i * 0.08 + "s";
        box.append(el);
      });
    }

    function render(s, prev) {
      last = s;
      const me = s.mySeat;
      const res = s.phase !== "betting" && s.results;
      const winners = new Set(res ? res.pots.flatMap(p => p.winners) : []);
      seats.forEach((el, i) => {
        const p = s.seats[i];
        el.classList.toggle("empty", !p);
        el.classList.toggle("mine", i === me);
        el.classList.toggle("turn", s.phase === "betting" && s.turn === i);
        el.classList.toggle("folded", !!(p && p.inhand && p.folded));
        el.classList.toggle("away", !!(p && (p.away || p.out)));
        el.classList.toggle("winner", !!(p && winners.has(i)));
        el.querySelector(".sit").hidden = !!p || me != null;
        el.querySelector(".btn-d").hidden = !(p && s.dealer === i && s.hand);
        if (!p) { el.querySelector(".cards").innerHTML = ""; el.querySelector(".cards").dataset.k = ""; el.querySelector(".bet").innerHTML = ""; return; }
        el.querySelector(".nm").textContent = p.name + (p.bot ? " 🤖" : "");
        el.querySelector(".ch").textContent = p.allin && s.phase === "betting" ? "ALL IN" : ctx.money(p.chips);
        el.querySelector(".act").textContent = p.out ? "Sitting out" : p.away ? "Away" : (res && res.hands && res.hands[i]) || p.action || "";
        const best = res && res.best && res.best[i];
        cards(el.querySelector(".cards"), p.cards, i === me ? 62 : 46, best ? best : null);
        const b = el.querySelector(".bet");
        b.innerHTML = "";
        if (p.bet) ctx.stack(b, p.bet, "50%", "50%");
      });
      const best = res && res.best && Object.values(res.best).length ? [...winners].flatMap(i => res.best[i] || []) : null;
      cards(root.stage.querySelector(".pk-board"), s.board, 64, best && best.length ? best : null);
      const pot = root.stage.querySelector(".pk-pot");
      pot.innerHTML = s.pot ? `<span>Pot</span> <b>${ctx.money(s.pot)}</b>` + (s.pots.length > 1 ? `<small> (${s.pots.map(ctx.money).join(" + ")})</small>` : "") : "";
      // Dock
      const y = s.act || {};
      const myTurn = s.phase === "betting" && s.turn === me && me != null;
      root.dock.querySelector(".act-ui").hidden = !myTurn;
      root.dock.querySelector(".idle-ui").hidden = me == null || myTurn;
      if (myTurn) {
        $d("check").hidden = !y.canCheck;
        $d("call").hidden = y.canCheck;
        $d("call").textContent = `Call ${ctx.money(y.callAmount)}`;
        const r = root.dock.querySelector(".raise");
        r.hidden = $d("raise").hidden = !y.canRaise;
        if (y.canRaise && !(prev && prev.turn === me && prev.phase === "betting" && prev.toCall === s.toCall)) {
          rs.min = rn.min = y.minTo;
          rs.max = rn.max = y.maxTo;
          rs.step = 1;
          rs.value = rn.value = y.minTo;
        }
        $d("raise").textContent = s.toCall ? "Raise" : "Bet";
      }
      if (me != null) {
        const mine = s.seats[me];
        $d("show").hidden = !(s.phase !== "betting" && mine.cards && !mine.cards.includes("??") && res && !res.showdown);
        $d("sitout").textContent = mine.out ? "I'm back" : "Sit out";
        $d("topup").disabled = mine.inhand && s.phase === "betting";
        $d("add_bot").hidden = !(s.bots < s.maxBots && s.seats.some(x => !x));
        $d("remove_bots").hidden = !s.bots;
      }
      const hint = root.dock.querySelector(".hint");
      const seated = s.seats.filter(Boolean).length;
      hint.textContent = me == null ? `Pick a seat to buy in (${ctx.money(s.minBuy)} to ${ctx.money(s.maxBuy)}). Blinds ${ctx.money(s.big / 2)} / ${ctx.money(s.big)}.`
        : s.phase !== "betting" && !s.seats[me].chips ? "You're out of chips. Top up to play the next hand, or stand up."
        : s.phase !== "betting" && s.seats[me].out ? "You're sitting out. Press I'm back to play the next hand."
        : s.phase === "waiting" ? (seated < 2 ? "Waiting for someone else to sit down… or press Add bot to play a house bot." : "Next hand in a moment…")
        : !myTurn && s.phase === "betting" && s.turn != null ? `${s.seats[s.turn].name} to act…` : "";
      t.set(s.phase === "betting" ? s.left : null, s.duration);
      status.textContent = s.phase === "betting" ? ({ preflop: "Pre-flop", flop: "The flop", turn: "The turn", river: "The river" }[s.street] || "")
        : s.phase === "between" ? "Hand over" : "Waiting for players";
      if (myTurn && !(prev && prev.turn === me && prev.phase === "betting")) ctx.FX.sound("ding");
      // Dec 27: the house dealer calls the streets and your turn (../../voice.js), silent until recorded
      if (window.AceTableVoice) {
        AceTableVoice.cue("he-street", s.phase === "betting" ? s.hand + ":" + s.street : "-", s.phase === "betting" ? "he-" + s.street : null);
        AceTableVoice.cue("he-myturn", myTurn ? "me:" + s.hand + ":" + s.street : "-", myTurn ? "he-your-turn" : null);
        AceTableVoice.cue("he-won", res && me != null && winners.has(me) ? "w" + s.hand : "-", res && me != null && winners.has(me) ? "he-you-win" : null);
      }
      if (res && resultFor !== s.hand && me != null && winners.has(me)) {
        resultFor = s.hand;
        const won = res.pots.filter(p => p.winners.includes(me)).reduce((a, p) => a + Math.floor(p.amount / p.winners.length), 0);
        const hand = res.pots.find(p => p.winners.includes(me))?.hand;
        ctx.pop("+" + ctx.money(won), hand || "You take it down", won >= 1000 ? "big" : true);
      } else if (res) resultFor = s.hand;
      drawOdds(s);
    }
    return { render, leave: () => { document.removeEventListener("keydown", onKey); if (last && last.mySeat != null) ctx.send("leave"); } };
  },
});

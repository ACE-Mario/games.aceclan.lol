// Ace Poker Night, online. Texas hold'em for points (no real money). The server
// (server/games/poker.py) deals, runs the betting and side pots, and only sends you your own
// hole cards until a showdown. This page draws the table and the betting buttons, deals cards
// from the deck, and slides chips into the pot and on to the winner.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const fmt = n => Number(n || 0).toLocaleString("en-GB");
  let send = null, state = null, nextTimer = 0, prev = null;

  // ---- Hand reading: name your best hand, and (with Odds on) your chance of winning -----------
  const RANKS = "23456789TJQKA";
  const RN = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "Jack", "Queen", "King", "Ace"];
  const PL = r => (r === 4 ? "Sixes" : RN[r] + "s");
  function rank5(cards) {
    const v = cards.map(c => RANKS.indexOf(c[0])).sort((a, b) => b - a);
    const flush = new Set(cards.map(c => c[1])).size === 1;
    const u = [...new Set(v)];
    let sh = -1;
    if (u.length === 5) { if (u[0] - u[4] === 4) sh = u[0]; else if (u.join() === "12,3,2,1,0") sh = 3; }
    const cnt = u.map(x => [v.filter(y => y === x).length, x]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    if (sh >= 0 && flush) return [8, sh];
    if (cnt[0][0] === 4) return [7, cnt[0][1], cnt[1][1]];
    if (cnt[0][0] === 3 && cnt[1][0] === 2) return [6, cnt[0][1], cnt[1][1]];
    if (flush) return [5, ...v];
    if (sh >= 0) return [4, sh];
    if (cnt[0][0] === 3) return [3, cnt[0][1], ...cnt.slice(1).map(x => x[1])];
    if (cnt[0][0] === 2 && cnt[1][0] === 2) return [2, cnt[0][1], cnt[1][1], cnt[2][1]];
    if (cnt[0][0] === 2) return [1, cnt[0][1], ...cnt.slice(1).map(x => x[1])];
    return [0, ...v];
  }
  const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
  const COMBOS = {};
  function combos(n) {
    if (COMBOS[n]) return COMBOS[n];
    const out = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) out.push([a, b, c, d, e]);
    return (COMBOS[n] = out);
  }
  function best(cards) {
    let top = null;
    for (const ix of combos(cards.length)) { const r = rank5(ix.map(i => cards[i])); if (!top || cmp(r, top) > 0) top = r; }
    return top;
  }
  function describe(r) {
    switch (r[0]) {
      case 8: return r[1] === 12 ? "Royal flush" : `Straight flush, ${RN[r[1]]} high`;
      case 7: return `Four ${PL(r[1])}`;
      case 6: return `Full house, ${PL(r[1])} full of ${PL(r[2])}`;
      case 5: return `Flush, ${RN[r[1]]} high`;
      case 4: return `Straight, ${RN[r[1]]} high`;
      case 3: return `Three ${PL(r[1])}`;
      case 2: return `Two pair, ${PL(r[1])} and ${PL(r[2])}`;
      case 1: return `Pair of ${PL(r[1])}`;
    }
    return `${RN[r[1]]} high`;
  }
  function holeName(h) {
    const a = RANKS.indexOf(h[0][0]), b = RANKS.indexOf(h[1][0]);
    if (a === b) return `Pocket ${PL(a)}`;
    const [hi, lo] = a > b ? [a, b] : [b, a];
    return `${RN[hi]}-${RN[lo]}${h[0][1] === h[1][1] ? " suited" : ""}`;
  }
  function handName(hole, board) {
    return board.length >= 3 ? describe(best(hole.concat(board))) : holeName(hole);
  }
  let oddsOn = localStorage.getItem("ace-poker-odds") === "1", eqKey = "", eqVal = null;
  function equity(hole, board, opps) {
    const key = hole.join() + "|" + board.join() + "|" + opps;
    if (key === eqKey) return eqVal;
    const known = new Set(hole.concat(board));
    const rest = [];
    for (const r of RANKS) for (const u of "shdc") if (!known.has(r + u)) rest.push(r + u);
    const need = 5 - board.length, sims = opps > 4 ? 500 : 900;
    let win = 0;
    for (let k = 0; k < sims; k++) {
      for (let i = 0; i < need + 2 * opps; i++) { const j = i + Math.floor(Math.random() * (rest.length - i)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      const full = board.concat(rest.slice(0, need));
      const mine = best(hole.concat(full));
      let res = 1;
      for (let o = 0; o < opps && res > 0; o++) {
        const c = cmp(mine, best(rest.slice(need + 2 * o, need + 2 * o + 2).concat(full)));
        if (c < 0) res = 0; else if (c === 0) res = Math.min(res, .5);
      }
      win += res;
    }
    eqKey = key;
    eqVal = win / sims;
    return eqVal;
  }

  // ---- Betting controls ----
  $("foldBtn").addEventListener("click", () => send("fold"));
  $("checkBtn").addEventListener("click", () => {
    const me = state.me || {};
    send(me.canCheck ? "check" : "call");
  });
  // Two presses, no browser dialog (confirm() is blocked or stalls inside the Discord Activity).
  let allinArmed = 0;
  $("allinBtn").addEventListener("click", () => {
    if (Date.now() - allinArmed < 4000) { allinArmed = 0; send("allin"); return; }
    allinArmed = Date.now();
    $("allinBtn").textContent = "Sure? Press again";
    $("allinBtn").classList.add("armed");
    setTimeout(() => { if (allinArmed && Date.now() - allinArmed >= 3900 && state) { allinArmed = 0; $("allinBtn").classList.remove("armed"); $("allinBtn").textContent = `All in (${fmt((state.table[state.mySeat] || {}).chips)})`; } }, 4000);
  });
  $("raiseRange").addEventListener("input", () => { $("raiseInput").value = $("raiseRange").value; syncRaise(); });
  $("raiseInput").addEventListener("input", syncRaise);
  $("raiseBtn").addEventListener("click", () => send("raise", { to: Number($("raiseInput").value) }));
  $("showBtn").addEventListener("click", () => send("show"));
  $("nextBtn").addEventListener("click", () => send("next_hand"));
  $("rabbitBtn").addEventListener("click", () => send("rabbit"));
  $("rebuyBtn").addEventListener("click", () => send("rebuy"));

  // ---- Quick bet sizes (Dec 29) ----------------------------------------------------------------
  // Sizes from the pot like every poker app: a pot-sized raise is "call, then raise by the pot after
  // your call", so raise-to = to call + share x (pot + what you owe). Before the flop with no raise yet
  // there's also 3x the big blind, the usual opening raise. All snap to the slider's step and stay
  // between the smallest legal raise and all in.
  const PRESETS = [["Min", "min"], ["3 BB", "3bb"], ["½ pot", 0.5], ["⅔ pot", 2 / 3], ["Pot", 1]];
  function presetTo(kind) {
    const me = state.me || {}, step = Math.max(1, Math.floor(state.big / 2));
    let to;
    if (kind === "min") to = me.minTo;
    else if (kind === "3bb") to = state.big * 3;
    else to = state.toCall + kind * ((state.pot || 0) + (me.owe || 0));
    to = Math.round(to / step) * step;
    return Math.max(me.minTo, Math.min(me.maxTo, to));
  }
  function renderPresets() {
    const box = $("betPresets"), me = state.me || {};
    const opening = state.street === "preflop" && state.toCall <= state.big && !state.bomb;
    box.innerHTML = "";
    const used = new Set();                 // two sizes that come to the same amount (often all in): show the first
    PRESETS.forEach(([label, kind]) => {
      if (kind === "3bb" && !opening) return;
      const to = presetTo(kind);
      if (used.has(to)) return;
      used.add(to);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn small";
      b.textContent = to >= me.maxTo ? `${label} (all in)` : label;
      b.title = `${state.toCall ? "Raise to" : "Bet"} ${fmt(to)}`;
      b.addEventListener("click", () => { $("raiseInput").value = to; syncRaise(); $("raiseBtn").focus(); });
      box.appendChild(b);
    });
  }

  // ---- Pre-moves (Dec 29): choose before your turn, played the moment it comes ----------------------
  // Check / Fold: check if free, else fold. Check: only if it's still free (cancelled once someone bets).
  // Call any: call whatever it is (or check). They clear on each new card and each new hand.
  const pre = { kind: null, street: "", toCall: 0 };
  document.querySelectorAll("#preBar [data-pre]").forEach(b => b.addEventListener("click", () => {
    pre.kind = pre.kind === b.dataset.pre ? null : b.dataset.pre;
    pre.street = state.handNo + ":" + state.street;
    pre.toCall = state.toCall;
    drawPre();
  }));
  function drawPre() {
    document.querySelectorAll("#preBar [data-pre]").forEach(b => {
      const on = pre.kind === b.dataset.pre;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
  }
  // Called on every redraw: drop stale pre-moves, show the bar when it's useful, play one when it's our turn.
  function runPre(s, api, mine, myTurn) {
    const here = s.handNo + ":" + s.street;
    if (pre.kind && pre.street !== here) pre.kind = null;                     // new card or new hand
    if (pre.kind === "check" && s.toCall !== pre.toCall) pre.kind = null;     // someone bet: no free check now
    const inHand = api.inGame && s.phase === "betting" && mine && mine.cards && !mine.folded && !mine.allin && !mine.out;
    $("preBar").hidden = !(inHand && !myTurn);
    if (!$("preBar").hidden) {
      const owe = s.toCall - (mine.bet || 0);
      $("preCheck").hidden = owe > 0;
      $("preCheckFold").textContent = owe > 0 ? "Fold" : "Check / Fold";
      $("preCallAny").textContent = owe > 0 ? `Call ${fmt(Math.min(owe, mine.chips))}+` : "Call any";
    }
    drawPre();
    if (!myTurn || !pre.kind) return;
    const me = s.me || {}, kind = pre.kind;
    pre.kind = null;
    let move = null;
    if (kind === "checkfold") move = me.canCheck ? "check" : "fold";
    else if (kind === "check") move = me.canCheck ? "check" : null;
    else if (kind === "callany") move = me.canCheck ? "check" : "call";
    if (move) setTimeout(() => { if (state && state.turn === state.mySeat && state.phase === "betting") send(move); }, 300);
  }

  // ---- Keys (Dec 29): F fold, C (or K) check / call, R jumps to the raise box, Enter there raises ----
  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || rv.data || !state || $("actionBar").hidden) return;
    const typing = e.target.closest && e.target.closest("input, textarea, select, [contenteditable]");
    if (e.target === $("raiseInput") && e.key === "Enter") { e.preventDefault(); if (!$("raiseBtn").disabled) $("raiseBtn").click(); return; }
    if (typing) return;
    const k = e.key.toLowerCase();
    if (k === "f") { e.preventDefault(); $("foldBtn").click(); }
    else if (k === "c" || k === "k") { e.preventDefault(); $("checkBtn").click(); }
    else if (k === "r" && !$("raiseBox").hidden) { e.preventDefault(); $("raiseInput").focus(); $("raiseInput").select(); }
  });

  function syncRaise() {
    const me = state && state.me || {};
    const v = Number($("raiseInput").value);
    $("raiseRange").value = v;
    $("raiseBtn").textContent = (state.toCall ? "Raise to " : "Bet ") + fmt(v);
    $("raiseBtn").disabled = !(v >= me.minTo && v <= me.maxTo);
  }

  // The deck sits on the felt as a little pile of face-down cards.
  for (let k = 0; k < 3; k++) $("deck").appendChild(AceCards.make("??", { w: 40 }));

  // A pile of chips: more chips for bigger amounts (compared with the big blind), coloured by
  // value like casino chips: white 1, red 5, green 25, black 100, purple 500, gold 1,000.
  const DENOMS = [[1000, "#d9a21b"], [500, "#8b5cf6"], [100, "#1b1b1f"], [25, "#2fa565"], [5, "#e5484d"], [1, "#e9e6dc"]];
  const CHIP_COLORS = DENOMS.map(d => d[1]);
  function chipColors(amount, want, max) {
    let list = [];
    let left = Math.round(amount);
    for (const [v, c] of DENOMS) while (left >= v && list.length < 40) { list.push([v, c]); left -= v; }
    // Too few chips for a satisfying pile: break the biggest ones into the next size down.
    for (let guard = 0; list.length < want && guard < 30; guard++) {
      const k = list.findIndex(([v]) => v > 1);
      if (k < 0) break;
      const v = list[k][0], d = DENOMS.findIndex(x => x[0] === v), [nv, nc] = DENOMS[d + 1];
      const parts = Array.from({ length: Math.floor(v / nv) }, () => [nv, nc]);
      list.splice(k, 1, ...parts);
      list.sort((a, b) => b[0] - a[0]);
    }
    return list.slice(0, max).map(x => x[1]);
  }
  function chips(amount, big, max = 7) {
    const d = document.createElement("span");
    d.className = "chipstack";
    if (!amount) return d;
    const n = Math.max(1, Math.min(max, Math.ceil(Math.log2(amount / Math.max(1, big) + 1) * 1.6)));
    chipColors(amount, n, max).forEach((col, k) => {
      const c = document.createElement("i");
      c.style.setProperty("--c", col);
      c.style.setProperty("--k", k);
      d.appendChild(c);
    });
    return d;
  }
  const chipGhost = () => {
    const g = document.createElement("span");
    g.className = "chip-ghost";
    g.style.setProperty("--c", CHIP_COLORS[Math.floor(Math.random() * (CHIP_COLORS.length - 1))]);
    return g;
  };

  // Seats sit round an oval, with you at the bottom.
  // On a narrow table (phones) the side seats come in so their name plates stay on the screen.
  function seatPos(i, n, mine) {
    const k = ((i - (mine ?? 0)) % n + n) % n;
    const a = Math.PI / 2 + (k / n) * Math.PI * 2;
    const w = $("seatsRing").offsetWidth || 800;
    const rx = Math.max(30, Math.min(43, 50 - 56 / w * 100));
    return { x: 50 + Math.cos(a) * rx, y: 50 + Math.sin(a) * 40 };
  }

  function render(s, api) {
    state = s;
    // Where the bets and pot were before this redraw, so chips can slide from there.
    const before = { bets: {} };
    document.querySelectorAll("#seatsRing .bet").forEach(b => { before.bets[b.dataset.seat] = b.getBoundingClientRect(); });
    before.pot = $("potChips").getBoundingClientRect();

    const ring = $("seatsRing");
    const felt = $("boardCards");
    ring.innerHTML = "";
    felt.innerHTML = "";
    const table = s.table || [];
    const n = s.seats.length;
    const playing = s.started && table.length;
    // After a showdown: the cards that won the main pot light up, the rest of the board dims.
    const res = s.phase === "between" && s.results && s.results.showdown ? s.results : null;
    const winCards = new Set();
    if (res && res.best) (res.pots[0] ? res.pots[0].winners : []).forEach(w => (res.best[String(w)] || []).forEach(c => winCards.add(c)));
    const spot = (el, c) => { if (winCards.size) el.classList.add(winCards.has(c) ? "win" : "lose"); return el; };

    // Seats
    s.seats.forEach((x, i) => {
      const t = table[i] || {};
      const p = seatPos(i, n, s.mySeat);
      const d = document.createElement("div");
      d.className = "pseat";
      d.dataset.seat = i;
      const turn = playing && i === s.turn && !s.over && s.phase === "betting";
      if (turn) d.classList.add("turn");
      if (t.folded) d.classList.add("folded");
      if (t.out) d.classList.add("out");
      if (i === s.mySeat) d.classList.add("mine");
      if (s.results && s.results.pots.some(pt => pt.winners.includes(i))) d.classList.add("won");
      d.style.left = p.x + "%";
      d.style.top = p.y + "%";
      const cards = document.createElement("div");
      cards.className = "pseat-cards";
      if (t.cards && i !== s.mySeat) t.cards.forEach(c => cards.appendChild(spot(AceCards.make(c, { w: 34 }), c)));
      else if (playing && i !== s.mySeat && !t.folded && !t.out && !s.over) {
        for (let k = 0; k < 2; k++) cards.appendChild(AceCards.make("??", { w: 24 }));       // their hidden hand
      }
      d.appendChild(cards);
      const plate = document.createElement("div");
      plate.className = "plate";
      plate.appendChild(AceFX.avatar(x.name, i, "main" + (turn ? " turn" : "")));
      const info = document.createElement("div");
      info.className = "plate-info";
      info.innerHTML = `<b></b><span class="chips"></span><small class="act"></small>`;
      info.querySelector("b").textContent = x.name + (x.online ? "" : " (away)");
      if (playing && !t.out) info.querySelector(".chips").append(chips(t.chips, s.big, 5), fmt(t.chips));
      else info.querySelector(".chips").textContent = playing ? "out" : "";
      const h2 = s.results && s.results.hands2 && s.results.hands2[String(i)];
      const h1 = s.results && s.results.hands && s.results.hands[String(i)];
      const hand = h1 && h2 && h2 !== h1 ? `${h1} / ${h2}` : h1;
      info.querySelector(".act").textContent = hand || (t.allin ? "All in" : t.action || "");
      plate.appendChild(info);
      d.appendChild(plate);
      if (playing && !s.over) {
        const tags = [];
        if (i === s.dealer) tags.push(["D", "dealer"]);
        if (s.phase === "betting" && i === s.sb && n > 2) tags.push(["SB", "blind"]);
        if (s.phase === "betting" && i === s.bb) tags.push(["BB", "blind"]);
        for (const [txt, cls] of tags) {
          const b = document.createElement("span");
          b.className = "chip-tag " + cls;
          b.textContent = txt;
          d.appendChild(b);
        }
        if (t.bet) {
          const b = document.createElement("span");
          b.className = "bet";
          b.dataset.seat = i;
          b.append(chips(t.bet, s.big, 4), fmt(t.bet));
          d.appendChild(b);
        }
      }
      ring.appendChild(d);
    });

    // Board and pot
    $("deck").hidden = !playing;
    $("potChips").innerHTML = "";
    if (playing) {
      for (let k = 0; k < 5; k++) {
        const c = s.board[k];
        felt.appendChild(c ? spot(AceCards.make(c, { w: 50 }), c) : Object.assign(document.createElement("div"), { className: "pcard blank" }));
      }
      // Rabbit hunt: the cards that would have come fill the empty spots, faded
      (s.rabbit || []).forEach((c, k) => {
        const slot = felt.children[(s.board || []).length + k];
        if (!slot) return;
        const el = AceCards.make(c, { w: 50 });
        el.classList.add("rabbit");
        el.title = "Rabbit hunt: this would have come";
        felt.replaceChild(el, slot);
      });
      if (s.pot) $("potChips").appendChild(chips(s.pot, s.big, 9));
      const side = (s.pots || []).length > 1 ? ` (main ${fmt(s.pots[0])}, side ${s.pots.slice(1).map(fmt).join(", ")})` : "";
      $("potText").textContent = s.pot ? `${s.bomb ? "BOMB POT · " : ""}Pot ${fmt(s.pot)}${side}` : "";
      $("potText").classList.toggle("result", !!(s.results && s.phase === "between"));
      if (s.results && s.phase === "between") {
        $("potText").textContent = s.results.pots.map(pt => `${pt.winners.map(api.seatName).join(" & ")} won ${fmt(pt.amount)}${pt.hand ? " · " + pt.hand : ""}${pt.run ? ` (board ${pt.run})` : ""}`).join(" | ")
          + (s.results.bounty ? ` | 7-2 bounty: ${api.seatName(s.results.bounty.seat)} +${fmt(s.results.bounty.amount)}` : "");
      }
    } else {
      $("potText").textContent = "Points only · no real money";
    }
    $("table").classList.toggle("bomb", !!(playing && s.bomb && s.phase === "betting"));
    // Run it twice: the second board, its winning cards lit like the first one's
    const b2 = $("boardCards2"), r2 = res && res.board2;
    b2.hidden = !r2;
    b2.innerHTML = "";
    if (r2) {
      const win2 = new Set();
      const pot2 = res.pots.find(pt => pt.run === 2);
      (pot2 ? pot2.winners : []).forEach(w => ((res.best2 || {})[String(w)] || []).forEach(c => win2.add(c)));
      r2.forEach(c => { const el = AceCards.make(c, { w: 42 }); el.classList.add(win2.has(c) ? "win" : "lose"); b2.appendChild(el); });
      b2.setAttribute("aria-label", "Second board (run it twice)");
    }
    renderHouse(s, playing);

    // My hand, fanned, with the best five named after a showdown
    const mine = s.mySeat != null && table[s.mySeat];
    $("myHand").hidden = !(mine && mine.cards);
    $("myHand").innerHTML = "";
    if (mine && mine.cards) {
      const fan = document.createElement("div");
      fan.className = "hole-fan" + (mine.folded ? " folded" : "");
      mine.cards.forEach((c, k) => {
        const card = spot(AceCards.make(c, { w: 76 }), c);
        card.style.setProperty("--r", (k - (mine.cards.length - 1) / 2) * 9 + "deg");
        fan.appendChild(card);
      });
      $("myHand").appendChild(fan);
      const label = document.createElement("span");
      label.className = "my-label";
      const real = mine.cards.every(c => c !== "??");
      const myH1 = s.results && s.results.hands && s.results.hands[String(s.mySeat)];
      const myH2 = s.results && s.results.hands2 && s.results.hands2[String(s.mySeat)];
      label.textContent = mine.folded ? "Folded" : (myH1 && myH2 && myH2 !== myH1 ? `${myH1} / ${myH2}` : myH1)
        || (real ? handName(mine.cards, s.board || []) : "Your cards");
      $("myHand").appendChild(label);
      const opps = table.filter((x, i) => i !== s.mySeat && !x.folded && !x.out && x.cards).length;
      if (oddsOn && real && !mine.folded && s.phase === "betting" && opps) {
        const eq = equity(mine.cards, s.board || [], opps);
        const odd = document.createElement("span");
        odd.className = "my-odds";
        const me = s.me || {};
        const pct = Math.round(eq * 100);
        let txt = `${pct}% to win against ${opps}`;
        if (me.callAmount && !me.canCheck) {
          const need = Math.round(me.callAmount / (s.pot + me.callAmount) * 100);
          txt += ` · calling needs ${need}%`;
          odd.classList.add(eq * 100 >= need ? "good" : "bad");
        }
        odd.textContent = txt;
        odd.title = "Your chance of winning if everyone still in sees it to the end (dealt out hundreds of times in your browser), and the share of the pot a call costs you";
        $("myHand").appendChild(odd);
      }
    }
    $("oddsBtn").hidden = !(mine && mine.cards && api.inGame);
    $("oddsBtn").classList.toggle("on", oddsOn);
    $("oddsBtn").setAttribute("aria-pressed", oddsOn);

    // After the game: how everyone did
    const ps = $("pkStats");
    ps.hidden = !(s.over && s.pstats);
    if (s.over && s.pstats) {
      // "Hands played" = hands they chose to put points in before the flop (not just a blind), of the
      // hands dealt to them: tight players are low, loose ones high. Bounties / rebuys only when they're on.
      const rules = s.rules || {};
      const cols = [["Pots won", st => st.won], ["Biggest pot", st => fmt(st.biggest)], ["Showdowns won", st => st.showdowns],
        ["Knockouts", st => st.ko], ["Most points", st => fmt(st.peak)],
        ["Hands played", st => st.dealt ? `${st.played} of ${st.dealt} (${Math.round(st.played / st.dealt * 100)}%)` : "-"]];
      if (rules.bounty) cols.push(["7-2 bounties", st => st.bounties || 0]);
      if (rules.rebuy) cols.push(["Rebuys", st => st.rebuys || 0]);
      ps.innerHTML = `<h3>How the night went</h3><div class="pk-stats-scroll"><table><thead><tr><th></th>${cols.map(c => `<th>${c[0]}</th>`).join("")}</tr></thead><tbody></tbody></table></div>`;
      const tb = ps.querySelector("tbody");
      s.seats.map((x, i) => i).sort((a, b) => (b === s.winner) - (a === s.winner) || s.pstats[b].won - s.pstats[a].won).forEach(i => {
        const st = s.pstats[i], tr = document.createElement("tr");
        if (i === s.winner) tr.className = "won";
        [s.seats[i].name, ...cols.map(c => c[1](st))].forEach((v, k) => {
          const c = document.createElement(k ? "td" : "th");
          c.textContent = v;
          tr.appendChild(c);
        });
        tb.appendChild(tr);
      });
    }

    renderReplayList(s);

    // Betting bar
    const me = s.me || {};
    const myTurn = api.inGame && s.phase === "betting" && s.turn === s.mySeat && s.mySeat != null;
    $("actionBar").hidden = !myTurn;
    if (!myTurn) allinArmed = 0;
    if (myTurn) {
      $("checkBtn").textContent = me.canCheck ? "Check" : `Call ${fmt(me.callAmount)}`;
      $("raiseBox").hidden = !me.canRaise || me.minTo >= me.maxTo;
      // No all-in when you may only call or check (a short all-in raise before you): the Call button covers it.
      $("allinBtn").hidden = !me.canRaise && (me.canCheck || mine.chips > me.callAmount);
      if (!allinArmed) { $("allinBtn").textContent = `All in (${fmt(mine.chips)})`; $("allinBtn").classList.remove("armed"); }
      const r = $("raiseRange");
      r.min = me.minTo; r.max = me.maxTo; r.step = Math.max(1, Math.floor(s.big / 2));
      if (!(Number($("raiseInput").value) >= me.minTo && Number($("raiseInput").value) <= me.maxTo) || $("raiseInput").dataset.hand !== String(s.handNo) + s.street) {
        $("raiseInput").value = me.minTo;
        $("raiseInput").dataset.hand = String(s.handNo) + s.street;
      }
      $("raiseInput").min = me.minTo; $("raiseInput").max = me.maxTo;
      syncRaise();
      renderPresets();
    }
    runPre(s, api, mine, myTurn);

    // Rebuy: out of points with rebuys left (any time, you come back in on the next deal)
    const rb = s.myRebuy;
    $("rebuyBar").hidden = !(api.inGame && rb && rb.can);
    if (rb && rb.can) {
      $("rebuyBtn").textContent = `Rebuy for ${fmt(s.options && s.options.stack)} points`;
      $("rebuyNote").textContent = (s.rebuyWait ? "The game ends soon unless you rebuy. " : "")
        + `${rb.left} rebuy${rb.left === 1 ? "" : "s"} left.`;
    }

    // Between hands
    const between = api.inGame && s.phase === "between";
    $("afterBar").hidden = !between;
    if (between) {
      $("showBtn").hidden = !(mine && mine.cards && !(s.results && s.results.showdown && !mine.folded) && !mine.out);
      $("showBtn").textContent = s.canClaim72 ? `Show 7-2 for the bounty (${fmt((s.rules || {}).bounty)} each)` : "Show my cards";
      $("showBtn").classList.toggle("primary", !!s.canClaim72);
      $("rabbitBtn").hidden = !(s.canRabbit && s.mySeat != null);
      $("nextBtn").textContent = s.rebuyWait ? "End the game now" : "Deal next hand";
      $("nextBtn").hidden = !s.isHost;
      const until = Date.now() + (s.nextIn || 0) * 1000;
      clearInterval(nextTimer);
      const tick = () => { $("nextNote").textContent = `${s.rebuyWait ? "Game ends" : "Next hand"} in ${Math.max(0, Math.ceil((until - Date.now()) / 1000))}s`; };
      tick();
      nextTimer = setInterval(tick, 500);
    } else clearInterval(nextTimer);

    // Status
    if (!s.started) {
      api.status("Lobby", "Texas hold'em for points. Last player with points wins.");
      api.hint(api.me.role === "player" ? "You've got a seat. Waiting for the leader to deal." : "Take a seat in the Players panel to play.");
    } else if (s.over) {
      api.status(s.winner != null ? `${api.seatName(s.winner)} wins` : "Game over", s.result, "win");
      api.hint(s.isHost ? "Press Play again for a new game." : "Waiting for the leader to start a new game.");
    } else if (s.phase === "between") {
      api.status(`Hand ${s.handNo} over`, `Blinds ${fmt(s.big / 2)} / ${fmt(s.big)}`, "win");
      api.hint(s.mySeat == null ? "You're watching." : mine.out ? "You're out of points. Watch the rest, or wait for the next game." : "");
    } else {
      const streetName = { preflop: "Pre-flop", flop: "Flop", turn: "Turn", river: "River" }[s.street];
      api.status(`Hand ${s.handNo} · ${s.bomb ? "Bomb pot · " : ""}${streetName}`, `Blinds ${fmt(s.big / 2)} / ${fmt(s.big)} · ${api.seatName(s.turn)} to act`, myTurn ? "go" : "");
      api.hint(s.mySeat == null ? "You're watching. Hole cards stay hidden until a showdown."
        : mine.out ? "You're out of points." : mine.folded ? "You folded this hand."
        : myTurn ? (me.canCheck ? "Your turn: check, bet or fold." : `Your turn: ${fmt(me.callAmount)} to call.`)
        : `Waiting for ${api.seatName(s.turn)}.`, myTurn ? "go" : "");
    }

    if (playing) motion(prev, s, before);
    dealerVoice(prev, s, playing);
    prev = s;
  }

  // ---- House rules strip (Dec 29): the table's extras, so nobody is surprised by a bomb pot ----------
  function renderHouse(s, playing) {
    const r = s.rules || {}, bits = [];
    if (r.bomb) {
      const left = r.bomb - (s.handNo % r.bomb);
      bits.push(s.bomb && s.phase === "betting" ? "💣 Bomb pot now" : `💣 Bomb pot every ${r.bomb} hands (next in ${left})`);
    }
    if (r.rit) bits.push("All in: run it twice");
    if (r.bounty) bits.push(`7-2 bounty: ${fmt(r.bounty)} from each`);
    if (r.rebuy) bits.push(`${r.rebuy === 1 ? "One rebuy" : `Up to ${r.rebuy} rebuys`} each`);
    const box = $("houseRules");
    box.hidden = !(playing && bits.length && !s.over);
    box.innerHTML = "";
    bits.forEach(b => { const el = document.createElement("span"); el.textContent = b; box.appendChild(el); });
  }

  // ---- The dealer's voice (Dec 27, ../voice.js) ---------------------------------------------------------
  // Only speaks lines the person has recorded (voice/recorded.json); otherwise these calls do nothing.
  // Hand names come from the server ("Full house, kings full of sevens"): the first words pick the line.
  const HAND_LINE = [["Royal flush", "hand-royal"], ["Straight flush", "hand-straight-flush"], ["Four of a kind", "hand-quads"],
    ["Full house", "hand-full-house"], ["Flush", "hand-flush"], ["Straight", "hand-straight"], ["Three of a kind", "hand-trips"],
    ["Two pair", "hand-two-pair"], ["Pair", "hand-pair"], ["High card", "hand-high-card"]];
  function dealerVoice(p, s, playing) {
    if (!window.AceTableVoice) return;
    // "-" before the game starts, so the very first hand gets its line too
    AceTableVoice.cue("hand", playing && (s.phase === "betting" || s.phase === "between") ? s.handNo : "-", playing ? "new-hand" : null);
    if (!playing) return;
    const n = (s.board || []).length;
    AceTableVoice.cue("street", s.handNo + ":" + n, n === 3 ? "flop" : n === 4 ? "turn" : n === 5 ? "river" : null);
    AceTableVoice.cue("myturn", s.phase === "betting" && s.turn === s.mySeat ? "me:" + s.handNo + ":" + n : "-", s.turn === s.mySeat ? "your-turn" : null);
    // someone just went all in (their line changed to "... (all in)")
    (s.table || []).forEach((t, i) => AceTableVoice.cue("allin" + i, s.handNo + ":" + (t.allin ? 1 : 0), t.allin ? "all-in" : null));
    if (p && p.phase !== "between" && s.phase === "between" && s.results) {
      const pot = (s.results.pots || [])[0] || {};
      const hand = HAND_LINE.find(([name]) => (pot.hand || "").startsWith(name));
      if (s.results.showdown && hand) AceTableVoice.say(hand[1]);
      AceTableVoice.say((pot.winners || []).includes(s.mySeat) ? "you-win" : (pot.winners || []).length > 1 ? "split-pot" : "pot-goes");
    }
    AceTableVoice.cue("bomb", s.bomb ? "bomb:" + s.handNo : "-", s.bomb ? "bomb-pot" : null);
    AceTableVoice.cue("twice", s.results && s.results.board2 ? "rit:" + s.handNo : "-", s.results && s.results.board2 ? "run-twice" : null);
    AceTableVoice.cue("bounty", s.results && s.results.bounty ? "b:" + s.handNo : "-", s.results && s.results.bounty ? "bounty" : null);
    AceTableVoice.cue("over", s.over ? "over" : "on", s.over ? "game-over" : null);
  }

  // ---- Hand replays: watchers only ------------------------------------------------------------
  // People watching (the Watch buttons) get a list of the finished hands at this table. Opening one
  // asks the server for every hole card, every move and everyone's chance of winning at each
  // moment (server/games/poker.py spectator_ask). Players at the table never get this: the server
  // only answers watchers, and live hole cards stay hidden from everyone until a showdown.
  const STREET_AT = { 0: "pre-flop", 3: "flop", 4: "turn", 5: "river" };
  const rv = { data: null, k: 0, timer: 0, asking: false };
  function renderReplayList(s) {
    const box = $("pkReplays");
    const list = s.spectating ? (s.replays || []) : [];
    box.hidden = !s.spectating;
    if (!s.spectating) { if (rv.data) closeReplay(); return; }
    const key = list.map(h => h.no).join();
    if (box.dataset.key === key && box.childElementCount) return;
    box.dataset.key = key;
    box.innerHTML = `<h3>Hand replays</h3><p class="muted small">Only people watching see these. Every hand's cards, move by move, with each player's chance of winning.</p>`;
    if (!list.length) {
      box.insertAdjacentHTML("beforeend", `<p class="muted small pk-rl-empty">Finished hands show up here.</p>`);
      return;
    }
    const ul = document.createElement("div");
    ul.className = "pk-rl";
    list.forEach(h => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pk-rl-item";
      b.dataset.spectateOk = "";                     // room.css dims other buttons for watchers
      b.innerHTML = `<b></b><span></span><small></small>`;
      b.querySelector("b").textContent = `Hand ${h.no}`;
      b.querySelector("span").textContent = `${h.winners.join(" & ")} won ${fmt(h.pot)}`;
      b.querySelector("small").textContent = h.showdown ? (h.hand || "Showdown") : "Everyone else folded";
      b.addEventListener("click", () => openReplay(h.no));
      ul.appendChild(b);
    });
    box.appendChild(ul);
  }
  function openReplay(no) {
    const api = render.api;
    if (!api || rv.asking) return;
    rv.asking = true;
    api.socket.timeout(15000).emit("action", { type: "watch_ask", what: "replay", hand: no }, (err, res) => {
      rv.asking = false;
      if (err) return api.error("The server didn't answer. Try again.");
      if (!res || res.error) return api.error((res && res.error) || "Couldn't open that hand.");
      rv.data = res.replay;
      rv.k = 0;
      $("replayView").hidden = false;
      drawReplay();
      $("replayView").querySelector(".pk-rv-next").focus();
    });
  }
  function closeReplay() {
    clearInterval(rv.timer);
    rv.timer = 0;
    rv.data = null;
    $("replayView").hidden = true;
    $("replayView").innerHTML = "";
  }
  function goTo(k) {
    if (!rv.data) return;
    rv.k = Math.max(0, Math.min(rv.data.frames.length - 1, k));
    if (rv.k === rv.data.frames.length - 1) { clearInterval(rv.timer); rv.timer = 0; }
    drawReplay();
  }
  function togglePlay() {
    if (rv.timer) { clearInterval(rv.timer); rv.timer = 0; drawReplay(); return; }
    if (rv.k >= rv.data.frames.length - 1) rv.k = 0;
    rv.timer = setInterval(() => goTo(rv.k + 1), 1300);
    drawReplay();
  }
  // Who was lucky and who was good: how far behind each winner ever was, and who lost as a big favourite.
  function luckLines(d) {
    const res = d.results || {}, pots = res.pots || [];
    const winners = [...new Set(pots.flatMap(p => p.winners))];
    const contested = d.frames.filter(f => f.live.length > 1);
    if (!res.showdown) return [`Everyone else folded, so nobody had to show. These are the cards they held.`];
    const out = [];
    winners.forEach(w => {
      let low = null;
      contested.forEach(f => { const e = f.eq[String(w)]; if (e != null && (low == null || e < low.e)) low = { e, at: STREET_AT[f.board.length] }; });
      if (!low) return;
      if (low.e <= 30) out.push(`${d.names[w]} was only ${Math.round(low.e)}% to win on the ${low.at} and still got there. Lucky.`);
      else if (low.e >= 50) out.push(`${d.names[w]} was ahead the whole way.`);
      else out.push(`${d.names[w]} was ${Math.round(low.e)}% at worst (${low.at}).`);
    });
    Object.keys(d.hole).map(Number).filter(i => !winners.includes(i)).forEach(i => {
      let high = null;
      contested.forEach(f => { const e = f.eq[String(i)]; if (e != null && (high == null || e > high.e)) high = { e, at: STREET_AT[f.board.length] }; });
      const lastLive = contested.length && contested[contested.length - 1].live.includes(i);
      if (high && high.e >= 70 && lastLive) out.push(`${d.names[i]} was ${Math.round(high.e)}% to win on the ${high.at} and lost. Unlucky.`);
    });
    return out;
  }
  function drawReplay() {
    const d = rv.data, view = $("replayView");
    if (!d) return;
    const f = d.frames[rv.k], last = rv.k === d.frames.length - 1;
    const seats = Object.keys(d.hole).map(Number).sort((a, b) => a - b);
    // What each player has put in and said so far, up to this moment.
    const put = {}, said = {};
    seats.forEach(i => { put[i] = (d.blinds || {})[String(i)] || 0; });
    seats.forEach(i => { if (i === d.sb && d.sb !== d.bb) said[i] = "Small blind"; if (i === d.bb) said[i] = "Big blind"; });
    for (let k = 1; k <= rv.k; k++) {
      const st = d.frames[k].step;
      if (st && st.t === "act") { put[st.seat] = st.put; said[st.seat] = st.text; }
    }
    const st = f.step;
    let caption;
    const suit = { s: "♠", h: "♥", d: "♦", c: "♣" };
    if (!st) caption = d.bomb ? `Bomb pot: everyone puts in ${fmt(d.big * 2)} and it starts on the flop.` : `Cards are dealt. Blinds ${fmt(d.big / 2)} / ${fmt(d.big)}.`;
    else if (st.t === "street") caption = `The ${st.street}: ${st.cards.map(c => c[0].replace("T", "10") + suit[c[1]]).join(" ")}`;
    else caption = `${d.names[st.seat]}: ${st.text}`;
    if (last && rv.k > 0) caption = d.results && d.results.showdown ? `Last move: ${caption}. Showdown!` : `Last move: ${caption}.`;
    const had = view.contains(document.activeElement) ? [...document.activeElement.classList].find(c => c.startsWith("pk-rv-")) : null;
    view.innerHTML = `
      <div class="pk-rv-box">
        <div class="pk-rv-head"><h3>Hand ${d.no} replay</h3><button type="button" class="btn pk-rv-close" aria-label="Close replay">Close</button></div>
        <div class="pk-rv-felt felt-tex"><div class="pk-rv-board"></div><div class="pk-rv-pot"></div></div>
        <p class="pk-rv-cap" aria-live="polite"></p>
        <div class="pk-rv-seats"></div>
        <div class="pk-rv-end"></div>
        <div class="pk-rv-streets"></div>
        <div class="pk-rv-ctrl">
          <button type="button" class="btn pk-rv-first" aria-label="Back to the deal">⏮</button>
          <button type="button" class="btn pk-rv-prev" aria-label="Back one move">◀ Back</button>
          <button type="button" class="btn primary pk-rv-play"></button>
          <button type="button" class="btn pk-rv-next" aria-label="Next move">Next ▶</button>
          <button type="button" class="btn pk-rv-last" aria-label="Jump to the end">⏭</button>
          <span class="muted small pk-rv-count"></span>
        </div>
      </div>`;
    const q = sel => view.querySelector(sel);
    const winSet = new Set(last && d.results ? d.results.pots.flatMap(p => p.winners) : []);
    const finalBest = new Set();
    if (last && d.results && d.results.best && d.results.pots[0]) d.results.pots[0].winners.forEach(w => (d.results.best[String(w)] || []).forEach(c => finalBest.add(c)));
    for (let k = 0; k < 5; k++) {
      const c = f.board[k];
      const el = c ? AceCards.make(c, { w: 46 }) : Object.assign(document.createElement("div"), { className: "pcard blank" });
      if (c && finalBest.size) el.classList.add(finalBest.has(c) ? "win" : "lose");
      q(".pk-rv-board").appendChild(el);
    }
    q(".pk-rv-pot").textContent = `Pot ${fmt(f.pot)}`;
    q(".pk-rv-cap").textContent = caption;
    seats.forEach(i => {
      const live = f.live.includes(i), eq = f.eq[String(i)];
      const row = document.createElement("div");
      row.className = "pk-rv-seat" + (live ? "" : " folded") + (!last && st && st.seat === i ? " acting" : "") + (winSet.has(i) ? " won" : "");
      row.innerHTML = `<div class="pk-rv-who"><b></b><small></small></div><div class="pk-rv-cards"></div><div class="pk-rv-eq"><div class="pk-rv-bar"><i></i></div><span></span></div><small class="pk-rv-said"></small>`;
      const tags = [i === d.dealer ? "D" : "", i === d.sb && d.sb !== d.bb && seats.length > 2 ? "SB" : "", i === d.bb ? "BB" : ""].filter(Boolean).join(" ");
      row.querySelector("b").textContent = d.names[i] + (tags ? ` (${tags})` : "");
      row.querySelector(".pk-rv-who small").textContent = last ? `${fmt(d.end[i])} points` : `${fmt(d.start[i] - put[i])} points`;
      d.hole[String(i)].forEach(c => {
        const el = AceCards.make(c, { w: 34 });
        if (finalBest.size && winSet.has(i)) el.classList.add(finalBest.has(c) ? "win" : "lose");
        row.querySelector(".pk-rv-cards").appendChild(el);
      });
      const pct = live && eq != null ? eq : 0;
      row.querySelector(".pk-rv-bar i").style.width = pct + "%";
      row.querySelector(".pk-rv-eq span").textContent = live ? `${pct >= 99.95 || pct < 0.05 ? pct.toFixed(0) : pct.toFixed(1)}%` : "Folded";
      const hn = last && d.results && d.results.hands && d.results.hands[String(i)];
      row.querySelector(".pk-rv-said").textContent = hn || said[i] || "";
      q(".pk-rv-seats").appendChild(row);
    });
    if (last && d.results) {
      const end = q(".pk-rv-end");
      d.results.pots.forEach((pt, k) => {
        const p = document.createElement("p");
        p.className = "pk-rv-result";
        const runs = d.results.board2 ? 2 : 1, j = Math.floor(k / runs), potCount = d.results.pots.length / runs;
        const label = potCount === 1 ? "the pot" : (j === 0 ? "the main pot" : `side pot ${j}`);
        p.textContent = `${pt.winners.map(w => d.names[w]).join(" & ")} ${pt.winners.length > 1 ? "split" : "won"} ${label}${pt.run ? ` on board ${pt.run}` : ""} (${fmt(pt.amount)})${pt.hand ? " with " + pt.hand : ""}.`;
        end.appendChild(p);
      });
      if (d.results.board2) {                           // run it twice: show the second board too
        const p = document.createElement("div");
        p.className = "pk-rv-board pk-rv-board2";
        p.setAttribute("aria-label", "Second board");
        d.results.board2.forEach(c => p.appendChild(AceCards.make(c, { w: 36 })));
        end.prepend(p);
      }
      luckLines(d).forEach(line => { const p = document.createElement("p"); p.className = "pk-rv-luck"; p.textContent = line; end.appendChild(p); });
    }
    // Jump to a street
    const jumps = [["Deal", 0]];
    d.frames.forEach((fr, k) => { if (fr.step && fr.step.t === "street") jumps.push([fr.step.street[0].toUpperCase() + fr.step.street.slice(1), k]); });
    jumps.push(["Result", d.frames.length - 1]);
    jumps.forEach(([label, k]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn small" + (rv.k >= k && !jumps.some(([, k2]) => k2 > k && rv.k >= k2) ? " on" : "");
      b.textContent = label;
      b.addEventListener("click", () => goTo(k));
      q(".pk-rv-streets").appendChild(b);
    });
    q(".pk-rv-play").textContent = rv.timer ? "Pause" : "Play";
    q(".pk-rv-count").textContent = `${rv.k + 1} / ${d.frames.length}`;
    q(".pk-rv-first").disabled = q(".pk-rv-prev").disabled = rv.k === 0;
    q(".pk-rv-next").disabled = q(".pk-rv-last").disabled = last;
    q(".pk-rv-close").addEventListener("click", closeReplay);
    q(".pk-rv-first").addEventListener("click", () => goTo(0));
    q(".pk-rv-prev").addEventListener("click", () => goTo(rv.k - 1));
    q(".pk-rv-next").addEventListener("click", () => goTo(rv.k + 1));
    q(".pk-rv-last").addEventListener("click", () => goTo(d.frames.length - 1));
    q(".pk-rv-play").addEventListener("click", togglePlay);
    const back = had && q("." + had);
    if (back) (back.disabled ? q(".pk-rv-play") : back).focus();
  }
  $("replayView").addEventListener("click", e => { if (e.target === $("replayView")) closeReplay(); });
  document.addEventListener("keydown", e => {
    if (!rv.data) return;
    if (e.key === "Escape") closeReplay();
    else if (e.key === "ArrowRight") goTo(rv.k + 1);
    else if (e.key === "ArrowLeft") goTo(rv.k - 1);
    else if (e.key === " " && !(e.target.closest && e.target.closest("button"))) { e.preventDefault(); togglePlay(); }
  });

  // ---- Movement: dealing, bets going in, the pot going to the winner ----------------------
  function motion(p, s, before) {
    if (!p || !p.table || !p.table.length) return;
    const sameHand = p.handNo === s.handNo;
    const deck = $("deck");
    // A new hand: my two cards and everyone's backs come off the deck.
    if (!sameHand) {
      document.querySelectorAll("#myHand .pcard").forEach((c, k) => flyFaceDown(deck, c, { delay: 120 + k * 160, sound: "deal", spin: -20 }, 260 + k * 120));
      document.querySelectorAll("#seatsRing .pseat-cards .pcard").forEach((c, k) => AceFX.fly(deck, c, { delay: k * 50, duration: 360 }));
    }
    // New board cards come off the deck.
    const had = sameHand ? (p.board || []).length : 0;
    const boardCards = document.querySelectorAll("#boardCards .pcard:not(.blank):not(.rabbit)");
    // Rabbit hunt cards turn over once, when someone first asks (they aren't part of the real board)
    if (sameHand && !p.rabbit && s.rabbit) {
      document.querySelectorAll("#boardCards .pcard.rabbit").forEach((c, k) => { c.classList.add("flip-in"); c.style.animationDelay = k * 140 + "ms"; });
      AceFX.sound("deal");
    }
    boardCards.forEach((c, k) => {
      if (k >= had) flyFaceDown(deck, c, { delay: 250 + (k - had) * 140, sound: "deal", spin: 12 }, (k - had) * 160, "flip");
    });
    // A showdown: everyone's hidden cards turn face up, one player after another.
    if (p.phase !== "between" && s.phase === "between" && s.results && s.results.showdown) {
      let j = 0;
      document.querySelectorAll("#seatsRing .pseat").forEach(seat => {
        const cs = seat.querySelectorAll(".pseat-cards .pcard:not(.back)");
        cs.forEach((c, k) => { c.classList.add("flip-in"); c.style.animationDelay = (j * 260 + k * 90) + "ms"; });
        if (cs.length) j++;
      });
    }
    // Bets that have gone (into the pot at the end of a round): chips slide to the pot.
    const pot = $("potChips");
    let n = 0;
    for (const [seat, r] of Object.entries(before.bets)) {
      const t = (s.table || [])[seat] || {};
      if (sameHand && t.bet) continue;
      for (let k = 0; k < 3; k++) {
        AceFX.fly(r, pot.firstChild || pot, { ghost: chipGhost(), delay: n * 60 + k * 70, duration: 480, sound: k ? null : "chip" });
      }
      n++;
    }
    // A bet that grew: a clink.
    if (sameHand) {
      (s.table || []).forEach((t, i) => {
        const old = (p.table[i] || {}).bet || 0;
        if (t.bet > old) {
          AceFX.sound("chip");
          AceFX.pulse(document.querySelector(`#seatsRing .bet[data-seat="${i}"]`), "pop");
        }
      });
    }
    // The hand is decided: the pot slides to the winners.
    if (p.phase !== "between" && s.phase === "between" && s.results) {
      const winners = [...new Set(s.results.pots.flatMap(pt => pt.winners))];
      winners.forEach((w, j) => {
        const plate = document.querySelector(`#seatsRing .pseat[data-seat="${w}"] .plate`);
        for (let k = 0; k < 6; k++) {
          AceFX.fly(before.pot.width ? before.pot : pot, plate, {
            ghost: chipGhost(), delay: 500 + j * 200 + k * 70, duration: 600, sound: k % 2 ? null : "chip",
          });
        }
      });
      if (winners.includes(s.mySeat)) setTimeout(() => AceFX.sound("chime"), 900);
    }
  }

  // A card flies off the deck face down, lands, then turns over.
  function flyFaceDown(from, card, opts, flipDelay = 0, flipSound = null) {
    const w = card.getBoundingClientRect().width || 50;
    const ghost = AceCards.make("??", { w });
    card.style.visibility = "hidden";
    AceFX.fly(from, card, { ...opts, ghost }).then(() => {
      setTimeout(() => {
        card.style.visibility = "";
        if (!card.isConnected) return;
        card.classList.remove("flip-in");
        void card.offsetWidth;
        card.classList.add("flip-in");
        if (flipSound) AceFX.sound(flipSound);
      }, flipDelay);
    });
  }

  $("oddsBtn").addEventListener("click", () => {
    oddsOn = !oddsOn;
    localStorage.setItem("ace-poker-odds", oddsOn ? "1" : "0");
    if (state && render.api) render(state, render.api);
  });

  AceRoom.start({
    game: "poker",
    title: "Ace Poker Night",
    blurb: "Texas hold'em for the clan. Everyone starts with the same points; last one with points wins. Points only, no real money.",
    players: "2 to 9 players.",
    canSkip: true,
    options: [
      { key: "stack", label: "Starting points", choices: [["1000", "1,000 points each"], ["500", "500 points each"], ["2000", "2,000 points each"], ["5000", "5,000 points each"]] },
      { key: "blinds", label: "Blinds", choices: [["10", "Blinds 5 / 10"], ["20", "Blinds 10 / 20"], ["50", "Blinds 25 / 50"], ["100", "Blinds 50 / 100"]] },
      { key: "rise", label: "Blinds go up", choices: [["10", "Blinds double every 10 hands"], ["5", "Blinds double every 5 hands"], ["0", "Blinds never go up"]] },
      // Home-game extras (Dec 29): all off unless the leader picks them
      { key: "bomb", label: "Bomb pots", choices: [["0", "No bomb pots"], ["10", "Bomb pot every 10 hands"], ["5", "Bomb pot every 5 hands"]] },
      { key: "rit", label: "All in", choices: [["off", "All in: deal the board once"], ["on", "All in: run it twice"]] },
      { key: "seventwo", label: "7-2 bounty", choices: [["0", "No 7-2 bounty"], ["1", "7-2 bounty: 1 big blind from everyone"], ["3", "7-2 bounty: 3 big blinds from everyone"]] },
      { key: "rebuy", label: "Rebuys", choices: [["0", "No rebuys"], ["1", "One rebuy each"], ["3", "Up to 3 rebuys each"]] },
      { key: "away", label: "Someone away", choices: [["120", "The house plays their go after 2 min"], ["60", "After 1 minute"], ["300", "After 5 minutes"], ["off", "Always wait for everyone"]] },
    ],
    seatTag: (i, s) => (s.table && s.table[i] ? (s.table[i].out ? "out" : fmt(s.table[i].chips)) : ""),
    myTurn: s => s.phase === "betting" && s.turn === s.mySeat,
    rules: `<ol>
      <li>Everyone gets two private cards. Five shared cards come face up in the middle: three (the flop), then one (the turn), then one more (the river).</li>
      <li>Make the best five-card hand from your two cards and the five shared ones.</li>
      <li>The two players left of the dealer button post the small and big blinds. Then each round of betting goes round the table: <b>fold</b> (give up the hand), <b>check</b> (pass, if nobody has bet), <b>call</b> (match the bet), <b>raise</b> (bet more) or go <b>all in</b>.</li>
      <li>A raise must be at least as big as the last bet or raise. If you go all in for less than you'd need to call, a side pot is made for the others and you can only win the part you matched.</li>
      <li>If everyone else folds, you win the pot. Otherwise the best hand at the showdown wins (ties split it).</li>
      <li>Hands from best to worst: straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, pair, high card. Your best hand so far is named under your cards.</li>
      <li><b>Odds</b> (your own switch): shows your chance of winning against everyone still in, and when you face a bet, the share of the pot the call costs. If your chance is bigger, the call pays in the long run.</li>
      <li><b>Hand replays</b> are only for people watching (the Watch button): every finished hand, move by move, with everyone's cards and chance of winning. Players at the table never see them, and nobody sees hole cards while a hand is being played.</li>
      <li><b>Quick bets</b>: Min, 3 BB (opening raise), ½ pot, ⅔ pot and Pot fill in the raise box. Keys on a computer: <b>F</b> fold, <b>C</b> check or call, <b>R</b> raise box, <b>Enter</b> raises.</li>
      <li><b>Before your turn</b> you can pick Check / Fold, Check or Call any, and it's played the moment your turn comes. It clears on each new card.</li>
      <li><b>Rabbit hunt</b>: after a hand everyone folded, press Rabbit hunt to see what the rest of the board would have been.</li>
      <li>House rules the leader can switch on in the lobby:
        <b>Bomb pots</b> (every 5 or 10 hands everyone puts in two big blinds and the hand starts on the flop),
        <b>Run it twice</b> (when everyone is all in before the river, the rest of the board is dealt twice and each half of the pot goes to that board's winner),
        <b>7-2 bounty</b> (win a pot with 7-2, the worst starting hand, and show it: everyone else pays you the bounty) and
        <b>Rebuys</b> (out of points? buy back in for a fresh starting stack).</li>
      <li>The bots play by those same odds, each with its own style (careful, loose or pushy), and they do bluff now and then.</li>
    </ol>
    <p class="muted small">Points only, no real money. The leader can skip someone who's away (they check or fold).</p>`,
    render(s, api) {
      send = api.send;
      render.api = api;
      render(s, api);
    },
  });
})();

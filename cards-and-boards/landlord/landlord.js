// ACE Landlord, online: ACE's own Monopoly-style game. The server (server/games/landlord.py) rolls the dice, moves
// counters, charges rent and checks every move; this page draws the 40-space board, hops the counters round it, and
// gives you the buttons for whatever your turn needs (buy, bid, build, mortgage, trade, pay up).
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const money = n => "$" + Number(n || 0).toLocaleString("en-US");
  const N = 40;
  const ICON = { server: "🖥️", util: "⚡", loot: "🎁", patch: "📜", tax: "💸" };
  const CORNER_ICON = { 0: "💰", 10: "🔒", 20: "🛋️", 30: "🚨" };
  const JAIL = 10;
  const UTIL_ICON = { "Power Supply": "⚡", "Fibre Line": "🌐" };

  // Square -> grid cell. Payday is top-left; play runs clockwise.
  function cell(i) {
    if (i <= 10) return [1, i + 1];
    if (i < 20) return [i - 9, 11];
    if (i <= 30) return [11, 11 - (i - 20)];
    return [11 - (i - 30), 1];
  }
  const side = i => (i % 10 === 0 ? "corner" : i < 10 ? "top" : i < 20 ? "right" : i < 30 ? "bottom" : "left");

  let S = null, API = null, send = null, built = false, tiles = [], tokens = [], shown = [], tokenNames = "";
  let lastRoll = null, queue = Promise.resolve(), pending = 0, deedSq = null, trader = null;
  let auctionAt = 0, auctionLeft = 0, auctionKey = "", tradeAt = 0, tradeLeft = 0, tradeKey = "", lastCardN = 0;
  // Dec 29: heat map on/off (H), the last colour set we cheered for, and "End my turn for me" (kept per browser).
  let heatOn = false, setSeen = null, autoEnd = localStorage.getItem("ace-landlord-autoend") === "1", autoTimer = 0;

  const color = i => AceFX.color(i);
  const groupOf = (sp) => (sp.kind === "prop" ? sp.group : sp.kind);
  const districtColor = g => (S.districts[g] || [])[1] || "#777";
  const districtName = g => (g === "server" ? "Servers" : g === "util" ? "Utilities" : (S.districts[g] || [])[0] || g);

  // ---- The board ----------------------------------------------------------------------------
  function build(s) {
    const board = $("board");
    tiles.forEach(t => t.remove());
    tiles = [];
    s.spaces.forEach((sp, i) => {
      const t = el("button", "ty-tile " + side(i) + " k-" + sp.kind);
      t.type = "button";
      t.dataset.sq = i;
      const [r, c] = cell(i);
      t.style.gridRow = r;
      t.style.gridColumn = c;
      if (sp.kind === "prop") {
        const strip = el("div", "ty-strip");
        strip.style.background = districtColor(sp.group);
        strip.appendChild(el("span", "ty-pips"));
        t.appendChild(strip);
      } else {
        t.appendChild(el("div", "ty-icon", sp.kind === "corner" ? CORNER_ICON[i] : sp.kind === "util" ? UTIL_ICON[sp.name] || ICON.util : ICON[sp.kind] || ""));
      }
      t.appendChild(el("div", "ty-name", sp.name));
      const foot = el("div", "ty-foot", sp.price ? money(sp.price) : sp.kind === "tax" ? "Pay " + money(sp.amount) : "");
      t.appendChild(foot);
      t.appendChild(el("i", "ty-own"));
      t.title = sp.name + (sp.note ? ": " + sp.note : "");
      t.addEventListener("click", () => {
        // Triples on the Rush die: on your turn a click picks where to warp instead of opening the deed.
        if (S && S.phase === "warp" && S.turn === S.mySeat && S.started && !S.over && i !== S.pos[S.mySeat]) send("warp", { sq: i });
        else openDeed(i);
      });
      board.appendChild(t);
      tiles.push(t);
    });
    built = true;
  }

  function paintTiles(s) {
    if (!s.owner) {
      tiles.forEach(t => { t.classList.remove("owned", "mort"); t.style.removeProperty("--own"); });
      return;
    }
    s.spaces.forEach((sp, i) => {
      const t = tiles[i];
      const by = s.owner[i];
      t.classList.toggle("owned", by != null);
      t.classList.toggle("mort", !!s.mort[i]);
      if (by != null) t.style.setProperty("--own", color(by)); else t.style.removeProperty("--own");
      const lv = s.level[i] || 0;
      const pips = t.querySelector(".ty-pips");
      if (pips) { pips.textContent = lv === 5 ? "HOTEL" : "■".repeat(lv); pips.classList.toggle("hotel", lv === 5); }
      const foot = t.querySelector(".ty-foot");
      if (sp.price) {
        foot.textContent = by == null ? money(sp.price) : s.mort[i] ? "mortgaged" : sp.kind === "util" ? (s.rents[i] ? "rent ×dice" : "") : "rent " + money(s.rents[i]);
      }
      t.classList.toggle("landed", s.last && s.last.end === i && s.started && !s.over);
      t.classList.toggle("auction", !!(s.auction && s.auction.sq === i));
      t.classList.toggle("warpable", s.phase === "warp" && s.turn === s.mySeat && !s.over && i !== s.pos[s.turn]);
    });
    paintHeat(s);
    paintOdds(s);
  }

  // ---- Heat map: where people actually land (Dec 29) --------------------------------------------------
  // Each square glows by how often a counter has landed on it this game (s.landed, counted by the server). On by
  // the H key or the dock button, and by itself once the game is over.
  function paintHeat(s) {
    const on = !!(s.landed && heatShown(s));
    const top = on ? Math.max(1, ...s.landed) : 1;
    tiles.forEach((t, i) => {
      t.classList.toggle("heat", on);
      if (on) { t.style.setProperty("--heat", (s.landed[i] / top).toFixed(3)); t.dataset.heat = s.landed[i]; }
      else { t.style.removeProperty("--heat"); delete t.dataset.heat; }
    });
  }

  // ---- Odds of the next roll (Dec 29) --------------------------------------------------------------------
  // Chance of each total with two dice (and the Rush die's number faces, if it's on). Rush/Shortcut faces count as
  // "no extra steps" here: a fair guide, not exact. Card moves and doubles chains are left out.
  function rollOdds(s) {
    const two = new Map();
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) two.set(a + b, (two.get(a + b) || 0) + 1 / 36);
    if ((s.options || {}).dice !== "rush") return two;
    const out = new Map();
    for (const [k, p] of two) for (const extra of [1, 2, 3, 0, 0, 0]) out.set(k + extra, (out.get(k + extra) || 0) + p / 6);
    return out;
  }
  // What the next roll looks like for `seat`: per square ahead, the chance of landing there, and the rent risk.
  function nextRoll(s, seat) {
    const from = s.pos[seat], spots = [];
    let payP = 0, avg = 0, worst = null, buyP = 0;
    for (const [k, p] of rollOdds(s)) {
      const q = (from + k) % N, sp = s.spaces[q], by = s.owner[q];
      let rent = 0;
      if (by != null && by !== seat && !s.mort[q] && !s.out[by]) {
        rent = sp.kind === "util" ? k * (s.groups.util.every(x => s.owner[x] === by) ? 10 : 4) : s.rents[q];
      }
      if (q === 30) rent = 0;
      if (rent) { payP += p; avg += p * rent; if (!worst || rent > worst.rent) worst = { q, rent }; }
      if (sp.price && by == null) buyP += p;
      spots.push({ q, p, rent, free: !!(sp.price && by == null) });
    }
    return { spots, payP, avg, worst, buyP };
  }
  function paintOdds(s) {
    tiles.forEach(t => { t.classList.remove("odds", "risk", "free"); delete t.dataset.odds; });
    const me = s.mySeat;
    if (!s.started || s.over || me == null || s.out[me] || s.turn !== me || s.phase !== "roll" || s.jail[me]) return;
    for (const sp of nextRoll(s, me).spots) {
      const t = tiles[sp.q];
      if (!t || sp.p < 0.02) continue;
      t.classList.add("odds", sp.rent ? "risk" : sp.free ? "free" : "odds");
      t.dataset.odds = Math.round(sp.p * 100) + "%";
    }
  }

  // ---- Counters -----------------------------------------------------------------------------
  function tokenSpot(i, sq, all) {
    const t = tiles[sq];
    if (!t) return { x: 0, y: 0 };
    const here = all.map((q, j) => [q, j]).filter(([q, j]) => q === sq && !(S.out || [])[j]);
    const k = here.findIndex(([, j]) => j === i);
    const n = here.length;
    const cx = t.offsetLeft + t.offsetWidth / 2, cy = t.offsetTop + t.offsetHeight / 2;
    const sz = Math.min(t.offsetWidth, t.offsetHeight);
    const off = n > 1 ? (k - (n - 1) / 2) * sz * 0.24 : 0;
    const vertical = side(sq) === "left" || side(sq) === "right";
    return vertical ? { x: cx + off, y: cy + sz * 0.12 } : { x: cx + off * (side(sq) === "corner" ? 0.9 : 0.8), y: cy + sz * 0.18 + (n > 3 && k % 2 ? sz * 0.18 : 0) };
  }
  function layout() {
    tokens.forEach((tok, i) => {
      if (!tok) return;
      const sq = shown[i] ?? 0;
      const p = tokenSpot(i, sq, shown);
      tok.style.left = p.x + "px";
      tok.style.top = p.y + "px";
      tok.hidden = !!(S.out || [])[i];
      tok.classList.toggle("jailed", !!((S.jail || [])[i]) && sq === JAIL);
    });
  }
  window.addEventListener("resize", () => S && layout());
  // The board also changes size without the window doing so (the lobby/result bar comes and goes, the stage
  // opens): put the counters back on their squares whenever it does.
  if (window.ResizeObserver) new ResizeObserver(() => { if (S) { layout(); paintDeed(); } }).observe($("board"));

  // ---- Dice -----------------------------------------------------------------------------------
  const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  let seenRoll = 0;     // the newest move number we've animated (for Rush chains)
  // The Rush die (option "dice" = "rush"): a red third die showing 1-3 pips, RUSH or a Shortcut arrow.
  function showRush(face, spin) {
    const die = $("rushDie");
    if (!die) return;
    die.hidden = !(S && S.started && (S.options || {}).dice === "rush");
    if (die.hidden) return;
    die.replaceChildren();
    die.className = "ty-die rush" + (typeof face === "string" ? " word" : "");
    if (typeof face === "number") for (let p = 1; p <= 9; p++) die.appendChild(el("i", PIPS[face].includes(p) ? "on" : ""));
    else die.appendChild(el("b", face === "shortcut" ? "arrow" : "", face === "shortcut" ? "↷" : face === "rush" ? "RUSH" : "?"));
    die.title = typeof face === "number" ? `Rush die: +${face}` : face === "rush" ? "Rush: after this landing, dash on to the next place nobody owns" : face === "shortcut" ? "Shortcut: move by one die or both" : "The Rush die";
    if (spin) { die.classList.remove("spin"); void die.offsetWidth; die.classList.add("spin"); }
  }
  function showDice(d, spin, face) {
    showRush(face, spin);
    [...$("dice").querySelectorAll(".ty-die:not(.rush)")].forEach((die, k) => {
      const v = d ? d[k] : k + 3;
      die.replaceChildren();
      for (let p = 1; p <= 9; p++) die.appendChild(el("i", PIPS[v].includes(p) ? "on" : ""));
      if (spin) { die.classList.remove("spin"); void die.offsetWidth; die.classList.add("spin"); }
    });
    $("dice").classList.toggle("double", !!(d && d[0] === d[1]));
  }

  async function animate(last) {
    // A Rush move arrives with the move just before it (last.chain). If we never saw that one (no buy or auction
    // stop in between), hop there first, then dash on.
    if (last.chain && last.chain.n != null && last.chain.n > seenRoll) await animate(last.chain);
    seenRoll = Math.max(seenRoll, last.n || 0);
    const fast = pending > 1;
    if (!last.dash) { showDice(last.dice, true, last.rush); AceFX.sound("roll"); }
    else if (tokens[last.seat]) AceFX.pulse(tokens[last.seat], "pop");
    // Dec 27: the banker calls doubles, and "Reported!" when a counter is sent to Jail (../voice.js)
    if (window.AceTableVoice && !fast) {
      if (last.end === JAIL && last.to !== JAIL) setTimeout(() => AceTableVoice.say("reported"), 700);
      else if (last.dice && last.dice[0] === last.dice[1]) AceTableVoice.say("doubles");
    }
    await sleep(fast ? 250 : 600);
    const tok = tokens[last.seat];
    if (last.jump) {
      shown[last.seat] = last.to;
      layout();
    } else if (last.to !== last.from) {
      if (tok) tok.classList.add("moving");
      for (let q = (last.from + 1) % N, guard = 0; guard < N; q = (q + 1) % N, guard++) {   // up to 15 with the Rush die
        shown[last.seat] = q;
        layout();
        if (tok) AceFX.pulse(tok, "hop");
        AceFX.sound("hop");
        await sleep(fast || last.dash ? 70 : 140);
        if (q === last.to) break;
      }
      if (tok) tok.classList.remove("moving");
    }
    if (last.end != null && last.end !== last.to) {
      await sleep(fast ? 150 : 450);
      if (tok) tok.classList.add("warp");
      AceFX.sound("slide");
      shown[last.seat] = last.end;
      layout();
      await sleep(fast ? 300 : 650);
      if (tok) tok.classList.remove("warp");
    }
    shown = (S.pos || []).slice();
    layout();
  }

  // ---- Deeds (tile details) ----------------------------------------------------------------------
  function deedCard(sq, s) {
    const sp = s.spaces[sq];
    const box = el("div", "ty-deed");
    const head = el("div", "ty-deed-head");
    if (sp.kind === "prop") head.style.background = districtColor(sp.group);
    else head.classList.add("plain");
    head.appendChild(el("small", "", sp.kind === "prop" ? districtName(sp.group) : sp.kind === "server" ? "Server" : sp.kind === "util" ? "Utility" : ""));
    head.appendChild(el("b", "", sp.name));
    box.appendChild(head);
    const body = el("div", "ty-deed-body");
    const row = (a, b, cls) => {
      const r = el("div", "ty-row" + (cls ? " " + cls : ""));
      r.append(el("span", "", a), el("b", "", b));
      body.appendChild(r);
    };
    const lv = s.level ? s.level[sq] : 0;
    if (sp.kind === "prop") {
      const cost = s.districts[sp.group][2];
      row("Rent", money(sp.rent[0]), lv === 0 ? "now" : "");
      row("Whole colour set", money(sp.rent[0] * 2), "");
      for (let k = 1; k <= 4; k++) row(`With ${k} house${k > 1 ? "s" : ""}`, money(sp.rent[k]), lv === k ? "now" : "");
      row("With a hotel", money(sp.rent[5]), lv === 5 ? "now" : "");
      row("Houses cost", money(cost) + " each", "sep");
      row("A hotel costs", money(cost) + " + 4 houses", "");
      row("Mortgage", money(sp.price / 2), "");
    } else if (sp.kind === "server") {
      [25, 50, 100, 200].forEach((r, k) => row(`Own ${k + 1} Server${k ? "s" : ""}`, money(r)));
      row("Mortgage", money(sp.price / 2), "sep");
    } else if (sp.kind === "util") {
      row("Own 1 Utility", "4 × dice");
      row("Own both", "10 × dice");
      row("Mortgage", money(sp.price / 2), "sep");
    } else {
      body.appendChild(el("p", "ty-note", sp.note || (sp.kind === "loot" ? "Open a Loot Box: mostly good things." :
        sp.kind === "patch" ? "Read the Patch Notes: anything could happen." : "")));
    }
    // Dec 29: how this square has done this game (from the server's counts).
    if (s.landed && s.started) {
      const bits = [`Landed on ${s.landed[sq]}×`];
      if (sp.price && s.earned && s.earned[sq]) bits.push(`earned ${money(s.earned[sq])} rent`);
      body.appendChild(el("p", "ty-note ty-sofar", bits.join(" · ")));
    }
    box.appendChild(body);
    if (sp.price) {
      const by = s.owner ? s.owner[sq] : null;
      const foot = el("div", "ty-deed-foot");
      foot.appendChild(el("span", "", by == null ? `Price ${money(sp.price)}` : `Owned by ${API.seatName(by)}${s.mort[sq] ? " · mortgaged" : ""}`));
      if (by != null) foot.style.setProperty("--own", color(by));
      box.appendChild(foot);
    }
    return box;
  }

  function manageButtons(sq, s) {
    const out = [];
    const sp = s.spaces[sq];
    if (!S.started || S.over || s.owner[sq] !== s.mySeat || s.mySeat == null || s.out[s.mySeat]) return out;
    const owing = !!s.debt && s.turn === s.mySeat;
    const spare = s.cash[s.mySeat] - (s.auction && s.auction.by === s.mySeat ? s.auction.bid : 0);
    const add = (label, action, ok) => {
      const b = el("button", "btn sm", label);
      b.type = "button";
      b.disabled = !ok;
      b.addEventListener("click", () => send(action, { sq }));
      out.push(b);
    };
    const lv = s.level[sq];
    if (sp.kind === "prop") {
      const g = s.groups[sp.group];
      const all = g.every(q => s.owner[q] === s.mySeat), anyMort = g.some(q => s.mort[q]);
      const cost = s.districts[sp.group][2];
      const even = lv <= Math.min(...g.map(q => s.level[q]));
      const sup = s.supply || [32, 12];
      const stock = lv === 4 ? sup[1] > 0 : sup[0] > 0;
      add(lv === 4 ? `Build a hotel (${money(cost)})` : `Build a house (${money(cost)})`, "level_up", all && !anyMort && lv < 5 && even && stock && spare >= cost && !owing);
      // Dec 29: one press puts a house on each of the lowest places in the set (evens it up, or one more each).
      const low = Math.min(...g.map(q => s.level[q])), lows = g.filter(q => s.level[q] === low).length;
      if (all && low < 5 && lows > 1) add(`Build on the whole set (${money(cost * lows)})`, "build_set", !anyMort && stock && spare >= cost && !owing);
      if (lv > 0) add(lv === 5 ? `Sell the hotel (+${money(cost / 2)})` : `Sell a house (+${money(cost / 2)})`, "level_down", lv >= Math.max(...g.map(q => s.level[q])));
      if (all && !stock && lv < 5) out.push(el("p", "ty-note", lv === 4 ? "The bank is out of hotels." : "The bank is out of houses."));
    }
    if (!s.mort[sq]) {
      const g = s.groups[groupOf(sp)];
      add(`Mortgage (+${money(sp.price / 2)})`, "mortgage", sp.kind !== "prop" || !g.some(q => s.level[q]));
    } else {
      const c = Math.ceil(sp.price / 2 * 1.1);
      add(`Unmortgage (${money(c)})`, "unmortgage", spare >= c && !owing);
    }
    return out;
  }

  function openDeed(sq) {
    deedSq = deedSq === sq ? null : sq;
    paintDeed();
  }
  function paintDeed() {
    const box = $("deed");
    box.hidden = deedSq == null || !S;
    if (box.hidden) return;
    box.replaceChildren();
    const close = el("button", "ty-x", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", () => { deedSq = null; paintDeed(); });
    box.append(close, deedCard(deedSq, S));
    const btns = manageButtons(deedSq, S);
    if (btns.length) {
      const row = el("div", "ty-manage");
      btns.forEach(b => row.appendChild(b));
      box.appendChild(row);
      if (S.debt && S.turn === S.mySeat) box.appendChild(el("p", "ty-note", "Pay what you owe before you build or unmortgage."));
    }
    // Anchor it next to the tile.
    const t = tiles[deedSq];
    const board = $("board");
    if (t) {
      const left = t.offsetLeft + t.offsetWidth / 2, top = t.offsetTop + t.offsetHeight / 2;
      box.style.left = Math.max(8, Math.min(board.offsetWidth - 248, left - 120)) + "px";
      box.style.top = Math.max(8, Math.min(board.offsetHeight - box.offsetHeight - 8, top - box.offsetHeight / 2)) + "px";
    }
  }

  // ---- Centre: what's happening and your buttons -------------------------------------------------
  function btn(label, onClick, cls = "", disabled = false) {
    const b = el("button", "btn " + cls, label);
    b.type = "button";
    b.disabled = disabled;
    b.addEventListener("click", onClick);
    return b;
  }

  // One line about a place, for phones (where the centre has no room for its deed): set, price, rent.
  function placeLine(sq, s) {
    const sp = s.spaces[sq];
    const p = el("p", "ty-place");
    const dot = el("i");
    dot.style.background = sp.kind === "prop" ? districtColor(sp.group) : "#9aa3b2";
    const g = s.groups[groupOf(sp)] || [];
    const have = s.mySeat != null ? g.filter(q => s.owner[q] === s.mySeat).length : 0;
    const rent = sp.kind === "prop" ? `rent ${money(sp.rent[0])}` : sp.kind === "server" ? "rent $25-$200" : "rent 4× / 10× dice";
    p.append(dot, `${sp.name} · ${districtName(groupOf(sp))} · ${money(sp.price)} · ${rent}` + (have ? ` · you own ${have} of ${g.length}` : ""));
    p.addEventListener("click", () => openDeed(sq));
    return p;
  }

  // Where a deck printed on the board sits on screen (Loot Box = ::before, Patch Notes = ::after), or null if hidden.
  let lastCash = [];   // each seat's cash at the last redraw, for the rolling counters

  function deckRect(centre, deck) {
    if (!centre) return null;
    const cs = getComputedStyle(centre, deck === "loot" ? "::before" : "::after");
    if (cs.display === "none") return null;
    const c = centre.getBoundingClientRect(), w = parseFloat(cs.width), h = parseFloat(cs.height);
    if (!w || !h) return null;
    const left = deck === "loot" ? c.left + c.width * 0.12 : c.right - c.width * 0.12 - w;
    const top = deck === "loot" ? c.top + c.height * 0.13 : c.bottom - c.height * 0.13 - h;
    return { left, top, width: w, height: h };
  }

  function paintCentre(s) {
    $("roundTag").textContent = s.started && s.round ? ` · Round ${s.round}` : "";
    const pot = $("pot");
    pot.hidden = !(s.started && (s.options || {}).jackpot === "on");
    pot.textContent = `🎰 Jackpot ${money(s.pot || 0)}`;
    const card = $("card");
    card.hidden = !s.card;
    if (s.card) {
      card.className = "ty-card " + s.card.deck;
      card.replaceChildren(el("small", "", s.card.deck === "loot" ? "🎁 Loot Box" : "📜 Patch Notes"), el("p", "", s.card.text));
      if (s.card.n !== lastCardN) {
        lastCardN = s.card.n; AceFX.sound("flip");
        // Dec 27: the card is dealt off its own deck printed on the board (the centre's ::before / ::after), so you
        // can see which pile it came from. Falls back to the old pop if the deck isn't drawn (phones hide it).
        const from = deckRect(card.closest(".ty-centre"), s.card.deck);
        if (from) AceFX.fly(from, card, { spin: -12, duration: 520 }); else AceFX.pulse(card, "pop");
        if (window.AceTableVoice) AceTableVoice.say(s.card.deck === "loot" ? "loot-box" : "patch-notes");
      }
    }
    const box = $("action");
    box.replaceChildren();
    if (!s.started || s.over) {
      box.appendChild(el("p", "ty-say", s.over ? s.result : "Buy up ACE's hangouts, charge rent, trade, and build houses and hotels on whole colour sets. Last landlord standing wins."));
      return;
    }
    const me = s.mySeat, myTurn = me != null && s.turn === me && !s.out[me];
    const who = API.seatName(s.turn);
    const sq = s.pos[s.turn];
    const sp = s.spaces[sq];

    if (s.phase === "auction" && s.auction) {
      const a = s.auction;
      const key = a.n + ":" + a.bid + ":" + a.by;
      if (key !== auctionKey) { auctionKey = key; auctionAt = Date.now(); auctionLeft = a.left; }
      const left = Math.max(0, Math.ceil(auctionLeft - (Date.now() - auctionAt) / 1000));
      box.appendChild(el("p", "ty-say big", `${a.bank ? "Bank sale" : "Auction"}: ${s.spaces[a.sq].name}`));
      box.appendChild(placeLine(a.sq, s));
      box.appendChild(el("p", "ty-say", a.by != null ? `Top bid ${money(a.bid)} by ${API.seatName(a.by)}` : `No bids yet (worth ${money(s.spaces[a.sq].price)})`));
      const clock = el("div", "ty-clock" + (left <= 3 ? " late" : ""), left + "s");
      box.appendChild(clock);
      if (me != null && !s.out[me]) {
        const row = el("div", "ty-btns");
        const mine = s.cash[me];
        for (const step of a.bid < 40 ? [10, 20, 50] : [10, 50, 100]) {
          const amt = Math.max(10, a.bid + step);
          row.appendChild(btn(`${money(amt)}`, () => send("bid", { amount: amt }), "primary", amt > mine || a.by === me));
        }
        box.appendChild(row);
        const own = el("form", "ty-bidform");
        const inp = el("input");
        inp.type = "number"; inp.min = a.bid + 1; inp.max = mine; inp.placeholder = "Your bid"; inp.inputMode = "numeric";
        const go = btn("Bid", () => {}, "", a.by === me);
        go.type = "submit";
        own.append(inp, go);
        own.addEventListener("submit", e => { e.preventDefault(); if (inp.value) send("bid", { amount: +inp.value }); });
        box.appendChild(own);
        if (a.by === me) box.appendChild(el("p", "ty-note", "You're winning. Hold on!"));
      }
      return;
    }

    if (!myTurn) {
      let text = `${who} is ` + ({ roll: s.jail[s.turn] ? "stuck in Jail" : "about to roll", buy: `deciding on ${sp.name}`, debt: "raising money", done: "finishing their turn", shortcut: "picking a Shortcut", warp: "picking where to warp" }[s.phase] || "playing");
      box.appendChild(el("p", "ty-say", text + "…"));
      if (s.phase === "buy") box.appendChild(deedCard(sq, s));
      return;
    }

    if (s.phase === "roll") {
      if (s.jail[me]) {
        box.appendChild(el("p", "ty-say big", "You're in Jail"));
        box.appendChild(el("p", "ty-say", `Roll doubles to walk out (try ${s.jail[me]} of 3), or pay to leave now.`));
        const row = el("div", "ty-btns");
        row.appendChild(btn("Roll for doubles", () => send("roll"), "primary"));
        row.appendChild(btn(`Pay ${money(s.timeoutFee)}`, () => send("pay_out"), "", s.cash[me] < s.timeoutFee));
        if (s.tokens[me]) row.appendChild(btn("Use Respawn Token", () => send("use_token")));
        box.appendChild(row);
      } else {
        box.appendChild(el("p", "ty-say big", s.again ? "Doubles! Roll again" : "Your roll"));
        box.appendChild(btn("Roll the dice", () => send("roll"), "primary big"));
        box.appendChild(oddsLine(s, me));
      }
      return;
    }
    if (s.phase === "shortcut" && s.shortcut) {
      box.appendChild(el("p", "ty-say big", "Shortcut!"));
      box.appendChild(el("p", "ty-say", "Move by one die, or both. Where would you like to land?"));
      const row = el("div", "ty-btns col");
      for (const k of s.shortcut) {
        const q = (s.pos[me] + k) % N, sp2 = s.spaces[q], by = s.owner[q];
        const what = by == null && sp2.price ? "for sale" : by != null && by !== me && !s.mort[q] ? `rent ${sp2.kind === "util" ? "×dice" : money(s.rents[q])}` : by === me ? "yours" : "";
        const b = btn(`${k} step${k > 1 ? "s" : ""}: ${sp2.name}${what ? " (" + what + ")" : ""}`, () => send("shortcut", { steps: k }), "primary");
        b.addEventListener("mouseenter", () => tiles[q] && tiles[q].classList.add("peek"));
        b.addEventListener("mouseleave", () => tiles[q] && tiles[q].classList.remove("peek"));
        row.appendChild(b);
      }
      box.appendChild(row);
      return;
    }
    if (s.phase === "warp") {
      box.appendChild(el("p", "ty-say big", "Triples! Warp anywhere"));
      box.appendChild(el("p", "ty-say", "Click any square on the board to go straight there. Passing Payday still pays."));
      return;
    }
    if (s.phase === "buy") {
      box.appendChild(deedCard(sq, s));
      box.appendChild(placeLine(sq, s));
      const row = el("div", "ty-btns");
      row.appendChild(btn(`Buy for ${money(sp.price)}`, () => send("buy"), "primary", s.cash[me] < sp.price));
      row.appendChild(btn((s.options || {}).auction === "on" ? "Auction it" : "Pass", () => send("decline")));
      box.appendChild(row);
      if (s.cash[me] < sp.price) box.appendChild(el("p", "ty-note", "Not enough cash: mortgage something (click your places) or auction it."));
      return;
    }
    if (s.phase === "debt" && s.debt) {
      const short = s.debt.amount - s.cash[me];
      box.appendChild(el("p", "ty-say big", `You owe ${money(s.debt.amount)}`));
      box.appendChild(el("p", "ty-say", short > 0 ? `You're ${money(short)} short. Click your properties to sell houses or mortgage them, or offer a trade.` : "You can cover it now."));
      const row = el("div", "ty-btns");
      row.appendChild(btn(`Pay ${money(s.debt.amount)}`, () => send("pay"), "primary", short > 0));
      // Dec 29: mortgages your odd places first, then sells houses, then mortgages whole sets, until it's covered.
      if (short > 0) row.appendChild(btn("Raise it for me", () => send("raise"), "", false));
      row.appendChild(btn("Go bankrupt", () => { if (confirmBankrupt()) send("bankrupt"); }, "danger"));
      box.appendChild(row);
      return;
    }
    if (s.phase === "done") {
      box.appendChild(el("p", "ty-say", "Build, mortgage or trade if you want, then end your turn."));
      box.appendChild(btn("End turn", () => send("end"), "primary big"));
    }
  }
  // "Next roll: 28% chance you pay rent..." under the Roll button, from nextRoll().
  function oddsLine(s, me) {
    const r = nextRoll(s, me);
    const p = el("p", "ty-odds");
    const pct = x => Math.round(x * 100) + "%";
    if (r.payP > 0) {
      p.append(el("b", "risk", pct(r.payP)), " chance you pay rent (average " + money(Math.round(r.avg / r.payP)) + ", worst " +
        money(r.worst.rent) + " on " + s.spaces[r.worst.q].name + ")");
    } else p.append(el("b", "", "No rent to pay"), " anywhere you can land this roll");
    if (r.buyP > 0) p.append(" · ", el("b", "free", pct(r.buyP)), " to land on a place for sale");
    return p;
  }

  let bankruptArmed = 0;
  function confirmBankrupt() {               // two presses, no browser dialog
    if (Date.now() - bankruptArmed < 4000) return true;
    bankruptArmed = Date.now();
    API.error("Press Go bankrupt again to confirm. You'll be out of the game.");
    return false;
  }

  // ---- Dock: players, your places, trades ----------------------------------------------------------
  function chips(i, s) {
    const wrap = el("div", "ty-chips");
    for (const [g, sqs] of Object.entries(s.groups)) {
      const owned = sqs.filter(q => s.owner[q] === i);
      if (!owned.length) continue;
      for (const q of owned) {
        const c = el("button", "ty-chip" + (s.mort[q] ? " mort" : "") + (sqs.every(x => s.owner[x] === i) ? " full" : ""));
        c.type = "button";
        c.style.setProperty("--c", g === "server" ? "#9aa3b2" : g === "util" ? "#d9c36a" : districtColor(g));
        c.title = s.spaces[q].name + (s.level[q] === 5 ? " (hotel)" : s.level[q] ? ` (${s.level[q]} house${s.level[q] > 1 ? "s" : ""})` : "") + (s.mort[q] ? " (mortgaged)" : "");
        if (s.level[q]) c.textContent = s.level[q] === 5 ? "H" : s.level[q];
        c.addEventListener("click", () => openDeed(q));
        wrap.appendChild(c);
      }
    }
    return wrap;
  }

  function paintPlayers(s) {
    const list = $("players");
    list.replaceChildren();
    s.seats.forEach((x, i) => {
      const li = el("li", (s.started && !s.over && i === s.turn ? "turn " : "") + (i === s.mySeat ? "me " : "") + (s.out && s.out[i] ? "out" : ""));
      li.style.setProperty("--av", color(i));
      li.appendChild(AceFX.avatar(x.name, i, s.started && !s.over && i === s.turn ? "turn" : ""));
      const mid = el("div", "ty-pl");
      const nm = el("b", "", x.name + (i === s.mySeat ? " (you)" : ""));
      if (s.jail && s.jail[i]) nm.appendChild(el("small", "tag", "🔒 Jail"));
      if (s.out && s.out[i]) nm.appendChild(el("small", "tag", "bankrupt"));
      if (s.tokens && s.tokens[i]) nm.appendChild(el("small", "tag", "🎟️".repeat(s.tokens[i])));
      mid.appendChild(nm);
      if (s.started && s.owner) mid.appendChild(chips(i, s));
      li.appendChild(mid);
      const cash = el("div", "ty-cash");
      const cb = el("b", "", s.cash ? money(s.cash[i]) : "");
      cash.appendChild(cb);
      // Dec 27: cash rolls to its new value like a counter, and flashes green (paid) or red (paying), so you can see
      // rent change hands. Your own money also clinks.
      if (s.cash && lastCash[i] != null && lastCash[i] !== s.cash[i] && s.started) {
        AceFX.countUp(cb, lastCash[i], s.cash[i], money, 650);
        AceFX.pulse(cb, s.cash[i] > lastCash[i] ? "up" : "down");
        if (i === s.mySeat) AceFX.sound(s.cash[i] > lastCash[i] ? "coins" : "chip");
      }
      if (s.worth) cash.appendChild(el("small", "", "worth " + money(s.worth[i])));
      li.appendChild(cash);
      list.appendChild(li);
    });
    lastCash = s.cash ? s.cash.slice() : [];
  }

  function paintTradeBox(s) {
    const box = $("tradeBox");
    const t = s.trade;
    box.hidden = !t;
    if (!t) return;
    const key = t.n;
    if (key !== tradeKey) { tradeKey = key; tradeAt = Date.now(); tradeLeft = t.left; }
    box.replaceChildren();
    box.appendChild(el("small", "", `Trade offer · ${Math.max(0, Math.ceil(tradeLeft - (Date.now() - tradeAt) / 1000))}s`));
    const side = (who, part) => {
      const d = el("div", "ty-side");
      d.appendChild(el("b", "", who + " gives"));
      const ul = el("ul");
      part.sq.forEach(q => {
        const li = el("li", "", s.spaces[q].name);
        const sp = s.spaces[q];
        li.style.setProperty("--c", sp.kind === "prop" ? districtColor(sp.group) : "#9aa3b2");
        if (s.mort[q]) li.appendChild(el("small", "", " (mortgaged)"));
        ul.appendChild(li);
      });
      if (part.cash) ul.appendChild(el("li", "cash", money(part.cash)));
      if (part.tokens) ul.appendChild(el("li", "cash", `${part.tokens} Respawn Token${part.tokens > 1 ? "s" : ""}`));
      if (!ul.children.length) ul.appendChild(el("li", "none", "nothing"));
      d.appendChild(ul);
      return d;
    };
    const row = el("div", "ty-sides");
    row.append(side(API.seatName(t.from), t.give), side(API.seatName(t.to), t.get));
    box.appendChild(row);
    for (const [who, part] of [[t.to, t.give], [t.from, t.get]]) {
      const due = part.sq.filter(q => s.mort[q]).reduce((a, q) => a + interestOf(q, s), 0);
      if (due) box.appendChild(el("p", "ty-note", `${API.seatName(who)} pays the bank ${money(due)} interest (10%) for taking over mortgaged places.`));
    }
    const btns = el("div", "ty-btns");
    if (s.mySeat === t.to) {
      btns.appendChild(btn("Accept", () => send("accept"), "primary"));
      btns.appendChild(btn("Counter", () => counter(t)));
      btns.appendChild(btn("Decline", () => send("reject")));
    } else if (s.mySeat === t.from) {
      btns.appendChild(btn("Take it back", () => send("reject")));
    } else {
      btns.appendChild(el("p", "ty-note", `Waiting for ${API.seatName(t.to)}…`));
    }
    box.appendChild(btns);
  }

  const interestOf = (q, s) => Math.ceil(Math.floor(s.spaces[q].price / 2) * 0.1);

  // Counter an offer: decline it and open the trade builder with the same deal the other way round, to change.
  function counter(t) {
    const own = q => S.owner[q];
    trader = {
      to: t.from,
      give: new Set(t.get.sq.filter(q => own(q) === S.mySeat)), get: new Set(t.give.sq.filter(q => own(q) === t.from)),
      giveCash: t.get.cash || 0, getCash: t.give.cash || 0, giveTok: t.get.tokens ? 1 : 0, getTok: t.give.tokens ? 1 : 0,
    };
    send("reject");
    paintTrader();
  }

  // The trade builder: pick a player, tick what changes hands, add cash.
  function tradable(s, seat) {
    return Object.values(s.groups).flatMap(sqs => sqs.filter(q => s.owner[q] === seat && !sqs.some(x => s.level[x])));
  }
  function openTrader() {
    const s = S;
    const me = s.mySeat;
    const others = s.seats.map((_, i) => i).filter(i => i !== me && !s.out[i]);
    if (!others.length) return;
    trader = trader || { to: others[0], give: new Set(), get: new Set(), giveCash: 0, getCash: 0, giveTok: 0, getTok: 0 };
    if (!others.includes(trader.to)) trader.to = others[0];
    paintTrader();
  }
  function paintTrader() {
    const box = $("trader");
    box.hidden = !trader || !S || !S.started || S.over;
    if (box.hidden) return;
    const s = S, me = s.mySeat;
    box.replaceChildren();
    const close = el("button", "ty-x", "×");
    close.type = "button";
    close.addEventListener("click", () => { trader = null; paintTrader(); });
    box.appendChild(close);
    box.appendChild(el("h3", "", "Offer a trade"));
    const pick = el("div", "ty-who");
    s.seats.forEach((x, i) => {
      if (i === me || s.out[i]) return;
      const b = btn(x.name, () => { if (!trader) return; trader.to = i; trader.get.clear(); trader.getCash = 0; trader.getTok = 0; paintTrader(); }, i === trader.to ? "on" : "");
      b.style.setProperty("--av", color(i));
      pick.appendChild(b);
    });
    box.appendChild(pick);
    const cols = el("div", "ty-cols");
    const column = (title, seat, set, cashKey, tokKey) => {
      const c = el("div", "ty-col");
      c.appendChild(el("b", "", title));
      const list = tradable(s, seat);
      if (!list.length) c.appendChild(el("p", "ty-note", s.owner.some(o => o === seat) ? "Nothing to trade (sell houses first)." : "No places yet."));
      list.forEach(q => {
        const lab = el("label", "ty-tick");
        const cb = el("input");
        cb.type = "checkbox";
        cb.checked = set.has(q);
        cb.addEventListener("change", () => { cb.checked ? set.add(q) : set.delete(q); });
        const sp = s.spaces[q];
        const dot = el("i");
        dot.style.background = sp.kind === "prop" ? districtColor(sp.group) : "#9aa3b2";
        lab.append(cb, dot, document.createTextNode(sp.name + (s.mort[q] ? " (mortgaged)" : "")));
        c.appendChild(lab);
      });
      const cashRow = el("label", "ty-cashin");
      const inp = el("input");
      inp.type = "number"; inp.min = 0; inp.max = s.cash[seat]; inp.step = 10; inp.value = trader[cashKey] || "";
      inp.placeholder = "0";
      inp.addEventListener("input", () => { trader[cashKey] = Math.max(0, Math.min(s.cash[seat], +inp.value || 0)); });
      cashRow.append("Cash $", inp);
      c.appendChild(cashRow);
      if (s.tokens[seat]) {
        const tl = el("label", "ty-tick");
        const cb = el("input");
        cb.type = "checkbox";
        cb.checked = !!trader[tokKey];
        cb.addEventListener("change", () => { trader[tokKey] = cb.checked ? 1 : 0; });
        tl.append(cb, document.createTextNode("A Respawn Token 🎟️"));
        c.appendChild(tl);
      }
      return c;
    };
    cols.append(column("You give", me, trader.give, "giveCash", "giveTok"), column(`${API.seatName(trader.to)} gives`, trader.to, trader.get, "getCash", "getTok"));
    box.appendChild(cols);
    const sum = el("div", "ty-tsum");
    box.appendChild(sum);
    paintTradeSum(sum);
    cols.addEventListener("input", () => paintTradeSum(sum));
    cols.addEventListener("change", () => paintTradeSum(sum));
    const go = btn("Send offer", () => {
      if (!trader) return;                       // a double tap: the first one already sent it
      send("offer", {
        to: trader.to,
        give: { sq: [...trader.give], cash: trader.giveCash || 0, tokens: trader.giveTok || 0 },
        get: { sq: [...trader.get], cash: trader.getCash || 0, tokens: trader.getTok || 0 },
      });
      trader = null;
      paintTrader();
    }, "primary");
    box.appendChild(go);
  }

  // Dec 29: the deal at a glance while you build it: list value each way, and any colour set it would finish.
  function paintTradeSum(box) {
    if (!trader || !S) return;
    const s = S, me = s.mySeat, them = trader.to;
    const val = (set, cash) => [...set].reduce((a, q) => a + (s.mort[q] ? s.spaces[q].price / 2 : s.spaces[q].price), 0) + (cash || 0);
    const give = val(trader.give, trader.giveCash), get = val(trader.get, trader.getCash);
    box.replaceChildren();
    const line = el("p", "ty-tval");
    line.append(`You give ${money(give)} · you get ${money(get)} `, el("b", get >= give ? "up" : "down", get === give ? "(even)" : `(${get > give ? "+" : "−"}${money(Math.abs(get - give))})`));
    box.appendChild(line);
    const owner = s.owner.slice();
    trader.give.forEach(q => { owner[q] = them; });
    trader.get.forEach(q => { owner[q] = me; });
    for (const [g, sqs] of Object.entries(s.groups)) {
      if (g === "server" || g === "util") continue;
      for (const [who, label] of [[me, "you"], [them, API.seatName(them)]]) {
        if (sqs.every(q => owner[q] === who) && !sqs.every(q => s.owner[q] === who)) {
          const n = el("p", "ty-note ty-tset" + (who === me ? " mine" : ""), `This finishes the ${districtName(g)} set for ${label}.`);
          n.style.setProperty("--c", districtColor(g));
          box.appendChild(n);
        }
      }
    }
    box.appendChild(el("p", "ty-note", "List prices (mortgaged places at half). Bots tell you what they'd want if they say no."));
  }

  // ---- After the game -------------------------------------------------------------------------------
  function paintStats(s) {
    const box = $("tyStats");
    const show = s.started && s.over && s.stats && s.stats.length;
    box.hidden = !show;
    if (!show) return;
    box.replaceChildren(el("h3", "", "How it went"));
    const table = el("table");
    const head = el("tr");
    ["", "Worth", "Rent in", "Rent out", "Bought", "Trades"].forEach(h => head.appendChild(el("th", "", h)));
    table.appendChild(head);
    s.seats.forEach((x, i) => {
      const st = s.stats[i];
      const tr = el("tr", i === s.winner ? "won" : "");
      [x.name, money(s.worth[i]), money(st.rent_got), money(st.rent_paid), st.bought, st.trades].forEach((v, k) => tr.appendChild(el(k ? "td" : "th", "", v)));
      table.appendChild(tr);
    });
    box.appendChild(table);
    if (s.history && s.history.length > 1) box.appendChild(worthChart(s));
    const best = (k) => s.stats.reduce((b, st, i) => (st[k] > (b ? s.stats[b[0]][k] : 0) ? [i] : b), null);
    const ul = el("ul");
    const line = (label, k, fmt) => {
      const b = best(k);
      if (!b) return;
      const li = el("li");
      li.append(el("span", "", label), el("b", "", API.seatName(b[0])), el("em", "", fmt(s.stats[b[0]][k])));
      ul.appendChild(li);
    };
    line("Biggest rent bill", "biggest_rent", money);
    line("Most trips to Jail", "timeouts", v => v + "×");
    line("Jackpot winnings", "jackpots", money);
    line("Paydays", "paydays", v => v + "×");
    // Dec 29: from the per-square counts: the place that paid its owner most, and the busiest square.
    if (s.earned && s.landed) {
      const bestSq = s.earned.reduce((b, v, q) => (v > (b == null ? 0 : s.earned[b]) ? q : b), null);
      if (bestSq != null) {
        const li = el("li");
        const by = s.owner[bestSq];
        li.append(el("span", "", "Best buy"), el("b", "", s.spaces[bestSq].name), el("em", "", money(s.earned[bestSq]) + " rent" + (by != null ? " · " + API.seatName(by) : "")));
        ul.appendChild(li);
      }
      const busy = s.landed.reduce((b, v, q) => (v > s.landed[b] ? q : b), 0);
      if (s.landed[busy]) {
        const li = el("li");
        li.append(el("span", "", "Busiest square"), el("b", "", s.spaces[busy].name), el("em", "", s.landed[busy] + " landings"));
        ul.appendChild(li);
      }
    }
    box.appendChild(ul);
    box.appendChild(el("p", "ty-note", "The board shows where everyone landed: brighter squares saw more counters."));
  }

  // Everyone's net worth round by round: who led when, and when someone went broke.
  function worthChart(s) {
    const NS = "http://www.w3.org/2000/svg";
    const mk = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
    const H = s.history, W = 300, Ht = 120, L = 34, B = 16;
    const top = Math.max(100, ...H.flat());
    const x = k => L + (W - L - 4) * k / (H.length - 1), y = v => 4 + (Ht - B - 4) * (1 - v / top);
    const wrap = el("div", "ty-chart");
    wrap.appendChild(el("b", "", "Net worth by round"));
    const svg = mk("svg", { viewBox: `0 0 ${W} ${Ht}`, role: "img", "aria-label": "Net worth of each player by round" });
    for (const f of [0, 0.5, 1]) {
      svg.appendChild(mk("line", { x1: L, x2: W - 4, y1: y(top * f), y2: y(top * f), class: "grid" }));
      const t = mk("text", { x: L - 4, y: y(top * f) + 3, "text-anchor": "end" });
      t.textContent = top * f >= 1000 ? "$" + (top * f / 1000).toFixed(top * f % 1000 ? 1 : 0) + "k" : "$" + Math.round(top * f);
      svg.appendChild(t);
    }
    const last = mk("text", { x: W - 4, y: Ht - 3, "text-anchor": "end" });
    last.textContent = `Round ${H.length - 1}`;
    const first = mk("text", { x: L, y: Ht - 3 });
    first.textContent = "Start";
    svg.append(first, last);
    s.seats.forEach((p, i) => {
      // stop the line where a player went bankrupt
      let pts = [];
      for (let k = 0; k < H.length; k++) {
        pts.push(`${x(k).toFixed(1)},${y(H[k][i] || 0).toFixed(1)}`);
        if (!H[k][i] && k) break;
      }
      const line = mk("polyline", { points: pts.join(" "), fill: "none", stroke: color(i), "stroke-width": i === s.winner ? 2.6 : 1.6, "stroke-linejoin": "round" });
      const title = mk("title", {});
      title.textContent = p.name;
      line.appendChild(title);
      svg.appendChild(line);
    });
    wrap.appendChild(svg);
    const key = el("div", "ty-key");
    s.seats.forEach((p, i) => { const k = el("span", "", p.name); k.style.setProperty("--c", color(i)); key.appendChild(k); });
    wrap.appendChild(key);
    return wrap;
  }

  // ---- Render ---------------------------------------------------------------------------------------
  function render(s, api) {
    S = s; API = api; send = api.send;
    if (!built && s.spaces) build(s);
    if (!built) return;
    paintTiles(s);
    const board = $("board");
    const n = s.seats.length;
    const names = s.seats.map(x => x.name).join("|");      // a seat handed to someone else gets their letter
    if (tokens.length !== n || !s.started || names !== tokenNames) {
      tokenNames = names;
      tokens.forEach(t => t.remove());
      tokens = s.started ? s.seats.map((x, i) => {
        const num = x.name.match(/(\d+)\s*$/);
        const t = el("div", "ty-token", (x.name.trim()[0] || "?").toUpperCase() + (num ? num[1] : ""));
        t.style.setProperty("--av", color(i));
        t.title = x.name;
        board.appendChild(t);
        return t;
      }) : [];
      shown = (s.pos || []).slice();
    }
    tokens.forEach((t, i) => {
      t.classList.toggle("mine", i === s.mySeat);
      t.classList.toggle("turn", api.inGame && i === s.turn);
    });

    const last = s.last;
    if (last && lastRoll !== null && last.n !== lastRoll && pending < 2) {
      pending++;
      queue = queue.then(() => animate(last)).catch(() => {}).then(() => { pending--; });
    } else if (!pending) {
      shown = (s.pos || []).slice();
      layout();
      showDice(last ? last.dice : null, false, last ? last.rush : null);
    }
    lastRoll = last ? last.n : 0;
    if (!pending) seenRoll = lastRoll;

    paintCentre(s);
    paintPlayers(s);
    paintTradeBox(s);
    paintDeed();
    if (trader && (!s.started || s.over)) { trader = null; paintTrader(); }   // left open, it keeps what you typed
    paintStats(s);
    const canTrade = api.inGame && s.mySeat != null && !s.out[s.mySeat] && !s.trade && s.phase !== "auction";
    $("tradeBtn").hidden = !canTrade;
    if (!s.started) heatOff = false;                  // a new game: the end-of-game heat map comes back next time
    paintTools(s, api);
    cheerSet(s);
    armAutoEnd(s, api);

    const myTurn = api.inGame && s.mySeat === s.turn;
    if (window.AceTableVoice) {                       // Dec 27: the banker's lines for the big moments
      AceTableVoice.cue("started", s.started ? "on" : "off", s.started ? "game-start" : null);
      AceTableVoice.cue("myturn", myTurn && s.started && !s.over && s.phase === "roll" ? "me:" + s.round : "-", myTurn ? "your-turn" : null);
      AceTableVoice.cue("auction", s.phase === "auction" && s.auction ? "a:" + s.round + ":" + s.turn : "-", s.phase === "auction" ? "auction" : null);
      AceTableVoice.cue("trade", s.trade && s.trade.to === s.mySeat ? "t" + s.trade.n : "-", s.trade && s.trade.to === s.mySeat ? "trade-offer" : null);
      // Dec 29: Rush die moments (silent until those lines are recorded in the Voice Booth)
      AceTableVoice.cue("rushface", s.last && s.last.rush && !s.last.dash ? s.last.n + ":" + s.last.rush : "-",
        s.last && s.last.rush === "rush" ? "rush" : s.phase === "shortcut" ? "shortcut" : s.phase === "warp" ? "warp" : null);
      (s.out || []).forEach((o, i) => AceTableVoice.cue("out" + i, o ? 1 : 0, o ? "bankrupt" : null));
      AceTableVoice.cue("over", s.over ? "over" : "on", s.over ? (s.winner === s.mySeat ? "you-win" : "game-over") : null);
    }
    const tag = $("turnTag");
    tag.className = "ty-turn" + (myTurn ? " mine" : "");
    tag.replaceChildren();
    if (api.inGame) {
      tag.appendChild(AceFX.avatar(api.seatName(s.turn), s.turn, "lg"));
      tag.append(myTurn ? "Your turn!" : `${api.seatName(s.turn)}'s turn`);
    } else if (s.over && s.winner != null) {
      tag.append(`🏆 ${api.seatName(s.winner)} wins`);
    }
    document.body.classList.toggle("ty-bar", !api.inGame);

    if (!s.started) {
      api.status("Lobby", "Everyone starts on Payday with the same cash. Last landlord standing wins.");
      api.hint(s.players.find(p => p.id === s.you)?.role === "player" ? "You've got a seat. Waiting for the game to start." : "Take a seat in the Players panel to play.");
    } else if (s.over) {
      api.status(s.winner != null ? `${api.seatName(s.winner)} wins` : "Game over", s.result, "win");
      api.hint(s.isHost ? "Press Play again for a rematch." : "Waiting for the leader to start a rematch.");
    } else {
      api.status(s.phase === "auction" ? "Auction!" : `${api.seatName(s.turn)}'s turn`, `Round ${s.round}` + (s.options.length !== "last" ? ` of ${s.options.length}` : ""), myTurn ? "go" : "");
      api.hint(s.mySeat == null ? "You're watching this game." : s.out[s.mySeat] ? "You're bankrupt. Stick around and watch." :
        myTurn ? "Your turn. Click any space to see its deed." : "Click any space to see its deed. You can offer a trade any time.", myTurn ? "go" : "");
    }
  }

  // ---- Dock tools (Dec 29): heat map, End my turn for me, key help ------------------------------------
  function paintTools(s, api) {
    const box = $("tyTools");
    box.hidden = !s.started;
    if (box.hidden) return;
    box.replaceChildren();
    const heat = btn(heatShown(s) ? "Hide heat map" : "Heat map", toggleHeat, "sm" + (heatShown(s) ? " on" : ""));
    heat.title = "Light up the squares people land on most (H)";
    box.appendChild(heat);
    if (api.inGame && s.mySeat != null && !s.out[s.mySeat]) {
      const lab = el("label", "ty-auto");
      const cb = el("input");
      cb.type = "checkbox";
      cb.checked = autoEnd;
      cb.addEventListener("change", () => { autoEnd = cb.checked; localStorage.setItem("ace-landlord-autoend", autoEnd ? "1" : "0"); armAutoEnd(S, API); });
      lab.append(cb, " End my turn for me");
      lab.title = "When your turn has nothing left to do, it ends by itself after a few seconds (click anything to stop it)";
      box.appendChild(lab);
    }
    box.appendChild(el("small", "ty-keys", "Keys: Space roll / end · B buy · A auction · T trade · H heat"));
  }
  // The heat map shows when you turn it on, and by itself at the end of a game (until you turn it off).
  let heatOff = false;
  const heatShown = s => heatOn || (!!s.over && !heatOff);
  function toggleHeat() {
    if (!S) return;
    const was = heatShown(S);
    heatOn = !was;
    heatOff = was;
    paintTiles(S);
    paintTools(S, API);
  }

  // A colour set just got finished: light its squares up and cheer (once per set, s.setLast.n).
  function cheerSet(s) {
    const sl = s.setLast;
    const n = sl ? sl.n : 0;
    if (setSeen === null || !s.started) { setSeen = n; return; }
    if (n === setSeen) return;
    setSeen = n;
    if (!sl) return;
    (s.groups[sl.group] || []).forEach((q, k) => setTimeout(() => tiles[q] && AceFX.pulse(tiles[q], "pop"), 120 * k));
    AceFX.sound(sl.seat === s.mySeat ? "coins" : "flip");
    if (window.AceTableVoice) AceTableVoice.say("set-complete");
  }

  // End my turn for me: in "done" with nothing open (deed, trade builder, an offer to you), end it after 4 s.
  // Any click or key in the meantime starts the wait again.
  function armAutoEnd(s, api) {
    clearTimeout(autoTimer);
    autoTimer = 0;
    if (!autoEnd || !api.inGame || s.over || s.turn !== s.mySeat || s.phase !== "done") return;
    if (trader || deedSq != null || (s.trade && (s.trade.to === s.mySeat || s.trade.from === s.mySeat))) return;
    autoTimer = setTimeout(() => {
      if (S && S.phase === "done" && S.turn === S.mySeat && !trader && deedSq == null) send("end");
    }, 4000);
  }
  document.addEventListener("pointerdown", () => { if (autoTimer && S && API) armAutoEnd(S, API); }, true);

  // ---- Keys (Dec 29) ------------------------------------------------------------------------------------
  // Space / Enter press the big button (Roll, End turn, Pay), B buys, A auctions or passes, T opens a trade,
  // H the heat map, Esc closes the deed / trade builder. Never while typing in a box.
  document.addEventListener("keydown", e => {
    if (!S || !S.started || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target && e.target.tagName) || "";
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable)) return;
    const k = e.key.toLowerCase();
    if (k === "h") { toggleHeat(); return; }          // works after the game too, for the heat map
    if (S.over) return;
    const myTurn = S.mySeat != null && S.turn === S.mySeat && !S.out[S.mySeat];
    if (autoTimer && API) armAutoEnd(S, API);
    if (k === "escape") { if (trader) { trader = null; paintTrader(); } else if (deedSq != null) { deedSq = null; paintDeed(); } return; }
    if (k === "t" && !$("tradeBtn").hidden) { e.preventDefault(); openTrader(); return; }
    if (!myTurn) return;
    if ((k === " " || k === "enter") && /^(roll|done|debt)$/.test(S.phase)) {
      if (e.target && e.target.tagName === "BUTTON" && k === "enter") return;   // Enter on a focused button presses that one
      e.preventDefault();
      const b = $("action").querySelector(".btn.primary:not([disabled])");
      if (b) b.click();
      return;
    }
    if (k === "b" && S.phase === "buy") { e.preventDefault(); send("buy"); return; }
    if (k === "a" && S.phase === "buy") { e.preventDefault(); send("decline"); }
  });

  // Countdowns tick between server updates.
  setInterval(() => {
    if (!S || !S.started || S.over) return;
    if (S.phase === "auction" && S.auction) {
      const c = document.querySelector(".ty-clock");
      if (c) {
        const left = Math.max(0, Math.ceil(auctionLeft - (Date.now() - auctionAt) / 1000));
        if (c.textContent !== left + "s") { c.textContent = left + "s"; c.classList.toggle("late", left <= 3); if (left <= 3 && left > 0) AceFX.sound("tick"); }
      }
    }
    if (S.trade) {
      const sm = $("tradeBox").querySelector("small");
      if (sm) sm.textContent = `Trade offer · ${Math.max(0, Math.ceil(tradeLeft - (Date.now() - tradeAt) / 1000))}s`;
    }
  }, 250);

  $("tradeBtn").addEventListener("click", openTrader);

  AceRoom.start({
    game: "landlord",
    title: "ACE Landlord",
    blurb: "Monopoly-style property trading, ACE edition. Buy the clan's hangouts, charge rent, strike deals and build houses and hotels. 2 to 6 players.",
    players: "2 to 6 players.",
    canSkip: true,
    options: [
      { key: "cash", label: "Starting cash", choices: [["1500", "$1,500 each"], ["2000", "$2,000 each (longer)"], ["1000", "$1,000 each (cut-throat)"]] },
      { key: "length", label: "Game length", choices: [["last", "Last one standing"], ["30", "30 rounds, richest wins"], ["15", "15 rounds, richest wins"]] },
      { key: "dice", label: "Dice", choices: [["classic", "Two dice (classic)"], ["rush", "Two dice + the Rush die (shorter games)"]] },
      { key: "auction", label: "Unbought places", choices: [["on", "Auction what nobody buys"], ["off", "No auctions"]] },
      { key: "jackpot", label: "Chill Zone", choices: [["off", "Classic: Chill Zone is a free rest"], ["on", "House rule: taxes and fees fill a Jackpot on Chill Zone"]] },
      { key: "away", label: "Someone away", choices: [["120", "The house plays their go after 2 min"], ["60", "After 1 minute"], ["300", "After 5 minutes"], ["off", "Always wait for everyone"]] },
    ],
    seatTag: (i, s) => (s.started && s.cash ? (s.out[i] ? "bankrupt" : money(s.cash[i])) : ""),
    rules: `<ol>
      <li>Classic property-trading rules on ACE's own board. Everyone starts on <b>Payday</b> with the same cash. Roll two dice and move clockwise. Pass Payday and collect $200.</li>
      <li>Land on a property nobody owns and you can <b>buy</b> it. Pass on it and it goes to <b>auction</b>: anyone can bid, and the clock resets on every bid.</li>
      <li>Land on someone else's property and you pay them <b>rent</b>. Own a whole colour set and the rent doubles.</li>
      <li>With a whole set you can build <b>houses</b> on it, evenly across the set, then swap four houses for a <b>hotel</b>. The bank only has 32 houses and 12 hotels.</li>
      <li><b>Servers</b> charge $25, $50, $100 or $200 depending on how many the owner has. <b>Utilities</b> charge 4× the dice roll (10× if the owner has both).</li>
      <li><b>Loot Box</b> and <b>Patch Notes</b> spaces draw a card. Taxes are paid to the bank (or, with the house rule on, into a Jackpot you win by landing on Chill Zone).</li>
      <li>Land on <b>Reported!</b>, draw the card that says so, or roll three doubles in a row and you go to <b>Jail</b>. Get out by rolling doubles, paying $50, or using a Respawn Token. After three misses you pay and move.</li>
      <li>Doubles roll again. Any time, on your turn or someone else's, you can build, sell houses (half price back) and mortgage (half the price; 10% extra to pay it off), so you can raise money for an auction or a deal. Anyone can <b>offer a trade</b> at any time: properties, cash and Respawn Tokens. Whoever takes over a mortgaged place pays the bank 10% interest on it.</li>
      <li><b>Rush die</b> (if the leader turns it on): a third die. 1, 2 or 3 adds to your move. <b>RUSH</b>: once your landing is sorted out, dash on to the next place nobody owns (or, when everything's owned, the next place you'd pay rent on). <b>Shortcut</b> (↷): move by one die or both. Roll triples (both dice and the Rush die the same) and warp to any square. Never used when rolling in Jail.</li>
      <li>Can't pay? Sell houses, mortgage or trade. If you still can't, you're bankrupt and whoever you owed gets everything (owe the bank, and the bank auctions your places off). Last landlord standing wins (a very long game ends at round 150, richest wins).</li>
    </ol>`,
    render,
  });
})();

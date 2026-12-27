// ACE Casino: the floor (lobby), the wallet in the top bar, and the plumbing every table uses.
// Play money only. Each table is a room on the games server (server/games/casino_*.py) with a fixed name such as
// "casino-roulette-1"; this page joins it and hands every update to that table's module in tables/<kind>.js.
//
//   casino/                      the floor: every table, the jackpot, the richest players and the latest big wins
//   casino/?t=casino-slots       go straight to a table
//   casino/?t=...&embed=1        inside the Hangout's 3D casino: "Back" closes the panel instead of going to the floor
//
// A table module: Casino.register("roulette", { mount(root, ctx) { ...; return { render(s, prev), leave() } } })
window.Casino = (() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = n => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
  const short = n => n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + "M" : n >= 1000 ? (n / 1000) + "K" : String(n);
  const FX = window.AceFX;
  const params = new URLSearchParams(location.search);
  const EMBED = params.get("embed") === "1";
  const CHIPS = [1, 5, 25, 100, 500, 1000, 5000, 25000, 100000];
  const mods = {};
  const register = (kind, mod) => { mods[kind] = mod; };

  // ---- The floor: what's on, and the art for each table ------------------------------------------
  const GAMES = {
    blackjack: { blurb: "Beat the dealer to 21. Five seats, blackjack pays 3 to 2, with insurance, surrender and splits up to four hands.", g1: "#0d6b4b", g2: "#04281c", glow: "#2fc178",
      art: `<svg viewBox="0 0 200 120"><path d="M10 30 Q100 150 190 30" fill="none" stroke="#f0c560" stroke-width="3" opacity=".6"/>
        <g transform="translate(62 18) rotate(-12)"><rect width="52" height="74" rx="6" fill="#fffdf6" stroke="#c9bfa8"/><text x="8" y="22" font-family="Rajdhani" font-weight="700" font-size="20">A</text><path d="M26 28c6 9 18 15 18 25 0 6-5 9-9 9-4 0-7-2-8-4 0 4 2 7 6 9H21c3-2 5-5 5-9-1 2-4 4-8 4-4 0-9-3-9-9 0-10 12-16 17-25z" fill="#1a1c24"/></g>
        <g transform="translate(94 14) rotate(10)"><rect width="52" height="74" rx="6" fill="#fffdf6" stroke="#c9bfa8"/><text x="8" y="22" font-family="Rajdhani" font-weight="700" font-size="20" fill="#c8102e">K</text><path d="M14 52V38l6 5 6-10 6 10 6-5v14z" fill="#f0c560" stroke="#6d4a10"/></g>
        <circle cx="40" cy="96" r="13" fill="#1b1b22" stroke="#f0c560" stroke-width="3" stroke-dasharray="5 4"/><circle cx="160" cy="96" r="13" fill="#d93a40" stroke="#fff" stroke-width="3" stroke-dasharray="5 4"/>
        <text x="100" y="112" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="14" fill="#f0c560" letter-spacing="2">21</text></svg>` },
    roulette: { blurb: "One zero, every bet on the layout plus the racetrack's called bets. The whole table plays the same spin.", g1: "#5a0f22", g2: "#22050f", glow: "#e5484d",
      art: `<svg viewBox="0 0 200 120"><circle cx="100" cy="60" r="56" fill="#3a1d08" stroke="#f0c560" stroke-width="4"/>
        ${Array.from({ length: 18 }, (_, i) => { const a = i * 20 * Math.PI / 180, b = (i + 1) * 20 * Math.PI / 180; return `<path d="M100 60L${100 + 48 * Math.sin(a)} ${60 - 48 * Math.cos(a)}A48 48 0 0 1 ${100 + 48 * Math.sin(b)} ${60 - 48 * Math.cos(b)}Z" fill="${i === 0 ? "#1f9d5c" : i % 2 ? "#c8102e" : "#15151b"}"/>`; }).join("")}
        <circle cx="100" cy="60" r="30" fill="#6d4a10"/><circle cx="100" cy="60" r="24" fill="#b8862b"/><path d="M100 40v40M80 60h40" stroke="#f6d88a" stroke-width="5" stroke-linecap="round"/><circle cx="100" cy="60" r="7" fill="#fff0c2"/>
        <circle cx="128" cy="22" r="5" fill="#fff" stroke="#999"/></svg>` },
    wheel: { blurb: "Pick a number on the big wheel. The ACE and the Crown pay 40 to 1.", g1: "#1b2a6b", g2: "#080d2a", glow: "#3e7bfa",
      art: `<svg viewBox="0 0 200 120"><circle cx="100" cy="64" r="54" fill="#f0c560"/><circle cx="100" cy="64" r="50" fill="#13163a"/>
        ${Array.from({ length: 24 }, (_, i) => { const a = i * 15 * Math.PI / 180, b = (i + 1) * 15 * Math.PI / 180, c = ["#e9e2d0", "#3e7bfa", "#e9e2d0", "#2fc178", "#e9e2d0", "#d93a40", "#e9e2d0", "#7c3aed"][i % 8]; return `<path d="M100 64L${100 + 48 * Math.sin(a)} ${64 - 48 * Math.cos(a)}A48 48 0 0 1 ${100 + 48 * Math.sin(b)} ${64 - 48 * Math.cos(b)}Z" fill="${c}" stroke="#13163a" stroke-width="1"/>`; }).join("")}
        <circle cx="100" cy="64" r="16" fill="#f0c560" stroke="#6d4a10" stroke-width="2"/><text x="100" y="70" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="14" fill="#3a1505">ACE</text>
        <path d="M92 4h16l-8 16z" fill="#e5484d" stroke="#fff" stroke-width="1.5"/></svg>` },
    baccarat: { blurb: "Player, Banker or Tie. Closest to nine wins. Everyone bets the same deal, with the bead plate and big road.", g1: "#4a1d6e", g2: "#170828", glow: "#a78bfa",
      art: `<svg viewBox="0 0 200 120"><rect x="14" y="16" width="80" height="88" rx="40" fill="none" stroke="#3e7bfa" stroke-width="3"/><rect x="106" y="16" width="80" height="88" rx="40" fill="none" stroke="#e5484d" stroke-width="3"/>
        <text x="54" y="40" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="13" fill="#9cbcff" letter-spacing="2">PLAYER</text><text x="146" y="40" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="13" fill="#ff9a9e" letter-spacing="2">BANKER</text>
        <g transform="translate(30 50)"><rect width="30" height="42" rx="4" fill="#fffdf6"/><text x="5" y="14" font-family="Rajdhani" font-weight="700" font-size="12" fill="#c8102e">9</text></g><g transform="translate(50 54)"><rect width="30" height="42" rx="4" fill="#4b36a6" stroke="#fffdf6" stroke-width="2"/></g>
        <g transform="translate(122 50)"><rect width="30" height="42" rx="4" fill="#fffdf6"/><text x="5" y="14" font-family="Rajdhani" font-weight="700" font-size="12">8</text></g><g transform="translate(142 54)"><rect width="30" height="42" rx="4" fill="#4b36a6" stroke="#fffdf6" stroke-width="2"/></g></svg>` },
    craps: { blurb: "Roll the bones. Pass and Come, odds, place bets, the field and the hard ways, with the whole table on your dice.", g1: "#0e5c6b", g2: "#03232a", glow: "#22d3ee",
      art: `<svg viewBox="0 0 200 120"><path d="M8 100h184" stroke="#f0c560" stroke-width="3" opacity=".5"/><text x="100" y="114" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="12" fill="#f0c560" letter-spacing="4">PASS LINE</text>
        <g transform="translate(52 20) rotate(-14)"><rect width="50" height="50" rx="10" fill="#fff"/><g fill="#c8102e"><circle cx="13" cy="13" r="5"/><circle cx="37" cy="13" r="5"/><circle cx="25" cy="25" r="5"/><circle cx="13" cy="37" r="5"/><circle cx="37" cy="37" r="5"/></g></g>
        <g transform="translate(104 30) rotate(18)"><rect width="50" height="50" rx="10" fill="#fff"/><g fill="#c8102e"><circle cx="13" cy="13" r="5"/><circle cx="37" cy="37" r="5"/></g></g></svg>` },
    holdem: { blurb: "No-limit Texas hold'em against your friends. Buy in from your wallet, cash out when you stand.", g1: "#0b5a40", g2: "#04281c", glow: "#f0c560",
      art: `<svg viewBox="0 0 200 120"><ellipse cx="100" cy="64" rx="92" ry="50" fill="#3a1d08"/><ellipse cx="100" cy="64" rx="84" ry="43" fill="#0d6b4b" stroke="#f0c560" stroke-opacity=".5"/>
        ${[0, 1, 2, 3, 4].map(i => `<rect x="${50 + i * 21}" y="46" width="18" height="26" rx="3" fill="#fffdf6" stroke="#c9bfa8"/>`).join("")}
        <text x="59" y="64" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="12">A</text><text x="80" y="64" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="12" fill="#c8102e">K</text><text x="101" y="64" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="12">Q</text><text x="122" y="64" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="12" fill="#c8102e">J</text><text x="143" y="64" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="12">10</text>
        <circle cx="100" cy="96" r="8" fill="#1b1b22" stroke="#f0c560" stroke-width="2" stroke-dasharray="3 3"/><circle cx="114" cy="94" r="8" fill="#7c3aed" stroke="#fff" stroke-width="2" stroke-dasharray="3 3"/></svg>` },
    slots: { blurb: "Five reels, ten lines, one jackpot shared by every machine. Five gold coins take the lot.", g1: "#6b1050", g2: "#26051c", glow: "#ff4fa0",
      art: `<svg viewBox="0 0 200 120"><rect x="34" y="6" width="132" height="108" rx="16" fill="#2a0620" stroke="#f0c560" stroke-width="3"/><rect x="46" y="12" width="108" height="16" rx="6" fill="#ff4fa0"/><text x="100" y="24.5" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="12" fill="#fff" letter-spacing="3">JACKPOT</text>
        <rect x="46" y="36" width="108" height="56" rx="6" fill="#fffaf0"/>${[0, 1, 2].map(i => `<rect x="${50 + i * 35}" y="40" width="30" height="48" rx="4" fill="#fff" stroke="#e2d6bd"/>`).join("")}
        <text x="65" y="72" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="26" fill="#e5484d">7</text><text x="100" y="72" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="26" fill="#e5484d">7</text><text x="135" y="72" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="26" fill="#e5484d">7</text>
        <rect x="70" y="98" width="60" height="10" rx="5" fill="#f0c560"/><path d="M166 44v34" stroke="#c9bfa8" stroke-width="4"/><circle cx="166" cy="40" r="7" fill="#e5484d"/></svg>` },
    videopoker: { blurb: "Jacks or Better or Deuces Wild on your own machine. Best-hold hints and a trainer built in.", g1: "#17246b", g2: "#050a26", glow: "#3e7bfa",
      art: `<svg viewBox="0 0 200 120"><rect x="18" y="8" width="164" height="104" rx="12" fill="#0b1240" stroke="#f0c560" stroke-width="3"/><rect x="28" y="16" width="144" height="24" rx="4" fill="#050a26" stroke="#3e7bfa"/>
        <text x="34" y="27" font-family="Rajdhani" font-weight="700" font-size="8" fill="#ffe27a">ROYAL FLUSH</text><text x="166" y="27" text-anchor="end" font-family="Rajdhani" font-weight="700" font-size="8" fill="#ffe27a">4000</text>
        <text x="34" y="36" font-family="Rajdhani" font-weight="700" font-size="8" fill="#ffe27a">FOUR OF A KIND</text><text x="166" y="36" text-anchor="end" font-family="Rajdhani" font-weight="700" font-size="8" fill="#ffe27a">125</text>
        ${["10", "J", "Q", "K", "A"].map((r, i) => `<g transform="translate(${32 + i * 28} 50)"><rect width="24" height="34" rx="3" fill="#fffdf6" stroke="#c9bfa8"/><text x="12" y="20" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="13" fill="#c8102e">${r}</text><text x="12" y="31" text-anchor="middle" font-size="9" fill="#c8102e">♥</text></g>`).join("")}
        <text x="100" y="48" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="7" fill="#ffe27a" letter-spacing="2">HELD  HELD  HELD  HELD  HELD</text>
        <rect x="74" y="92" width="52" height="13" rx="6.5" fill="#3e7bfa"/><text x="100" y="102" text-anchor="middle" font-family="Rajdhani" font-weight="700" font-size="9" fill="#fff" letter-spacing="2">DRAW</text></svg>` },
  };

  // ---- Small helpers ---------------------------------------------------------------------------------
  function chipFor(amount) {
    let v = CHIPS[0];
    for (const c of CHIPS) if (c <= amount) v = c;
    return v;
  }
  function chipEl(v, tag = "span") {
    const e = document.createElement(tag);
    e.className = "chip";
    e.dataset.v = v;
    e.innerHTML = `<span>${short(v)}</span>`;
    return e;
  }
  // A pile of chips worth `amount` at (x, y) inside `parent` (percent or px strings).
  function stack(parent, amount, x, y, cls = "") {
    const s = document.createElement("div");
    s.className = "stack " + cls;
    s.style.left = x;
    s.style.top = y;
    let left = amount, n = 0;
    const chips = [];
    while (left > 0 && n < 5) {
      const v = chipFor(left);
      chips.push(v);
      left -= v;
      n++;
    }
    chips.reverse().forEach(v => s.append(chipEl(v)));
    const a = document.createElement("span");
    a.className = "amt";
    a.textContent = money(amount);
    s.append(a);
    parent.append(s);
    return s;
  }
  function toast(text, kind = "") {
    const box = $("toasts");
    // The same message again (tapping a closed table over and over): keep one, shown a little longer.
    const same = [...box.children].find(c => c.textContent === text && !c.classList.contains("out"));
    if (same) {
      clearTimeout(same._t);
      same.classList.remove("bump"); void same.offsetWidth; same.classList.add("bump");
      same._t = setTimeout(() => { same.classList.add("out"); setTimeout(() => same.remove(), 450); }, kind === "err" ? 5000 : 3800);
      return;
    }
    const t = document.createElement("div");
    t.className = "toast " + kind;
    t.textContent = text;
    box.prepend(t);
    while (box.children.length > 4) box.lastChild.remove();
    t._t = setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 450); }, kind === "err" ? 5000 : 3800);
  }
  function pop(root, text, sub, win) {
    const p = document.createElement("div");
    p.className = "result-pop " + (win ? "win" : "lose");
    p.innerHTML = (sub ? `<small>${esc(sub)}</small>` : "") + esc(text);
    root.append(p);
    setTimeout(() => p.remove(), 2700);
    if (win) { FX.sound("win"); if (win === "big") FX.confetti(180); } else FX.sound("lose");
  }
  // A countdown ring: timer(el).set(secondsLeft, totalSeconds)
  function timer(el) {
    let end = 0, total = 1, raf = 0;
    el.classList.add("timer");
    el.innerHTML = "<b></b>";
    function frame() {
      const left = Math.max(0, (end - performance.now()) / 1000);
      el.style.setProperty("--p", String(Math.min(1, left / total)));
      el.querySelector("b").textContent = Math.ceil(left);
      el.classList.toggle("low", left < 4 && left > 0);
      if (left > 0) raf = requestAnimationFrame(frame);
    }
    return {
      set(left, dur) {
        cancelAnimationFrame(raf);
        if (left == null) { el.hidden = true; return; }
        el.hidden = false;
        end = performance.now() + left * 1000;
        total = dur || left || 1;
        frame();
      },
    };
  }

  // ---- Wallet in the top bar ----------------------------------------------------------------------------
  const wallet = { shown: null, real: 0, hold: false, payAt: 0 };
  function setBalance(n, payIn) {
    wallet.real = n;
    if (payIn != null) wallet.payAt = Date.now() + payIn * 1000;
    if (!wallet.hold) showBalance();
  }
  function showBalance() {
    const el = $("bal");
    const to = wallet.real;
    if (wallet.shown === null) el.textContent = money(to);
    else if (to !== wallet.shown) {
      FX.countUp(el, wallet.shown, to, money, 700);
      const w = el.closest(".wallet");
      w.classList.remove("up", "down");
      void w.offsetWidth;
      w.classList.add(to > wallet.shown ? "up" : "down");
    }
    wallet.shown = to;
  }
  function holdBalance(on) {
    wallet.hold = !!on;
    if (!on) showBalance();
  }
  setInterval(() => {
    const left = Math.max(0, wallet.payAt - Date.now()) / 1000;
    const el = $("pay");
    if (!el || !wallet.payAt) return;
    const m = Math.floor(left / 60), s = Math.floor(left % 60);
    el.textContent = left > 0 ? `+$100 in ${m}:${String(s).padStart(2, "0")}` : "+$100 coming";
  }, 1000);

  // ---- Talking to the server --------------------------------------------------------------------------
  const api = (path, body) => fetch(AceLive.SERVER + path, body ? {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "text/plain" }, cache: "no-store",
  } : { cache: "no-store" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

  function needName() {
    return new Promise(resolve => {
      if (AceLive.name()) return resolve(AceLive.name());
      const back = document.createElement("div");
      back.className = "modal-back";
      back.innerHTML = `<form class="modal"><h2>Welcome to the ACE Casino</h2>
        <p>Play money only. Everyone gets $100 for every hour the server's up, starting now.</p>
        <label for="nm">Your name at the tables</label><input id="nm" maxlength="20" autocomplete="nickname" required>
        <div class="row">${!window.AceDiscord && !EMBED ? `<a class="btn ghost dc-signin" href="../../signin/?back=${encodeURIComponent(location.pathname + location.search)}">Sign in with Discord</a>` : ""}<button class="btn" type="submit">Walk in</button></div>
        ${!window.AceDiscord && !EMBED ? `<p class="muted" style="font-size:.85rem;margin:10px 0 0">Signing in with Discord gives you one wallet here and in the Discord activity.</p>` : ""}</form>`;
      document.body.append(back);
      back.querySelector("input").focus();
      back.querySelector("form").onsubmit = e => {
        e.preventDefault();
        const v = back.querySelector("input").value.trim();
        if (!v) return;
        AceLive.setName(v);
        back.remove();
        resolve(v);
      };
    });
  }

  // ---- The floor ----------------------------------------------------------------------------------------
  let floorTimer = 0;
  async function showFloor() {
    leaveTable();
    $("floor").hidden = false;
    $("tablePage").hidden = true;
    $("backBtn").hidden = !EMBED;                  // in the Hangout it closes the casino panel
    $("backText").textContent = "Close";
    $("tableName").textContent = "";
    document.title = "ACE Casino";
    if (!$("floor").dataset.built) buildFloor();
    refreshFloor();
    clearInterval(floorTimer);
    floorTimer = setInterval(refreshFloor, 5000);
  }
  function buildFloor() {
    $("floor").dataset.built = "1";
    $("tiles").innerHTML = "";
  }
  async function refreshFloor() {
    if ($("floor").hidden) return;
    try {
      const [me, list] = await Promise.all([api("/api/wallet", { playerId: AceLive.playerId(), name: AceLive.name() }), api("/api/casino/tables")]);
      setBalance(me.balance, me.nextPayIn);
      $("jackpot").textContent = money(list.jackpot);
      $("floorNote").hidden = true;
      $("tiles").innerHTML = list.tables.map(t => {
        const g = GAMES[t.game] || {};
        const on = t.people.length;
        return `<button class="tile" type="button" data-t="${esc(t.table)}" style="--g1:${g.g1};--g2:${g.g2};--glow:${g.glow}">
          <div class="art">${g.art || ""}</div>
          <span class="live ${on ? "on" : ""}">${on ? on + " playing" : "Open"}</span>
          <div class="tb"><h3>${esc(t.label)}</h3><p>${esc(g.blurb || "")}</p>
          <div class="who">${t.people.slice(0, 6).map(n => `<span class="p">${esc(n)}</span>`).join("") || "Nobody yet. Be the first."}</div></div></button>`;
      }).join("");
      $("leaders").innerHTML = me.leaders.map((p, i) => `<li class="${p.name === AceLive.name() ? "me" : ""}"><span class="n">${i + 1}</span><span>${esc(p.name)}</span><b>${money(p.balance)}</b></li>`).join("")
        || `<li class="muted">Nobody's been in yet.</li>`;
      drawMine(me.mine);
      $("feed").innerHTML = me.feed.map(f => `<li>${esc(f.name)} won <b>${money(f.amount)}</b> <small>at ${esc(f.game)} ${esc(f.text)}</small></li>`).join("")
        || `<li class="muted">No big wins yet. Make history.</li>`;
    } catch {
      $("floorNote").hidden = false;
    }
  }

  // Your own record: totals, and how each game has treated you (from the wallet's per-game totals).
  const GAME_NAME = { blackjack: "Blackjack", roulette: "Roulette", wheel: "Money Wheel", baccarat: "Baccarat", craps: "Craps",
    holdem: "Hold'em", slots: "Slots", videopoker: "Video Poker" };
  function drawMine(m) {
    const box = $("mine");
    if (!box) return;
    const rows = Object.entries((m && m.games) || {}).filter(([, r]) => r.bet > 0).sort((a, b) => b[1].last - a[1].last);
    if (!m || !rows.length) {
      box.innerHTML = `<p class="muted">Play a table and your record shows up here: what each game has paid you back, and your best win.</p>`;
      return;
    }
    const bet = rows.reduce((n, [, r]) => n + r.bet, 0), back = rows.reduce((n, [, r]) => n + r.back, 0), net = back - bet;
    const lucky = rows.slice().sort((a, b) => (b[1].back - b[1].bet) - (a[1].back - a[1].bet))[0];
    box.innerHTML = `<div class="mine-top"><span><small>Net</small><b class="${net >= 0 ? "up" : "down"}">${net >= 0 ? "+" : ""}${money(net)}</b></span>
        <span><small>Best win</small><b>${m.biggest ? "+" + money(m.biggest) : "–"}</b></span><span><small>Luckiest</small><b>${esc(GAME_NAME[lucky[0]] || lucky[0])}</b></span></div>
      <table class="mine-games"><tr><th>Game</th><th>Bet</th><th>Back</th><th>Net</th></tr>${rows.map(([g, r]) => {
        const n = r.back - r.bet;
        return `<tr><td>${esc(GAME_NAME[g] || g)}</td><td>${money(r.bet)}</td><td>${Math.round(r.back / r.bet * 100)}%</td><td class="${n >= 0 ? "up" : "down"}">${n >= 0 ? "+" : ""}${money(n)}</td></tr>`;
      }).join("")}</table>`;
  }

  // ---- A table ------------------------------------------------------------------------------------------
  let cur = null;          // { code, socket, view, last }
  function leaveTable() {
    if (!cur) return;
    const was = cur;
    cur = null;                                   // first, so the socket's "disconnect" doesn't say we lost the line
    try { was.view && was.view.leave && was.view.leave(); } catch { /* leaving anyway */ }
    was.socket.disconnect();
    setConn("");
    holdBalance(false);
    $("stage").innerHTML = "";
    $("dock").innerHTML = "";
  }
  function goFloor() {
    if (EMBED) { leaveTable(); parent.postMessage({ type: "ace-casino-close" }, "*"); return; }
    history.pushState(null, "", "./");
    showFloor();
  }
  function openTable(code) {
    leaveTable();
    clearInterval(floorTimer);
    $("floor").hidden = true;
    $("tablePage").hidden = false;
    $("backBtn").hidden = false;
    $("backText").textContent = EMBED && new URLSearchParams(location.search).get("t") ? "Close" : "Casino floor";
    const socket = AceLive.connect();
    const me = { code, socket, view: null, last: null, seen: new Set(), first: true };
    cur = me;
    let chip = Number(AceLive.store.get("casino-chip")) || 5;
    const ctx = {
      money, short, esc, stack, chipEl, toast, timer, FX, CHIPS,
      pop: (text, sub, win) => pop($("stage"), text, sub, win),
      holdBalance,
      get chip() { return chip; },
      setChip(v) { chip = v; AceLive.store.set("casino-chip", String(v)); },
      me: () => AceLive.playerId(),
      send(type, extra = {}) {
        return new Promise(resolve => {
          socket.timeout(6000).emit("action", { type, ...extra }, (err, res) => {
            if (err) { toast("The casino didn't answer. Check your connection.", "err"); return resolve(false); }
            if (res && res.error) { toast(res.error, "err"); FX.sound("buzz"); return resolve(false); }
            resolve(true);
          });
        });
      },
      // The chip rack: pick which chip a click puts down. Only chips you can afford light up.
      // onPick(v): optional, after a chip is picked (a table with one place to bet puts it straight down).
      rack(box, onPick) {
        box.classList.add("rack");
        const draw = bal => {
          box.innerHTML = "";
          const show = CHIPS.filter(v => v <= Math.max(bal, 5) || v <= 100);
          for (const v of show) {
            const b = chipEl(v, "button");
            b.type = "button";
            b.disabled = v > bal;
            b.classList.toggle("on", v === chip);
            b.title = money(v) + " chip";
            b.onclick = () => { ctx.setChip(v); draw(bal); if (!(onPick && onPick(v))) FX.sound("chip"); };
            box.append(b);
          }
          if (chip > bal && bal > 0) {
            const fit = CHIPS.filter(v => v <= bal).pop();
            if (fit) { chip = fit; draw(bal); }
          }
        };
        return { draw };
      },
      // Toss a chip from the rack to a spot on the table (just for show).
      toss(toEl, v) {
        const from = document.querySelector(".rack .chip.on");
        if (!from || !toEl) return;
        const a = from.getBoundingClientRect(), b = toEl.getBoundingClientRect();
        const c = chipEl(v || chip);
        c.classList.add("flying");
        c.style.left = a.left + a.width / 2 - 15 + "px";
        c.style.top = a.top + a.height / 2 - 15 + "px";
        document.body.append(c);
        c.animate([{ transform: "translate(0,0) scale(1.2)" }, { transform: `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px) scale(1)` }],
          { duration: 320, easing: "cubic-bezier(.2,.8,.3,1)" }).onfinish = () => c.remove();
        FX.sound("chip");
      },
    };
    const kind = code.split("-")[1];
    const mod = mods[kind];
    if (!mod) { toast("That table isn't here.", "err"); return showFloor(); }
    document.body.dataset.table = kind;
    $("stage").innerHTML = "";
    $("dock").innerHTML = "";
    me.view = mod.mount({ stage: $("stage"), dock: $("dock") }, ctx);
    fitStage();
    // Dec 27: "Hear how to play" for this table, if its rules have been recorded (voice/lines.json "rules-<kind>")
    if (window.AceTableVoice) AceTableVoice.init({ base: "voice/", who: "Dealer" }).then(() => AceTableVoice.rulesButton($("dock"), "rules-" + kind));

    const join = () => socket.timeout(8000).emit("join", { playerId: AceLive.playerId(), name: AceLive.name(), room: code }, (err, res) => {
      if (err) return setConn("Can't reach the casino. Retrying…");
      if (res.error) { toast(res.error, "err"); return; }
      setConn("");
    });
    socket.on("connect", () => { setConn(""); join(); });
    socket.on("connect_error", () => setConn("Can't reach the casino. Is the games server on? Retrying…"));
    socket.on("disconnect", () => { if (cur === me) setConn("Lost the connection. Reconnecting…"); });
    socket.on("state", s => {
      if (cur !== me) return;
      document.title = s.label + " · ACE Casino";
      $("tableName").textContent = s.label;
      setBalance(s.balance, s.nextPayIn);
      // New log lines pop up as toasts (not the backlog when you first sit down).
      for (const l of s.log || []) {
        const key = l.at + l.text;
        if (me.seen.has(key)) continue;
        me.seen.add(key);
        if (!me.first) toast(l.text, l.kind === "win" ? "win" : l.kind === "bad" ? "bad" : "");
      }
      me.first = false;
      ticker(s.feed);
      try { me.view.render(s, me.last); } catch (e) { console.error(e); }
      me.last = s;
    });
  }
  function setConn(msg) {
    $("conn").textContent = msg;
    $("conn").hidden = !msg;
  }
  let tickerKey = "";
  function ticker(feed) {
    const key = JSON.stringify(feed || []);
    if (key === tickerKey) return;
    tickerKey = key;
    const t = $("ticker");
    t.hidden = !feed || !feed.length;
    t.innerHTML = `<div>${(feed || []).map(f => `${esc(f.name)} won <b>${money(f.amount)}</b> at ${esc(f.game)} ${esc(f.text)}`).join(" &nbsp;✦&nbsp; ")}</div>`;
  }

  // ---- Fit the table to the window ----------------------------------------------------------------------
  // A table never scrolls: when its layout is taller or wider than the space it has (a small window, or inside
  // the Hangout), it's scaled down to fit, centred.
  let fitObs = null, fitQueued = false;
  function fitNow() {
    fitQueued = false;
    const st = $("stage"), el = st.firstElementChild;
    if (!el || st.hidden) return;
    el.style.transform = "";
    el.style.transformOrigin = "";
    el.style.marginBottom = "";
    const W = st.clientWidth, H = st.clientHeight;
    if (!W || !H) return;
    // Margins count too: a framed table (look.css) keeps clear of the status banner with its top margin.
    const cs = getComputedStyle(el), mt = parseFloat(cs.marginTop) || 0, mb = parseFloat(cs.marginBottom) || 0;
    const w = Math.max(el.scrollWidth, el.offsetWidth), h = Math.max(el.scrollHeight, el.offsetHeight) + mt + mb;
    let k = Math.min(1, W / w, H / h);
    // A phone (narrow and tall) with a tall table (craps, roulette): shrinking it to the height would make it tiny,
    // so it keeps its width and the table scrolls instead, unless fitting whole costs little.
    const kW = Math.min(1, W / w), scroll = W < 600 && k < kW * 0.8;
    st.classList.toggle("scrolls", scroll);
    if (scroll) {
      k = kW;
      el.style.marginBottom = k < 1 ? `${-(h * (1 - k))}px` : "";
      st.classList.toggle("fitted", k < 1);
      if (k < 0.995) { el.style.transformOrigin = "50% 0"; el.style.transform = `scale(${k})`; }
      return;
    }
    el.style.marginBottom = "";
    st.classList.toggle("fitted", k < 1);
    if (k < 0.995) {
      el.style.transformOrigin = "50% 0";
      el.style.transform = `translateY(${Math.max(0, (H - h * k) / 2) + mt * k - mt}px) scale(${k})`;
    } else if (mt && H > h + 1) {
      el.style.transform = `translateY(${(H - h) / 2}px)`;   // a framed table sits in the middle of the room
    }
  }
  function queueFit() { if (!fitQueued) { fitQueued = true; requestAnimationFrame(fitNow); } }
  function fitStage() {
    if (!fitObs && window.ResizeObserver) {
      fitObs = new ResizeObserver(queueFit);
      fitObs.observe($("stage"));
      fitObs.observe($("dock"));
      new MutationObserver(queueFit).observe($("stage"), { childList: true, attributes: true, attributeFilter: ["class"] });
    }
    queueFit();
    setTimeout(queueFit, 300);    // fonts and cards arriving
    setTimeout(queueFit, 1200);
  }

  // ---- Start --------------------------------------------------------------------------------------------
  async function boot() {
    if (EMBED) document.body.classList.add("embed");
    // On the website (not inside Discord or the Hangout), offer Discord sign-in: one wallet with the Discord activity.
    if (!window.AceDiscord && !EMBED && !AceLive.playerId().startsWith("d")) {
      $("signin").href = "../../signin/?back=" + encodeURIComponent(location.pathname + location.search);
      $("signin").hidden = false;
    }
    FX.soundButton && FX.soundButton();
    $("backBtn").onclick = goFloor;
    $("tiles").onclick = e => {
      const t = e.target.closest(".tile");
      if (!t) return;
      history.pushState(null, "", "?t=" + encodeURIComponent(t.dataset.t));
      openTable(t.dataset.t);
    };
    window.addEventListener("popstate", route);
    await needName();
    route();
  }
  function route() {
    const t = new URLSearchParams(location.search).get("t");
    if (t && /^casino-[a-z]+(-\d+)?$/.test(t)) openTable(t);
    else showFloor();
  }

  return { register, boot, money, short, esc, GAMES, leave: leaveTable };   // leave: the Hangout stands you up when it closes a table
})();

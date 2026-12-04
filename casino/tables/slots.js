// ACE Casino slots: your own five-reel machine, one jackpot shared by everyone in the slots room.
Casino.register("slots", {
  mount(root, ctx) {
    "use strict";
    const letter = (t, a, b) => `<defs><linearGradient id="sl${t}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <text x="50" y="74" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="74" fill="url(#sl${t})" stroke="#3a1505" stroke-width="3" paint-order="stroke">${t}</text>`;
    const ART = {
      J: letter("J", "#7ff0e0", "#0f8f84"), Q: letter("Q", "#d6b8ff", "#6b2fd6"), K: letter("K", "#a8c6ff", "#2350c8"), A: letter("A", "#ffb0b3", "#c8102e"),
      gem: `<defs><linearGradient id="slg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d6fbff"/><stop offset=".5" stop-color="#36c6e8"/><stop offset="1" stop-color="#0b5a8a"/></linearGradient></defs>
        <path d="M22 36 36 18h28l14 18-28 48z" fill="url(#slg)" stroke="#0b3a5a" stroke-width="3" stroke-linejoin="round"/><path d="M22 36h56M36 18l6 18 8-18 8 18 6-18M42 36l8 48 8-48" fill="none" stroke="#e9fdff" stroke-width="2" opacity=".8"/>`,
      bell: `<defs><linearGradient id="slb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2b0"/><stop offset=".6" stop-color="#f0c560"/><stop offset="1" stop-color="#9a6a14"/></linearGradient></defs>
        <path d="M50 14c-16 0-24 12-24 28 0 14-6 20-12 26h72c-6-6-12-12-12-26 0-16-8-28-24-28z" fill="url(#slb)" stroke="#5a3a08" stroke-width="3"/><circle cx="50" cy="76" r="8" fill="#9a6a14" stroke="#5a3a08" stroke-width="3"/><rect x="45" y="8" width="10" height="9" rx="3" fill="#9a6a14"/>`,
      crown: `<defs><linearGradient id="slc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b0"/><stop offset="1" stop-color="#c8902a"/></linearGradient></defs>
        <path d="M14 74V32l18 16 18-28 18 28 18-16v42z" fill="url(#slc)" stroke="#5a3a08" stroke-width="3" stroke-linejoin="round"/><rect x="14" y="70" width="72" height="10" rx="2" fill="#b07a1c" stroke="#5a3a08" stroke-width="3"/>
        <circle cx="50" cy="56" r="6" fill="#e5484d"/><circle cx="30" cy="62" r="4" fill="#3e7bfa"/><circle cx="70" cy="62" r="4" fill="#2fc178"/>`,
      seven: `<defs><linearGradient id="sls" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a8f"/><stop offset="1" stop-color="#a3121a"/></linearGradient></defs>
        <path d="M20 16h60v12L50 86H32l30-56H20z" fill="url(#sls)" stroke="#f0c560" stroke-width="5" stroke-linejoin="round"/>`,
      wild: `<path d="M50 4 94 50 50 96 6 50z" fill="#2a0620" stroke="#f0c560" stroke-width="5"/><path d="M50 16 82 50 50 84 18 50z" fill="#ff4fa0"/>
        <text x="50" y="56" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="22" fill="#fff">ACE</text><text x="50" y="72" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="11" fill="#fff6d8" letter-spacing="2">WILD</text>`,
      coin: `<defs><radialGradient id="slo" cx=".35" cy=".3"><stop offset="0" stop-color="#fff6c8"/><stop offset=".6" stop-color="#f0c560"/><stop offset="1" stop-color="#9a6a14"/></radialGradient></defs>
        <circle cx="50" cy="50" r="38" fill="url(#slo)" stroke="#6d4a10" stroke-width="4"/><circle cx="50" cy="50" r="29" fill="none" stroke="#9a6a14" stroke-width="3" stroke-dasharray="5 4"/>
        <text x="50" y="63" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="36" fill="#6d4a10">$</text>`,
    };
    const SYMS = Object.keys(ART);
    const svg = k => `<svg viewBox="0 0 100 100" aria-label="${k}">${ART[k]}</svg>`;
    root.stage.classList.add("sl-room");
    root.stage.innerHTML = `
      <div class="sl">
        <div class="sl-machine">
          <div class="sl-top"><small>Progressive jackpot</small><b class="jp">$0</b><span class="bulbs"></span></div>
          <div class="sl-window">
            <div class="sl-reels">${[0, 1, 2, 3, 4].map(i => `<div class="reel" data-r="${i}"><div class="strip"></div></div>`).join("")}</div>
            <svg class="sl-lines" viewBox="0 0 500 300" preserveAspectRatio="none"></svg>
          </div>
          <div class="sl-win"><span class="msg">Five gold coins anywhere wins the jackpot</span></div>
          <div class="sl-controls">
            <div class="sl-bet"><button type="button" class="minus" aria-label="Lower bet">−</button><div><small>Bet</small><b class="bet">$1</b></div><button type="button" class="plus" aria-label="Raise bet">+</button></div>
            <button class="sl-spin" type="button">SPIN</button>
            <label class="sl-auto"><input type="checkbox"> Auto</label>
          </div>
        </div>
        <aside class="sl-side">
          <section class="panel"><h2>Pays</h2><div class="sl-pays"></div></section>
          <section class="panel"><h2>Slot room</h2><ul class="feed sl-recent"></ul></section>
        </aside>
      </div>`;
    root.dock.innerHTML = `<p class="hint">10 lines, left to right. The ACE is wild. Gold coins pay anywhere.</p>`;
    const reels = [...root.stage.querySelectorAll(".reel")];
    const lines = root.stage.querySelector(".sl-lines");
    const msg = root.stage.querySelector(".sl-win .msg");
    const spinBtn = root.stage.querySelector(".sl-spin");
    const auto = root.stage.querySelector(".sl-auto input");
    let bets = [1], bet = Number(AceLive.store.get("casino-slot-bet")) || 1, spinning = false, seen = null, last = null;
    const rand = () => SYMS[Math.floor(Math.random() * SYMS.length)];
    const setCol = (r, col) => { r.querySelector(".strip").innerHTML = col.map(k => `<div class="sym" data-s="${k}">${svg(k)}</div>`).join(""); r.querySelector(".strip").style.transform = ""; };
    reels.forEach(r => setCol(r, [rand(), rand(), rand()]));

    function showBet() {
      root.stage.querySelector(".bet").textContent = ctx.money(bet);
      AceLive.store.set("casino-slot-bet", String(bet));
    }
    root.stage.querySelector(".minus").onclick = () => { const i = bets.indexOf(bet); bet = bets[Math.max(0, i - 1)]; showBet(); ctx.FX.sound("chip"); };
    root.stage.querySelector(".plus").onclick = () => { const i = bets.indexOf(bet); bet = bets[Math.min(bets.length - 1, i + 1)]; showBet(); ctx.FX.sound("chip"); };
    function go() {
      if (spinning || !last) return;
      if (last.balance < bet) { auto.checked = false; return ctx.toast("Not enough for that bet. Lower it, or wait for your next $100.", "err"); }
      spinning = true;
      spinBtn.disabled = true;
      lines.innerHTML = "";
      msg.textContent = "Good luck…";
      reels.forEach(r => r.classList.add("blur"));
      ctx.holdBalance(true);
      ctx.send("spin", { bet }).then(ok => {
        if (!ok) { spinning = false; spinBtn.disabled = false; auto.checked = false; reels.forEach(r => r.classList.remove("blur")); ctx.holdBalance(false); }
      });
    }
    spinBtn.onclick = go;
    document.addEventListener("keydown", e => { if (e.code === "Space" && root.stage.isConnected && !e.target.closest("input, textarea")) { e.preventDefault(); go(); } });

    function animate(sp) {
      lines.innerHTML = "";
      let done = 0;
      reels.forEach((r, i) => {
        const filler = Array.from({ length: 16 + i * 4 }, rand);
        const col = [...sp.grid[i]];
        const strip = r.querySelector(".strip");
        strip.innerHTML = [...col, ...filler, ...(r.dataset.cur ? JSON.parse(r.dataset.cur) : col)].map(k => `<div class="sym" data-s="${k}">${svg(k)}</div>`).join("");
        r.dataset.cur = JSON.stringify(col);
        const cell = r.clientHeight / 3, n = col.length + filler.length;
        const anim = strip.animate([{ transform: `translateY(-${n * cell}px)` }, { transform: `translateY(${cell * 0.12}px)`, offset: .93 }, { transform: "translateY(0)" }],
          { duration: 900 + i * 280, easing: "cubic-bezier(.3,.1,.3,1)", fill: "forwards" });
        anim.onfinish = () => {
          r.classList.remove("blur");
          setCol(r, col);
          ctx.FX.sound("flick");
          if (++done === 5) landed(sp);
        };
      });
    }
    function landed(sp) {
      spinning = false;
      spinBtn.disabled = false;
      ctx.holdBalance(false);
      const pts = (line) => line.map((row, c) => `${c * 100 + 50},${row * 100 + 50}`).join(" ");
      const colours = ["#ff4fa0", "#f0c560", "#22d3ee", "#2fc178", "#a78bfa", "#ff8a24", "#e5484d", "#3e7bfa", "#fff", "#b4ff6a"];
      lines.innerHTML = sp.wins.map(w => `<polyline points="${pts(last.lines[w.line])}" stroke="${colours[w.line]}"/>`).join("");
      const winCells = new Set();
      sp.wins.forEach(w => last.lines[w.line].slice(0, w.count).forEach((row, c) => winCells.add(c + ":" + row)));
      if (sp.coins >= 3) sp.grid.forEach((col, c) => col.forEach((k, row) => { if (k === "coin") winCells.add(c + ":" + row); }));
      reels.forEach((r, c) => [...r.querySelectorAll(".sym")].forEach((el, row) => el.classList.toggle("hit", winCells.has(c + ":" + row))));
      if (sp.jackpot) { msg.innerHTML = `<b>JACKPOT! ${ctx.money(sp.jackpot)}</b>`; ctx.pop(ctx.money(sp.jackpot), "JACKPOT", "big"); auto.checked = false; }
      else if (sp.won) {
        msg.innerHTML = `<b>Win ${ctx.money(sp.won)}</b>` + (sp.coins >= 3 ? ` · ${sp.coins} coins` : "");
        if (sp.won >= sp.bet * 15) { ctx.pop("+" + ctx.money(sp.won), "Big win", "big"); auto.checked = false; }
        else ctx.FX.sound(sp.won > sp.bet ? "win" : "chime");
      } else msg.textContent = "No win this time";
      if (auto.checked) setTimeout(() => { if (auto.checked && root.stage.isConnected) go(); }, sp.won ? 1300 : 650);
    }

    function render(s) {
      last = s;
      if (s.bets && bets.length !== s.bets.length) { bets = s.bets; if (!bets.includes(bet)) bet = bets[0]; showBet(); }
      const jp = root.stage.querySelector(".jp");
      jp.textContent = ctx.money(s.jackpot);
      if (!root.stage.querySelector(".sl-pays").innerHTML) {
        root.stage.querySelector(".sl-pays").innerHTML = Object.entries(s.pays).reverse().map(([k, p]) => `<div class="pay"><span class="ic">${svg(k)}</span><span>×3 <b>${p[0] / 10}</b></span><span>×4 <b>${p[1] / 10}</b></span><span>×5 <b>${p[2] / 10}</b></span></div>`).join("") +
          `<div class="pay"><span class="ic">${svg("coin")}</span><span>×3 <b>${s.scatter[3]}</b></span><span>×4 <b>${s.scatter[4]}</b></span><span>×5 <b class="j">JACKPOT</b></span></div><p class="note">Line wins are times your bet. Coins pay times your bet, anywhere on the reels.</p>`;
      }
      root.stage.querySelector(".sl-recent").innerHTML = (s.recent || []).map(r => `<li><b>${ctx.money(r.won)}</b> ${ctx.esc(r.name)} <small>on ${ctx.money(r.bet)}</small></li>`).join("")
        || `<li class="muted">No wins yet. Warm the machines up.</li>`;
      const sp = s.spin;
      if (sp && seen !== sp.id) {
        const fresh = seen !== null || spinning;
        seen = sp.id;
        if (fresh) animate(sp);
        else { reels.forEach((r, i) => { setCol(r, sp.grid[i]); r.dataset.cur = JSON.stringify(sp.grid[i]); }); }
      }
      if (seen === null) seen = 0;
    }
    return { render, leave: () => { auto.checked = false; } };
  },
});

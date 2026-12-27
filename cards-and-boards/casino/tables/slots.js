// ACE Casino slots: your own five-reel machine, one jackpot shared by everyone in the slots room.
Casino.register("slots", {
  mount(root, ctx) {
    "use strict";
    const { ART } = window.AceSlotArt;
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
    root.dock.innerHTML = `<p class="hint">10 lines, left to right. The ACE is wild. Gold coins pay anywhere.</p>
      <button class="btn ghost sl-pays-btn" type="button">Pays</button>`;
    root.dock.querySelector(".sl-pays-btn").onclick = e => {      // small screens: the pay table swaps with the machine
      const on = root.stage.classList.toggle("show-pays");
      e.currentTarget.textContent = on ? "Back to the machine" : "Pays";
    };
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
      if (gone || spinning || !last) return;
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
    // The stage element stays on the page for the next table, so this machine is "gone" once leave() runs.
    let gone = false;
    const onKey = e => { if (!gone && e.code === "Space" && !e.target.closest("input, textarea")) { e.preventDefault(); go(); } };
    document.addEventListener("keydown", onKey);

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
      if (sp.jackpot) { msg.innerHTML = `<b>JACKPOT! ${ctx.money(sp.jackpot)}</b>`; ctx.pop(ctx.money(sp.jackpot), "JACKPOT", "big"); auto.checked = false; if (window.AceTableVoice) AceTableVoice.say("sl-jackpot", { now: true }); }
      else if (sp.won) {
        msg.innerHTML = `<b>Win ${ctx.money(sp.won)}</b>` + (sp.coins >= 3 ? ` · ${sp.coins} coins` : "");
        if (sp.won >= sp.bet * 15) { ctx.pop("+" + ctx.money(sp.won), "Big win", "big"); auto.checked = false; if (window.AceTableVoice) AceTableVoice.say("sl-big-win"); }
        else ctx.FX.sound(sp.won > sp.bet ? "win" : "chime");
      } else msg.textContent = "No win this time";
      if (auto.checked) setTimeout(() => { if (auto.checked && !gone) go(); }, sp.won ? 1300 : 650);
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
    return { render, leave: () => { gone = true; auto.checked = false; document.removeEventListener("keydown", onKey); } };
  },
});

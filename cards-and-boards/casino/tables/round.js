// The parts roulette, the money wheel and baccarat share: everyone bets, then one result for the table.
// Builds the dock (countdown, chip rack, Undo / Clear / Repeat / Double / Go, three saved layouts), the status banner
// and the win/lose pop.
//
// Dec 29: Undo takes back the last thing you put down (one chip, or a whole Repeat / Double / called bet / layout).
// Saved layouts: three slots per table type, kept in this browser (AceLive.store "casino-layouts-<table>"). Tap an
// empty slot with chips down to save them; tap a saved one to put it all down again (all or nothing, server "layout");
// right-click or long-press a saved slot to save over it (or forget it when you've nothing down).
// Keys: Ctrl+Z / Backspace = Undo, Space = Go.
//
//   const r = Casino.roundUI(root, ctx, { goLabel: "Spin now", spinWord: "No more bets", resultText: s => "17 RED" });
//   r.render(s, prev)   call from the table's render; returns { entering, spinning, settled } for this update
window.Casino.roundUI = (root, ctx, opts) => {
  "use strict";
  const status = document.createElement("div");
  status.className = "status";
  root.stage.append(status);
  root.dock.innerHTML = `
    <div class="group"><div class="tmr"></div><div class="mybets"><small class="muted">Your bets</small><b>$0</b></div></div>
    <div class="group chips-row"></div>
    <div class="group">
      <button class="btn ghost" data-a="undo" type="button" title="Take back the last chip (or the last Repeat / called bet). Ctrl+Z">Undo</button>
      <button class="btn ghost" data-a="clear" type="button">Clear</button>
      <button class="btn ghost" data-a="repeat" type="button">Repeat</button>
      <button class="btn ghost" data-a="double" type="button">Double</button>
      <button class="btn green" data-a="ready" type="button">${opts.goLabel || "Go"}</button>
    </div>
    <div class="group layouts" title="Saved layouts. Tap an empty one with chips down to save them, tap a saved one to bet it again. Right-click (or hold) a saved one to save over it.">
      <small class="muted">Saved</small>${[0, 1, 2].map(i => `<button class="btn ghost slot" data-slot="${i}" type="button"></button>`).join("")}
    </div>`;
  const t = ctx.timer(root.dock.querySelector(".tmr"));
  const rack = ctx.rack(root.dock.querySelector(".chips-row"));
  root.dock.querySelectorAll("[data-a]").forEach(b => {
    b.onclick = () => ctx.send(b.dataset.a).then(ok => { if (ok && !["clear", "undo"].includes(b.dataset.a)) ctx.FX.sound("chip"); });
  });
  let shownResultFor = -1, last = null;

  // ---- Saved layouts ----
  const kind = document.body.dataset.table || "round";
  const storeKey = "casino-layouts-" + kind;
  const loadSlots = () => { try { const a = JSON.parse(AceLive.store.get(storeKey) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  let slots = loadSlots();
  const saveSlots = () => AceLive.store.set(storeKey, JSON.stringify(slots));
  const sum = bets => Object.values(bets || {}).reduce((a, b) => a + b, 0);
  function drawSlots() {
    const open = last && (last.phase === "open" || last.phase === "bets");
    const staked = last ? sum(last.mine) : 0;
    root.dock.querySelectorAll(".slot").forEach(b => {
      const sl = slots[b.dataset.slot];
      b.classList.toggle("saved", !!sl);
      b.textContent = sl ? ctx.money(sum(sl.bets)) : "+";
      b.title = sl ? `Bet this layout again (${Object.keys(sl.bets).length} spot${Object.keys(sl.bets).length === 1 ? "" : "s"}, ${ctx.money(sum(sl.bets))}). Right-click or hold to save over it.`
        : "Empty. Put chips down, then tap here to save them as a layout.";
      b.disabled = !open || (sl ? sum(sl.bets) > (last.balance || 0) : !staked);
    });
  }
  function storeSlot(i) {
    if (!last || !sum(last.mine)) {
      if (slots[i]) { slots[i] = null; saveSlots(); drawSlots(); ctx.toast(`Forgot saved layout ${i + 1}.`); }
      return;
    }
    slots[i] = { bets: { ...last.mine } };
    saveSlots();
    drawSlots();
    ctx.toast(`Saved this layout (${ctx.money(sum(last.mine))}) to slot ${i + 1}.`);
  }
  root.dock.querySelectorAll(".slot").forEach(b => {
    const i = Number(b.dataset.slot);
    let held = 0, wasHeld = false;
    b.onclick = () => {
      if (wasHeld) { wasHeld = false; return; }
      const sl = slots[i];
      if (!sl) return storeSlot(i);
      ctx.send("layout", { bets: sl.bets }).then(ok => ok && ctx.FX.sound("chip"));
    };
    b.oncontextmenu = e => { e.preventDefault(); if (slots[i]) storeSlot(i); };
    // A long press on a phone does what right-click does
    b.onpointerdown = e => { if (e.pointerType !== "mouse") held = setTimeout(() => { wasHeld = true; if (slots[i]) storeSlot(i); }, 550); };
    b.onpointerup = b.onpointerleave = () => clearTimeout(held);
  });

  // ---- Keys: Ctrl+Z / Backspace = Undo, Space = Go. Gone once this table's dock is.
  const marker = root.dock.querySelector(".layouts");
  function onKey(e) {
    if (!document.contains(marker)) { document.removeEventListener("keydown", onKey); return; }
    if (e.target.closest("input, textarea, select, [contenteditable]")) return;
    const k = e.key.toLowerCase();
    const a = (k === "z" && (e.ctrlKey || e.metaKey)) || (k === "backspace" && !e.ctrlKey) ? "undo" : k === " " && !e.ctrlKey ? "ready" : null;
    const b = a && root.dock.querySelector(`[data-a="${a}"]`);
    if (!b || b.disabled) return;
    e.preventDefault();
    b.click();
  }
  document.addEventListener("keydown", onKey);

  function render(s, prev) {
    last = s;
    const open = s.phase === "open" || s.phase === "bets";
    const staked = Object.values(s.mine || {}).reduce((a, b) => a + b, 0);
    rack.draw(s.balance);
    root.dock.querySelector(".mybets b").textContent = ctx.money(staked);
    const btn = a => root.dock.querySelector(`[data-a="${a}"]`);
    btn("undo").disabled = !open || !s.canUndo;
    btn("clear").disabled = !open || !staked;
    btn("repeat").disabled = !open || !s.canRepeat || staked > 0;
    btn("double").disabled = !open || !staked || staked > s.balance;
    btn("ready").disabled = s.phase !== "bets" || !staked || s.ready;
    btn("ready").textContent = s.ready ? "Waiting for others" : (opts.goLabel || "Go");
    drawSlots();
    t.set(s.phase === "bets" ? s.left : null, s.duration);
    status.textContent = s.phase === "open" ? "Place your bets"
      : s.phase === "bets" ? (s.everyone.length > 1 ? `Place your bets · ${s.everyone.length} at the table` : "Place your bets")
      : s.phase === "spin" ? (opts.spinWord || "No more bets") : opts.resultText(s.outcome || {});
    const spinning = s.phase === "spin" && (!prev || prev.phase !== "spin" || prev.round !== s.round);
    const settled = s.phase === "result" && shownResultFor !== s.round;
    // Keep the balance as it was until the result lands, so the win isn't given away early.
    ctx.holdBalance(s.phase === "spin");
    // Dec 27: the croupier's recorded lines (../../voice.js). opts.voice = this table's line prefix ("rl", "mw", "bc"),
    // opts.resultVoice(outcome) = the group that calls the result ("rl-17"). Silent until the lines are recorded.
    if (window.AceTableVoice && opts.voice) {
      const v = opts.voice, betting = s.phase === "open" || s.phase === "bets";
      AceTableVoice.cue(v + "-phase", (betting ? "bets" : s.phase) + ":" + s.round,
        betting ? v + "-place-bets" : s.phase === "spin" ? v + "-no-more-bets" : null, s.phase === "spin" ? { now: true } : undefined);
      if (settled && opts.resultVoice) AceTableVoice.say(opts.resultVoice(s.outcome || {}));
      // last few seconds to bet: a hurry-up line (once per round)
      AceTableVoice.cue(v + "-last", s.phase === "bets" && s.left != null && s.left <= 5 ? "l" + s.round : "-", s.phase === "bets" && s.left <= 5 ? "last-call" : null);
    }
    if (settled) {
      shownResultFor = s.round;
      const r = s.myResult;
      if (r && r.staked) {
        const net = r.back - r.staked;
        if (net > 0) ctx.pop("+" + ctx.money(net), "You win", net >= r.staked * 10 || net >= 1000 ? "big" : true);
        if (net > 0 && window.AceTableVoice && (net >= r.staked * 10 || net >= 1000)) AceTableVoice.say("big-win");
        else if (net < 0) ctx.pop(ctx.money(net), "No luck", false);
        else ctx.pop("Push", "Money back", true);
      }
    }
    return { open, spinning, settled, entering: !prev };
  }
  return { render, status };
};

// Where `el` sits inside `ref`, in ref's own (unscaled) px: the stage is scaled down to fit small windows
// (casino.js fitNow), and getBoundingClientRect measures after that scale while the chips layer is drawn before it.
window.Casino.rect = (el, ref) => {
  const br = ref.getBoundingClientRect(), r = el.getBoundingClientRect();
  const k = br.width ? ref.offsetWidth / br.width : 1;
  return { l: (r.left - br.left) * k, t: (r.top - br.top) * k, w: r.width * k, h: r.height * k };
};

// Draw the chips everyone has on the table: yours on top, everyone else's a little dimmer and offset.
// place(key) -> [x, y] (css lengths) or [x, y, extra class] (e.g. "sm" for small chips), or null for nowhere.
window.Casino.drawBets = (layer, s, ctx, place) => {
  "use strict";
  layer.innerHTML = "";
  const others = {};
  for (const p of s.everyone || []) {
    if (p.id === ctx.me()) continue;
    for (const [k, v] of Object.entries(p.bets)) others[k] = (others[k] || 0) + v;
  }
  const wins = new Set(s.phase === "result" && s.myResult ? s.myResult.wins : []);
  for (const [k, v] of Object.entries(others)) {
    const at = place(k);
    if (at) ctx.stack(layer, v, `calc(${at[0]} + 10px)`, `calc(${at[1]} - 8px)`, "others " + (at[2] || ""));
  }
  const mine = s.phase === "result" ? {} : (s.mine || {});
  for (const [k, v] of Object.entries(mine)) {
    const at = place(k);
    if (at) ctx.stack(layer, v, at[0], at[1], (wins.has(k) ? "win " : "") + (at[2] || ""));
  }
};

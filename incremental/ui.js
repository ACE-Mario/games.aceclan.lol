/* Critical Mass: the page. Draws the state from core.js (window.CM), handles clicks/keys, saves.
 * Nothing here decides numbers; if you want to change what something costs or makes, edit core.js. */
(function () {
  "use strict";
  const CM = window.CM;
  const $ = (id) => document.getElementById(id);
  const fmt = CM.fmt;   // reads CM.notation each call, so the Numbers option applies everywhere at once
  const OPT_KEY = "critical-mass-options";
  const CMSave = window.CMSave, CMF = window.CMF;

  // localStorage that never throws (private windows, blocked storage): the game still runs, it just can't keep.
  const store = {
    getItem(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    setItem(k, v) { localStorage.setItem(k, v); },       // write() catches and reports this one
    removeItem(k) { try { localStorage.removeItem(k); } catch (e) { /* blocked */ } },
  };
  // Load through save.js: newest good save, old v1 key, or a backup. If nothing could be read, `readOnly` stops
  // this tab from saving over the broken save until the player picks what to do.
  const boot = CMSave.load(store);
  let s = boot.state;
  let readOnly = !!boot.readOnly;
  let writer = true;            // false while another tab holds the save (see the writer lock below)
  let opts = Object.assign({ sound: true, notation: "letters", chime: true }, JSON.parse(localStorage.getItem(OPT_KEY) || "{}"));
  CM.notation = opts.notation;           // how fmt() writes big numbers (letters / scientific / engineering)
  let buyMode = "1";                     // tiers: "1", "10" (up to the next 10) or "max"
  let shopMode = "1";                    // Steam Shop: "1" level or "max"
  const saveOpts = () => localStorage.setItem(OPT_KEY, JSON.stringify(opts));

  // ---- Little hand-drawn icons (SVG strings), one per tier and per upgrade ----------------------------------
  const TIER_COLOURS = ["#d9a441", "#cf8f52", "#b8674a", "#8f9f6a", "#5f9e98", "#8a86b0"];
  const INK = "#1a1816";
  const TIER_ICONS = [
    // Fuel Rod: a capsule with bands
    (c) => `<rect x="12" y="3" width="10" height="28" rx="5" fill="${c}" stroke="${INK}" stroke-width="2"/><path d="M12 11h10M12 23h10" stroke="${INK}" stroke-width="2"/>`,
    // Fuel Cell: three rods in a hex frame
    (c) => `<path d="M17 2l13 7.5v15L17 32 4 24.5v-15z" fill="none" stroke="${c}" stroke-width="3"/><g fill="${c}" stroke="${INK}" stroke-width="1.5"><rect x="10" y="9" width="4" height="16" rx="2"/><rect x="15" y="7" width="4" height="20" rx="2"/><rect x="20" y="9" width="4" height="16" rx="2"/></g>`,
    // Pile: stacked graphite blocks
    (c) => `<g fill="${c}" stroke="${INK}" stroke-width="2"><rect x="4" y="21" width="12" height="9"/><rect x="18" y="21" width="12" height="9"/><rect x="11" y="12" width="12" height="9"/><rect x="4" y="3" width="12" height="9" opacity=".6"/><rect x="18" y="3" width="12" height="9"/></g>`,
    // Core: a ringed sphere
    (c) => `<circle cx="17" cy="17" r="8" fill="${c}" stroke="${INK}" stroke-width="2"/><ellipse cx="17" cy="17" rx="15" ry="5.5" fill="none" stroke="${c}" stroke-width="2.5" transform="rotate(-25 17 17)"/>`,
    // Reactor: a domed vessel
    (c) => `<path d="M7 31V15q0-11 10-11t10 11v16z" fill="${c}" stroke="${INK}" stroke-width="2"/><rect x="12" y="15" width="10" height="11" rx="2" fill="${INK}" opacity=".5"/><path d="M4 31h26" stroke="${INK}" stroke-width="3"/>`,
    // Array: four small vessels
    (c) => `<g fill="${c}" stroke="${INK}" stroke-width="1.8"><path d="M3 15V9q0-6 6-6t6 6v6z"/><path d="M19 15V9q0-6 6-6t6 6v6z"/><path d="M3 31v-6q0-6 6-6t6 6v6z"/><path d="M19 31v-6q0-6 6-6t6 6v6z"/></g>`,
  ];
  const tierIcon = (i) => `<svg class="t-icon" viewBox="0 0 34 34">${TIER_ICONS[i](TIER_COLOURS[i])}</svg>`;

  const UP_ICONS = {
    polish: `<rect x="13" y="4" width="9" height="26" rx="4.5" fill="#d9a441" stroke="${INK}" stroke-width="2"/><path d="M6 8l3 3M28 8l-3 3M5 18h4M26 18h4" stroke="#e9e1cf" stroke-width="2.5" stroke-linecap="round"/>`,
    condenser: `<path d="M6 8h22M6 14h22M6 20h22M6 26h22" stroke="#c9c3b6" stroke-width="3" stroke-linecap="round"/><path d="M28 8q5 3 0 6M6 14q-5 3 0 6M28 20q5 3 0 6" fill="none" stroke="#c9c3b6" stroke-width="3"/>`,
    jacket: `<rect x="5" y="5" width="24" height="24" rx="5" fill="none" stroke="#5f9e98" stroke-width="4"/><rect x="11" y="11" width="12" height="12" rx="2" fill="#5f9e98"/>`,
    turbine: `<circle cx="17" cy="17" r="13" fill="none" stroke="#d9a441" stroke-width="2.5"/><g fill="#d9a441"><path d="M17 17L17 5q6 3 0 12z"/><path d="M17 17L28 20q-4 5-11-3z"/><path d="M17 17L8 25q-3-6 9-8z"/></g><circle cx="17" cy="17" r="3" fill="${INK}"/>`,
    hot: `<path d="M17 3q9 10 5 16 6-3 4-9 6 8 1 16-5 6-13 5-9-1-11-9-1-6 5-11-1 6 4 7-3-8 5-15z" fill="#b5432f" stroke="${INK}" stroke-width="1.5"/>`,
    bundle: `<g stroke="#cf8f52" stroke-width="3" fill="none" stroke-linecap="round"><path d="M5 10q12-8 24 0M5 17h24M5 24q12 8 24 0"/></g><circle cx="5" cy="17" r="3" fill="#cf8f52"/><circle cx="29" cy="17" r="3" fill="#cf8f52"/>`,
    breeder: `<circle cx="17" cy="17" r="5" fill="#9fbf5a" stroke="${INK}" stroke-width="2"/><g fill="#9fbf5a"><circle cx="6" cy="8" r="3"/><circle cx="28" cy="9" r="3"/><circle cx="27" cy="27" r="3"/><circle cx="7" cy="26" r="3"/></g>`,
    auto12: `<path d="M3 24h28" stroke="#8a8172" stroke-width="3"/><circle cx="8" cy="27" r="3" fill="#8a8172"/><circle cx="26" cy="27" r="3" fill="#8a8172"/><rect x="8" y="6" width="6" height="16" rx="3" fill="#d9a441" stroke="${INK}" stroke-width="1.5"/><rect x="18" y="10" width="8" height="12" rx="2" fill="#cf8f52" stroke="${INK}" stroke-width="1.5"/>`,
    auto34: `<path d="M3 24h28" stroke="#8a8172" stroke-width="3"/><circle cx="8" cy="27" r="3" fill="#8a8172"/><circle cx="26" cy="27" r="3" fill="#8a8172"/><rect x="5" y="12" width="10" height="10" fill="#b8674a" stroke="${INK}" stroke-width="1.5"/><circle cx="24" cy="15" r="6" fill="#8f9f6a" stroke="${INK}" stroke-width="1.5"/>`,
    auto56: `<path d="M3 24h28" stroke="#8a8172" stroke-width="3"/><circle cx="8" cy="27" r="3" fill="#8a8172"/><circle cx="26" cy="27" r="3" fill="#8a8172"/><path d="M5 22v-8q0-7 6-7t6 7v8z" fill="#5f9e98" stroke="${INK}" stroke-width="1.5"/><path d="M19 22v-6q0-5 5-5t5 5v6z" fill="#8a86b0" stroke="${INK}" stroke-width="1.5"/>`,
    valve: `<circle cx="17" cy="17" r="12" fill="none" stroke="#b5432f" stroke-width="4"/><path d="M17 5v24M5 17h24" stroke="#b5432f" stroke-width="3"/><circle cx="17" cy="17" r="4" fill="#d8cdb4" stroke="${INK}" stroke-width="1.5"/>`,
    wide: `<rect x="12" y="3" width="10" height="28" rx="5" fill="#141311" stroke="#8a8172" stroke-width="2"/><rect x="12" y="7" width="10" height="11" fill="#7fa66a"/><path d="M4 7h5M4 18h5M25 7h5M25 18h5" stroke="#7fa66a" stroke-width="2.5"/>`,
    feedback: `<path d="M8 22a10 10 0 1 1 18 0" fill="none" stroke="#c9c3b6" stroke-width="3"/><path d="M22 18l4 5 4-6" fill="none" stroke="#c9c3b6" stroke-width="3"/><path d="M17 26v-9" stroke="#d9a441" stroke-width="3" stroke-linecap="round"/>`,
    crit: `<circle cx="17" cy="17" r="13" fill="none" stroke="#d9a441" stroke-width="2.5"/><path d="M17 17L17 6A11 11 0 0 1 26.5 11.5Z M17 17L7.5 22.5A11 11 0 0 1 7.5 11.5Z M17 17L26.5 22.5A11 11 0 0 1 17 28Z" fill="#d9a441"/>`,
    halflife: `<path d="M5 29h24" stroke="#8a8172" stroke-width="2"/><path d="M5 6q6 20 24 21" fill="none" stroke="#c7795a" stroke-width="3"/><circle cx="11" cy="17" r="2.5" fill="#c7795a"/>`,
    spares: `<g fill="none" stroke="#c7795a" stroke-width="3"><circle cx="12" cy="12" r="6"/><path d="M16 16l12 12"/></g><path d="M22 4l8 8-4 4-8-8z" fill="#c7795a"/>`,
    clean2: `<path d="M17 4c6 8 9 12 9 17a9 9 0 0 1-18 0c0-5 3-9 9-17z" fill="#7fa66a" stroke="${INK}" stroke-width="1.5"/><path d="M13 21l3 3 6-7" fill="none" stroke="${INK}" stroke-width="2.5"/>`,
    head: `<path d="M5 26L17 6l12 20z" fill="none" stroke="#c7795a" stroke-width="3"/><path d="M17 14v6" stroke="#c7795a" stroke-width="3"/><circle cx="17" cy="23" r="1.8" fill="#c7795a"/>`,
    keeplab: `<rect x="7" y="4" width="20" height="26" rx="2" fill="#d8cdb4" stroke="${INK}" stroke-width="2"/><path d="M11 11h12M11 16h12M11 21h8" stroke="${INK}" stroke-width="2"/>`,
    autocrit: `<g fill="none" stroke="#c7795a" stroke-width="2.5"><circle cx="9" cy="17" r="5"/><circle cx="25" cy="9" r="4"/><circle cx="25" cy="25" r="4"/></g><path d="M14 15l7-4M14 19l7 4" stroke="#d9a441" stroke-width="2.5"/>`,
    automelt: `<rect x="6" y="6" width="22" height="22" rx="3" fill="none" stroke="#c7795a" stroke-width="2.5"/><circle cx="17" cy="17" r="6" fill="#b5432f" stroke="${INK}" stroke-width="1.5"/><path d="M10 28v3h14v-3" stroke="#c7795a" stroke-width="2"/>`,
    enrich: `<path d="M12 4h10v6l6 16a3 3 0 0 1-3 4H9a3 3 0 0 1-3-4l6-16z" fill="none" stroke="#c7795a" stroke-width="2.5"/><path d="M8 22h18l1.5 4a2 2 0 0 1-2 3H8.5a2 2 0 0 1-2-3z" fill="#9fbf5a"/>`,
    fusion: `<circle cx="13" cy="17" r="8" fill="none" stroke="#c7795a" stroke-width="3"/><circle cx="21" cy="17" r="8" fill="none" stroke="#d9a441" stroke-width="3"/>`,
  };
  const upIcon = (id) => `<svg class="card-icon" viewBox="0 0 34 34">${UP_ICONS[id] || ""}</svg>`;

  // ---- Sound: tiny synthesised effects, no files ------------------------------------------------------------
  let ac = null;
  function audio() {
    if (!opts.sound) return null;
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (ac.state === "suspended") ac.resume();
    return ac;
  }
  function hiss(strength, clean) {
    const a = audio(); if (!a) return;
    const len = 0.5 + strength * 0.7;
    const buf = a.createBuffer(1, a.sampleRate * len, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
    const src = a.createBufferSource(); src.buffer = buf;
    const f = a.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = clean ? 2400 : 1500; f.Q.value = 0.7;
    const g = a.createGain(); g.gain.value = 0.18 * (0.4 + strength);
    src.connect(f).connect(g).connect(a.destination); src.start();
    if (clean) tone(880, 0.12, 0.05, "triangle", 0.06);
  }
  function tone(freq, dur, vol = 0.06, type = "sine", delay = 0) {
    const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.value = freq;
    const t = a.currentTime + delay;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  const blip = () => tone(520 + Math.random() * 60, 0.07, 0.035, "square");
  function thump() { tone(70, 0.6, 0.25, "sine"); tone(140, 0.4, 0.08, "triangle", 0.02); }
  function klaxon() { tone(330, 0.25, 0.07, "sawtooth"); tone(247, 0.25, 0.07, "sawtooth", 0.28); }

  // ---- Build the static parts once ------------------------------------------------------------------------------
  // Rods inside the reactor window: one column per tier.
  const rodsG = $("rods");
  const ROD_W = 14, ROD_GAP = 4.4, ROD_X0 = 126;
  CM.BAL.tiers.forEach((t, i) => {
    const x = ROD_X0 + i * (ROD_W + ROD_GAP);
    rodsG.insertAdjacentHTML("beforeend",
      `<g id="rod${i}"><rect x="${x}" y="168" width="${ROD_W}" height="142" fill="#1a1816" opacity=".35"/>` +
      `<rect class="rod-body" x="${x + 2}" y="310" width="${ROD_W - 4}" height="0" rx="3" fill="${TIER_COLOURS[i]}" stroke="${INK}" stroke-width="1.5"/>` +
      `<rect class="rod-cap" x="${x}" y="164" width="${ROD_W}" height="6" rx="1"/></g>`);
  });

  const tierList = $("tierList");
  CM.BAL.tiers.forEach((t, i) => {
    tierList.insertAdjacentHTML("beforeend", `
      <div class="tier" id="tier${i}" style="--tc:${TIER_COLOURS[i]}">
        <div class="t-name">${tierIcon(i)}<div><b>${t.name}</b><small>Tier ${i + 1} · key ${i + 1}</small></div></div>
        <div class="t-own"><b class="t-amt">0</b><small class="t-mult">x1</small><div class="t-pips">${"<i></i>".repeat(10)}</div></div>
        <div class="t-make"></div>
        <button class="btn t-buy" data-tier="${i}">Buy<small class="t-cost"></small></button>
      </div>`);
  });

  // Fallout upgrades that become on/off switches once owned -> their key in s.auto.
  const FALL_SWITCH = { autocrit: "crit", automelt: "melt" };

  function card(kind, u) {
    const next = u.next ? `<span class="card-next">Next area</span>` : "";
    return `<button class="card" data-kind="${kind}" data-id="${u.id}">${next}
      <div class="card-top">${upIcon(u.id)}<div><div class="card-name">${u.name}</div><div class="card-lvl"></div></div></div>
      <div class="card-desc">${u.desc}</div><div class="card-cost"></div></button>`;
  }
  $("shopList").innerHTML = CM.SHOP.map(u => card("shop", u)).join("");
  $("labList").innerHTML = CM.LAB.map(u => card("lab", u)).join("");
  $("fallList").innerHTML = CM.FALLOUT.map(u => card("fallout", u)).join("");

  // ---- Input ---------------------------------------------------------------------------------------------------
  let wheelAngle = 0;
  function doVent() {
    const streak = s.rhythm;
    const r = CM.vent(s);
    if (!r) return;
    showVent(r);
    if (!r.clean && streak >= 3) floater(`Rhythm lost (${streak} in a row)`, "bad");
  }
  function showVent(r) {
    wheelAngle += r.auto ? 90 : 160;
    $("wheel").style.transform = `rotate(${wheelAngle}deg)`;
    const plant = document.querySelector("#reactor");
    plant.classList.remove("venting"); void plant.getBoundingClientRect(); plant.classList.add("venting");
    floater(`+${fmt(r.steam)} Steam`, "");
    if (r.burst > 0) floater(`+${fmt(r.burst)} Energy`, "e");
    if (r.clean) floater(s.rhythm > 1 ? `Clean vent · Rhythm ${s.rhythm}` : "Clean vent", "clean");
    hiss(Math.min(1, r.steam ? 0.6 : 0.3), r.clean);
  }
  function floater(text, cls) {
    const el = document.createElement("div");
    el.className = "fl " + cls;
    el.textContent = text;
    $("floaters").appendChild(el);
    setTimeout(() => el.remove(), 1700);
  }

  $("ventBtn").addEventListener("click", doVent);
  tierList.addEventListener("click", (e) => {
    const b = e.target.closest(".t-buy");
    if (!b || held) return;
    if (CM.buyTier(s, +b.dataset.tier, buyMode)) blip();
  });
  function setBuyMode(mode) {
    buyMode = mode;
    document.querySelectorAll(".tier-head .buymode button").forEach(x => x.classList.toggle("on", x.dataset.mode === mode));
  }
  document.querySelector(".tier-head .buymode").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-mode]");
    if (b) setBuyMode(b.dataset.mode);
  });
  $("shopMode").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-smode]");
    if (!b) return;
    shopMode = b.dataset.smode;
    document.querySelectorAll("#shopMode button").forEach(x => x.classList.toggle("on", x === b));
  });

  // Hold to keep buying: press and hold a tier Buy button or a Steam Shop card and it repeats (after a short
  // pause, then ~11 a second), like holding a key. `held` stops the click that ends a hold from buying once more.
  let holdTimer = null, held = false;
  function holdAction(el) {
    if (el.classList.contains("t-buy")) return () => CM.buyTier(s, +el.dataset.tier, buyMode);
    if (el.classList.contains("card") && el.dataset.kind === "shop") return () => CM.buyShop(s, el.dataset.id);
    return null;
  }
  document.querySelector(".desk").addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".t-buy, .card");
    const act = el && holdAction(el);
    if (!act || e.button !== 0) return;
    held = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(function again() {
      if (act()) { held = true; blip(); holdTimer = setTimeout(again, 90); }
    }, 380);
  });
  const stopHold = () => { clearTimeout(holdTimer); holdTimer = null; setTimeout(() => { held = false; }, 0); };
  ["pointerup", "pointercancel", "pointerleave"].forEach(t => document.querySelector(".desk").addEventListener(t, stopHold));
  function maxAll() {
    let any = false;
    for (let i = CM.openTiers(s) - 1; i >= 0; i--) any = CM.buyTier(s, i, "max") || any;
    if (any) blip();
  }
  $("maxAll").addEventListener("click", maxAll);
  document.querySelector(".desk").addEventListener("click", (e) => {
    const c = e.target.closest(".card");
    if (!c || held) return;
    const id = c.dataset.id;
    // A built autobuyer line or the Pressure Valve: clicking switches it on/off.
    if (c.dataset.kind === "lab" && s.lab[id] && id in s.auto) {
      s.auto[id] = !s.auto[id];
      tone(s.auto[id] ? 700 : 420, 0.08, 0.04, "square");
      return;
    }
    // Chain Reaction / Dead Man's Switch, once owned: same on/off switch.
    if (c.dataset.kind === "fallout" && s.perm[id] && FALL_SWITCH[id]) {
      const k = FALL_SWITCH[id];
      s.auto[k] = s.auto[k] === false;
      tone(s.auto[k] ? 700 : 420, 0.08, 0.04, "square");
      return;
    }
    const ok = c.dataset.kind === "shop"
      ? (shopMode === "max" || e.shiftKey ? CM.buyShopMax(s, id) > 0 : CM.buyShop(s, id))
      : c.dataset.kind === "lab" ? CM.buyLab(s, id) : CM.buyFallout(s, id);
    if (ok) { tone(660, 0.12, 0.05, "triangle"); tone(990, 0.12, 0.04, "triangle", 0.06); }
  });
  $("critBtn").addEventListener("click", goCritical);
  function goCritical() {
    if (!CM.critical(s)) return;
    thump();
    bigMoment("crit", `Critical ${s.crit}`);
  }
  // Meltdown and Wipe ask twice (click again within 3 s) instead of a browser dialog.
  function twoClick(btn, label, action) {
    if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = label; action(); return; }
    btn.dataset.armed = "1"; btn.textContent = "Sure? Click again";
    setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = label; } }, 3000);
  }
  $("meltBtn").addEventListener("click", () => twoClick($("meltBtn"), "Meltdown", () => {
    const f = CM.falloutFor(s);
    if (CM.meltdown(s)) { thump(); klaxon(); bigMoment("melt", `Meltdown +${f} Fallout`); switchTab("fallout"); }
  }));
  $("wipeBtn").addEventListener("click", () => twoClick($("wipeBtn"), "Wipe save", () => {
    CMSave.snapshot(store, s, "reset");     // even a wipe can be undone from Backups
    adopt(CM.newState(), "Wiped. The old save is in Backups as \"Before the last reset\".");
  }));
  function bigMoment(kind, text) {
    const w = document.createElement("div"); w.className = "wash " + kind; document.body.appendChild(w);
    const b = document.createElement("div"); b.className = "banner"; b.textContent = text; document.body.appendChild(b);
    setTimeout(() => { w.remove(); b.remove(); }, 2100);
  }

  // ---- Areas: Reactor (here) and Fusion (fusion-ui.js). The reactor runs either way; only the screen changes. ----
  let area = "fission";
  document.body.dataset.area = "fission";
  function switchArea(name) {
    if (name === "fusion" && !(s.fusion && s.fusion.on)) name = "fission";
    area = name;
    document.body.dataset.area = name;
    $("fissionView").hidden = name !== "fission";
    $("fusionView").hidden = name !== "fusion";
    document.querySelectorAll("#areas button").forEach(b => b.classList.toggle("on", b.dataset.area === name));
    opts.area = name; saveOpts();
  }
  $("areas").addEventListener("click", (e) => { const b = e.target.closest("button[data-area]"); if (b) switchArea(b.dataset.area); });
  window.CMUI = { get state() { return s; }, switchArea, get area() { return area; }, blip: () => blip(), tone: (...a) => tone(...a), fmtTime: (t) => fmtTime(t),
    snapshotReset: () => CMSave.snapshot(store, s, "reset") };

  // tabs
  function switchTab(name) {
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
    document.querySelectorAll(".pane").forEach(p => p.classList.toggle("on", p.id === "pane-" + name));
  }
  $("tabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-tab]"); if (b) switchTab(b.dataset.tab); });

  // keys: Space vent, M max all, C critical, 1-6 buy a tier
  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT" || e.ctrlKey || e.metaKey || e.altKey) return;
    // On the Fusion screen fusion-ui.js has its own keys (Space trims, 1-3 buy lines, M buys max).
    if (area === "fusion") return;
    if (e.code === "Space" || e.key === "v") { e.preventDefault(); if (!e.repeat) doVent(); }
    else if (e.key === "m") maxAll();
    else if (e.key === "c") goCritical();
    else if (/^[1-6]$/.test(e.key)) { if (CM.buyTier(s, +e.key - 1, buyMode)) blip(); }
    else if (e.key === "q") setBuyMode("1");
    else if (e.key === "w") setBuyMode("10");
    else if (e.key === "e") setBuyMode("max");
  });

  // save box
  $("exportBtn").addEventListener("click", () => {
    const t = $("saveText"); t.hidden = false; t.value = CMSave.exportText(s);
    t.select(); try { navigator.clipboard.writeText(t.value); $("exportBtn").textContent = "Copied"; } catch (e) { /* select is enough */ }
    setTimeout(() => { $("exportBtn").textContent = "Copy save"; }, 1500);
    keepStorage(); opts.exportedAt = Date.now(); saveOpts();
  });
  $("downloadBtn").addEventListener("click", () => {
    const d = new Date(), pad = (n) => String(n).padStart(2, "0");
    const name = `critical-mass-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([CMSave.exportText(s)], { type: "text/plain" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    keepStorage(); opts.exportedAt = Date.now(); saveOpts();
  });
  // Load a pasted save (or a dropped save file). Your current game goes to Backups first.
  function importFrom(text, where) {
    let next;
    try { next = CMSave.importText(text); }
    catch (e) { const t = $("saveText"); t.hidden = false; t.value = ""; t.placeholder = "That isn't a Critical Mass save (" + e.message + "). Paste one here."; return false; }
    CMSave.snapshot(store, s, "import");
    adopt(next, `Loaded ${where}. What you had before is in Backups as "Before the last import / load".`);
    return true;
  }
  $("importBtn").addEventListener("click", () => {
    const t = $("saveText");
    if (t.hidden || !t.value.trim()) { t.hidden = false; t.focus(); return; }
    if (importFrom(t.value, "the pasted save")) { t.value = ""; t.hidden = true; }
  });
  document.addEventListener("dragover", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault(); });
  document.addEventListener("drop", (e) => {
    const file = e.dataTransfer && e.dataTransfer.files[0];
    if (!file) return;
    e.preventDefault();
    file.text().then(t => importFrom(t, file.name));
  });
  $("soundBtn").addEventListener("click", () => { opts.sound = !opts.sound; saveOpts(); drawOptions(); });
  $("chimeBtn").addEventListener("click", () => { opts.chime = !opts.chime; saveOpts(); drawOptions(); });
  $("notationBtn").addEventListener("click", () => {
    const list = CM.NOTATIONS;
    opts.notation = list[(list.indexOf(opts.notation) + 1) % list.length];
    CM.notation = opts.notation; saveOpts(); drawOptions();
    lastHistory = "";   // redraw the Meltdown table in the new notation
  });
  function drawOptions() {
    $("soundBtn").textContent = "Sound: " + (opts.sound ? "on" : "off");
    $("chimeBtn").textContent = "Green band chime: " + (opts.chime ? "on" : "off");
    $("notationBtn").textContent = "Numbers: " + opts.notation;
  }
  drawOptions();
  $("meltAt").addEventListener("change", () => {
    const v = Math.round(+$("meltAt").value);
    if (v >= 1 && v <= 999) s.autoMeltAt = v;
  });
  $("welcomeOk").addEventListener("click", () => { $("welcome").hidden = true; });

  // ---- Saving (rules in save.js) -----------------------------------------------------------------------------------
  let lastSave = { ok: true, at: 0, reason: "" };
  function saveGame(opts2 = {}) {
    if (readOnly || !writer) return;
    s.savedAt = Date.now();
    const res = CMSave.write(store, s, opts2);
    lastSave = { ok: res.ok, at: Date.now(), reason: res.reason || "" };
    if (!res.ok) showAlert(`Not saved: ${res.reason}. Your last good save and its backups are untouched.`, "Copy this game as text", () => { switchArea("fission"); switchTab("log"); $("exportBtn").click(); });
    else if (alertKind === "save") hideAlert();
  }
  // Swap in another state (import, backup, cloud, wipe) and save it straight away (it may be "behind" on purpose).
  function adopt(next, note) {
    s = next;
    readOnly = false;
    saveGame({ allowDrop: true });
    lastHistory = "";
    flash(note);
  }
  function flash(text) { if (text) $("saveStatus").textContent = text; }
  setInterval(saveGame, 15000);
  // Leaving the page (closing, switching apps on a phone): save now. pagehide fires where beforeunload doesn't.
  document.addEventListener("visibilitychange", () => { if (document.hidden) { saveGame(); cloudSync(); } });
  window.addEventListener("pagehide", () => saveGame());

  // Ask the browser to keep this site's storage when space runs low (Safari otherwise clears it after 7 days
  // without a visit). Asked on the first Meltdown or export, when the save is worth keeping.
  function keepStorage() { try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* not offered */ } }

  // Before any reset (by hand or by the Dead Man's Switch) the run goes to the "Before the last reset" backup.
  let lastResetSnap = 0;
  CM.HOOKS.push({ beforeMeltdown: (st) => {
    if (st !== s) return;
    if (Date.now() - lastResetSnap > 60000) { CMSave.snapshot(store, s, "reset"); lastResetSnap = Date.now(); }
    if (!s.meltdowns) keepStorage();
  } });
  window.CMSaveHooks = { snapshotReset: () => CMSave.snapshot(store, s, "reset") };

  // One tab saves at a time. A second tab shows a bar with "Play here", which takes the save over (re-reading it,
  // so nothing the first tab made is lost) and the first tab stops saving.
  const LOCK = "criticalmass-writer";
  function holdLock(steal) {
    if (!navigator.locks) return;
    navigator.locks.request(LOCK, steal ? { steal: true } : { ifAvailable: true }, (lock) => {
      if (!lock) {
        writer = false;
        showAlert("Critical Mass is open in another tab, so this tab won't save.", "Play here instead", () => {
          const fresh = CMSave.load(store);
          if (!fresh.readOnly) s = fresh.state;
          writer = true; hideAlert(); holdLock(true);
        }, "tab");
        return;
      }
      writer = true;
      return new Promise(() => {});           // hold it for as long as this tab is open
    }).catch(() => {                          // another tab took it with "Play here"
      writer = false;
      showAlert("You're playing in another tab now, so this tab stopped saving.", "Play here instead", () => {
        const fresh = CMSave.load(store);
        if (!fresh.readOnly) s = fresh.state;
        writer = true; hideAlert(); holdLock(true);
      }, "tab");
    });
  }
  holdLock(false);

  // The alert bar under the header (save problems, other tab, cloud conflicts).
  let alertKind = "";
  function showAlert(text, btnText, onBtn, kind = "save") {
    alertKind = kind;
    $("saveAlertText").textContent = text;
    const b = $("saveAlertBtn");
    b.hidden = !btnText; b.textContent = btnText || ""; b.onclick = onBtn || null;
    $("saveAlert").hidden = false;
  }
  function hideAlert() { $("saveAlert").hidden = true; alertKind = ""; }
  if (readOnly) {
    showAlert(`Your save couldn't be read (${boot.problem}) and no backup worked either. It's kept safe and this game won't save over it.`,
      "Start fresh (keeps the broken save)", () => { readOnly = false; hideAlert(); saveGame({ allowDrop: true }); }, "broken");
  } else if (boot.from && boot.from.startsWith("backup")) {
    flash(`Your newest save couldn't be read, so the game loaded the ${boot.from.slice(7)} backup. The unreadable save is kept too.`);
  }

  // Backups list in the Logbook
  let lastBackups = "";
  function drawBackups() {
    const list = CMSave.listBackups(store).sort((a, b) => b.t - a.t);
    const key = list.map(b => b.id + b.t).join() + Math.floor(Date.now() / 30000);
    if (key === lastBackups) return;
    lastBackups = key;
    $("backupList").innerHTML = list.length ? list.map(b =>
      `<div class="bk"><span><b>${b.label}</b><small>${ago(b.t)} · ${fmtTime(b.play || 0)} played</small></span>` +
      `<button class="btn ghost" data-bk="${b.id}">Load</button></div>`).join("") : `<p class="pane-note">The first backup is made a minute after you start.</p>`;
  }
  $("backupList").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-bk]");
    if (!b) return;
    twoClick(b, "Load", () => {
      let next;
      try { next = CMSave.readBackup(store, b.dataset.bk); } catch (err) { flash("That backup couldn't be read."); return; }
      CMSave.snapshot(store, s, "import");
      adopt(next, `Loaded the backup. What you had is in "Before the last import / load".`);
      lastBackups = "";
    });
  });
  function ago(t) {
    const sec = Math.max(0, (Date.now() - t) / 1000);
    return sec < 90 ? "just now" : sec < 5400 ? Math.round(sec / 60) + " min ago" : sec < 172800 ? Math.round(sec / 3600) + " h ago" : Math.round(sec / 86400) + " days ago";
  }

  // ---- Cloud save (server/incremental_cloud.py on the ACE PC) -------------------------------------------------------
  // A private 128-bit save code, made in this browser. Sync every minute and when the page is left. A conflict (the
  // cloud copy was saved by another device since we last synced) is never settled by "newest wins": the save that's
  // further along is offered, and nothing is replaced without the player choosing it.
  const CLOUD_KEY = "criticalmass.cloud";
  const host = location.hostname;
  const API = host === "incremental.aceclan.lol" || host === "localhost" || host === "127.0.0.1" ? location.origin : "https://play.aceclan.lol";
  let cloud = Object.assign({ code: "", rev: 0, on: true, at: 0 }, JSON.parse(store.getItem(CLOUD_KEY) || "{}"));
  const saveCloudCfg = () => { try { localStorage.setItem(CLOUD_KEY, JSON.stringify(cloud)); } catch (e) { /* blocked */ } };
  let cloudState = "";
  function newCode() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join(""); }
  async function api(path, body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(API + "/api/incremental/" + path, { method: "POST", body: JSON.stringify(body), signal: ctl.signal,
        headers: { "Content-Type": "text/plain" } });
      const j = await r.json().catch(() => ({}));
      return { status: r.status, j };
    } finally { clearTimeout(t); }
  }
  let syncing = false;
  async function cloudSync(force) {
    if (!cloud.on || readOnly || !writer || syncing) return;
    if (!cloud.code) { cloud.code = newCode(); cloud.rev = 0; saveCloudCfg(); }
    syncing = true;
    try {
      const body = { code: cloud.code, base: force ? force : cloud.rev, score: CMSave.score(s), save: CMSave.wrap(s) };
      const { status, j } = await api("save", body);
      if (status === 200) { cloud.rev = j.rev; cloud.at = Date.now(); saveCloudCfg(); cloudState = "ok"; }
      else if (status === 409) {
        // Another device saved. If it's further along, offer it; otherwise ours goes up on top of it.
        if (j.score > CMSave.score(s) + 1) offerCloud(j.rev);
        else { syncing = false; return cloudSync(j.rev); }
      } else cloudState = "error";
    } catch (e) { cloudState = "offline"; }
    syncing = false;
    drawCloud();
  }
  async function offerCloud(rev) {
    showAlert("Your cloud save (from another device) is further along than this one.", "Load the cloud save", async () => {
      try {
        const { status, j } = await api("load", { code: cloud.code });
        if (status !== 200) return;
        const next = CMSave.unwrap(j.save);
        CMSave.snapshot(store, s, "import");
        cloud.rev = j.rev; saveCloudCfg(); hideAlert();
        adopt(next, "Loaded your cloud save. What this browser had is in Backups.");
      } catch (e) { flash("The cloud save couldn't be read."); }
    }, "cloud");
  }
  // At start: if the cloud is further along (played on another device), offer it; if this browser has nothing
  // yet (a brand-new game), just load it.
  async function cloudStart() {
    if (!cloud.on || !cloud.code) return;
    try {
      const { status, j } = await api("load", { code: cloud.code });
      if (status !== 200) { cloudState = status === 404 ? "ok" : "error"; return; }
      const mine = CMSave.score(s);
      if (j.score > mine + 1) {
        if (boot.from === "new" && mine < 1) { const next = CMSave.unwrap(j.save); cloud.rev = j.rev; saveCloudCfg(); adopt(next, "Loaded your cloud save."); }
        else offerCloud(j.rev);
      } else cloud.rev = j.rev;
      cloudState = "ok";
    } catch (e) { cloudState = "offline"; }
    drawCloud();
  }
  function drawCloud() {
    $("cloudCode").textContent = cloud.code ? cloud.code.replace(/(.{8})/g, "$1 ").trim() : "made on the first sync";
    $("cloudToggle").textContent = "Cloud save: " + (cloud.on ? "on" : "off");
    const when = cloud.at ? `Last synced ${ago(cloud.at)}.` : "";
    $("cloudStatus").textContent = !cloud.on ? "Cloud save is off. Your save is only in this browser (and its backups)."
      : cloudState === "offline" ? `Can't reach the ACE server right now, so this browser is keeping your save. ${when}`
      : cloudState === "error" ? `The ACE server didn't take the save. It'll try again in a minute. ${when}`
      : `Your save is also kept on the ACE server under this private code. On another device, put it in below to carry on. Keep it secret: anyone with it can load your save. ${when}`;
  }
  $("cloudCopy").addEventListener("click", () => { try { navigator.clipboard.writeText(cloud.code); $("cloudCopy").textContent = "Copied"; setTimeout(() => { $("cloudCopy").textContent = "Copy code"; }, 1500); } catch (e) { /* shown on screen anyway */ } });
  $("cloudToggle").addEventListener("click", () => { cloud.on = !cloud.on; saveCloudCfg(); drawCloud(); if (cloud.on) cloudSync(); });
  $("cloudLink").addEventListener("click", async () => {
    const code = $("cloudInput").value.replace(/[^0-9a-f]/gi, "").toLowerCase();
    if (code.length !== 32) { $("cloudInput").value = ""; $("cloudInput").placeholder = "A save code is 32 letters and numbers"; return; }
    try {
      const { status, j } = await api("load", { code });
      if (status !== 200) { $("cloudInput").value = ""; $("cloudInput").placeholder = status === 404 ? "No save with that code" : "The ACE server didn't answer"; return; }
      const next = CMSave.unwrap(j.save);
      CMSave.snapshot(store, s, "import");
      cloud = { code, rev: j.rev, on: true, at: Date.now() }; saveCloudCfg();
      $("cloudInput").value = "";
      adopt(next, "Loaded the save from that code. This browser now syncs with it. What you had is in Backups.");
    } catch (e) { $("cloudInput").placeholder = "Can't reach the ACE server right now"; $("cloudInput").value = ""; }
  });
  setInterval(() => cloudSync(), 60000);
  setTimeout(() => cloudStart().then(() => setTimeout(() => cloudSync(), 5000)), 1500);
  drawCloud();

  // ---- One address: incremental.aceclan.lol. The GitHub Pages copy offers to carry its save across. ---------------
  // Browsers keep a separate save per address, so the copy at games.aceclan.lol/incremental sends its save (and
  // cloud code) along in the link. The hash part of a link never reaches any server.
  if (host === "games.aceclan.lol") {
    $("moveAlert").hidden = !(s.tiers[0].amount > 0 || s.meltdowns);
    $("moveBtn").addEventListener("click", () => {
      saveGame();
      $("moveBtn").href = "https://incremental.aceclan.lol/#move=" + encodeURIComponent(CMSave.exportText(s)) + (cloud.code ? "&code=" + cloud.code : "");
    });
  }
  if (location.hash.startsWith("#move=")) setTimeout(() => {
    const parts = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname);
    try {
      const incoming = CMSave.importText(parts.get("move"));
      if (CMSave.score(incoming) > CMSave.score(s) + 1) {
        CMSave.snapshot(store, s, "import");
        adopt(incoming, "Your save moved here from games.aceclan.lol. Bookmark this address.");
      } else flash("You came from games.aceclan.lol, but the save here is already as far along, so it was kept. The other one is not lost: it's still there.");
      const code = (parts.get("code") || "").toLowerCase();
      if (/^[0-9a-f]{32}$/.test(code) && !cloud.code) { cloud.code = code; cloud.rev = 0; saveCloudCfg(); }
    } catch (e) { flash("The save from games.aceclan.lol couldn't be read; nothing here was changed."); }
  }, 0);

  // Time away: the reactor keeps running on its own (no venting by you, so it SCRAMs on and off, or the Pressure
  // Valve vents for you). Capped at one hour so coming back is a nice bonus, not the way to play.
  function catchUp(seconds) {
    const before = s.energy, steamBefore = s.steam;
    const step = 0.25;
    for (let t = 0; t < seconds; t += step) { CM.tick(s, step, true); CMF.tick(s, step, true); }
    return { energy: s.energy - before, steam: s.steam - steamBefore };
  }
  // Run the away time and say what it made. Used when the page opens and when a tab that the browser put to
  // sleep wakes up again (both count the same, capped at an hour).
  // A hidden tab's timers can be slowed to once a minute, so time away while hidden is added up in `away` and
  // only reported once the tab is looked at again. The hour cap counts all of it together.
  const away = { secs: 0, energy: 0, steam: 0 };
  function welcomeBack(seconds) {
    const t = Math.min(3600 - away.secs, seconds);
    if (t <= 0 || s.tiers[0].amount <= 0) return;
    const got = catchUp(t);
    away.secs += t; away.energy += got.energy; away.steam += got.steam;
    s.rhythm = 0;   // nobody was at the wheel
    if (!document.hidden) reportAway();
  }
  function reportAway() {
    if (away.secs > 60) {
      const mins = Math.round(away.secs / 60);
      $("welcomeText").textContent = `The reactor ran for ${mins} minute${mins === 1 ? "" : "s"} without you` +
        ` (up to an hour counts). It made ${fmt(Math.max(0, away.energy))} Energy` +
        (away.steam > 0 ? ` and ${fmt(away.steam)} Steam.` : ". Nobody was venting, so it SCRAMmed a lot.");
      $("welcome").hidden = false;
    }
    away.secs = away.energy = away.steam = 0;
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) reportAway(); });
  if (s.savedAt) welcomeBack((Date.now() - s.savedAt) / 1000);

  // ---- Game clock ----------------------------------------------------------------------------------------------
  let last = performance.now();
  function step() {
    const now = performance.now();
    let dt = (now - last) / 1000;
    last = now;
    // A tab the browser froze for over a minute (laptop lid, phone in a pocket) gets the same away catch-up as
    // reopening the page, instead of silently losing the time.
    if (dt > 60) { welcomeBack(dt); return; }
    const wasScram = s.scram > 0;
    while (dt > 0) { const d = Math.min(0.05, dt); CM.tick(s, d); CMF.tick(s, d); dt -= d; }
    if (!wasScram && s.scram > 0) { klaxon(); floater("SCRAM", "bad"); }
    const ev = s.lastEvent;
    if (ev && ev.type === "vent" && ev.auto && !ev.shown) { ev.shown = true; showVent(ev); }
  }
  setInterval(step, 50);

  // ---- Drawing --------------------------------------------------------------------------------------------------
  function mix(a, b, t) {
    const pa = a.match(/\w\w/g).map(h => parseInt(h, 16)), pb = b.match(/\w\w/g).map(h => parseInt(h, 16));
    return "#" + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }
  function heatColour(h) {
    // teal (cool) -> amber (working) -> red (danger), muted tones
    return h < 60 ? mix("2f4a4c", "8a6a35", h / 60) : mix("8a6a35", "8c3a2a", (h - 60) / 40);
  }
  function cost(kind, n, have) {
    return `<span class="cost ${kind}${have < n ? " short" : ""}">${fmt(n)} ${{ e: "Energy", s: "Steam", i: "Isotopes", f: "Fallout" }[kind]}</span>`;
  }

  let slow = 0, wasInBand = false;
  var lastHistory = "";   // var: adopt() (save loading, above) can reset it before this line runs

  // Seconds until `have` reaches `need` at `rate` per second, as short text ("12s", "3m"), or "" if never/now.
  function eta(need, have, rate) {
    if (have >= need) return "";
    if (!(rate > 0)) return "";
    const t = (need - have) / rate;
    if (t > 3600 * 24) return "";
    return t < 60 ? `${Math.ceil(t)}s` : t < 3600 ? `${Math.ceil(t / 60)}m` : `${(t / 3600).toFixed(1)}h`;
  }

  // Phone dock: mirrors the gauge and the Vent button while the real ones are scrolled out of view.
  const dock = $("dock");
  let ventVisible = true;
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((en) => { ventVisible = en[0].isIntersecting; }, { threshold: 0.3 }).observe($("ventBtn"));
  }
  $("dVent").addEventListener("click", doVent);
  function drawDock(h, lo, hi, inBand) {
    const show = !ventVisible && window.innerWidth <= 920;
    if (dock.hidden === show) { dock.hidden = !show; document.body.classList.toggle("docked", show); }
    if (!show) return;
    $("dFill").style.width = h + "%";
    $("dFill").style.background = heatColour(h);
    $("dBand").style.left = lo + "%";
    $("dBand").style.width = (hi - lo) + "%";
    $("dPct").textContent = s.scram > 0 ? "SCRAM" : Math.floor(h) + "%";
    $("dRhythm").textContent = s.rhythm ? `Rhythm ${s.rhythm}` : "";
    $("dVent").classList.toggle("ready", inBand && s.scram <= 0);
  }

  function draw() {
    requestAnimationFrame(draw);
    const rate = CM.energyRate(s);

    // top bar
    $("rEnergy").textContent = fmt(s.energy);
    $("rRate").textContent = `${fmt(rate)} /s`;
    $("rSteam").textContent = fmt(s.steam);
    $("rIso").textContent = fmt(s.iso);
    $("rFall").textContent = fmt(s.fallout);
    $("rFallBox").hidden = !(s.meltdowns || s.fallout);

    // reactor + gauge
    const h = Math.min(100, s.heat);
    const [lo, hi] = CM.cleanBand(s);
    $("gFill").style.height = `calc(${h}% - 12px * ${h / 100})`;
    $("gNeedle").style.bottom = `${h}%`;
    $("gFill").style.background = heatColour(h);
    $("gBand").style.bottom = lo + "%";
    $("gBand").style.height = (hi - lo) + "%";
    $("heatPct").textContent = Math.floor(h) + "%";
    $("heatRate").textContent = s.scram > 0 ? `SCRAM ${s.scram.toFixed(1)} s` : `+${CM.heatRate(s).toFixed(1)}%/s`;
    const inBand = h >= lo && h <= hi;
    $("gauge").classList.toggle("in-band", inBand);
    $("gauge").classList.toggle("danger", h > hi);
    $("ventBtn").classList.toggle("ready", inBand && s.scram <= 0);
    $("coreGlow").setAttribute("fill", s.scram > 0 ? "#2a2522" : heatColour(h));
    document.body.classList.toggle("scrammed", s.scram > 0);
    $("hotMult").textContent = "x" + CM.heatBonus(s).toFixed(2);
    const pv = CM.ventPreview(s);
    $("ventPreview").textContent = pv.scram ? "SCRAM" : `${fmt(pv.steam)} Steam${pv.clean ? " · clean" : ""}`;
    $("burstPreview").textContent = `${fmt(pv.burst)} Energy`;
    $("rhythmRead").textContent = s.rhythm ? `${s.rhythm} in a row · x${CM.rhythmMult(s).toFixed(2)}` : "0 in a row";
    $("rhythmRead").classList.toggle("going", s.rhythm > 0);
    // Chime once each time the gauge climbs into the green band, so you can hear when to vent.
    if (inBand && !wasInBand && s.scram <= 0 && opts.chime) tone(1180, 0.09, 0.03, "triangle");
    wasInBand = inBand;
    drawDock(h, lo, hi, inBand);
    $("critMult").textContent = "x" + fmt(CM.globalMult(s));

    if (++slow % 4) return;   // the rest only needs ~15 updates a second

    // rods: height grows with how many of that tier you've bought (log scale)
    const open = CM.openTiers(s);
    CM.BAL.tiers.forEach((t, i) => {
      const body = document.querySelector(`#rod${i} .rod-body`);
      const frac = i >= open ? 0 : Math.min(1, Math.log10(1 + s.tiers[i].bought) / 2);
      const hgt = 136 * frac;
      body.setAttribute("y", 308 - hgt); body.setAttribute("height", hgt);
      document.getElementById("rod" + i).style.opacity = i >= open ? 0.25 : 1;
    });
    $("plateText").textContent = "CM-" + (s.crit + 1);
    $("runLabel").textContent = `Run ${s.meltdowns + 1} · ${fmtTime(s.stats.runTime)}`;

    // tiers
    CM.BAL.tiers.forEach((t, i) => {
      const row = $("tier" + i), st = s.tiers[i];
      const locked = i >= open;
      row.classList.toggle("locked", locked);
      row.querySelector(".t-amt").textContent = fmt(st.amount);
      row.querySelector(".t-mult").textContent = `x${fmt(CM.tierMult(s, i))} · ${st.bought} bought`;
      row.querySelectorAll(".t-pips i").forEach((p, k) => p.classList.toggle("on", k < st.bought % 10));
      const made = st.amount * CM.tierMult(s, i) * CM.globalMult(s) * CM.heatBonus(s) * (i ? CM.BAL.feed : 1);
      row.querySelector(".t-make").innerHTML = locked
        ? `Opens at Criticality ${i - CM.BAL.startTiers + 1}`
        : `<b>${fmt(made)}</b> ${i ? CM.BAL.tiers[i - 1].name + "s" : "Energy"} /s`;
      const q = CM.tierQuote(s, i, buyMode);
      const btn = row.querySelector(".t-buy");
      btn.disabled = locked || q.n <= 0 || q.cost > s.energy;
      btn.firstChild.textContent = q.n > 1 ? `Buy ${q.n}` : "Buy";
      const wait = locked ? "" : eta(q.cost, s.energy, rate);
      btn.querySelector(".t-cost").textContent = fmt(q.cost) + " Energy" + (wait ? ` · ${wait}` : "");
    });

    // criticality
    const need = CM.critNeed(s);
    const have = s.tiers[need.tier].bought;
    $("critNum").textContent = s.crit;
    $("critDesc").textContent = `Own ${need.count} ${CM.BAL.tiers[need.tier].name}s (${have}/${need.count}). Tiers and Energy reset, ` +
      `everything makes x${s.lab.crit ? 2.5 : 2} more` + (open < CM.BAL.tiers.length ? ` and the ${CM.BAL.tiers[open].name} opens.` : ".");
    $("critFill").style.width = Math.min(100, have / need.count * 100) + "%";
    $("critBtn").disabled = !CM.canCrit(s);
    const fo = CM.falloutFor(s);
    $("meltCard").hidden = !fo && !s.meltdowns && s.crit < 3;
    $("meltBtn").disabled = !fo;
    $("meltDesc").textContent = fo
      ? `Ready: reset everything but Fallout upgrades for ${fo} Fallout. ${fo + 1} Fallout at ${fmt(CM.nextFalloutAt(s))} Energy.`
      : `Reach ${fmt(CM.BAL.meltdownAt)} Energy (best this run: ${fmt(s.best)}).`;
    // Dead Man's Switch target (only once it's owned); don't fight the player while they type in it.
    $("meltAuto").hidden = !s.perm.automelt;
    if (document.activeElement !== $("meltAt")) $("meltAt").value = s.autoMeltAt || 5;

    // cards
    let shopCan = false, labCan = false, fallCan = false;
    document.querySelectorAll("#fissionView .card").forEach(c => {
      const id = c.dataset.id, kind = c.dataset.kind;
      let html = "", can = false, done = false, lvlText = "";
      if (kind === "shop") {
        const u = CM.SHOP.find(x => x.id === id), L = CM.lvl(s, id), k = shopCost(u);
        done = L >= u.max;
        lvlText = `Level ${L}${done ? " · max" : " / " + u.max}`;
        if (!done) {
          html = cost("e", k.e, s.energy) + cost("s", k.s, s.steam);
          can = s.energy >= k.e && s.steam >= k.s;
          // Only Energy short: say when it'll be there (Steam comes in vents, so no clock for that).
          const w = s.steam >= k.s ? eta(k.e, s.energy, rate) : "";
          if (w) html += `<span class="eta">in ${w}</span>`;
        }
        shopCan = shopCan || can;
      } else if (kind === "lab") {
        const u = CM.LAB.find(x => x.id === id);
        done = !!s.lab[id];
        const sw = done && id in s.auto;
        lvlText = done ? "Built" : "";
        c.classList.toggle("toggle", sw);
        c.classList.toggle("off", sw && !s.auto[id]);
        if (!done) { html = cost("i", u.iso, s.iso) + cost("s", u.s, s.steam); can = s.iso >= u.iso && s.steam >= u.s; }
        labCan = labCan || can;
      } else {
        const u = CM.FALLOUT.find(x => x.id === id);
        const fc = CM.falloutCost(s, u);
        done = !u.fg && !!s.perm[id];
        const sw = done && FALL_SWITCH[id];
        c.classList.toggle("toggle", !!sw);
        c.classList.toggle("off", !!sw && s.auto[sw] === false);
        lvlText = u.fg ? (s.perm[id] ? `Level ${s.perm[id]}` : "") : done ? (u.next ? "Open: use the area switch at the top" : "Owned") : "";
        const locked = u.need && !s.perm[u.need];
        if (!done) {
          html = locked ? `<span class="cost f short">Needs ${CM.FALLOUT.find(x => x.id === u.need).name}</span>` : cost("f", fc, s.fallout);
          can = !locked && s.fallout >= fc;
        }
        fallCan = fallCan || can;
      }
      c.classList.toggle("can", can);
      c.classList.toggle(kind === "shop" ? "maxed" : "owned", done);
      const isToggle = c.classList.contains("toggle");
      c.disabled = !can && !isToggle;
      const lv = c.querySelector(".card-lvl");
      const swKey = kind === "fallout" ? FALL_SWITCH[id] : id;
      const lvHtml = isToggle ? `${kind === "fallout" ? "Owned" : "Built"} <span class="sw">${s.auto[swKey] !== false ? "on" : "off"}</span>` : lvlText;
      if (lv.innerHTML !== lvHtml) lv.innerHTML = lvHtml;
      const cc = c.querySelector(".card-cost");
      if (cc.innerHTML !== html) cc.innerHTML = html;
    });
    const tabBtn = (n) => document.querySelector(`.tabs button[data-tab="${n}"]`);
    tabBtn("shop").classList.toggle("has", shopCan);
    tabBtn("lab").classList.toggle("has", labCan);
    tabBtn("fallout").classList.toggle("has", fallCan);
    tabBtn("fallout").hidden = !(s.meltdowns || s.fallout);

    drawGoal(need, have, fo);
    if (document.querySelector("#pane-log.on")) { drawStats(); drawHistory(); }
    // The tab title shows Energy, so you can keep an eye on it from another tab.
    if (slow % 60 === 0) document.title = `${fmt(s.energy)} Energy · Critical Mass`;
  }
  const shopCost = (u) => CM.shopCost(s, u);

  // The "Next" strip: what to do now. Early on it teaches; later it points at the next big step.
  function drawGoal(need, have, fo) {
    let text, p = 0;
    const st = s.stats;
    if (!s.tiers[0].bought) { text = "Buy a Fuel Rod (key 1). It makes Energy."; p = s.energy / CM.tierCost(s, 0); }
    else if (!st.vents && s.heat > 30) { text = "The core is heating up. Vent (Space) when the gauge is in the green band."; p = s.heat / CM.cleanBand(s)[0]; }
    else if (!s.tiers[1].bought) { text = "Buy a Fuel Cell. Cells make more Fuel Rods."; p = s.energy / CM.tierCost(s, 1); }
    else if (!Object.keys(s.shop).length && !s.meltdowns) { text = "Spend Energy + Steam in the Steam Shop."; p = s.steam / CM.SHOP[0].s; }
    else if (fo) { text = `Meltdown is ready: ${fo} Fallout. Or push further for more.`; p = 1; }
    else if (CM.canCrit(s)) { text = "Go Critical! (C)"; p = 1; }
    else if (s.perm.fusion) { text = "Fusion is built. The next area is being designed; keep pushing Meltdowns for now."; p = 1; }
    else if (s.crit >= 3) {
      text = `Reach ${fmt(CM.BAL.meltdownAt)} Energy for Meltdown, or go critical again (${have}/${need.count} ${CM.BAL.tiers[need.tier].name}s).`;
      p = Math.max(0, Math.log10(Math.max(1, s.best)) / Math.log10(CM.BAL.meltdownAt));
    } else { text = `Own ${need.count} ${CM.BAL.tiers[need.tier].name}s to go critical (${have}/${need.count}).`; p = have / need.count; }
    $("goalText").textContent = text;
    $("goalFill").style.width = Math.min(100, p * 100) + "%";
  }

  function fmtTime(t) {
    const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, sec = Math.floor(t % 60);
    return h ? `${h}h ${m}m` : `${m}m ${String(sec).padStart(2, "0")}s`;
  }
  function drawStats() {
    const st = s.stats;
    const rows = [
      ["This run", fmtTime(st.runTime)], ["Total time", fmtTime(st.time)], ["Meltdowns", s.meltdowns],
      ["Criticalities", s.crit], ["Best Energy ever", fmt(st.bestEver)], ["Energy made", fmt(st.totalEnergy)],
      ["Vents", st.vents], ["Clean vents", `${st.clean} (${st.vents ? Math.round(st.clean / st.vents * 100) : 0}%)`],
      ["SCRAMs", st.scrams], ["Best Rhythm", `${st.bestRhythm || 0} in a row`],
    ];
    const html = rows.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join("");
    if ($("statList").innerHTML !== html) $("statList").innerHTML = html;
  }

  // Past Meltdowns: newest first, with how much faster than the run before it was.
  function drawHistory() {
    const h = s.history || [];
    const key = JSON.stringify(h) + CM.notation;
    if (key === lastHistory) return;
    lastHistory = key;
    if (!h.length) return;
    const rows = h.map((r, i) => {
      const prev = h[i + 1];
      const diff = prev ? prev.time - r.time : 0;
      const faster = prev && diff > 0 ? ` <span class="faster">-${fmtTime(diff)}</span>` : "";
      return `<div class="h-row"><span>Run ${r.run}</span><span>${fmtTime(r.time)}${faster}</span>` +
        `<span>+${r.fallout} Fallout</span><span>${fmt(r.best)}</span><span>${Math.round(r.clean * 100)}% clean</span></div>`;
    }).join("");
    $("historyList").innerHTML = `<div class="h-row h-head"><span>Run</span><span>Time</span><span>Fallout</span><span>Best Energy</span><span>Clean vents</span></div>` + rows;
  }

  requestAnimationFrame(draw);
  window.CMgame = { get state() { return s; } };   // for testing from the console
})();

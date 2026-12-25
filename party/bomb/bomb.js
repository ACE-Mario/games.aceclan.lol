// ACE Bomb Squad, online. The server (server/games/bomb.py) builds the bombs, prints a fresh
// field manual every game and keeps every answer to itself. The Defuser's page gets the bomb
// and nothing else; the Experts' pages get the manual and nothing else. This page draws them:
// a casing full of modules for the Defuser, a tabbed field manual for the Experts, the clock,
// strikes, the alarm, and the bang (or the relief) at the end of each bomb.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FX = window.AceFX;

  // ---- Pictures --------------------------------------------------------------------------------
  // The 24 runes, drawn on a 20 x 20 grid. The manual and the bomb use the same pictures.
  const RUNES = [
    "M10 3v14M5 8l5-5 5 5", "M5 3h10L5 17h10", "M10 3a7 7 0 1 0 .01 0M10 3v14", "M4 17L10 3l6 14M7 12h6",
    "M15 3H5v14h10M5 10h6", "M4 4l12 12M16 4L4 16M8 2h4", "M10 2l8 8-8 8-8-8z", "M10 2l8 8-8 8-8-8zM10 7v6",
    "M5 17V3l10 7-10 7", "M3 10h14M10 3v14M6 6l8 8", "M15 4a7 7 0 1 0 0 12", "M15 4a7 7 0 1 0 0 12M9 10h7",
    "M3 16L10 4l7 12z", "M3 4l7 12 7-12z", "M2 10q4-8 8 0t8 0", "M2 7q4-8 8 0t8 0M3 15h14",
    "M5 3v14M15 3v14M5 10h10", "M5 17V3l10 14V3", "M10 3v14M4 6l12 8M16 6L4 14", "M4 4h12v12H4zM4 4l12 12",
    "M10 3a4 4 0 1 1 0 8 4 4 0 1 1 0-8M10 11v6M6 14h8", "M5 17V9a5 5 0 0 1 10 0v8M2 17h16", "M5 3v8a5 5 0 0 0 10 0V3M10 3v5", "M3 3l6 7-6 7M11 3l6 7-6 7",
  ];
  const rune = (i, cls = "") => `<svg class="rune ${cls}" viewBox="0 0 20 20" aria-hidden="true"><path d="${RUNES[i]}"/></svg>`;

  function wavePath(shape, cycles, w = 120, h = 40, reps = 1) {
    const pts = [], n = 240 * reps, mid = h / 2, amp = h * 0.38;
    for (let i = 0; i <= n; i++) {
      const x = (i / n) * w * reps;
      const t = ((i / 240) * cycles) % 1;
      let y;
      if (shape === "sine") y = Math.sin(t * 2 * Math.PI);
      else if (shape === "square") y = t < 0.5 ? 1 : -1;
      else if (shape === "saw") y = 1 - 2 * t;
      else y = t < 0.5 ? 4 * t - 1 : 3 - 4 * t;
      pts.push(`${i ? "L" : "M"}${x.toFixed(2)} ${(mid - y * amp).toFixed(2)}`);
    }
    return pts.join("");
  }
  const wave = (shape, cycles, cls = "") => `<svg class="wave ${cls}" viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true">
      <path class="grid" d="M0 20H120M30 0V40M60 0V40M90 0V40"/><path class="trace" d="${wavePath(shape, cycles)}"/></svg>`;

  const COLOUR = { red: "#e5484d", blue: "#3e7bfa", yellow: "#f2c232", white: "#f2f2ee", black: "#22242a", green: "#2fc178",
    purple: "#9b5cf6", orange: "#f08a2e", steel: "#6d7480", olive: "#6b7337", navy: "#273a66" };
  const cap = s => String(s || "").charAt(0).toUpperCase() + String(s || "").slice(1);
  const LAMP = c => `<i class="lamp" style="--c:${COLOUR[c] || c}" title="${esc(c)} lamp"></i>`;

  // ---- Sound ------------------------------------------------------------------------------------
  let actx = null;
  function boomSound() {
    if (!FX || FX.muted) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const a = actx, len = a.sampleRate * 1.6, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
      const src = a.createBufferSource(), lp = a.createBiquadFilter(), g = a.createGain();
      src.buffer = buf; lp.type = "lowpass"; lp.frequency.setValueAtTime(1400, a.currentTime); lp.frequency.exponentialRampToValueAtTime(90, a.currentTime + 1.4);
      g.gain.value = 0.9;
      src.connect(lp).connect(g).connect(a.destination);
      src.start();
    } catch { /* sound is a nice-to-have */ }
  }
  const sound = n => FX && FX.sound(n);

  // ---- State on this page --------------------------------------------------------------------------
  let api = null, last = null;
  let deadline = 0, running = false, ventDeadline = 0, untilDeadline = 0;
  let lastSecond = null, lastStrikes = null, lastPhase = null, lastBombId = null, lastSolved = null;
  const typed = {};          // "bomb:i" -> digits typed on a keypad
  const plug = {};           // "bomb:i" -> plug picked on a patch panel
  let manualKey = "", tab = "casing", bombKey = "";
  const modHtml = [];
  // The optional 3D bomb (bomb3d.js) for whoever sees the bomb: off by default, the 3D button in the HUD turns it on.
  let view3d = null, view3dLoading = null;
  const KEY3D = "ace-bomb-3d";
  const want3d = () => { try { return localStorage.getItem(KEY3D) === "1"; } catch { return false; } };
  const canGL = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } })();

  // ---- The bomb ------------------------------------------------------------------------------------
  function casingStrip(c) {
    const cells = Array.from({ length: c.cells }, () => '<i class="cell" title="power cell"></i>').join("");
    const stickers = c.stickers.map(x => `<i class="sticker" style="--c:${COLOUR[x]}" title="${x} sticker"></i>`).join("");
    return `<div class="bs-edge">
      <div class="edge stamp" title="Stamp"><small>STAMP</small><b>${esc(c.stamp)}</b></div>
      <div class="edge cells" title="Power cells: ${c.cells}"><small>POWER CELLS</small><span>${cells || '<em>none</em>'}</span></div>
      <div class="edge stickers" title="Stickers"><small>STICKERS</small><span>${stickers || '<em>none</em>'}</span></div>
      <div class="edge antenna ${c.antenna ? "on" : ""}"><small>ANTENNA</small><span>${c.antenna ? '<svg viewBox="0 0 24 24"><path d="M12 22V8M12 8l-5-6M12 8l5-6M5 22h14"/></svg>' : "<em>none</em>"}</span></div>
      <div class="edge casing-name"><small>CASING</small><b>${esc(cap(c.casing))}</b></div>
    </div>`;
  }

  function moduleShell(i, m, inner, extraCls = "") {
    const name = last.moduleNames[m.type] || m.type;
    return `<section class="mod mod-${m.type} ${m.solved ? "solved" : ""} ${extraCls}" data-i="${i}">
      <header><span>${esc(name)}</span><i class="led" aria-label="${m.solved ? "done" : "not done"}"></i></header>
      <div class="mod-body">${inner}</div></section>`;
  }

  function keypad(i, display, sub) {
    const code = typed[bombKey + ":" + i] || "";
    const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, "CLR", 0, "ENT"];
    return `<div class="lcd"><span class="lcd-main">${display}</span>${sub ? `<span class="lcd-sub">${sub}</span>` : ""}</div>
      <div class="entry">${esc(code.padEnd(4, "_").split("").join(" "))}</div>
      <div class="keys">${keys.map(k => `<button type="button" class="key ${typeof k === "string" ? "fn" : ""}" data-key="${k}" data-i="${i}">${k}</button>`).join("")}</div>`;
  }

  function moduleInner(i, m) {
    switch (m.type) {
      case "cables": {
        const n = m.cables.length;
        const rows = m.cables.map((c, k) => {
          const y = 12 + (k + 0.5) * (76 / n);
          const cut = m.cut.includes(k);
          const bend = (k % 2 ? -1 : 1) * 6;
          const d = cut ? `M14 ${y} C30 ${y + bend} 38 ${y + bend} 44 ${y + 2}M56 ${y - 2} C62 ${y - bend} 70 ${y - bend} 86 ${y}`
            : `M14 ${y} C35 ${y + bend} 65 ${y - bend} 86 ${y}`;
          return `<g class="cable ${cut ? "cut" : ""}" data-op="cut" data-i="${i}" data-k="${k}" style="--c:${COLOUR[c]}">
            <path class="hit" d="M14 ${y} L86 ${y}"/><path class="shadow" d="${d}"/><path class="wire" d="${d}"/>
            <circle cx="12" cy="${y}" r="3.2" class="post"/><circle cx="88" cy="${y}" r="3.2" class="post"/></g>`;
        }).join("");
        return `<svg class="cables" viewBox="0 0 100 100">${rows}</svg>`;
      }
      case "runes":
        return `<div class="runes">${m.runes.map((r, k) => {
          const at = m.done.indexOf(k);
          return `<button type="button" class="rune-btn ${at >= 0 ? "lit" : ""}" data-op="press" data-i="${i}" data-k="${k}">${rune(r)}${at >= 0 ? `<small>${at + 1}</small>` : ""}</button>`;
        }).join("")}</div>`;
      case "word":
        return keypad(i, esc(m.word));
      case "math":
        return keypad(i, `<b class="sym">${esc(m.sym)}</b> ${m.n}`);
      case "switches": {
        const lamps = [0, 1, 2, 3, 4].map(k => `<i class="sw-lamp ${m.lamps >> k & 1 ? "on" : ""}"></i>`).join("");
        const sws = [0, 1, 2, 3, 4].map(k => {
          const up = m.pos >> k & 1;
          return `<button type="button" class="toggle ${up ? "up" : "down"}" data-op="flip" data-i="${i}" data-k="${k}" aria-label="Switch ${k + 1} ${up ? "up" : "down"}"><i></i></button>`;
        }).join("");
        return `<div class="sw-lamps">${lamps}</div><div class="sw-row">${sws}</div>
          <button type="button" class="mbtn" data-op="set" data-i="${i}">SET</button>`;
      }
      case "radio": {
        const f = (3 + m.freqs[m.at] / 1000).toFixed(3);
        return `<div class="scope">${`<div class="scope-run">${wave(m.shape, m.cycles)}${wave(m.shape, m.cycles)}</div>`}</div>
          <div class="tuner"><button type="button" class="mbtn sm" data-op="tune" data-d="-1" data-i="${i}" aria-label="Tune down">◀</button>
            <span class="freq">${f}<small>MHz</small></span>
            <button type="button" class="mbtn sm" data-op="tune" data-d="1" data-i="${i}" aria-label="Tune up">▶</button></div>
          <button type="button" class="mbtn" data-op="tx" data-i="${i}">TX</button>`;
      }
      case "valve": {
        const t = m.turn;
        return `<div class="valve-top">${LAMP(m.lamp)}<div class="gauge"><b>${m.pressure}</b><small>PSI</small></div></div>
          <div class="wheel-row">
            <button type="button" class="mbtn sm" data-op="turn" data-d="-1" data-i="${i}" aria-label="Turn left">⟲</button>
            <svg class="wheel" viewBox="-20 -20 40 40" style="--r:${t * 30}deg"><g class="spin">
              <circle r="16" class="rim"/><circle r="4" class="hub"/>
              ${[0, 60, 120, 180, 240, 300].map(a => `<path d="M0 0L0 -15" transform="rotate(${a})" class="spoke"/>`).join("")}
              <circle cx="0" cy="-16" r="2.6" class="knob"/></g></svg>
            <button type="button" class="mbtn sm" data-op="turn" data-d="1" data-i="${i}" aria-label="Turn right">⟳</button>
          </div>
          <div class="turned">${t === 0 ? "Not turned" : `${Math.abs(t)} click${Math.abs(t) === 1 ? "" : "s"} ${t < 0 ? "left" : "right"}`}</div>
          <button type="button" class="mbtn" data-op="seal" data-i="${i}">SEAL</button>`;
      }
      case "stars": {
        const cells = [];
        for (let k = 0; k < m.size * m.size; k++) {
          const star = m.stars.includes(k), wrong = m.wrong.includes(k);
          cells.push(`<button type="button" class="sc ${star ? "star" : ""} ${wrong ? "wrong" : ""}" data-op="press" data-i="${i}" data-k="${k}" aria-label="Row ${Math.floor(k / m.size) + 1} column ${k % m.size + 1}">${star ? "★" : wrong ? "✕" : ""}</button>`);
        }
        return `<div class="chart" style="--n:${m.size}">${cells.join("")}</div>`;
      }
      case "patch": {
        const pick = plug[bombKey + ":" + i];
        const lines = m.links.map((r, a) => { if (r == null) return ""; const y1 = 86 * (2 * a + 1) / 8, y2 = 86 * (2 * r + 1) / (2 * m.right.length);
            return `<path d="M2 ${y1} C40 ${y1} 60 ${y2} 98 ${y2}" style="--c:${COLOUR[m.left[a]]}"/>`; }).join("");
        return `<div class="patch">
          <svg class="leads" viewBox="0 0 100 86" preserveAspectRatio="none">${lines}</svg>
          <div class="plugs">${m.left.map((c, a) => `<button type="button" class="plug ${pick === a ? "pick" : ""} ${m.links[a] != null ? "in" : ""}" data-plug="${a}" data-i="${i}" style="--c:${COLOUR[c]}" title="${c} lead"></button>`).join("")}</div>
          <div class="sockets">${m.right.map((l, b) => `<button type="button" class="socket ${m.links.includes(b) ? "in" : ""}" data-socket="${b}" data-i="${i}">${esc(l)}</button>`).join("")}</div>
        </div>
        <button type="button" class="mbtn" data-op="set" data-i="${i}">SET</button>`;
      }
      case "fuses":
        return `<div class="fuse-row">${m.amps.map((a, k) => {
          const out = m.pulled.includes(k);
          return `<button type="button" class="fuse ${out ? "out" : ""}" data-op="pull" data-i="${i}" data-k="${k}" style="--c:${COLOUR[m.caps[k]]}" aria-label="Fuse ${k + 1}, ${a} amps${out ? ", pulled" : ""}">
            <i class="fuse-cap"></i><span class="fuse-body"><b>${a}</b><small>A</small></span><i class="fuse-cap"></i></button>`;
        }).join("")}</div>
        <div class="fuse-total">Load now <b>${m.amps.reduce((n, a, k) => n + (m.pulled.includes(k) ? 0 : a), 0)}</b> A</div>
        <button type="button" class="mbtn" data-op="set" data-i="${i}">RESET</button>`;
      case "dial": {
        const ticks = Array.from({ length: m.size }, (_, n) => `<path d="M0 -17L0 ${n % 5 ? -15.5 : -14}" transform="rotate(${n * 360 / m.size})"/>`).join("");
        return `<div class="dial-top"><div class="dial-code">${esc(m.letters)}</div>
            <div class="dial-set">${[0, 1, 2].map(k => `<i class="${k < m.set.length ? "on" : ""}">${k < m.set.length ? m.set[k] : ""}</i>`).join("")}</div></div>
          <div class="dial-row">
            <span class="dial-btns"><button type="button" class="mbtn sm" data-op="turn" data-d="-5" data-i="${i}" aria-label="Down 5">«</button>
            <button type="button" class="mbtn sm" data-op="turn" data-d="-1" data-i="${i}" aria-label="Down 1">‹</button></span>
            <span class="dial-wrap"><svg class="dial" viewBox="-20 -20 40 40" style="--r:${-m.at * 360 / m.size}deg">
            <g class="dial-face"><circle r="18" class="rim"/><g class="ticks">${ticks}</g><circle r="6" class="hub"/></g>
            <path d="M0 -19.5L-1.6 -22L1.6 -22z" class="mark"/></svg><b class="dial-num">${m.at}</b></span>
            <span class="dial-btns"><button type="button" class="mbtn sm" data-op="turn" data-d="1" data-i="${i}" aria-label="Up 1">›</button>
            <button type="button" class="mbtn sm" data-op="turn" data-d="5" data-i="${i}" aria-label="Up 5">»</button></span></div>
          <button type="button" class="mbtn" data-op="click" data-i="${i}">CLICK</button>`;
      }
    }
    return "";
  }

  function timerPanel(c) {
    const strikes = Array.from({ length: c.maxStrikes }, (_, k) => `<i class="strike ${k < c.strikes ? "on" : ""}">✕</i>`).join("");
    return `<section class="mod timer-mod"><header><span>ACE · BOMB ${c.id}</span><i class="led ${c.running ? "blink" : ""}"></i></header>
      <div class="mod-body"><div class="clock"><span class="clock-ghost">88:88</span><span class="clock-time" data-clock>${fmt(c.left)}</span></div>
      <div class="strikes">${strikes}</div>
      <div class="mods-done"><b>${c.solved}</b> / ${c.mods} modules</div></div></section>`;
  }

  function ventPanel(v, iDefuse) {
    const body = v.on
      ? `<div class="vent-top">${LAMP(v.lamp)}<div class="gauge hot"><b>${v.reading}</b><small>BAR</small></div></div>
         <div class="vent-left"><span data-vent>${Math.ceil(v.left)}</span>s</div>
         <div class="vent-btns"><button type="button" class="mbtn red" data-vent-ans="vent" ${iDefuse ? "" : "disabled"}>VENT</button>
         <button type="button" class="mbtn" data-vent-ans="hold" ${iDefuse ? "" : "disabled"}>HOLD</button></div>`
      : `<div class="vent-quiet"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="15"/><path d="M20 20L20 9"/></svg><span>Pressure normal</span></div>`;
    return `<section class="mod needy ${v.on ? "alarm" : ""}"><header><span>Pressure Vent</span><i class="led ${v.on ? "warn" : ""}"></i></header><div class="mod-body">${body}</div></section>`;
  }

  function drawBomb(s, iDefuse) {
    const b = s.bomb, c = s.clock;
    const wrap = $("bombWrap");
    // phones get two columns and scroll down the bomb; wider screens fit the whole casing in the window
    const narrow = window.innerWidth < 640;
    const key = String(c.id) + ":" + s.round + (narrow ? ":n" : "");
    if (bombKey !== key || !wrap.firstChild) {
      bombKey = key;
      modHtml.length = 0;
      const slots = b.mods.length + 1 + (b.vent ? 1 : 0);
      const rows = slots <= 3 ? 1 : slots <= 10 ? 2 : 3;
      const cols = narrow ? Math.min(2, slots) : Math.ceil(slots / rows);
      wrap.innerHTML = `<div class="bs-bomb casing-${esc(b.casing.casing)} ${b.casing.antenna ? "has-antenna" : ""} ${narrow ? "narrow" : ""}" style="--cols:${cols}">
          ${b.casing.antenna ? '<div class="antenna-rod" aria-hidden="true"></div>' : ""}
          ${casingStrip(b.casing)}
          <div class="bs-grid" id="bsGrid"></div>
        </div>`;
      const grid = $("bsGrid");
      grid.insertAdjacentHTML("beforeend", '<div class="slot" data-slot="timer"></div>');
      b.mods.forEach((_, i) => grid.insertAdjacentHTML("beforeend", `<div class="slot" data-slot="${i}"></div>`));
      if (b.vent) grid.insertAdjacentHTML("beforeend", '<div class="slot" data-slot="vent"></div>');
    }
    const set = (slot, html) => {
      const el = document.querySelector(`#bsGrid [data-slot="${slot}"]`);
      if (el && el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
    };
    set("timer", timerPanel(c));
    b.mods.forEach((m, i) => set(i, moduleShell(i, m, moduleInner(i, m))));
    if (b.vent) set("vent", ventPanel(b.vent, iDefuse));
    $("bombWrap").classList.toggle("readonly", !iDefuse);
    fitSoon();
  }

  // ---- The field manual -------------------------------------------------------------------------------
  const TABS = [["casing", "Casing"], ["cables", "Cables"], ["runes", "Runes"], ["word", "Word Lock"], ["switches", "Switches"],
    ["radio", "Radio"], ["valve", "Valve"], ["stars", "Star Chart"], ["math", "Math Lock"], ["patch", "Patch Panel"], ["fuses", "Fuse Box"], ["dial", "Dial Lock"], ["vent", "Pressure Vent"]];
  const TAB_ICON = {
    casing: '<path d="M3 6h18v12H3zM7 3v3M17 3v3"/>', cables: '<path d="M3 7c6 0 12 4 18 0M3 12c6 4 12-4 18 0M3 17c6 0 12 4 18 0"/>',
    runes: `<path d="${RUNES[7]}" transform="translate(2 2)"/>`, word: '<path d="M4 6h16v12H4zM8 10h8M8 14h5"/>',
    switches: '<path d="M6 4v16M12 4v16M18 4v16"/><circle cx="6" cy="8" r="2"/><circle cx="12" cy="15" r="2"/><circle cx="18" cy="8" r="2"/>',
    radio: '<path d="M2 12q2.5-8 5 0t5 0 5 0 5 0"/>', valve: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/>',
    stars: '<path d="M12 3l2.5 6 6.5.5-5 4 1.6 6.5L12 16.5 6.4 20l1.6-6.5-5-4 6.5-.5z"/>', math: '<path d="M5 12h14M12 5v14"/>',
    patch: '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="18" r="2"/><path d="M8 6c8 0 2 12 8 12"/>', vent: '<path d="M4 18a8 8 0 1 1 16 0M12 18l4-6"/>',
    fuses: '<rect x="8" y="3" width="8" height="18" rx="2"/><path d="M8 7h8M8 17h8"/>',
    dial: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v3"/>',
  };

  function manualPage(key, p) {
    const intro = (t) => `<p class="how">${t}</p>`;
    switch (key) {
      case "casing":
        return `<h2>The casing</h2>
          ${intro("Lots of rules depend on the outside of the bomb. Ask your Defuser about these first and write them down.")}
          <dl class="casing-guide">
            <dt>Stamp</dt><dd>The 6-character code on the white label. Its last character is always a digit. Vowels are A, E, I, O and U.</dd>
            <dt>Power cells</dt><dd>The batteries on the casing, from none to four.</dd>
            <dt>Stickers</dt><dd>Coloured dots on the casing: red, blue, green or yellow. There can be none.</dd>
            <dt>Antenna</dt><dd>Some bombs have a radio antenna sticking out of the top.</dd>
            <dt>Casing colour</dt><dd>Steel, olive, navy or orange.</dd>
          </dl>
          <div class="tip"><b>Strikes:</b> every wrong move is a strike and takes ${15} seconds off the clock. Run out of strikes or time and it's over.</div>
          <div class="tip"><b>Edition No. ${esc(last.edition)}</b>. This manual is printed fresh for every game, so last game's answers won't work.</div>`;
      case "cables":
        return `<h2>Cables</h2>${intro("Count the cables (top to bottom is first to last), go to that section, and use the <b>first</b> rule that fits. Cut exactly one cable.")}
          <div class="sec-grid">${p.sections.map(sec => `<div class="sec"><h3>${sec.n} cables</h3><ol class="rules">
            ${sec.rules.map(r => `<li>If ${esc(r.if)}, ${esc(r.then)}.</li>`).join("")}
            <li class="else">Otherwise, ${esc(sec.else)}.</li></ol></div>`).join("")}</div>`;
      case "runes":
        return `<h2>Runes</h2>${intro(`Find each of the four runes below. Press them in order of value, <b>lowest first</b>.<br>If ${esc(p.flip)}, press them <b>highest first</b> instead. A mistake resets the module.`)}
          <div class="rune-table">${p.values.map((v, i) => `<div class="rt">${rune(i)}<b>${v}</b></div>`).join("")}</div>`;
      case "word":
        return `<h2>Word Lock</h2>${intro(`Get the Defuser to <b>spell</b> the word on the screen (lots of them sound alike). Type its code and press ENT.<br>If ${esc(p.flip)}, type the code <b>backwards</b>.`)}
          <div class="word-table">${p.codes.map(([w, c]) => `<div><span>${esc(w)}</span><b>${esc(c)}</b></div>`).join("")}</div>`;
      case "switches": {
        const pat = (n, kind) => [0, 1, 2, 3, 4].map(k => kind === "lamp" ? `<i class="sw-lamp ${n >> k & 1 ? "on" : ""}"></i>`
          : `<i class="arrow">${n >> k & 1 ? "▲" : "▼"}</i>`).join("");
        return `<h2>Switches</h2>${intro(`Find the row with the same lit lamps (left to right). Set the switches to match (▲ up, ▼ down) and press SET.<br>If ${esc(p.flip)}, flip <b>every</b> switch in the answer.`)}
          <table class="sw-table"><thead><tr><th>Lamps</th><th>Switches</th></tr></thead><tbody>
          ${p.rows.map(([l, t]) => `<tr><td><span class="pat">${pat(l, "lamp")}</span></td><td><span class="pat">${pat(t, "sw")}</span></td></tr>`).join("")}
          </tbody></table>`;
      }
      case "radio":
        return `<h2>Radio</h2>${intro("Match the wave on the Defuser's screen: its shape and how many times it repeats across the screen. Tune to that frequency and press TX.")}
          <div class="wave-table">${p.waves.slice().sort((a, b) => a[2] - b[2]).map(([sh, cy, f]) => `<div>${wave(sh, cy, "paper")}<span>${cy}× ${esc(sh === "saw" ? "sawtooth" : sh)}</span><b>${(3 + f / 1000).toFixed(3)} MHz</b></div>`).join("")}</div>`;
      case "valve":
        return `<h2>Valve</h2>${intro(`Check the lamp colour and the pressure. Turn the wheel the right number of clicks, then press SEAL. If the count comes out as 0, turn it 10 clicks.<br>If ${esc(p.flip)}, turn it the <b>other way</b>.`)}
          <table class="valve-table"><thead><tr><th>Lamp</th><th>Turn</th><th>Clicks</th></tr></thead><tbody>
          ${p.rows.map(([c, t, d]) => `<tr><td>${LAMP(c)} ${esc(cap(c))}</td><td><b>${d === "L" ? "⟲ Left" : "⟳ Right"}</b></td><td>${esc(t)}</td></tr>`).join("")}
          </tbody></table>`;
      case "stars":
        return `<h2>Star Chart</h2>${intro("Find the chart with the same four stars. Press the cell marked ✕ on the bomb. Rows go top to bottom, columns left to right.")}
          <div class="chart-table">${p.charts.map((c, n) => {
            let cells = "";
            for (let k = 0; k < p.size * p.size; k++) cells += `<i class="${c.stars.includes(k) ? "star" : ""} ${c.target === k ? "target" : ""}">${c.stars.includes(k) ? "★" : c.target === k ? "✕" : ""}</i>`;
            return `<div class="mini-chart" style="--n:${p.size}" aria-label="Chart ${n + 1}">${cells}</div>`;
          }).join("")}</div>`;
      case "math":
        return `<h2>Math Lock</h2>${intro("Start with the number on the screen. Find its symbol and do each step in order. If the answer is below zero, drop the minus sign. Type it and press ENT.")}
          <div class="math-table">${p.rows.map(([sym, name, steps]) => `<div class="math-row"><b class="sym">${esc(sym)}</b><span class="sym-name">${esc(name)}</span><ol>${steps.map(t => `<li>${esc(t)}</li>`).join("")}</ol></div>`).join("")}</div>`;
      case "patch":
        return `<h2>Patch Panel</h2>${intro(`Plug each coloured lead into the socket with its letter, then press SET. One socket is a spare.<br>Use column <b>${p.rules[0][1]}</b> if ${esc(p.rules[0][0])}. Otherwise use column <b>${p.rules[1][1]}</b> if ${esc(p.rules[1][0])}. Otherwise use column <b>1</b>.`)}
          <table class="patch-table"><thead><tr><th>Lead</th><th>1</th><th>2</th><th>3</th></tr></thead><tbody>
          ${p.colours.map((c, r) => `<tr><td><i class="plug-dot" style="--c:${COLOUR[c]}"></i> ${esc(cap(c))}</td>${p.cols.map(col => `<td><b>${esc(col[r])}</b></td>`).join("")}</tr>`).join("")}
          </tbody></table>`;
      case "fuses":
        return `<h2>Fuse Box</h2>${intro(`Find the <b>safe load</b> for the casing colour below. If ${esc(p.flip)}, the safe load is <b>10 less</b>.<br>
          Add up the six fuses. While the total is over the safe load, pull the <b>biggest</b> fuse still in (if two are the same size, the one further <b>left</b>). Stop as soon as the total is at or under the safe load, then press RESET. The cap colours don't matter.`)}
          <table class="valve-table"><thead><tr><th>Casing</th><th>Safe load</th></tr></thead><tbody>
          ${p.loads.map(([c, n]) => `<tr><td>${esc(cap(c))}</td><td><b>${n} A</b></td></tr>`).join("")}
          </tbody></table>`;
      case "dial":
        return `<h2>Dial Lock</h2>${intro(`The screen shows two letters. Look up each letter's number: that's the first and second number of the code.
          If ${esc(p.swap)}, <b>swap</b> the first two numbers. The third number is ${esc(p.third)} (if it's ${p.size} or more, take ${p.size} away).<br>
          The Defuser turns the dial to each number in order and presses CLICK. A wrong number is a strike and starts the code again.`)}
          <div class="word-table dial-table">${p.letters.map(([l, n]) => `<div><span>${esc(l)}</span><b>${n}</b></div>`).join("")}</div>`;
      case "vent":
        return `<h2>Pressure Vent</h2>${intro(`Only on Hard and Expert. Now and then its alarm goes off and the Defuser has 30 seconds to press VENT or HOLD. No answer is a strike.<br>If ${esc(p.flip)}, do the <b>opposite</b> of the table.`)}
          <table class="valve-table"><thead><tr><th>Lamp</th><th>Press VENT if the reading is</th><th>Otherwise</th></tr></thead><tbody>
          ${p.rows.map(([c, n, way]) => `<tr><td>${LAMP(c)} ${esc(cap(c))}</td><td><b>${way} ${n}</b></td><td>HOLD</td></tr>`).join("")}
          </tbody></table>`;
    }
    return "";
  }

  function drawManual(s) {
    const box = $("manual");
    const key = String(s.edition);
    if (manualKey !== key) {
      manualKey = key;
      box.innerHTML = `<nav class="man-tabs" aria-label="Manual pages">${TABS.map(([k, label]) =>
        `<button type="button" class="man-tab" data-tab="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${TAB_ICON[k]}</svg><span>${label}</span></button>`).join("")}</nav>
        <article class="man-page" id="manPage" tabindex="-1"></article>`;
      showTab(tab);
    }
  }
  function showTab(k) {
    if (!last || !last.manual) return;
    tab = k;
    document.querySelectorAll(".man-tab").forEach(b => b.classList.toggle("on", b.dataset.tab === k));
    const page = $("manPage");
    if (!page) return;
    page.innerHTML = `<div class="page-head"><span>ACE BOMB SQUAD · FIELD MANUAL</span><span>EDITION No. ${esc(last.edition)}</span></div>` + manualPage(k, last.manual[k]);
    page.scrollTop = 0;
  }

  // ---- HUD, overlays, summary --------------------------------------------------------------------------
  const fmt = sec => {
    sec = Math.max(0, sec);
    if (sec < 60) return `${Math.floor(sec)}.${Math.floor((sec % 1) * 10)}`;
    const m = Math.floor(sec / 60), r = Math.floor(sec % 60);
    return `${m}:${String(r).padStart(2, "0")}`;
  };

  function drawHud(s) {
    const c = s.clock;
    const roleText = { defuser: "You're the Defuser", expert: "You're an Expert", watcher: "Watching" }[s.role] || "";
    const roleSub = { defuser: "Describe the bomb. Don't guess!", expert: "Read the manual. Ask questions.", watcher: "Spectating the bomb" }[s.role] || "";
    $("hud").innerHTML = `<div class="hud-role role-${s.role}"><b>${roleText}</b><small>${roleSub}</small></div>
      <div class="hud-clock ${c && c.left < 30 && c.running ? "low" : ""}"><span data-clock>${c ? fmt(c.left) : "--"}</span></div>
      <div class="hud-strikes">${c ? Array.from({ length: c.maxStrikes }, (_, k) => `<i class="strike ${k < c.strikes ? "on" : ""}">✕</i>`).join("") : ""}</div>
      <div class="hud-done">${c ? `<span><b>${c.solved}</b> of ${c.mods} done</span>` : ""}${c && c.vent ? '<span class="hud-alarm">VENT ALARM</span>' : ""}</div>
      ${canGL && s.bomb && s.role !== "expert" ? `<button type="button" class="hud-view" data-view3d aria-pressed="${want3d()}" title="${want3d() ? "Back to the flat bomb" : "See the bomb as a 3D object you can turn over"}">${want3d() ? "2D bomb" : "3D bomb"}</button>` : ""}`;
  }

  function drawOverlay(s) {
    const ov = $("overlay");
    const me = api.me || {};
    let html = "", cls = "";
    if (s.phase === "brief") {
      const iDefuse = s.role === "defuser";
      cls = "brief";
      html = `<div class="ov-card">
        <div class="ov-kicker">Bomb ${s.round + 1} of ${s.total} · ${esc(s.levelNames[s.options.level] || "")}</div>
        <h2>${iDefuse ? "You're on the bomb" : `${esc(s.defuserName)} is on the bomb`}</h2>
        <p>${iDefuse ? "Only you can see it. Tell the Experts what's on it, and do exactly what they say. Spell things out." : s.role === "expert" ? "Only the Defuser can see the bomb. Find the right page and talk them through it." : "Get comfy and watch."}</p>
        <div class="ov-count"><span data-until>${Math.ceil(s.until || 0)}</span></div>
        ${iDefuse ? '<button type="button" class="btn primary" data-act="ready">Start the clock now</button>' : ""}
      </div>`;
    } else if (s.phase === "result") {
      const h = s.history[s.history.length - 1] || {};
      const canNext = s.isHost || s.defuser === s.you;
      cls = h.ok ? "result ok" : "result boom";
      html = `<div class="ov-card">
        <div class="ov-kicker">Bomb ${h.n} of ${s.total} · Defuser ${esc(h.who)}</div>
        <h2>${h.ok ? "Defused!" : "BOOM"}</h2>
        <p>${h.ok ? `With ${fmt(h.left)} left on the clock and ${h.strikes} strike${h.strikes === 1 ? "" : "s"}.` : `${esc(h.cause || "It went off")}. ${h.solved} of ${h.mods} modules were done.`}</p>
        <p class="muted small">${s.round + 1 < s.total ? `Next up: the next Defuser. Moving on in <span data-until>${Math.ceil(s.until || 0)}</span>s.` : `That was the last bomb. Results in <span data-until>${Math.ceil(s.until || 0)}</span>s.`}</p>
        ${canNext ? `<button type="button" class="btn primary" data-act="next">${s.round + 1 < s.total ? "Next bomb" : "See the results"}</button>` : ""}
      </div>`;
    }
    ov.hidden = !html;
    ov.className = "bs-overlay " + cls;
    if (ov.dataset.html !== html) { ov.dataset.html = html; ov.innerHTML = html; }
    void me;
  }

  function drawSummary(s) {
    const won = s.history.filter(h => h.ok).length;
    $("summary").innerHTML = `<div class="sum-card">
      <div class="ov-kicker">Mission report · Edition No. ${esc(s.edition)}</div>
      <h2>${won} of ${s.history.length} defused</h2>
      <table class="sum-table"><thead><tr><th>Bomb</th><th>Defuser</th><th>Result</th><th>Time left</th><th>Strikes</th></tr></thead><tbody>
      ${s.history.map(h => `<tr class="${h.ok ? "ok" : "boom"}"><td>${h.n}</td><td>${esc(h.who)}</td><td>${h.ok ? "Defused" : "BOOM"}</td><td>${h.ok ? fmt(h.left) : "–"}</td><td>${h.strikes}</td></tr>`).join("")}
      </tbody></table>
      <p class="muted small">${s.isHost ? "Press Play again for another round with a new manual." : "Waiting for the leader to play again."}</p></div>`;
  }

  function drawLobby() {
    $("lobbyArt").innerHTML = `<div class="lobby-hero">
      <div class="lobby-bomb" aria-hidden="true"><div class="lb-clock">5:00</div><div class="lb-mods"><i></i><i></i><i></i><i></i><i></i></div></div>
      <div class="lobby-steps">
        <div><b>1</b><span><strong>One Defuser</strong> sees the bomb. Nobody else does.</span></div>
        <div><b>2</b><span><strong>The Experts</strong> get the field manual. The Defuser doesn't.</span></div>
        <div><b>3</b><span><strong>Talk it through</strong> on Discord before the clock hits zero. The Defuser role moves round every bomb.</span></div>
      </div></div>`;
  }

  // ---- The 3D bomb ----------------------------------------------------------------------------------
  function sync3d(s, on) {
    let box = $("bomb3d");
    if (!on) {
      if (view3d) { view3d.unmount(); view3d = null; }
      if (box) box.hidden = true;
      return;
    }
    if (!box) {
      box = document.createElement("div");
      box.id = "bomb3d"; box.className = "bs-3d";
      $("bombWrap").after(box);
    }
    box.hidden = false;
    if (view3d) { view3d.update(s); fitSoon(); return; }
    if (view3dLoading) return;
    view3dLoading = import("./bomb3d.js?v=20261224d").then(m => {
      if (!want3d() || !last || !last.bomb) return;
      view3d = m.mount({
        root: box, sound, pics: { RUNES, COLOUR, wavePath },
        send: msg => send(msg),
        clock: () => {
          const c = last && last.clock;
          const left = !c ? 0 : running ? Math.max(0, (deadline - performance.now()) / 1000) : c.left;
          return { text: fmt(left), low: running && left < 30 };
        },
        ventLeft: () => Math.max(0, (ventDeadline - performance.now()) / 1000),
      });
      if (!view3d) { try { localStorage.setItem(KEY3D, "0"); } catch { /* ignore */ } render(last, api); return; }
      try { if (localStorage.getItem("ace-bomb-debug")) window.__b3 = view3d; } catch { /* no storage */ }
      render(last, api);
    }).catch(e => { console.error(e); try { localStorage.setItem(KEY3D, "0"); } catch { /* ignore */ } if (last) render(last, api); })
      .finally(() => { view3dLoading = null; });
  }

  // ---- Fit the bomb to the window --------------------------------------------------------------------
  let fitFrame = 0;
  function fitSoon() { if (!fitFrame) fitFrame = requestAnimationFrame(fit); }
  function fit() {
    fitFrame = 0;
    const wrap = $("bombWrap"), bomb = wrap && wrap.querySelector(".bs-bomb");
    if (bomb && !wrap.hidden) {
      bomb.style.zoom = "";
      const top = wrap.getBoundingClientRect().top;
      const availH = window.innerHeight - Math.max(0, top) - 12;
      const availW = wrap.clientWidth - 4;
      const z = bomb.classList.contains("narrow") ? Math.max(0.5, Math.min(1.2, availW / bomb.offsetWidth))
        : Math.max(0.35, Math.min(1.35, availH / bomb.offsetHeight, availW / bomb.offsetWidth));
      bomb.style.zoom = z.toFixed(3);
    }
    const b3 = $("bomb3d");
    if (b3 && !b3.hidden) b3.style.height = Math.max(300, window.innerHeight - (b3.getBoundingClientRect().top + window.scrollY) - 12) + "px";
    const man = $("manual");
    if (man && !man.hidden) man.style.height = Math.max(260, window.innerHeight - man.getBoundingClientRect().top - 12) + "px";
  }
  window.addEventListener("resize", () => { if (last && last.bomb && !$("bombWrap").hidden && (window.innerWidth < 640) !== !!document.querySelector(".bs-bomb.narrow")) render(last, api); fitSoon(); });

  // ---- Clock --------------------------------------------------------------------------------------------
  function clockLoop() {
    const now = performance.now();
    if (last && last.clock) {
      const left = running ? Math.max(0, (deadline - now) / 1000) : last.clock.left;
      const text = fmt(left);
      document.querySelectorAll("[data-clock]").forEach(e => { if (e.textContent !== text) e.textContent = text; });
      const sec = Math.ceil(left);
      if (running && sec !== lastSecond && last.started && !last.over) {
        lastSecond = sec;
        if (last.role !== "watcher" && left > 0.2) sound(left < 30 ? "chip" : "tick");
      }
      document.body.classList.toggle("bs-low", running && left < 30);
    }
    if (ventDeadline) {
      const v = Math.max(0, Math.ceil((ventDeadline - now) / 1000));
      document.querySelectorAll("[data-vent]").forEach(e => { if (e.textContent !== String(v)) e.textContent = v; });
    }
    if (untilDeadline) {
      const u = Math.max(0, Math.ceil((untilDeadline - now) / 1000));
      document.querySelectorAll("[data-until]").forEach(e => { if (e.textContent !== String(u)) e.textContent = u; });
    }
    requestAnimationFrame(clockLoop);
  }
  requestAnimationFrame(clockLoop);

  // ---- Input -------------------------------------------------------------------------------------------
  function send(extra) { return api && api.send("mod", extra); }

  document.addEventListener("click", e => {
    const t = e.target;
    if (t.closest("[data-view3d]")) {
      try { localStorage.setItem(KEY3D, want3d() ? "0" : "1"); } catch { /* private mode */ }
      if (last) render(last, api);
      return;
    }
    const tabBtn = t.closest(".man-tab");
    if (tabBtn) { showTab(tabBtn.dataset.tab); return; }
    const act = t.closest("[data-act]");
    if (act && api) { api.send(act.dataset.act); return; }
    if (!last || last.role !== "defuser" || last.phase !== "live") return;
    const ventBtn = t.closest("[data-vent-ans]");
    if (ventBtn) { send({ vent: ventBtn.dataset.ventAns }); return; }
    const key = t.closest("[data-key]");
    if (key) {
      const i = +key.dataset.i, k = bombKey + ":" + i, v = key.dataset.key;
      typed[k] = typed[k] || "";
      if (v === "CLR") typed[k] = "";
      else if (v === "ENT") { if (typed[k]) { send({ i, op: "enter", code: typed[k] }); typed[k] = ""; } }
      else if (typed[k].length < 4) typed[k] += v;
      sound("chip");
      render(last, api);
      return;
    }
    const p = t.closest("[data-plug]");
    if (p) {
      const i = +p.dataset.i, k = bombKey + ":" + i, a = +p.dataset.plug;
      const mod = last.bomb.mods[i];
      if (mod.links[a] != null) { send({ i, op: "unlink", a }); plug[k] = null; }
      else plug[k] = plug[k] === a ? null : a;
      render(last, api);
      return;
    }
    const sock = t.closest("[data-socket]");
    if (sock) {
      const i = +sock.dataset.i, k = bombKey + ":" + i;
      if (plug[k] != null) { send({ i, op: "link", a: plug[k], b: +sock.dataset.socket }); plug[k] = null; sound("chip"); }
      return;
    }
    const op = t.closest("[data-op]");
    if (op) {
      const d = op.dataset;
      const msg = { i: +d.i, op: d.op };
      if (d.k != null) msg.k = +d.k;
      if (d.d != null) msg.d = +d.d;
      if (d.op === "cut") sound("flick");
      else sound("chip");
      send(msg);
    }
  });
  document.addEventListener("keydown", e => {
    if (!last || last.role !== "defuser" || last.phase !== "live" || e.target.closest("input, textarea, select")) return;
    // Typing digits goes to the keypad your mouse is over.
    const over = document.querySelector(".mod-word:hover, .mod-math:hover");
    if (!over) return;
    const i = +over.dataset.i, k = bombKey + ":" + i;
    typed[k] = typed[k] || "";
    if (/^[0-9]$/.test(e.key) && typed[k].length < 4) typed[k] += e.key;
    else if (e.key === "Backspace") typed[k] = typed[k].slice(0, -1);
    else if (e.key === "Enter" && typed[k]) { send({ i, op: "enter", code: typed[k] }); typed[k] = ""; }
    else return;
    e.preventDefault();
    render(last, api);
  });

  // ---- Render --------------------------------------------------------------------------------------------
  function effects(s) {
    const c = s.clock;
    if (!c) return;
    if (lastBombId !== c.id + ":" + s.round) { lastBombId = c.id + ":" + s.round; lastStrikes = c.strikes; lastSolved = c.solved; }
    if (c.strikes > lastStrikes) {
      sound("buzz");
      const st = $("stage");
      st.classList.remove("struck"); void st.offsetWidth; st.classList.add("struck");
    }
    if (c.solved > lastSolved) sound("ding");
    lastStrikes = c.strikes; lastSolved = c.solved;
    if (lastPhase !== s.phase) {
      if (lastPhase === "live" && s.phase === "result") {
        const h = s.history[s.history.length - 1];
        if (h && !h.ok) {
          boomSound();
          const st = $("stage");
          st.classList.remove("boom"); void st.offsetWidth; st.classList.add("boom");
        } else { sound("win"); if (FX) FX.confetti(90); }
      }
      if (s.phase === "live" && lastPhase === "brief") sound("ding");
      if (s.phase === "live" && c.vent) sound("buzz");
    }
    lastPhase = s.phase;
  }

  function render(s, a) {
    api = a;
    const prevVent = last && last.clock && last.clock.vent;
    last = s;
    document.body.classList.toggle("bs-started", !!s.started);
    if (!s.started) {
      a.status("ACE BOMB SQUAD", "One sees the bomb. Everyone else has the manual.", "");
      $("lobbyArt").hidden = false;
      ["hud", "bombWrap", "manual", "summary"].forEach(id => { $(id).hidden = true; });
      $("overlay").hidden = true;
      sync3d(s, false);
      drawLobby();
      return;
    }
    $("lobbyArt").hidden = true;
    const c = s.clock;
    running = !!(c && c.running);
    if (c) deadline = performance.now() + c.left * 1000;
    untilDeadline = s.until != null ? performance.now() + s.until * 1000 : 0;
    ventDeadline = s.bomb && s.bomb.vent && s.bomb.vent.on ? performance.now() + s.bomb.vent.left * 1000 : 0;
    if (c && c.vent && !prevVent && s.phase === "live") sound("buzz");

    if (s.over) {
      sync3d(s, false);
      a.status("MISSION OVER", `${s.history.filter(h => h.ok).length} of ${s.history.length} bombs defused`, s.teamWin ? "win" : "bad");
      ["hud", "bombWrap", "manual"].forEach(id => { $(id).hidden = true; });
      $("overlay").hidden = true;
      $("summary").hidden = false;
      drawSummary(s);
      effects(s);
      return;
    }
    $("summary").hidden = true;
    a.status(`BOMB ${s.round + 1} OF ${s.total}`, s.role === "defuser" ? "You're the Defuser" : `Defuser: ${s.defuserName}`,
      s.role === "defuser" ? "bad" : "go");
    $("hud").hidden = false;
    drawHud(s);
    const showBomb = !!s.bomb && (s.role !== "expert" || s.phase === "result");
    const showManual = !!s.manual && s.role === "expert" && s.phase !== "result";
    const use3d = showBomb && canGL && want3d();
    $("bombWrap").hidden = !showBomb || use3d;
    $("manual").hidden = !showManual;
    if (showBomb && !use3d) drawBomb(s, s.role === "defuser" && s.phase === "live");
    sync3d(s, use3d);
    if (showManual) drawManual(s);
    document.body.classList.toggle("bs-defuser", s.role === "defuser");
    drawOverlay(s);
    effects(s);
    fitSoon();
  }

  AceRoom.start({
    game: "bomb",
    title: "ACE Bomb Squad",
    blurb: "One player sees a ticking bomb. Everyone else has the field manual. Talk it through on Discord and defuse it before the clock hits zero. The Defuser role moves round every bomb.",
    players: "2 to 10 players. Best in a Discord call.",
    canSkip: true,
    options: [
      { key: "level", label: "Difficulty", choices: [["standard", "Standard: 5 modules, 5 minutes"], ["training", "Training: 3 modules, 5 minutes"], ["hard", "Hard: 7 modules + vent, 6 minutes"], ["expert", "Expert: 9 modules + vent, 7 minutes, 2 strikes"]] },
      { key: "rounds", label: "Bombs", choices: [["1", "Everyone defuses once"], ["2", "Everyone defuses twice"], ["0", "Just one bomb"]] },
    ],
    myTurn: s => s.started && !s.over && s.role === "defuser" && s.phase === "brief",
    iWon: s => !!s.teamWin,
    seatTag: (i, s) => {
      if (!s.started || !s.seats[i]) return "";
      const id = s.seats[i].id;
      if (!s.over && id === s.defuser) return "on the bomb";
      const mine = (s.history || []).filter(h => h.pid === id);
      return mine.length ? `${mine.filter(h => h.ok).length}/${mine.length} defused` : "";
    },
    rules: `<ol>
      <li>Each bomb has one <b>Defuser</b>. Only they can see the bomb, and only they can touch it.</li>
      <li>Everyone else is an <b>Expert</b> with the field manual. Experts can't see the bomb, so the Defuser has to describe it.</li>
      <li>Talk it through (Discord voice is perfect) and solve every module before the clock runs out. Start with the casing: stamp, power cells, stickers, antenna and colour.</li>
      <li>A wrong move is a <b>strike</b> and takes 15 seconds off the clock. Too many strikes and it goes off.</li>
      <li>On Hard and Expert, the <b>Pressure Vent</b> alarm goes off now and then. Answer it within 30 seconds.</li>
      <li>The manual is a new edition every game, so you can't learn the answers by heart. The Defuser role moves round after each bomb.</li>
      <li>The leader can hand the bomb to someone else with Skip turn if the Defuser drops out.</li>
    </ol>`,
    render,
  });
})();

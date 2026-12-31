// Critical Mass, area 2: the Fusion screen. Draws the tokamak (seen from above: the plasma ring inside a wall of
// slots), the Trim timing bar, the Plasma / Wall Ring / Research panes and the Fusion numbers in the header.
// Every rule lives in fusion.js (window.CMF); this file only shows the state and turns clicks into CMF calls.
// ui.js owns the game state, saving and the area switch, and hands them over as window.CMUI.
(function () {
  "use strict";
  const CM = window.CM, CMF = window.CMF, UI = window.CMUI;
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => CM.fmt(n);
  const st = () => UI.state;          // the state object can be swapped (import, backup), so always ask
  const NS = "http://www.w3.org/2000/svg";
  const svg = $("tokamak");

  // Matte colours for the parts in the wall (same family as style.css).
  const PART_LOOK = {
    blanket: { fill: "#5d7a4a", edge: "#a3c08a", label: "Blanket" },
    mult:    { fill: "#3e6663", edge: "#8cc2bb", label: "Multiplier" },
    port:    { fill: "#6b5a35", edge: "#d9a441", label: "Port" },
    shield:  { fill: "#55504a", edge: "#b9ae98", label: "Shield" },
  };

  // ---- Building the tokamak picture ------------------------------------------------------------------------------
  // Fixed parts are made once; the slot ring is rebuilt only when the ring changes size.
  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  const C = 200;                      // centre of the 400 x 400 picture
  const SLOT_R = 162;                 // radius the wall slots sit on
  // Static layers: floor plate with bolts, vessel, plasma, burst marker, slots on top.
  el("circle", { cx: C, cy: C, r: 196, fill: "#1f1d1b", stroke: "#0e0d0c", "stroke-width": 3 }, svg);
  for (let i = 0; i < 24; i++) {     // bolts round the floor plate
    const a = i / 24 * Math.PI * 2;
    el("circle", { cx: C + Math.cos(a) * 188, cy: C + Math.sin(a) * 188, r: 2.2, fill: "#3d3832" }, svg);
  }
  el("circle", { cx: C, cy: C, r: 140, fill: "#282521", stroke: "#0e0d0c", "stroke-width": 2 }, svg);   // vessel wall
  el("circle", { cx: C, cy: C, r: 132, fill: "#141311", stroke: "#3d3832", "stroke-width": 1 }, svg);   // vacuum
  // Toroidal field coils: 16 steel "D" straps across the vessel (the look everyone knows from tokamak photos).
  for (let i = 0; i < 16; i++) {
    const a = (i + 0.5) / 16 * Math.PI * 2;
    const x1 = C + Math.cos(a) * 58, y1 = C + Math.sin(a) * 58, x2 = C + Math.cos(a) * 140, y2 = C + Math.sin(a) * 140;
    el("line", { x1, y1, x2, y2, stroke: "#332f2a", "stroke-width": 9, "stroke-linecap": "round" }, svg);
  }
  // The plasma: a thick ring whose colour and width follow the streak, with a slowly turning dashed band.
  const plasmaGlow = el("circle", { cx: C, cy: C, r: 96, fill: "none", stroke: "#3e6663", "stroke-width": 34, opacity: .55 }, svg);
  const plasma = el("circle", { cx: C, cy: C, r: 96, fill: "none", stroke: "#8cc2bb", "stroke-width": 16 }, svg);
  const plasmaFlow = el("circle", { cx: C, cy: C, r: 96, fill: "none", stroke: "#d8cdb4", "stroke-width": 3,
    "stroke-dasharray": "6 22", opacity: .5 }, svg);
  // Central solenoid (the column in the middle).
  el("circle", { cx: C, cy: C, r: 52, fill: "#332f2a", stroke: "#0e0d0c", "stroke-width": 2 }, svg);
  el("circle", { cx: C, cy: C, r: 40, fill: "#282521", stroke: "#3d3832", "stroke-width": 2 }, svg);
  const qText = el("text", { x: C, y: C - 4, "text-anchor": "middle", class: "tk-q" }, svg);
  const qSub = el("text", { x: C, y: C + 14, "text-anchor": "middle", class: "tk-qsub" }, svg);
  qSub.textContent = "Q";
  // A burst (ELM): a bulge on the plasma edge that swells during the warning and flares when the window opens.
  const burst = el("g", { opacity: 0 }, svg);
  const burstBlob = el("ellipse", { cx: 0, cy: 0, rx: 16, ry: 10, fill: "#d9a441" }, burst);
  const burstRing = el("ellipse", { cx: 0, cy: 0, rx: 24, ry: 16, fill: "none", stroke: "#d9a441", "stroke-width": 2 }, burst);
  const slotLayer = el("g", {}, svg);
  let slotEls = [], slotCount = 0, burstAngle = 0, lastElmPhase = "";

  function buildSlots(n) {
    slotLayer.innerHTML = "";
    slotEls = [];
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 - Math.PI / 2;
      const x = C + Math.cos(a) * SLOT_R, y = C + Math.sin(a) * SLOT_R;
      const g = el("g", { class: "slot", transform: `translate(${x} ${y}) rotate(${a * 180 / Math.PI + 90})`, "data-slot": i, tabindex: 0, role: "button" }, slotLayer);
      const w = n > 16 ? 36 : n > 12 ? 42 : 50;
      const base = el("rect", { x: -w / 2, y: -15, width: w, height: 30, rx: 4, class: "slot-base" }, g);
      const part = el("g", { class: "slot-part" }, g);
      slotEls.push({ g, base, part, w, id: null });
    }
    slotCount = n;
  }
  // Part pictures: simple shapes, one per part, readable at small size.
  function drawPart(se, id) {
    se.part.innerHTML = "";
    se.id = id;
    se.g.classList.toggle("filled", !!id);
    if (!id) { el("path", { d: "M-5 0h10M0 -5v10", stroke: "#4a443d", "stroke-width": 2 }, se.part); return; }
    const L = PART_LOOK[id], w = se.w - 6;
    el("rect", { x: -w / 2, y: -12, width: w, height: 24, rx: 3, fill: L.fill, stroke: L.edge, "stroke-width": 1.5 }, se.part);
    if (id === "blanket") for (let k = -1; k <= 1; k++) el("line", { x1: -w / 2 + 5, x2: w / 2 - 5, y1: k * 6, y2: k * 6, stroke: L.edge, "stroke-width": 2 }, se.part);
    if (id === "mult") el("path", { d: "M0 -8l7 4v8l-7 4l-7 -4v-8z", fill: "none", stroke: L.edge, "stroke-width": 2 }, se.part);
    if (id === "port") { el("circle", { r: 7, fill: "#1a1816", stroke: L.edge, "stroke-width": 2 }, se.part); el("circle", { r: 2, fill: L.edge }, se.part); }
    if (id === "shield") el("path", { d: `M${-w / 2 + 5} -6h${w - 10}M${-w / 2 + 5} 0h${w - 10}M${-w / 2 + 5} 6h${w - 10}`, stroke: "#8a8276", "stroke-width": 3 }, se.part);
  }

  // ---- Ring editing ------------------------------------------------------------------------------------------------
  let pick = "blanket";               // the part a click places, or "remove"
  slotLayer.addEventListener("click", (e) => {
    const g = e.target.closest(".slot");
    if (!g) return;
    clickSlot(+g.dataset.slot);
  });
  slotLayer.addEventListener("keydown", (e) => {
    const g = e.target.closest(".slot");
    if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); clickSlot(+g.dataset.slot); }
  });
  function clickSlot(i) {
    const s = st(), f = s.fusion;
    if (!f.on) return;
    if (pick === "remove" || (f.ring[i] && f.ring[i] === pick)) {
      const was = f.ring[i];
      if (CMF.remove(s, i)) { UI.blip(); note(`Took out the ${PART_LOOK[was].label}. Its price came back.`); }
    }
    else if (f.ring[i]) { note("That slot is full. Pick Take out first, or click the same part to take it out."); }
    else if (CMF.place(s, i, pick, true)) UI.blip();
    else note(pick === "blanket" ? "Not enough Tritium or Helium for a Blanket yet." : "Not enough Tritium for that part yet.");
    lastPalette = "";
  }
  let noteTimer = 0;
  function note(t) { $("ringStats").dataset.note = t; noteTimer = performance.now() + 3000; }

  // Palette of parts.
  let lastPalette = "";
  function drawPalette() {
    const s = st(), f = s.fusion;
    const key = pick + "|" + f.ring.join() + "|" + Math.floor(f.tritium) + "|" + Math.floor(s.fallout) + "|" + CMF.emergencyCost(s) + "|" + (f.helium >= CMF.emergencyCost(s)) + CM.notation;
    if (key === lastPalette) return;
    lastPalette = key;
    let h = "";
    for (const p of CMF.PARTS) {
      const c = CMF.partCost(s, p.id), L = PART_LOOK[p.id];
      const he = p.id === "blanket" ? CMF.emergencyCost(s) : 0;    // tank dry: a Blanket can be paid in Helium
      const can = (f.tritium >= c.tri && s.fallout >= c.fall) || (he > 0 && f.helium >= he);
      h += `<button class="card part${pick === p.id ? " picked" : ""}${can ? " can" : ""}" data-part="${p.id}" style="--pc:${L.edge}">` +
        `<div class="card-top"><svg class="card-icon" viewBox="-25 -16 50 32">${partIcon(p.id)}</svg>` +
        `<div><div class="card-name">${p.name}</div><div class="card-lvl">${CMF.count(s, p.id)} in the ring</div></div></div>` +
        `<div class="card-desc">${p.desc}</div>` +
        `<div class="card-cost"><span class="cost t${f.tritium < c.tri ? " short" : ""}">${fmt(c.tri)} Tritium</span>` +
        (c.fall ? `<span class="cost f${s.fallout < c.fall ? " short" : ""}">${fmt(c.fall)} Fallout</span>` : "") +
        (he ? `<span class="or">or</span><span class="cost h${f.helium < he ? " short" : ""}">${fmt(he)} Helium</span>` : "") + `</div></button>`;
    }
    h += `<button class="card part remove${pick === "remove" ? " picked" : ""}" data-part="remove"><div class="card-top"><svg class="card-icon" viewBox="-25 -16 50 32"><path d="M-9 -9l18 18M9 -9l-18 18" stroke="#e08b78" stroke-width="4" stroke-linecap="round"/></svg>` +
      `<div><div class="card-name">Take out</div><div class="card-lvl">full refund</div></div></div><div class="card-desc">Click a filled slot to take its part out and get its price back.</div></button>`;
    $("palette").innerHTML = h;
  }
  function partIcon(id) {
    const L = PART_LOOK[id];
    const extra = {
      blanket: `<path d="M-15 -5h30M-15 1h30M-15 7h30" stroke="${L.edge}" stroke-width="2"/>`,
      mult: `<path d="M0 -8l7 4v8l-7 4l-7 -4v-8z" fill="none" stroke="${L.edge}" stroke-width="2"/>`,
      port: `<circle r="7" fill="#1a1816" stroke="${L.edge}" stroke-width="2"/>`,
      shield: `<path d="M-15 -5h30M-15 1h30M-15 7h30" stroke="#8a8276" stroke-width="3"/>`,
    }[id];
    return `<rect x="-20" y="-12" width="40" height="24" rx="3" fill="${L.fill}" stroke="${L.edge}" stroke-width="1.5"/>${extra}`;
  }
  $("palette").addEventListener("click", (e) => {
    const b = e.target.closest("[data-part]");
    if (!b) return;
    pick = b.dataset.part; lastPalette = "";
  });

  // ---- Plasma lines (Injectors / Heaters / Coils) -----------------------------------------------------------------
  const LINE_COLOURS = { n: "#8cc2bb", T: "#d9a441", tau: "#9f93c6" };
  function buildLines() {
    $("lineList").innerHTML = CMF.FBAL.lines.map(l =>
      `<div class="tier fline" id="fl-${l.id}" style="--tc:${LINE_COLOURS[l.id]}">` +
      `<div class="t-name"><svg class="t-icon" viewBox="0 0 40 40">${lineIcon(l.id)}</svg><div><b>${l.name}</b><small>${l.stat}</small></div></div>` +
      `<div class="t-own"><b id="fl-${l.id}-lv">0</b><small id="fl-${l.id}-cap"></small></div>` +
      `<div class="t-make"><b id="fl-${l.id}-val">x1</b> ${l.stat.toLowerCase()}<div class="t-pips" id="fl-${l.id}-pips">${"<i></i>".repeat(10)}</div></div>` +
      `<button class="btn t-buy" data-line="${l.id}"><span>Buy</span><small id="fl-${l.id}-cost"></small></button></div>`).join("") +
      `<div class="tier-foot"><button class="btn ghost" id="lineMax">Buy max (M)</button></div>`;
  }
  function lineIcon(id) {
    const c = LINE_COLOURS[id];
    if (id === "n") return `<circle cx="20" cy="20" r="16" fill="#1a1816" stroke="${c}" stroke-width="2"/><circle cx="14" cy="16" r="3" fill="${c}"/><circle cx="24" cy="14" r="3" fill="${c}"/><circle cx="20" cy="24" r="3" fill="${c}"/><circle cx="27" cy="25" r="3" fill="${c}"/>`;
    if (id === "T") return `<circle cx="20" cy="20" r="16" fill="#1a1816" stroke="${c}" stroke-width="2"/><path d="M12 26c4-10 4-4 8-12s4 6 8 0" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`;
    return `<circle cx="20" cy="20" r="16" fill="#1a1816" stroke="${c}" stroke-width="2"/><ellipse cx="20" cy="20" rx="11" ry="5" fill="none" stroke="${c}" stroke-width="2.5"/><ellipse cx="20" cy="20" rx="5" ry="11" fill="none" stroke="${c}" stroke-width="2.5"/>`;
  }
  buildLines();
  // Hold a Buy button to keep buying (same feel as the reactor's tiers).
  let hold = null;
  function startHold(id) {
    if (CMF.buyLine(st(), id)) UI.blip();
    let wait = 380;
    const go = () => { hold = setTimeout(() => { if (CMF.buyLine(st(), id)) UI.blip(); wait = Math.max(60, wait * 0.8); go(); }, wait); };
    go();
  }
  const stopHold = () => { clearTimeout(hold); hold = null; };
  $("lineList").addEventListener("pointerdown", (e) => { const b = e.target.closest("[data-line]"); if (b && !b.disabled) { e.preventDefault(); startHold(b.dataset.line); } });
  ["pointerup", "pointerleave", "pointercancel"].forEach(ev => $("lineList").addEventListener(ev, stopHold));
  $("lineList").addEventListener("keydown", (e) => { const b = e.target.closest("[data-line]"); if (b && e.key === "Enter") { e.preventDefault(); if (CMF.buyLine(st(), b.dataset.line)) UI.blip(); } });
  function buyMax() {
    const s = st();
    let n = 0;
    for (let guard = 0; guard < 2000; guard++) { const id = CMF.cheapestLine(s); if (!id || !CMF.buyLine(s, id)) break; n++; }
    // Cheapest-first can stop on a Coil that wants Steam; try the others too.
    for (const l of CMF.FBAL.lines) while (CMF.buyLine(s, l.id)) n++;
    if (n) UI.blip();
  }
  document.addEventListener("click", (e) => { if (e.target.closest("#lineMax")) buyMax(); });

  // ---- Quench -----------------------------------------------------------------------------------------------------
  let respec = false;
  $("respecBtn").addEventListener("click", () => { respec = !respec; $("respecBtn").textContent = "Respec at next Quench: " + (respec ? "on" : "off"); });
  $("quenchBtn").addEventListener("click", () => {
    const s = st();
    if (!CMF.canQuench(s)) return;
    UI.snapshotReset();                  // the run goes to Backups first, like a Meltdown
    const gain = CMF.quenchGain(s);
    if (!CMF.quench(s, respec)) return;
    if (respec) { respec = false; $("respecBtn").textContent = "Respec at next Quench: off"; }
    wash("quench"); banner(gain ? `Quench +${gain} Flux` : "Quench");
    lastResearch = ""; lastPalette = "";
  });
  function wash(kind) { const w = document.createElement("div"); w.className = "wash " + kind; document.body.appendChild(w); setTimeout(() => w.remove(), 1300); }
  function banner(text) { const b = document.createElement("div"); b.className = "banner"; b.textContent = text; document.body.appendChild(b); setTimeout(() => b.remove(), 2100); }

  // ---- Research ---------------------------------------------------------------------------------------------------
  let lastResearch = "";
  const BRANCH_NAMES = { active: "Active (hands on)", core: "Core", idle: "Idle (hands off)" };
  function drawResearch() {
    const s = st(), f = s.fusion;
    const key = Object.keys(f.research).join() + "|" + f.flux + "|" + Math.floor(Math.log10(1 + f.tritium) * 4) + "|" + s.fallout + "|" + f.q.q10;
    if (key === lastResearch) return;
    lastResearch = key;
    let h = "";
    for (const br of ["active", "core", "idle"]) {
      h += `<div class="rbranch rb-${br}"><h4>${BRANCH_NAMES[br]}</h4>`;
      for (const r of CMF.FRESEARCH.filter(x => x.branch === br)) {
        const owned = !!f.research[r.id], why = CMF.researchBlocked(s, r);
        const can = !why && f.flux >= r.flux && f.tritium >= (r.tri || 0) && s.fallout >= (r.fall || 0);
        h += `<button class="card rcard${owned ? " owned" : ""}${can ? " can" : ""}${why && !owned ? " blocked" : ""}" data-res="${r.id}"${owned ? " disabled" : ""}>` +
          (r.next ? `<span class="card-next">Area 3</span>` : r.tier ? `<span class="card-next tier-tag">Tier ${r.tier}</span>` : "") +
          `<div class="card-name">${r.name}</div><div class="card-desc">${r.desc}</div>` +
          (owned ? `<div class="card-lvl">Owned</div>` :
            `<div class="card-cost"><span class="cost x${f.flux < r.flux ? " short" : ""}">${r.flux} Flux</span>` +
            (r.tri ? `<span class="cost t${f.tritium < r.tri ? " short" : ""}">${fmt(r.tri)} Tritium</span>` : "") +
            (r.fall ? `<span class="cost f${s.fallout < r.fall ? " short" : ""}">${r.fall} Fallout</span>` : "") + `</div>` +
            (why ? `<div class="card-lvl why">${why[0].toUpperCase() + why.slice(1)}</div>` : "")) +
          `</button>`;
      }
      h += `</div>`;
    }
    $("researchList").innerHTML = h;
  }
  $("researchList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-res]");
    if (!b) return;
    const s = st();
    if (CMF.buyResearch(s, b.dataset.res)) {
      UI.blip(); lastResearch = ""; lastPalette = "";
      if (b.dataset.res === "forge") { wash("quench"); banner("Star Forge"); note(""); }
    }
  });

  // ---- Tabs inside the Fusion desk ---------------------------------------------------------------------------------
  $("ftabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-ftab]");
    if (!b) return;
    if (b.dataset.ftab === "log") {           // the Logbook (save, backups, cloud) lives on the reactor screen
      UI.switchArea("fission");
      document.querySelector('#tabs button[data-tab="log"]').click();
      return;
    }
    document.querySelectorAll("#ftabs button").forEach(x => x.classList.toggle("on", x === b));
    document.querySelectorAll(".fpane").forEach(p => p.classList.toggle("on", p.id === "fpane-" + b.dataset.ftab));
  });

  // ---- Trim (Space / T / the button) ------------------------------------------------------------------------------
  function doTrim() {
    const ev = CMF.trim(st());
    if (!ev) return;
    showEvent(ev);
  }
  $("trimBtn").addEventListener("click", doTrim);
  document.addEventListener("keydown", (e) => {
    if (UI.area !== "fusion") return;
    if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "Space" || e.key === "t") { e.preventDefault(); if (!e.repeat) doTrim(); }
    else if (e.key === "m") buyMax();
    else if (e.key === "1" || e.key === "2" || e.key === "3") { if (CMF.buyLine(st(), ["n", "T", "tau"][+e.key - 1])) UI.blip(); }
  });

  // Feedback for trims and misses: a word over the Trim button, a short tone, the plasma flinches on a miss.
  let lastEv = null;
  function showEvent(ev) {
    lastEv = ev;
    const words = { trim: ev.auto ? "Coils caught it" : `Trimmed, streak ${ev.streak}`, miss: "Missed: the wall took it", early: "Too early: streak -3", quench: "" };
    const t = words[ev.type];
    if (!t) return;
    const f = document.createElement("div");
    f.className = "floater fu " + (ev.type === "trim" ? "good" : "bad");
    f.textContent = t;
    $("trimBtn").parentElement.appendChild(f);
    setTimeout(() => f.remove(), 1100);
    if (ev.type === "trim" && !ev.auto) UI.tone && UI.tone(520 + Math.min(20, ev.streak) * 18, 0.09, 0.05, "triangle");
    if (ev.type === "miss") { svg.classList.remove("flinch"); void svg.getBBox(); svg.classList.add("flinch"); }
  }

  // ---- Drawing, every frame while the Fusion screen is up ----------------------------------------------------------
  const lerp = (a, b, t) => a + (b - a) * t;
  function mix(a, b, t) {
    const pa = a.match(/\w\w/g).map(h => parseInt(h, 16)), pb = b.match(/\w\w/g).map(h => parseInt(h, 16));
    return "#" + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }
  let spin = 0, lastFrame = performance.now(), slow = 0;
  function frame() {
    requestAnimationFrame(frame);
    const s = st(), f = s.fusion;
    if (!f) return;
    header(s, f);
    if (UI.area !== "fusion" || !f.on) return;
    const now = performance.now(), dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;

    // Events made inside tick (auto trims, misses).
    if (f.lastEvent && f.lastEvent !== lastEv) showEvent(f.lastEvent);

    // Slots
    if (f.ring.length !== slotCount) buildSlots(f.ring.length);
    f.ring.forEach((id, i) => { if (slotEls[i].id !== (id || null)) drawPart(slotEls[i], id || null); slotEls[i].g.classList.toggle("pickable", !id && pick !== "remove"); });

    // Plasma: streak makes it hotter (teal -> cream), wall wear dims it, starving makes it thin.
    const sm = f.streak / CMF.streakMax(s);
    const starving = f.tritium <= 0 && CMF.tbr(s) < 1;
    plasma.setAttribute("stroke", mix("8cc2bb", "e9e1cf", sm));
    plasma.setAttribute("stroke-width", starving ? 5 : lerp(12, 22, sm));
    plasmaGlow.setAttribute("stroke", mix("3e6663", "8a6a35", sm));
    plasmaGlow.setAttribute("opacity", (0.35 + 0.35 * f.wall).toFixed(2));
    spin = (spin + dt * (20 + 60 * sm)) % 28;
    plasmaFlow.setAttribute("stroke-dashoffset", -spin);
    const q = CMF.qValue(s);
    qText.textContent = q < 10 ? q.toFixed(2) : fmt(q);

    // Burst marker
    const e = f.elm;
    if (e.phase !== lastElmPhase) { if (e.phase === "warn") burstAngle = Math.random() * Math.PI * 2; lastElmPhase = e.phase; }
    if (e.phase === "calm") burst.setAttribute("opacity", 0);
    else {
      const bx = C + Math.cos(burstAngle) * 108, by = C + Math.sin(burstAngle) * 108;
      const grow = e.phase === "warn" ? e.t / CMF.FBAL.elmWarn : 1;
      burst.setAttribute("transform", `translate(${bx} ${by}) rotate(${burstAngle * 180 / Math.PI + 90}) scale(${(0.5 + 0.6 * grow).toFixed(2)})`);
      burst.setAttribute("opacity", e.phase === "warn" ? (0.35 + 0.5 * grow).toFixed(2) : 1);
      burstBlob.setAttribute("fill", e.phase === "open" ? "#e9e1cf" : "#d9a441");
      burstRing.setAttribute("opacity", e.phase === "open" ? 1 : 0);
    }
    // Trim track: calm fills 0-60%, the warning 60-82%, the open window 82-100%.
    const win = CMF.windowSecs(s);
    const pos = e.phase === "calm" ? 60 * Math.min(1, e.t / e.next) : e.phase === "warn" ? 60 + 22 * e.t / CMF.FBAL.elmWarn : 82 + 18 * Math.min(1, e.t / win);
    $("trimMark").style.left = pos.toFixed(1) + "%";
    $("trimBtn").classList.toggle("ready", e.phase === "open");
    $("trimBtn").classList.toggle("warn", e.phase === "warn");

    // Side numbers
    $("fuQ").textContent = q < 10 ? q.toFixed(2) : fmt(q);
    $("fuQNext").textContent = !f.q.q1 ? "Q 1 = breakeven: Helium x2" : !f.q.q5 ? "Q 5: Helium x3" : !f.q.q10 ? "Q 10: Helium x2, opens Star Forge" : "All milestones reached";
    $("fuStreak").textContent = f.streak;
    $("fuStreakMult").textContent = "Helium x" + CMF.streakMult(s).toFixed(2) + " · max " + CMF.streakMax(s);
    $("fuWall").textContent = Math.round(f.wall * 100) + "%";
    $("fuWall").className = f.wall < 0.6 ? "bad" : "";
    $("fuWallNote").textContent = f.wall < 1 ? "heals by itself" : "as good as new";
    const tb = CMF.tbr(s);
    $("fuTbr").textContent = tb.toFixed(2);
    $("fuTbr").className = tb < 1 ? "bad" : "";
    $("fuTbrNote").textContent = starving ? "Out of Tritium: buy a Blanket with Helium (Wall Ring)" : tb < 1 ? "burning more than it breeds" : "breeding more than it burns";

    if (++slow % 6 === 0) drawSlow(s, f, q);
  }

  // Panes: a few times a second is plenty.
  function drawSlow(s, f, q) {
    // Lines
    for (const l of CMF.FBAL.lines) {
      const lv = f.lv[l.id], c = CMF.lineCost(s, l.id), capped = CMF.lineCapped(s, l.id);
      $(`fl-${l.id}-lv`).textContent = lv;
      $(`fl-${l.id}-cap`).textContent = l.capped ? `of ${CMF.cap(s)} (Ports)` : "no cap";
      $(`fl-${l.id}-val`).textContent = "x" + fmt(CMF.lineValue(s, l.id));
      const pips = $(`fl-${l.id}-pips`).children;
      for (let i = 0; i < 10; i++) pips[i].classList.toggle("on", i < lv % 10);
      const b = document.querySelector(`[data-line="${l.id}"]`);
      b.disabled = !CMF.canLine(s, l.id);
      b.firstChild.textContent = capped ? "Needs a Port" : "Buy";
      b.querySelector("small").textContent = capped ? "add Ports in the ring" : fmt(c.he) + " Helium" + (c.steam ? " + " + fmt(c.steam) + " Steam" : "");
    }
    // Q meter
    $("qFill").style.width = Math.min(100, q * 10).toFixed(1) + "%";
    $("qMiles").innerHTML = [["q1", "Q 1", "Helium x2"], ["q5", "Q 5", "Helium x3"], ["q10", "Q 10", "x2 + Star Forge"]]
      .map(([k, a, b]) => `<span class="${f.q[k] ? "got" : ""}"><b>${a}</b> ${b}</span>`).join("");
    // Quench card
    const gain = CMF.quenchGain(s), can = CMF.canQuench(s);
    $("quenchNum").textContent = f.quenches + 1;
    const qual = Math.round(CMF.quality(s) * 100);
    if (!can) {
      $("quenchDesc").textContent = `Hold ${fmt(CMF.FBAL.quenchAt)} Helium at once to Quench for Flux. Best so far this time: ${fmt(f.peak)}.`;
      $("quenchFill").style.width = Math.min(100, f.peak / CMF.FBAL.quenchAt * 100).toFixed(1) + "%";
    } else {
      const next = CMF.nextFluxAt(s);
      $("quenchDesc").textContent = (gain ? `Pays ${gain} Flux now` : `Beat your best (${fmt(f.bestPeak)} Helium) for Flux`) +
        ` · more at ${fmt(next)} Helium · trim quality ${qual}% (up to x2 Flux). Resets Helium, lines and wall; keeps the ring, Tritium and research.`;
      $("quenchFill").style.width = Math.min(100, f.peak / next * 100).toFixed(1) + "%";
    }
    $("quenchBtn").disabled = !can;
    $("quenchBtn").textContent = gain ? `Quench +${gain} Flux` : "Quench";
    $("quenchCard").classList.toggle("ready", gain > 0);
    // Ring stats
    drawPalette();
    const nb = $("ringStats");
    const pending = noteTimer > performance.now() ? nb.dataset.note : "";
    nb.innerHTML = (pending ? `<p class="ring-note">${pending}</p>` : "") +
      `<div class="stat"><span>Bred</span><b>${fmt(CMF.breeding(s))}/s</b></div>` +
      `<div class="stat"><span>Burnt</span><b>${fmt(CMF.burning(s))}/s</b></div>` +
      `<div class="stat"><span>Line cap</span><b>${CMF.cap(s)} levels</b></div>` +
      `<div class="stat"><span>Slots</span><b>${f.ring.filter(Boolean).length} / ${f.ring.length}</b></div>`;
    drawResearch();
    // Little dots on tabs that have something to buy.
    const tabDot = (t, on) => document.querySelector(`#ftabs [data-ftab="${t}"]`).classList.toggle("has", on);
    tabDot("research", CMF.FRESEARCH.some(r => !CMF.researchBlocked(s, r) && f.flux >= r.flux && f.tritium >= (r.tri || 0) && s.fallout >= (r.fall || 0)));
    tabDot("ring", CMF.PARTS.some(p => { const c = CMF.partCost(s, p.id); return (f.tritium >= c.tri && s.fallout >= c.fall) || (p.id === "blanket" && CMF.emergencyCost(s) > 0 && f.helium >= CMF.emergencyCost(s)); }) && f.ring.some(x => !x));
  }

  // Header: the area switch and the Fusion numbers, on both screens.
  let lastHe = 0, lastTri = 0, rateT = 0, heRate = 0, triRate = 0, seenOpen = null;
  function header(s, f) {
    const on = !!f.on;
    if (seenOpen !== on) {
      seenOpen = on;
      $("areas").hidden = !on;
      document.body.classList.toggle("fu-on", on);
      // The moment Fusion opens: take the player there once.
      if (on && !f.seen) { f.seen = true; UI.switchArea("fusion"); wash("quench"); banner("Fusion"); }
    }
    if (!on) return;
    const now = performance.now();
    if (now - rateT > 1000) {      // rates from the real change over the last second (includes spending)
      heRate = CMF.heliumRate(s); triRate = CMF.breeding(s) - CMF.burning(s);
      rateT = now;
    }
    $("rHe").textContent = fmt(f.helium);
    $("rHeRate").textContent = fmt(heRate) + " /s";
    $("rTri").textContent = fmt(f.tritium);
    $("rTriRate").textContent = (triRate >= 0 ? "+" : "") + fmt(triRate) + " /s";
    $("rTriRate").className = triRate < 0 ? "bad" : "";
    $("rFlux").textContent = f.flux;
    // A dot on the Fusion switch when a burst is open and the player is on the reactor screen.
    document.querySelector('#areas [data-area="fusion"]').classList.toggle("has", UI.area !== "fusion" && f.elm.phase !== "calm");
  }

  // Start on the screen the player last used.
  try { if (JSON.parse(localStorage.getItem("critical-mass-options") || "{}").area === "fusion") UI.switchArea("fusion"); } catch (e) { /* default */ }
  requestAnimationFrame(frame);
})();

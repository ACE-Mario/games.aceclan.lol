// Map Pin: the daily "where is it?" game. Two runs a day, VALORANT and League, five rounds each.
// You're given a place (a VALORANT callout like "A Main" on Ascent, or a Summoner's Rift landmark like
// "Red side Gromp"), tap where you think it is on the minimap, and score up to 1000 points by how close you are.
// VALORANT maps and callouts (with their positions) come from valorant-api.com. Summoner's Rift is the
// current minimap from Riot's Data Dragon, with landmark positions worked out from in-game coordinates below.
//
// Besides the two daily runs there's a third tab, Practice: pick any map and drop pins on it for as long as
// you like. It remembers how close you get to every callout and asks the ones you miss more often, so it's
// a way to actually learn the maps. Practice never touches the daily saves, stats or leaderboards.
//
// Dec 29 deep pass: score rings + the answer's name on the reveal, "you pinned X" (the callout nearest your
// pin), the map zooms to frame a near miss, drag your pin to fine-tune it (with a magnifier on touch),
// keyboard controls, tap a results map to see it big with every callout labelled, per-map averages in
// Stats, and the Practice tab.
(async () => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX || { sound() {}, confetti() {}, soundButton() {} };
  const DD = "https://ddragon.leagueoflegends.com";
  const RIFT = "Summoner's Rift";
  const ROUNDS = 5;
  const TOUCH = matchMedia("(pointer: coarse)").matches;
  FX.soundButton?.();

  const D = await AceDaily.day(() => AceDay.today());
  const DAY = D.day;
  $("dayNo").textContent = "#" + DAY;
  AceDaily.banner(document.querySelector(".mappin"));
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const getJSON = async u => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); };
  const clamp01 = n => Math.max(0, Math.min(1, n));
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // ---- Summoner's Rift ------------------------------------------------------------------------
  // In-game coordinates (blue side is the bottom-left team). The minimap is drawn a little simpler than
  // the real map, so turrets are moved onto its lane lines.
  const toMap = (x, y) => [7.0e-5 * x - 0.02, 1.02 - 7.0e-5 * y];
  const lane = (side, which, [u, v]) => {
    if (which === "mid") { const d = (u + v - 1) / 2; return [u - d, v - d]; }
    if (which === "top") return side === "Blue" ? [0.084, v] : [u, 0.071];
    return side === "Blue" ? [u, 0.925] : [0.92, v];
  };
  // `day` decides which landmarks are in the pool (later additions start at a future puzzle number so
  // earlier days keep their rounds). Practice passes Infinity to get every landmark.
  function riftPlaces(day = DAY) {
    const out = [
      { name: "the Baron pit", at: toMap(5007, 10471) },
      { name: "the Dragon pit", at: toMap(9866, 4414) },
      { name: "the top-side Scuttle Crab", at: toMap(4400, 9600) },
      { name: "the bot-side Scuttle Crab", at: toMap(10500, 5170) },
      { name: "Blue side's fountain", at: [0.044, 0.953] },
      { name: "Red side's fountain", at: [0.953, 0.04] },
      { name: "Blue side's Nexus", at: toMap(1551, 1659) },
      { name: "Red side's Nexus", at: toMap(13204, 13230) },
    ];
    const camps = {
      Blue: { "Blue Sentinel (blue buff)": [3821, 8101], Gromp: [2288, 8448], "Murk Wolves": [3780, 6443], Raptors: [6943, 5422],
              "Red Brambleback (red buff)": [7765, 4020], Krugs: [8482, 2705] },
      Red: { "Blue Sentinel (blue buff)": [11032, 6990], Gromp: [12703, 6443], "Murk Wolves": [11008, 8387], Raptors: [7852, 9471],
             "Red Brambleback (red buff)": [7101, 10900], Krugs: [6317, 12146] },
    };
    const turrets = {
      Blue: { top: [[981, 10441], [1512, 6699], [1169, 4287]], mid: [[5846, 6396], [5048, 4812], [3651, 3696]], bot: [[10504, 1029], [6919, 1483], [4281, 1253]] },
      Red: { top: [[4318, 13875], [7943, 13411], [10481, 13650]], mid: [[8955, 8510], [9767, 10113], [11134, 11207]], bot: [[13866, 4505], [13327, 8226], [13624, 10572]] },
    };
    for (const side of ["Blue", "Red"]) {
      for (const [camp, xy] of Object.entries(camps[side])) out.push({ name: `${side} side's ${camp}`, at: toMap(...xy) });
      for (const [which, list] of Object.entries(turrets[side])) {
        ["outer", "inner", "inhibitor"].forEach((tier, i) =>
          out.push({ name: `${side} side's ${which} lane ${tier} turret`, at: lane(side, which, toMap(...list[i])) }));
      }
    }
    // From puzzle #41: the inhibitors and the Nexus turrets too (added later, so earlier days keep their rounds).
    if (day >= 41) {
      const inhibs = { Blue: { top: [1171, 3571], mid: [3203, 3208], bot: [3452, 1236] }, Red: { top: [11261, 13676], mid: [11598, 11667], bot: [13604, 11316] } };
      const nexusTurrets = { Blue: [[1748, 2270], [2177, 1807]], Red: [[12611, 13084], [13052, 12612]] };
      for (const side of ["Blue", "Red"]) {
        for (const [which, xy] of Object.entries(inhibs[side])) out.push({ name: `${side} side's ${which} lane inhibitor`, at: lane(side, which, toMap(...xy)) });
        nexusTurrets[side].forEach((xy, i) => out.push({ name: `${side} side's ${i ? "second" : "first"} Nexus turret`, at: toMap(...xy) }));
      }
    }
    return out;
  }
  // Short names for labels on the map ("Blue side's top lane outer turret" -> "Blue top outer turret").
  // Camps use their nickname: "Red side's Blue Sentinel (blue buff)" -> "Red blue buff".
  const shortName = n => {
    n = n.replace(/^the /, "").replace(/^(top|bot)-side /, "$1 ");
    const m = /^(Blue|Red) side's (.*)$/.exec(n);
    if (!m) return n;
    const rest = /\((.*)\)$/.exec(m[2])?.[1] || m[2].replace(/ lane/, "");
    return `${m[1]} ${rest}`;
  };

  // ---- VALORANT maps (loaded once, shared by the daily run, labels and Practice) -----------------
  let valMaps = null;
  const valorantMaps = () => (valMaps ||= getJSON("https://valorant-api.com/v1/maps").then(j => j.data
    .filter(m => m.tacticalDescription && m.displayIcon && m.callouts?.length >= 8 && m.xMultiplier)
    .sort((a, b) => a.displayName.localeCompare(b.displayName))).catch(e => { valMaps = null; throw e; }));
  // "A Main", "Mid Top", or "Spawn (Attacker Side)" for the ones not in a site.
  const calloutName = c => ["A", "B", "C", "Mid"].includes(c.superRegionName) ? `${c.superRegionName} ${c.regionName}` : `${c.regionName} (${c.superRegionName})`;
  // valorant-api's own formula: the world's y goes across the minimap, its x goes down.
  const calloutAt = (m, c) => [c.location.y * m.xMultiplier + m.xScalarToAdd, c.location.x * m.yMultiplier + m.yScalarToAdd];
  // A map's callouts, each name once (the API lists some twice).
  const valPlaces = m => {
    const seen = new Set();
    return m.callouts.filter(c => { const k = c.superRegionName + c.regionName; return !seen.has(k) && seen.add(k); })
      .map(c => ({ name: calloutName(c), at: calloutAt(m, c) }));
  };
  // A round for one place on one map, in the shape the board draws and the saves keep.
  const valRound = (m, p) => ({ place: p.name, map: m.displayName, img: m.displayIcon, at: p.at, unit: "m",
    // scale: map units back to metres (VALORANT's world is in centimetres).
    scale: [1 / Math.abs(m.xMultiplier) / 100, 1 / Math.abs(m.yMultiplier) / 100] });
  let riftImg = null;
  const riftImage = () => (riftImg ||= getJSON(`${DD}/api/versions.json`).then(v => `${DD}/cdn/${v[0]}/img/map/map11.png`).catch(e => { riftImg = null; throw e; }));
  const riftRound = p => ({ place: p.name, map: RIFT, img: null, at: p.at, scale: [1 / 7.0e-5, 1 / 7.0e-5], unit: "units" });

  // Every named place on a map, for labels and "you pinned X". Empty if the data can't be had right now.
  const atlasCache = {};
  async function atlas(mapName) {
    if (atlasCache[mapName]) return atlasCache[mapName];
    let list = [];
    if (mapName === RIFT) list = riftPlaces(Infinity);
    else {
      try { const m = (await valorantMaps()).find(x => x.displayName === mapName); if (m) list = valPlaces(m); } catch { /* offline: no labels */ }
    }
    return (atlasCache[mapName] = list);
  }
  const nearest = (list, at) => list.reduce((best, p) => !best || dist(p.at, at) < dist(best.at, at) ? p : best, null);

  // ---- Rounds for today ------------------------------------------------------------------------
  async function valorantRounds() {
    const maps = await valorantMaps();
    const r = AceDay.rng(DAY, 31);
    const order = AceDay.shuffle(maps, r);
    const rounds = [];
    for (let i = 0; i < ROUNDS; i++) {
      const m = order[i % order.length];
      const places = valPlaces(m);
      rounds.push(valRound(m, places[Math.floor(r() * places.length)]));
    }
    return rounds;
  }
  async function leagueRounds() {
    const img = await riftImage();
    const r = AceDay.rng(DAY, 32);
    return AceDay.shuffle(riftPlaces(), r).slice(0, ROUNDS).map(p => ({ ...riftRound(p), img }));
  }

  // Up to 1000 points: full marks within about 1% of the map, nothing past 35%.
  // (RIOT API works the leaderboard points out from the same numbers, so these must not change.)
  const FULL = 0.012, ZERO = 0.35;
  const points = d => d <= FULL ? 1000 : Math.round(1000 * Math.max(0, 1 - d / ZERO) ** 2);
  // The distance that scores `p` points (for the rings drawn round the real spot).
  const ringFor = p => ZERO * (1 - Math.sqrt(p / 1000));
  // How far off, in the game's own distances: metres on VALORANT maps, game units on Summoner's Rift.
  const away = (rd, a, b) => {
    if (!rd.scale) return "";
    const n = Math.hypot((a[0] - b[0]) * rd.scale[0], (a[1] - b[1]) * rd.scale[1]);
    if (n < (rd.unit === "m" ? 0.5 : 50)) return "spot on";
    return rd.unit === "m" ? `${n < 10 ? n.toFixed(1) : Math.round(n)} m` : `${Math.round(n / 10) * 10} units`;
  };
  const pinClass = pts => pts >= 900 ? "bull" : pts >= 500 ? "near" : pts ? "far" : "miss";

  // ---- Saves --------------------------------------------------------------------------------------
  const TRACKS = {
    valorant: { label: "VALORANT", load: valorantRounds },
    league: { label: "League", load: leagueRounds },
  };
  const saves = {};
  for (const k of Object.keys(TRACKS)) saves[k] = AceDay.store.get(`mappin-${k}-day-${DAY}`, { pins: [] });
  const persist = k => AceDay.store.set(`mappin-${k}-day-${DAY}`, saves[k]);
  let track = AceDay.store.get("mappin-track", "valorant");
  if (!TRACKS[track] && track !== "learn") track = "valorant";
  const rounds = {}, loading = {};
  if (AceDay.LOCAL) window.mappinAnswer = rounds;               // for testing on this PC
  let pin = null;                       // where you've tapped this round, before locking in

  const total = k => saves[k].pins.reduce((a, p) => a + p.points, 0);
  const done = k => saves[k].pins.length >= ROUNDS;           // every run has ROUNDS rounds, loaded or not

  function tabs() {
    $("tabs").innerHTML = Object.entries(TRACKS).map(([k, t]) =>
      `<button type="button" role="tab" data-k="${k}" aria-selected="${k === track}" class="${k === track ? "on" : ""}">${t.label}<small>${saves[k].pins.length ? `${total(k)} pts` : ""}${done(k) ? " ✓" : ""}</small></button>`).join("")
      + `<button type="button" role="tab" data-k="learn" aria-selected="${track === "learn"}" class="learn${track === "learn" ? " on" : ""}">Practice<small>any map, any time</small></button>`;
    $("tabs").querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
      if (b.dataset.k === track && track !== "learn") return;
      track = b.dataset.k;
      AceDay.store.set("mappin-track", track);
      pin = null;
      show();
    }));
  }

  // ---- The map: tap to pin, drag the pin, wheel / pinch / buttons / keys to zoom, drag to look around --
  // h = { tap(at), grab(at) -> true if a press there picks up the pin, drag(at, event, "start"|"move"|"end") }.
  // Spots are 0..1 across and down the map, whatever the zoom.
  function zoomable(map, h) {
    const inner = map.querySelector(".zoomer");
    let z = 1, x = 0, y = 0;                       // scale and offset (in map pixels)
    const pts = new Map();
    let moved = false, start = null, pinch = null, dragging = false, hold = 0;
    const clamp = () => {
      const w = map.clientWidth, hh = map.clientHeight;
      x = Math.min(0, Math.max(w - w * z, x));
      y = Math.min(0, Math.max(hh - hh * z, y));
    };
    const apply = () => {
      clamp();
      inner.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
      map.classList.toggle("zoomed", z > 1.01);
      map.style.setProperty("--z", z);
      const lvl = map.parentElement.querySelector(".zlvl");
      if (lvl) lvl.textContent = `${Math.round(z * 10) / 10}×`;
    };
    // A smooth move (for the buttons, keys and the reveal); hand gestures stay instant.
    const glide = () => { map.classList.add("glide"); clearTimeout(map._glide); map._glide = setTimeout(() => map.classList.remove("glide"), 520); };
    const zoomAt = (nz, cx, cy) => {
      nz = Math.max(1, Math.min(6, nz));
      x = cx - (cx - x) * nz / z;
      y = cy - (cy - y) * nz / z;
      z = nz;
      apply();
    };
    const local = e => { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const spot = e => { const r = inner.getBoundingClientRect(); return [clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)]; };
    const stopHold = () => { clearTimeout(hold); hold = 0; };
    map.addEventListener("wheel", e => { e.preventDefault(); const [cx, cy] = local(e); zoomAt(z * (e.deltaY < 0 ? 1.25 : 0.8), cx, cy); }, { passive: false });
    map.addEventListener("pointerdown", e => {
      try { map.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks */ }
      // Pressing on your pin picks it up, so it can be slid into place instead of tapped again.
      if (!pts.size && h.grab?.(spot(e))) { dragging = true; pts.set(e.pointerId, local(e)); h.drag(spot(e), e, "start"); return; }
      pts.set(e.pointerId, local(e));
      moved = false;
      start = { p: local(e), x, y };
      // On touch, holding a finger still drops the pin there and picks it up (with the magnifier).
      stopHold();
      if (e.pointerType === "touch" && pts.size === 1 && h.grab) {
        const ev = { clientX: e.clientX, clientY: e.clientY, pointerType: "touch" };
        hold = setTimeout(() => { hold = 0; if (!moved && pts.size === 1) { dragging = true; start = null; h.drag(spot(ev), ev, "start"); } }, 380);
      }
      if (pts.size === 2) {
        stopHold();
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], x, y };
      }
    });
    map.addEventListener("pointermove", e => {
      if (!pts.has(e.pointerId)) return;
      if (dragging) { h.drag(spot(e), e, "move"); return; }
      pts.set(e.pointerId, local(e));
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const nz = Math.max(1, Math.min(6, pinch.z * d / pinch.d));
        x = pinch.c[0] - (pinch.c[0] - pinch.x) * nz / pinch.z;
        y = pinch.c[1] - (pinch.c[1] - pinch.y) * nz / pinch.z;
        z = nz;
        moved = true;
        apply();
      } else if (start && z > 1.01) {
        const [px, py] = local(e);
        if (Math.hypot(px - start.p[0], py - start.p[1]) > 6) { moved = true; stopHold(); }
        if (moved) { x = start.x + px - start.p[0]; y = start.y + py - start.p[1]; apply(); }
      } else if (start) {
        const [px, py] = local(e);
        if (Math.hypot(px - start.p[0], py - start.p[1]) > 10) { moved = true; stopHold(); }
      }
    });
    const up = e => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      stopHold();
      if (dragging) { dragging = false; h.drag(spot(e), e, "end"); pts.clear(); start = null; return; }
      if (pts.size < 2) pinch = null;
      if (!pts.size && !moved && start) h.tap?.(spot(e));    // the zoomed, moved picture: this is the real spot
      if (!pts.size) start = null;
    };
    map.addEventListener("pointerup", up);
    map.addEventListener("pointercancel", e => {
      pts.delete(e.pointerId); pinch = null; start = null; stopHold();
      if (dragging) { dragging = false; h.drag(null, e, "end"); }
    });
    const centre = () => [map.clientWidth / 2, map.clientHeight / 2];
    return {
      in() { glide(); zoomAt(z * 1.5, ...centre()); }, out() { glide(); zoomAt(z / 1.5, ...centre()); },
      reset() { glide(); z = 1; x = 0; y = 0; apply(); },
      get z() { return z; },
      // Zoom so that every spot given is on screen with some room round it (only if that's a real zoom).
      fit(spots, max = 4) {
        const xs = spots.map(s => s[0]), ys = spots.map(s => s[1]);
        const pad = 0.07, size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + pad * 2;
        const nz = Math.max(1, Math.min(max, 1 / size));
        if (nz < 1.3) return this.reset();
        const w = map.clientWidth, hh = map.clientHeight;
        const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
        glide();
        z = nz; x = w / 2 - cx * w * z; y = hh / 2 - cy * hh * z;
        apply();
      },
      // Keep a spot on screen (when the keyboard walks the pin off the edge of a zoomed view).
      follow(at) {
        const w = map.clientWidth, hh = map.clientHeight, px = x + at[0] * w * z, py = y + at[1] * hh * z, m = 30;
        if (px < m || px > w - m || py < m || py > hh - m) { x = w / 2 - at[0] * w * z; y = hh / 2 - at[1] * hh * z; apply(); }
      },
    };
  }

  // ---- Drawing on the map -------------------------------------------------------------------------
  // The map's SVG is 1000 units across. Pins and labels sit in a .ps group that undoes the zoom, so they
  // stay the same size on screen; `u` is SVG units per screen pixel, so sizes are in real pixels.
  const unitsPerPx = el => 1000 / Math.max(120, el.clientWidth || 600);
  const pinSvg = (at, cls, r) => `<g class="${cls}" transform="translate(${at[0] * 1000} ${at[1] * 1000})"><g class="ps"><circle r="${r}" class="ring"/><circle r="${r * 0.45}" class="dot"/></g></g>`;
  const label = (at, text, cls, u, px = 13, dy = -18) => `<g class="lbl ${cls}" transform="translate(${at[0] * 1000} ${at[1] * 1000})"><g class="ps">
    <text y="${dy * u}" font-size="${px * u}" stroke-width="${3.2 * u}">${esc(text)}</text></g></g>`;
  // Where 1000, 700 and 300 points end, round the real spot: so a near miss shows how near it was.
  const rings = at => [1000, 700, 300].map(p => `<circle class="score-ring r${p}" cx="${at[0] * 1000}" cy="${at[1] * 1000}" r="${(p === 1000 ? FULL : ringFor(p)) * 1000}"/>`).join("");
  // Every place on the map, small, for studying (the answer's own label is drawn on its own).
  // Text shrinks a little on small maps (a phone), so a busy map like the Rift stays readable.
  const smallPx = u => Math.max(8, Math.min(10.5, 1000 / u / 52));
  const allLabels = (list, u, skip) => list.filter(p => p.name !== skip).map(p => `<g class="lbl all" transform="translate(${p.at[0] * 1000} ${p.at[1] * 1000})"><g class="ps">
    <circle r="${2.6 * u}"/><text y="${-6 * u}" font-size="${smallPx(u) * u}" stroke-width="${2.6 * u}">${esc(p.map === RIFT ? shortName(p.name) : p.name)}</text></g></g>`).join("");
  // The whole reveal: score rings, the line from your pin to the spot, both pins, and the answer's name.
  const revealSvg = (rd, mine, u, extra = "") => `${rings(rd.at)}${extra}
    <line x1="${mine[0] * 1000}" y1="${mine[1] * 1000}" x2="${rd.at[0] * 1000}" y2="${rd.at[1] * 1000}" class="gap" pathLength="100"/>
    ${pinSvg(mine, "mine", 10 * u)}${pinSvg(rd.at, "answer", 12 * u)}${label(rd.at, rd.map === RIFT ? shortName(rd.place) : rd.place, "answer-name", u)}`;
  const studyLabels = (list, rd, u) => allLabels(list.map(p => ({ ...p, map: rd.map })), u, rd.place);

  // A magnifier over the map while a finger slides the pin (the finger hides the spot otherwise).
  function loupe(wrap, map, img) {
    const el = document.createElement("div");
    el.className = "loupe";
    el.hidden = true;
    wrap.append(el);
    const K = 2.6, R = 62;                                  // magnification, and the lens radius in px
    return {
      show(at, e) {
        if (!at || e.pointerType !== "touch") { el.hidden = true; return; }
        const r = map.querySelector(".zoomer").getBoundingClientRect(), wr = wrap.getBoundingClientRect();
        const size = r.width * K;
        el.hidden = false;
        el.style.backgroundImage = `url("${img.src}")`;
        el.style.backgroundSize = `${size}px ${size}px`;
        el.style.backgroundPosition = `${R - at[0] * size}px ${R - at[1] * size}px`;
        // Above the finger, or below it near the top edge.
        const fx = r.left + at[0] * r.width - wr.left, fy = r.top + at[1] * r.height - wr.top;
        el.style.left = `${Math.max(R, Math.min(wr.width - R, fx))}px`;
        el.style.top = `${fy - 2 * R - 34 < -R ? fy + 2 * R + 30 : fy - R - 34}px`;
      },
      hide() { el.hidden = true; },
    };
  }

  // ---- One round on the board (the daily runs and Practice both use this) -------------------------
  // o = { rd, head (html above the question), next (button text after locking), spoilers (place names
  //       still to come today: never shown as labels or as "you pinned"), onLock(pin, pts, d) -> after,
  //       onNext() }
  function board(o) {
    const { rd } = o;
    $("play").innerHTML = `
      ${o.head}
      <h2 class="ask">Where's <span class="place"></span>${rd.map === RIFT ? "" : ` on <span class="mapname"></span>`}?</h2>
      <div class="mapwrap">
        <div class="map" id="map" tabindex="0" role="application" aria-label="Map. Arrow keys move your pin, Enter locks it in, plus and minus zoom."><div class="zoomer"><img alt="" draggable="false"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"></svg></div></div>
        <div class="zoom" role="group" aria-label="Zoom"><button type="button" data-z="in" aria-label="Zoom in">+</button><span class="zlvl">1×</span><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="reset" aria-label="Zoom out all the way">⤢</button></div>
      </div>
      <div class="actions"><button id="lock" class="btn primary" type="button" disabled>Lock in</button>
        <button id="labels" class="btn ghost" type="button" hidden aria-pressed="false">Show callouts</button>
        <span id="note" class="muted small" aria-live="polite">${TOUCH
        ? "Tap the map to drop your pin. Hold and slide to fine-tune it. Pinch or + to zoom." : "Click the map to drop your pin, drag it to fine-tune. Scroll or + to zoom. Arrow keys work too."}</span></div>`;
    $("play").querySelector(".place").textContent = rd.place;
    $("play").querySelector(".mapname")?.replaceChildren(rd.map);
    const map = $("map"), img = map.querySelector("img"), svg = map.querySelector("svg"), wrap = map.parentElement;
    img.src = rd.img;
    map.classList.toggle("rift", rd.map === RIFT);
    const lens = loupe(wrap, map, img);
    let locked = false, dragged = false;
    const u = () => unitsPerPx(map);
    const drawPin = () => {
      svg.innerHTML = pin ? pinSvg(pin, "mine" + (dragged ? " held" : ""), 10 * u()) : "";
      $("lock").disabled = !pin;
    };
    // Where a spot on the map (0..1 across and down) is on the page, for the ink rings and the points label.
    const onPage = at => { const r = svg.getBoundingClientRect(); return [r.left + at[0] * r.width, r.top + at[1] * r.height]; };
    const placed = first => {
      if (!first) return;
      $("note").textContent = TOUCH ? "Tap again or slide the pin to move it, then Lock in." : "Click again or drag the pin to move it, then Lock in (or press Enter).";
      // On a short screen the Lock in button can sit under the fold: bring it up, without moving the map away.
      const play = $("play"), fits = play.offsetHeight <= innerHeight - 80;
      if (play.querySelector(".actions").getBoundingClientRect().bottom > innerHeight)
        (fits ? play : play.querySelector(".actions")).scrollIntoView({ block: fits ? "start" : "nearest", behavior: "smooth" });
    };
    const zoom = zoomable(map, {
      tap(at) {
        if (locked) return;
        const first = !pin;
        pin = at;
        FX.sound("flick");
        drawPin();
        window.AceScene?.ripple(map, ...onPage(at));
        placed(first);
      },
      // Within about 22 px of the pin (on screen) picks it up.
      grab(at) {
        if (locked) return false;
        if (!pin) return false;
        const r = map.querySelector(".zoomer").getBoundingClientRect();
        return Math.hypot((at[0] - pin[0]) * r.width, (at[1] - pin[1]) * r.height) < 22;
      },
      drag(at, e, phase) {
        if (locked) return;
        if (phase === "end") { dragged = false; lens.hide(); drawPin(); if (at) FX.sound("flick"); return; }
        if (!at) return;
        const first = !pin;
        pin = at; dragged = true;
        drawPin();
        lens.show(at, e);
        if (phase === "start") placed(first);
      },
    });
    $("play").querySelector(".zoom").addEventListener("click", e => { const b = e.target.closest("[data-z]"); if (b) zoom[b.dataset.z](); });

    // Keyboard: arrows move the pin (a fresh one starts in the middle), Shift for big steps, + / − / 0 zoom.
    map.addEventListener("keydown", e => {
      const step = (e.shiftKey ? 0.03 : 0.006) / zoom.z;
      const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (mv && !locked) {
        e.preventDefault();
        const first = !pin;
        pin = pin ? [clamp01(pin[0] + mv[0]), clamp01(pin[1] + mv[1])] : [0.5, 0.5];
        drawPin();
        zoom.follow(pin);
        placed(first);
      } else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoom.in(); }
      else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoom.out(); }
      else if (e.key === "0") { e.preventDefault(); zoom.reset(); }
    });

    const lock = async () => {
      if (!pin || locked) return;
      locked = true;
      map.dataset.locked = "1";
      lens.hide();
      const mine = pin, d = dist(mine, rd.at), pts = points(d);
      o.onLock(mine, pts, d);
      const U = u();
      svg.innerHTML = revealSvg(rd, mine, U);
      // A near miss in a small room is hard to see on the whole map: zoom to frame both pins.
      if (d < 0.2) zoom.fit([mine, rd.at]); else zoom.reset();
      FX.sound(pts >= 700 ? "chime" : pts >= 300 ? "ding" : "buzz");
      window.AceHost?.say(pts === 1000 ? "bullseye" : pts >= 700 ? "great" : pts >= 300 ? "ok" : "miss");
      // The real spot answers with an ink ring, and the points float up off it (after the zoom settles).
      setTimeout(() => {
        if (!map.isConnected) return;
        const [ax, ay] = onPage(rd.at);
        window.AceScene?.ripple(map, ax, ay);
        const wr = wrap.getBoundingClientRect(), tag = document.createElement("span");
        tag.className = "mp-float " + pinClass(pts);
        tag.textContent = pts ? `+${pts}` : "0";
        tag.style.left = `${ax - wr.left}px`;
        tag.style.top = `${ay - wr.top}px`;
        wrap.append(tag);
        tag.addEventListener("animationend", () => tag.remove());
      }, d < 0.2 ? 480 : 0);
      const far = away(rd, mine, rd.at);
      const say = pts === 1000 ? `Bang on! +1000${far && far !== "spot on" ? ` (${far} off)` : ""}` : pts ? `+${pts}: ${far ? `${far} away` : `${Math.round(d * 100)}% of the map away`}` : `Too far away for points${far ? ` (${far} away)` : ""}.`;
      $("note").textContent = say;
      $("note").className = "small " + (pts >= 700 ? "good" : pts ? "" : "bad");
      if (pts >= 900) FX.confetti?.(40);
      $("lock").textContent = o.next;
      $("lock").disabled = false;
      $("lock").onclick = o.onNext;
      setTimeout(() => $("lock")?.focus({ preventScroll: true }), 50);     // (gone if the results are already up)

      // Which callout your pin actually landed in, so a miss still teaches you something.
      const list = await atlas(rd.map);
      if (!map.isConnected) return;
      const spoil = new Set(o.spoilers || []);
      const safe = list.filter(p => !spoil.has(p.name));
      const near = nearest(safe, mine);
      if (near && pts < 1000 && near.name !== rd.place && dist(near.at, mine) < 0.12) {
        const b = document.createElement("span");
        b.className = "pinned";
        b.textContent = `${/[.!)]$/.test(say) ? " " : ". "}You pinned ${rd.map === RIFT ? shortName(near.name) : near.name}.`;
        $("note").append(b);
      }
      // Study the whole map's callouts, unless one of them is still to come in today's run.
      if (safe.length === list.length && list.length) {
        const btn = $("labels");
        btn.hidden = false;
        btn.onclick = () => {
          const on = btn.getAttribute("aria-pressed") !== "true";
          btn.setAttribute("aria-pressed", on);
          btn.textContent = on ? "Hide callouts" : "Show callouts";
          svg.innerHTML = revealSvg(rd, mine, U, on ? studyLabels(list, rd, U) : "");
        };
      }
    };
    $("lock").onclick = lock;
    drawPin();
    return { lock };
  }

  // ---- The daily runs -------------------------------------------------------------------------------
  let justDone = false;                    // a run just finished this visit (the host gives a verdict)
  // A run keeps the rounds it started with: a game patch during the day (new callouts, a map in or out of
  // the pool) mustn't move the places under pins already dropped.
  const okRounds = r => Array.isArray(r) && r.length === ROUNDS && r.every(x => x && typeof x.place === "string" && typeof x.img === "string" && Array.isArray(x.at));

  async function show() {
    tabs();
    if (track === "learn") return learn();
    if (!rounds[track] && okRounds(saves[track].rounds)) rounds[track] = saves[track].rounds;
    if (!rounds[track]) {
      $("play").innerHTML = `<p class="muted">Loading the maps…</p>`;
      const want = track;
      let list;
      try { list = await (loading[want] ||= TRACKS[want].load().finally(() => { delete loading[want]; })); }
      catch { if (track === want) AceDaily.failed($("play"), `Couldn't load the ${TRACKS[want].label} maps. Check your connection and try again.`); return; }
      rounds[want] = list;
      saves[want].rounds = list;
      persist(want);
      if (track !== want) return;                                  // switched tabs while it loaded: that tab is drawn already
      tabs();
    }
    const list = rounds[track], save = saves[track];
    if (done(track)) return finish();
    const i = save.pins.length, rd = list[i];
    if (i === 0) window.AceHost?.say(`track-${track}`);       // host introduces the run (VALORANT or League)
    const here = track;
    board({
      rd,
      head: `<div class="round-head"><span class="muted">Round ${i + 1} of ${list.length}</span>
        <span class="dots">${list.map((_, k) => `<i class="${k < i ? pinClass(save.pins[k].points) : k === i ? "now" : ""}"></i>`).join("")}</span>
        <b id="total">${total(track)} pts</b></div>`,
      next: i + 1 >= list.length ? "See results" : "Next",
      spoilers: list.slice(i + 1).filter(x => x.map === rd.map).map(x => x.place),
      onLock(mine, pts) {
        save.pins.push({ at: mine, points: pts });
        persist(here);
        countUp($("total"), total(here) - pts, total(here));
        $("play").querySelectorAll(".round-head .dots i")[i].className = pinClass(pts) + " pop";
        tabs();
        if (save.pins.length >= list.length) { recordDay(); justDone = true; }
      },
      onNext() { pin = null; show().then(() => inView()); },
    });
  }

  // The round's panel lined up under the site bar, so the place, the map and Lock in are all on screen.
  function inView() {
    const r = $("play").getBoundingClientRect();
    if (r.top < 0 || r.top > innerHeight * 0.35) $("play").scrollIntoView({ block: "start", behavior: "smooth" });
  }

  // Points ticking up.
  function countUp(el, from, to, suffix = " pts") {
    if (!el) return;
    const t0 = performance.now(), dur = 600;
    const step = t => {
      const k = Math.min(1, (t - t0) / dur);
      el.textContent = `${Math.round(from + (to - from) * (1 - (1 - k) ** 3))}${suffix}`;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // Enter locks in / goes on (Space too, when the map has focus).
  document.addEventListener("keydown", e => {
    const onMap = e.target.closest?.("#map");
    if (!(e.key === "Enter" || (e.key === " " && onMap)) || (!onMap && e.target.closest("input, textarea, dialog, button, select"))) return;
    const b = $("lock");
    if (b && !b.disabled) { e.preventDefault(); b.click(); }
  });

  // Stats: one entry per day, made once both runs are done (or one, if only one has been played).
  const dayResult = (s = saves) => {
    const ks = Object.keys(TRACKS).filter(k => s[k].pins.length >= ROUNDS);
    const pts = ks.reduce((a, k) => a + s[k].pins.reduce((x, p) => x + p.points, 0), 0);
    const per = ks.length ? pts / (ks.length * ROUNDS) : 0;
    return { won: ks.length === 2, score: pts, bucket: per >= 900 ? "900" : per >= 700 ? "700" : per >= 500 ? "500" : per >= 300 ? "300" : "0",
             label: `${pts.toLocaleString()} pts${ks.length < 2 ? ` (${TRACKS[ks[0]]?.label || "no"} run only)` : ""}`, runs: ks.length };
  };
  function recordDay() {
    const r = dayResult();
    if (!r.runs) return;
    const h = AceDaily.history("mappin");
    if (h[DAY] && !h[DAY].practice && h[DAY].runs >= r.runs) return;
    if (h[DAY] && !h[DAY].practice) { delete h[DAY]; try { localStorage.setItem("daily-hist-mappin", JSON.stringify(h)); } catch { /* fine */ } }
    AceDaily.record("mappin", DAY, r);
  }
  // Every daily save in this browser: { [day]: { valorant, league } } (today's live ones included).
  function allDailySaves() {
    const seen = {};
    for (let n = 0; n < localStorage.length; n++) {
      const m = /^mappin-(valorant|league)-day-(\d+)$/.exec(localStorage.key(n) || "");
      if (m) (seen[m[2]] ||= {})[m[1]] = AceDay.store.get(m[0], { pins: [] });
    }
    return seen;
  }
  // Days played before stats existed.
  {
    const seen = allDailySaves();
    const h = AceDaily.history("mappin");
    for (const [d, s] of Object.entries(seen)) {
      if (+d === DAY || h[d]) continue;
      const r = dayResult({ valorant: s.valorant || { pins: [] }, league: s.league || { pins: [] } });
      if (r.runs) AceDaily.record("mappin", +d, r);
    }
  }
  // Your average pin on each map, from every daily round kept in this browser (saves since Dec 9 keep
  // their rounds, so they know the map), best first. Practice is counted on its own.
  function mapAverages() {
    const by = {};
    for (const s of Object.values(allDailySaves())) for (const k of Object.keys(TRACKS)) {
      const run = s[k];
      if (!run || !Array.isArray(run.rounds)) continue;
      run.pins.forEach((p, i) => { const m = run.rounds[i]?.map; if (m) { (by[m] ||= { n: 0, sum: 0 }); by[m].n++; by[m].sum += p.points; } });
    }
    return Object.entries(by).map(([map, v]) => ({ map, n: v.n, avg: Math.round(v.sum / v.n) })).sort((a, b) => b.avg - a.avg);
  }
  const STATS = {
    game: "mappin", title: "Map Pin", scoreLabel: "points a day", bucketTitle: "Average pin", winWord: "both runs", loseWord: "one run", winLabel: "both runs",
    buckets: [{ key: "900", label: "900+ 🎯" }, { key: "700", label: "700 to 899" }, { key: "500", label: "500 to 699" }, { key: "300", label: "300 to 499" }, { key: "0", label: "under 300" }],
    extra: "A streak is days in a row with both runs played.",
    more() {
      const list = mapAverages();
      if (!list.length) return "";
      return `<h3>Your maps (average pin)</h3><div class="dk-bars">${list.map(m => `<div class="dk-bar"><span title="${esc(m.map)}">${esc(m.map)}</span>
        <i style="--w:${Math.max(6, m.avg / 10)}%">${m.avg} <small>· ${m.n} pin${m.n === 1 ? "" : "s"}</small></i></div>`).join("")}</div>
        <p class="muted small">Worst map at the bottom: try it in Practice.</p>`;
    },
  };
  AceDaily.tools(document.querySelector(".top h1"), STATS);

  const pinMark = pts => pts >= 900 ? "🎯" : pts >= 500 ? "🟢" : pts ? "🟡" : "⚫";
  function shareText() {
    const line = k => saves[k].pins.length ? `${TRACKS[k].label} ${total(k)}/${ROUNDS * 1000} ${saves[k].pins.map(p => pinMark(p.points)).join("")}` : null;
    return [`ACE Map Pin #${DAY}${D.practice ? " (practice)" : ""}`, ...Object.keys(TRACKS).map(line).filter(Boolean), "https://games.aceclan.lol/daily/mappin/"].join("\n");
  }

  // One finished round, big: zoom in and look around, with every callout on the map labelled.
  async function bigView(rd, mine, pts) {
    const dlg = AceDaily.dialog(rd.place, `
      <p class="muted small">${rd.map === RIFT ? "" : esc(rd.map) + " · "}${pts} points · ${esc(away(rd, mine, rd.at) || "")}${away(rd, mine, rd.at) === "spot on" ? "" : " away"}</p>
      <div class="mapwrap big"><div class="map${rd.map === RIFT ? " rift" : ""}"><div class="zoomer"><img alt="" draggable="false" src="${esc(rd.img)}"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"></svg></div></div>
        <div class="zoom" role="group" aria-label="Zoom"><button type="button" data-z="in" aria-label="Zoom in">+</button><span class="zlvl">1×</span><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="reset" aria-label="Zoom out all the way">⤢</button></div></div>
      <p class="muted small">Every callout on the map is labelled. Scroll or pinch to zoom in.</p>`);
    dlg.classList.add("mp-big");
    const map = dlg.querySelector(".map"), svg = map.querySelector("svg");
    const zoom = zoomable(map, {});
    dlg.querySelector(".zoom").addEventListener("click", e => { const b = e.target.closest("[data-z]"); if (b) zoom[b.dataset.z](); });
    const draw = async () => { const U = unitsPerPx(map); svg.innerHTML = revealSvg(rd, mine, U, studyLabels(await atlas(rd.map), rd, U)); };
    svg.innerHTML = revealSvg(rd, mine, unitsPerPx(map));
    requestAnimationFrame(draw);                      // the dialog has its real size by the next frame
  }

  function finish() {
    const list = rounds[track], save = saves[track], other = Object.keys(TRACKS).find(k => k !== track);
    recordDay();
    $("play").innerHTML = `
      <div class="end">
        <h2><span id="endTotal">0</span> <small>/ ${list.length * 1000}</small></h2>
        <p class="muted grade">${grade(total(track) / list.length)}</p>
        <div class="recap">${list.map((rd, i) => `
          <figure class="${pinClass(save.pins[i].points)}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(rd.place)}: ${save.pins[i].points} points. Open big">
            <div class="mini${rd.map === RIFT ? " rift" : ""}"><img src="${esc(rd.img)}" alt="" loading="lazy">
              <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
                <line x1="${save.pins[i].at[0] * 1000}" y1="${save.pins[i].at[1] * 1000}" x2="${rd.at[0] * 1000}" y2="${rd.at[1] * 1000}" class="gap"/>
                ${pinSvg(save.pins[i].at, "mine", 34)}${pinSvg(rd.at, "answer", 40)}</svg></div>
            <figcaption><span>${esc(rd.place)}</span><small>${rd.map === RIFT ? "" : esc(rd.map) + " · "}${esc(away(rd, save.pins[i].at, rd.at) || "")}</small><b>${save.pins[i].points}</b></figcaption>
          </figure>`).join("")}</div>
        <p class="muted small recap-tip">Tap a map to see it big, with every callout named.</p>
        <div class="row">
          ${done(other) ? "" : `<button id="other" class="btn primary" type="button">Play ${TRACKS[other].label} →</button>`}
          <button id="share" class="btn${done(other) ? " primary" : ""}" type="button">Copy result</button>
          <button id="statsBtn" class="btn" type="button">📊 Your stats</button>
          <button id="practiceBtn" class="btn" type="button">🧭 Practice</button>
        </div>
        <p id="shareNote" class="muted small" aria-live="polite"></p>
        <div id="board"></div>
        <p class="muted small">New maps in <b id="nextIn"></b>.</p>
        <div id="more"></div>
      </div>`;
    countUp($("endTotal"), 0, total(track), "");
    // Stamp a one-word verdict on the run (the five little maps already rise in on their own).
    const per = total(track) / list.length, endEl = $("play").querySelector(".end");
    if (justDone) { justDone = false; window.AceHost?.say(per >= 700 ? "final-great" : per >= 400 ? "final-ok" : "final-bad"); }
    window.AceScene?.stamp(endEl, per >= 850 ? "Sharp" : per >= 600 ? "Solid" : per >= 350 ? "Close-ish" : "Lost", per >= 850 ? "gold" : per >= 350 ? "good" : "bad");
    setTimeout(() => { const t = $("endTotal"); if (t) t.textContent = total(track); }, 700);
    AceDaily.strip($("more"), "mappin");
    AceDaily.countdown($("nextIn"));
    $("statsBtn").onclick = () => AceDaily.showStats(STATS);
    $("practiceBtn").onclick = () => { track = "learn"; AceDay.store.set("mappin-track", track); show().then(() => inView()); };
    // Each little map opens big.
    $("play").querySelectorAll(".recap figure").forEach(f => {
      const open = () => { const i = +f.dataset.i; bigView(list[i], save.pins[i].at, save.pins[i].points); };
      f.addEventListener("click", open);
      f.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
    // Clan leaderboard: VALORANT and League each have their own. Practice runs stay off it.
    if (D.practice) $("board").innerHTML = `<p class="muted small">Practice run: past puzzles don't go on the leaderboard.</p>`;
    else window.AceBoard?.mount($("board"), {
      game: `mappin-${track}`, day: DAY, title: `${TRACKS[track].label} leaderboard`,
      run: { pins: save.pins.map(p => p.points) },
      today: [{ head: "Pins", cls: "dots", cell: r => r.detail.pins.map(pinMark).join("") }, { head: "Points", cls: "p", cell: r => r.points }],
      how: `All time adds up your ${TRACKS[track].label} points from every day.`,
    });
    $("other")?.addEventListener("click", () => { track = other; AceDay.store.set("mappin-track", track); show().then(() => inView()); });
    $("share").addEventListener("click", () => AceDaily.copy(shareText(), $("shareNote")));
  }
  const grade = per => per >= 900 ? "Pinpoint. You know these maps inside out." : per >= 700 ? "Sharp. Most pins right on the money."
    : per >= 500 ? "Solid. You'd find your way around." : per >= 300 ? "Getting there. A few wrong turns." : "Lost in the jungle. Tomorrow's another day.";

  // ---- Practice: learn a map ----------------------------------------------------------------------
  // memory = { [map]: { [place]: { n, sum, last } } }, your pins on every place you've been asked.
  // A place you're bad at (or haven't seen) comes up more, one you nail comes up less: a simple spaced
  // repetition, so ten minutes on Lotus actually teaches you Lotus.
  const LEARN_KEY = "mappin-learn";
  const memory = AceDay.store.get(LEARN_KEY, {});
  const saveMemory = () => AceDay.store.set(LEARN_KEY, memory);
  let learnMap = AceDay.store.get("mappin-learn-map", null);
  let learnRecent = [];                 // the last few places asked, so the same one doesn't come straight back
  let learnSession = { n: 0, sum: 0 };

  const placeStats = (map, name) => memory[map]?.[name];
  const mapSummary = (map, places) => {
    const m = memory[map] || {};
    const seen = places.filter(p => m[p.name]);
    const n = seen.reduce((a, p) => a + m[p.name].n, 0), sum = seen.reduce((a, p) => a + m[p.name].sum, 0);
    // "Known" = averaging 700+ over at least two tries.
    const known = seen.filter(p => m[p.name].n >= 2 && m[p.name].sum / m[p.name].n >= 700).length;
    return { pins: n, avg: n ? Math.round(sum / n) : null, known, total: places.length };
  };
  function pickPlace(map, places) {
    const w = places.map(p => {
      if (learnRecent.includes(p.name)) return 0;
      const s = placeStats(map, p.name);
      if (!s) return 3;                                         // never asked: high
      const avg = s.sum / s.n;
      return 0.4 + 3 * (1 - avg / 1000) ** 1.5 + (s.n < 2 ? 1 : 0);
    });
    let t = w.reduce((a, b) => a + b, 0) * Math.random();
    for (let i = 0; i < places.length; i++) { t -= w[i]; if (t <= 0) return places[i]; }
    return places[0];
  }

  // Every map you can practise: the VALORANT pool plus the Rift. Whatever can't load is left out.
  async function learnMaps() {
    const out = [];
    try { for (const m of await valorantMaps()) out.push({ name: m.displayName, img: m.displayIcon, game: "VALORANT", places: valPlaces(m), round: p => valRound(m, p) }); }
    catch { /* VALORANT data offline */ }
    try { const img = await riftImage(); out.push({ name: RIFT, img, game: "League", places: riftPlaces(Infinity), round: p => ({ ...riftRound(p), img }) }); }
    catch { /* Data Dragon offline */ }
    return out;
  }

  async function learn() {
    $("play").innerHTML = `<p class="muted">Loading the maps…</p>`;
    const maps = await learnMaps();
    if (track !== "learn") return;
    if (!maps.length) return AceDaily.failed($("play"), "Couldn't load any maps. Check your connection and try again.");
    const m = maps.find(x => x.name === learnMap);
    if (!m) return learnPicker(maps);
    learnRound(m, maps);
  }

  // Choose a map: each card shows how well you know it (practice) and your daily average there.
  function learnPicker(maps) {
    const daily = Object.fromEntries(mapAverages().map(a => [a.map, a]));
    $("play").innerHTML = `
      <div class="learn-head"><h2>Practice a map</h2>
        <p class="muted">Pick a map and drop pins for as long as you like. The callouts you miss come up more until you know them. Practice never counts for the daily, your streak or the leaderboard.</p></div>
      <div class="learn-maps">${maps.map(x => {
        const s = mapSummary(x.name, x.places), dl = daily[x.name];
        return `<button type="button" class="learn-map${x.name === RIFT ? " rift" : ""}" data-m="${esc(x.name)}">
          <span class="thumb"><img src="${esc(x.img)}" alt="" loading="lazy"></span>
          <b>${esc(x.name)}</b>
          <small>${s.pins ? `${s.known}/${s.total} known · avg ${s.avg}` : `${s.total} callouts · not practised`}</small>
          ${dl ? `<small class="daily">Daily avg ${dl.avg}</small>` : ""}
          <i class="bar" style="--w:${Math.round(100 * s.known / Math.max(1, s.total))}%"></i>
        </button>`;
      }).join("")}</div>`;
    $("play").querySelectorAll(".learn-map").forEach(b => b.addEventListener("click", () => {
      learnMap = b.dataset.m;
      AceDay.store.set("mappin-learn-map", learnMap);
      learnRecent = []; learnSession = { n: 0, sum: 0 };
      learn().then(() => inView());
    }));
  }

  function learnRound(m, maps) {
    const p = pickPlace(m.name, m.places), rd = m.round(p);
    learnRecent = [p.name, ...learnRecent].slice(0, Math.min(4, m.places.length - 1));
    const s = mapSummary(m.name, m.places);
    const ps = placeStats(m.name, p.name);
    board({
      rd,
      head: `<div class="round-head learn-bar">
        <button type="button" class="btn ghost small" id="learnMaps">← Maps</button>
        <span class="muted">${esc(m.name)} · <span id="known">${s.known}/${s.total}</span> known</span>
        <button type="button" class="btn ghost small" id="learnStudy">Study map</button>
        <b id="total">${learnSession.n ? `${Math.round(learnSession.sum / learnSession.n)} avg` : "Practice"}</b></div>
        <p class="muted small learn-hint">${ps ? `You've had this one ${ps.n} time${ps.n === 1 ? "" : "s"}, averaging ${Math.round(ps.sum / ps.n)}.` : "A new one for you."}</p>`,
      next: "Next",
      onLock(mine, pts) {
        const mm = memory[m.name] ||= {};
        const e = mm[p.name] ||= { n: 0, sum: 0 };
        // Keep the last few tries mattering most: an old miss fades once you've learned the spot.
        if (e.n >= 5) { e.sum = e.sum / e.n * 4; e.n = 4; }
        e.n++; e.sum += pts; e.last = Date.now();
        saveMemory();
        learnSession.n++; learnSession.sum += pts;
        const s2 = mapSummary(m.name, m.places);
        $("known").textContent = `${s2.known}/${s2.total}`;
        $("total").textContent = `${Math.round(learnSession.sum / learnSession.n)} avg`;
      },
      onNext() { pin = null; learnRound(m, maps); inView(); },
    });
    $("learnMaps").onclick = () => { learnMap = null; AceDay.store.set("mappin-learn-map", null); pin = null; learnPicker(maps); };
    $("learnStudy").onclick = () => studyMap(m);
  }

  // The whole map with every callout named, coloured by how well you know each one.
  function studyMap(m) {
    const dlg = AceDaily.dialog(m.name, `
      <div class="mapwrap big"><div class="map${m.name === RIFT ? " rift" : ""}"><div class="zoomer"><img alt="" draggable="false" src="${esc(m.img)}"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"></svg></div></div>
        <div class="zoom" role="group" aria-label="Zoom"><button type="button" data-z="in" aria-label="Zoom in">+</button><span class="zlvl">1×</span><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="reset" aria-label="Zoom out all the way">⤢</button></div></div>
      <p class="dk-key muted small"><i class="k-good"></i>known <i class="k-mid"></i>getting there <i class="k-bad"></i>keep missing <i class="k-new"></i>not asked yet</p>
      <div class="weak"></div>`);
    dlg.classList.add("mp-big");
    const map = dlg.querySelector(".map"), svg = map.querySelector("svg");
    const zoom = zoomable(map, {});
    dlg.querySelector(".zoom").addEventListener("click", e => { const b = e.target.closest("[data-z]"); if (b) zoom[b.dataset.z](); });
    const tone = p => { const s = placeStats(m.name, p.name); if (!s) return "k-new"; const a = s.sum / s.n; return a >= 700 ? "k-good" : a >= 350 ? "k-mid" : "k-bad"; };
    requestAnimationFrame(() => {
      const U = unitsPerPx(map);
      svg.innerHTML = m.places.map(p => `<g class="lbl all ${tone(p)}" transform="translate(${p.at[0] * 1000} ${p.at[1] * 1000})"><g class="ps">
        <circle r="${3.4 * U}"/><text y="${-7 * U}" font-size="${smallPx(U) * U}" stroke-width="${2.6 * U}">${esc(m.name === RIFT ? shortName(p.name) : p.name)}</text></g></g>`).join("");
    });
    // Your five worst, to go and look at.
    const worst = m.places.map(p => ({ p, s: placeStats(m.name, p.name) })).filter(x => x.s).sort((a, b) => a.s.sum / a.s.n - b.s.sum / b.s.n).slice(0, 5)
      .filter(x => x.s.sum / x.s.n < 700);
    dlg.querySelector(".weak").innerHTML = worst.length ? `<h3>Your weak spots</h3><ol class="weak-list">${worst.map(x =>
      `<li><span>${esc(m.name === RIFT ? shortName(x.p.name) : x.p.name)}</span><b>${Math.round(x.s.sum / x.s.n)}</b></li>`).join("")}</ol>` : "";
  }

  show().then(() => { if (track !== "learn" && saves[track].pins.length && !done(track)) $("play").scrollIntoView({ block: "start" }); });   // back halfway through: start at the map
})();

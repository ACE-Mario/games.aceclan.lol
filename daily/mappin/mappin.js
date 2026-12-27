// Map Pin: the daily "where is it?" game. Two runs a day, VALORANT and League, five rounds each.
// You're given a place (a VALORANT callout like "A Main" on Ascent, or a Summoner's Rift landmark like
// "Red side Gromp"), tap where you think it is on the minimap, and score up to 1000 points by how close you are.
// VALORANT maps and callouts (with their positions) come from valorant-api.com. Summoner's Rift is the
// current minimap from Riot's Data Dragon, with landmark positions worked out from in-game coordinates below.
(async () => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX || { sound() {}, confetti() {}, soundButton() {} };
  const DD = "https://ddragon.leagueoflegends.com";
  const ROUNDS = 5;
  const TOUCH = matchMedia("(pointer: coarse)").matches;
  FX.soundButton?.();

  const D = await AceDaily.day(() => AceDay.today());
  const DAY = D.day;
  $("dayNo").textContent = "#" + DAY;
  AceDaily.banner(document.querySelector(".mappin"));
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const getJSON = async u => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); };

  // ---- Summoner's Rift ------------------------------------------------------------------------
  // In-game coordinates (blue side is the bottom-left team). The minimap is drawn a little simpler than
  // the real map, so turrets are moved onto its lane lines.
  const toMap = (x, y) => [7.0e-5 * x - 0.02, 1.02 - 7.0e-5 * y];
  const lane = (side, which, [u, v]) => {
    if (which === "mid") { const d = (u + v - 1) / 2; return [u - d, v - d]; }
    if (which === "top") return side === "Blue" ? [0.084, v] : [u, 0.071];
    return side === "Blue" ? [u, 0.925] : [0.92, v];
  };
  function riftPlaces() {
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
    if (DAY >= 41) {
      const inhibs = { Blue: { top: [1171, 3571], mid: [3203, 3208], bot: [3452, 1236] }, Red: { top: [11261, 13676], mid: [11598, 11667], bot: [13604, 11316] } };
      const nexusTurrets = { Blue: [[1748, 2270], [2177, 1807]], Red: [[12611, 13084], [13052, 12612]] };
      for (const side of ["Blue", "Red"]) {
        for (const [which, xy] of Object.entries(inhibs[side])) out.push({ name: `${side} side's ${which} lane inhibitor`, at: lane(side, which, toMap(...xy)) });
        nexusTurrets[side].forEach((xy, i) => out.push({ name: `${side} side's ${i ? "second" : "first"} Nexus turret`, at: toMap(...xy) }));
      }
    }
    return out;
  }

  // ---- Rounds for today ------------------------------------------------------------------------
  async function valorantRounds() {
    const maps = (await getJSON("https://valorant-api.com/v1/maps")).data
      .filter(m => m.tacticalDescription && m.displayIcon && m.callouts?.length >= 8 && m.xMultiplier)
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
    const r = AceDay.rng(DAY, 31);
    const order = AceDay.shuffle(maps, r);
    const rounds = [];
    for (let i = 0; i < ROUNDS; i++) {
      const m = order[i % order.length];
      const seen = new Set();
      const callouts = m.callouts.filter(c => { const k = c.superRegionName + c.regionName; return !seen.has(k) && seen.add(k); });
      const c = callouts[Math.floor(r() * callouts.length)];
      const where = ["A", "B", "C", "Mid"].includes(c.superRegionName) ? `${c.superRegionName} ${c.regionName}` : `${c.regionName} (${c.superRegionName})`;
      // scale: map units back to metres (VALORANT's world is in centimetres).
      rounds.push({ place: where, map: m.displayName, img: m.displayIcon, scale: [1 / Math.abs(m.xMultiplier) / 100, 1 / Math.abs(m.yMultiplier) / 100], unit: "m",
                    at: [c.location.y * m.xMultiplier + m.xScalarToAdd, c.location.x * m.yMultiplier + m.yScalarToAdd] });
    }
    return rounds;
  }
  async function leagueRounds() {
    const ver = (await getJSON(`${DD}/api/versions.json`))[0];
    const r = AceDay.rng(DAY, 32);
    return AceDay.shuffle(riftPlaces(), r).slice(0, ROUNDS)
      .map(p => ({ place: p.name, map: "Summoner's Rift", img: `${DD}/cdn/${ver}/img/map/map11.png`, at: p.at, scale: [1 / 7.0e-5, 1 / 7.0e-5], unit: "units" }));
  }

  // Up to 1000 points: full marks within about 1% of the map, nothing past 35%.
  const points = d => d <= 0.012 ? 1000 : Math.round(1000 * Math.max(0, 1 - d / 0.35) ** 2);
  // How far off, in the game's own distances: metres on VALORANT maps, game units on Summoner's Rift.
  const away = (rd, a, b) => {
    if (!rd.scale) return "";
    const n = Math.hypot((a[0] - b[0]) * rd.scale[0], (a[1] - b[1]) * rd.scale[1]);
    if (n < (rd.unit === "m" ? 0.5 : 50)) return "spot on";
    return rd.unit === "m" ? `${n < 10 ? n.toFixed(1) : Math.round(n)} m` : `${Math.round(n / 10) * 10} units`;
  };

  // ---- Playing ------------------------------------------------------------------------------------
  const TRACKS = {
    valorant: { label: "VALORANT", load: valorantRounds },
    league: { label: "League", load: leagueRounds },
  };
  const saves = {};
  for (const k of Object.keys(TRACKS)) saves[k] = AceDay.store.get(`mappin-${k}-day-${DAY}`, { pins: [] });
  const persist = k => AceDay.store.set(`mappin-${k}-day-${DAY}`, saves[k]);
  let track = AceDay.store.get("mappin-track", "valorant");
  if (!TRACKS[track]) track = "valorant";
  const rounds = {}, loading = {};
  if (AceDay.LOCAL) window.mappinAnswer = rounds;               // for testing on this PC
  let pin = null;                       // where you've tapped this round, before locking in

  const total = k => saves[k].pins.reduce((a, p) => a + p.points, 0);
  const done = k => saves[k].pins.length >= ROUNDS;           // every run has ROUNDS rounds, loaded or not

  function tabs() {
    $("tabs").innerHTML = Object.entries(TRACKS).map(([k, t]) =>
      `<button type="button" role="tab" data-k="${k}" aria-selected="${k === track}" class="${k === track ? "on" : ""}">${t.label}<small>${saves[k].pins.length ? `${total(k)} pts` : ""}${done(k) ? " ✓" : ""}</small></button>`).join("");
    $("tabs").querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
      track = b.dataset.k;
      AceDay.store.set("mappin-track", track);
      pin = null;
      show();
    }));
  }

  // ---- The map: tap to pin, wheel / pinch / buttons to zoom, drag to look around when zoomed ----
  function zoomable(map, onTap) {
    const inner = map.querySelector(".zoomer");
    let z = 1, x = 0, y = 0;                       // scale and offset (in map pixels)
    const pts = new Map();
    let moved = false, start = null, pinch = null;
    const clamp = () => {
      const w = map.clientWidth, h = map.clientHeight;
      x = Math.min(0, Math.max(w - w * z, x));
      y = Math.min(0, Math.max(h - h * z, y));
    };
    const apply = () => {
      clamp();
      inner.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
      map.classList.toggle("zoomed", z > 1.01);
      map.style.setProperty("--z", z);
      const lvl = map.parentElement.querySelector(".zlvl");
      if (lvl) lvl.textContent = `${Math.round(z * 10) / 10}×`;
    };
    const zoomAt = (nz, cx, cy) => {
      nz = Math.max(1, Math.min(5, nz));
      x = cx - (cx - x) * nz / z;
      y = cy - (cy - y) * nz / z;
      z = nz;
      apply();
    };
    const local = e => { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    map.addEventListener("wheel", e => { e.preventDefault(); const [cx, cy] = local(e); zoomAt(z * (e.deltaY < 0 ? 1.25 : 0.8), cx, cy); }, { passive: false });
    map.addEventListener("pointerdown", e => {
      map.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, local(e));
      moved = false;
      start = { p: local(e), x, y };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], x, y };
      }
    });
    map.addEventListener("pointermove", e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, local(e));
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const nz = Math.max(1, Math.min(5, pinch.z * d / pinch.d));
        x = pinch.c[0] - (pinch.c[0] - pinch.x) * nz / pinch.z;
        y = pinch.c[1] - (pinch.c[1] - pinch.y) * nz / pinch.z;
        z = nz;
        moved = true;
        apply();
      } else if (start && z > 1.01) {
        const [px, py] = local(e);
        if (Math.hypot(px - start.p[0], py - start.p[1]) > 6) moved = true;
        if (moved) { x = start.x + px - start.p[0]; y = start.y + py - start.p[1]; apply(); }
      } else if (start) {
        const [px, py] = local(e);
        if (Math.hypot(px - start.p[0], py - start.p[1]) > 10) moved = true;
      }
    });
    const up = e => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!pts.size && !moved && start) {
        const r = inner.getBoundingClientRect();    // already zoomed and moved, so this is the real map
        onTap([Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]);
      }
      if (!pts.size) start = null;
    };
    map.addEventListener("pointerup", up);
    map.addEventListener("pointercancel", e => { pts.delete(e.pointerId); pinch = null; start = null; });
    const centre = () => [map.clientWidth / 2, map.clientHeight / 2];
    return {
      in() { zoomAt(z * 1.5, ...centre()); }, out() { zoomAt(z / 1.5, ...centre()); }, reset() { z = 1; x = 0; y = 0; apply(); },
    };
  }

  const pinSvg = (at, cls, r) => `<g class="${cls}" transform="translate(${at[0] * 1000} ${at[1] * 1000})"><g class="ps"><circle r="${r}" class="ring"/><circle r="${r * 0.45}" class="dot"/></g></g>`;

  // A run keeps the rounds it started with: a game patch during the day (new callouts, a map in or out of
  // the pool) mustn't move the places under pins already dropped.
  const okRounds = r => Array.isArray(r) && r.length === ROUNDS && r.every(x => x && typeof x.place === "string" && typeof x.img === "string" && Array.isArray(x.at));

  let justDone = false;                    // a run just finished this visit (the host gives a verdict)
  async function show() {
    tabs();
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
    $("play").innerHTML = `
      <div class="round-head"><span class="muted">Round ${i + 1} of ${list.length}</span>
        <span class="dots">${list.map((_, k) => `<i class="${k < i ? pinClass(save.pins[k].points) : k === i ? "now" : ""}"></i>`).join("")}</span>
        <b id="total">${total(track)} pts</b></div>
      <h2 class="ask">Where's <span class="place"></span>${rd.map === "Summoner's Rift" ? "" : ` on <span class="mapname"></span>`}?</h2>
      <div class="mapwrap">
        <div class="map" id="map"><div class="zoomer"><img alt="" draggable="false"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"></svg></div></div>
        <div class="zoom" role="group" aria-label="Zoom"><button type="button" data-z="in" aria-label="Zoom in">+</button><span class="zlvl">1×</span><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="reset" aria-label="Zoom out all the way">⤢</button></div>
      </div>
      <div class="actions"><button id="lock" class="btn primary" type="button" disabled>Lock in</button><span id="note" class="muted small" aria-live="polite">${TOUCH
        ? "Tap the map to drop your pin. Pinch or + to zoom in." : "Click the map to drop your pin. Scroll or + to zoom in."}</span></div>`;
    $("play").querySelector(".place").textContent = rd.place;
    $("play").querySelector(".mapname")?.replaceChildren(rd.map);
    const map = $("map"), img = map.querySelector("img"), svg = map.querySelector("svg");
    img.src = rd.img;
    map.classList.toggle("rift", rd.map === "Summoner's Rift");
    let locked = false;
    const drawPin = () => {
      svg.innerHTML = pin ? pinSvg(pin, "mine", 16) : "";
      $("lock").disabled = !pin;
    };
    // Where a spot on the map (0..1 across and down) is on the page, for the ink rings and the points label.
    const onPage = at => { const r = svg.getBoundingClientRect(); return [r.left + at[0] * r.width, r.top + at[1] * r.height]; };
    const zoom = zoomable(map, at => {
      if (locked) return;
      const first = !pin;
      pin = at;
      FX.sound("flick");
      drawPin();
      window.AceScene?.ripple(map, ...onPage(at));
      if (first) {
        $("note").textContent = TOUCH ? "Tap again to move it, then Lock in." : "Click again to move it, then Lock in (or press Enter).";
        // On a short screen the Lock in button can sit under the fold: bring it up, without moving the map away.
        const play = $("play"), fits = play.offsetHeight <= innerHeight - 80;
        if (play.querySelector(".actions").getBoundingClientRect().bottom > innerHeight)
          (fits ? play : play.querySelector(".actions")).scrollIntoView({ block: fits ? "start" : "nearest", behavior: "smooth" });
      }
    });
    $("play").querySelector(".zoom").addEventListener("click", e => { const b = e.target.closest("[data-z]"); if (b) zoom[b.dataset.z](); });
    const lock = () => {
      if (!pin || locked) return;
      locked = true;
      map.dataset.locked = "1";
      const d = Math.hypot(pin[0] - rd.at[0], pin[1] - rd.at[1]), pts = points(d);
      save.pins.push({ at: pin, points: pts });
      persist(track);
      zoom.reset();
      svg.innerHTML = `<line x1="${pin[0] * 1000}" y1="${pin[1] * 1000}" x2="${rd.at[0] * 1000}" y2="${rd.at[1] * 1000}" class="gap" pathLength="100"/>
        ${pinSvg(pin, "mine", 16)}${pinSvg(rd.at, "answer", 20)}`;
      FX.sound(pts >= 700 ? "chime" : pts >= 300 ? "ding" : "buzz");
      window.AceHost?.say(pts === 1000 ? "bullseye" : pts >= 700 ? "great" : pts >= 300 ? "ok" : "miss");
      // The real spot answers with an ink ring, and the points float up off it.
      const [ax, ay] = onPage(rd.at);
      window.AceScene?.ripple(map, ax, ay);
      const wrap = map.parentElement, wr = wrap.getBoundingClientRect(), tag = document.createElement("span");
      tag.className = "mp-float " + pinClass(pts);
      tag.textContent = pts ? `+${pts}` : "0";
      tag.style.left = `${ax - wr.left}px`;
      tag.style.top = `${ay - wr.top}px`;
      wrap.append(tag);
      tag.addEventListener("animationend", () => tag.remove());
      const far = away(rd, pin, rd.at);
      $("note").textContent = pts === 1000 ? `Bang on! +1000${far && far !== "spot on" ? ` (${far} off)` : ""}` : pts ? `+${pts}: ${far ? `${far} away` : `${Math.round(d * 100)}% of the map away`}` : `Too far away for points${far ? ` (${far} away)` : ""}.`;
      $("note").className = "small " + (pts >= 700 ? "good" : pts ? "" : "bad");
      if (pts >= 900) FX.confetti?.(40);
      $("lock").textContent = save.pins.length >= list.length ? "See results" : "Next";
      $("lock").disabled = false;
      $("lock").onclick = () => { pin = null; show().then(() => inView()); };
      countUp($("total"), total(track) - pts, total(track));
      $("play").querySelectorAll(".round-head .dots i")[i].className = pinClass(pts) + " pop";
      tabs();
      if (save.pins.length >= list.length) { recordDay(); justDone = true; }
      setTimeout(() => $("lock")?.focus({ preventScroll: true }), 50);     // (gone if the results are already up)
    };
    $("lock").onclick = lock;
    drawPin();
  }

  // The round's panel lined up under the site bar, so the place, the map and Lock in are all on screen.
  function inView() {
    const r = $("play").getBoundingClientRect();
    if (r.top < 0 || r.top > innerHeight * 0.35) $("play").scrollIntoView({ block: "start", behavior: "smooth" });
  }

  // Points ticking up.
  function countUp(el, from, to) {
    if (!el) return;
    const t0 = performance.now(), dur = 600;
    const step = t => {
      const k = Math.min(1, (t - t0) / dur);
      el.textContent = `${Math.round(from + (to - from) * (1 - (1 - k) ** 3))} pts`;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const pinClass = pts => pts >= 900 ? "bull" : pts >= 500 ? "near" : pts ? "far" : "miss";

  // Enter locks in / goes on.
  document.addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.target.closest("input, textarea, dialog, button")) return;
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
  // Days played before stats existed.
  {
    const seen = {};
    for (let n = 0; n < localStorage.length; n++) {
      const m = /^mappin-(valorant|league)-day-(\d+)$/.exec(localStorage.key(n) || "");
      if (m && +m[2] !== DAY) (seen[m[2]] ||= {})[m[1]] = AceDay.store.get(m[0], { pins: [] });
    }
    const h = AceDaily.history("mappin");
    for (const [d, s] of Object.entries(seen)) {
      if (h[d]) continue;
      const r = dayResult({ valorant: s.valorant || { pins: [] }, league: s.league || { pins: [] } });
      if (r.runs) AceDaily.record("mappin", +d, r);
    }
  }
  const STATS = {
    game: "mappin", title: "Map Pin", scoreLabel: "points a day", bucketTitle: "Average pin", winWord: "both runs", loseWord: "one run", winLabel: "both runs",
    buckets: [{ key: "900", label: "900+ 🎯" }, { key: "700", label: "700 to 899" }, { key: "500", label: "500 to 699" }, { key: "300", label: "300 to 499" }, { key: "0", label: "under 300" }],
    extra: "A streak is days in a row with both runs played.",
  };
  AceDaily.tools(document.querySelector(".top h1"), STATS);

  const pinMark = pts => pts >= 900 ? "🎯" : pts >= 500 ? "🟢" : pts ? "🟡" : "⚫";
  function shareText() {
    const line = k => saves[k].pins.length ? `${TRACKS[k].label} ${total(k)}/${ROUNDS * 1000} ${saves[k].pins.map(p => pinMark(p.points)).join("")}` : null;
    return [`ACE Map Pin #${DAY}${D.practice ? " (practice)" : ""}`, ...Object.keys(TRACKS).map(line).filter(Boolean), "https://games.aceclan.lol/daily/mappin/"].join("\n");
  }

  function finish() {
    const list = rounds[track], save = saves[track], other = Object.keys(TRACKS).find(k => k !== track);
    recordDay();
    $("play").innerHTML = `
      <div class="end">
        <h2><span id="endTotal">0</span> <small>/ ${list.length * 1000}</small></h2>
        <p class="muted grade">${grade(total(track) / list.length)}</p>
        <div class="recap">${list.map((rd, i) => `
          <figure class="${pinClass(save.pins[i].points)}">
            <div class="mini${rd.map === "Summoner's Rift" ? " rift" : ""}"><img src="${esc(rd.img)}" alt="" loading="lazy">
              <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
                <line x1="${save.pins[i].at[0] * 1000}" y1="${save.pins[i].at[1] * 1000}" x2="${rd.at[0] * 1000}" y2="${rd.at[1] * 1000}" class="gap"/>
                ${pinSvg(save.pins[i].at, "mine", 34)}${pinSvg(rd.at, "answer", 40)}</svg></div>
            <figcaption><span>${esc(rd.place)}</span><small>${rd.map === "Summoner's Rift" ? "" : esc(rd.map) + " · "}${esc(away(rd, save.pins[i].at, rd.at) || "")}</small><b>${save.pins[i].points}</b></figcaption>
          </figure>`).join("")}</div>
        <div class="row">
          ${done(other) ? "" : `<button id="other" class="btn primary" type="button">Play ${TRACKS[other].label} →</button>`}
          <button id="share" class="btn${done(other) ? " primary" : ""}" type="button">Copy result</button>
          <button id="statsBtn" class="btn" type="button">📊 Your stats</button>
        </div>
        <p id="shareNote" class="muted small" aria-live="polite"></p>
        <div id="board"></div>
        <p class="muted small">New maps in <b id="nextIn"></b>.</p>
        <div id="more"></div>
      </div>`;
    countUp($("endTotal"), 0, total(track));
    // Stamp a one-word verdict on the run (the five little maps already rise in on their own).
    const per = total(track) / list.length, endEl = $("play").querySelector(".end");
    if (justDone) { justDone = false; window.AceHost?.say(per >= 700 ? "final-great" : per >= 400 ? "final-ok" : "final-bad"); }
    window.AceScene?.stamp(endEl, per >= 850 ? "Sharp" : per >= 600 ? "Solid" : per >= 350 ? "Close-ish" : "Lost", per >= 850 ? "gold" : per >= 350 ? "good" : "bad");
    setTimeout(() => { const t = $("endTotal"); if (t) t.textContent = total(track); }, 700);
    AceDaily.strip($("more"), "mappin");
    AceDaily.countdown($("nextIn"));
    $("statsBtn").onclick = () => AceDaily.showStats(STATS);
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

  show().then(() => { if (saves[track].pins.length && !done(track)) $("play").scrollIntoView({ block: "start" }); });   // back halfway through: start at the map
})();

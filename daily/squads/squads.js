// Squads: the daily sorting puzzle. 16 tiles, 4 hidden groups of 4. Pick four you think belong
// together; four mistakes and it's over. Everyone gets the same puzzle each day.
// Puzzles come from squads/puzzles.txt when that day has one, otherwise they're built from
// League (Data Dragon, acedle/champions.txt) and VALORANT (valorant-api.com, acedle/agents.txt) data,
// using only tiles that fit just one of that day's groups.
(async () => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX || { sound() {}, confetti() {}, soundButton() {} };
  const DD = "https://ddragon.leagueoflegends.com";
  const COLOURS = ["gold", "teal", "purple", "red"];          // easiest to hardest
  const SQUARES = { gold: "🟨", teal: "🟩", purple: "🟪", red: "🟥" };
  const MISTAKES = 4;
  // Dec 30: from this puzzle on, the built puzzles can also use VALORANT ability kits, keystone runes and
  // summoner spells, and must mix at least three difficulty tiers. Older puzzles are built exactly as before,
  // so Past puzzles never change. (Puzzles #41 to #76 are hand-made in puzzles.txt.)
  const NEW_FROM = 77;
  FX.soundButton?.();

  const D = await AceDaily.day(() => AceDay.today());
  const DAY = D.day;
  $("dayNo").textContent = "#" + DAY;
  AceDaily.banner($("game"));
  const getJSON = async u => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); };
  const text = u => fetch(u, { cache: "no-cache" }).then(r => r.ok ? r.text() : "").catch(() => "");
  const rows = t => t.split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith("#")).map(l => l.split("|").map(s => s.trim()));

  // ---- Groups from the game data ---------------------------------------------------------
  // Each group: name, tier (1 easy .. 4 hard), family (no two groups from the same family in one
  // puzzle unless the family allows it), and members.
  // Keyed by lower-case name, so a hand-made tile written "Run It Back" still finds "Run it Back" in the data.
  const pics = {};                 // tile name -> { img, wide }: champion, agent, ability, rune, spell and item pictures, weapon and map banners
  const pic = (name, img, wide = false) => { const k = String(name).toLowerCase(); if (img && !pics[k]) pics[k] = { img, wide }; };
  const picOf = t => pics[String(t).toLowerCase()];
  async function dataGroups() {
    const NEW = DAY >= NEW_FROM;
    // Extra data that only gives pictures on older days (a failure there must not stop the puzzle), but that
    // new days build squads from (so there a failure counts like any other missing data).
    const extra = u => getJSON(u).catch(e => { if (NEW) throw e; return null; });
    const out = [];
    const add = (name, tier, family, members) => { members = [...new Set(members)]; if (members.length >= 4) out.push({ name, tier, family, members }); };
    const jobs = [
      (async () => {
        const ver = (await getJSON(`${DD}/api/versions.json`))[0];
        const [champs, items, list, spells, runes] = await Promise.all([
          getJSON(`${DD}/cdn/${ver}/data/en_US/champion.json`).then(d => Object.values(d.data)),
          getJSON(`${DD}/cdn/${ver}/data/en_US/item.json`).then(d => d.data),
          text("../acedle/champions.txt"),
          extra(`${DD}/cdn/${ver}/data/en_US/summoner.json`),
          extra(`${DD}/cdn/${ver}/data/en_US/runesReforged.json`)]);
        // Summoner spells on Summoner's Rift (CLASSIC mode) and keystone runes (the first row of each tree).
        const rift = Object.values(spells?.data || {}).filter(x => x.modes?.includes("CLASSIC"));
        for (const x of rift) pic(x.name, `${DD}/cdn/${ver}/img/spell/${x.image.full}`);
        const trees = Array.isArray(runes) ? runes : [];
        const keystones = trees.flatMap(t => (t.slots?.[0]?.runes || []).map(k => ({ ...k, tree: t.name })));
        for (const k of keystones) pic(k.name, `${DD}/cdn/img/${k.icon}`);
        if (NEW) {
          add("League summoner spells", 1, "spell", rift.map(x => x.name));
          add("Keystone runes", 2, "rune", keystones.map(k => k.name));
          for (const t of trees) add(`${t.name} keystones`, 3, "rune", keystones.filter(k => k.tree === t.name).map(k => k.name));
        }
        const own = {};
        for (const [name, regions = "", reach = ""] of rows(list)) own[name.toLowerCase()] = { regions: regions.split(",").map(s => s.trim()).filter(Boolean), reach: reach.toLowerCase() };
        const byRegion = {}, byClass = {}, both = [], energy = [], manaless = [];
        for (const c of champs) {
          const o = own[c.name.toLowerCase()] || {};
          for (const r of o.regions || []) (byRegion[r] ||= []).push(c.name);
          (byClass[c.tags[0]] ||= []).push(c.name);
          if (o.reach === "both") both.push(c.name);
          if (c.partype === "Energy") energy.push(c.name);
          if (!c.partype || c.partype === "None") manaless.push(c.name);
          pic(c.name, `${DD}/cdn/${ver}/img/champion/${c.id}.png`);
        }
        for (const [r, m] of Object.entries(byRegion)) add(`Champions from ${r}`, 2, "region", m);
        const CLASS = { Assassin: "Assassins", Mage: "Mages", Tank: "Tanks", Support: "Supports", Marksman: "Marksmen", Fighter: "Fighters" };
        for (const [k, m] of Object.entries(byClass)) if (CLASS[k]) add(`League ${CLASS[k]} (main class)`, 3, "class", m);
        add("Champions that are melee and ranged", 3, "reach", both);
        add("Champions that use Energy", 3, "resource", energy);
        add("Champions with no mana or resource", 4, "resource", manaless);

        // Finished Summoner's Rift items.
        const finished = Object.entries(items).filter(([id, x]) => +id < 10000 && x.maps?.["11"] && x.gold?.purchasable && !x.into?.length
          && !x.requiredChampion && !x.requiredAlly && x.inStore !== false && !x.hideFromAll && x.gold.total >= 900 && !/^Guardian's /.test(x.name)).map(([, x]) => x);
        for (const x of finished) pic(x.name, `${DD}/cdn/${ver}/img/item/${x.image.full}`);
        const TAGS = { CriticalStrike: ["Items with critical strike", 2], LifeSteal: ["Items with life steal", 3], SpellBlock: ["Items with magic resist", 3],
                       Armor: ["Items with armour", 3], Boots: ["Boots", 1], Mana: ["Items with mana", 3], AttackSpeed: ["Items with attack speed", 2] };
        for (const [tag, [name, tier]] of Object.entries(TAGS)) add(name, tier, "itemtag", finished.filter(x => x.tags?.includes(tag)).map(x => x.name));
      })(),
      (async () => {
        const [agents, list, weapons, maps] = await Promise.all([
          getJSON("https://valorant-api.com/v1/agents?isPlayableCharacter=true").then(d => d.data),
          text("../acedle/agents.txt"),
          getJSON("https://valorant-api.com/v1/weapons").then(d => d.data),
          getJSON("https://valorant-api.com/v1/maps").then(d => d.data)]);
        const byRole = {};
        for (const a of agents) {
          if (a.role) (byRole[a.role.displayName] ||= []).push(a.displayName);
          pic(a.displayName, a.displayIcon);
          // The four abilities you buy or charge (not the passive): pictures always, an "X's abilities" squad on new days.
          const kit = (a.abilities || []).filter(x => ["Ability1", "Ability2", "Grenade", "Ultimate"].includes(x.slot) && x.displayName);
          for (const x of kit) pic(x.displayName, x.displayIcon);
          if (NEW && kit.length === 4) add(`${a.displayName}'s abilities`, 3, "kit", kit.map(x => x.displayName));
        }
        for (const [r, m] of Object.entries(byRole)) add(`VALORANT ${r}s`, 1, "role", m);
        const byYear = {}, byOrigin = {};
        for (const [name, origin, year] of rows(list)) {
          if (/^\d{4}$/.test(year || "")) (byYear[year] ||= []).push(name);
          if (origin && origin !== "?" && origin !== "Unknown") (byOrigin[origin] ||= []).push(name);
        }
        for (const [y, m] of Object.entries(byYear)) add(`Agents released in ${y}`, 4, "year", m);
        for (const [o, m] of Object.entries(byOrigin)) add(`Agents from ${o}`, 4, "origin", m);
        const TYPE = { Rifle: "Rifles", SMG: "SMGs", Sniper: "Snipers", Shotgun: "Shotguns", Heavy: "Machine guns", Sidearm: "Sidearms" };
        const byType = {};
        for (const w of weapons) if (w.shopData) { (byType[w.category.split("::").pop()] ||= []).push(w.displayName); pic(w.displayName, w.displayIcon, true); }
        for (const m of maps) if (m.tacticalDescription) pic(m.displayName, m.listViewIcon || m.splash, true);
        for (const [k, m] of Object.entries(byType)) if (TYPE[k]) add(`VALORANT ${TYPE[k]}`, 1, "weapon", m);
        add("VALORANT maps", 1, "map", maps.filter(m => m.tacticalDescription).map(m => m.displayName));
      })(),
    ];
    const done = await Promise.allSettled(jobs);
    out.sort((a, b) => a.name.localeCompare(b.name));            // the data loads in any order; everyone must start the same
    out.partial = done.some(d => d.status === "rejected");      // a puzzle built from half the data isn't everyone else's
    out.none = done.every(d => d.status === "rejected");
    return out;
  }

  // Four groups whose chosen tiles each fit only their own group.
  function build(groups) {
    const r = AceDay.rng(DAY, 21);
    const TWICE = new Set(["region", "role", "weapon", "itemtag", "class"]);   // families that can give two groups (good red herrings)
    for (let attempt = 0; attempt < 400; attempt++) {
      const picked = [];
      for (const g of AceDay.shuffle(groups, r)) {
        if (picked.length === 4) break;
        const same = picked.filter(p => p.family === g.family).length;
        if (same >= (TWICE.has(g.family) ? 2 : 1)) continue;
        picked.push(g);
      }
      // New days want a real spread from gold to red: at least three tiers (two if 300 tries can't find one).
      const spread = DAY >= NEW_FROM && attempt < 300 ? 3 : 2;
      if (picked.length < 4 || new Set(picked.map(p => p.tier)).size < spread) continue;
      const all = picked.map(g => new Set(g.members));
      const tiles = picked.map((g, i) => g.members.filter(m => all.every((s, j) => j === i || !s.has(m))));
      if (tiles.some(t => t.length < 4)) continue;
      const chosen = tiles.map(t => AceDay.shuffle(t, r).slice(0, 4));
      if (new Set(chosen.flat()).size !== 16) continue;
      return picked.map((g, i) => ({ name: g.name, tier: g.tier, tiles: chosen[i] }))
        .sort((a, b) => a.tier - b.tier).map((g, i) => ({ ...g, colour: COLOURS[i] }));
    }
    return null;
  }

  // A run keeps the puzzle it started with, so a game patch (or an edit to puzzles.txt) during the day
  // can't swap the tiles under someone halfway through.
  const SAVE_KEY = "squads-day-" + DAY;
  const kept = (s => Array.isArray(s?.puzzle) && s.puzzle.length === 4 && s.puzzle.every(g => g && g.name && Array.isArray(g.tiles) && g.tiles.length === 4)
    && new Set(s.puzzle.flatMap(g => g.tiles)).size === 16 ? s.puzzle : null)(AceDay.store.get(SAVE_KEY, null));
  const quick = p => Promise.race([p, new Promise(r => setTimeout(r, 4000))]);   // pictures if they come quickly

  async function puzzle(anyway = false) {
    if (kept) { await quick(dataGroups()); return kept.map((g, i) => ({ name: g.name, tier: g.tier, tiles: g.tiles, note: g.note || "", colour: COLOURS[i] })); }
    // A hand-made one for today?
    const lines = (await text("puzzles.txt")).split(/\r?\n/);
    let on = false;
    const own = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("@")) { on = +line.slice(1) === DAY; continue; }
      if (on) {
        // Group name | four tiles | (optional) why it works, shown on the squad's bar once it's found.
        const [name, tiles = "", note = ""] = line.split("|").map(s => s.trim());
        const t = tiles.split(",").map(s => s.trim()).filter(Boolean);
        if (name && t.length === 4) own.push({ name, tiles: t, note });
      }
    }
    const data = dataGroups();
    if (own.length === 4 && new Set(own.flatMap(g => g.tiles)).size === 16) {
      await quick(data);
      return own.map((g, i) => ({ ...g, colour: COLOURS[i] }));
    }
    const groups = await data;
    if (groups.none) return null;                                // nothing loaded at all: just the error, with Try again
    if (groups.partial && !anyway) return "partial";
    return build(groups);
  }

  let groups = await puzzle();
  if (groups === "partial") {
    // Part of the game data didn't load. Built from the rest, the puzzle wouldn't be the one everyone else has.
    $("loading").innerHTML = `Part of the game data didn't load, so today's puzzle can't be built yet.<br>
      <span class="row" style="margin-top:10px"><button class="btn primary" type="button" id="retry">Try again</button><button class="btn" type="button" id="anyway">Play one from what loaded</button></span>`;
    groups = await new Promise(resolve => {
      $("retry").onclick = () => location.reload();
      $("anyway").onclick = () => { $("loading").textContent = "Building a puzzle…"; resolve(puzzle(true)); };
    });
  }
  if (AceDay.LOCAL) window.squadsAnswer = groups;                // for testing on this PC
  if (!groups) {
    AceDaily.failed($("loading"), "Couldn't build today's puzzle: the League and VALORANT data didn't load. Check your connection and try again.");
    $("loading").id = "";
    $("controls").hidden = true;
    return;
  }

  // ---- Playing ----------------------------------------------------------------------------
  const save = AceDay.store.get(SAVE_KEY, { solved: [], guesses: [], mistakes: 0, order: null });
  const persist = () => AceDay.store.set(SAVE_KEY, save);
  const groupOf = t => groups.find(g => g.tiles.includes(t));
  const tiles = groups.flatMap(g => g.tiles);
  if (!save.order || save.order.length !== 16 || !save.order.every(t => tiles.includes(t))) {
    Object.assign(save, { solved: [], guesses: [], mistakes: 0, order: AceDay.shuffle(tiles, Math.random) });   // saved from a different puzzle
  }
  if (!save.puzzle) { save.puzzle = groups.map(g => ({ name: g.name, tier: g.tier, tiles: g.tiles, note: g.note || "" })); persist(); }
  save.marks ||= {};               // tile -> colour you pencilled it in as (your own notes, not a guess)
  let picked = new Set(), busy = false, revealNow = false, justFound = "";   // justFound: the squad that just landed (it gets the reveal)
  const Scene = window.AceScene, Voice = window.AceHost;
  const over = () => save.solved.length === 4 || save.mistakes >= MISTAKES;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const face = t => picOf(t) ? `<img src="${esc(picOf(t).img)}" alt="" loading="lazy" draggable="false">` : "";

  function say(msg, cls = "") {
    $("msg").textContent = msg;
    $("msg").className = "msg " + cls;
  }

  function groupBox(g, missed) {
    const div = document.createElement("div");
    div.className = `group ${g.colour}` + (missed ? " missed" : "");
    // Pips (1 to 4) say how hard the squad was without relying on the colour alone.
    const level = COLOURS.indexOf(g.colour) + 1;
    div.innerHTML = `<span class="pips" aria-label="Difficulty ${level} of 4">${"<i></i>".repeat(level)}</span><b>${esc(g.name)}</b>${missed ? `<small class="tag">Missed</small>` : ""}<div class="members">${g.tiles.map(t =>
      `<span class="mem${picOf(t)?.wide ? " wide" : ""}">${face(t)}<em>${esc(t)}</em></span>`).join("")}</div>${g.note ? `<p class="why">${esc(g.note)}</p>` : ""}`;
    return div;
  }

  function draw() {
    const solvedBox = $("solved");
    const hadFocus = $("grid").contains(document.activeElement);      // keyboard players keep their place
    // When the game is lost, show the groups that weren't found too.
    const show = over() ? [...save.solved, ...groups.map(g => g.name).filter(n => !save.solved.includes(n))] : save.solved;
    solvedBox.innerHTML = "";
    // When it's lost, the squads you didn't find come in one after another.
    let late = 0;
    for (const name of show) {
      const missed = !save.solved.includes(name), box = groupBox(groups.find(x => x.name === name), missed);
      if (missed && revealNow) box.style.animationDelay = `${0.35 + 0.3 * late++}s`;
      // The squad you just found lands with its members popping in one by one and an ink ring behind it.
      if (name === justFound) { box.classList.add("fresh"); requestAnimationFrame(() => Scene?.ripple(box)); }
      solvedBox.append(box);
    }
    revealNow = false;
    justFound = "";
    const grid = $("grid");
    grid.innerHTML = "";
    const left = save.order.filter(t => !save.solved.includes(groupOf(t).name));
    if (!over()) {
      for (const t of left) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.t = t;
        b.className = "tile" + (picked.has(t) ? " on" : "") + (picOf(t) ? " pic" : "") + (picOf(t)?.wide ? " wide" : "");
        b.setAttribute("aria-pressed", String(picked.has(t)));
        if (save.marks[t]) b.dataset.mark = save.marks[t];
        b.innerHTML = `${face(t)}<span class="nm">${esc(t)}</span>`;
        b.addEventListener("click", () => {
          if (busy || Drag.justDropped) return;
          if (pen) return markTile(t, pen);                           // mark mode: tapping colours the tile instead
          if (picked.has(t)) picked.delete(t);
          else if (picked.size < 4) picked.add(t);
          else return say("Four at a time. Tap one to drop it.");
          FX.sound("flick");
          b.classList.toggle("on", picked.has(t));
          b.setAttribute("aria-pressed", String(picked.has(t)));
          controls();
        });
        grid.appendChild(b);
      }
    }
    if (hadFocus) ($("grid").querySelector(".tile.on") || $("grid").querySelector(".tile") || $("submit")).focus({ preventScroll: true });
    const left4 = MISTAKES - save.mistakes;
    $("lives").setAttribute("aria-label", `${left4} mistake${left4 === 1 ? "" : "s"} left`);
    $("lives").innerHTML = Array.from({ length: MISTAKES }, (_, i) => `<i class="${i < MISTAKES - save.mistakes ? "" : "used"}"></i>`).join("");
    $("controls").hidden = over();
    $("markBar").hidden = over() || !pen;
    controls();
    $("end").hidden = !over();
    if (over()) finish();
  }
  function controls() {
    $("markBtn").setAttribute("aria-pressed", String(!!pen));
    $("markBtn").classList.toggle("on", !!pen);
    document.querySelectorAll("#markBar .pen").forEach(x => x.classList.toggle("on", x.dataset.pen === pen));
    $("grid").classList.toggle("marking", !!pen);
    const anyMarks = Object.keys(save.marks).length > 0;
    $("sortMarks").disabled = !anyMarks; $("clearMarks").disabled = !anyMarks;
    $("submit").disabled = picked.size !== 4 || busy;
    $("clearSel").disabled = !picked.size || busy;
    $("picked").textContent = picked.size ? `${picked.size} of 4 picked` : "";
  }

  // ---- Your own marks: pencil tiles in a colour while you think ---------------------------------
  // Marks are only notes (they never count as a guess). Tap 🖍 Mark and pick a colour, then tap tiles; or
  // right-click a tile to step through the colours; or press 1-4 on a focused tile (0 clears it).
  let pen = null;                                       // the colour mark mode paints with, or null = normal picking
  function markTile(t, colour) {
    if (!colour || save.marks[t] === colour) delete save.marks[t]; else save.marks[t] = colour;
    persist();
    FX.sound("flick");
    const el = $("grid").querySelector(`.tile[data-t="${CSS.escape(t)}"]`);
    if (el) { if (save.marks[t]) el.dataset.mark = save.marks[t]; else delete el.dataset.mark; }
    controls();
  }
  $("markBtn").addEventListener("click", () => { pen = pen ? null : "gold"; draw(); });
  document.querySelectorAll("#markBar .pen").forEach(x => x.addEventListener("click", () => { pen = x.dataset.pen; controls(); }));
  $("clearMarks").addEventListener("click", () => { save.marks = {}; persist(); draw(); });
  // Put the marked tiles together, gold ones first, so you can see your four-and-four at a glance.
  $("sortMarks").addEventListener("click", () => {
    const rank = t => save.marks[t] ? COLOURS.indexOf(save.marks[t]) : 9;
    save.order = save.order.map((t, i) => [t, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
    persist();
    FX.sound("flip");
    draw();
    $("grid").querySelectorAll(".tile").forEach((t, i) => { t.style.animationDelay = `${i * 0.015}s`; t.classList.add("deal"); });
  });

  // ---- Drag a tile onto another to swap them (arrange the board your way) -------------------------
  // Mouse: just drag. Touch: hold a tile for a moment, then drag (a quick swipe still scrolls the page).
  const Drag = { justDropped: false };
  (() => {
    const grid = $("grid");
    let st = null;                                       // the drag in progress: { el, t, id, x, y, type, live, timer }
    const tileAt = (x, y) => document.elementsFromPoint(x, y).find(el => el.classList?.contains("tile") && !el.classList.contains("dragging")) || null;
    const begin = () => { st.live = true; st.el.classList.add("dragging"); navigator.vibrate?.(12); };
    grid.addEventListener("pointerdown", e => {
      const el = e.target.closest(".tile");
      if (!el || busy || e.button > 0) return;
      st = { el, t: el.dataset.t, id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, live: false };
      if (e.pointerType !== "mouse") st.timer = setTimeout(() => { if (st && !st.live) begin(); }, 320);
    });
    grid.addEventListener("pointermove", e => {
      if (!st || e.pointerId !== st.id) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.live) {
        if (Math.hypot(dx, dy) < 8) return;
        if (st.type !== "mouse") { clearTimeout(st.timer); st = null; return; }   // swiped before the hold: that's a scroll
        begin();
      }
      try { st.el.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone: the drag still works without capture */ }
      st.el.style.transform = `translate(${dx}px, ${dy}px) scale(1.06)`;
      const under = tileAt(e.clientX, e.clientY);
      grid.querySelectorAll(".tile.drop").forEach(x => x !== under && x.classList.remove("drop"));
      if (under && under !== st.el) under.classList.add("drop");
    });
    const end = e => {
      if (!st || e.pointerId !== st.id) return;
      clearTimeout(st.timer);
      const d = st;
      st = null;
      if (!d.live) return;
      const target = e.type === "pointerup" ? tileAt(e.clientX, e.clientY) : null;
      d.el.classList.remove("dragging");
      d.el.style.transform = "";
      grid.querySelectorAll(".tile.drop").forEach(x => x.classList.remove("drop"));
      Drag.justDropped = true;                           // the click that follows a drop isn't a pick
      setTimeout(() => { Drag.justDropped = false; }, 0);
      if (!target || target === d.el || busy) return;
      const a = save.order.indexOf(d.t), b = save.order.indexOf(target.dataset.t);
      [save.order[a], save.order[b]] = [save.order[b], save.order[a]];
      persist();
      FX.sound("flick");
      draw();
    };
    grid.addEventListener("pointerup", end);
    grid.addEventListener("pointercancel", end);
    // While a touch drag is on, the finger moves the tile, not the page.
    grid.addEventListener("touchmove", e => { if (st?.live) e.preventDefault(); }, { passive: false });
    // Right-click steps a tile through the mark colours. (A long press on a phone is the drag, not a menu.)
    grid.addEventListener("contextmenu", e => {
      const el = e.target.closest(".tile");
      if (!el) return;
      e.preventDefault();
      if (e.pointerType && e.pointerType !== "mouse" || st || Drag.justDropped) return;
      const now = save.marks[el.dataset.t];
      markTile(el.dataset.t, COLOURS[now ? COLOURS.indexOf(now) + 1 : 0] || null);
    });
  })();

  // Tiles hop one after another, then the found squad slides up into place.
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const tileEls = () => [...$("grid").querySelectorAll(".tile.on")];
  async function submit() {
    if (picked.size !== 4 || busy) return;
    const guess = [...picked].sort();
    const key = guess.join("|");
    if (save.guesses.some(g => g.tiles.slice().sort().join("|") === key)) { say("You've already tried those four."); return; }
    busy = true;
    controls();
    const order = save.order.filter(t => picked.has(t));                  // left to right, top to bottom
    const els = order.map(t => $("grid").querySelector(`.tile[data-t="${CSS.escape(t)}"]`)).filter(Boolean);
    for (const [i, el] of els.entries()) { el.style.animationDelay = `${i * 0.09}s`; el.classList.add("hop"); }
    await wait(90 * els.length + 260);
    const counts = {};
    for (const t of guess) { const g = groupOf(t); counts[g.name] = (counts[g.name] || 0) + 1; }
    save.guesses.push({ tiles: guess, colours: guess.map(t => groupOf(t).colour) });
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (best[1] === 4) {
      save.solved.push(best[0]);
      justFound = best[0];
      picked = new Set();
      persist();
      const g = groups.find(x => x.name === best[0]);
      FX.sound("chime");
      // Fly the four tiles to the top of the grid, then swap them for the squad's bar.
      const top = $("grid").getBoundingClientRect().top;
      els.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        el.style.setProperty("--dx", `${$("grid").getBoundingClientRect().left + i * (r.width + 8) - r.left}px`);
        el.style.setProperty("--dy", `${top - r.top}px`);
        el.style.setProperty("--c", `var(--sq-${g.colour})`);
        el.classList.remove("hop");
        el.classList.add("fly");
      });
      await wait(380);
      say(save.solved.length === 4 ? "" : ["Nice one!", "Squad found!", "Clean."][save.solved.length - 1] || "Nice one!", "good");
      if (save.solved.length === 4) { FX.confetti?.(140); winLine(); }
      // Host: a line for the squad's colour (gold is the easy one, red the hardest). The last squad gets the win line.
      else Voice?.say(`found-${g.colour}`).then(ok => ok || Voice?.say("found"));
    } else {
      save.mistakes++;
      persist();
      say(save.mistakes >= MISTAKES ? "Out of tries. Here's how it went:" : best[1] === 3 ? "One away…" : "Not a squad.", "bad");
      FX.sound(save.mistakes >= MISTAKES ? "lose" : "buzz");
      if (save.mistakes >= MISTAKES) revealNow = true;
      Voice?.say(save.mistakes >= MISTAKES ? "lose" : MISTAKES - save.mistakes === 1 ? "last-life" : best[1] === 3 ? "one-away" : "wrong");
      els.forEach(b => { b.classList.remove("hop", "shake"); b.style.animationDelay = ""; void b.offsetWidth; b.classList.add("shake"); });
      await wait(420);
    }
    busy = false;
    draw();
    if (!over() && save.solved.length === 3) await autoLast();
  }

  // Three squads found means the last four can only go one way, so (like the paper version) they lock in
  // by themselves: no fourth Submit, no chance of a silly mistake on the gimme.
  async function autoLast() {
    const g = groups.find(x => !save.solved.includes(x.name));
    if (!g) return;
    busy = true;
    controls();
    await wait(600);
    const els = [...$("grid").querySelectorAll(".tile")];
    for (const [i, el] of els.entries()) { el.style.animationDelay = `${i * 0.07}s`; el.classList.add("hop"); }
    await wait(70 * els.length + 260);
    save.guesses.push({ tiles: g.tiles.slice().sort(), colours: g.tiles.map(() => g.colour), auto: true });
    save.solved.push(g.name);
    justFound = g.name;
    picked = new Set();
    persist();
    FX.sound("chime");
    FX.confetti?.(140);
    winLine();
    busy = false;
    draw();
  }
  // The host's line for a win: a special one for a reverse rainbow, else perfect / plain win.
  function winLine() {
    const b = badgesOf(save);
    const plain = () => Voice?.say(save.mistakes ? "win" : "perfect");
    if (b.includes("rainbow")) Voice?.say("rainbow").then(ok => ok || plain());
    else if (b.includes("redfirst")) Voice?.say("red-first").then(ok => ok || plain());
    else plain();
  }

  // ---- Badges: how you solved it, not just whether --------------------------------------------
  // Worked out from the order the squads were found in (save.solved) and the puzzle's colours, so runs
  // from before badges existed earn them too.
  const BADGES = [
    { id: "rainbow", icon: "🌈", name: "Reverse rainbow", tip: "Red, purple, teal, then gold, with no mistakes" },
    { id: "redfirst", icon: "🟥", name: "Hardest first", tip: "Found the red squad before any other" },
    { id: "perfect", icon: "✨", name: "Perfect", tip: "No mistakes" },
    { id: "close", icon: "😅", name: "Close call", tip: "Solved it on your last life" },
  ];
  function badgesOf(s) {
    const puz = s.puzzle || [];
    if (s.solved?.length !== 4 || puz.length !== 4) return [];
    const order = s.solved.map(n => COLOURS[puz.findIndex(g => g.name === n)]);
    const out = [];
    if (!s.mistakes && order.join() === "red,purple,teal,gold") out.push("rainbow");
    if (order[0] === "red") out.push("redfirst");
    if (!s.mistakes) out.push("perfect");
    if (s.mistakes === MISTAKES - 1) out.push("close");
    return out;
  }
  // Every badge this browser has earned, from every finished Squads save.
  function badgeCounts() {
    const n = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || "";
      if (!/^squads-day-\d+$/.test(k)) continue;
      for (const b of badgesOf(AceDay.store.get(k, {}) || {})) n[b] = (n[b] || 0) + 1;
    }
    return n;
  }
  function showBadges() {
    const mine = badgesOf(save), all = badgeCounts();
    const chip = (b, got) => `<span class="badge${got ? " got" : ""}" title="${esc(b.tip)}">${b.icon} ${esc(b.name)}${all[b.id] ? ` <small>×${all[b.id]}</small>` : ""}</span>`;
    $("badges").innerHTML = (mine.length ? `<p class="small muted">Today's badges</p><div class="badge-row">${BADGES.filter(b => mine.includes(b.id)).map(b => chip(b, true)).join("")}</div>` : "")
      + `<details class="badge-all"><summary class="small muted">All badges</summary><div class="badge-row">${BADGES.map(b => chip(b, all[b.id])).join("")}</div>
         <p class="small muted">${BADGES.map(b => `${b.icon} ${esc(b.tip)}.`).join(" ")}</p></details>`;
    Scene?.deal($("badges"), ".badge.got", 0.08);
  }

  function shareText() {
    const lines = save.guesses.map(g => g.colours.map(c => SQUARES[c]).join(""));
    const tag = D.practice ? " (practice)" : "";
    const badges = BADGES.filter(b => badgesOf(save).includes(b.id)).map(b => `${b.icon} ${b.name}`).join("  ");
    return `ACE Squads #${DAY}${tag}: ${save.solved.length === 4 ? `solved with ${save.mistakes} mistake${save.mistakes === 1 ? "" : "s"}` : `${save.solved.length}/4 squads`}\n${lines.join("\n")}${badges ? `\n${badges}` : ""}\nhttps://games.aceclan.lol/daily/squads/`;
  }

  const result = s => {
    const won = s.solved.length === 4;
    return { won, score: won ? 100 - 20 * s.mistakes : 10 * s.solved.length, bucket: won ? String(s.mistakes) : "x",
             label: won ? (s.mistakes ? `${s.mistakes} mistake${s.mistakes === 1 ? "" : "s"}` : "perfect") : `${s.solved.length}/4 squads` };
  };
  // Runs finished before stats existed count too.
  for (let i = 0; i < localStorage.length; i++) {
    const m = /^squads-day-(\d+)$/.exec(localStorage.key(i) || "");
    if (!m || +m[1] === DAY) continue;
    const s = AceDay.store.get(m[0], null);
    if (s && (s.solved?.length === 4 || s.mistakes >= MISTAKES) && !AceDaily.history("squads")[m[1]]) AceDaily.record("squads", +m[1], result(s));
  }
  const STATS = {
    game: "squads", title: "Squads", scoreLabel: "points", bucketTitle: "Mistakes", winWord: "solved", loseWord: "out of tries", winLabel: "solved",
    buckets: [{ key: "0", label: "Perfect" }, { key: "1", label: "1 mistake" }, { key: "2", label: "2 mistakes" }, { key: "3", label: "3 mistakes" }, { key: "x", label: "Out of tries" }],
  };
  AceDaily.tools(document.querySelector(".top h1"), STATS);

  function finish() {
    const won = save.solved.length === 4;
    $("endTitle").textContent = won ? (save.mistakes === 0 ? "Perfect!" : "Solved!") : "Out of tries";
    $("endText").textContent = won ? (save.mistakes ? `All four squads with ${save.mistakes} mistake${save.mistakes === 1 ? "" : "s"}.` : "All four squads, no mistakes.")
      : `You found ${save.solved.length} of 4. The ones you missed are faded above.`;
    AceDaily.countdown($("nextIn"));
    say("");
    if (boardShown) return;          // once: finish runs on every redraw after the game ends
    boardShown = true;
    // The result is stamped onto the end card, and the guess squares drop in row by row.
    Scene?.stamp($("end"), won ? (save.mistakes === 0 ? "Perfect" : "Solved") : `${save.solved.length} of 4`, won ? (save.mistakes === 0 ? "gold" : "good") : "bad");
    AceDaily.record("squads", DAY, result(save));
    $("guessLog").innerHTML = save.guesses.map(g => `<div>${g.colours.map(c => `<i class="${c}"></i>`).join("")}</div>`).join("");
    Scene?.deal($("guessLog"), "i", 0.04);
    showBadges();
    $("statsBtn").onclick = () => AceDaily.showStats(STATS);
    AceDaily.strip($("more"), "squads");
    if (D.practice) {
      $("board").innerHTML = `<p class="muted small">Practice run: past puzzles don't go on the leaderboard.</p>`;
      return;
    }
    window.AceBoard?.mount($("board"), {
      game: "squads", day: DAY,
      run: { solved: save.solved.length, mistakes: save.mistakes },
      today: [{ head: "Result", cls: "x", cell: r => r.detail.solved === 4
                  ? (r.detail.mistakes ? `${r.detail.mistakes} mistake${r.detail.mistakes === 1 ? "" : "s"}` : "Perfect") : `${r.detail.solved}/4 squads` },
              { head: "Points", cls: "p", cell: r => r.points }],
      how: "Points: 100 for solving it, minus 20 for each mistake. Out of tries: 10 for each squad found. All time adds them up.",
    });
  }
  let boardShown = false;

  $("submit").addEventListener("click", submit);
  $("shuffle").addEventListener("click", () => {
    if (busy) return;
    save.order = AceDay.shuffle(save.order, Math.random);
    persist();
    FX.sound("flip");
    Voice?.say("shuffle");
    draw();
    $("grid").querySelectorAll(".tile").forEach((t, i) => { t.style.animationDelay = `${i * 0.015}s`; t.classList.add("deal"); });
  });
  $("clearSel").addEventListener("click", () => { picked = new Set(); draw(); });
  // Keyboard: arrow keys move between tiles (Space picks), Enter submits, Escape deselects.
  $("grid").addEventListener("keydown", e => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[e.key];
    const all = [...$("grid").querySelectorAll(".tile")], i = all.indexOf(document.activeElement);
    if (!step || i < 0) return;
    e.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, i + step))].focus();
  });
  document.addEventListener("keydown", e => {
    if (over() || e.target.closest("input, textarea, dialog")) return;
    // 1-4 marks the focused tile gold/teal/purple/red, 0 clears its mark.
    const tile = document.activeElement?.closest?.(".tile");
    if (tile && /^[0-4]$/.test(e.key)) { e.preventDefault(); markTile(tile.dataset.t, COLOURS[+e.key - 1] || null); return; }
    if (e.key === "Enter" && picked.size === 4) { e.preventDefault(); submit(); }
    if (e.key === "Escape" && picked.size) { picked = new Set(); draw(); }
  });
  $("share").addEventListener("click", () => AceDaily.copy(shareText(), $("shareNote")));
  $("loading").remove();
  draw();
  // First look: the sixteen tiles are dealt onto the table one after another.
  Scene?.deal($("grid"), ".tile", 0.03);
  // Coming back halfway through: start at the board, not the title.
  if (save.guesses.length && !over()) requestAnimationFrame(() => document.querySelector(".sq-board").scrollIntoView({ block: "start" }));
  $("grid").querySelectorAll(".tile").forEach((t, i) => { t.style.animationDelay = `${i * 0.03}s`; t.classList.add("deal"); });
  // Left with three found (a save from before the last squad locked in by itself): finish it now.
  if (!over() && save.solved.length === 3) autoLast();
})();

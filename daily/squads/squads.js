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
  const pics = {};                 // tile name -> { img, wide }: champion, agent and item pictures, weapon and map banners
  const pic = (name, img, wide = false) => { if (img && !pics[name]) pics[name] = { img, wide }; };
  async function dataGroups() {
    const out = [];
    const add = (name, tier, family, members) => { members = [...new Set(members)]; if (members.length >= 4) out.push({ name, tier, family, members }); };
    const jobs = [
      (async () => {
        const ver = (await getJSON(`${DD}/api/versions.json`))[0];
        const [champs, items, list] = await Promise.all([
          getJSON(`${DD}/cdn/${ver}/data/en_US/champion.json`).then(d => Object.values(d.data)),
          getJSON(`${DD}/cdn/${ver}/data/en_US/item.json`).then(d => d.data),
          text("../acedle/champions.txt")]);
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
        for (const a of agents) { if (a.role) (byRole[a.role.displayName] ||= []).push(a.displayName); pic(a.displayName, a.displayIcon); }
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
      if (picked.length < 4 || new Set(picked.map(p => p.tier)).size < 2) continue;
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
    if (kept) { await quick(dataGroups()); return kept.map((g, i) => ({ name: g.name, tier: g.tier, tiles: g.tiles, colour: COLOURS[i] })); }
    // A hand-made one for today?
    const lines = (await text("puzzles.txt")).split(/\r?\n/);
    let on = false;
    const own = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("@")) { on = +line.slice(1) === DAY; continue; }
      if (on) {
        const [name, tiles = ""] = line.split("|").map(s => s.trim());
        const t = tiles.split(",").map(s => s.trim()).filter(Boolean);
        if (name && t.length === 4) own.push({ name, tiles: t });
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
  if (!save.puzzle) { save.puzzle = groups.map(g => ({ name: g.name, tier: g.tier, tiles: g.tiles })); persist(); }
  let picked = new Set(), busy = false, revealNow = false, justFound = "";   // justFound: the squad that just landed (it gets the reveal)
  const Scene = window.AceScene, Voice = window.AceHost;
  const over = () => save.solved.length === 4 || save.mistakes >= MISTAKES;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const face = t => pics[t] ? `<img src="${esc(pics[t].img)}" alt="" loading="lazy" draggable="false">` : "";

  function say(msg, cls = "") {
    $("msg").textContent = msg;
    $("msg").className = "msg " + cls;
  }

  function groupBox(g, missed) {
    const div = document.createElement("div");
    div.className = `group ${g.colour}` + (missed ? " missed" : "");
    div.innerHTML = `<b>${esc(g.name)}</b>${missed ? `<small class="tag">Missed</small>` : ""}<div class="members">${g.tiles.map(t =>
      `<span class="mem${pics[t]?.wide ? " wide" : ""}">${face(t)}<em>${esc(t)}</em></span>`).join("")}</div>`;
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
        b.className = "tile" + (picked.has(t) ? " on" : "") + (pics[t] ? " pic" : "") + (pics[t]?.wide ? " wide" : "");
        b.setAttribute("aria-pressed", String(picked.has(t)));
        b.innerHTML = `${face(t)}<span class="nm">${esc(t)}</span>`;
        b.addEventListener("click", () => {
          if (busy) return;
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
    controls();
    $("end").hidden = !over();
    if (over()) finish();
  }
  function controls() {
    $("submit").disabled = picked.size !== 4 || busy;
    $("clearSel").disabled = !picked.size || busy;
    $("picked").textContent = picked.size ? `${picked.size} of 4 picked` : "";
  }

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
      say(save.solved.length === 4 ? "" : ["Nice one!", "Squad found!", "Clean.", "That's a squad."][save.solved.length - 1] || "Nice one!", "good");
      if (save.solved.length === 4) FX.confetti?.(140);
      // Host: a line for the squad's colour (gold is the easy one, red the hardest), or the win line.
      if (save.solved.length === 4) Voice?.say(save.mistakes ? "win" : "perfect");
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
  }

  function shareText() {
    const lines = save.guesses.map(g => g.colours.map(c => SQUARES[c]).join(""));
    const tag = D.practice ? " (practice)" : "";
    return `ACE Squads #${DAY}${tag}: ${save.solved.length === 4 ? `solved with ${save.mistakes} mistake${save.mistakes === 1 ? "" : "s"}` : `${save.solved.length}/4 squads`}\n${lines.join("\n")}\nhttps://games.aceclan.lol/daily/squads/`;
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
})();

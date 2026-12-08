// ACE Tabletop map generators: natural caves, and the outdoors (forest, plains, hills, swamp, a stretch of road),
// with rivers, roads and bridges, hills, ruins, camps and wandering monsters. Loaded by gen/core.js.
// Every map comes from its seed, so the same seed and options always make the same map.
(function () {
  "use strict";

  // ---- small helpers that only these generators use ------------------------------------------------
  function mulberry(seed) {                       // a seeded random number generator (0..1)
    let h = 1779033703 ^ String(seed).length;
    for (const ch of String(seed)) { h = Math.imul(h ^ ch.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function tools(G, opts) {
    let R = G && typeof G.rng === "function" ? G.rng : null;
    if (R && typeof R() !== "number") R = null;
    if (!R) R = mulberry(opts.seed || Date.now());
    const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
    const pick = a => a[Math.floor(R() * a.length)];
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    return { R, ri, pick, shuffle };
  }
  // smooth value noise, 0..1, with a feature size of about `scale` squares
  function noise(R, scale) {
    const P = 64, v = Array.from({ length: P * P }, () => R()), ox = R() * P, oy = R() * P;
    const sm = t => t * t * (3 - 2 * t);
    const at = (x, y) => v[(((y % P) + P) % P) * P + (((x % P) + P) % P)];
    return (x, y) => {
      const fx = x / scale + ox, fy = y / scale + oy, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx, b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      return a + (b - a) * ty;
    };
  }
  const fbm = (R, scale) => { const a = noise(R, scale), b = noise(R, scale / 2.3); return (x, y) => a(x, y) * 0.7 + b(x, y) * 0.3; };

  // A map being built: squares, which squares get walls round them, props, tokens, labels, triggers.
  function Grid(cols, rows, fill, T) {
    const t = Array(cols * rows).fill(fill), air = Array(cols * rows).fill(false);
    const props = [], tokens = [], labels = [], trig = [], taken = new Set(), locked = [];
    const ok = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
    const m = {
      cols, rows, t, air, props, tokens, labels, trig, taken, locked, ok,
      get: (x, y) => (ok(x, y) ? t[y * cols + x] : "."),
      set(x, y, c, open) { if (ok(x, y)) { t[y * cols + x] = c; if (open !== undefined) air[y * cols + x] = open; } },
      free: (x, y) => ok(x, y) && !taken.has(y * cols + x),
      put(k, x, y, extra = {}) {
        if (!m.free(x, y)) return false;
        taken.add(y * cols + x);
        props.push({ k, x, y, r: extra.r == null ? T.ri(0, 3) : extra.r, ...extra });
        return true;
      },
      label(text, x, y, dm = false) { labels.push({ x: Math.max(0.5, Math.min(cols - 0.5, x)), y: Math.max(0.5, Math.min(rows - 0.5, y)), text: text.slice(0, 40), dm }); },
      n4: (x, y) => [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]],
      n8: (x, y) => [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1], [x - 1, y - 1], [x + 1, y - 1], [x - 1, y + 1], [x + 1, y + 1]],
      cells(f) { const out = []; for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (f(t[y * cols + x], x, y)) out.push([x, y]); return out; },
    };
    return m;
  }
  // a wiggly line of squares from a to b (each step touches the last one along a side)
  function wiggle(T, a, b, wob = 0.35) {
    const pts = [[a[0], a[1]]];
    let [x, y] = a, guard = 0;
    while ((x !== b[0] || y !== b[1]) && guard++ < 5000) {
      const dx = Math.sign(b[0] - x), dy = Math.sign(b[1] - y);
      const r = T.R();
      if (r < wob) {                                  // a sideways step
        if (dx && T.R() < 0.5) y += T.R() < 0.5 ? -1 : 1; else if (dy) x += T.R() < 0.5 ? -1 : 1; else y += T.R() < 0.5 ? -1 : 1;
      } else if (dx && (!dy || T.R() < Math.abs(b[0] - x) / (Math.abs(b[0] - x) + Math.abs(b[1] - y)))) x += dx;
      else y += dy;
      pts.push([x, y]);
    }
    return pts;
  }

  // ---- monsters: from the SRD library if it's there, else a few of our own (5e SRD numbers) ----------
  const RED = "#e5484d", GREEN = "#2f9e44";
  const st = (speed, abil, cr, actions, traits = "", senses = "", langs = "") => ({ speed, abil, cr, actions, traits, senses, langs, skills: "", saves: "" });
  const BEASTS = {
    "Wolf": [11, 13, 2, 1, 0.25, ["forest", "plains", "hills"], st("40 ft", [12, 15, 12, 3, 12, 6], "1/4", "Bite +4 2d4+2 piercing; a creature hit must make a DC 11 Strength save or be knocked prone.", "Keen Hearing and Smell. Pack Tactics.", "passive Perception 13")],
    "Boar": [11, 11, 0, 1, 0.25, ["forest", "plains"], st("40 ft", [13, 11, 12, 2, 9, 5], "1/4", "Tusk +3 1d6+1 slashing", "Charge: +1d6 if it moves 20 ft straight first. Relentless (once): drops to 1 HP instead of 0 if hit for 7 or less.", "passive Perception 9")],
    "Bandit": [11, 12, 1, 1, 0.125, ["forest", "plains", "hills", "road", "ruins"], st("30 ft", [11, 12, 12, 10, 10, 10], "1/8", "Scimitar +3 1d6+1 slashing\nLight crossbow +3 1d8+1 piercing (80/320)", "", "passive Perception 10", "Common")],
    "Bandit captain": [65, 15, 3, 1, 2, ["road", "ruins", "hills"], st("30 ft", [15, 16, 14, 14, 11, 14], "2", "Multiattack: two Scimitar and one Dagger.\nScimitar +5 1d6+3 slashing\nDagger +5 1d4+3 piercing", "Parry (reaction): +2 AC against one melee hit.", "passive Perception 10", "Common")],
    "Goblin": [7, 15, 2, 1, 0.25, ["forest", "hills", "cave", "ruins"], st("30 ft", [8, 14, 10, 10, 8, 8], "1/4", "Scimitar +4 1d6+2 slashing\nShortbow +4 1d6+2 piercing (80/320)", "Nimble Escape: Disengage or Hide as a bonus action.", "darkvision 60 ft, passive Perception 9", "Common, Goblin")],
    "Kobold": [5, 12, 2, 0.5, 0.125, ["cave", "hills"], st("30 ft", [7, 15, 9, 8, 7, 8], "1/8", "Dagger +4 1d4+2 piercing\nSling +4 1d4+2 bludgeoning", "Sunlight Sensitivity. Pack Tactics.", "darkvision 60 ft, passive Perception 8", "Common, Draconic")],
    "Giant spider": [26, 14, 3, 2, 1, ["forest", "cave", "spiders"], st("30 ft, climb 30 ft", [14, 16, 12, 2, 11, 4], "1", "Bite +5 1d8+3 piercing plus 2d8 poison (DC 11 Con save for half).\nWeb (recharge 5-6) +5 range 30/60: restrained, DC 12 Str to break.", "Spider Climb. Web Sense. Web Walker.", "blindsight 10 ft, darkvision 60 ft, passive Perception 10")],
    "Giant wolf spider": [11, 13, 3, 1, 0.25, ["forest", "cave", "spiders"], st("40 ft, climb 40 ft", [12, 16, 13, 3, 12, 4], "1/4", "Bite +3 1d6+1 piercing plus 2d6 poison (DC 11 Con save for half).", "Spider Climb. Web Sense. Web Walker.", "blindsight 10 ft, darkvision 60 ft, passive Perception 13")],
    "Swarm of bats": [22, 12, 2, 1, 0.25, ["cave"], st("0 ft, fly 30 ft", [5, 15, 10, 2, 12, 4], "1/4", "Bites +4 2d4 piercing (1d4 if at half HP or less).", "Echolocation. Keen Hearing. Swarm.", "blindsight 60 ft, passive Perception 11")],
    "Brown bear": [34, 11, 0, 2, 1, ["forest", "hills"], st("40 ft, climb 30 ft", [19, 10, 16, 2, 13, 7], "1", "Multiattack: Bite and Claws.\nBite +6 1d8+4 piercing\nClaws +6 2d6+4 slashing", "Keen Smell.", "passive Perception 13")],
    "Dire wolf": [37, 14, 2, 2, 1, ["forest", "hills", "plains"], st("50 ft", [17, 15, 15, 3, 12, 7], "1", "Bite +5 2d6+3 piercing; DC 13 Str save or prone.", "Keen Hearing and Smell. Pack Tactics.", "passive Perception 13")],
    "Worg": [26, 13, 1, 2, 0.5, ["forest", "hills", "plains"], st("50 ft", [16, 13, 13, 7, 11, 8], "1/2", "Bite +5 2d6+3 piercing; DC 13 Str save or prone.", "Keen Hearing and Smell.", "darkvision 60 ft, passive Perception 14", "Goblin, Worg")],
    "Hobgoblin": [11, 18, 1, 1, 0.5, ["hills", "road", "ruins"], st("30 ft", [13, 12, 12, 10, 10, 9], "1/2", "Longsword +3 1d8+1 slashing\nLongbow +3 1d8+1 piercing (150/600)", "Martial Advantage: +2d6 once a turn if an ally is next to the target.", "darkvision 60 ft, passive Perception 10", "Common, Goblin")],
    "Bugbear": [27, 16, 2, 1, 1, ["forest", "cave", "hills"], st("30 ft", [15, 14, 13, 8, 11, 9], "1", "Morningstar +4 2d8+2 piercing\nJavelin +4 2d6+2 piercing", "Brute. Surprise Attack: +2d6 on a surprised creature in the first round.", "darkvision 60 ft, passive Perception 10", "Common, Goblin")],
    "Giant frog": [18, 11, 1, 1, 0.25, ["swamp", "water"], st("30 ft, swim 30 ft", [12, 13, 11, 2, 10, 3], "1/4", "Bite +3 1d6+1 piercing, and grappled (escape DC 11); it can swallow a Small target.", "Amphibious. Standing Leap.", "darkvision 30 ft, passive Perception 12")],
    "Lizardfolk": [22, 15, 1, 1, 0.5, ["swamp", "water"], st("30 ft, swim 30 ft", [15, 10, 13, 7, 12, 7], "1/2", "Multiattack: two melee attacks.\nBite +4 1d6+2 piercing\nHeavy club +4 1d6+2 bludgeoning", "Hold Breath (15 minutes).", "passive Perception 13", "Draconic")],
    "Crocodile": [19, 12, 0, 1.5, 0.5, ["swamp", "water"], st("20 ft, swim 30 ft", [15, 10, 13, 2, 10, 5], "1/2", "Bite +4 1d10+2 piercing, and grappled (escape DC 12).", "Hold Breath (15 minutes).", "passive Perception 10")],
    "Ghoul": [22, 12, 2, 1, 1, ["ruins", "cave"], st("30 ft", [13, 15, 10, 7, 10, 6], "1", "Bite +2 2d6+2 piercing\nClaws +4 2d4+2 slashing; DC 10 Con save or paralysed for 1 minute.", "Undead.", "darkvision 60 ft, passive Perception 10", "Common")],
    "Gray ooze": [22, 8, -2, 1, 0.5, ["cave"], st("10 ft, climb 10 ft", [12, 6, 16, 1, 6, 2], "1/2", "Pseudopod +3 1d6+1 bludgeoning plus 2d6 acid; nonmagical metal armour corrodes.", "Amorphous. Corrode Metal. False Appearance.", "blindsight 60 ft, passive Perception 8")],
    "Darkmantle": [22, 11, 1, 0.5, 0.5, ["cave"], st("10 ft, fly 30 ft", [16, 12, 13, 2, 10, 5], "1/2", "Crush +5 1d6+3 bludgeoning; it attaches to the target's head and blinds it.\nDarkness Aura (1/day): 15 ft magical darkness.", "Echolocation. False Appearance.", "blindsight 60 ft, passive Perception 10")],
    "Magmin": [9, 14, 2, 0.5, 0.5, ["lava"], st("30 ft", [7, 15, 12, 8, 11, 10], "1/2", "Touch +4 2d6 fire; the target catches fire (1d6 fire each turn until put out).", "Death Burst: 10 ft, DC 11 Dex save or 2d6 fire. Ignited Illumination.", "darkvision 60 ft, passive Perception 10", "Ignan")],
    "Ochre jelly": [45, 8, -2, 2, 2, ["cave"], st("10 ft, climb 10 ft", [15, 6, 14, 2, 6, 1], "2", "Pseudopod +4 2d6+2 bludgeoning plus 1d6 acid.", "Amorphous. Spider Climb. Split when hit by lightning or slashing.", "blindsight 60 ft, passive Perception 8")],
    "Owlbear": [59, 13, 1, 2, 3, ["forest"], st("40 ft", [20, 12, 17, 3, 12, 7], "3", "Multiattack: Beak and Claws.\nBeak +7 1d10+5 piercing\nClaws +7 2d8+5 slashing", "Keen Sight and Smell.", "darkvision 60 ft, passive Perception 13")],
    "Ogre": [59, 11, -1, 2, 2, ["hills", "cave", "forest"], st("40 ft", [19, 8, 16, 5, 7, 7], "2", "Greatclub +6 2d8+4 bludgeoning\nJavelin +6 2d6+4 piercing", "", "darkvision 60 ft, passive Perception 8", "Common, Giant")],
    "Ettercap": [44, 13, 2, 1, 2, ["forest", "spiders"], st("30 ft, climb 30 ft", [14, 15, 13, 7, 12, 8], "2", "Multiattack: Bite and Claws.\nBite +4 1d8+2 piercing plus 1d8 poison (DC 11 Con or poisoned 1 minute).\nClaws +4 2d4+2 slashing\nWeb (recharge 5-6): restrained, DC 11 Str.", "Spider Climb. Web Sense. Web Walker.", "darkvision 60 ft, passive Perception 13")],
    "Troll": [84, 15, 1, 2, 5, ["forest", "hills", "swamp", "cave"], st("30 ft", [18, 13, 20, 7, 9, 7], "5", "Multiattack: Bite and two Claws.\nBite +7 1d6+4 piercing\nClaw +7 2d6+4 slashing", "Keen Smell. Regeneration 10 HP a turn unless hurt by acid or fire.", "darkvision 60 ft, passive Perception 12", "Giant")],
    "Hill giant": [105, 13, -1, 3, 5, ["hills"], st("40 ft", [21, 8, 19, 5, 9, 6], "5", "Multiattack: two Greatclub.\nGreatclub +8 3d8+5 bludgeoning\nRock +8 3d10+5 bludgeoning (60/240)", "", "passive Perception 12", "Giant")],
  };
  function monster(name) {
    const [mhp, ac, init, size, , , stats] = BEASTS[name];
    return { name, mhp, ac, init, size, c: RED, cat: "enemy", stats };
  }
  // pick monsters for a place: tags say where (forest, cave, swamp...), lvl is the party's level
  function foesFor(G, T, tags, lvl, n) {
    const maxCr = lvl <= 1 ? 0.5 : lvl <= 2 ? 1 : lvl <= 4 ? 2 : lvl <= 6 ? 3 : 5;
    const minCr = lvl >= 5 ? 0.5 : 0;
    if (G && typeof G.monsters === "function") {
      try {
        const got = G.monsters({ cr: [minCr, maxCr], tags, n });
        if (Array.isArray(got) && got.length) return got.slice(0, n).map(m => ({ c: RED, ...m }));
      } catch (e) { /* fall back to ours */ }
    }
    let pool = Object.keys(BEASTS).filter(k => BEASTS[k][4] <= maxCr && BEASTS[k][4] >= minCr && BEASTS[k][5].some(t => tags.includes(t)));
    if (!pool.length) pool = Object.keys(BEASTS).filter(k => BEASTS[k][4] <= maxCr && BEASTS[k][5].some(t => tags.includes(t)));
    if (!pool.length) pool = ["Wolf"];
    // a group: one kind, the count scaled so weak ones come in packs
    const kind = T.pick(pool), cr = BEASTS[kind][4];
    const budget = Math.max(1, lvl) * 0.5 * Math.max(1, n);
    const count = Math.max(1, Math.min(8, Math.round(budget / Math.max(0.25, cr * 2))));
    return Array.from({ length: count }, () => monster(kind));
  }
  function placeGroup(m, T, foes, cx, cy, isFree, note) {
    const spots = [];
    for (let r = 0; r < 4 && spots.length < foes.length; r++)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (spots.length >= foes.length || Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx, y = cy + dy;
        if (m.ok(x, y) && isFree(x, y) && !spots.some(s => s[0] === x && s[1] === y) && !m.tokens.some(t => t.x === x && t.y === y)) spots.push([x, y]);
      }
    const counts = {};
    foes.forEach((f, i) => {
      if (!spots[i]) return;
      counts[f.name] = (counts[f.name] || 0) + 1;
      const many = foes.filter(q => q.name === f.name).length > 1;
      m.tokens.push({ ...f, name: many ? `${f.name} ${counts[f.name]}` : f.name, x: spots[i][0], y: spots[i][1], hidden: true, note: note || "" });
    });
    return spots.length;
  }

  // ---- names for places --------------------------------------------------------------------------
  const ADJ = ["Old", "Grey", "Black", "Mossy", "Broken", "Hollow", "Whispering", "Crooked", "Silent", "Red", "Thorny", "Misty", "Sunken", "Bleak", "Bright"];
  const NOUN = { forest: ["Wood", "Thicket", "Grove", "Weald"], river: ["River", "Brook", "Run", "Water", "Burn"], hill: ["Tor", "Hill", "Knoll", "Crag", "Barrow"],
    ruin: ["Tower", "Keep", "Chapel", "Watchpost", "Hall", "Shrine"], ford: ["Ford", "Crossing", "Bridge"], cave: ["Hollow", "Grotto", "Delve", "Cavern", "Den"],
    swamp: ["Fen", "Mire", "Bog", "Marsh"], lake: ["Mere", "Pool", "Tarn", "Lake"], road: ["Road", "Way", "Track"] };
  const placeName = (T, kind) => `${T.pick(ADJ)} ${T.pick(NOUN[kind])}`;

  const SIZES = { small: [30, 20], medium: [44, 30], large: [60, 40], road: [64, 22] };
  const LEVELS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];

  // =================================================================================================
  // CAVES: cellular-automaton caverns, all joined up, with a way in from outside
  // =================================================================================================
  function makeCave(o, G) {
    const T = tools(G, o);
    const [cols, rows] = SIZES[o.size] || SIZES.medium;
    const theme = o.theme || "natural";
    const m = Grid(cols, rows, ".", T);
    const open = Array(cols * rows).fill(false);
    const at = (x, y) => (x >= 0 && y >= 0 && x < cols && y < rows ? open[y * cols + x] : false);
    // 1. random fill then smooth: more open with the Openness slider
    const fillP = [0.42, 0.46, 0.5, 0.54][o.open | 0];
    for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) open[y * cols + x] = T.R() < fillP;
    for (let it = 0; it < 5; it++) {
      const nx = open.slice();
      for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(x + dx, y + dy)) n++;
        nx[y * cols + x] = n >= 5 || (open[y * cols + x] && n >= 4);
      }
      open.splice(0, open.length, ...nx);
    }
    // 2. find the separate caverns, keep the big ones and tunnel them together
    const regions = [], seen = new Int32Array(cols * rows).fill(-1);
    for (let i = 0; i < open.length; i++) {
      if (!open[i] || seen[i] >= 0) continue;
      const q = [i], cells = [];
      seen[i] = regions.length;
      while (q.length) {
        const c = q.pop(); cells.push(c);
        const x = c % cols, y = (c / cols) | 0;
        for (const [a, b] of m.n4(x, y)) { const j = b * cols + a; if (at(a, b) && seen[j] < 0) { seen[j] = regions.length; q.push(j); } }
      }
      regions.push(cells);
    }
    regions.sort((a, b) => b.length - a.length);
    const keep = regions.filter((r, i) => i === 0 || r.length >= 12);
    for (const r of regions) if (!keep.includes(r)) for (const c of r) open[c] = false;
    const centre = r => { let sx = 0, sy = 0; for (const c of r) { sx += c % cols; sy += (c / cols) | 0; } return [Math.round(sx / r.length), Math.round(sy / r.length)]; };
    const nearestIn = (r, [x, y]) => { let best = r[0], bd = 1e9; for (const c of r) { const d = Math.abs(c % cols - x) + Math.abs(((c / cols) | 0) - y); if (d < bd) { bd = d; best = c; } } return [best % cols, (best / cols) | 0]; };
    const tunnel = (a, b, wide) => {
      for (let [x, y] of wiggle(T, a, b, 0.3)) {
        x = Math.max(1, Math.min(cols - 2, x)); y = Math.max(1, Math.min(rows - 2, y));
        open[y * cols + x] = true;
        if (wide) { if (x + 1 < cols - 1) open[y * cols + x + 1] = true; if (y + 1 < rows - 1) open[(y + 1) * cols + x] = true; }
      }
    };
    const joined = [keep[0]];
    for (const r of keep.slice(1)) {
      const c = centre(r);
      let bestR = joined[0], bd = 1e9;
      for (const j of joined) { const p = nearestIn(j, c); const d = Math.abs(p[0] - c[0]) + Math.abs(p[1] - c[1]); if (d < bd) { bd = d; bestR = j; } }
      tunnel(nearestIn(r, nearestIn(bestR, c)), nearestIn(bestR, c), T.R() < 0.5);
      joined.push(r);
    }
    // 3. the way in: a tunnel from the edge (left by default) to the nearest open square, with daylight outside
    const all = () => { const out = []; for (let i = 0; i < open.length; i++) if (open[i]) out.push(i); return out; };
    const side = T.pick(["left", "bottom", "right", "top"]);
    const ey = side === "left" || side === "right" ? T.ri(3, rows - 4) : side === "top" ? 0 : rows - 1;
    const ex = side === "top" || side === "bottom" ? T.ri(3, cols - 4) : side === "left" ? 0 : cols - 1;
    const inside = nearestIn(all(), [ex, ey]);
    const mouth = [ex, ey];
    for (let [x, y] of wiggle(T, mouth, inside, 0.2)) {
      x = Math.max(0, Math.min(cols - 1, x)); y = Math.max(0, Math.min(rows - 1, y));
      open[y * cols + x] = true;
      const [ax, ay] = side === "left" || side === "right" ? [x, y + 1] : [x + 1, y];
      if (m.ok(ax, ay)) open[ay * cols + ax] = true;
    }
    // 4. floors: stone, with dirt and gravel patches; daylight grass right at the mouth
    const dirt = fbm(T.R, 6), wet = fbm(T.R, 7), deep = fbm(T.R, 5);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (open[y * cols + x]) m.set(x, y, dirt(x, y) > 0.58 ? "d" : "f");
    const dm = (x, y) => Math.abs(x - mouth[0]) + Math.abs(y - mouth[1]);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (open[y * cols + x] && dm(x, y) <= 1) m.set(x, y, "g");
    const free = (x, y) => "fd".includes(m.get(x, y)) && m.free(x, y);
    const wallsAround = (x, y) => m.n8(x, y).filter(([a, b]) => !at(a, b)).length;
    const farFromMouth = (x, y) => dm(x, y) > Math.min(cols, rows) * 0.45;
    // 5. water: pools in the low spots, or an underground stream right through
    const water = o.water | 0, wTile = theme === "volcanic" ? "l" : "s";
    if (water) {
      const lim = [1, 0.74, 0.68, 0.6][water] - (theme === "flooded" ? 0.08 : 0);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++)
        if ("fd".includes(m.get(x, y)) && wet(x, y) > lim && dm(x, y) > 4 && wallsAround(x, y) < 6) m.set(x, y, wTile);
      if (water >= 2 && theme !== "volcanic") {           // a stream that cuts through from one side to the other
        const a = [1, T.ri(2, rows - 3)], b = [cols - 2, T.ri(2, rows - 3)];
        for (const [x, y] of wiggle(T, a, b, 0.45)) if (open[y * cols + x] && dm(x, y) > 3) m.set(x, y, "s");
      }
    }
    if (theme === "volcanic") {                            // lava in the deepest parts as well
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if ("fd".includes(m.get(x, y)) && deep(x, y) > 0.72 && dm(x, y) > 6) m.set(x, y, "l");
    }
    // chasms: a few pits in wide places
    const pits = [0, 1, 2, 4][o.hazards | 0];
    for (let k = 0, tries = 0; k < pits && tries < 200; tries++) {
      const wide = m.cells((t, x, y) => t === "f" && wallsAround(x, y) === 0 && dm(x, y) > 6);
      if (!wide.length) break;
      const [x, y] = T.pick(wide);
      for (const [a, b] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]) if (m.get(a, b) === "f" && wallsAround(a, b) <= 1) m.set(a, b, "p");
      k++;
    }
    // 6. dressing: stalagmites and rubble along the walls, webs in spider caves, a camp in a goblin den
    const clutter = [0, 0.03, 0.06, 0.11][o.clutter | 0];
    for (const [x, y] of T.shuffle(m.cells((t, x, y) => "fd".includes(t)))) {
      if (!free(x, y) || dm(x, y) < 3) continue;
      const w = wallsAround(x, y);
      if (w >= 3 && T.R() < clutter * 2) m.put(T.R() < 0.6 ? "rock" : "rubble", x, y);
      else if (w === 0 && T.R() < clutter * 0.4) m.put("pillar", x, y);
      else if (theme === "spiders" && w >= 2 && T.R() < 0.18) m.put("web", x, y);
    }
    const lvl = +(o.level || 1);
    const tags = ["cave", theme === "spiders" ? "spiders" : theme === "volcanic" ? "lava" : theme === "flooded" ? "water" : "cave"];
    // pockets: open squares far from the mouth with lots of rock round them make good lairs and stashes
    const nook = m.cells((t, x, y) => "fd".includes(t) && wallsAround(x, y) >= 4 && farFromMouth(x, y) && m.free(x, y));
    const roomy = m.cells((t, x, y) => "fd".includes(t) && wallsAround(x, y) === 0 && dm(x, y) > 8);
    const lairs = [];
    if (theme === "goblins" && roomy.length) {
      const [cx, cy] = T.pick(roomy);
      m.put("campfire", cx, cy, { r: 0 });
      for (const [a, b] of T.shuffle(m.n8(cx, cy).map(([a, b]) => [a + (a - cx), b + (b - cy)])).slice(0, 4)) if (free(a, b)) m.put(T.pick(["crate", "barrel", "crate"]), a, b);
      m.label("Goblin camp", cx + 0.5, cy - 1.2, true);
      lairs.push({ x: cx, y: cy, tags: ["cave", "goblins"], name: "Goblin" });
    }
    // encounters
    const groups = [0, 1, 2, 4][o.monsters | 0];
    const spotsUsed = [];
    for (let k = 0; k < groups; k++) {
      const pool = (lairs[k] ? [[lairs[k].x, lairs[k].y]] : roomy.length ? roomy : nook).filter(([x, y]) => !spotsUsed.some(([a, b]) => Math.abs(a - x) + Math.abs(b - y) < 8));
      if (!pool.length) break;
      const [cx, cy] = T.pick(pool);
      spotsUsed.push([cx, cy]);
      const foes = lairs[k] && theme === "goblins"
        ? Array.from({ length: Math.max(2, Math.min(6, lvl + 2)) }, (_, i) => monster(i === 0 && lvl >= 3 ? "Bugbear" : lvl >= 4 && i < 2 ? "Hobgoblin" : "Goblin"))
        : foesFor(G, T, tags, lvl, 1);
      placeGroup(m, T, foes, cx, cy, (x, y) => "fdg".includes(m.get(x, y)) && m.free(x, y), "Hidden until the party sees them. Waiting in the dark.");
    }
    // treasure in the nooks, traps on narrow passages
    const nChest = [0, 1, 2, 4][o.treasure | 0];
    for (const [x, y] of T.shuffle(nook.slice()).slice(0, nChest)) m.put("chest", x, y, { r: 0 });
    const narrow = m.cells((t, x, y) => "fd".includes(t) && m.free(x, y) && dm(x, y) > 5 &&
      ((!at(x - 1, y) && !at(x + 1, y)) || (!at(x, y - 1) && !at(x, y + 1))));
    for (const [x, y] of T.shuffle(narrow).slice(0, [0, 1, 2, 4][o.hazards | 0])) m.put("trap", x, y, { r: 0 });
    // names: the cave, its lake, its camp
    const name = o.name || placeName(T, "cave");
    m.label(name, mouth[0] + (side === "left" ? 3 : side === "right" ? -3 : 0.5), mouth[1] + (side === "top" ? 2.5 : side === "bottom" ? -2 : -1.5));
    const pool = m.cells(t => t === wTile);
    if (pool.length > 18) {
      const [px, py] = pool[Math.floor(pool.length / 2)];
      m.label(theme === "volcanic" ? "Lava pool" : "Underground lake", px + 0.5, py + 0.5, true);
    }
    // the party comes in at the mouth
    const openSq = (x, y) => "gfd".includes(m.get(x, y)) && !m.props.some(p => p.x === x && p.y === y);
    let spawn = null;
    for (const [x, y] of m.cells((t, x, y) => "gfd".includes(t)).sort((a, b) => dm(...a) - dm(...b)))
      if (openSq(x, y) && openSq(x + 1, y) && openSq(x, y + 1) && openSq(x + 1, y + 1)) { spawn = { x, y, w: 2, h: 2 }; break; }
    if (!spawn) spawn = { x: inside[0], y: inside[1], w: 1, h: 1 };
    // walls go round the stone and dirt; the grass at the mouth is open to the sky
    const wl = m.t.map((t, i) => (t === "g" ? "0" : "1")).join("");
    return finish(m, { name: name, wl, spawn, fog: o.fog !== false });
  }

  // =================================================================================================
  // OUTDOORS: forest, plains, hills, swamp or a long stretch of road
  // =================================================================================================
  function makeOutdoor(o, G) {
    const T = tools(G, o);
    const land = o.land || "forest";
    const [cols, rows] = land === "road" ? SIZES.road : SIZES[o.size] || SIZES.medium;
    const m = Grid(cols, rows, "g", T);
    const tree = fbm(T.R, 7), hill = fbm(T.R, 9), mud = fbm(T.R, 5), grit = noise(T.R, 3);
    const water = new Set(), road = new Set(), bridge = new Set(), blocked = new Set();
    const idx = (x, y) => y * cols + x;
    // swamp: pools of water in the low ground
    if (land === "swamp") {
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const v = mud(x, y);
        if (v > 0.6) { m.set(x, y, "s"); water.add(idx(x, y)); } else if (v > 0.52) m.set(x, y, "d");
      }
    }
    // a river right across, or a lake
    const riv = o.river || (land === "swamp" ? "none" : "stream");
    let riverName = null;
    if (riv === "stream" || riv === "river") {
      const wide = riv === "river" ? (cols >= 44 ? 3 : 2) : 1;
      const across = land === "road" ? false : T.R() < 0.5;          // across: top to bottom, else left to right
      const a = across ? [T.ri(Math.floor(cols * 0.25), Math.floor(cols * 0.75)), -1] : [-1, T.ri(Math.floor(rows * 0.25), Math.floor(rows * 0.75))];
      const b = across ? [T.ri(Math.floor(cols * 0.25), Math.floor(cols * 0.75)), rows] : [cols, T.ri(Math.floor(rows * 0.25), Math.floor(rows * 0.75))];
      if (land === "road") { a[1] = -1; a[0] = T.ri(8, cols - 9); b[1] = rows; b[0] = a[0] + T.ri(-6, 6); }
      const line = wiggle(T, a, b, 0.42);
      for (const [x, y] of line) for (let d = 0; d < wide; d++) {
        const [px, py] = across || land === "road" ? [x + d, y] : [x, y + d];
        if (m.ok(px, py)) { m.set(px, py, "s"); water.add(idx(px, py)); }
      }
      for (const i of water) for (const [a2, b2] of m.n4(i % cols, (i / cols) | 0))   // muddy banks here and there
        if (m.ok(a2, b2) && m.get(a2, b2) === "g" && grit(a2, b2) > 0.6) m.set(a2, b2, "d");
      riverName = placeName(T, "river");
      const mid = line[Math.floor(line.length * 0.3)];
      if (mid) m.label(riverName, Math.max(2, Math.min(cols - 2, mid[0] + 2.5)), Math.max(1, Math.min(rows - 1, mid[1] + 0.5)));
    } else if (riv === "lake") {
      const cx = T.ri(Math.floor(cols * 0.3), Math.floor(cols * 0.7)), cy = T.ri(Math.floor(rows * 0.3), Math.floor(rows * 0.7));
      const rx = Math.max(3, cols * 0.16), ry = Math.max(3, rows * 0.18);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        if (d < 1 - (mud(x, y) - 0.5) * 0.9) { m.set(x, y, "s"); water.add(idx(x, y)); }
      }
      m.label(placeName(T, "lake"), cx + 0.5, cy + 0.5);
    }
    // a road from one edge to the other, crossing the water on a bridge (or a ford on a track)
    const rd = o.road || (land === "road" ? "road" : "track");
    let roadLine = null;
    if (rd !== "none") {
      const wide = rd === "road" ? 2 : 1;
      const a = [-1, T.ri(Math.floor(rows * 0.3), Math.floor(rows * 0.7))], b = [cols, T.ri(Math.floor(rows * 0.3), Math.floor(rows * 0.7))];
      if (land !== "road" && T.R() < 0.35) { a[0] = T.ri(Math.floor(cols * 0.2), Math.floor(cols * 0.8)); a[1] = -1; }
      roadLine = wiggle(T, a, b, 0.18).map(([x, y]) => [Math.max(0, Math.min(cols - 1, x)), Math.max(0, Math.min(rows - 1, y))]);
      let crossed = false;
      for (const [x, y] of roadLine) for (let d = 0; d < wide * wide; d++) {
        const px = x + (d >> 1), py = y + (d & 1);
        if (!m.ok(px, py)) continue;
        if (water.has(idx(px, py))) {
          if (rd === "road" || riv === "river" || riv === "lake") { m.set(px, py, "o"); bridge.add(idx(px, py)); }
          else m.set(px, py, "d");                               // a shallow ford
          crossed = true;
        } else if (m.get(px, py) !== "o") m.set(px, py, "d");
        road.add(idx(px, py));
      }
      if (crossed && bridge.size) {
        const [bx, by] = (() => { const i = [...bridge][Math.floor(bridge.size / 2)]; return [i % cols, (i / cols) | 0]; })();
        m.label(riverName ? `${riverName.split(" ")[0]} ${T.pick(["Bridge", "Crossing"])}` : "Old bridge", bx + 0.5, Math.max(0.5, by - 1));
      } else if (crossed) {
        const i = [...road].find(i => water.has(i));
        if (i != null) m.label("Ford", (i % cols) + 0.5, Math.max(0.5, ((i / cols) | 0) - 1));
      }
    }
    if (land === "road" && roadLine) { const p = roadLine[Math.floor(roadLine.length * 0.7)]; m.label(`The ${placeName(T, "road")}`, p[0] + 0.5, Math.max(0.5, p[1] - 1)); }
    const nearRoad = (x, y, r = 1) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (road.has(idx(x + dx, y + dy)) && m.ok(x + dx, y + dy)) return true; return false; };
    // ruins: broken walls, a floor of old flagstones, pillars and rubble
    const ruins = [0, 1, 2, 3][o.ruins | 0], ruinBoxes = [];
    for (let k = 0, tries = 0; k < ruins && tries < 300; tries++) {
      const w = T.ri(5, 9), h = T.ri(4, 7), x = T.ri(1, cols - w - 1), y = T.ri(1, rows - h - 1);
      let bad = false;
      for (let yy = y - 1; yy <= y + h && !bad; yy++) for (let xx = x - 1; xx <= x + w && !bad; xx++)
        if (water.has(idx(xx, yy)) || road.has(idx(xx, yy)) || nearRoad(xx, yy, 1)) bad = true;
      if (bad || ruinBoxes.some(r => x < r.x + r.w + 3 && x + w + 3 > r.x && y < r.y + r.h + 3 && y + h + 3 > r.y)) continue;
      const round = T.R() < 0.3 && w >= 6 && h >= 6;
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
        const edge = round
          ? Math.abs(Math.hypot((xx + 0.5 - x - w / 2) / (w / 2), (yy + 0.5 - y - h / 2) / (h / 2)) - 0.85) < 0.2
          : xx === x || yy === y || xx === x + w - 1 || yy === y + h - 1;
        const insideR = round ? Math.hypot((xx + 0.5 - x - w / 2) / (w / 2), (yy + 0.5 - y - h / 2) / (h / 2)) < 0.7 : !edge;
        if (edge) {
          if (T.R() < 0.62) { m.set(xx, yy, "w", false); blocked.add(idx(xx, yy)); }
          else { m.set(xx, yy, "f", true); if (T.R() < 0.5) m.put("rubble", xx, yy); }
        } else if (insideR) m.set(xx, yy, grit(xx, yy) > 0.65 ? "g" : "f", true);
      }
      ruinBoxes.push({ x, y, w, h });
      const cx = x + (w >> 1), cy = y + (h >> 1);
      const inner = m.cells((t, a, b) => t === "f" && a > x && b > y && a < x + w - 1 && b < y + h - 1 && m.free(a, b));
      const feature = T.pick(["statue", "altar", "well", "pillar"]);
      if (m.get(cx, cy) === "f") m.put(feature, cx, cy, { r: 0 });
      for (const [a, b] of T.shuffle(inner).slice(0, Math.max(1, (inner.length / 6) | 0))) m.put(T.pick(["rubble", "rubble", "pillar", "rock"]), a, b);
      if (o.treasure | 0) { const spot = inner.find(([a, b]) => m.free(a, b)); if (spot) m.put("chest", spot[0], spot[1], { r: 0 }); }
      const nm = `${placeName(T, "ruin")} ruins`.replace(/^(\w+) (\w+) ruins$/, (s, a2, b2) => `Ruined ${b2.toLowerCase()}`);
      m.label(T.R() < 0.5 ? nm : `The ${placeName(T, "ruin")}`, cx + 0.5, Math.max(0.5, y - 0.6));
      k++;
    }
    const inRuin = (x, y) => ruinBoxes.some(r => x >= r.x - 1 && y >= r.y - 1 && x <= r.x + r.w && y <= r.y + r.h);
    // hills: rocky high ground with bare earth on the tops
    const hills = o.hills == null ? (land === "hills" ? 3 : land === "plains" ? 1 : 1) : o.hills | 0;
    const hv = []; for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) hv.push(hill(x, y));
    hv.sort((a, b) => b - a);                          // the highest tenth / fifth / third of the land is hill
    const hillTop = hills ? hv[Math.floor(hv.length * [0, 0.1, 0.2, 0.32][hills])] : 2;
    const hillLabels = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const v = hill(x, y), i = idx(x, y);
      if (v < hillTop || water.has(i) || road.has(i) || inRuin(x, y)) continue;
      const up = (v - hillTop) / Math.max(0.01, hv[0] - hillTop);     // 0 at the foot, 1 on the very top
      if (up > 0.45 && m.get(x, y) === "g") m.set(x, y, "d");
      if (T.R() < 0.06 + up * 0.35) m.put("rock", x, y);
      if (up > 0.6 && !hillLabels.some(([a, b]) => Math.hypot(a - x, b - y) < 14)) hillLabels.push([x, y]);
    }
    for (const [x, y] of hillLabels.slice(0, 3)) m.label(placeName(T, "hill"), x + 0.5, y + 0.5);
    // a camp by the road: a fire, some crates, maybe bandits
    const camps = [0, 0, 1, 2][o.camps == null ? 2 : o.camps | 0];
    const campSpots = [];
    for (let k = 0, tries = 0; k < camps && tries < 300; tries++) {
      const x = T.ri(3, cols - 4), y = T.ri(3, rows - 4);
      if (!nearRoad(x, y, 3) && roadLine) continue;
      if (nearRoad(x, y, 1) || water.has(idx(x, y)) || inRuin(x, y) || !m.free(x, y) || campSpots.some(([a, b]) => Math.hypot(a - x, b - y) < 12)) continue;
      m.put("campfire", x, y, { r: 0 });
      for (const [a, b] of T.shuffle([[x - 2, y], [x + 2, y], [x, y - 2], [x, y + 2], [x - 1, y + 2], [x + 2, y - 1]]).slice(0, 3))
        if (m.ok(a, b) && !water.has(idx(a, b)) && !road.has(idx(a, b))) m.put(T.pick(["crate", "barrel", "chest"]), a, b);
      campSpots.push([x, y]);
      k++;
    }
    // trees, bushes and rocks everywhere that's still open
    const dens = o.trees == null ? 2 : o.trees | 0;
    const base = { forest: 0.36, plains: 0.05, hills: 0.1, swamp: 0.12, road: 0.2 }[land] * [0.25, 0.6, 1, 1.5][dens];
    const clear = new Set();                                         // a glade or two in a forest
    if (land === "forest") for (let k = 0; k < Math.max(1, cols * rows / 500); k++) {
      const cx = T.ri(4, cols - 5), cy = T.ri(4, rows - 5), r = T.ri(2, 4);
      for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) <= r) clear.add(idx(x, y));
    }
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = idx(x, y);
      if (water.has(i) || road.has(i) || inRuin(x, y) || !m.free(x, y) || clear.has(i)) continue;
      if (campSpots.some(([a, b]) => Math.hypot(a - x, b - y) < 3)) continue;
      const near = nearRoad(x, y, 1);
      const p = base * (0.25 + tree(x, y) * 1.6) * (near ? 0.15 : 1);
      const r = T.R();
      if (r < p) m.put("tree", x, y);
      else if (r < p * (land === "swamp" ? 2.2 : 1.35)) m.put("bush", x, y);
      else if (r < p * 1.35 + 0.006) m.put("rock", x, y);
    }
    if (land === "forest" || land === "road") m.label(placeName(T, "forest"), cols * 0.75, rows * 0.2, false);
    if (land === "swamp") m.label(placeName(T, "swamp"), cols / 2, rows * 0.15);
    // traps and treasure off the beaten path
    const offPath = m.cells((t, x, y) => (t === "g" || t === "d") && m.free(x, y) && !road.has(idx(x, y)) && !nearRoad(x, y, 2));
    const pathCells = [...road].filter(i => !bridge.has(i)).map(i => [i % cols, (i / cols) | 0]).filter(([x, y]) => m.free(x, y));
    const nTraps = [0, 1, 2, 4][o.hazards | 0];
    for (const [x, y] of T.shuffle(pathCells).slice(0, Math.ceil(nTraps / 2))) m.put("trap", x, y, { r: 0 });
    for (const [x, y] of T.shuffle(offPath.slice()).slice(0, Math.floor(nTraps / 2))) m.put("trap", x, y, { r: 0 });
    for (const [x, y] of T.shuffle(offPath.slice()).slice(0, [0, 1, 1, 3][o.treasure | 0])) m.put("chest", x, y, { r: 0 });
    // encounters: at the camps, by the water, or lurking in the trees
    const lvl = +(o.level || 1);
    const groups = [0, 1, 2, 3][o.monsters | 0];
    const tags = [land === "road" ? "road" : land, ...(riv !== "none" ? ["water"] : []), ...(ruins ? ["ruins"] : [])];
    const used = [];
    for (let k = 0; k < groups; k++) {
      let spot = campSpots[k];
      if (!spot) {
        const pool = offPath.filter(([x, y]) => m.free(x, y) && !used.some(([a, b]) => Math.hypot(a - x, b - y) < 10));
        if (!pool.length) break;
        spot = T.pick(pool);
      }
      used.push(spot);
      const foes = campSpots[k] ? Array.from({ length: Math.max(2, Math.min(6, lvl + 2)) }, (_, i) => monster(i === 0 && lvl >= 3 ? "Bandit captain" : "Bandit"))
        : foesFor(G, T, tags, lvl, 1);
      placeGroup(m, T, foes, spot[0] + (campSpots[k] ? 1 : 0), spot[1], (x, y) => !water.has(idx(x, y)) && m.free(x, y),
        campSpots[k] ? "Camped by the road. They might talk first if the party looks tough." : "Hidden in the wild until spotted.");
    }
    // the party arrives at the start of the road (or the west edge)
    const s = roadLine && roadLine.length ? roadLine[0] : [0, rows >> 1];
    const spawn = { x: Math.max(0, Math.min(cols - 2, s[0])), y: Math.max(0, Math.min(rows - 2, s[1])), w: 2, h: 2 };
    for (let y = spawn.y; y < spawn.y + 2; y++) for (let x = spawn.x; x < spawn.x + 2; x++) {   // clear the arrival spot
      const k = m.props.findIndex(p => p.x === x && p.y === y && p.k !== "trap"); if (k >= 0) { m.props.splice(k, 1); m.taken.delete(idx(x, y)); }
      if (water.has(idx(x, y))) m.set(x, y, "d");
    }
    // open air everywhere, except the ruin walls
    const wl = m.t.map(t => (t === "w" ? "1" : "0")).join("");
    const title = { forest: "Forest", plains: "Open country", hills: "The hills", swamp: "Swamp", road: "On the road" }[land];
    return finish(m, { name: o.name || title, wl, spawn, fog: !!o.fog });
  }

  function finish(m, { name, wl, spawn, fog }) {
    const sc = {
      key: "wild1", name, cols: m.cols, rows: m.rows, tiles: m.t.join(""), wl,
      props: m.props, locked: m.locked, labels: m.labels, tokens: m.tokens, trig: m.trig, spawn, fog,
    };
    return { scenes: [sc] };
  }

  const AMOUNT = ["None", "A few", "Some", "Lots"];
  const caveDef = {
    id: "cave", name: "Cave", icon: "mountain",
    fields: [
      { k: "size", name: "Size", type: "select", values: ["small", "medium", "large"], labels: ["Small (30 × 20)", "Medium (44 × 30)", "Large (60 × 40)"], def: "medium" },
      { k: "theme", name: "Kind of cave", type: "select", values: ["natural", "spiders", "goblins", "flooded", "volcanic"], labels: ["Natural caverns", "Spider nest", "Goblin den", "Flooded grotto", "Volcanic"], def: "natural" },
      { k: "level", name: "Party level", type: "select", values: LEVELS, labels: LEVELS, def: "1" },
      { k: "open", name: "Openness", type: "range", values: [0, 1, 2, 3], labels: ["Twisty tunnels", "Narrow", "Normal", "Big caverns"], def: 2 },
      { k: "water", name: "Water (lava if volcanic)", type: "range", values: [0, 1, 2, 3], labels: AMOUNT, def: 1 },
      { k: "monsters", name: "Monsters", type: "range", values: [0, 1, 2, 3], labels: AMOUNT, def: 2 },
      { k: "treasure", name: "Treasure", type: "range", values: [0, 1, 2, 3], labels: AMOUNT, def: 1 },
      { k: "hazards", name: "Traps and chasms", type: "range", values: [0, 1, 2, 3], labels: AMOUNT, def: 1 },
      { k: "clutter", name: "Rocks and rubble", type: "range", values: [0, 1, 2, 3], labels: AMOUNT, def: 2 },
      { k: "fog", name: "Fog of war", type: "check", def: true },
    ],
    make: (opts, G) => makeCave(fill(caveDef, opts), G),
  };
  const wildDef = {
    id: "wild", name: "Outdoors (forest, hills, rivers, roads)", icon: "trees",
    fields: [
      { k: "land", name: "Land", type: "select", values: ["forest", "plains", "hills", "swamp", "road"], labels: ["Forest", "Open plains", "Hills", "Swamp", "A long stretch of road (64 × 22)"], def: "forest" },
      { k: "size", name: "Size", type: "select", values: ["small", "medium", "large"], labels: ["Small (30 × 20)", "Medium (44 × 30)", "Large (60 × 40)"], def: "medium" },
      { k: "level", name: "Party level", type: "select", values: LEVELS, labels: LEVELS, def: "1" },
      { k: "river", name: "Water", type: "select", values: ["none", "stream", "river", "lake"], labels: ["None", "A stream", "A river (with a bridge)", "A lake"], def: "stream" },
      { k: "road", name: "Road", type: "select", values: ["none", "track", "road"], labels: ["None", "A dirt track", "A road"], def: "track" },
      { k: "trees", name: "Trees", type: "range", values: [0, 1, 2, 3], labels: ["Sparse", "Light", "Normal", "Dense"], def: 2 },
      { k: "hills", name: "Hills and rocks", type: "range", values: [0, 1, 2, 3], labels: AMOUNT, def: 1 },
      { k: "ruins", name: "Ruins", type: "range", values: [0, 1, 2, 3], labels: ["None", "One", "Two", "Three"], def: 1 },
      { k: "camps", name: "Camps", type: "range", values: [0, 1, 2, 3], labels: ["None", "None", "One", "Two"], def: 2 },
      { k: "monsters", name: "Monsters", type: "range", values: [0, 1, 2, 3], labels: AMOUNT, def: 1 },
      { k: "treasure", name: "Treasure", type: "range", values: [0, 1, 2, 3], labels: AMOUNT, def: 1 },
      { k: "hazards", name: "Traps", type: "range", values: [0, 1, 2, 3], labels: AMOUNT, def: 1 },
      { k: "fog", name: "Fog of war", type: "check", def: false },
    ],
    make: (opts, G) => makeOutdoor(fill(wildDef, opts), G),
  };
  // fill in any option the dialog didn't send, so make() works with just a seed
  function fill(def, opts) {
    const o = { ...(opts || {}) };
    for (const f of def.fields) if (o[f.k] === undefined || o[f.k] === "") o[f.k] = f.def;
    for (const f of def.fields) if (f.type === "range") o[f.k] = +o[f.k];
    return o;
  }

  const api = { caveDef, wildDef, makeCave, makeOutdoor, BEASTS };
  if (typeof window !== "undefined") {
    window.ACEWild = api;
    if (window.ACEGen && typeof window.ACEGen.add === "function") { window.ACEGen.add(caveDef); window.ACEGen.add(wildDef); }
  }
  if (typeof module !== "undefined") module.exports = api;
})();

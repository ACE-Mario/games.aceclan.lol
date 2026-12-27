// ACE Tabletop map generators: the shared part. Each generator is its own file in this folder (dungeon.js,
// town.js, wild.js) and calls ACEGen.add({...}). This file loads them, gives them helpers (a seeded random,
// a grid, SRD monsters, encounter maths), and shows the "Generate" window in the map maker. A generator's
// result goes to the server in one "gen_add" action, which adds the scenes (or replaces this scene's map).
//
// A generator:  ACEGen.add({ id, name, icon, blurb, fields: [{ k, name, type: "range"|"select"|"check"|"text"|"number",
//   values, labels, min, max, def, help }], make(opts, G) -> result (or a Promise of one) })
// A result:     { scenes: [{ key, name, cols, rows, tiles, wl, fog, spawn: {x,y,w,h},
//                 props: [{k,x,y,r,hidden,name,text,dm,to: sceneKey,open,loot}], locked: ["x,y"], keys: {"x,y": itemKey},
//                 labels: [{x,y,text,dm}], tokens: [{key,name,x,y,c,cat,size,mhp,ac,init,speed,hidden,note,stats,model,icon}],
//                 trig: [{name,when,do,who,once,ask,text,x,y,w,h,tok,to: sceneKey,items: [itemKey],tgt: {x,y,w,h}}] }],
//                 items: [{key,name,text,kind}], notes: [{title,text,shared}], marks: [{name,text,x,y,shown,sc: sceneKey}],
//                 summary: "one line for the window", done: "what to tell the DM once it's added" }
// Tiles: . rock, f stone, o wood, g grass, d dirt, s water, l lava, p pit, w wall, D door, S secret door, h hidden wall.
(() => {
  "use strict";
  const GENS = [];
  const FILES = ["dungeon", "town", "wild"];        // missing files are skipped
  const here = (document.currentScript && document.currentScript.src) || "";
  const ver = (here.match(/\?v=([^&]+)/) || [])[1] || "1";
  for (const f of FILES) {
    const el = document.createElement("script");
    el.src = here.replace(/core\.js.*$/, `${f}.js?v=${ver}`);
    el.async = false;
    el.onerror = () => el.remove();
    document.head.append(el);
  }

  // ---- Seeded random -------------------------------------------------------------------------
  function hashStr(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return (h ^= h >>> 16) >>> 0; };
  }
  function rngFrom(seed) {
    let a = hashStr(String(seed))();
    return () => {                                  // mulberry32
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const WORDS = ["ash", "bone", "candle", "dusk", "ember", "fern", "gloom", "hollow", "iron", "jade", "kettle", "lantern", "moss",
    "night", "owl", "pale", "quill", "raven", "salt", "thorn", "umber", "vault", "wick", "yew", "zinc"];
  const newSeed = () => `${WORDS[Math.floor(Math.random() * WORDS.length)]}-${WORDS[Math.floor(Math.random() * WORDS.length)]}-${Math.floor(Math.random() * 900 + 100)}`;

  // ---- Helpers a generator gets as G -----------------------------------------------------------
  function helpers(seed, pool) {
    const R = rngFrom(seed);
    const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
    const pick = a => a[Math.floor(R() * a.length)];
    const chance = p => R() < p;
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const weighted = list => { const tot = list.reduce((n, [, w]) => n + w, 0); let r = R() * tot; for (const [v, w] of list) if ((r -= w) <= 0) return v; return list[list.length - 1][0]; };
    function grid(cols, rows, fill = ".") {
      const T = Array(cols * rows).fill(fill), W = Array(cols * rows).fill("1");
      const ok = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
      const g = {
        cols, rows, T, W, props: [], taken: new Set(),
        ok, i: (x, y) => y * cols + x,
        get: (x, y) => (ok(x, y) ? T[y * cols + x] : "."),
        set: (x, y, t, walls) => { if (ok(x, y)) { T[y * cols + x] = t; if (walls !== undefined) W[y * cols + x] = walls ? "1" : "0"; } },
        fill: (x, y, w, h, t, walls) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) g.set(xx, yy, t, walls); },
        near4: (x, y, f) => [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => f(g.get(x + dx, y + dy), x + dx, y + dy)),
        near8: (x, y, f) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && f(g.get(x + dx, y + dy), x + dx, y + dy)) return true; return false; },
        free: (x, y) => ok(x, y) && "fogd".includes(g.get(x, y)) && !g.taken.has(y * cols + x),
        put: (k, x, y, extra = {}) => {
          if (!ok(x, y) || g.taken.has(y * cols + x)) return null;
          g.taken.add(y * cols + x);
          const pr = { k, x, y, r: 0, ...extra };
          g.props.push(pr);
          return pr;
        },
        // squares reachable from (x, y) without going through `stop` tiles (rock and walls always stop)
        flood(x, y, stop = "") {
          const seen = new Set(), q = [[x, y]];
          seen.add(y * cols + x);
          while (q.length) {
            const [cx, cy] = q.pop();
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
              const nx = cx + dx, ny = cy + dy, k = ny * cols + nx;
              if (!ok(nx, ny) || seen.has(k)) continue;
              const t = T[k];
              if (".whH".includes(t) || stop.includes(t)) continue;
              seen.add(k);
              q.push([nx, ny]);
            }
          }
          return seen;
        },
        out: () => ({ cols, rows, tiles: T.join(""), wl: W.join("") }),
      };
      return g;
    }
    const noise = (scale = 8) => {                  // smooth value noise, 0..1
      const N = new Map(), v = (x, y) => { const k = x + "," + y; if (!N.has(k)) N.set(k, R()); return N.get(k); };
      const sm = t => t * t * (3 - 2 * t);
      return (x, y) => {
        const fx = x / scale, fy = y / scale, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
        const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * tx, b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * tx;
        return a + (b - a) * ty;
      };
    };
    return { seed, rng: R, R, ri, pick, chance, shuffle, weighted, grid, noise, pool, ...ENC, name: namer(R), monsters: q => monstersFor(pool, q) };
  }

  // ---- Names -----------------------------------------------------------------------------------
  function namer(R) {
    const pick = a => a[Math.floor(R() * a.length)];
    const A = ["Al", "Bran", "Cor", "Dar", "El", "Fen", "Gar", "Hal", "Is", "Jor", "Kel", "Lor", "Mar", "Nor", "Os", "Per", "Quin", "Ros", "Sel", "Tam", "Ul", "Vel", "Wen", "Yor"];
    const B = ["a", "ec", "ia", "in", "is", "o", "ric", "wyn", "eth", "an", "mund", "ra", "ard", "ella", "ius", "ow"];
    return () => pick(A) + pick(B);
  }

  // ---- Encounter maths (SRD 5.1) -----------------------------------------------------------------
  const THRESH = [null, [25, 50, 75, 100], [50, 100, 150, 200], [75, 150, 225, 400], [125, 250, 375, 500], [250, 500, 750, 1100],
    [300, 600, 900, 1400], [350, 750, 1100, 1700], [450, 900, 1400, 2100], [550, 1100, 1600, 2400], [600, 1200, 1900, 2800],
    [800, 1600, 2400, 3600], [1000, 2000, 3000, 4500], [1100, 2200, 3400, 5100], [1250, 2500, 3800, 5700], [1400, 2800, 4300, 6400],
    [1600, 3200, 4800, 7200], [2000, 3900, 5900, 8800], [2100, 4200, 6300, 9500], [2400, 4900, 7300, 10900], [2800, 5700, 8500, 12700]];
  const CR_XP = { 0: 10, 0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900,
    11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000, 22: 41000,
    23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000, 28: 120000, 29: 135000, 30: 155000 };
  const DIFFS = ["easy", "medium", "hard", "deadly"];
  const mult = n => (n <= 1 ? 1 : n === 2 ? 1.5 : n <= 6 ? 2 : n <= 10 ? 2.5 : n <= 14 ? 3 : 4);
  const crText = c => (c === 0.125 ? "1/8" : c === 0.25 ? "1/4" : c === 0.5 ? "1/2" : String(c));
  const ENC = {
    THRESH, CR_XP, DIFFS, mult, crText,
    budget: (lvl, party, diff) => THRESH[Math.max(1, Math.min(20, lvl))][Math.max(0, DIFFS.indexOf(diff))] * party,
    // Monsters for a fight worth about `budget` XP (adjusted for numbers) from `list`. Returns [{m, n}] or [].
    fight(R, list, budget, opts = {}) {
      const maxN = opts.max || 8, out = [];
      const fits = list.filter(m => m.xp * mult(1) <= budget * 1.05 && m.xp >= budget / (maxN * mult(maxN)) * 0.5);
      if (!fits.length) return [];
      for (let tries = 0; tries < 40; tries++) {
        const lead = fits[Math.floor(R() * fits.length)];
        let n = Math.max(1, Math.floor(budget / lead.xp));
        while (n > 1 && lead.xp * n * mult(n) > budget * 1.05) n--;
        if (n > maxN) continue;
        const adj = lead.xp * n * mult(n);
        if (adj < budget * 0.55) continue;
        out.push({ m: lead, n });
        // sometimes a leader with fewer followers of something weaker
        if (n >= 3 && R() < 0.45) {
          const weaker = fits.filter(m => m.xp < lead.xp && m.xp >= lead.xp / 8 && (!opts.same || opts.same(m, lead)));
          if (weaker.length) {
            const f = weaker[Math.floor(R() * weaker.length)];
            out[0].n = 1;
            let k = 1;
            while (k < maxN - 1 && (lead.xp + f.xp * k) * mult(k + 1) <= budget * 1.05) k++;
            if ((lead.xp + f.xp * (k - 1)) * mult(k) <= budget * 1.05 && k > 1) out.push({ m: f, n: k - 1 });
            else out[0].n = n;                       // no room for followers after all: keep the group as it was
          }
        }
        return out;
      }
      const m = fits.reduce((a, b) => (b.xp > a.xp ? b : a));
      return [{ m, n: 1 }];
    },
    xpOf: group => { const n = group.reduce((a, g) => a + g.n, 0), raw = group.reduce((a, g) => a + g.m.xp * g.n, 0); return { raw, adj: Math.round(raw * mult(n)), n }; },
  };

  // ---- Monsters: the SRD library (srd/srd.js) when it's there, else a short built-in list -------------
  // Each: { name, cr, xp, hp, ac, size, dex, type, speed, stats, model, c }
  const FALLBACK = [
    // name, cr, hp, ac, dex, size, type, speed, attack
    ["Rat", 0, 1, 10, 0, 0.5, "beast", 20, "Bite +0 1 piercing"], ["Bat", 0, 1, 12, 2, 0.5, "beast", 30, "Bite +0 1 piercing"],
    ["Crawling hand", 0, 2, 12, 2, 0.5, "undead", 20, "Claw +3 1d4+1 bludgeoning"],
    ["Kobold", 0.125, 5, 12, 2, 1, "humanoid", 30, "Dagger +4 1d4+2 piercing\nSling +4 1d4+2 bludgeoning"],
    ["Giant rat", 0.125, 7, 12, 2, 1, "beast", 30, "Bite +4 1d4+2 piercing"], ["Stirge", 0.125, 2, 14, 3, 0.5, "beast", 10, "Blood drain +5 1d4+3 piercing, attaches"],
    ["Cultist", 0.125, 9, 12, 1, 1, "humanoid", 30, "Scimitar +3 1d6+1 slashing"], ["Bandit", 0.125, 11, 12, 1, 1, "humanoid", 30, "Scimitar +3 1d6+1 slashing\nLight crossbow +3 1d8+1 piercing"],
    ["Goblin", 0.25, 7, 15, 2, 1, "humanoid", 30, "Scimitar +4 1d6+2 slashing\nShortbow +4 1d6+2 piercing"],
    ["Skeleton", 0.25, 13, 13, 2, 1, "undead", 30, "Shortsword +4 1d6+2 piercing\nShortbow +4 1d6+2 piercing"],
    ["Zombie", 0.25, 22, 8, -2, 1, "undead", 20, "Slam +3 1d6+1 bludgeoning"], ["Giant bat", 0.25, 22, 13, 3, 2, "beast", 60, "Bite +4 1d6+2 piercing"],
    ["Giant centipede", 0.25, 4, 13, 2, 1, "beast", 30, "Bite +4 1d4+2 piercing, Con DC 11 or poisoned"],
    ["Swarm of rats", 0.25, 24, 10, 0, 1, "beast", 30, "Bites +2 2d6 piercing"], ["Swarm of bats", 0.25, 22, 12, 2, 1, "beast", 30, "Bites +4 2d4 piercing"],
    ["Wolf", 0.25, 11, 13, 2, 1, "beast", 40, "Bite +4 2d4+2 piercing, Str DC 11 or prone"],
    ["Magma mephit", 0.5, 22, 11, 1, 1, "elemental", 30, "Claws +3 1d4+1 slashing + 1d4 fire\nFire breath DC 11 2d6 fire"],
    ["Steam mephit", 0.25, 21, 10, 0, 1, "elemental", 30, "Claws +2 1d4 slashing + 1d4 fire"],
    ["Hobgoblin", 0.5, 11, 18, 1, 1, "humanoid", 30, "Longsword +3 1d8+1 slashing"], ["Orc", 0.5, 15, 13, 1, 1, "humanoid", 30, "Greataxe +5 1d12+3 slashing"],
    ["Shadow", 0.5, 16, 12, 2, 1, "undead", 40, "Strength drain +4 2d6+2 necrotic, Str -1d4"], ["Thug", 0.5, 32, 11, 0, 1, "humanoid", 30, "Mace +4 1d6+2 bludgeoning (x2)"],
    ["Gray ooze", 0.5, 22, 8, -2, 1, "ooze", 10, "Pseudopod +3 1d6+1 bludgeoning + 2d6 acid"], ["Darkmantle", 0.5, 22, 11, 1, 1, "monstrosity", 10, "Crush +5 1d6+3 bludgeoning, attaches"],
    ["Magmin", 0.5, 9, 14, 2, 1, "elemental", 30, "Touch +4 2d6 fire\nDeath burst 2d6 fire DC 11"], ["Worg", 0.5, 26, 13, 1, 2, "monstrosity", 50, "Bite +5 2d6+3 piercing"],
    ["Bugbear", 1, 27, 16, 2, 1, "humanoid", 30, "Morningstar +4 2d8+2 piercing"], ["Ghoul", 1, 22, 12, 2, 1, "undead", 30, "Claws +4 2d4+2 slashing, Con DC 10 or paralysed"],
    ["Giant spider", 1, 26, 14, 3, 2, "beast", 30, "Bite +5 1d8+3 piercing + 2d8 poison\nWeb DC 12 restrained"],
    ["Animated armor", 1, 33, 18, 0, 1, "construct", 25, "Slam +4 1d6+2 bludgeoning (x2)"], ["Wererat", 2, 33, 12, 2, 1, "humanoid", 30, "Bite +4 1d4+2 piercing\nShortsword +4 1d6+2 piercing"],
    ["Ghast", 2, 36, 13, 3, 1, "undead", 30, "Claws +5 2d6+3 slashing, Con DC 10 or paralysed"], ["Cult fanatic", 2, 33, 13, 2, 1, "humanoid", 30, "Dagger +4 1d4+2 (x2)\nSpells: hold person, spiritual weapon"],
    ["Ochre jelly", 2, 45, 8, -2, 2, "ooze", 10, "Pseudopod +4 2d6+2 bludgeoning + 1d6 acid"], ["Ogre", 2, 59, 11, -1, 2, "giant", 40, "Greatclub +6 2d8+4 bludgeoning"],
    ["Gargoyle", 2, 52, 15, 0, 1, "elemental", 30, "Bite +4 1d6+2\nClaws +4 1d6+2"], ["Bandit captain", 2, 65, 15, 3, 1, "humanoid", 30, "Scimitar +5 1d6+3 (x2), dagger +5 1d4+3"],
    ["Grick", 2, 27, 14, 2, 1, "monstrosity", 30, "Tentacles +4 2d6+2 slashing\nBeak +4 1d6+2 piercing"], ["Crocodile", 0.5, 19, 12, 0, 2, "beast", 20, "Bite +4 1d10+2 piercing, grappled"],
    ["Wight", 3, 45, 14, 2, 1, "undead", 30, "Longsword +4 1d8+2 (x2)\nLife drain +4 1d6+2 necrotic"], ["Mummy", 3, 58, 11, -1, 1, "undead", 20, "Rotting fist +5 2d6+3 + 3d6 necrotic, mummy rot"],
    ["Hook horror", 3, 75, 15, 0, 2, "monstrosity", 30, "Hook +6 2d6+4 piercing (x2)"], ["Hell hound", 3, 45, 15, 1, 2, "fiend", 50, "Bite +5 1d8+3 + 2d6 fire\nFire breath DC 12 6d6 fire"],
    ["Veteran", 3, 58, 17, 1, 1, "humanoid", 30, "Longsword +5 1d8+3 (x2)"], ["Basilisk", 3, 52, 15, -1, 1, "monstrosity", 20, "Bite +5 2d6+3 + 2d6 poison\nPetrifying gaze DC 12"],
    ["Ghost", 4, 45, 11, 1, 1, "undead", 40, "Withering touch +5 4d6+3 necrotic\nHorrifying visage DC 13"], ["Gelatinous cube", 2, 84, 6, -4, 2, "ooze", 15, "Pseudopod +4 3d6 acid\nEngulf DC 12 3d6 acid"],
    ["Wraith", 5, 67, 13, 3, 1, "undead", 60, "Life drain +6 4d8+3 necrotic"], ["Otyugh", 5, 114, 14, 0, 2, "aberration", 30, "Bite +6 2d8+3 + disease\nTentacles +6 1d8+3 (x2)"],
    ["Fire elemental", 5, 102, 13, 3, 2, "elemental", 50, "Touch +6 2d6+3 fire (x2), sets on fire"], ["Troll", 5, 84, 15, 1, 2, "giant", 30, "Bite +7 1d6+4\nClaws +7 2d6+4 (x2)\nRegenerates 10"],
    ["Vampire spawn", 5, 82, 15, 3, 1, "undead", 30, "Claws +6 2d4+3\nBite +6 1d6+3 + 2d6 necrotic"], ["Salamander", 5, 90, 15, 2, 2, "elemental", 30, "Spear +7 2d6+4 + 3d6 fire\nTail +7 2d6+4 + 2d6 fire"],
    ["Black pudding", 4, 85, 7, -3, 2, "ooze", 20, "Pseudopod +5 1d6+3 + 4d8 acid"], ["Flesh golem", 5, 93, 9, -1, 1, "construct", 30, "Slam +7 2d8+4 (x2)"],
    ["Chuul", 4, 93, 16, 0, 2, "aberration", 30, "Pincer +6 2d6+4 (x2), grappled"], ["Mage", 6, 40, 12, 2, 1, "humanoid", 30, "Spells: fireball, cone of cold, misty step, shield"],
    ["Hydra", 8, 172, 15, 1, 3, "monstrosity", 30, "Bite +8 1d10+5 (one per head, 5 heads)"], ["Stone golem", 10, 178, 17, -1, 2, "construct", 30, "Slam +10 3d8+6 (x2)\nSlow (recharge 5-6)"],
    ["Roper", 5, 93, 20, -1, 2, "monstrosity", 10, "Tendrils (x4) grapple + Str drain\nBite +7 4d8+4"], ["Clay golem", 9, 133, 14, -1, 2, "construct", 20, "Slam +8 2d10+5 (x2)"],
    ["Mummy lord", 15, 97, 17, 0, 1, "undead", 20, "Rotting fist +9 3d6+4 + 6d6 necrotic\nLegendary actions, spells"],
    ["Iron golem", 16, 210, 20, -1, 2, "construct", 30, "Slam +13 3d8+7 (x2)\nPoison breath DC 19 10d8"], ["Vampire", 13, 144, 16, 4, 1, "undead", 30, "Unarmed +9 1d8+4\nBite +9 1d6+4 + 3d6 necrotic\nCharm DC 17"],
    ["Aboleth", 10, 135, 17, -1, 2, "aberration", 10, "Tentacle +9 2d6+5 (x3)\nEnslave DC 14"], ["Lich", 21, 135, 17, 3, 1, "undead", 30, "Paralysing touch +12 3d6 cold\nSpells up to 9th level"],
    ["Young red dragon", 10, 178, 18, 0, 2, "dragon", 40, "Bite +10 2d10+6 + 1d6 fire\nFire breath DC 17 16d6"],
    ["Fire giant", 9, 162, 18, -1, 3, "giant", 30, "Greatsword +11 6d6+7 (x2)"], ["Archmage", 12, 99, 12, 2, 1, "humanoid", 30, "Spells: time stop, cone of cold, lightning bolt"],
    ["Priest", 2, 27, 13, 0, 1, "humanoid", 25, "Mace +2 1d6\nSpells: spirit guardians, guiding bolt"], ["Imp", 1, 10, 13, 3, 0.5, "fiend", 20, "Sting +5 1d4+3 + 3d6 poison"],
    ["Quasit", 1, 7, 13, 3, 0.5, "fiend", 40, "Claws +4 1d4+3 + 2d4 poison"], ["Specter", 1, 22, 12, 2, 1, "undead", 50, "Life drain +4 3d6 necrotic"],
    ["Minotaur", 3, 76, 14, 0, 2, "monstrosity", 40, "Greataxe +6 2d12+4\nGore +6 2d8+4"], ["Owlbear", 3, 59, 13, 1, 2, "monstrosity", 40, "Beak +7 1d10+5\nClaws +7 2d8+5"],
    ["Gladiator", 5, 112, 16, 2, 1, "humanoid", 30, "Spear +7 2d6+4 (x3)"], ["Assassin", 8, 78, 15, 3, 1, "humanoid", 30, "Shortsword +6 1d6+3 + 7d6 poison (x2)"],
    ["Bone devil", 9, 142, 19, 3, 2, "fiend", 40, "Claws +8 1d8+4 (x2)\nSting +8 2d8+4 + 5d6 poison"], ["Shield guardian", 7, 142, 17, -1, 2, "construct", 30, "Fist +6 2d6+4 (x2)"],
  ].map(([name, cr, hp, ac, dex, size, type, speed, actions]) => ({
    name, cr, xp: CR_XP[cr] || 10, hp, ac, dex, size, type, speed,
    stats: { cr: crText(cr), speed: `${speed} ft`, actions, type },
  }));
  let pool = null, poolSrc = "";
  async function loadPool() {
    if (pool) return pool;
    if (!window.ACE_SRD) {                           // the SRD library's script, if this page doesn't load it already
      await new Promise(ok => {
        const el = document.createElement("script");
        el.src = here.replace(/gen\/core\.js.*$/, "srd/srd.js");
        el.onload = el.onerror = () => ok();
        document.head.append(el);
        setTimeout(ok, 4000);
      });
    }
    try {
      if (window.ACE_SRD && typeof window.ACE_SRD.load === "function") {
        const d = await window.ACE_SRD.load();
        const list = (d && d.monsters) || [];
        if (list.length > 50) {
          pool = list.filter(m => m && m.n && m.hp && m.crn !== undefined).map(m => ({
            name: m.n, cr: +m.crn, xp: m.xp || CR_XP[m.crn] || 10, hp: m.hp, ac: m.ac, dex: m.dex || 0,
            size: m.size || 1, type: String(m.type || "").toLowerCase(), speed: parseInt((m.st && m.st.speed) || "30", 10) || 30,
            stats: m.st || null, model: m.model || null, c: m.c || null, id: m.id,
          }));
          poolSrc = "SRD library";
          return pool;
        }
      }
    } catch { /* fall back */ }
    pool = FALLBACK;
    poolSrc = "built-in list";
    return pool;
  }
  // monsters({ names, types, min, max }): the pool filtered by name list and/or creature types, CR between min and max
  function monstersFor(list, q = {}) {
    const names = (q.names || []).map(n => n.toLowerCase());
    const types = q.types || [];
    const lo = q.min ?? 0, hi = q.max ?? 30;
    return list.filter(m => m.cr >= lo && m.cr <= hi && ((names.length && names.includes(m.name.toLowerCase())) || (types.length && types.includes(m.type))));
  }

  // ---- The window -----------------------------------------------------------------------------------
  const TILE_COL = { f: "#e8e2d4", o: "#c9a473", g: "#a9c98a", d: "#cdb68a", s: "#6fa8d6", l: "#f08a3c", p: "#2a2622", w: "#5c554d", D: "#a0522d", S: "#8a63d2", h: "#9775fa", H: "#5c554d", ".": "#1b1916" };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const saved = () => { try { return JSON.parse(localStorage.getItem("ace-gen-opts") || "{}"); } catch { return {}; } };
  const save = o => { try { localStorage.setItem("ace-gen-opts", JSON.stringify(o)); } catch { /* private mode */ } };

  function draw(canvas, sc, dmView = true) {
    const ctx = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
    const px = Math.max(1, Math.floor(Math.min(W / sc.cols, H / sc.rows)));
    const ox = Math.floor((W - px * sc.cols) / 2), oy = Math.floor((H - px * sc.rows) / 2);
    ctx.fillStyle = "#111"; ctx.fillRect(0, 0, W, H);
    for (let y = 0; y < sc.rows; y++) for (let x = 0; x < sc.cols; x++) {
      const t = sc.tiles[y * sc.cols + x];
      ctx.fillStyle = TILE_COL[t] || "#888";
      ctx.fillRect(ox + x * px, oy + y * px, px, px);
    }
    const PC = { chest: "#f5c542", trap: "#e5484d", stairs: "#4dabf7", torch: "#ffa94d", campfire: "#ff8c42", lever: "#be4bdb" };
    for (const pr of sc.props || []) {
      if (!PC[pr.k] && px < 6) continue;
      ctx.fillStyle = PC[pr.k] || "#6b625a";
      const r = PC[pr.k] ? px * 0.38 : px * 0.25;
      ctx.beginPath(); ctx.arc(ox + (pr.x + 0.5) * px, oy + (pr.y + 0.5) * px, Math.max(1.2, r), 0, 7); ctx.fill();
    }
    for (const t of sc.tokens || []) {
      ctx.fillStyle = t.hidden ? "#e5484d88" : (t.c || "#e5484d");
      const s = Math.max(1, t.size || 1) * px;
      ctx.beginPath(); ctx.arc(ox + t.x * px + s / 2, oy + t.y * px + s / 2, Math.max(1.5, s * 0.42), 0, 7); ctx.fill();
      ctx.strokeStyle = "#000"; ctx.lineWidth = 1; ctx.stroke();
    }
    if (sc.spawn) {
      ctx.strokeStyle = "#3fbf7f"; ctx.lineWidth = 2;
      ctx.strokeRect(ox + sc.spawn.x * px, oy + sc.spawn.y * px, sc.spawn.w * px, sc.spawn.h * px);
    }
    if (dmView && px >= 5) {
      ctx.fillStyle = "#fff"; ctx.font = `600 ${Math.max(9, Math.min(13, px * 0.9))}px system-ui`; ctx.textAlign = "center";
      ctx.shadowColor = "#000"; ctx.shadowBlur = 3;
      for (const lb of sc.labels || []) if (/^\d+\./.test(lb.text)) ctx.fillText(lb.text.split(".")[0], ox + lb.x * px, oy + lb.y * px + 4);
      ctx.shadowBlur = 0;
    }
  }

  async function open(host) {
    if (!host || !host.isDm) return host && host.note && host.note("Only the DM can generate maps.");
    let box = document.getElementById("genBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "genBox";
      box.className = "tt-modal tt-top-modal";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-label", "Generate a map");
      document.body.append(box);
    }
    const mem = saved();
    let cur = GENS.find(g => g.id === mem.gen) || GENS[0];
    if (!cur) return host.note("No generators loaded yet. Reload the page and try again.");
    const opts = {};
    let seed = newSeed(), result = null, floor = 0, busy = false, mode = "add";
    box.innerHTML = `<div class="win tt-genwin">
      <div class="row between"><h2 style="margin:0">✨ Generate</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <div class="tt-gen-tabs row"></div>
      <div class="tt-gen-body">
        <div class="tt-gen-side"><p class="muted small tt-gen-blurb" style="margin:0"></p><div class="tt-gen-fields"></div>
          <label class="field tt-gen-seed"><span>Seed (the same seed and settings make the same map)</span>
            <span class="row"><input class="seed" maxlength="40"><button type="button" class="btn small-btn newseed" title="A new random map">🎲 New</button></span></label>
          <div class="row tt-gen-where">
            <label class="check small"><input type="radio" name="genwhere" value="add" checked> Add as new scene(s)</label>
            <label class="check small"><input type="radio" name="genwhere" value="replace"> Replace this scene's map</label>
          </div>
        </div>
        <div class="tt-gen-preview"><div class="row tt-gen-floors"></div><canvas width="560" height="400"></canvas><p class="muted small tt-gen-sum" style="margin:0"></p></div>
      </div>
      <div class="row tt-ask-btns"><span class="muted small tt-gen-src"></span><button type="button" class="btn small-btn" data-close>Cancel</button>
        <button type="button" class="btn primary small-btn tt-gen-go">Add to the campaign</button></div>
    </div>`;
    box.hidden = false;
    const $q = s => box.querySelector(s);
    const canvas = $q("canvas"), seedIn = $q(".seed");
    seedIn.value = seed;
    const close = () => { box.hidden = true; box.innerHTML = ""; document.removeEventListener("keydown", onKey, true); };
    const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } else if (e.target.closest && e.target.closest("#genBox")) e.stopPropagation(); };
    document.addEventListener("keydown", onKey, true);
    box.onclick = e => { if (e.target === box || e.target.closest("[data-close]")) close(); };
    for (const r of box.querySelectorAll("input[name=genwhere]")) r.addEventListener("change", () => { mode = r.value; });

    function tabs() {
      const t = $q(".tt-gen-tabs");
      t.innerHTML = "";
      for (const g of GENS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn small-btn" + (g === cur ? " primary" : "");
        b.textContent = `${g.icon || ""} ${g.name}`.trim();
        b.addEventListener("click", () => { cur = g; mem.gen = g.id; save(mem); tabs(); fields(); remake(); });
        t.append(b);
      }
    }
    function fields() {
      $q(".tt-gen-blurb").textContent = cur.blurb || "";
      const box2 = $q(".tt-gen-fields");
      box2.innerHTML = "";
      const was = (mem.o && mem.o[cur.id]) || {};
      for (const f of cur.fields || []) {
        if (!(f.k in opts) || opts.__gen !== cur.id) opts[f.k] = was[f.k] ?? f.def;
        const l = document.createElement("label");
        l.className = "field tt-gen-f";
        const lab = `<span>${esc(f.name)}</span>`;
        if (f.type === "select") {
          l.innerHTML = lab + `<select>${f.values.map((v, i) => `<option value="${esc(v)}"${String(opts[f.k]) === String(v) ? " selected" : ""}>${esc((f.labels || f.values)[i])}</option>`).join("")}</select>`;
        } else if (f.type === "check") {
          l.className = "check small tt-gen-f";
          l.innerHTML = `<input type="checkbox"${opts[f.k] ? " checked" : ""}> ${esc(f.name)}`;
        } else if (f.type === "range") {
          const labs = f.labels;
          l.innerHTML = lab + `<span class="row"><input type="range" min="${f.min ?? 0}" max="${f.max ?? 3}" step="1" value="${opts[f.k]}"><b>${esc(labs ? labs[opts[f.k] - (f.min ?? 0)] : opts[f.k])}</b></span>`;
        } else if (f.type === "number") {
          l.innerHTML = lab + `<input type="number" min="${f.min ?? 1}" max="${f.max ?? 20}" value="${esc(opts[f.k])}">`;
        } else {
          l.innerHTML = lab + `<input maxlength="${f.max || 40}" value="${esc(opts[f.k] ?? "")}" placeholder="${esc(f.placeholder || "")}">`;
        }
        if (f.help) l.title = f.help;
        const inp = l.querySelector("input, select");
        const read = () => {
          let v = f.type === "check" ? inp.checked : inp.value;
          if (f.type === "range" || f.type === "number") v = Math.max(f.min ?? (f.type === "range" ? 0 : 1), Math.min(f.max ?? (f.type === "range" ? 3 : 20), parseInt(v, 10) || 0));
          if (f.type === "select" && typeof f.def === "number") v = +v;
          opts[f.k] = v;
          if (f.type === "range") l.querySelector("b").textContent = f.labels ? f.labels[v - (f.min ?? 0)] : v;
          mem.o = mem.o || {}; mem.o[cur.id] = { ...opts }; delete mem.o[cur.id].__gen; save(mem);
        };
        inp.addEventListener(f.type === "range" || f.type === "text" ? "input" : "change", () => { read(); if (f.type !== "text") remake(); });
        if (f.type === "text") inp.addEventListener("change", remake);
        box2.append(l);
      }
      opts.__gen = cur.id;
    }
    function floors() {
      const fl = $q(".tt-gen-floors");
      fl.innerHTML = "";
      if (!result || result.scenes.length < 2) return;
      result.scenes.forEach((sc, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn small-btn" + (i === floor ? " primary" : "");
        b.textContent = sc.name.replace(/^.*?:\s*/, "").slice(0, 22) || `Map ${i + 1}`;
        b.title = sc.name;
        b.addEventListener("click", () => { floor = i; floors(); show(); });
        fl.append(b);
      });
    }
    function show() {
      if (!result) return;
      const sc = result.scenes[Math.min(floor, result.scenes.length - 1)];
      draw(canvas, sc);
      $q(".tt-gen-sum").textContent = (result.summary || "") + (result.scenes.length > 1 ? `  Showing: ${sc.name}.` : "");
    }
    let gen = 0;
    async function remake() {
      const my = ++gen;
      $q(".tt-gen-sum").textContent = "Making it…";
      try {
        const P = await loadPool();
        $q(".tt-gen-src").textContent = `Monsters from the ${poolSrc}.`;
        const o = { ...opts }; delete o.__gen;
        const r = await cur.make(o, helpers(`${cur.id}:${seed}`, P));
        if (my !== gen) return;
        result = r;
        floor = Math.min(floor, r.scenes.length - 1);
        floors();
        show();
      } catch (e) {
        console.error(e);
        result = null;
        $q(".tt-gen-sum").textContent = "That didn't work: " + (e && e.message ? e.message : e) + ". Try a new seed.";
      }
    }
    seedIn.addEventListener("change", () => { seed = seedIn.value.trim() || newSeed(); seedIn.value = seed; remake(); });
    $q(".newseed").addEventListener("click", () => { seed = newSeed(); seedIn.value = seed; remake(); });
    $q(".tt-gen-go").addEventListener("click", async () => {
      if (!result || busy) return;
      const sc = host.scene;
      if (mode === "replace") {
        if (!sc) return host.note("Pick a scene first.");
        if (!await aceAsk.yes(`Swap the map on "${sc.name}" for this one?${result.scenes.length > 1 ? ` It makes ${result.scenes.length} maps: the first replaces this scene, the rest are added after it.` : ""} Its tokens (except the players'), props, labels and triggers go.`, { ok: "Swap", danger: true })) return;
      }
      busy = true;
      const go = $q(".tt-gen-go");
      go.textContent = "Adding…";
      const send = { scenes: result.scenes.map(x => ({ ...x, name: x.name })), items: result.items || [], notes: result.notes || [], marks: result.marks || [], shops: result.shops || [] };
      if (mode === "replace") send.replace = sc.id;
      const before = new Set(((host.S && host.S.scenes) || []).map(x => x.id));
      const res = await host.send(send);
      busy = false;
      if (!res || res.error) { go.textContent = "Add to the campaign"; return host.note((res && res.error) || "That didn't work."); }
      close();
      host.note(`${mode === "replace" ? "Made" : "Added"} ${result.scenes.length === 1 ? `"${result.scenes[0].name}"` : `${result.scenes.length} maps`}. ${result.done || "Monsters, traps and loot are on it; only you can see the traps, and the room key is in Notes."}`);
      if (mode !== "replace") host.go(before);
    });
    tabs();
    fields();
    remake();
  }

  window.ACEGen = {
    add(def) {
      if (!def || !def.id || typeof def.make !== "function") return;
      const i = GENS.findIndex(g => g.id === def.id);
      if (i >= 0) GENS[i] = def; else GENS.push(def);
      const order = ["dungeon", "town", "wild"];
      GENS.sort((a, b) => ((order.indexOf(a.id) + 1) || 99) - ((order.indexOf(b.id) + 1) || 99));
    },
    list: () => GENS.slice(),
    shops: true,                                     // gen_add passes result.shops on to the server's shops (when it has them)
    open,
    helpers, rngFrom, loadPool, draw, newSeed, ENC, FALLBACK,
    // For tests and other tools: make a result without the window.
    async make(id, opts, seed = newSeed()) { const g = GENS.find(x => x.id === id); return g.make(opts, helpers(`${id}:${seed}`, await loadPool())); },
  };
  for (const def of window.ACEGenQueue || []) window.ACEGen.add(def);   // generators that loaded before this file
  window.ACEGenQueue = { push: def => window.ACEGen.add(def) };
})();

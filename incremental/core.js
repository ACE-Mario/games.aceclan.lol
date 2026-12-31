/* Critical Mass: the game's rules.
 *
 * Everything that decides numbers lives in this one file: what things cost, what they make, how heat works,
 * what a Criticality or a Meltdown does. It has no page code in it, so the same file runs in the browser
 * (ui.js draws it) and in Node (sim/sim.js plays it with a bot to check the pacing). To rebalance the game,
 * change the numbers in BAL below and re-run the sim: `node incremental/sim/sim.js`.
 *
 * How a run works, in one paragraph:
 *   Fuel Rods make Energy. Every higher tier makes the tier below it (Cells make Rods, Piles make Cells...),
 *   so production snowballs. Every 10 of a tier you buy doubles that tier. The reactor also makes Heat: a
 *   gauge from 0 to 100%. Running hot multiplies everything, and above 75% the core breeds Isotopes, but at
 *   100% the reactor SCRAMs (shuts down for a few seconds). You Vent by hand to dump the heat: that turns it
 *   into Steam and a burst of Energy, and venting inside the green band ("clean vent") gives extra Steam.
 *   Steam (+ Energy) buys Steam Shop upgrades, Isotopes (+ Steam) buy Lab unlocks. Getting 20 of your top
 *   tier lets you Go Critical: tiers and Energy reset, but everything is doubled and a new tier opens.
 *   At 1e80 Energy you can Meltdown: the whole run resets for Fallout, spent on permanent upgrades.
 */
(function (root) {
  "use strict";

  // ---- Balance table: every tuning number in one place -----------------------------------------------
  const BAL = {
    tiers: [
      // name, first cost, how much the price jumps after each 10 bought, heat it adds (% per second)
      { id: "rod",     name: "Fuel Rod",  cost: 10,   step: 1e3,  heat: 1.2 },
      { id: "cell",    name: "Fuel Cell", cost: 100,  step: 1e4,  heat: 1.2 },
      { id: "pile",    name: "Pile",      cost: 1e4,  step: 1e5,  heat: 1.3 },
      { id: "core",    name: "Core",      cost: 1e6,  step: 1e6,  heat: 1.3 },
      { id: "reactor", name: "Reactor",   cost: 1e9,  step: 1e8,  heat: 1.4 },
      { id: "array",   name: "Array",     cost: 1e13, step: 1e10, heat: 1.4 },
    ],
    startTiers: 3,            // tiers open at the start of a run; each Criticality opens one more
    bundleMult: 2,            // multiplier for every 10 of one tier bought
    heatBase: 2,              // % per second the gauge fills before any tier is running
    hotStart: 75,             // above this % the core breeds Isotopes
    scramSecs: 4,             // how long a SCRAM stops production
    scramHeat: 40,            // the gauge drops to this after a SCRAM
    cleanLo: 85, cleanHi: 97, // the green band on the gauge
    cleanBonus: 2,             // Steam multiplier for a clean vent
    burstSecs: 3,             // a full vent gives this many seconds of Energy at once
    isoRate: 0.15,            // Isotopes per second per running tier while hot
    critNeed: 20,             // top-tier count needed to Go Critical...
    critNeedStep: 10,         // ...plus this much for every Criticality already done this run
    critMult: 2,              // production multiplier per Criticality
    meltdownAt: 1e80,         // Energy needed to Meltdown
    valveAt: 99,              // the Pressure Valve vents by itself at this % (a safety net against SCRAMs)...
    valveEff: 0.6,            // ...but only gets this share of the Steam and burst
    autoEvery: 0.5,           // seconds between autobuyer purchases
    feed: 0.35,               // share of its own count a tier makes of the tier below each second
    // Rhythm: clean vents in a row stack a Steam bonus, so keeping your timing tight all run pays off.
    // A vent outside the band, or a SCRAM, breaks the streak. (Pressure Valve vents don't touch it.)
    rhythmStep: 0.05,         // +5% Steam per clean vent in a row...
    rhythmMax: 10,            // ...up to 10 in a row (+50%)
    historyKeep: 10,          // Meltdowns remembered in the Logbook
    awayIso: 0.25,            // Isotope breeding while you're away (an unattended core sits hot a lot, so at
                              // full rate an hour away bred more than an hour of play: idling beat playing)
  };

  // Steam Shop: repeatable levels, each costs Energy AND Steam (both grow every level).
  // e/eg = Energy cost and its growth per level, s/sg = Steam cost and its growth, max = level cap.
  const SHOP = [
    { id: "polish",    name: "Rod Polish",      desc: "Fuel Rods make x3 Energy",           e: 100, eg: 30,  s: 3,  sg: 1.9, max: 40 },
    { id: "condenser", name: "Condenser",       desc: "x1.6 Steam from every vent",         e: 500, eg: 50,  s: 6,  sg: 2.0, max: 30 },
    { id: "jacket",    name: "Thicker Jacket",  desc: "Heat rises 12% slower",              e: 1e3, eg: 100, s: 4,  sg: 2.2, max: 10 },
    { id: "turbine",   name: "Turbine Hall",    desc: "Vent bursts give +3 s of Energy",    e: 2e3, eg: 200, s: 5,  sg: 2.3, max: 25 },
    { id: "hot",       name: "Run Hot",         desc: "Heat bonus +60% at a full gauge",    e: 1e4, eg: 1e3, s: 8,  sg: 2.4, max: 25 },
    { id: "bundle",    name: "Bundle Wiring",   desc: "Each 10 of a tier gives +0.15x more", e: 1e6, eg: 1e4, s: 25, sg: 3.0, max: 10 },
  ];

  // Lab: one-off unlocks paid in Isotopes AND Steam.
  const LAB = [
    { id: "breeder",  name: "Breeder Blanket", desc: "x2 Isotopes",                                   iso: 12,  s: 25 },
    { id: "auto12",   name: "Rod Line",        desc: "Autobuy Fuel Rods and Cells",                   iso: 18,  s: 40 },
    { id: "valve",    name: "Pressure Valve",  desc: "Vents by itself at 99% so you never SCRAM (60% as good as you)",   iso: 30,  s: 70 },
    { id: "wide",     name: "Wide Band",       desc: "Green band grows to 80-98%",                    iso: 35,  s: 90 },
    { id: "feedback", name: "Feedback Loop",   desc: "Steam you hold boosts all production",          iso: 50,  s: 150 },
    { id: "auto34",   name: "Core Line",       desc: "Autobuy Piles and Cores",                       iso: 70,  s: 250 },
    { id: "crit",     name: "Hot Criticality", desc: "Each Criticality gives x2.5 instead of x2",     iso: 110, s: 500 },
    { id: "auto56",   name: "Array Line",      desc: "Autobuy Reactors and Arrays",                   iso: 120, s: 900 },
  ];

  // Fallout: permanent upgrades, bought with Fallout from Meltdowns. `next` marks the door to the next area.
  const FALLOUT = [
    { id: "halflife", name: "Half-Life",     desc: "All production x(1 + Meltdowns)²",         f: 1 },
    { id: "spares",   name: "Spare Parts",   desc: "Start every run with 1 level of each Steam upgrade", f: 1 },
    { id: "clean2",   name: "Clean Burn",    desc: "Clean vents give x3 Steam (was x2)",     f: 2 },
    { id: "head",     name: "Head Start",    desc: "Start runs with the Core tier open",       f: 3 },
    { id: "autocrit", name: "Chain Reaction", desc: "Goes Critical by itself as soon as it can", f: 2 },
    { id: "keeplab",  name: "Lab Notes",     desc: "Keep Lab unlocks through Meltdowns",       f: 4 },
    { id: "automelt", name: "Dead Man's Switch", desc: "Melts down by itself once a Meltdown pays your target Fallout", f: 4 },
    // Repeatable: `fg` = cost growth per level (level kept in s.perm.enrich as a number).
    { id: "enrich",   name: "Enrichment",    desc: "All production x1.5 per level",            f: 2, fg: 2 },
    // Fusion needs the reactor to run itself first (Auto-Meltdown), so the player's hands are free for area 2.
    { id: "fusion",   name: "Fusion",        desc: "Opens Fusion, the second area. The reactor keeps running beside it", f: 6, need: "automelt", next: true },
  ];

  // ---- State ---------------------------------------------------------------------------------------------
  function newRun(s) {
    // The parts of the state a Criticality resets.
    s.energy = 10;
    s.tiers = BAL.tiers.map(() => ({ amount: 0, bought: 0 }));
  }

  function newState() {
    const s = {
      v: 2,
      heat: 0, steam: 0, iso: 0, fallout: 0,
      shop: {}, lab: {}, perm: {},
      crit: 0,              // Criticalities this run
      meltdowns: 0,
      scram: 0,             // seconds of SCRAM left
      auto: { auto12: true, auto34: true, auto56: true, valve: true, crit: true, melt: true },
      autoMeltAt: 5,        // Dead Man's Switch melts down once a Meltdown would pay at least this much Fallout
      autoClock: 0,
      best: 0,              // most Energy held this run (Meltdown pays on this)
      rhythm: 0,            // clean vents in a row (see BAL.rhythmStep)
      history: [],          // past Meltdowns, newest first: {run, time, fallout, best, clean}
      stats: { vents: 0, clean: 0, scrams: 0, time: 0, runTime: 0, totalEnergy: 0, bestEver: 0, bestRhythm: 0, runVents: 0, runClean: 0 },
    };
    newRun(s);
    applyStarts(s);
    return s;
  }

  // What Fallout upgrades give a fresh run.
  function applyStarts(s) {
    if (s.perm.spares) SHOP.forEach(u => { s.shop[u.id] = Math.max(s.shop[u.id] || 0, 1); });
    if (s.perm.head) s.crit = Math.max(s.crit, 1);
  }

  // ---- Derived numbers (recomputed every tick, never saved) ------------------------------------------------
  const lvl = (s, id) => s.shop[id] || 0;

  function openTiers(s) { return Math.min(BAL.tiers.length, BAL.startTiers + s.crit); }

  function tierCost(s, i) {
    const t = BAL.tiers[i];
    return t.cost * Math.pow(t.step, Math.floor(s.tiers[i].bought / 10));
  }

  function bundle(s) { return BAL.bundleMult + 0.15 * lvl(s, "bundle"); }

  function tierMult(s, i) {
    let m = Math.pow(bundle(s), Math.floor(s.tiers[i].bought / 10));
    if (i === 0) m *= Math.pow(3, lvl(s, "polish"));
    return m;
  }

  function activeTiers(s) { return s.tiers.filter(t => t.amount > 0).length; }

  function heatRate(s) {
    // % per second. More running tiers = a hotter core; the jacket slows it down.
    let r = BAL.heatBase;
    s.tiers.forEach((t, i) => { if (t.amount > 0) r += BAL.tiers[i].heat; });
    return r * Math.pow(0.88, lvl(s, "jacket"));
  }

  function heatBonus(s) {
    // Running hot pays: up to x(1 + hotMax) at a full gauge, curving up so the last stretch matters most.
    const hotMax = 1 + 0.6 * lvl(s, "hot");
    return 1 + hotMax * Math.pow(s.heat / 100, 1.5);
  }

  function globalMult(s) {
    let m = Math.pow(s.lab.crit ? 2.5 : BAL.critMult, s.crit);
    if (s.lab.feedback) m *= 1 + Math.log10(1 + s.steam) / 2;
    if (s.perm.halflife) m *= Math.pow(1 + s.meltdowns, 2);
    if (s.perm.enrich) m *= Math.pow(1.5, s.perm.enrich);
    // Later areas (fusion.js) boost the reactor through these hooks, so area 1 stays the hub that every area feeds.
    for (const h of HOOKS) if (h.fissionMult) m *= h.fissionMult(s);
    return m;
  }

  function cleanBand(s) { return s.lab.wide ? [80, 98] : [BAL.cleanLo, BAL.cleanHi]; }

  // Steam multiplier from the clean-vent streak (x1 to x1.5).
  function rhythmMult(s) { return 1 + BAL.rhythmStep * (s.rhythm || 0); }

  // What a vent by hand would give right now (the page shows it under "Next vent"). Same maths as vent().
  function ventPreview(s) {
    if (s.scram > 0) return { steam: 0, burst: 0, clean: false, scram: true };
    const f = s.heat / 100;
    const [lo, hi] = cleanBand(s);
    const clean = s.heat >= lo && s.heat <= hi;
    let steam = f * f * (1 + Math.log10(1 + baseRate(s))) * Math.pow(1.6, lvl(s, "condenser")) * rhythmMult(s);
    if (clean) steam *= s.perm.clean2 ? 3 : BAL.cleanBonus;
    const burst = baseRate(s) * (BAL.burstSecs + 3 * lvl(s, "turbine")) * f;
    return { steam, burst, clean };
  }

  // Energy per second right now (0 during a SCRAM).
  function energyRate(s) {
    if (s.scram > 0) return 0;
    return s.tiers[0].amount * tierMult(s, 0) * globalMult(s) * heatBonus(s);
  }

  // Energy per second the reactor makes without the heat bonus (bursts are paid on this, so they don't
  // reward venting at 100% twice).
  function baseRate(s) { return s.tiers[0].amount * tierMult(s, 0) * globalMult(s); }

  // ---- Time passing ----------------------------------------------------------------------------------------
  // `away` = this time is being caught up while the player was gone (see the page's catch-up).
  function tick(s, dt, away = false) {
    s.stats.time += dt;
    s.stats.runTime += dt;
    if (s.scram > 0) {
      s.scram = Math.max(0, s.scram - dt);
      return;
    }
    // Higher tiers make the tier below; Fuel Rods make Energy. Top tier first so this tick's output from
    // a tier doesn't feed itself twice.
    const g = globalMult(s) * heatBonus(s);
    for (let i = s.tiers.length - 1; i >= 1; i--) {
      const made = s.tiers[i].amount * tierMult(s, i) * g * BAL.feed * dt;
      if (made > 0) s.tiers[i - 1].amount += made;
    }
    const e = s.tiers[0].amount * tierMult(s, 0) * g * dt;
    gainEnergy(s, e);

    // Heat: hot core breeds Isotopes; a full gauge SCRAMs.
    if (activeTiers(s) > 0) s.heat += heatRate(s) * dt;
    if (s.heat >= BAL.hotStart) s.iso += BAL.isoRate * activeTiers(s) * (s.lab.breeder ? 2 : 1) * (away ? BAL.awayIso : 1) * dt;
    if (s.heat >= 100) {
      s.heat = BAL.scramHeat;
      s.scram = BAL.scramSecs;
      s.stats.scrams++;
      s.rhythm = 0;
      s.lastEvent = { type: "scram" };
      return;
    }
    if (s.lab.valve && s.auto.valve && s.heat >= BAL.valveAt) vent(s, (HOOKS.some(h => h.valveClean && h.valveClean(s)) ? 1 : BAL.valveEff), true);

    // Fallout automation: Chain Reaction goes critical, Dead Man's Switch melts down at the Fallout target.
    if (s.perm.autocrit && s.auto.crit !== false && canCrit(s)) critical(s);
    if (s.perm.automelt && s.auto.melt !== false && falloutFor(s) >= Math.max(1, s.autoMeltAt || 5)) meltdown(s);

    // Autobuyers: buy as many as possible of each tier they cover, top tier first.
    s.autoClock += dt;
    if (s.autoClock >= BAL.autoEvery) {
      s.autoClock = 0;
      const lines = [["auto56", 5], ["auto56", 4], ["auto34", 3], ["auto34", 2], ["auto12", 1], ["auto12", 0]];
      lines.forEach(([id, i]) => { if (s.lab[id] && s.auto[id]) buyTier(s, i, "max"); });
    }
  }

  function gainEnergy(s, e) {
    s.energy += e;
    s.stats.totalEnergy += e;
    if (s.energy > s.best) s.best = s.energy;
    if (s.energy > s.stats.bestEver) s.stats.bestEver = s.energy;
  }

  // ---- Player actions --------------------------------------------------------------------------------------
  // Dump the heat into Steam and a burst of Energy. eff < 1 for the Pressure Valve. Returns what it gave.
  function vent(s, eff = 1, auto = false) {
    if (s.scram > 0 || s.heat < 5) return null;
    const f = s.heat / 100;
    const [lo, hi] = cleanBand(s);
    const clean = !auto && s.heat >= lo && s.heat <= hi;
    // Steam grows with how full the gauge was (squared, so waiting for the band pays) and with how big the
    // reactor is (log of Energy per second), so Steam stays useful all run.
    let steam = f * f * (1 + Math.log10(1 + baseRate(s))) * Math.pow(1.6, lvl(s, "condenser")) * eff;
    if (clean) steam *= s.perm.clean2 ? 3 : BAL.cleanBonus;
    // Rhythm: the streak so far boosts this vent, then a clean vent grows it and a sloppy one breaks it.
    if (!auto) {
      steam *= rhythmMult(s);
      s.rhythm = clean ? Math.min(BAL.rhythmMax, s.rhythm + 1) : 0;
      if (s.rhythm > s.stats.bestRhythm) s.stats.bestRhythm = s.rhythm;
    }
    const burst = baseRate(s) * (BAL.burstSecs + 3 * lvl(s, "turbine")) * f * eff;
    s.steam += steam;
    gainEnergy(s, burst);
    s.heat = 0;
    s.stats.vents++;
    s.stats.runVents++;
    if (clean) { s.stats.clean++; s.stats.runClean++; }
    s.lastEvent = { type: "vent", steam, burst, clean, auto };
    return s.lastEvent;
  }

  // How many of tier i can be bought with mode "1", "10" (up to the next 10) or "max". Returns {n, cost}.
  function tierQuote(s, i, mode) {
    if (i >= openTiers(s)) return { n: 0, cost: Infinity };
    const t = s.tiers[i];
    const each = tierCost(s, i);
    const toTen = 10 - (t.bought % 10);
    if (mode === "1") return { n: 1, cost: each };
    if (mode === "10") return { n: toTen, cost: each * toTen };
    // max: as many as Energy allows, crossing 10s as needed (prices only change at each 10).
    let n = 0, cost = 0, e = s.energy, b = t.bought;
    for (let guard = 0; guard < 1000; guard++) {
      const p = BAL.tiers[i].cost * Math.pow(BAL.tiers[i].step, Math.floor(b / 10));
      const room = 10 - (b % 10);
      const can = Math.min(room, Math.floor(e / p));
      if (can <= 0) break;
      n += can; cost += can * p; e -= can * p; b += can;
      if (can < room) break;
    }
    return { n, cost: n ? cost : each };
  }

  function buyTier(s, i, mode = "1") {
    const q = tierQuote(s, i, mode);
    if (q.n <= 0 || q.cost > s.energy) return false;
    s.energy -= q.cost;
    s.tiers[i].amount += q.n;
    s.tiers[i].bought += q.n;
    return true;
  }

  function shopCost(s, u) {
    const L = lvl(s, u.id);
    return { e: u.e * Math.pow(u.eg, L), s: u.s * Math.pow(u.sg, L) };
  }

  function buyShop(s, id) {
    const u = SHOP.find(x => x.id === id);
    if (!u || lvl(s, id) >= u.max) return false;
    const c = shopCost(s, u);
    if (s.energy < c.e || s.steam < c.s) return false;
    s.energy -= c.e; s.steam -= c.s;
    s.shop[id] = lvl(s, id) + 1;
    return true;
  }

  // Buy as many levels of one Steam Shop upgrade as both currencies allow. Returns how many it bought.
  function buyShopMax(s, id) {
    let n = 0;
    while (n < 100 && buyShop(s, id)) n++;
    return n;
  }

  function buyLab(s, id) {
    const u = LAB.find(x => x.id === id);
    if (!u || s.lab[id] || s.iso < u.iso || s.steam < u.s) return false;
    s.iso -= u.iso; s.steam -= u.s;
    s.lab[id] = true;
    return true;
  }

  // Fallout cost of an upgrade (repeatable ones grow per level).
  function falloutCost(s, u) { return u.fg ? u.f * Math.pow(u.fg, s.perm[u.id] || 0) : u.f; }

  function buyFallout(s, id) {
    const u = FALLOUT.find(x => x.id === id);
    if (!u || (!u.fg && s.perm[id]) || (u.need && !s.perm[u.need])) return false;
    const c = falloutCost(s, u);
    if (s.fallout < c) return false;
    s.fallout -= c;
    s.perm[id] = u.fg ? (s.perm[id] || 0) + 1 : true;
    applyStarts(s);
    for (const h of HOOKS) if (h.onFallout) h.onFallout(s, id);
    return true;
  }

  // Go Critical: needs critNeed of the top open tier.
  function critNeed(s) {
    const top = openTiers(s) - 1;
    return { tier: top, count: BAL.critNeed + BAL.critNeedStep * s.crit };
  }

  function canCrit(s) {
    const n = critNeed(s);
    return s.tiers[n.tier].bought >= n.count;
  }

  function critical(s) {
    if (!canCrit(s)) return false;
    s.crit++;
    newRun(s);
    s.heat = 0;
    s.lastEvent = { type: "crit" };
    return true;
  }

  // Meltdown: Fallout for how far past 1e80 the run got, everything but Fallout upgrades resets.
  function falloutFor(s) {
    if (s.best < BAL.meltdownAt) return 0;
    return Math.floor(5 * Math.pow(1.5, Math.log10(s.best) - Math.log10(BAL.meltdownAt)));
  }

  // Energy the run must reach for one more Fallout than it would get now (so you can judge pushing on).
  function nextFalloutAt(s) {
    const want = Math.max(1, falloutFor(s) + 1);
    // falloutFor = floor(5 * 1.5^x), x = orders of magnitude past meltdownAt: solve 5 * 1.5^x >= want for x.
    const x = Math.max(0, Math.log(want / 5) / Math.log(1.5));
    return BAL.meltdownAt * Math.pow(10, x);
  }

  function meltdown(s) {
    const f = falloutFor(s);
    if (!f) return false;
    for (const h of HOOKS) if (h.beforeMeltdown) h.beforeMeltdown(s);   // e.g. the page backs the run up first
    // Remember the run for the Logbook before it resets.
    s.history = [{ run: s.meltdowns + 1, time: s.stats.runTime, fallout: f, best: s.best,
      clean: s.stats.runVents ? s.stats.runClean / s.stats.runVents : 0 }].concat(s.history || []).slice(0, BAL.historyKeep);
    s.fallout += f;
    s.meltdowns++;
    s.crit = 0; s.heat = 0; s.steam = 0; s.iso = 0; s.scram = 0; s.best = 0;
    s.shop = {};
    if (!s.perm.keeplab) s.lab = {};
    for (const h of HOOKS) if (h.afterMeltdown) h.afterMeltdown(s);   // e.g. Fusion keeps the reactor automated
    s.stats.runTime = 0; s.stats.runVents = 0; s.stats.runClean = 0;
    s.rhythm = 0;
    newRun(s);
    applyStarts(s);
    s.lastEvent = { type: "meltdown", fallout: f };
    return true;
  }

  // ---- Numbers for people ----------------------------------------------------------------------------------
  // Three ways to write big numbers, picked in the Logbook (the page sets CM.notation):
  //   "letters"     1.23K, 4.56M ... up to Dc (1e33), then 1.23e40
  //   "scientific"  1.23e3, 4.56e6 from 1,000 up
  //   "engineering" exponents in steps of 3: 1.23e3, 45.6e6, 789e9 (easy to compare with letters)
  const SUFFIX = ["", "K", "M", "B", "T", "Qa", "Qi", "Sx", "Sp", "Oc", "No", "Dc"];
  const NOTATIONS = ["letters", "scientific", "engineering"];
  function fmt(n, places = 2) {
    if (!isFinite(n)) return "∞";
    if (n < 0) return "-" + fmt(-n, places);
    if (n < 1000) return n < 10 && n % 1 ? n.toFixed(1) : Math.floor(n).toString();
    let x = Math.floor(Math.log10(n));
    let m = n / Math.pow(10, x);
    // Rounding can push the mantissa to 10.00 (9.996e5 -> "10.00e5"): carry it over.
    if (+m.toFixed(places) >= 10) { x++; m = n / Math.pow(10, x); }
    if (CM.notation === "scientific") return m.toFixed(places) + "e" + x;
    if (CM.notation === "engineering") {
      const x3 = Math.floor(x / 3) * 3, m3 = n / Math.pow(10, x3);
      return m3.toFixed(m3 >= 100 ? 0 : m3 >= 10 ? 1 : places) + "e" + x3;
    }
    const e = Math.floor(x / 3);
    if (e < SUFFIX.length) {
      const v = n / Math.pow(1000, e);
      return (+v.toFixed(places) >= 1000 && e + 1 < SUFFIX.length ? (v / 1000).toFixed(places) + SUFFIX[e + 1] : v.toFixed(places) + SUFFIX[e]);
    }
    return m.toFixed(places) + "e" + x;
  }

  // ---- Save / load ------------------------------------------------------------------------------------------
  // save.js owns versions, migrations, checks and backups; these two only turn a state into data and back.
  // fromData() starts from a fresh state and lays the saved values over it, so anything a newer version added
  // gets its default and nothing the player earned is dropped.
  function save(s) { return JSON.stringify(s); }
  function load(text) {
    try { return fromData(JSON.parse(text)); } catch (e) { return newState(); }
  }
  function fromData(d) {
    const s = newState();
    if (d && typeof d === "object") {
      Object.assign(s, d);
      s.stats = Object.assign(newState().stats, d.stats || {});
      s.auto = Object.assign(newState().auto, d.auto || {});
      s.history = Array.isArray(d.history) ? d.history : [];
      s.rhythm = +d.rhythm || 0;
      // A save from a shorter tier list still loads.
      s.tiers = BAL.tiers.map((_, i) => (d.tiers && d.tiers[i]) || { amount: 0, bought: 0 });
      s.shop = Object.assign({}, d.shop); s.lab = Object.assign({}, d.lab); s.perm = Object.assign({}, d.perm);
    }
    for (const h of HOOKS) if (h.fromData) h.fromData(s, d || {});
    return s;
  }

  // Later areas register here: {fissionMult(s), valveClean(s), onFallout(s, id), fromData(s, d)}.
  const HOOKS = [];

  const CM = {
    BAL, SHOP, LAB, FALLOUT, NOTATIONS, notation: "letters",
    newState, tick, vent, ventPreview, buyTier, tierQuote, tierCost, tierMult, buyShop, buyShopMax, shopCost,
    buyLab, buyFallout, critical, canCrit, critNeed, meltdown, falloutFor, nextFalloutAt, openTiers, activeTiers,
    heatRate, heatBonus, globalMult, energyRate, baseRate, cleanBand, rhythmMult, lvl, fmt, save, load,
    fromData, falloutCost, HOOKS,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = CM;
  else root.CM = CM;
})(this);

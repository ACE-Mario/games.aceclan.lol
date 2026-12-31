/* Critical Mass, area 2: FUSION. Rules and numbers only (the page is ui.js + fusion-ui.js).
 *
 * Opened by the "Fusion" Fallout upgrade. From then on the fission reactor (core.js) keeps running beside it and
 * Fusion's own reset never touches it: area 1 becomes the hub that area 2 feeds and draws from.
 *
 * How it works, in one paragraph:
 *   A tokamak burns deuterium-tritium plasma and makes Helium (the main currency). Output is
 *   Density x Temperature x Confinement: three buy lines (Injectors, Heaters, Coils), so the weakest one is always
 *   the obvious next buy, and every 10 levels of a line doubles it. Burning plasma uses Tritium; the ring of wall
 *   slots around the plasma is the layout puzzle: Blankets breed Tritium (more next to Multipliers), Ports raise
 *   how many Injectors/Heaters the vessel can take, Shields soften wall wear. Breed more than you burn (the
 *   breeding ratio, TBR) or the plasma starves. The hands-on part is Plasma Trim: bursts (ELMs) build up every
 *   few seconds; trim inside the window to grow a Confinement streak that multiplies output. Missing one only
 *   wears the wall (output drops until it's repaired, it heals by itself too); nothing is ever wiped.
 *   Q (fusion power / heating power) climbs with Density x Confinement; Q 1, Q 5 (ignition) and Q 10 are milestones.
 *   Quench resets the plasma (Helium and the three lines) for Flux, paid on your best-ever peak, so a Quench only
 *   pays when you beat it. Flux buys the research tree, which you can respec for free at any Quench.
 *
 * Balance: everything tunable is in FBAL / FRESEARCH / PARTS. Sim: `node incremental/sim/fusion_sim.js`.
 */
(function (root) {
  "use strict";
  const CM = root.CM || (typeof require === "function" ? require("./core.js") : null);

  // ---- Balance table ----------------------------------------------------------------------------------------
  const FBAL = {
    // The three lines. value = (1 + level) x 2^floor(level / 10) x research. cost = base x grow^level (Helium),
    // Coils also cost Steam from the reactor (mixed costs keep area 1 useful).
    lines: [
      { id: "n",   name: "Injectors", stat: "Density",     cost: 10, grow: 1.32, capped: true },
      { id: "T",   name: "Heaters",   stat: "Temperature", cost: 15, grow: 1.36, capped: true },
      { id: "tau", name: "Coils",     stat: "Confinement", cost: 25, grow: 1.42, steam: 40, steamGrow: 1.3 },
    ],
    capBase: 15,          // Injector and Heater levels the vessel takes with no Ports...
    capPerPort: 10,       // ...plus this many per Port in the ring
    ringStart: 12,        // wall slots around the plasma (research makes it 16, then 20)
    startTritium: 60,     // Tritium in the tank when Fusion opens (and the floor after a Quench)
    burn: 0.05,           // Tritium burnt per second per point of Density
    breed: 0.02,          // Tritium bred per second per point of Density per Blanket
    multBoost: 0.5,       // each Multiplier next to a Blanket: +50% breeding
    starved: 0.05,        // output share with an empty Tritium tank
    emergencyHe: 100,     // Helium per Tritium for a Blanket when the tank is dry and the ring can't refill it
    // Q = Density x Confinement x qScale. Q 1 at Density x Confinement x streak = 200.
    qScale: 0.005,
    // Plasma Trim
    elmEvery: [6, 11],    // seconds between bursts (random in this range)
    elmWarn: 1.6,         // seconds of "building up" warning before the window
    elmWindow: 1.0,       // seconds the trim window stays open
    streakStep: 0.05,     // +5% output per trim in a row...
    streakMax: 20,        // ...up to 20 in a row (x2)
    wearPerMiss: 0.08,    // wall wear from a missed burst (x0.85 per Shield, min 30% of it)
    wearHeal: 0.004,      // the wall heals this much per second by itself
    wearFloor: 0.4,       // a fully worn wall still gives 40% output
    falseTrim: 3,         // trimming with no burst knocks this many off the streak
    // Links to the reactor
    fissionLinkDiv: 10,   // Helium x (1 + log10(1 + reactor Energy/s) / this)
    toFission: 1.5,       // reactor production x (1 + log10(1 + Helium made ever))^this
    // Quench
    quenchAt: 1e7,        // peak Helium a Quench needs
    // Flux for a peak P = floor(fluxMult x sqrt(P / quenchAt)). Paid as the difference to your best peak so far.
    fluxMult: 2,
    quenchBoost: 0.5,     // every Quench done: Helium x(1 + 0.5 per Quench), so each run is quicker than the last
    starForgeQ: 10,
  };

  // Ring parts. Cost = tritium x grow^owned (+ Fallout for Ports). Selling refunds the last one's price.
  const PARTS = [
    { id: "blanket", name: "Lithium Blanket", desc: "Breeds Tritium from the plasma's neutrons", tri: 20, grow: 1.6 },
    { id: "mult",    name: "Beryllium Multiplier", desc: "Blankets on either side breed +50%", tri: 45, grow: 1.75 },
    { id: "port",    name: "Service Port",    desc: "+10 Injector and Heater levels the vessel can take", tri: 120, grow: 2.2, fall: 1, fallGrow: 2 },
    { id: "shield",  name: "Tungsten Shield", desc: "Missed bursts wear the wall 15% less", tri: 35, grow: 1.7 },
  ];

  // Research: Flux (+ some Tritium / Fallout). `branch` "active"/"idle" tiers 2-3 can't be mixed with the other
  // branch's same tier (pick your playstyle; respec at any Quench). `need` = must own first.
  const FRESEARCH = [
    { id: "hands",   branch: "active", tier: 1, name: "Fast Hands",      desc: "Trim window +0.4 s", flux: 1 },
    { id: "deep",    branch: "active", tier: 2, name: "Deep Streak",     desc: "Streak goes to 30 (x2.5)", flux: 2, need: "hands" },
    { id: "pulse",   branch: "active", tier: 3, name: "Perfect Pulse",   desc: "Each trim also gives 3 s of Helium at once", flux: 4, need: "deep" },
    { id: "steady",  branch: "idle",   tier: 1, name: "Steady Field",    desc: "Missed bursts wear the wall half as much", flux: 1 },
    { id: "elmcoil", branch: "idle",   tier: 2, name: "ELM Coils",       desc: "Trims 60% of bursts for you (streak up to 8)", flux: 2, need: "steady" },
    { id: "calm",    branch: "idle",   tier: 3, name: "Calm Plasma",     desc: "Bursts 40% rarer, Helium x1.5", flux: 4, need: "elmcoil" },
    { id: "rail",    branch: "core", name: "Injector Rail",   desc: "Autobuys Injectors, Heaters and Coils", flux: 1 },
    { id: "li6",     branch: "core", name: "Lithium-6",       desc: "Blankets breed x2", flux: 2, tri: 100 },
    { id: "vessel",  branch: "core", name: "Bigger Vessel",   desc: "Ring grows to 16 slots", flux: 2, tri: 200 },
    { id: "scoil",   branch: "core", name: "Superconductors", desc: "Confinement x2", flux: 3 },
    { id: "link",    branch: "core", name: "Turbine Link",    desc: "The reactor's Pressure Valve vents as well as you do; reactor boost x2", flux: 3 },
    { id: "vessel2", branch: "core", name: "Bigger Vessel II", desc: "Ring grows to 20 slots", flux: 5, tri: 2000, fall: 10, need: "vessel" },
    { id: "forge",   branch: "core", name: "Star Forge",      desc: "Opens area 3 (needs Q 10). Being designed", flux: 8, next: true },
  ];

  // ---- State ------------------------------------------------------------------------------------------------
  function newFusion() {
    return {
      on: false,
      helium: 0, tritium: FBAL.startTritium, flux: 0, fluxSpent: 0,
      lv: { n: 0, T: 0, tau: 0 },
      ring: Array(FBAL.ringStart).fill(""),
      wall: 1,             // 0..1, output x (floor + (1 - floor) x wall)
      streak: 0,
      elm: { next: 8, phase: "calm", t: 0 },   // phase: calm -> warn -> open -> calm
      peak: 0,             // most Helium held this Quench
      bestPeak: 0,         // best peak ever (Flux is paid on beating it)
      quenches: 0,
      research: {},
      q: { q1: false, q5: false, q10: false },
      made: 0,             // Helium made ever (boosts the reactor)
      autoClock: 0,
      stats: { trims: 0, misses: 0, bestStreak: 0, time: 0 },
      // Confinement quality this Quench: time-weighted streak share (0..1). A Quench pays up to x2 Flux on it,
      // so trimming well pays in Flux, not only in Helium (a Helium multiplier alone barely moves pacing).
      qualT: 0, runT: 0,
    };
  }

  function F(s) { return s.fusion; }
  const has = (s, id) => !!s.fusion.research[id];

  // ---- Derived numbers ---------------------------------------------------------------------------------------
  function lineValue(s, id) {
    const L = F(s).lv[id];
    let v = (1 + L) * Math.pow(2, Math.floor(L / 10));
    if (id === "tau" && has(s, "scoil")) v *= 2;
    return v;
  }
  function count(s, part) { return F(s).ring.filter(x => x === part).length; }
  function ringSize(s) { return FBAL.ringStart + (has(s, "vessel") ? 4 : 0) + (has(s, "vessel2") ? 4 : 0); }
  function cap(s) { return FBAL.capBase + FBAL.capPerPort * count(s, "port"); }

  function lineCost(s, id) {
    const l = FBAL.lines.find(x => x.id === id), L = F(s).lv[id];
    return { he: l.cost * Math.pow(l.grow, L), steam: l.steam ? l.steam * Math.pow(l.steamGrow, L) : 0 };
  }
  function lineCapped(s, id) {
    const l = FBAL.lines.find(x => x.id === id);
    return l.capped && F(s).lv[id] >= cap(s);
  }

  // Tritium per second bred by the ring, and burnt by the plasma.
  function breeding(s) {
    const r = F(s).ring, n = r.length, d = lineValue(s, "n");
    let total = 0;
    for (let i = 0; i < n; i++) {
      if (r[i] !== "blanket") continue;
      const m = (r[(i + 1) % n] === "mult") + (r[(i - 1 + n) % n] === "mult");
      total += FBAL.breed * d * (1 + FBAL.multBoost * m) * (has(s, "li6") ? 2 : 1);
    }
    return total;
  }
  function burning(s) { return FBAL.burn * lineValue(s, "n"); }
  function tbr(s) { const b = burning(s); return b > 0 ? breeding(s) / b : 0; }

  // Q climbs with Density x Confinement, and a steady plasma (your trim streak) holds its heat better.
  function qValue(s) { return lineValue(s, "n") * lineValue(s, "tau") * FBAL.qScale * streakMult(s); }

  function streakMax(s) { return has(s, "deep") ? 30 : has(s, "elmcoil") ? 8 : FBAL.streakMax; }
  function streakMult(s) { return 1 + FBAL.streakStep * F(s).streak; }
  function wallMult(s) { return FBAL.wearFloor + (1 - FBAL.wearFloor) * F(s).wall; }

  function qMult(s) {
    const f = F(s);
    return (f.q.q1 ? 2 : 1) * (f.q.q5 ? 3 : 1) * (f.q.q10 ? 2 : 1);
  }

  // Helium per second (before the starved check, which tick applies).
  function heliumRate(s) {
    const f = F(s);
    if (!f.on) return 0;
    let r = lineValue(s, "n") * lineValue(s, "T") * lineValue(s, "tau");
    r *= streakMult(s) * wallMult(s) * qMult(s);
    r *= 1 + Math.log10(1 + CM.energyRate(s)) / FBAL.fissionLinkDiv;
    if (has(s, "calm")) r *= 1.5;
    r *= 1 + FBAL.quenchBoost * f.quenches;
    if (f.tritium <= 0 && tbr(s) < 1) r *= FBAL.starved;
    return r;
  }

  // What Fusion gives the reactor (registered as a core.js hook).
  function fissionMult(s) {
    const f = s.fusion;
    if (!f || !f.on) return 1;
    return Math.pow(1 + Math.log10(1 + f.made), FBAL.toFission) * (has(s, "link") ? 2 : 1);
  }

  // ---- Time passing -------------------------------------------------------------------------------------------
  // rng: optional () => [0,1) so the sim can be repeatable.
  function tick(s, dt, away = false, rng = Math.random) {
    const f = F(s);
    if (!f || !f.on) return;
    f.stats.time += dt;

    // Tritium: bred by the ring, burnt by the plasma.
    f.tritium = Math.max(0, f.tritium + (breeding(s) - burning(s)) * dt);

    f.runT += dt;
    f.qualT += dt * f.streak / streakMax(s);

    const he = heliumRate(s) * dt;
    f.helium += he; f.made += he;
    if (f.helium > f.peak) f.peak = f.helium;

    // The wall heals slowly by itself.
    f.wall = Math.min(1, f.wall + FBAL.wearHeal * dt);

    // Bursts (ELMs). Away from the page nobody trims: bursts just pass (ELM Coils still catch theirs).
    const e = f.elm;
    e.t += dt;
    if (e.phase === "calm" && e.t >= e.next) { e.phase = "warn"; e.t = 0; }
    else if (e.phase === "warn" && e.t >= FBAL.elmWarn) {
      e.phase = "open"; e.t = 0;
      e.auto = has(s, "elmcoil") && rng() < 0.6;
    }
    else if (e.phase === "open") {
      if (e.auto && e.t >= windowSecs(s) * 0.5) { hit(s, true, rng); }
      // Missed. While the player is away the burst passes harmlessly (no wall wear: being away must never
      // cost progress), but there's no streak either.
      else if (e.t >= windowSecs(s)) { if (away) { f.streak = 0; nextElm(s, rng); } else miss(s, rng); }
    }

    // Quench target: milestones
    const q = qValue(s);
    if (q >= 1) f.q.q1 = true;
    if (q >= 5) f.q.q5 = true;
    if (q >= 10) f.q.q10 = true;

    // Injector Rail autobuys the cheapest line it can.
    if (has(s, "rail") && f.autoRail !== false) {
      f.autoClock += dt;
      if (f.autoClock >= 0.5) {
        f.autoClock = 0;
        for (let k = 0; k < 20; k++) {
          const id = cheapestLine(s);
          if (!id || !buyLine(s, id)) break;
        }
      }
    }
  }

  function windowSecs(s) { return FBAL.elmWindow + (has(s, "hands") ? 0.4 : 0); }

  function nextElm(s, rng = Math.random) {
    const e = F(s).elm, [a, b] = FBAL.elmEvery;
    e.phase = "calm"; e.t = 0; e.auto = false;
    e.next = (a + (b - a) * rng()) * (has(s, "calm") ? 1.4 : 1);
  }

  function hit(s, auto = false, rng = Math.random) {
    const f = F(s);
    f.streak = Math.min(streakMax(s), f.streak + 1);
    if (f.streak > f.stats.bestStreak) f.stats.bestStreak = f.streak;
    f.stats.trims++;
    let bonus = 0;
    if (!auto && has(s, "pulse")) { bonus = heliumRate(s) * 3; f.helium += bonus; f.made += bonus; if (f.helium > f.peak) f.peak = f.helium; }
    nextElm(s, rng);
    f.lastEvent = { type: "trim", auto, bonus, streak: f.streak };
  }

  function miss(s, rng = Math.random) {
    const f = F(s);
    let w = FBAL.wearPerMiss * Math.max(0.3, Math.pow(0.85, count(s, "shield")));
    if (has(s, "steady")) w *= 0.5;
    f.wall = Math.max(0, f.wall - w);
    f.streak = 0;
    f.stats.misses++;
    nextElm(s, rng);
    f.lastEvent = { type: "miss", wear: w };
  }

  // The player presses Trim. Inside the window: a hit. Any other time: the streak takes a knock (no spamming).
  function trim(s, rng = Math.random) {
    const f = F(s);
    if (!f || !f.on) return null;
    if (f.elm.phase === "open") { hit(s, false, rng); return f.lastEvent; }
    f.streak = Math.max(0, f.streak - FBAL.falseTrim);
    f.lastEvent = { type: "early" };
    return f.lastEvent;
  }

  // ---- Buying -------------------------------------------------------------------------------------------------
  function canLine(s, id) {
    const c = lineCost(s, id);
    return !lineCapped(s, id) && F(s).helium >= c.he && s.steam >= c.steam;
  }
  function buyLine(s, id) {
    if (!canLine(s, id)) return false;
    const c = lineCost(s, id);
    F(s).helium -= c.he; s.steam -= c.steam;
    F(s).lv[id]++;
    return true;
  }
  // The line that's cheapest right now (in Helium) and not capped: what the Rail and the sim buy.
  function cheapestLine(s) {
    let best = null, bc = Infinity;
    for (const l of FBAL.lines) {
      if (lineCapped(s, l.id)) continue;
      const c = lineCost(s, l.id).he;
      if (c < bc) { bc = c; best = l.id; }
    }
    return best;
  }

  function partCost(s, id, owned = count(s, id)) {
    const p = PARTS.find(x => x.id === id);
    return { tri: p.tri * Math.pow(p.grow, owned), fall: p.fall ? p.fall * Math.pow(p.fallGrow, owned) : 0 };
  }
  // Emergency Blanket: with the tank dry and the ring breeding less than it burns, Tritium can't come back by
  // itself, and Blankets cost Tritium. So then a Blanket can be paid in Helium instead (never a dead end).
  function dry(s) { return F(s).tritium < partCost(s, "blanket").tri && breeding(s) < burning(s); }
  function emergencyCost(s) { return dry(s) ? partCost(s, "blanket").tri * FBAL.emergencyHe : 0; }
  // allowHelium: the page passes true (the player clicked); the sim bot doesn't, so balance runs stay as tuned.
  function place(s, slot, id, allowHelium = false) {
    const f = F(s);
    if (slot < 0 || slot >= f.ring.length || f.ring[slot]) return false;
    const c = partCost(s, id);
    const he = id === "blanket" && allowHelium ? emergencyCost(s) : 0;
    if (he && f.helium >= he) { f.helium -= he; f.ring[slot] = id; return true; }
    if (f.tritium < c.tri || s.fallout < c.fall) return false;
    f.tritium -= c.tri; s.fallout -= c.fall;
    f.ring[slot] = id;
    return true;
  }
  // Take a part out: refunds exactly what the last one of its kind cost, so trying layouts costs nothing.
  function remove(s, slot) {
    const f = F(s), id = f.ring[slot];
    if (!id) return false;
    f.ring[slot] = "";
    const c = partCost(s, id);              // count is now one lower = the price that part was bought at
    f.tritium += c.tri; s.fallout += c.fall;
    // A removed Port can leave lines over the cap: they stay (you keep what you bought), you just can't add more.
    return true;
  }

  function researchCost(s, r) { return { flux: r.flux, tri: r.tri || 0, fall: r.fall || 0 }; }
  function researchBlocked(s, r) {
    const f = F(s);
    if (f.research[r.id]) return "owned";
    if (r.need && !f.research[r.need]) return "needs " + FRESEARCH.find(x => x.id === r.need).name;
    if (r.tier >= 2) {
      const other = FRESEARCH.find(x => x.tier === r.tier && x.branch !== r.branch && x.branch !== "core" && f.research[x.id]);
      if (other) return "you picked " + other.name;
    }
    if (r.id === "forge" && !f.q.q10) return "needs Q 10";
    return "";
  }
  function buyResearch(s, id) {
    const f = F(s), r = FRESEARCH.find(x => x.id === id);
    if (!r || researchBlocked(s, r)) return false;
    const c = researchCost(s, r);
    if (f.flux < c.flux || f.tritium < c.tri || s.fallout < c.fall) return false;
    f.flux -= c.flux; f.fluxSpent += c.flux; f.tritium -= c.tri; s.fallout -= c.fall;
    f.research[id] = true;
    resizeRing(s);
    return true;
  }
  function resizeRing(s) {
    const f = F(s), want = ringSize(s);
    while (f.ring.length < want) f.ring.push("");
  }

  // ---- Quench ---------------------------------------------------------------------------------------------------
  function fluxFor(peak) { return peak >= FBAL.quenchAt ? Math.floor(FBAL.fluxMult * Math.sqrt(peak / FBAL.quenchAt)) : 0; }
  // Flux a Quench pays now: what the better of (this peak, best peak) is worth, minus what you already got.
  function quality(s) { const f = F(s); return f.runT > 0 ? Math.min(1, f.qualT / f.runT) : 0; }
  function quenchGain(s) {
    const f = F(s);
    const base = Math.max(0, fluxFor(Math.max(f.peak, f.bestPeak)) - fluxFor(f.bestPeak));
    return Math.floor(base * (1 + quality(s)));
  }
  // Peak Helium this Quench needs for one more Flux.
  function nextFluxAt(s) {
    const f = F(s), have = fluxFor(Math.max(f.peak, f.bestPeak));
    return FBAL.quenchAt * Math.pow((have + 1) / FBAL.fluxMult, 2);
  }
  // Quench: allowed once you've reached quenchAt this time (even if it pays 0, e.g. to respec).
  // respec = also refund every research (Flux, Tritium and Fallout come back).
  function canQuench(s) { return F(s).peak >= FBAL.quenchAt; }
  function quench(s, respec = false) {
    const f = F(s);
    if (!canQuench(s) && !respec) return false;
    const gain = quenchGain(s);
    f.flux += gain;
    f.bestPeak = Math.max(f.bestPeak, f.peak);
    f.quenches++;
    f.helium = 0; f.peak = 0; f.streak = 0; f.wall = 1; f.qualT = 0; f.runT = 0;
    f.lv = { n: 0, T: 0, tau: 0 };
    f.tritium = Math.max(f.tritium, FBAL.startTritium);
    if (respec) {
      for (const r of FRESEARCH) if (f.research[r.id] && !r.next) {
        f.flux += r.flux; f.fluxSpent -= r.flux; f.tritium += r.tri || 0; s.fallout += r.fall || 0;
        delete f.research[r.id];
      }
      // A smaller vessel: parts in slots that no longer exist are refunded.
      const want = ringSize(s);
      while (f.ring.length > want) { if (f.ring[f.ring.length - 1]) remove(s, f.ring.length - 1); f.ring.pop(); }
    }
    nextElm(s);
    f.lastEvent = { type: "quench", flux: gain };
    return true;
  }

  function giveAutomation(s) {
    for (const id of ["auto12", "auto34", "auto56", "valve"]) s.lab[id] = true;
  }

  // ---- Wiring into core.js ------------------------------------------------------------------------------------
  CM.HOOKS.push({
    fissionMult,
    afterMeltdown: (s) => { if (s.fusion && s.fusion.on) giveAutomation(s); },
    valveClean: (s) => !!(s.fusion && s.fusion.on && s.fusion.research.link),
    // Opening Fusion hands the reactor over to automation: every autobuyer line and the Pressure Valve are built,
    // so area 1 keeps growing (and making Steam and Fallout) while the player's hands are on the plasma.
    onFallout: (s, id) => { if (id === "fusion") { s.fusion.on = true; giveAutomation(s); } },
    // Old saves (and saves from before Fusion existed) get a fresh fusion block; saved values are laid over it.
    fromData: (s, d) => {
      const f = newFusion(), sf = d.fusion || {};
      Object.assign(f, sf);
      f.lv = Object.assign({ n: 0, T: 0, tau: 0 }, sf.lv);
      f.q = Object.assign({ q1: false, q5: false, q10: false }, sf.q);
      f.research = Object.assign({}, sf.research);
      f.stats = Object.assign(newFusion().stats, sf.stats);
      f.elm = Object.assign(newFusion().elm, sf.elm);
      f.ring = Array.isArray(sf.ring) ? sf.ring.slice() : f.ring;
      if (s.perm && s.perm.fusion) { f.on = true; giveAutomation(s); }
      s.fusion = f;
      resizeRing(s);
    },
  });
  // newState() runs before hooks know about it: give every new state its fusion block.
  const baseNew = CM.newState;
  CM.newState = function () { const s = baseNew(); s.fusion = newFusion(); return s; };

  const CMF = {
    FBAL, PARTS, FRESEARCH,
    newFusion, tick, trim, lineValue, lineCost, lineCapped, canLine, buyLine, cheapestLine, cap, count, ringSize,
    breeding, burning, tbr, qValue, streakMax, streakMult, wallMult, qMult, heliumRate, fissionMult, windowSecs,
    partCost, dry, emergencyCost, place, remove, quality, researchBlocked, buyResearch, fluxFor, quenchGain, nextFluxAt, canQuench, quench,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = CMF;
  else root.CMF = CMF;
})(typeof window !== "undefined" ? window : globalThis);

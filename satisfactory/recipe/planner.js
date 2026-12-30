// ACE factory planner: turns a wish list ("60 Motors a minute") into machines, using the solver in lp.js.
//
//   const P = AcePlan.create(data)          data = data.json (see tools/satisfactory/recipe_gamedata.py)
//   P.plan(opts)      -> one plan (machines per recipe, raw resources, power, every item's flow)
//   P.research(item, opts) -> every recipe that makes `item`, each costed as if it were the only way to make it
//   P.alternatesWorth(opts, done) -> for a plan, how much each alternate you DON'T have would save (async, chunks)
//
// opts (all optional except targets):
//   targets  [{ item, rate }]   items wanted, per minute (in "max" mode, the rates are only the mix: 2:1 etc.)
//   mode     "rate" (make exactly this much) | "max" (make as much as the resource limits allow)
//   goal     "resources" (fewest raw resources, rare ones count more) | "power" | "machines" | "res:<id>" (least of one)
//   off      Set or array of recipe ids that may NOT be used (alternates you haven't unlocked, recipes you dislike)
//   force    { item: recipeId }  only this recipe may make that item
//   limits   { resourceId: most per minute }   (missing = the whole map's amount)
//   have     [{ item, rate }]    items you already make somewhere else and can feed in for free
//   water    true = count water as a (cheap) resource; false = water is free
//   sloops   Somersloops you can spare (0 = none). The planner puts them where they help the goal most: a machine
//            with every slot filled makes twice the output from the same inputs and draws four times the power
//
// Variables in the linear program: one per usable recipe (machines at 100 % clock), one per raw resource
// (amount mined a minute), one per "have" item (amount fed in), plus a scale for "max" mode. With Somersloops, each
// recipe that can take them gets a second column: the same recipe in machines with every slot filled.
(function (root) {
  "use strict";
  const LP = root.AceLP || (typeof require !== "undefined" ? require("./lp.js") : null);
  const TINY = 1e-6;

  function create(data) {
    const items = data.items, recipes = data.recipes, buildings = data.buildings, resources = data.resources;
    // how rare each resource is: iron (the most common solid) counts 1, uranium about 44, water ~0
    const BASE = resources.OreIron || 92100;
    const weight = {};
    for (const k in resources) weight[k] = k === "Water" ? 0 : BASE / resources[k];

    // made[item] = recipe ids that list the item as a product; rates per minute at 100 % clock
    const made = {};
    const per = {};                                  // per[recipe] = { item: net per minute for one machine }
    for (const id in recipes) {
      const r = recipes[id], f = 60 / r.t, net = {};
      for (const [it, n] of r.i) net[it] = (net[it] || 0) - n * f;
      for (const [it, n] of r.p) { net[it] = (net[it] || 0) + n * f; (made[it] = made[it] || []).push(id); }
      per[id] = net;
    }
    // MW it takes to get one of a raw resource a minute out of the ground (miners, extractors, wells), for the
    // chosen miner Mk and node purity; o.mining = { mk: 1|2|3, purity: "impure"|"normal"|"pure" } or null = don't count.
    // Same numbers as modelcalc.js: Miner Mk.1/2/3 60/120/240 a minute for 5/15/45 MW, Water Extractor 120 m³ for
    // 20 MW, Oil Extractor 120 m³ for 40 MW, Nitrogen Gas 60 m³ a satellite with a 150 MW Pressurizer per 8.
    const PUR = { impure: 0.5, normal: 1, pure: 2 }, MINER = { 1: [60, 5], 2: [120, 15], 3: [240, 45] };
    function digMW(k, mining) {
      if (!mining || resources[k] == null) return 0;
      const pur = PUR[mining.purity] || 1, m = MINER[mining.mk] || MINER[2];
      if (k === "Water") return 20 / 120;
      if (k === "LiquidOil") return 40 / (120 * pur);
      if (k === "NitrogenGas") return 150 / (8 * 60 * pur);
      return m[1] / (m[0] * pur);
    }
    function digCount(k, rate, mining) {
      if (!mining || resources[k] == null) return null;
      const pur = PUR[mining.purity] || 1, m = MINER[mining.mk] || MINER[2];
      const each = k === "Water" ? 120 : k === "LiquidOil" ? 120 * pur : k === "NitrogenGas" ? 60 * pur : m[0] * pur;
      const name = k === "Water" ? "Water Extractor" : k === "LiquidOil" ? "Oil Extractor" : k === "NitrogenGas" ? "Well satellite" : "Miner Mk." + (MINER[mining.mk] ? mining.mk : 2);
      return { name, count: rate / each };
    }
    const mw = (id) => { const r = recipes[id]; return r.mw != null ? r.mw : (buildings[r.b] ? buildings[r.b][1] : 0); };
    // Somersloop slots per building (same table as SLOOPS in modelcalc.js). Power plants can't take them.
    const SLOOPS = { SmelterMk1: 1, ConstructorMk1: 1, AssemblerMk1: 2, FoundryMk1: 2, OilRefinery: 2, Converter: 2,
      ManufacturerMk1: 4, Blender: 4, HadronCollider: 4, QuantumEncoder: 4 };
    const slotsOf = (id) => (recipes[id].gen ? 0 : SLOOPS[recipes[id].b] || 0);
    // perSl[recipe] = net per minute for one machine with every Somersloop slot filled: products doubled, inputs the same
    const perSl = {};
    for (const id in recipes) {
      if (!slotsOf(id)) continue;
      const r = recipes[id], f = 60 / r.t, net = {};
      for (const [it, n] of r.i) net[it] = (net[it] || 0) - n * f;
      for (const [it, n] of r.p) net[it] = (net[it] || 0) + 2 * n * f;
      perSl[id] = net;
    }

    function plan(o) {
      const targets = (o.targets || []).filter((t) => items[t.item] && t.rate > 0);
      if (!targets.length) return { status: "empty" };
      const off = o.off instanceof Set ? o.off : new Set(o.off || []);
      const force = o.force || {};
      const usable = (rid, item) => {
        if (off.has(rid) && !Object.values(force).includes(rid)) return false;
        // a pinned item may only be made as the MAIN product of its pinned recipe; recipes that give it as a
        // byproduct (Plastic and Rubber give Heavy Oil Residue) stay allowed
        for (const it in force) if (force[it] !== rid && recipes[rid].p[0][0] === it) return false;
        return true;
      };
      // walk back from the targets to find every item and recipe that could matter
      const itemSet = new Set(), recSet = new Set(), todo = targets.map((t) => t.item);
      for (const h of o.have || []) if (items[h.item]) todo.push(h.item);
      // "power the machines too": the plan must also make the MW its own machines use, so pull in the power plants
      const selfPower = !!o.selfPower && !!items.Power;
      if (selfPower) todo.push("Power");
      while (todo.length) {
        const it = todo.pop();
        if (itemSet.has(it)) continue;
        itemSet.add(it);
        for (const rid of made[it] || []) {
          if (recSet.has(rid) || !usable(rid, it)) continue;
          recSet.add(rid);
          for (const k in per[rid]) if (!itemSet.has(k)) todo.push(k);
        }
      }
      // recList[j] = recipe id of column j; sl[j] = Somersloops in each machine of that column (0 = plain machines)
      const recList = [...recSet], sl = recList.map(() => 0);
      const nSloops = Math.max(0, Math.floor(+o.sloops || 0));
      if (nSloops) for (const id of [...recSet]) if (slotsOf(id)) { recList.push(id); sl.push(slotsOf(id)); }
      const net = (j) => (sl[j] ? perSl[recList[j]] : per[recList[j]]);
      // a full set of Somersloops doubles output, and power grows with the square of that: 4 x
      const colMW = (j) => mw(recList[j]) * (sl[j] ? 4 : 1);
      const resList = [...itemSet].filter((k) => resources[k] != null);
      const haveList = (o.have || []).filter((h) => items[h.item] && h.rate > 0);
      const nR = recList.length, nE = resList.length, nH = haveList.length;
      const max = o.mode === "max";
      const n = nR + nE + nH + (max ? 1 : 0), S = n - 1;   // S = the scale column in max mode
      const cost = new Array(n).fill(0);
      const goal = o.goal || "resources";
      const resCost = (k) => (k === "Water" ? (o.water ? 0.02 : 0) : weight[k]);
      for (let j = 0; j < nR; j++) {
        // the goal, plus tiny tie-breakers so equal plans prefer fewer machines and less power
        cost[j] = goal === "power" ? colMW(j) + TINY : goal === "machines" ? 1 : TINY * (1 + colMW(j) / 100);
      }
      for (let j = 0; j < nE; j++) {
        const k = resList[j];
        if (goal === "power") cost[nR + j] = digMW(k, o.mining) + 1e-4 * resCost(k);   // mining power counts too
        else if (goal === "resources") cost[nR + j] = resCost(k);
        else if (goal.startsWith("res:")) cost[nR + j] = k === goal.slice(4) ? 1 : 1e-4 * resCost(k);
        else if (goal !== "power") cost[nR + j] = 1e-4 * resCost(k);
      }
      // free inputs cost nothing, but a whisker more than zero so the plan doesn't pull in unneeded ones
      for (let j = 0; j < nH; j++) cost[nR + nE + j] = 1e-9;
      if (max) {
        // the scale dwarfs everything else, so the solver grows output first, then saves resources
        for (let j = 0; j < S; j++) cost[j] *= 1e-6;
        cost[S] = -1;
      }

      const rows = [];
      const want = {};
      for (const t of targets) want[t.item] = (want[t.item] || 0) + t.rate;
      for (const it of itemSet) {
        const a = {};
        recList.forEach((id, j) => {
          // the Power row: plants add their MW, and with selfPower every machine takes away what it uses
          const v = (net(j)[it] || 0) - (selfPower && it === "Power" ? colMW(j) : 0);
          if (v) a[j] = v;
        });
        const e = resList.indexOf(it); if (e >= 0) a[nR + e] = 1;
        // with selfPower the miners' and extractors' MW has to be made too
        if (selfPower && it === "Power" && o.mining) resList.forEach((k, j) => { const d = digMW(k, o.mining); if (d) a[nR + j] = -d; });
        haveList.forEach((h, j) => { if (h.item === it) a[nR + nE + j] = 1; });
        if (max) { if (want[it]) a[S] = -want[it]; rows.push({ a, op: ">=", b: 0 }); }
        else rows.push({ a, op: ">=", b: want[it] || 0 });
      }
      // mining limits (or, without limits, still a cap so "max" mode can't run away)
      const limits = o.limits || {};
      resList.forEach((k, j) => {
        let lim = limits[k] != null ? limits[k] : resources[k];
        if (o.noLimits && !max && limits[k] == null) return;
        if (lim < 9e15) rows.push({ a: { [nR + j]: 1 }, op: "<=", b: Math.max(0, lim) });
      });
      haveList.forEach((h, j) => rows.push({ a: { [nR + nE + j]: 1 }, op: "<=", b: h.rate }));
      // Somersloops: every machine in a Somersloop column holds a full set, and there are only so many
      if (nSloops) { const a = {}; sl.forEach((s, j) => { if (s) a[j] = s; }); rows.push({ a, op: "<=", b: nSloops }); }

      let sol = LP.solve({ n, cost, rows });
      if (sol.status !== "optimal") return { status: sol.status, targets };
      // 1.5 machines with Somersloops really means 2 machines that each need a full set, so the count above would
      // run short. Cap each such column at the whole machines it got and solve again (the spare Somersloops can
      // move elsewhere); a few rounds settle it, then any column still in fractions is rounded down
      for (let round = 0; nSloops && round < 5; round++) {
        const frac = sl.map((s, j) => s && sol.x[j] > 1e-6 && Math.abs(sol.x[j] - Math.round(sol.x[j])) > 1e-6 ? j : -1).filter((j) => j >= 0);
        if (!frac.length) break;
        for (const j of frac) rows.push({ a: { [j]: 1 }, op: "<=", b: Math.floor(sol.x[j] + 1e-9) });
        const again = LP.solve({ n, cost, rows });
        if (again.status !== "optimal") break;
        sol = again;
      }
      // still in fractions after that: pin every Somersloop column to its whole machines (rounded down) and solve
      // once more; if even that can't be made, plan with no Somersloops at all
      const fracLeft = () => sl.some((s, j) => s && Math.abs(sol.x[j] - Math.round(sol.x[j])) > 1e-6);
      if (nSloops && fracLeft()) {
        const pin = (val) => sl.forEach((s, j) => { if (s) rows.push({ a: { [j]: 1 }, op: "<=", b: val(j) }, { a: { [j]: 1 }, op: ">=", b: val(j) }); });
        const keep = rows.length;
        pin((j) => Math.floor(sol.x[j] + 1e-6));
        let last = LP.solve({ n, cost, rows });
        if (last.status !== "optimal") { rows.length = keep; pin(() => 0); last = LP.solve({ n, cost, rows }); }
        if (last.status === "optimal") sol = last;
      }
      const ctx = { recList, sl, net, colMW, resList, haveList, nR, nE, max, S, targets, want, mining: o.mining || null };
      const first = summarise(sol.x, ctx);
      if (max) return first;
      // the solver works to a small tolerance, so a wanted 60 can come back as 59.98: scale the whole answer up by
      // that sliver (everything stays in proportion) so what's wanted is really made
      let f = 1;
      for (const it in want) { const fl = first.flow[it]; if (!fl) continue;
        const net = fl.made + fl.mined + fl.fed - fl.used;
        if (net > 0 && net < want[it]) f = Math.max(f, want[it] / net); }
      // (Somersloop columns stay whole machines: each one holds a full set, so they aren't scaled)
      return f > 1 && f < 1.01 ? summarise(sol.x.map((v, j) => (j < sl.length && sl[j] ? v : v * f)), ctx) : first;
    }

    // turn the solver's numbers into something the page can draw
    function summarise(x, c) {
      const scale = c.max ? x[c.S] : 1;
      const used = [], flow = {};
      const add = (it, k, v) => { const f = (flow[it] = flow[it] || { made: 0, used: 0, mined: 0, fed: 0, out: 0 }); f[k] += v; };
      let power = 0, made = 0, machines = 0, buildingsTotal = 0, sloopsUsed = 0;   // made = MW from power plants in the plan
      c.recList.forEach((id, j) => {
        const m = x[j];
        if (m < 1e-5) return;                          // dust left by the solver's tiny nudges
        const r = recipes[id], s = c.sl[j], nt = c.net(j);
        // MW as you'd build it: whole machines sharing the work at one clock speed ("2 at 75 %"), and power follows the
        // game's clock curve (clock^1.321929), so that's a bit less than the straight m × MW
        const whole = Math.ceil(m - 1e-6), pw = whole * c.colMW(j) * Math.pow(m / whole, 1.321929);
        // sloops: Somersloops in EACH of these machines (only set on the Somersloop column of a recipe)
        used.push(s ? { id, machines: m, power: pw, sloops: s } : { id, machines: m, power: pw });
        power += pw; made += m * (r.gen || 0); machines += m; buildingsTotal += whole; sloopsUsed += whole * s;
        for (const it in nt) nt[it] > 0 ? add(it, "made", nt[it] * m) : add(it, "used", -nt[it] * m);
      });
      const raw = {};
      let score = 0;
      const mining = {};   // what digs the raw resources up: { item: { name, count } }, and their MW in power
      let digPower = 0;
      c.resList.forEach((k, j) => { const v = x[c.nR + j]; if (v > 1e-4) { raw[k] = v; add(k, "mined", v); score += v * weight[k];
        const d = digCount(k, v, c.mining); if (d) {
          // as built: whole extractors at one clock (wells keep a straight share of their Pressurizers)
          const whole = Math.ceil(d.count - 1e-6), full = v * digMW(k, c.mining);
          d.power = k === "NitrogenGas" ? full : (full / d.count) * whole * Math.pow(d.count / whole, 1.321929);
          mining[k] = d; digPower += d.power; } } });
      power += digPower;
      const fed = {};
      c.haveList.forEach((h, j) => { const v = x[c.nR + c.nE + j]; if (v > 1e-4) { fed[h.item] = (fed[h.item] || 0) + v; add(h.item, "fed", v); } });
      const out = {};
      for (const it in c.want) { out[it] = c.want[it] * scale; add(it, "out", out[it]); }
      // anything made beyond what's used and wanted is a leftover (sink it, or feed it back somewhere)
      const spare = {};
      for (const it in flow) {
        const f = flow[it], extra = f.made + f.mined + f.fed - f.used - f.out;
        if (extra > 1e-4 && it !== "Power") spare[it] = extra;   // spare MW isn't a thing to carry away
      }
      used.sort((a, b) => b.machines - a.machines);
      return { status: "optimal", scale, recipes: used, raw, fed, out, spare, flow, power, digPower, mining, miningSet: c.mining, made, machines, buildings: buildingsTotal, score, sloops: sloopsUsed };
    }

    // every recipe that makes `item`, each tried as the only way to make it (everything else may use any allowed recipe)
    function research(item, o) {
      const rate = (o && o.rate) || 60;
      const list = (made[item] || []).map((rid) => {
        const p = plan(Object.assign({}, o, { targets: [{ item, rate }], mode: "rate", force: Object.assign({}, o && o.force, { [item]: rid }),
          off: new Set([...(o && o.off ? o.off : [])].filter((x) => x !== rid)) }));
        return { id: rid, recipe: recipes[rid], plan: p, locked: !!(o && o.off && new Set(o.off).has(rid)) };
      });
      const ok = list.filter((x) => x.plan.status === "optimal");
      const best = (k) => Math.min(...ok.map((x) => x.plan[k]));
      const b = { score: best("score"), power: best("power"), buildings: best("buildings") };
      for (const x of list) x.best = x.plan.status !== "optimal" ? {} :
        { score: x.plan.score <= b.score + 1e-6, power: x.plan.power <= b.power + 1e-6, buildings: x.plan.buildings <= b.buildings };
      const key = { power: "power", machines: "buildings" }[(o && o.goal) || ""] || "score";
      list.sort((a, b2) => (a.plan.status === "optimal" ? a.plan[key] : Infinity) - (b2.plan.status === "optimal" ? b2.plan[key] : Infinity));
      return list;
    }

    // which switched-off recipes would make this plan cheaper? Runs one plan per recipe, a few at a time so the page
    // stays responsive; done(list) gets [{ id, saving (0..1 of the goal), plan }] best first.
    function alternatesWorth(o, done, progress) {
      const base = plan(o);
      const off = [...(o.off instanceof Set ? o.off : new Set(o.off || []))];
      const key = o.goal === "power" ? "power" : o.goal === "machines" ? "buildings" : "score";
      const out = [];
      let i = 0;
      function step() {
        const end = Math.min(off.length, i + 6);
        for (; i < end; i++) {
          const id = off[i];
          const p = plan(Object.assign({}, o, { off: off.filter((x) => x !== id) }));
          if (p.status !== "optimal" || !p.recipes.some((r) => r.id === id)) continue;
          if (base.status !== "optimal") { out.push({ id, saving: 1, plan: p }); continue; }
          // share of the goal saved; in max mode, how much more comes out
          const saving = o.mode === "max" ? (p.scale - base.scale) / (base.scale || 1) : (base[key] - p[key]) / (Math.abs(base[key]) || 1);
          if (saving > 1e-4) out.push({ id, saving, plan: p });
        }
        if (progress) progress(i, off.length);
        if (i < off.length) setTimeout(step, 0);
        else done(out.sort((a, b) => b.saving - a.saving));
      }
      step();
    }

    return { plan, research, alternatesWorth, weight, made, per, mw, SLOOPS };
  }

  const api = { create };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AcePlan = api;
})(typeof self !== "undefined" ? self : this);

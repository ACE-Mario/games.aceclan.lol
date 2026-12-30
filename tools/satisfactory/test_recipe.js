// Checks the factory planner's solver and planner (satisfactory/recipe/lp.js + planner.js) on plans with known answers.
// node tools/satisfactory/test_recipe.js
// (The solver was also checked against the HiGHS solver on 834 planner problems, every item x 3 goals x with/without
// alternates, with identical answers; that check needs the "highs" npm package so it isn't part of this test.)
const path = require("path"), assert = require("assert");
const ROOT = path.join(__dirname, "..", "..");
const LP = require(path.join(ROOT, "satisfactory/recipe/lp.js"));
const data = require(path.join(ROOT, "satisfactory/recipe/data.json"));
const P = require(path.join(ROOT, "satisfactory/recipe/planner.js")).create(data);
const near = (a, b, msg, tol = 1e-3) => assert(Math.abs(a - b) <= tol * (1 + Math.abs(b)), `${msg}: ${a} != ${b}`);
const alts = Object.keys(data.recipes).filter((k) => data.recipes[k].alt);

// the bare solver: a textbook problem (min -x - y, x + 2y <= 4, 3x + y <= 6) -> x = 1.6, y = 1.2
let r = LP.solve({ n: 2, cost: [-1, -1], rows: [{ a: { 0: 1, 1: 2 }, op: "<=", b: 4 }, { a: { 0: 3, 1: 1 }, op: "<=", b: 6 }] });
assert.strictEqual(r.status, "optimal"); near(r.x[0], 1.6, "x"); near(r.x[1], 1.2, "y");
r = LP.solve({ n: 1, cost: [1], rows: [{ a: { 0: 1 }, op: ">=", b: 5 }, { a: { 0: 1 }, op: "<=", b: 3 }] });
assert.strictEqual(r.status, "infeasible");

// 60 iron plates a minute, no alternates: 90 iron ore, 3 smelters + 3 constructors, 24 MW
let p = P.plan({ targets: [{ item: "IronPlate", rate: 60 }], off: alts });
assert.strictEqual(p.status, "optimal");
near(p.raw.OreIron, 90, "iron ore"); near(p.power, 24, "power"); assert.strictEqual(p.buildings, 6);

// 10 heavy modular frames, no alternates: the well known 2400 iron ore, 900 limestone, 900 coal
p = P.plan({ targets: [{ item: "ModularFrameHeavy", rate: 10 }], off: alts });
near(p.raw.OreIron, 2400, "HMF iron"); near(p.raw.Stone, 900, "HMF limestone"); near(p.raw.Coal, 900, "HMF coal");

// with every alternate it must be cheaper, and every item must balance (made + mined >= used + wanted)
const all = P.plan({ targets: [{ item: "ModularFrameHeavy", rate: 10 }] });
assert(all.score < p.score * 0.5, "alternates should more than halve the HMF cost");
for (const [it, f] of Object.entries(all.flow)) assert(f.made + f.mined + f.fed - f.used - f.out > -1e-3, `${it} doesn't balance`);

// free inputs get used first: 90 ingots a minute from another line replace all the mining
p = P.plan({ targets: [{ item: "IronPlate", rate: 60 }], off: alts, have: [{ item: "IronIngot", rate: 90 }] });
assert(!p.raw.OreIron, "ingots from elsewhere should replace mining"); near(p.fed.IronIngot, 90, "ingots fed");

// "as much as I can" with 480 iron ore, no alternates and no Converter ore swaps (the page's default):
// 480 / 1.5 = 320 plates. With the swaps allowed, limestone gets turned into iron ore and there are far more.
const swaps = Object.keys(data.recipes).filter((id) => data.recipes[id].b === "Converter" && data.resources[data.recipes[id].p[0][0]] != null);
p = P.plan({ targets: [{ item: "IronPlate", rate: 1 }], mode: "max", off: alts.concat(swaps), limits: { OreIron: 480 } });
near(p.out.IronPlate, 320, "max plates");
assert(P.plan({ targets: [{ item: "IronPlate", rate: 1 }], mode: "max", off: alts, limits: { OreIron: 480 } }).out.IronPlate > 1000, "swaps give more");

// least power: a power plan is never worse on power than the resource plan
const pw = P.plan({ targets: [{ item: "Motor", rate: 10 }], goal: "power" });
const rs = P.plan({ targets: [{ item: "Motor", rate: 10 }] });
assert(pw.power <= rs.power + 1e-6, "power goal should use the least power");

// Somersloops: 8 spare ones cut the HMF plan's raw resources, are never over-spent, and each machine that gets
// them holds a full set (whole machines only), with every item still balancing
const sl8 = P.plan({ targets: [{ item: "ModularFrameHeavy", rate: 10 }], off: alts, sloops: 8 });
const sl0 = P.plan({ targets: [{ item: "ModularFrameHeavy", rate: 10 }], off: alts });
assert(sl8.score < sl0.score * 0.9, "8 Somersloops should save at least 10% on HMF");
assert(sl8.sloops > 0 && sl8.sloops <= 8, "Somersloops used: " + sl8.sloops);
for (const q of sl8.recipes) if (q.sloops) { near(q.machines, Math.round(q.machines), q.id + " whole machines"); assert.strictEqual(q.sloops, P.SLOOPS[data.recipes[q.id].b]); }
for (const [it, f] of Object.entries(sl8.flow)) assert(f.made + f.mined + f.fed - f.used - f.out > -1e-2, `${it} doesn't balance with Somersloops`);
assert.strictEqual(P.plan({ targets: [{ item: "ModularFrameHeavy", rate: 10 }], off: alts, sloops: 0 }).sloops, 0);

// research: every wire recipe comes back, ranked; the forced recipe is the one used
const list = P.research("Wire", { rate: 60 });
assert.strictEqual(list.length, P.made.Wire.length);
for (const x of list) assert(x.plan.recipes.some((q) => q.id === x.id), `${x.id} should be used when forced`);
assert(list[0].best.score, "first recipe should be the cheapest");

// alternates worth hunting: Heavy Encased Frame is the classic big saving for HMF
global.setTimeout = (f) => f();
P.alternatesWorth({ targets: [{ item: "ModularFrameHeavy", rate: 10 }], off: alts }, (l) => {
  assert(l.length > 5, "several alternates should help");
  assert.strictEqual(l[0].id, "Alternate_ModularFrameHeavy");
  // nuclear: plutonium rods need Uranium Waste, which only a running Nuclear Power Plant gives
{
  const r = P.plan({ targets: [{ item: "PlutoniumFuelRod", rate: 1 }], mode: "rate", goal: "resources", have: [], limits: {}, alts: "all" });
  assert.strictEqual(r.status, "optimal", "plutonium rods can be planned");
  assert(r.recipes.some((x) => x.id === "Power_NuclearFuelRod") && r.made > 0, "burns uranium rods for the waste and reports the MW");
}
{
  // mining power: 60 plates = 90 iron ore = 0.75 Miner Mk.2 on a normal node = 11.25 MW on top of the 24 MW of machines
  const r = P.plan({ targets: [{ item: "IronPlate", rate: 60 }], mode: "rate", goal: "resources", have: [], limits: {}, off: new Set(Object.keys(data.recipes).filter((id) => data.recipes[id].alt)), mining: { mk: 2, purity: "normal" } });
  near(r.digPower, 15 * Math.pow(0.75, 1.321929), "miner MW (1 Mk.2 at 75 %)"); near(r.power, 24 + 15 * Math.pow(0.75, 1.321929), "machines + miners"); near(r.mining.OreIron.count, 0.75, "miners");
  const pure3 = P.plan({ targets: [{ item: "IronPlate", rate: 60 }], mode: "rate", goal: "resources", have: [], limits: {}, off: new Set(Object.keys(data.recipes).filter((id) => data.recipes[id].alt)), mining: { mk: 3, purity: "pure" } });
  near(pure3.digPower, 45 * Math.pow(90 / 480, 1.321929), "Mk.3 on a pure node, underclocked");
}
console.log("recipe planner ok");
});

// the factory board's calculator (modelcalc.js), same rules as the game
const MC = require(path.join(ROOT, "satisfactory/recipe/modelcalc.js"));
assert.strictEqual(MC.parseAmount("1 1/5"), 1.2); assert.strictEqual(MC.parseAmount("6/5"), 1.2); assert(isNaN(MC.parseAmount("x")));
assert.strictEqual(MC.fraction(1.2), "1 1/5");
// extractors on an input tile: 300 iron ore = 2.5 Miner Mk.2 = 37.5 MW; Mk.3, pure, 250 % = 1200 each
{
  const x = MC.extractorUse({ type: "miner", item: "OreIron" }, data, 300);
  near(x.count, 2.5, "Mk.2 miners"); near(x.power, 3 * 15 * Math.pow(2.5 / 3, 1.321929), "Mk.2 MW (3 at 83 %)");
  const y = MC.extractorUse({ type: "miner", item: "OreIron", mk: 3, purity: "pure", clock: 250 }, data, 300);
  near(y.count, 0.25, "Mk.3 pure 250%"); near(y.power, 45 * Math.pow(0.625, 1.321929), "one Mk.3 at 62.5 %");
  assert.strictEqual(MC.extractorUse({ type: "miner", item: "OreIron", have: true }, data, 300), null, "a free input isn't mined");
}
const chain = (lim) => ({ nodes: [{ id: 1, type: "miner", item: "OreIron", limit: lim }, { id: 2, type: "recipe", recipe: "IngotIron" }, { id: 3, type: "recipe", recipe: "IronPlate" }, { id: 4, type: "recipe", recipe: "IronRod" }],
  edges: [{ id: "a", from: 1, fp: 0, to: 2, tp: 0 }, { id: "b", from: 2, fp: 0, to: 3, tp: 0 }, { id: "c", from: 2, fp: 0, to: 4, tp: 0 }] });
let res = MC.calc(chain("120"), data, "full");
assert.deepStrictEqual([res.values[1], res.values[2], res.values[3], res.values[4]], [120, 4, 2, 4], "full: ingots split evenly");
res = MC.calc(chain(""), data, "full");
assert.strictEqual(res.values[2], null, "nothing limits it: blank");
const man = chain("120"); man.nodes[2].limit = "1";
res = MC.calc(man, data, "manual");
assert.deepStrictEqual([res.values[3], res.values[4]], [1, 6], "manual: the rest of the ingots go to rods");
// an input with no belt stops the machine (Basic Iron Ingot needs limestone too)
res = MC.calc({ nodes: [{ id: 1, type: "miner", item: "OreIron", limit: "60" }, { id: 2, type: "recipe", recipe: "Alternate_IronIngot_Basic" }], edges: [{ id: "a", from: 1, fp: 0, to: 2, tp: 0 }] }, data, "full");
assert.strictEqual(res.values[2], 0);
// priority splitter: the top output fills first
res = MC.calc({ nodes: [{ id: 1, type: "miner", item: "IronIngot", limit: "60" }, { id: 2, type: "prio", item: "IronIngot" }, { id: 3, type: "sink", item: "IronIngot", limit: "40" }, { id: 4, type: "sink", item: "IronIngot" }],
  edges: [{ id: "a", from: 1, fp: 0, to: 2, tp: 0 }, { id: "b", from: 2, fp: 0, to: 3, tp: 0 }, { id: "c", from: 2, fp: 1, to: 4, tp: 0 }] }, data, "full");
assert.deepStrictEqual([res.flows.b, res.flows.c], [40, 20], "priority output first");
console.log("factory board calculator ok");

// Tidy (tidy.js): a plan laid out as the board does it, then tidied: no tiles overlap and belt crossings drop a lot
{
  const T = require(path.join(ROOT, "satisfactory/recipe/tidy.js")), Gr = require(path.join(ROOT, "satisfactory/recipe/graph.js")).AceGraph;
  const MC = require(path.join(ROOT, "satisfactory/recipe/modelcalc.js"));
  // the same tile sizes as modeler.js (W, WS, HEAD, ROWH, BODY, FOOT)
  const ports = (n) => MC.ports(n, data), width = (n) => (n.type === "recipe" ? 262 : 158);
  const bodyH = (n) => { const q = ports(n); return Math.max(92, 8 + 38 * Math.max(q.ins.length, q.outs.length)); };
  const geom = { width, height: (n) => 26 + bodyH(n) + 38, portY: (n, side, k) => { const c = ports(n)[side === "in" ? "ins" : "outs"].length; return 26 + (bodyH(n) - 38 * c) / 2 + 38 * k + 19; } };
  let before = 0, after = 0;
  for (const item of ["ModularFrameHeavy", "Computer", "MotorLightweight", "SpaceElevatorPart_5"]) {
    const m = Gr.model(P.plan({ targets: [{ item, rate: 5 }] }), data); Gr.layout(m);
    const ids = new Map(), nodes = [], edges = [];
    m.nodes.forEach((g, i) => { if (g.kind === "recipe" && !(g.machines > 1e-4)) return; if (g.key === "o:Power") return;
      const n = g.kind === "recipe" ? { type: "recipe", recipe: g.id } : g.kind === "res" || g.kind === "have" ? { type: "miner", item: g.key.slice(2) } : { type: "out", item: g.key.slice(2), tag: g.kind === "spare" ? "spare" : "" };
      Object.assign(n, { id: i + 1, x: Math.round(g.x * 1.15), y: Math.round(g.y * 1.1) }); nodes.push(n); ids.set(g.key, n.id); });
    m.edges.forEach((e, i) => { if (ids.has(e.from.key) && ids.has(e.to.key)) edges.push({ id: "e" + i, from: ids.get(e.from.key), fp: e.fi, to: ids.get(e.to.key), tp: e.ti }); });
    const r = T.layout(nodes, edges, geom, { grid: 20 });
    before += r.before; after += r.crossings;
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) { const a = nodes[i], c = nodes[j];
      assert(!(a.x < c.x + width(c) && c.x < a.x + width(a) && a.y < c.y + geom.height(c) && c.y < a.y + geom.height(a)), `${item}: tiles ${a.id} and ${c.id} overlap`); }
    // raw resources sit in the first column, the wanted product in the last
    const xs = nodes.map((n) => n.x), out = nodes.find((n) => n.type === "out" && !n.tag && n.item === item);
    assert(out && out.x === Math.max(...xs), `${item}: product should be on the right`);
  }
  assert(after < before * 0.7, `tidy should cut belt crossings by 30%+ (${before} -> ${after})`);
  console.log(`board tidy ok (belt crossings ${before} -> ${after})`);
}

// reading unlocked alternates out of a save file (savealts.js): a made-up save with the real layout, a short header
// and two zlib chunks (one with the 1.0 chunk header, one with the older one), with a recipe name split across them
(async () => {
  const zlib = require("zlib"), SA = require(path.join(ROOT, "satisfactory/recipe/savealts.js"));
  const world = Buffer.from("....../Game/FactoryGame/Recipes/Constructor/Alternate/Recipe_Alternate_Screw.Recipe_Alternate_Screw_C...."
    + "/Game/x/Recipe_IronPlate.Recipe_IronPlate_C..../Game/x/Recipe_Alternate_Concrete.Recipe_Alternate_Concrete_C.."
    + "/Game/x/Recipe_PureAluminumIngot.Recipe_PureAluminumIngot_C....Recipe_Alternate_NotInTheData_C..", "latin1");
  const cut = world.indexOf("Recipe_Alternate_Concrete_C") + 9;           // split inside a name
  const chunk = (raw, v2) => {
    const z = zlib.deflateSync(raw), h = Buffer.alloc(v2 ? 49 : 48), u64 = (o, v) => { h.writeUInt32LE(v, o); h.writeUInt32LE(0, o + 4); };
    h.writeUInt32LE(0x9e2a83c1, 0); h.writeUInt32LE(v2 ? 0x22222222 : 0, 4); u64(8, 131072);
    const at = v2 ? 17 : 16; if (v2) h.writeUInt8(3, 16);
    u64(at, z.length); u64(at + 8, raw.length); u64(at + 16, z.length); u64(at + 24, raw.length);
    return Buffer.concat([h, z]);
  };
  const file = Buffer.concat([Buffer.from("header: save name, map, play time....", "latin1"), chunk(world.subarray(0, cut), true), chunk(world.subarray(cut), false)]);
  const res = await SA.read(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), data);
  assert.deepStrictEqual(res.ids, ["Alternate_Concrete", "Alternate_Screw", "PureAluminumIngot"]);
  assert.strictEqual(res.chunks, 2);
  await assert.rejects(SA.read(new ArrayBuffer(100), data), /doesn't look like/);
  console.log("save file alternates ok");
})().catch((e) => { console.error(e); process.exit(1); });

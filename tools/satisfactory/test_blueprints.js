// Checks satisfactory/blueprints/analyze.js against the sample blueprints in tools/satisfactory/samples/.
// node tools/satisfactory/test_blueprints.js
const fs = require("fs"), path = require("path"), assert = require("assert");
const ROOT = path.join(__dirname, "..", "..");
global.window = {};
require(path.join(ROOT, "shared/vendor/satisfactory-file-parser.min.js"));
const { analyze } = require(path.join(ROOT, "satisfactory/blueprints/analyze.js"));
const game = JSON.parse(fs.readFileSync(path.join(ROOT, "satisfactory/blueprints/game.json"), "utf8"));
const S = path.join(__dirname, "samples");
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const load = (n) => analyze(window.AceSFP.parseBlueprint(n, ab(fs.readFileSync(path.join(S, n + ".sbp"))), ab(fs.readFileSync(path.join(S, n + ".sbpcfg")))), game);
const near = (a, b, msg) => assert(Math.abs(a - b) < 1e-6, `${msg}: ${a} != ${b}`);

let a = load("Screw block");
assert.strictEqual(a.designer.mk, 1);
near(a.outs.find((o) => o.name === "Screw").net, 120, "screws out");
near(a.outs.find((o) => o.name === "Iron Rod").net, 15, "spare rods");
near(a.ins.find((o) => o.name === "Iron Ingot").net, -45, "ingots in");
assert.strictEqual(a.buildings.find((b) => b.name === "Constructor").count, 6);
assert.strictEqual(a.cost.find((c) => c.name === "Concrete").count, 80);

a = load("Reinforced plates starter");
const screw = a.machines.find((m) => m.recipe === "Screw");
near(screw.clock, 1.5, "clock");
near(screw.outs[0].perMin, 60, "screws at 150%");
assert(a.power > 4 * 5 && a.power < 60, "power " + a.power);
assert.strictEqual(a.belts.length, 4);
assert(a.belts.every((b) => b.pts.length >= 2));

a = load("release-two-foundations");          // real file saved by the game (from satisfactory-file-parser's tests)
assert.strictEqual(a.blocks.length, 2);
assert.strictEqual(a.blocks[0].kind, "structure");
assert.deepStrictEqual(a.cost.map((c) => c.name).sort(), ["Concrete", "Iron Plate"]);
assert.strictEqual(a.machines.length, 0);
console.log("blueprint tests passed");
const g = require(path.join(ROOT, "satisfactory/blueprints/analyze.js")).toGhost(load("Screw block"));
assert.strictEqual(g.buildings.filter((b) => b.cls === "Build_ConstructorMk1_C").length, 6);
assert(g.buildings.every((b) => b.w > 0 && b.l > 0 && b.h > 0));
assert.strictEqual(g.belts.length, 1);
console.log("ghost tests passed");

// Dec 29: shards/sloops, summary, alternates check, belt check
const B = require(path.join(ROOT, "satisfactory/blueprints/analyze.js"));
a = load("Reinforced plates starter");
assert.strictEqual(a.shards, 1, "one screw constructor at 150 % needs 1 shard");
assert.strictEqual(a.sloops, 0);
assert.strictEqual(B.shardsFor(2.5), 3); assert.strictEqual(B.shardsFor(1.01), 1); assert.strictEqual(B.shardsFor(1), 0);
const sm = B.summary(a);
assert.strictEqual(sm.machines, 5); assert(sm.costTotal > 0); assert.deepStrictEqual(sm.recipesUsed.sort(), ["IngotIron", "IronPlate", "IronPlateReinforced", "IronRod", "Screw"]);
assert(JSON.stringify(sm).length < 4000, "summary stays small");
assert.deepStrictEqual(B.flowChecks(a), [], "the starter's belts keep up");
// alternates: a made-up blueprint using Alternate_Screw, checked against nobody's ticks / ticks without it / with it
const fake = { recipesUsed: ["IronRod", "Alternate_Screw"] };
assert.strictEqual(B.altCheck(fake, game, null).alts.length, 1);
assert.strictEqual(B.altCheck(fake, game, null).missing.length, 0, "no ticks = nothing counted missing");
assert.strictEqual(B.altCheck(fake, game, new Set(["Alternate_Coal_1"])).missing.length, 1);
assert.strictEqual(B.altCheck(fake, game, new Set(["Alternate_Screw"])).missing.length, 0);
// belts: a smelter making 30 ingots/min whose belt is only Mk.1 is fine; at 250 % (75/min) it isn't
const smelter = (clock) => ({ recipe: "Iron Ingot", name: "Smelter", x: 0, y: 0, z: 0, s: [6, 9, 9],
  outs: [{ item: "Iron Ingot", perMin: 30 * clock, liquid: false }], ins: [{ item: "Iron Ore", perMin: 30 * clock, liquid: false }] });
const beltOut = { cls: "ConveyorBeltMk1", mk: 1, rate: 60, pts: [[0, 500, 100], [0, 2000, 100]] };   // starts 5 m from the smelter
assert.strictEqual(B.flowChecks({ machines: [smelter(1)], belts: [beltOut], pipes: [] }).length, 0);
const bad = B.flowChecks({ machines: [smelter(2.5)], belts: [beltOut], pipes: [] });
assert.strictEqual(bad.length, 1); assert.strictEqual(bad[0].side, "out"); assert.strictEqual(bad[0].need, 75);
const beltIn = { cls: "ConveyorBeltMk1", mk: 1, rate: 60, pts: [[0, -2000, 100], [0, -500, 100]] };  // ends next to it
assert.strictEqual(B.flowChecks({ machines: [smelter(2.5)], belts: [beltIn], pipes: [] })[0].side, "in");
assert.strictEqual(B.flowChecks({ machines: [smelter(2.5)], belts: [{ ...beltOut, pts: [[0, 5000, 100], [0, 9000, 100]] }], pipes: [] }).length, 0, "far belts are left alone");
console.log("check tests passed");

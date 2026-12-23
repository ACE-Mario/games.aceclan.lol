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

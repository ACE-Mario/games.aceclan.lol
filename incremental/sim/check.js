// Critical Mass pacing check (run by tools/test/run.py, "quick" set). Fails if a balance change breaks the
// targets the person set for incrementals: each run takes a sensible time, there's always something to buy
// soon, and playing actively (clean vents) beats venting late.
//   node incremental/sim/check.js
const CM = require("../core.js");
const { playRun, meltAndSpend, fmtT } = require("./sim.js");

const problems = [];
const s = CM.newState();
const first = playRun(s);
if (!first.reached) problems.push("first run never reaches Meltdown");
if (first.time < 15 * 60 || first.time > 50 * 60) problems.push(`first Meltdown at ${fmtT(first.time)}, want 15-50 min`);
if (first.worstGap > 60) problems.push(`a ${first.worstGap.toFixed(0)} s wait with nothing to buy (want under 60 s)`);

const lazy = playRun(CM.newState(), { lazy: true });
if (lazy.time <= first.time * 1.1) problems.push(`late venting (${fmtT(lazy.time)}) is not clearly slower than clean venting (${fmtT(first.time)})`);

meltAndSpend(s);
const second = playRun(s);
if (!second.reached || second.time >= first.time) problems.push(`second run (${fmtT(second.time)}) should be faster than the first`);

// Rules added in the Dec 29 deep pass: number formats, Rhythm, Fallout look-ahead, shop max, run history.
const eq = (got, want, what) => { if (got !== want) problems.push(`${what}: got ${got}, want ${want}`); };
eq(CM.fmt(999.6e3), "1.00M", "letters carry (999.6K)");
eq(CM.fmt(1.5e40), "1.50e40", "letters past Dc");
CM.notation = "scientific"; eq(CM.fmt(12345), "1.23e4", "scientific");
CM.notation = "engineering"; eq(CM.fmt(45.6e6), "45.6e6", "engineering");
CM.notation = "letters";
{
  const t = CM.newState(); t.tiers[0].amount = 1;
  for (let i = 0; i < 12; i++) { t.heat = 90; CM.vent(t); }
  eq(t.rhythm, CM.BAL.rhythmMax, "Rhythm caps");
  t.heat = 50; CM.vent(t); eq(t.rhythm, 0, "a vent outside the band breaks Rhythm");
  t.best = 5e81; eq(CM.falloutFor(t), 9, "Fallout at 5e81");
  t.best = CM.nextFalloutAt(t) * 1.0001; eq(CM.falloutFor(t), 10, "nextFalloutAt gives one more Fallout");
  t.crit = 3; CM.meltdown(t); eq(t.history.length, 1, "Meltdown is logged");
  const u = CM.newState(); u.energy = 1e9; u.steam = 1e4; eq(CM.buyShopMax(u, "polish") > 1, true, "shop max buys several");
}

// Whole journey (Dec 31): area 1 to the Fusion door, then Fusion to the Star Forge door (journey.js).
const { journey } = require("./journey.js");
const jA = journey({ quiet: true }), jL = journey({ lazy: true, quiet: true });
if (jA.area1 > 75 * 60) problems.push(`Fusion opens at ${fmtT(jA.area1)}, want under 75 min`);
const doorA = jA.fusion && jA.fusion.forge, doorL = jL.fusion && jL.fusion.forge;
if (!doorA) problems.push("attentive bot never reaches the Star Forge door");
else if (doorA < 25 * 60 || doorA > 60 * 60) problems.push(`Star Forge door ${fmtT(doorA)} into Fusion, want 25-60 min`);
if (!doorL) problems.push("lazy bot never reaches the Star Forge door");
else if (doorA && (doorL <= doorA || doorL > doorA * 2)) problems.push(`lazy Fusion (${fmtT(doorL)}) should be slower than attentive (${fmtT(doorA)}) but under 2x`);
if (jA.worstGap > 180) problems.push(`a ${jA.worstGap.toFixed(0)} s wait in Fusion with nothing to buy (want under 180 s)`);
console.log(`journey: Fusion opens ${fmtT(jA.area1)} (lazy ${fmtT(jL.area1)}), Star Forge door ${doorA ? fmtT(doorA) : "-"} (lazy ${doorL ? fmtT(doorL) : "-"}), longest Fusion wait ${jA.worstGap.toFixed(0)} s`);

console.log(`first run ${fmtT(first.time)}, lazy ${fmtT(lazy.time)}, second ${fmtT(second.time)}, longest wait ${first.worstGap.toFixed(1)} s`);
if (problems.length) { problems.forEach(p => console.log("FAIL " + p)); process.exit(1); }
console.log("ok");

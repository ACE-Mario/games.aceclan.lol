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
  t.best = 5e81; eq(CM.falloutFor(t), 5, "Fallout at 5e81");
  t.best = CM.nextFalloutAt(t) * 1.0001; eq(CM.falloutFor(t), 6, "nextFalloutAt gives one more Fallout");
  t.crit = 3; CM.meltdown(t); eq(t.history.length, 1, "Meltdown is logged");
  const u = CM.newState(); u.energy = 1e9; u.steam = 1e4; eq(CM.buyShopMax(u, "polish") > 1, true, "shop max buys several");
}

console.log(`first run ${fmtT(first.time)}, lazy ${fmtT(lazy.time)}, second ${fmtT(second.time)}, longest wait ${first.worstGap.toFixed(1)} s`);
if (problems.length) { problems.forEach(p => console.log("FAIL " + p)); process.exit(1); }
console.log("ok");

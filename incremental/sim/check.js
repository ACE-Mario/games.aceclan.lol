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

console.log(`first run ${fmtT(first.time)}, lazy ${fmtT(lazy.time)}, second ${fmtT(second.time)}, longest wait ${first.worstGap.toFixed(1)} s`);
if (problems.length) { problems.forEach(p => console.log("FAIL " + p)); process.exit(1); }
console.log("ok");

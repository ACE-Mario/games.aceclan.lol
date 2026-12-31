// Critical Mass whole-journey sim: a new save played by a bot from the first Fuel Rod to the Star Forge door.
// Area 1 (fission) runs until Fusion is bought; then area 2 (Fusion) is played while the reactor runs by itself.
// Prints a timeline and the pacing numbers the checks use.
//
//   node incremental/sim/journey.js           attentive player (trims 90% of bursts)
//   node incremental/sim/journey.js --lazy    trims 45% of bursts, vents late in area 1
//   node incremental/sim/journey.js --quiet   numbers only
const CM = require("../core.js");
const CMF = require("../fusion.js");
const { playRun, spendFallout, fmtT } = require("./sim.js");

// Repeatable "random": the same numbers every run, so the sim's results are stable.
function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

function journey({ lazy = false, quiet = false } = {}) {
  const rng = seeded(42);
  const s = CM.newState();
  const out = { area1: 0, runs: 0, log: [] };
  const say = (t, m) => { out.log.push(`${fmtT(t).padStart(8)}  ${m}`); };

  // ---- Area 1: Meltdown runs until the Fusion door is bought -------------------------------------------------
  let t = 0;
  while (!s.perm.fusion && out.runs < 40) {
    const r = playRun(s, { lazy });
    t += r.time; out.runs++;
    if (!r.reached) { say(t, "STUCK in area 1"); return out; }
    if (s.meltdowns === out.runs - 1) CM.meltdown(s);   // the bot melts down by hand until the switch exists
    spendFallout(s, true);
    say(t, `Meltdown ${s.meltdowns} after ${fmtT(r.time)} (Fallout left ${s.fallout}; owned ${Object.keys(s.perm).join(", ")})`);
  }
  out.area1 = t;
  say(t, "FUSION OPEN");

  // ---- Area 2: Fusion, the reactor runs itself (valve, autobuyers, Chain Reaction, Dead Man's Switch) -------
  const f = s.fusion;
  const dt = 0.1, think = 0.5, hitChance = lazy ? 0.45 : 0.9;
  let ft = 0, nextLook = 0, lastBuy = 0, worstGap = 0, worstAt = 0;
  const marks = {};
  const mark = (k, m) => { if (!marks[k]) { marks[k] = ft; say(t + ft, m); } };
  const RESEARCH_ORDER = ["rail", "hands", "li6", "deep", "vessel", "scoil", "link", "pulse", "vessel2", "forge"];
  let trimmedThis = false;
  while (ft < 4 * 3600) {
    // The reactor keeps going by itself (no venting: the player's eyes are on Fusion).
    CM.tick(s, dt);
    CMF.tick(s, dt, false, rng);
    ft += dt;
    // Trim: the bot reacts some time into the window, and catches it with hitChance.
    if (f.elm.phase === "open" && !trimmedThis && f.elm.t > 0.35) {
      trimmedThis = true;
      if (rng() < hitChance) CMF.trim(s, rng);
    }
    if (f.elm.phase !== "open") trimmedThis = false;
    if (ft < nextLook) continue;
    nextLook = ft + think;

    let bought = false;
    // Research first (Flux is only spent here).
    for (const id of RESEARCH_ORDER) {
      const r = CMF.FRESEARCH.find(x => x.id === id);
      if (!f.research[id] && CMF.buyResearch(s, id)) { bought = true; say(t + ft, `Research: ${r.name}`); if (id === "forge") mark("forge", "STAR FORGE DOOR"); }
    }
    // Ring: keep breeding above 1.3; Multipliers next to Blankets; a Port when a line hits the cap; 2 Shields.
    const ring = f.ring, n = ring.length;
    const empty = () => ring.indexOf("");
    const capped = CMF.lineCapped(s, "n") || CMF.lineCapped(s, "T");
    let want = null;
    if (CMF.tbr(s) < 1.3) want = "blanket";
    else if (capped && CMF.count(s, "port") < 6) want = "port";
    else if (CMF.count(s, "mult") < CMF.count(s, "blanket") - 1) want = "mult";
    else if (CMF.count(s, "shield") < 2) want = "shield";
    else want = "blanket";
    if (want && empty() >= 0) {
      // where: Multipliers between Blankets, Blankets next to Multipliers, Ports/Shields anywhere
      let slot = empty();
      for (let i = 0; i < n; i++) if (!ring[i]) {
        const L = ring[(i - 1 + n) % n], R = ring[(i + 1) % n];
        if (want === "mult" && (L === "blanket" || R === "blanket")) { slot = i; if (L === "blanket" && R === "blanket") break; }
        if (want === "blanket" && (L === "mult" || R === "mult")) { slot = i; break; }
      }
      if (CMF.place(s, slot, want)) { bought = true; mark("part-" + want, `first ${want}`); }
    }
    // Lines: buy the cheapest (the weakest stat) as long as you can.
    for (let k = 0; k < 50; k++) { const id = CMF.cheapestLine(s); if (!id || !CMF.buyLine(s, id)) break; bought = true; }
    // Wall: repair isn't a buy, it heals by itself.
    // Milestones
    if (f.q.q1) mark("q1", "Q 1 (breakeven)");
    if (f.q.q5) mark("q5", "Q 5 (ignition)");
    if (f.q.q10) mark("q10", "Q 10");
    // Quench when it pays at least a third of the Flux owned so far, or anything after 5 minutes
    const g = CMF.quenchGain(s);
    const owned = f.flux + f.fluxSpent;
    if (CMF.canQuench(s) && (g >= Math.max(1, Math.ceil(owned / 3)) || (g >= 1 && f.runT > 300))) {
      CMF.quench(s);
      bought = true;
      say(t + ft, `Quench ${f.quenches}: +${g} Flux (Q ${CMF.qValue(s).toFixed(2)})`);
      if (f.quenches === 1) marks.quench1 = ft;
    }
    if (bought) { const gap = ft - lastBuy; if (gap > worstGap) { worstGap = gap; worstAt = ft; } lastBuy = ft; }
    if (marks.forge) break;
  }
  Object.assign(out, { fusion: marks, fusionTime: ft, worstGap, worstAt, tbr: CMF.tbr(s), trims: f.stats.trims, misses: f.stats.misses, quenches: f.quenches });
  return out;
}

module.exports = { journey };

if (require.main === module) {
  const args = process.argv.slice(2);
  const r = journey({ lazy: args.includes("--lazy") });
  if (!args.includes("--quiet")) r.log.forEach(l => console.log(l));
  const m = r.fusion || {};
  console.log(`\nArea 1: ${fmtT(r.area1)} over ${r.runs} Meltdowns`);
  console.log(`Fusion: first Quench ${m.quench1 ? fmtT(m.quench1) : "-"}, Q1 ${m.q1 ? fmtT(m.q1) : "-"}, Q5 ${m.q5 ? fmtT(m.q5) : "-"}, Q10 ${m.q10 ? fmtT(m.q10) : "-"}, Star Forge door ${m.forge ? fmtT(m.forge) : "NOT REACHED"} (${r.quenches} Quenches)`);
  console.log(`longest wait between Fusion purchases ${r.worstGap ? r.worstGap.toFixed(1) : "-"} s at ${r.worstAt ? fmtT(r.worstAt) : "-"}; trims ${r.trims}, misses ${r.misses}`);
}

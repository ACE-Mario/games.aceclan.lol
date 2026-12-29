// Critical Mass pacing sim: a bot plays one run with the real rules (../core.js) and prints when it reached
// each step, plus the longest wait between two purchases. Balance is checked here, not by playtesting.
//
//   node incremental/sim/sim.js            one run, timeline
//   node incremental/sim/sim.js --runs 3   several Meltdowns in a row (Fallout bought between them)
//   node incremental/sim/sim.js --lazy     a player who vents late and misses the green band
//
// The bot reacts like a person paying attention: it looks at the game every `think` seconds, vents inside the
// green band, goes Critical as soon as it can, and buys whatever it can afford (Lab, then Steam Shop, then
// tiers from the top down).
const CM = require("../core.js");

const dt = 0.05;
const think = 0.5;         // seconds between bot "looks"
const limit = 3 * 3600;    // give up after 3 hours of game time
const fmtT = t => `${Math.floor(t / 60)}m${String(Math.floor(t % 60)).padStart(2, "0")}s`;

// Play one run on state `s` until Meltdown is ready. Returns {time, worstGap, log, reached}.
function playRun(s, { lazy = false } = {}) {
  let t = 0, nextLook = 0, lastBuy = 0, worstGap = 0, worstAt = 0;
  const log = [];
  const firsts = new Set();
  const note = (msg) => log.push(`${fmtT(t).padStart(7)}  ${msg}`);
  let reached = false;
  while (t < limit) {
    CM.tick(s, dt);
    t += dt;
    if (t < nextLook) continue;
    nextLook = t + think;

    // Vent: an attentive player aims for the middle of the band; a lazy one vents at 98-99%.
    const [lo, hi] = CM.cleanBand(s);
    const aim = lazy ? 98.5 : (lo + hi) / 2;
    if (s.heat >= aim - CM.heatRate(s) * think / 2) CM.vent(s);

    let bought = false;
    if (CM.canCrit(s)) { CM.critical(s); note(`Critical #${s.crit} (${CM.openTiers(s)} tiers open)`); bought = true; }
    if (CM.falloutFor(s) > 0) {
      note(`MELTDOWN ready, ${CM.fmt(s.best)} Energy -> ${CM.falloutFor(s)} Fallout`);
      reached = true;
      break;
    }
    for (const u of CM.LAB) if (CM.buyLab(s, u.id)) { note(`Lab: ${u.name}`); bought = true; }
    for (const u of CM.SHOP) {
      while (CM.buyShop(s, u.id)) {
        bought = true;
        if (!firsts.has(u.id)) { firsts.add(u.id); note(`Shop: first ${u.name}`); }
      }
    }
    for (let i = CM.openTiers(s) - 1; i >= 0; i--) {
      const had = s.tiers[i].bought;
      if (CM.buyTier(s, i, "max")) {
        bought = true;
        if (!had) note(`first ${CM.BAL.tiers[i].name}`);
      }
    }
    if (bought) {
      const gap = t - lastBuy;
      if (gap > worstGap) { worstGap = gap; worstAt = t; }
      lastBuy = t;
    }
  }
  return { time: t, worstGap, worstAt, log, reached };
}

// Meltdown and spend Fallout on the cheapest things first (never the next-area door).
function meltAndSpend(s) {
  CM.meltdown(s);
  for (const u of [...CM.FALLOUT].sort((a, b) => a.f - b.f)) if (!u.next) CM.buyFallout(s, u.id);
}

module.exports = { playRun, meltAndSpend, fmtT };

if (require.main === module) {
  const args = process.argv.slice(2);
  const runs = +(args[args.indexOf("--runs") + 1] || 1) || 1;
  const lazy = args.includes("--lazy");
  const s = CM.newState();
  for (let run = 1; run <= runs; run++) {
    const r = playRun(s, { lazy });
    console.log(`\n=== Run ${run}${lazy ? " (lazy venting)" : ""} ===`);
    r.log.forEach(l => console.log(l));
    console.log(`  vents ${s.stats.vents}, clean ${s.stats.clean}, scrams ${s.stats.scrams}, steam left ${CM.fmt(s.steam)}, isotopes left ${CM.fmt(s.iso)}`);
    console.log(`  shop levels: ${CM.SHOP.map(u => `${u.id} ${CM.lvl(s, u.id)}`).join(", ")}`);
    console.log(`  longest wait between purchases: ${r.worstGap.toFixed(1)} s (ending at ${fmtT(r.worstAt)})`);
    if (!r.reached) { console.log("  DID NOT REACH MELTDOWN"); break; }
    meltAndSpend(s);
    console.log(`  Fallout now ${s.fallout}, owned: ${Object.keys(s.perm).join(", ") || "none"}`);
  }
}

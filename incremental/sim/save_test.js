// Critical Mass save safety tests (quick test set): old saves load and keep everything, broken saves are kept
// and never written over, bad states are refused, backups and export/import work.
//   node incremental/sim/save_test.js
const CM = require("../core.js");
const CMF = require("../fusion.js");
const S = require("../save.js");

const problems = [];
const ok = (cond, msg) => { if (!cond) problems.push(msg); };
function store() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m };
}

// A save exactly as the Dec 29-30 version wrote it: bare JSON, v 1, no fusion block, old key.
function v1Save() {
  const s = CM.newState();
  delete s.fusion; delete s.autoMeltAt; delete s.auto.crit; delete s.auto.melt;
  s.v = 1; s.meltdowns = 4; s.fallout = 7; s.perm = { halflife: true, spares: true, keeplab: true };
  s.stats.bestEver = 1e85; s.stats.time = 5000; s.steam = 1234; s.lab = { breeder: true, valve: true };
  s.tiers[0] = { amount: 55, bought: 30 };
  return JSON.stringify(s);
}

// 1. v1 save under the old key loads and keeps everything
{
  const st = store(); st.setItem("critical-mass-save", v1Save());
  const r = S.load(st);
  ok(r.from === "old", "v1 save not read from the old key: " + r.from);
  const s = r.state;
  ok(s.v === 2 && s.meltdowns === 4 && s.fallout === 7 && s.perm.keeplab && s.lab.valve && s.steam === 1234, "v1 save lost something");
  ok(s.tiers[0].bought === 30 && s.fusion && s.fusion.on === false && s.autoMeltAt === 5, "v1 save not upgraded properly");
  ok(S.write(st, s).ok, "couldn't write the upgraded save");
  ok(st.getItem("critical-mass-save"), "old key was deleted (must be kept)");
  ok(S.load(st).from === "save", "upgraded save not read back from the new key");
}
// 2. A v1 player who owned the old Fusion door gets Fusion on, with the reactor automated
{
  const d = JSON.parse(v1Save()); d.perm.fusion = true;
  const st = store(); st.setItem("critical-mass-save", JSON.stringify(d));
  const s = S.load(st).state;
  ok(s.fusion.on && s.lab.auto56 && s.lab.valve, "v1 Fusion owner didn't get Fusion");
}
// 3. Round trip with Fusion progress
{
  const s = CM.newState(); s.perm.fusion = true; s.fusion.on = true; s.fusion.quenches = 3; s.fusion.flux = 5;
  s.fusion.ring[0] = "blanket"; s.fusion.research.rail = true;
  const st = store(); S.write(st, s);
  const b = S.load(st).state;
  ok(b.fusion.quenches === 3 && b.fusion.ring[0] === "blanket" && b.fusion.research.rail, "fusion progress lost in a round trip");
}
// 4. A corrupted main save: kept under a broken key, the newest backup is used
{
  const st = store(); const s = CM.newState(); s.meltdowns = 2;
  S.write(st, s);                                     // fills main + backups
  st.setItem(S.KEY, st.getItem(S.KEY).slice(0, 50));  // cut short
  const r = S.load(st);
  ok(r.state.meltdowns === 2 && r.from.startsWith("backup"), "corrupt save didn't fall back to a backup: " + r.from);
  ok(st.getItem("criticalmass.broken." + S.KEY), "broken save wasn't kept");
  ok(!r.readOnly, "a good backup should allow saving");
}
// 5. Nothing readable at all: read-only, nothing overwritten
{
  const st = store(); st.setItem(S.KEY, "{garbage");
  const r = S.load(st);
  ok(r.readOnly === true && st.getItem(S.KEY) === "{garbage", "unreadable save must give a read-only game and stay untouched");
}
// 6. Bad states are refused
{
  const st = store(); const s = CM.newState(); s.meltdowns = 5; S.write(st, s);
  const bad = CM.newState(); bad.energy = NaN;
  ok(!S.write(st, bad).ok, "NaN save was written");
  const fresh = CM.newState();
  ok(!S.write(st, fresh).ok, "a save that lost 5 Meltdowns was written without allowDrop");
  ok(S.write(st, fresh, { allowDrop: true }).ok, "allowDrop write refused");
}
// 7. Export / import, including the old unmarked base64 from the Copy save button
{
  const s = CM.newState(); s.meltdowns = 9; s.fusion.flux = 3;
  const t = S.exportText(s);
  ok(t.startsWith("CRITMASS1:") && t.endsWith(":END"), "export not marked");
  ok(S.importText(t).meltdowns === 9 && S.importText(t).fusion.flux === 3, "export didn't import back");
  const old = Buffer.from(v1Save(), "utf8").toString("base64");
  ok(S.importText(old).meltdowns === 4, "old Copy save text didn't import");
  let threw = false; try { S.importText("hello"); } catch (e) { threw = true; }
  ok(threw, "junk import should fail, not load an empty game");
}
// 8. Event backups
{
  const st = store(); const s = CM.newState(); s.meltdowns = 1;
  S.snapshot(st, s, "reset");
  ok(S.listBackups(st).some(b => b.id === "reset") && S.readBackup(st, "reset").meltdowns === 1, "reset backup missing");
}
// 9. Every migration step is numbered below the current version
ok(Object.keys(S.MIGRATIONS).every(k => +k < S.VERSION), "a migration is numbered at or past the current version");

if (problems.length) { problems.forEach(p => console.log("FAIL " + p)); process.exit(1); }
console.log("ok: save safety (9 checks)");

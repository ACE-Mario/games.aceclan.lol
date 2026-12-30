// Checks the Australian Citizenship Test question bank (questions.js). Run: node gameshows/aussie/check.js
// Fails on: bad or repeated ids, a part outside 1-4, not exactly 3 wrong answers, repeated choices, a missing
// booklet line, the same question asked twice with the same answer, too few values questions for a test, or the
// right answer being the longest choice too often (people learn to "pick the longest" instead of the facts).
const path = require("path");
global.window = {};
require(path.join(__dirname, "questions.js"));
const Q = window.AUSSIE;
const bad = [];
const ids = new Set(), stems = new Map();
let longest = 0;
for (const q of Q) {
  const where = q.id || JSON.stringify(q).slice(0, 60);
  if (!/^p[1-4]-\d+$/.test(q.id || "")) bad.push(`${where}: id should look like p1-07`);
  if (ids.has(q.id)) bad.push(`${where}: id used twice`);
  ids.add(q.id);
  if (![1, 2, 3, 4].includes(q.p)) bad.push(`${where}: part must be 1-4`);
  else if (q.id && q.id[1] !== String(q.p)) bad.push(`${where}: id part and p differ`);
  if (!q.q || !q.a) bad.push(`${where}: needs q and a`);
  if (!Array.isArray(q.x) || q.x.length !== 3) bad.push(`${where}: needs exactly 3 wrong answers`);
  const all = [q.a, ...(q.x || [])].map((s) => String(s).trim().toLowerCase());
  if (new Set(all).size !== all.length) bad.push(`${where}: two choices are the same`);
  if (!q.ref || q.ref.length < 8) bad.push(`${where}: needs the booklet line (ref)`);
  const key = (q.q + "|" + q.a).toLowerCase();
  if (stems.has(key)) bad.push(`${where}: same question and answer as ${stems.get(key)}`);
  stems.set(key, q.id);
  const lens = [q.a, ...(q.x || [])].map((s) => s.length), max = Math.max(...lens);
  if (q.a.length === max && lens.filter((l) => l === max).length === 1) longest++;
}
const values = Q.filter((q) => q.p === 4).length;
if (values < 20) bad.push(`only ${values} values questions: a test needs 5 and they shouldn't repeat often`);
const share = longest / Q.length;
// Random would be about 25%. Some right answers are naturally long (lists from the booklet), so allow up to 55%.
if (share > 0.55) bad.push(`the right answer is the longest choice in ${Math.round(share * 100)}% of questions (limit 55%)`);
console.log(`${Q.length} questions, ${values} values, right answer longest in ${Math.round(share * 100)}%`);
if (bad.length) { console.log(bad.join("\n")); process.exit(1); }
console.log("ok");

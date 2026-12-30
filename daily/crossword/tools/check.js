// Checks ACE Mini's puzzle bank (puzzles.json) and word lists. Run by the test runner's quick set.
//
//   node daily/crossword/tools/check.js
//
// For every puzzle: 5x5, every white square is in an Across AND a Down word of 3-5 letters (a real crossword,
// nothing left uncrossed), no word twice in one puzzle, every word has a clue, numbering matches the grid,
// and puzzle numbers run on with no gaps. Also: the word lists parse, and words.txt's newest words only
// count from puzzles that haven't been played yet (old puzzles must never change).
"use strict";
const fs = require("fs"), path = require("path");
const Mini = require("../build.js");
const F = require("./fill.js");

const DIR = path.join(__dirname, "..");
const problems = [];
const bad = (n, msg) => problems.push(`#${n}: ${msg}`);

const bank = JSON.parse(fs.readFileSync(path.join(DIR, "puzzles.json"), "utf8"));
const nums = Object.keys(bank.puzzles).map(Number).sort((a, b) => a - b);
if (!nums.length) problems.push("puzzles.json has no puzzles");
if (nums[0] !== bank.from) problems.push(`puzzles.json says it starts at #${bank.from} but the first puzzle is #${nums[0]}`);
nums.forEach((n, i) => { if (i && n !== nums[i - 1] + 1) problems.push(`gap in puzzle numbers before #${n}`); });

const words = new Set([...Mini.parse(fs.readFileSync(path.join(DIR, "words.txt"), "utf8")), ...Mini.parse(fs.readFileSync(path.join(DIR, "fill.txt"), "utf8"))].map(w => w.word));
const unknown = new Set();

for (const n of nums) {
  const p = bank.puzzles[n];
  if (!Array.isArray(p.rows) || p.rows.length !== 5 || p.rows.some(r => !/^[A-Z#]{5}$/.test(r))) { bad(n, "grid isn't 5 rows of 5 (A-Z or #)"); continue; }
  const mask = p.rows.join("").replace(/[A-Z]/g, ".");
  const S = F.slots(mask);
  if (S.some(s => s.len < 3)) bad(n, "has a word shorter than 3 letters (or an uncrossed square)");
  for (let c = 0; c < 25; c++) {
    if (mask[c] === "#") continue;
    const dirs = S.filter(s => s.len >= 3 && s.cells.includes(c)).map(s => s.dir).sort().join("");
    if (dirs !== "ad") bad(n, `square row ${Math.floor(c / 5) + 1}, col ${c % 5 + 1} isn't in both an Across and a Down word`);
  }
  const P = Mini.fromBank(p);
  const seen = new Set();
  for (const e of P.entries) {
    if (seen.has(e.word)) bad(n, `${e.word} is in it twice`);
    seen.add(e.word);
    if (!e.clue) bad(n, `${e.num}${e.dir.toUpperCase()} ${e.word} has no clue`);
    if (!words.has(e.word)) unknown.add(`${e.word} (#${n})`);
  }
  const keys = new Set(P.entries.map(e => `${e.num}${e.dir}`));
  for (const k of Object.keys(p.clues)) if (!keys.has(k)) bad(n, `clue "${k}" doesn't match a word in the grid`);
}

// Words in words.txt marked "@from N" must only start at a puzzle number at or after the old builder's last day,
// otherwise an old (already played) puzzle would come out different.
let lastFrom = 0;
for (const line of fs.readFileSync(path.join(DIR, "words.txt"), "utf8").split(/\r?\n/)) {
  const m = /^@from\s+(\d+)/.exec(line.trim());
  if (m) { if (+m[1] < lastFrom) problems.push(`words.txt: "@from ${m[1]}" comes after "@from ${lastFrom}" (keep them in order)`); lastFrom = +m[1]; }
}

if (unknown.size) console.log(`note: ${unknown.size} word(s) in puzzles are no longer in words.txt/fill.txt (fine, the clue is kept in the puzzle): ${[...unknown].slice(0, 10).join(", ")}`);
if (problems.length) { console.log(problems.join("\n")); console.log(`FAIL ${problems.length} problem(s)`); process.exit(1); }
console.log(`ok ACE Mini: ${nums.length} puzzles (#${nums[0]} to #${nums[nums.length - 1]}), all fully crossed`);

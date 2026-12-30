// Copies clue fixes from words.txt / fill.txt into puzzles that haven't been played yet (puzzle number
// from --from on), so a clue fixed in the lists also reaches puzzles that are already made. Never touch
// puzzles people have played: their clues are part of what they solved.
//
//   node daily/crossword/tools/sync_clues.js --from 52
"use strict";
const fs = require("fs"), path = require("path");
const Mini = require("../build.js");
const { lists } = require("./make.js");
const BANK = path.join(__dirname, "..", "puzzles.json");
const i = process.argv.indexOf("--from"), from = i > 0 ? +process.argv[i + 1] : NaN;
if (!from) { console.log("Use --from N (the first puzzle nobody has played yet)"); process.exit(1); }
const { theme, glue } = lists();
const text = fs.readFileSync(BANK, "utf8");
const bank = JSON.parse(text);
let changed = 0;
for (const [n, p] of Object.entries(bank.puzzles)) {
  if (+n < from) continue;
  for (const e of Mini.fromBank(p).entries) {
    const clue = theme[e.word] || glue[e.word], k = `${e.num}${e.dir}`;
    if (clue && p.clues[k] !== clue) { p.clues[k] = clue; changed++; }
  }
}
// Same one-puzzle-per-line layout make.js writes.
const lines = Object.keys(bank.puzzles).map(Number).sort((a, b) => a - b).map(k => `    "${k}": ${JSON.stringify(bank.puzzles[k])}`);
fs.writeFileSync(BANK, `{\n  "from": ${bank.from},\n  "puzzles": {\n${lines.join(",\n")}\n  }\n}\n`);
console.log(`Updated ${changed} clue(s) in puzzles #${from} on.`);

// ACE Mini puzzle maker: writes real, fully crossed 5x5 crosswords into ../puzzles.json, one per puzzle number.
//
//   node daily/crossword/tools/make.js --add 60         add 60 more puzzles after the last one (old ones untouched)
//   node daily/crossword/tools/make.js --from 47 --add 180   first run: start the bank at puzzle #47
//   node daily/crossword/tools/make.js --show 52        print one puzzle (grid + clues) to read it over
//
// Each puzzle: try lots of black-square layouts and word orders (seeded by the puzzle number, so a rerun
// makes the same thing), keep the one with the most League/VALORANT words, steering away from words used in
// the last few puzzles. Published puzzles are never rebuilt (saves and leaderboard times belong to them), so
// only ever use --add. After adding, read the new ones with --show and fix any clue in puzzles.json by hand
// (or fix it in words.txt / fill.txt and it's used for puzzles made after that).
// Then run tools/check.js, which the test runner also runs.
"use strict";
const fs = require("fs"), path = require("path");
const F = require("./fill.js");
const Mini = require("../build.js");

const DIR = path.join(__dirname, "..");
const BANK = path.join(DIR, "puzzles.json");
const TRIES = 35;          // fills tried per puzzle; the best one is kept
const THEME_GAP = 25;      // a League/VALORANT word isn't reused within this many puzzles
const GLUE_GAP = 25;       // an everyday word isn't reused within this many puzzles
const FRESH = 80;          // words used in this many puzzles before cost a little, so the same corners don't keep coming back

// Both word lists as { WORD: clue }. Theme words win when a word is in both.
function lists() {
  const theme = {}, glue = {};
  for (const w of Mini.parse(fs.readFileSync(path.join(DIR, "words.txt"), "utf8"))) theme[w.word] = w.clue;
  for (const w of Mini.parse(fs.readFileSync(path.join(DIR, "fill.txt"), "utf8"))) if (!theme[w.word]) glue[w.word] = w.clue;
  return { theme, glue };
}

const load = () => fs.existsSync(BANK) ? JSON.parse(fs.readFileSync(BANK, "utf8")) : { from: 0, puzzles: {} };

// The same seeded random numbers the page uses, so puzzle N always comes out the same.
function rng(n, salt) {
  let a = (Math.imul(n, 2654435761) ^ Math.imul(salt + 1, 40503)) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// How good a filled grid is: theme words count most (5-letter ones a bit more), then long words and open
// grids (a corner full of 3-letter words is a weaker puzzle), and a puzzle full of
// "X, for short" clues feels samey, so more than two of those costs points.
function score(words, theme, seen = {}) {
  let s = 0, shorts = 0;
  for (const w of words) {
    if (!theme[w.word]) s -= 4 * (seen[w.word] || 0);   // (theme words already have THEME_GAP)
    if (theme[w.word]) { s += 10 + w.len; if (/for short|to her mains/.test(theme[w.word])) shorts++; }
    if (w.len === 5) s += 4;                // long words make a better puzzle than a pile of 3-letter ones
  }
  s += 2 * new Set(words.flatMap(w => w.cells)).size;     // and a fuller grid (fewer black squares)
  const themed = words.filter(w => theme[w.word]).length;
  return s - Math.max(0, shorts - 2) * 12 - (themed < 3 ? 40 : 0);    // at least 3 League/VALORANT words if at all possible
}

function makeOne(n, bank, { theme, glue }) {
  // Words used in the puzzles just before this one are kept out. If that leaves nothing that fits, try
  // again with shorter gaps (then none) and a longer search, so a puzzle always gets made.
  const recent = gapT => {
    const avoid = new Set();
    for (let k = n - Math.max(THEME_GAP, GLUE_GAP); k < n; k++) {
      const p = bank.puzzles[k];
      if (!p) continue;
      for (const e of Mini.fromBank(p).entries) if (theme[e.word] ? n - k <= gapT : n - k <= GLUE_GAP * gapT / THEME_GAP) avoid.add(e.word);
    }
    return avoid;
  };
  const seen = {};                                       // how often each word was used in the last FRESH puzzles
  for (let k = n - FRESH; k < n; k++) if (bank.puzzles[k]) for (const e of Mini.fromBank(bank.puzzles[k]).entries) seen[e.word] = (seen[e.word] || 0) + 1;
  const lastLayout = bank.puzzles[n - 1]?.rows.map(r => r.replace(/[A-Z]/g, ".")).join("");
  const r = rng(n, 77);
  let best = null;
  for (const [gapT, budget] of [[THEME_GAP, 6000], [THEME_GAP / 2, 15000], [0, 40000]]) {
    const avoid = recent(gapT);
    for (let t = 0; t < TRIES; t++) {
      const mask = F.TEMPLATES[Math.floor(r() * F.TEMPLATES.length)];
      if (mask === lastLayout) continue;                                     // a different shape from yesterday
      const got = F.fill(mask, { theme: Object.keys(theme), glue: Object.keys(glue), rng: r, avoid, budget });
      if (!got) continue;
      const s = score(got.words, theme, seen);
      if (!best || s > best.s) best = { s, got };
    }
    if (best) break;
  }
  if (!best) throw new Error(`Couldn't fill puzzle #${n}`);
  const clues = {};
  const built = Mini.fromRows(best.got.rows, {});
  for (const e of built.entries) clues[`${e.num}${e.dir}`] = theme[e.word] || glue[e.word];
  return { rows: best.got.rows, clues };
}

function show(n, bank) {
  const p = bank.puzzles[n];
  if (!p) return console.log(`No puzzle #${n}`);
  const { theme } = lists();
  console.log(`ACE Mini #${n}\n` + p.rows.map(r => "  " + r.split("").join(" ")).join("\n"));
  for (const e of Mini.fromBank(p).entries) console.log(`${String(e.num).padStart(2)}${e.dir === "a" ? "A" : "D"} ${e.word.padEnd(6)}${theme[e.word] ? "*" : " "} ${e.clue}`);
}

if (require.main === module) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const bank = load();
  if (arg("--show")) { show(+arg("--show"), bank); process.exit(0); }
  const add = +arg("--add");
  if (!add) { console.log("Use --add N (and --from N the first time), or --show N"); process.exit(1); }
  if (arg("--from")) {
    if (Object.keys(bank.puzzles).length) { console.log("The bank already has puzzles: use --add only."); process.exit(1); }
    bank.from = +arg("--from");
  }
  const L = lists();
  const nums = Object.keys(bank.puzzles).map(Number);
  let next = nums.length ? Math.max(...nums) + 1 : bank.from;
  const t0 = Date.now();
  let themed = 0, words = 0;
  for (let i = 0; i < add; i++, next++) {
    try { bank.puzzles[next] = makeOne(next, bank, L); }
    catch (err) { console.log(String(err.message)); break; }          // keep (and save) what was made so far
    const es = Mini.fromBank(bank.puzzles[next]).entries;
    themed += es.filter(e => L.theme[e.word]).length; words += es.length;
    if ((i + 1) % 10 === 0) process.stdout.write(`  made up to #${next}\n`);
  }
  // One puzzle per line keeps the file readable and the git diffs small.
  const lines = Object.keys(bank.puzzles).map(Number).sort((a, b) => a - b).map(k => `  "${k}": ${JSON.stringify(bank.puzzles[k])}`);
  fs.writeFileSync(BANK, `{\n  "from": ${bank.from},\n  "puzzles": {\n${lines.map(l => "  " + l).join(",\n")}\n  }\n}\n`);
  const made = next - (nums.length ? Math.max(...nums) + 1 : bank.from);
  console.log(`Added ${made} puzzles in ${Math.round((Date.now() - t0) / 1000)}s; ${Math.round(100 * themed / Math.max(1, words))}% League/VALORANT words. Last is #${next - 1}.`);
}

module.exports = { lists, makeOne, score };

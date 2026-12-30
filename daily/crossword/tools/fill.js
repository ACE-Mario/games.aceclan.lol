// ACE Mini grid filler: fills a real crossword grid (every letter is in an Across AND a Down word, like a
// newspaper mini) from two word lists: the League/VALORANT words in words.txt (the "theme" words) and the
// everyday words in fill.txt that hold the corners together. Theme words are always tried first, so a
// puzzle uses as many of them as the grid allows. Used by tools/make.js (and its tests) in Node only:
// the page never fills grids itself, it reads the finished puzzles from puzzles.json.
//
//   const F = require("./fill.js");
//   F.TEMPLATES                                  -> the black-square layouts we fill (5x5, rotationally symmetric)
//   F.slots(mask)                                -> the words in a layout: [{ dir, row, col, len, cells }]
//   F.fill(mask, { theme, glue, rng, avoid, budget }) -> { rows, words } or null
"use strict";

const N = 5;

// Black-square layouts, drawn row by row ("#" = black). Every white square is in an across run and a down run
// of 3 to 5 letters, so nothing is left unchecked and there are no two-letter words. All are the same when
// turned upside down (rotational symmetry), the classic crossword rule. Wide-open ones (fewer blacks) are
// rarely fillable with our words, so they're tried but most days land on one of the 3-4 black layouts.
// (Two 8-black layouts, a 3x3 block in opposite corners joined by one word, were dropped Dec 30: they made
// thin puzzles of mostly 3-letter words.)
const TEMPLATES = [
  "#..../...../...../...../....#",
  "....#/...../...../...../#....",
  "#...#/...../...../...../#...#",
  "##.../#..../...../....#/...##",
  "...##/....#/...../#..../##...",
  "#..../#..../...../....#/....#",
  "....#/....#/...../#..../#....",
  "##.../...../...../...../...##",
  "...##/...../...../...../##...",
].map(t => t.replace(/\//g, ""));

// The across and down words of a layout, with the squares each one covers (square = row * 5 + col).
function slots(mask) {
  const out = [];
  for (const dir of ["a", "d"]) for (let i = 0; i < N; i++) {
    let j = 0;
    while (j < N) {
      const open = k => (dir === "a" ? mask[i * N + k] : mask[k * N + i]) !== "#";
      if (!open(j)) { j++; continue; }
      const s = j;
      while (j < N && open(j)) j++;
      const cells = [];
      for (let t = s; t < j; t++) cells.push(dir === "a" ? i * N + t : t * N + i);
      out.push({ dir, row: dir === "a" ? i : s, col: dir === "a" ? s : i, len: j - s, cells });
    }
  }
  return out;
}

// Index words by (length, position, letter) so "5 letters, 2nd is A, 4th is E" is a quick set intersection.
function index(list) {
  const byLen = {}, at = {};
  for (const w of list) {
    (byLen[w.length] ??= []).push(w);
    for (let i = 0; i < w.length; i++) (at[`${w.length}${i}${w[i]}`] ??= new Set()).add(w);
  }
  return { byLen, at };
}

// Fill one layout. theme/glue are arrays of words; avoid = words not to use today (used recently).
// rng() gives 0..1 and decides the order words are tried in, so the same rng gives the same grid.
// budget caps how many steps the search may take before giving up on this layout.
function fill(mask, { theme, glue, rng, avoid = new Set(), budget = 6000 }) {
  const themeSet = new Set(theme);
  const words = [...new Set([...theme, ...glue])].filter(w => !avoid.has(w));
  const { byLen, at } = index(words);
  const S = slots(mask);
  const grid = Array(N * N).fill("");
  const used = new Set();
  // Random but fixed tie-breaks: each word gets one random number per fill, theme words sort before glue words.
  const key = new Map(words.map(w => [w, (themeSet.has(w) ? 0 : 1) + rng() * 0.98]));
  let steps = 0;

  function candidates(s) {
    let pool = null;
    s.cells.forEach((c, i) => {
      if (!grid[c]) return;
      const set = at[`${s.len}${i}${grid[c]}`];
      if (!set) { pool = []; return; }
      pool = pool === null ? [...set] : pool.filter(w => set.has(w));
    });
    return (pool === null ? byLen[s.len] || [] : pool).filter(w => !used.has(w));
  }

  const all = new Set(words);
  function search() {
    if (++steps > budget) return false;
    // Fill the most boxed-in word next (fewest words fit), the usual crossword-solver trick.
    let best = null, bestList = null;
    const done = new Set();
    for (const s of S) {
      if (s.cells.every(c => grid[c])) {
        // Finished by its crossings: it still has to be a real word, and not one already in the grid.
        const w = s.cells.map(c => grid[c]).join("");
        if (!all.has(w) || done.has(w)) return false;
        done.add(w);
        continue;
      }
      const list = candidates(s);
      if (!list.length) return false;
      if (!best || list.length < bestList.length) { best = s; bestList = list; }
    }
    if (!best) return true;
    bestList.sort((a, b) => key.get(a) - key.get(b));
    for (const w of bestList) {
      const before = best.cells.map(c => grid[c]);
      best.cells.forEach((c, i) => { grid[c] = w[i]; });
      used.add(w);
      if (search()) return true;
      used.delete(w);
      best.cells.forEach((c, i) => { grid[c] = before[i]; });
    }
    return false;
  }

  if (!search()) return null;
  // Every run in the finished grid must be a real word from the lists, and no word twice.
  const placed = S.map(s => ({ ...s, word: s.cells.map(c => grid[c]).join("") }));
  if (!placed.every(p => all.has(p.word)) || new Set(placed.map(p => p.word)).size !== placed.length) return null;
  const rows = [];
  for (let r = 0; r < N; r++) rows.push(mask.slice(r * N, r * N + N).split("").map((m, c) => m === "#" ? "#" : grid[r * N + c]).join(""));
  return { rows, words: placed };
}

module.exports = { N, TEMPLATES, slots, fill };

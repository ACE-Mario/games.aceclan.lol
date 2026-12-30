// Builds openings.json (opening names for the Chess Room) from the Lichess chess-openings TSV files.
//   node hangout/rooms/chessroom/build_openings.mjs <folder with a.tsv .. e.tsv>
// Source: https://github.com/lichess-org/chess-openings (public domain / CC0). Each line is "eco<TAB>name<TAB>pgn";
// the moves are turned into UCI here (with the room's own rules.js) so the page can match a game's moves without
// parsing SAN. The file maps "e2e4 c7c5 ..." -> "B20|Sicilian Defense". The page uses the longest match.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "./rules.js";

const dir = process.argv[2];
if (!dir) { console.error("usage: node build_openings.mjs <folder with a.tsv..e.tsv>"); process.exit(1); }
const out = {};
let bad = 0;
for (const f of ["a", "b", "c", "d", "e"]) {
  const lines = readFileSync(join(dir, f + ".tsv"), "utf8").split(/\r?\n/).slice(1).filter(Boolean);
  for (const line of lines) {
    const [eco, name, pgn] = line.split("\t");
    const g = new Chess();
    const sans = pgn.replace(/\d+\.(\.\.)?/g, " ").trim().split(/\s+/);
    if (!sans.every(s => g.move(s))) { bad++; continue; }
    out[g.ucis.join(" ")] = `${eco}|${name}`;
  }
}
const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(here, "openings.json"), JSON.stringify({ source: "lichess-org/chess-openings (CC0)", openings: out }));
console.log(Object.keys(out).length, "openings,", bad, "skipped");

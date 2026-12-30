// Checks squads/puzzles.txt: every hand-made puzzle has four squads of four, 16 different tiles, no day
// is written twice, and no line has more than the three parts (name | tiles | why).
// Run it after editing the file:   node daily/squads/check.js
const fs = require("fs");
const path = require("path");
const text = fs.readFileSync(path.join(__dirname, "puzzles.txt"), "utf8");
const days = {};
let day = null, bad = 0;
const fail = (line, msg) => { console.log(`line ${line}: ${msg}`); bad++; };
text.split(/\r?\n/).forEach((raw, i) => {
  const line = raw.trim(), n = i + 1;
  if (!line || line.startsWith("#")) return;
  if (line.startsWith("@")) {
    day = +line.slice(1);
    if (!Number.isInteger(day) || day < 1) return fail(n, `"${line}" isn't a puzzle number`);
    if (days[day]) fail(n, `puzzle #${day} is written twice`);
    days[day] = { line: n, groups: [] };
    return;
  }
  if (!day) return fail(n, "a squad line before any @number");
  // Group name | four tiles | (optional) why it works
  const parts = line.split("|").map(s => s.trim());
  const [name, tiles = ""] = parts;
  const t = tiles.split(",").map(s => s.trim()).filter(Boolean);
  if (!name) fail(n, "squad has no name");
  if (parts.length > 3) fail(n, `"${name}" has more than three | parts (put any | inside the note somewhere else)`);
  if (t.length !== 4) fail(n, `"${name}" has ${t.length} tiles, not 4`);
  days[day].groups.push({ name, tiles: t });
});
for (const [d, p] of Object.entries(days)) {
  if (p.groups.length !== 4) fail(p.line, `puzzle #${d} has ${p.groups.length} squads, not 4`);
  const all = p.groups.flatMap(g => g.tiles.map(t => t.toLowerCase()));
  const twice = all.filter((t, i) => all.indexOf(t) !== i);
  if (twice.length) fail(p.line, `puzzle #${d} uses ${[...new Set(twice)].join(", ")} twice`);
}
const list = Object.keys(days).map(Number).sort((a, b) => a - b);
console.log(bad ? `${bad} problem${bad === 1 ? "" : "s"}.` : `OK: ${list.length} puzzles (${list.length ? `#${list[0]} to #${list[list.length - 1]}` : "none"}).`);
process.exit(bad ? 1 : 0);

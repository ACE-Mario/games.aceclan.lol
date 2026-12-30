// Checks for the Card Room's poker hand names: node hangout/rooms/cardroom/test.mjs
// Deals a few thousand random hands (2 to 7 cards), names each with hands.js, and for every 5-7 card hand asks the
// real server rules (server/games/poker.py best_hand + describe) for their name too. They must always agree.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { pokerHandName, winningCards } from "./hands.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const DECK = [..."23456789TJQKA"].flatMap(r => [..."shdc"].map(s => r + s));
let seed = 12345;
const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
const deal = n => { const d = [...DECK]; for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d.slice(0, n); };

// Hands that are easy to get wrong, plus lots of random ones.
const hands = [
  ["As", "Ks", "Qs", "Js", "Ts"], ["5h", "4h", "3h", "2h", "Ah", "Kd", "Kc"], ["Ah", "2d", "3c", "4s", "5h"],
  ["Kh", "Kd", "Kc", "Qs", "Qh", "Qd", "2c"], ["9s", "9h", "9d", "9c", "As"], ["2s", "3s", "7s", "9s", "Ks", "Ah", "Ad"],
  ["Th", "Jd", "Qc", "Ks", "Ah", "2c", "3d"], ["Ts", "Td", "4c", "4h", "6s", "6d", "Ac"],
];
for (let i = 0; i < 3000; i++) hands.push(deal(5 + (i % 3)));

const py = `
import sys, json
sys.path[:0] = [${JSON.stringify(path.join(ROOT, "server"))}, ${JSON.stringify(ROOT)}]
from games.poker import best_hand, describe
for line in sys.stdin:
    print(describe(best_hand(json.loads(line))[0]))
`;
const server = execFileSync("python3", ["-c", py], { input: hands.map(h => JSON.stringify(h)).join("\n") + "\n" })
  .toString().trim().split("\n");

let bad = 0;
hands.forEach((h, i) => {
  const mine = pokerHandName(h);
  if (mine !== server[i]) { bad++; if (bad < 10) console.log("MISMATCH", h.join(" "), "| card room:", mine, "| server:", server[i]); }
});

// Fewer than five cards (before and on the flop): no server answer, so a few checked by hand.
const small = [[["As", "Ad"], "Pair of Aces"], [["7c", "Kd"], "King high"], [["As", "Ks", "Qs", "Js"], "Ace high"],
  [["??", "??"], ""], [["9h", "9d", "9s", "2c"], "Three 9s"], [["Ah"], ""]];
for (const [h, want] of small) if (pokerHandName(h) !== want) { bad++; console.log("SMALL", h.join(" "), pokerHandName(h), "want", want); }

// Winning cards come from the server's results.best for the winners only.
const lift = winningCards({ results: { showdown: true, pots: [{ winners: [1] }], best: { 0: ["2c"], 1: ["As", "Ad"] } } });
if (!(lift.has("As") && lift.has("Ad") && !lift.has("2c"))) { bad++; console.log("winningCards wrong", [...lift]); }
if (winningCards({ results: { showdown: false } }).size) { bad++; console.log("winningCards should be empty without a showdown"); }

console.log(bad ? `hand names FAILED (${bad})` : `hand names ok (${hands.length} hands match the server)`);
process.exit(bad ? 1 : 0);

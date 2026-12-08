// Checks for the Chess Room rules: node hangout/rooms/chessroom/test.mjs (perft counts from the Chess Programming Wiki).
import { Position, Chess } from "./rules.js";
function perft(p, d) { if (!d) return 1; let n = 0; for (const m of p.gen()) { if (p.make(m)) { n += d === 1 ? 1 : perft(p, d - 1); p.unmake(); } } return n; }
const cases = [
 ["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", [20, 400, 8902, 197281]],
 ["r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", [48, 2039, 97862]],
 ["8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", [14, 191, 2812, 43238]],
 ["r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", [6, 264, 9467]],
 ["rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", [44, 1486, 62379]],
 ["r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", [46, 2079, 89890]],
];
let ok = true; const t0 = Date.now();
for (const [fen, want] of cases) { const p = new Position(fen); want.forEach((w, i) => { const g = perft(p, i + 1); if (g !== w) { ok = false; console.log("FAIL", fen, i + 1, g, w); } }); if (p.fen() !== fen) console.log("fen roundtrip", p.fen()); }
console.log(ok ? "perft ok" : "perft FAILED", Date.now() - t0, "ms");
const g = new Chess(); for (const m of ["e4","e5","Qh5","Nc6","Bc4","Nf6","Qxf7#"]) if (!g.move(m)) console.log("bad", m);
console.log(g.sans.join(" "), g.status());
const r = new Chess(); for (const m of ["Nf3","Nf6","Ng1","Ng8","Nf3","Nf6","Ng1","Ng8"]) r.move(m); console.log("rep", r.status());
console.log(new Chess("8/8/8/8/8/5k2/8/5K1B w - - 0 1").status(), new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").status());
console.log(g.pgn({White:"A",Black:"B",Result:"1-0"}));

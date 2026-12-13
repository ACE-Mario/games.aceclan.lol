// The Chess Room's bots: ACE Engine personalities (ai.js in a worker), Stockfish at several strengths, engines dropped
// into chessroom/engines/ on the PC, and bots people import from a file in their own browser. See ENGINES.md.
const HERE = new URL("./", import.meta.url);
const SF_URL = new URL("stockfish/stockfish-19-lite-single.js", HERE).href;
const IMPORTED_KEY = "ace-chess-bots";

/** The built-in bots. elo is a rough guide, not a rating. */
export const BOTS = [
  { id: "ace-rookie", name: "Rookie", group: "ACE bots", elo: 400, color: "#7bd389", blurb: "Just learnt how the horse moves. Misses a lot.",
    style: { depth: 1, noise: 160, randomMove: 0.3, quiesce: false, time: 300 } },
  { id: "ace-chaos", name: "Chaos Goblin", group: "ACE bots", elo: 500, color: "#ff7ab6", blurb: "Random moves, but it never turns down a check or a capture.",
    style: { depth: 1, randomMove: 1, checks: 1, time: 200 } },
  { id: "ace-club", name: "Club Player", group: "ACE bots", elo: 1000, color: "#62b6ff", blurb: "Knows the basics, thinks two moves ahead.",
    style: { depth: 2, noise: 45, time: 600 } },
  { id: "ace-fortress", name: "The Fortress", group: "ACE bots", elo: 1400, color: "#b49cff", blurb: "Castles early, guards its king and trades down when it's ahead.",
    style: { depth: 4, noise: 12, time: 900, kingSafety: 2.4, kingAttack: 0.5, trade: 1.5, pawns: 1.6 } },
  { id: "ace-attacker", name: "The Berserker", group: "ACE bots", elo: 1450, color: "#ff8f5a", blurb: "Throws everything at your king. Will happily sacrifice to get there.",
    style: { depth: 4, noise: 12, time: 900, kingAttack: 3, kingSafety: 0.5, material: 0.88, checks: 1, mobility: 1.4 } },
  { id: "ace-engine", name: "ACE Engine", group: "ACE bots", elo: 1900, color: "#ffd166", blurb: "Our own engine at full effort: about two seconds a move.",
    style: { time: 2000 } },
  { id: "sf-1350", name: "Stockfish 1350", group: "Stockfish", elo: 1350, color: "#9be564", blurb: "Stockfish 19, held back to a club player's level.",
    sf: { elo: 1350, movetime: 500 } },
  { id: "sf-1700", name: "Stockfish 1700", group: "Stockfish", elo: 1700, color: "#5ed1c1", blurb: "Stockfish 19 as a strong club player.",
    sf: { elo: 1700, movetime: 600 } },
  { id: "sf-2100", name: "Stockfish 2100", group: "Stockfish", elo: 2100, color: "#4da3ff", blurb: "Stockfish 19 at expert level.",
    sf: { elo: 2100, movetime: 700 } },
  { id: "sf-2600", name: "Stockfish 2600", group: "Stockfish", elo: 2600, color: "#9b7bff", blurb: "Stockfish 19 at grandmaster level.",
    sf: { elo: 2600, movetime: 900 } },
  { id: "sf-max", name: "Stockfish Max", group: "Stockfish", elo: 3000, color: "#ff4d6d", blurb: "Stockfish 19 with no limits. Good luck.",
    sf: { movetime: 1800 } },
];

let extra = null;           // engines from chessroom/engines/engines.json (on the PC), loaded once
/** Every bot this browser can run: built-ins, PC engines, and this browser's imported bots. */
export async function botList() {
  if (!extra) {
    extra = [];
    try {
      const r = await fetch(new URL("engines/engines.json", HERE), { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        for (const e of j.engines || []) {
          if (!e || !/^[a-z0-9-]{2,40}$/.test(e.id || "") || !e.file) continue;
          extra.push({ id: "pc-" + e.id, name: String(e.name || e.id).slice(0, 30), group: "PC engines", elo: +e.elo || null,
            color: e.color || "#9aa4b2", blurb: String(e.blurb || "A UCI engine added on the PC.").slice(0, 120),
            uci: { url: new URL("engines/" + e.file, HERE).href, options: e.options || {}, movetime: +e.movetime || 1000, elo: e.limitElo || 0 } });
        }
      }
    } catch { /* no engines folder: fine */ }
  }
  return BOTS.concat(extra, imported());
}

export function botInfo(id, list) {
  return (list || BOTS.concat(extra || [], imported())).find(b => b.id === id) || null;
}

// ---- Imported bots (this browser only) ------------------------------------------------------------------------------------
export function imported() {
  try {
    return (JSON.parse(localStorage.getItem(IMPORTED_KEY) || "[]") || []).map(b => ({ ...b, group: "Your bots", local: true,
      color: b.color || "#e0c3fc", blurb: b.kind === "uci" ? "A UCI engine you imported." : "A bot you imported." }));
  } catch { return []; }
}

/** Add a bot from a .js file's text. Returns the bot, or throws with a message for the person. */
export async function importBot(fileName, code) {
  if (code.length > 4_500_000) throw new Error("That file is too big to keep in the browser (4.5 MB max). Put big engines in chessroom/engines on the PC instead.");
  const uci = /uciok/.test(code);
  const named = (code.match(/^\s*\/\/\s*name\s*:\s*(.+)$/mi) || [])[1];
  if (!uci && !/function\s+chooseMove|chooseMove\s*=/.test(code)) throw new Error("That file isn't a UCI engine and has no chooseMove function. See the bot template.");
  const name = (named || fileName.replace(/\.(m?js)$/i, "")).trim().slice(0, 30) || "My bot";
  const bot = { id: "imp-" + Math.abs(hash(code)).toString(36), name, kind: uci ? "uci" : "simple", code };
  // try it once before keeping it
  const test = makeDriver(bot);
  try {
    const r = await Promise.race([test.move("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", [], {}),
      new Promise((_, no) => setTimeout(() => no(new Error("It didn't answer within 15 seconds.")), 15000))]);
    if (!r || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(r.uci || "")) throw new Error("It didn't give a move for the starting position.");
  } finally { test.close(); }
  const list = imported().filter(b => b.id !== bot.id).map(({ id, name, kind, code }) => ({ id, name, kind, code }));
  list.push(bot);
  try { localStorage.setItem(IMPORTED_KEY, JSON.stringify(list)); }
  catch { throw new Error("The browser has no room left to keep it. Remove another imported bot first."); }
  return imported().find(b => b.id === bot.id);
}

export function removeBot(id) {
  const list = imported().filter(b => b.id !== id).map(({ id, name, kind, code }) => ({ id, name, kind, code }));
  localStorage.setItem(IMPORTED_KEY, JSON.stringify(list));
  if (drivers.has(id)) { drivers.get(id).close(); drivers.delete(id); }
}

export const TEMPLATE = `// name: My First Bot
// An ACE Chess Room bot. Import this file in the Chess Room (Bots > Import a bot).
// chooseMove gets the game and returns one of game.moves (a move like "e2e4", or "e7e8q" to promote).
//   game.fen      the position (FEN)
//   game.moves    every legal move, e.g. ["e2e4", "g1f3", ...]
//   game.sans     the same moves written the usual way, e.g. ["e4", "Nf3", ...]
//   game.history  the moves played so far
//   game.turn     "w" or "b"
//   game.board    8 rows from rank 8 down: { type: "p" | "n" | "b" | "r" | "q" | "k", color: "w" | "b" } or null
//   game.Chess    the room's chess rules: new game.Chess(fen) has .moves(), .move("e4"), .undo(), .inCheck(), .status()
// It can be async. You can also import any UCI engine built for the browser (a stockfish.js file, for example).

function chooseMove(game) {
  // Take the biggest piece you can, otherwise play a random move.
  const worth = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const g = new game.Chess(game.fen);
  let best = null, bestGain = 0;
  for (const m of g.moves()) {
    const target = game.board[8 - Number(m.to[1])]["abcdefgh".indexOf(m.to[0])];
    const gain = target ? worth[target.type] : 0;
    if (gain > bestGain) { best = m.uci; bestGain = gain; }
  }
  return best || game.moves[Math.floor(Math.random() * game.moves.length)];
}
`;

function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

// ---- Drivers: one per bot, kept warm while you're in the room ------------------------------------------------------------
const drivers = new Map();

/** Ask a bot for its move. clock: { left (ms), inc (ms) } of the bot's side, if the game has clocks. */
export async function botMove(id, fen, moves, clock) {
  const info = botInfo(id) || (await botList(), botInfo(id));
  if (!info) throw new Error("This browser doesn't have that bot.");
  if (!drivers.has(id)) drivers.set(id, makeDriver(info));
  return drivers.get(id).move(fen, moves, clock || {});
}

export function closeBots() { for (const d of drivers.values()) d.close(); drivers.clear(); if (analyser) { analyser.close(); analyser = null; } }

function makeDriver(info) {
  if (info.style) return aceDriver(info.style);
  if (info.sf) return uciDriver(() => new Worker(SF_URL), { elo: info.sf.elo, movetime: info.sf.movetime });
  if (info.uci) return uciDriver(() => new Worker(info.uci.url), info.uci);
  if (info.kind === "uci") return uciDriver(() => new Worker(URL.createObjectURL(new Blob([info.code], { type: "text/javascript" }))), { movetime: 1000 });
  if (info.kind === "simple") return simpleDriver(info.code);
  throw new Error("Unknown bot type.");
}

function aceDriver(style) {
  let w = null, n = 0;
  const waiting = new Map();
  const start = () => {
    w = new Worker(new URL("bot-worker.js?v=20261213a", HERE), { type: "module" });
    w.onmessage = e => { const p = waiting.get(e.data.id); if (p) { waiting.delete(e.data.id); e.data.error ? p.no(new Error(e.data.error)) : p.ok(e.data); } };
    w.onerror = e => { for (const p of waiting.values()) p.no(new Error(e.message || "The bot crashed.")); waiting.clear(); w = null; };
  };
  return {
    move(fen, moves, clock) {
      if (!w) start();
      const st = { ...style };
      if (clock.left) st.time = Math.max(80, Math.min(st.time || 1500, clock.left / 30 + (clock.inc || 0) * 0.6));
      return new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); w.postMessage({ id, fen, moves, style: st }); });
    },
    close() { if (w) w.terminate(); w = null; },
  };
}

/** Any engine that speaks UCI in a worker (Stockfish and friends). */
function uciDriver(spawn, opts = {}) {
  let w = null, ready = null, lines = [], waiter = null;
  const send = c => w.postMessage(c);
  const wait = (test, ms = 20000) => new Promise((ok, no) => {
    const t = setTimeout(() => { waiter = null; no(new Error("The engine stopped answering.")); }, ms);
    waiter = line => { if (test(line)) { clearTimeout(t); waiter = null; ok(line); } };
  });
  const boot = () => {
    w = spawn();
    w.onmessage = e => { const line = typeof e.data === "string" ? e.data : String(e.data && e.data.data || ""); for (const l of line.split("\n")) { lines.push(l); if (lines.length > 200) lines.shift(); if (waiter) waiter(l); } };
    w.onerror = e => { ready = null; if (waiter) waiter("__error__ " + (e.message || "")); };
    ready = (async () => {
      const ok = wait(l => l === "uciok" || l.startsWith("__error__"), 30000); send("uci");
      if ((await ok).startsWith("__error__")) throw new Error("The engine couldn't start.");
      for (const [k, v] of Object.entries(opts.options || {})) send(`setoption name ${k} value ${v}`);
      if (opts.elo) { send("setoption name UCI_LimitStrength value true"); send(`setoption name UCI_Elo value ${opts.elo}`); }
      const r = wait(l => l === "readyok"); send("isready"); await r;
    })();
    return ready;
  };
  let queue = Promise.resolve();
  return {
    move(fen, moves, clock) {
      const run = async () => {
        if (!w || !ready) boot();
        await ready;
        let mt = opts.movetime || 1000;
        if (clock.left) mt = Math.max(60, Math.min(mt, clock.left / 30 + (clock.inc || 0) * 0.6));
        send(`position fen ${fen}${moves.length ? " moves " + moves.join(" ") : ""}`);
        let score = null, depth = 0, pv = [];
        const prevWaiter = l => {
          const m = l.match(/^info .*\bdepth (\d+).*\bscore (cp|mate) (-?\d+).*?(?:\bpv (.+))?$/);
          if (m) { depth = +m[1]; score = m[2] === "mate" ? (m[3] > 0 ? 30000 - m[3] : -30000 - +m[3]) : +m[3]; if (m[4]) pv = m[4].split(" "); }
          return l.startsWith("bestmove") || l.startsWith("__error__");
        };
        const done = wait(prevWaiter, mt + 15000);
        send(`go movetime ${Math.round(mt)}`);
        const line = await done;
        if (line.startsWith("__error__")) throw new Error("The engine crashed.");
        const uci = line.split(/\s+/)[1];
        return { uci: uci && uci !== "(none)" ? uci : null, score, depth, pv };
      };
      const p = queue.then(run, run);
      queue = p.catch(() => {});
      return p;
    },
    close() { if (w) w.terminate(); w = null; ready = null; },
  };
}

/** A bot written with the simple chooseMove(game) API (see TEMPLATE). */
function simpleDriver(code) {
  const rules = new URL("rules.js?v=20261213a", HERE).href;
  const src = `import { Chess, replay } from ${JSON.stringify(rules)};\n${code}\n;self.onmessage = async e => {
    const { id, fen, moves } = e.data;
    try {
      const g = replay(fen, moves);
      const legal = g.moves();
      const r = await chooseMove({ fen: g.fen(), moves: legal.map(m => m.uci), sans: legal.map(m => m.san), history: g.sans.slice(),
        turn: g.turn(), board: g.board(), Chess });
      const pick = legal.find(m => m.uci === String(r || "").toLowerCase() || m.san === r);
      self.postMessage({ id, uci: pick ? pick.uci : legal[Math.floor(Math.random() * legal.length)].uci, bad: !pick });
    } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
  };`;
  let w = null, n = 0;
  const waiting = new Map();
  return {
    move(fen, moves) {
      if (!w) {
        w = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })), { type: "module" });
        w.onmessage = e => { const p = waiting.get(e.data.id); if (p) { waiting.delete(e.data.id); e.data.error ? p.no(new Error(e.data.error)) : p.ok(e.data); } };
        w.onerror = e => { for (const p of waiting.values()) p.no(new Error(e.message || "The bot has an error.")); waiting.clear(); w = null; };
      }
      return new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); w.postMessage({ id, fen, moves }); });
    },
    close() { if (w) w.terminate(); w = null; },
  };
}

// ---- Analysis (the eval bar for people watching, and after a game) --------------------------------------------------------
let analyser = null, aGen = 0;
/** Stockfish's view of a position: calls onInfo({ cp (white's side) | mate, depth, best, pv }) as it deepens. */
export function analyse(fen, moves, onInfo, depth = 16) {
  const gen = ++aGen;
  if (!analyser) {
    const w = new Worker(SF_URL);
    analyser = { w, ready: false, cb: null, close() { w.terminate(); } };
    w.onmessage = e => {
      const l = String(e.data);
      if (l === "readyok") analyser.ready = true;
      if (analyser.cb) analyser.cb(l);
    };
    w.postMessage("uci"); w.postMessage("isready");
  }
  const a = analyser;
  const black = (() => { let t = fen.split(" ")[1] === "b"; if (moves.length % 2) t = !t; return t; })();
  a.cb = l => {
    if (gen !== aGen) return;
    const m = l.match(/^info .*\bdepth (\d+).*\bscore (cp|mate) (-?\d+).*?\bpv (.+)$/);
    if (!m || l.includes(" multipv 2")) return;
    const v = +m[3] * (black ? -1 : 1);
    onInfo(m[2] === "mate" ? { mate: v, depth: +m[1], best: m[4].split(" ")[0], pv: m[4].split(" ") } : { cp: v, depth: +m[1], best: m[4].split(" ")[0], pv: m[4].split(" ") });
  };
  a.w.postMessage("stop");
  a.w.postMessage(`position fen ${fen}${moves.length ? " moves " + moves.join(" ") : ""}`);
  a.w.postMessage(`go depth ${depth}`);
  return () => { if (gen === aGen) { aGen++; a.w.postMessage("stop"); } };
}

// ---- Game reviews (after a game: every position scored, sent to the server, which works out accuracy and blunders) -------
/** Score every position of a game with Stockfish. Returns [[White's cp (mate: +-10000 less the moves to mate), best uci]],
 *  one per position (moves + 1). onProgress(done, total) as it goes. stop() on the returned promise's .stop cancels it. */
export function reviewGame(fen0, moves, { depth = 14, movetime = 400, onProgress } = {}) {
  let w = null, cancelled = false;
  const run = (async () => {
    const { replay } = await import(new URL("rules.js?v=20261213a", HERE).href);
    const g = replay(fen0, []);
    if (!g) throw new Error("That game doesn't start from a real position.");
    w = new Worker(SF_URL);
    let waiter = null;
    w.onmessage = e => { const l = String(e.data); if (waiter) waiter(l); };
    w.onerror = e => { if (waiter) waiter("__error__ " + (e.message || "")); };
    const ask = (cmd, test, ms = 30000) => new Promise((ok, no) => {
      const t = setTimeout(() => { waiter = null; no(new Error("Stockfish stopped answering.")); }, ms);
      waiter = l => { if (l.startsWith("__error__")) { clearTimeout(t); waiter = null; no(new Error("Stockfish couldn't start.")); } else if (test(l)) { clearTimeout(t); waiter = null; ok(l); } };
      for (const c of [].concat(cmd)) w.postMessage(c);
    });
    await ask("uci", l => l === "uciok");
    await ask(["setoption name Hash value 32", "ucinewgame", "isready"], l => l === "readyok");
    const out = [];
    for (let k = 0; k <= moves.length; k++) {
      if (cancelled) throw new Error("cancelled");
      if (k > 0 && !g.move(moves[k - 1])) throw new Error("That game has a move that isn't legal.");
      const white = g.turn() === "w", st = g.status();
      if (st.over) {
        out.push([st.reason === "checkmate" ? (white ? -10000 : 10000) : 0, ""]);
      } else {
        let score = null;
        const line = await ask([`position fen ${fen0} moves ${moves.slice(0, k).join(" ")}`.replace(/ moves $/, ""), `go depth ${depth} movetime ${movetime}`], l => {
          const m = l.match(/^info .*\bscore (cp|mate) (-?\d+)/);
          if (m && !/\bupperbound|\blowerbound/.test(l)) score = m[1] === "mate" ? (+m[2] > 0 ? 10000 - +m[2] : -10000 - +m[2]) : +m[2];
          return l.startsWith("bestmove");
        }, movetime + 20000);
        const best = line.split(/\s+/)[1];
        out.push([score == null ? null : white ? score : -score, best && best !== "(none)" ? best : ""]);
      }
      if (onProgress) onProgress(k + 1, moves.length + 1);
    }
    return out;
  })().finally(() => { if (w) w.terminate(); w = null; });
  run.stop = () => { cancelled = true; if (w) w.postMessage("stop"); };
  return run;
}

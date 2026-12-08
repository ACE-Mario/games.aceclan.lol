// Runs ACE Engine bots off the main thread, so the Hangout keeps drawing while a bot thinks.
// In: { id, fen, moves: [uci], style }  Out: { id, uci, score, depth, nodes, pv }
import { Search } from "./ai.js?v=20261208a";

let search = null, key = "";
self.onmessage = e => {
  const { id, fen, moves, style } = e.data || {};
  try {
    const k = JSON.stringify(style || {});
    if (!search || k !== key) { search = new Search(style || {}); key = k; }
    const r = search.think(fen, moves || []);
    self.postMessage({ id, ...r });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};

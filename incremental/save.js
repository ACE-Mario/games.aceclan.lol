/* Critical Mass: keeping progress safe. Nothing in here decides game numbers.
 *
 * The rule (from the person, Dec 31): progress is never lost. How this file makes sure of that:
 *   1. Every save is an ENVELOPE: {fmt, v, t, play, score, sum, data}. `v` is the save version, `sum` a checksum
 *      of `data`, `score` a rough "how far along" number used to spot a save that went backwards.
 *   2. MIGRATIONS turn any older version into the current one, one step at a time (v1 -> v2 -> ...). They're
 *      pure functions on plain data and never delete something a player earned; if a future update removes a
 *      purchasable thing, its migration must refund it.
 *   3. Before every write the state is CHECKED: no NaN/Infinity anywhere, and the score must not drop sharply
 *      (a bug that zeroes your Fallout can't overwrite your real save). Resets (Meltdown, Quench) never lower
 *      the score, because it counts lifetime things.
 *   4. A save that can't be read is NEVER written over: it's copied to a "broken" key, the game tries the
 *      backups, and if none of them work it starts in a read-only "recovery" state instead of a fresh game.
 *   5. ROLLING BACKUPS in separate keys: 1 minute, 10 minutes, 1 hour and 1 day old, plus one taken just before
 *      every reset and every import. All small, so they stay well inside the browser's storage limit.
 *   6. The page also: saves every 15 s and when the tab is hidden or closed, lets only one tab write at a time
 *      (Web Locks), asks the browser to keep the storage (persist), exports/imports marked text and dated files,
 *      and keeps a cloud copy on the games server keyed by a private save code (cloud.js).
 *
 * Works in Node too (pass any object with getItem/setItem/removeItem), so tests can drive it: sim/save_test.js.
 */
(function (root) {
  "use strict";
  const CM = root.CM || (typeof require === "function" ? require("./core.js") : null);

  const FMT = "criticalmass";
  const VERSION = 2;
  const KEY = "criticalmass.save";
  const OLD_KEYS = ["critical-mass-save"];          // where v1 (Dec 29-30) kept its save: read, never deleted
  const BROKEN = "criticalmass.broken";
  const BACKUPS = [                                  // rolling slots: refreshed once the copy in them is this old
    { id: "1m", every: 60, label: "1 minute ago" },
    { id: "10m", every: 600, label: "10 minutes ago" },
    { id: "1h", every: 3600, label: "1 hour ago" },
    { id: "1d", every: 86400, label: "1 day ago" },
  ];
  const EVENT_BACKUPS = [{ id: "reset", label: "Before the last reset" }, { id: "import", label: "Before the last import / load" }];
  const bkKey = (id) => "criticalmass.backup." + id;
  const EXPORT_HEAD = "CRITMASS1:", EXPORT_TAIL = ":END";

  // ---- Migrations: MIGRATIONS[n] turns a version-n state into version n+1. Plain data in, plain data out. ----
  const MIGRATIONS = {
    // v1 (first release, Dec 29) -> v2 (Fusion, Dec 31): new fields get their defaults from CM.fromData; Lab
    // Notes used to cost 5 Fallout and now costs 4, nothing to refund. Fusion's old placeholder door cost 10;
    // if a v1 player owned it, it now really opens Fusion (fusion.js fromData switches it on).
    1: (d) => { d.v = 2; if (d.auto) { d.auto.crit = true; d.auto.melt = true; } if (!d.autoMeltAt) d.autoMeltAt = 5; return d; },
  };

  function migrate(d) {
    let v = +d.v || 1;
    const steps = Object.keys(MIGRATIONS).map(Number).sort((a, b) => a - b);   // numeric, never text order
    for (const n of steps) if (n >= v && n < VERSION) { d = MIGRATIONS[n](d); v = n + 1; }
    d.v = VERSION;
    return d;
  }

  // ---- Checks ------------------------------------------------------------------------------------------------
  // Every number in the state must be a real number (NaN or Infinity anywhere = refuse to save).
  function badNumber(x, path = "state", depth = 0) {
    if (depth > 8) return null;
    if (typeof x === "number") return isFinite(x) ? null : path;
    if (x && typeof x === "object") {
      for (const k of Object.keys(x)) { const p = badNumber(x[k], path + "." + k, depth + 1); if (p) return p; }
    }
    return null;
  }

  // How far along a save is. Only counts things that never go down: lifetime best, Meltdowns, Fallout ever
  // spent+held, Quenches, Flux ever. Used for "did this save go backwards?" and cloud conflicts.
  function score(s) {
    const f = s.fusion || {};
    const falloutEver = (s.fallout || 0) + spentFallout(s);
    return Math.log10(1 + (s.stats && s.stats.bestEver || 0)) + 100 * (s.meltdowns || 0) + 10 * falloutEver +
      (f.on ? 1e4 : 0) + 1000 * (f.quenches || 0) + 100 * ((f.flux || 0) + (f.fluxSpent || 0)) + Math.log10(1 + (f.made || 0));
  }
  function spentFallout(s) {
    let n = 0;
    for (const u of CM.FALLOUT) {
      const own = s.perm && s.perm[u.id];
      if (!own) continue;
      if (u.fg) for (let L = 0; L < own; L++) n += u.f * Math.pow(u.fg, L); else n += u.f;
    }
    return n;
  }

  // FNV-1a: catches a save cut short or edited by hand. Not security, just "is this the text we wrote?".
  function checksum(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16);
  }

  // ---- Envelopes ---------------------------------------------------------------------------------------------
  function wrap(s) {
    const data = CM.save(s);
    return JSON.stringify({ fmt: FMT, v: VERSION, t: Date.now(), play: (s.stats && s.stats.time) || 0, score: score(s), sum: checksum(data), data });
  }
  // Text (envelope, or a bare v1 save) -> state. Throws with a reason if it can't be trusted.
  function unwrap(text) {
    if (!text) throw new Error("empty");
    let o = JSON.parse(text);
    let d;
    if (o && o.fmt === FMT) {
      if (checksum(o.data) !== o.sum) throw new Error("checksum");
      d = JSON.parse(o.data);
    } else if (o && typeof o === "object" && Array.isArray(o.tiers)) {
      d = o;                                        // a bare save from v1 (before envelopes)
    } else throw new Error("not a Critical Mass save");
    if (!d || typeof d !== "object") throw new Error("no data");
    d = migrate(d);
    const s = CM.fromData(d);
    const bad = badNumber(s);
    if (bad) throw new Error("bad number at " + bad);
    return s;
  }
  function meta(text) {
    try { const o = JSON.parse(text); return o && o.fmt === FMT ? { t: o.t, play: o.play, score: o.score } : null; }
    catch (e) { return null; }
  }

  // ---- Load: main save, then the old v1 key, then backups newest first. Never writes over a failed save. ----
  // Returns {state, from, broken, readOnly, problem}.
  function load(store) {
    const tries = [{ key: KEY, from: "save" }].concat(OLD_KEYS.map(k => ({ key: k, from: "old" })));
    let broken = null;
    for (const t of tries) {
      const text = store.getItem(t.key);
      if (!text) continue;
      try { return { state: unwrap(text), from: t.from, broken }; }
      catch (e) {
        broken = broken || { key: t.key, reason: e.message };
        // Keep the unreadable save where it can be sent to us or loaded later; never lose it.
        try { if (!store.getItem(BROKEN + "." + t.key)) store.setItem(BROKEN + "." + t.key, text); } catch (e2) { /* full */ }
      }
    }
    // Backups, newest first
    const bks = listBackups(store).sort((a, b) => b.t - a.t);
    for (const b of bks) {
      try { return { state: unwrap(store.getItem(bkKey(b.id))), from: "backup " + b.label, broken }; }
      catch (e) { /* try the next one */ }
    }
    if (broken) {
      // Nothing readable at all: start a game but don't let it save over anything until the player decides.
      return { state: CM.newState(), from: "new", broken, readOnly: true, problem: broken.reason };
    }
    return { state: CM.newState(), from: "new" };
  }

  // ---- Write ----------------------------------------------------------------------------------------------------
  // opts.allowDrop: the player chose this (wipe, loading an older save). Returns {ok, reason}.
  function write(store, s, opts = {}) {
    const bad = badNumber(s);
    if (bad) return { ok: false, reason: "bad number at " + bad };
    const text = wrap(s);
    const prev = meta(store.getItem(KEY) || "");
    const sc = score(s);
    if (prev && !opts.allowDrop && sc < prev.score - 1) return { ok: false, reason: `progress went backwards (${prev.score.toFixed(1)} -> ${sc.toFixed(1)})` };
    try { store.setItem(KEY, text); } catch (e) { return { ok: false, reason: "storage full or blocked" }; }
    rollBackups(store, text);
    return { ok: true };
  }

  function rollBackups(store, text) {
    const now = Date.now();
    for (const b of BACKUPS) {
      const m = meta(store.getItem(bkKey(b.id)) || "");
      if (!m || now - m.t >= b.every * 1000) { try { store.setItem(bkKey(b.id), text); } catch (e) { /* full */ } }
    }
  }
  // A backup taken right now into an event slot ("reset", "import").
  function snapshot(store, s, id) { try { store.setItem(bkKey(id), wrap(s)); } catch (e) { /* full */ } }

  function listBackups(store) {
    const out = [];
    for (const b of BACKUPS.concat(EVENT_BACKUPS)) {
      const text = store.getItem(bkKey(b.id));
      const m = text && meta(text);
      if (m) out.push({ id: b.id, label: b.label, t: m.t, play: m.play, score: m.score });
    }
    return out;
  }
  function readBackup(store, id) { return unwrap(store.getItem(bkKey(id))); }

  // ---- Export / import text -------------------------------------------------------------------------------------
  function exportText(s) {
    const b64 = typeof btoa === "function" ? btoa(unescape(encodeURIComponent(wrap(s)))) : Buffer.from(wrap(s), "utf8").toString("base64");
    return EXPORT_HEAD + b64 + EXPORT_TAIL;
  }
  // Accepts the marked text, an unmarked base64 save (the old Copy save button), or raw JSON.
  function importText(text) {
    let t = String(text || "").trim();
    if (t.startsWith(EXPORT_HEAD)) t = t.slice(EXPORT_HEAD.length);
    if (t.endsWith(EXPORT_TAIL)) t = t.slice(0, -EXPORT_TAIL.length);
    let json;
    if (t.startsWith("{")) json = t;
    else json = typeof atob === "function" ? decodeURIComponent(escape(atob(t.replace(/\s+/g, "")))) : Buffer.from(t, "base64").toString("utf8");
    return unwrap(json);
  }

  const CMSave = {
    VERSION, KEY, OLD_KEYS, BACKUPS, EVENT_BACKUPS, MIGRATIONS,
    migrate, badNumber, score, checksum, wrap, unwrap, meta, load, write, snapshot, listBackups, readBackup,
    exportText, importText,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = CMSave;
  else root.CMSave = CMSave;
})(typeof window !== "undefined" ? window : globalThis);

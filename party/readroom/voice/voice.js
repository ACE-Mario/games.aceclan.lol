// Read the Room's host voice. Plays recorded lines from this folder (voice/<id>.ogg, or .webm / .m4a / .mp3), and stays
// silent for any line that hasn't been recorded yet, so the game works the same with no recordings at all.
//
// The lines are in lines.json: [{ id, text, context }]. Ids are "<group>_<n>" ("intro_vote_3"), so the game asks
// for a group (RRVoice.say("intro_vote")) and one recorded line of that group is picked at random.
// Record them on voice/record.html (one button per line; it saves files with the right names).
//
// Respects the site's sound switch (shared/fx.js stores it in localStorage "ace-sound").
window.RRVoice = (() => {
  "use strict";
  const BASE = new URL(".", document.currentScript.src).href;   // this folder, wherever the page is
  const EXTS = ["ogg", "webm", "m4a", "mp3"];
  let lines = [];                                  // from lines.json
  const found = new Map();                         // id -> URL of a file that played, or null = none recorded
  const queue = [];                                // groups (or ids) waiting to play, so lines never overlap
  let playing = null;                              // { audio, done } of the line playing now
  let gen = 0;                                     // bumped by stop(), so a running sequence knows to end

  fetch(BASE + "lines.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : []).then(l => { lines = l; }).catch(() => {});

  const soundOff = () => { try { return localStorage.getItem("ace-sound") === "off"; } catch { return false; } };

  // All ids in a group, in order ("howto" -> howto_1, howto_2 ...).
  const group = g => lines.filter(l => l.id.replace(/_\d+$/, "") === g).map(l => l.id);

  // Try to play one id: each file type in turn. Resolves true if something played to the end.
  function playId(id) {
    return new Promise(resolve => {
      const known = found.get(id);
      if (known === null) return resolve(false);
      const urls = known ? [known] : EXTS.map(e => BASE + id + "." + e);
      const next = () => {
        const url = urls.shift();
        if (!url) { found.set(id, null); return resolve(false); }
        const a = new Audio(url);
        playing = { audio: a, done: () => { playing = null; resolve(false); } };   // stop() calls done
        a.onended = () => { playing = null; resolve(true); };
        a.onerror = () => { playing = null; next(); };          // not recorded in this format: try the next one
        a.play().then(() => found.set(id, url)).catch(err => {
          // NotAllowedError = the browser blocked sound until the player taps something: skip this line.
          // Anything else is a missing/unplayable file, which onerror above already handles.
          if (err && err.name === "NotAllowedError") { playing = null; resolve(false); }
        });
      };
      next();
    });
  }

  let busy = false;                                // a job is being worked through
  async function pump() {
    if (busy || !queue.length) return;
    busy = true;
    const job = queue.shift();
    const mine = gen;
    if (!soundOff()) {
      if (job.all) { for (const id of group(job.g)) { if (gen !== mine) break; await playId(id); } }
      else {
        // random order, so a missing line falls through to another recorded one of the same group
        const ids = group(job.g).sort(() => Math.random() - 0.5);
        for (const id of ids) { if (gen !== mine || await playId(id)) break; }
      }
    }
    busy = false;
    pump();
  }

  return {
    // One random recorded line of a group. Drops older waiting lines so the voice keeps up with the game.
    // (A long explainer that's playing is left to finish; say() lines wait behind it.)
    // after=true: wait behind what's queued instead (e.g. "welcome", then the first round's intro).
    say(g, after = false) { if (!after) queue.length = 0; queue.push({ g }); pump(); },
    // Every line of a group in order (the how-to-play explainer). Stops whatever was playing first.
    sequence(g) { this.stop(); queue.push({ g, all: true }); pump(); },
    // Stop now: the playing line is cut and anything waiting is dropped.
    stop() { queue.length = 0; gen++; if (playing) { playing.audio.pause(); playing.done(); } },
    get busy() { return busy; },
  };
})();

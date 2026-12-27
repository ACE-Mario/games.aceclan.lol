// Ink Brawl's announcer voice. The lines are written in voice/lines.json ({id, text, context}); the recordings
// are voice/<id>.ogg (or .webm / .mp3 from another recorder). A line with no
// recording is simply skipped, so the game works silently until the clips are recorded, and fills in line by
// line as they're added. The Voice Booth (games.aceclan.lol/voicebooth) records them.
//
//   InkVoice.say("duel")          one random recorded line of a group ("duel" = duel_1, duel_2 ...)
//   InkVoice.play("howto_3")      one exact line
//   InkVoice.queue(["howto_1", "howto_2", ...], onLine)   lines one after another (onLine(text) for captions)
//   InkVoice.stop()
//
// It follows the site's sound switch (AceFX.muted) and never talks over itself: a new line stops the old one.
window.InkVoice = (() => {
  "use strict";
  const BASE = new URL("voice/", document.currentScript ? document.currentScript.src.replace(/voice\/voice\.js.*$/, "") : location.href);
  const EXTS = [".ogg", ".webm", ".mp3"];
  const missing = new Set();          // "id.ext" files that weren't there (asked once per page load)
  const found = new Map();            // id -> the URL that worked
  let lines = null, now = null, chain = 0;

  // lines.json, loaded once (a page without it just stays quiet).
  const ready = fetch(new URL("lines.json", BASE), { cache: "no-cache" })
    .then(r => (r.ok ? r.json() : []))
    .then(list => { lines = list; return list; })
    .catch(() => { lines = []; return []; });

  const muted = () => !!(window.AceFX && AceFX.muted);
  const textOf = id => ((lines || []).find(l => l.id === id) || {}).text || "";
  const group = name => (lines || []).filter(l => l.id.replace(/_\d+$/, "") === name).map(l => l.id);

  // Play one file, trying each extension until one loads. Resolves true if it played to the end.
  function tryPlay(id, myChain) {
    const urls = found.has(id) ? [found.get(id)] : EXTS.map(e => new URL(id + e, BASE).href).filter(u => !missing.has(u));
    return new Promise(resolve => {
      const next = () => {
        if (myChain !== chain) return resolve(false);           // stopped, or a newer line took over
        const url = urls.shift();
        if (!url) return resolve(false);
        const a = new Audio(url);
        a.volume = 0.95;
        a.addEventListener("error", () => { missing.add(url); next(); }, { once: true });
        a.addEventListener("ended", () => resolve(true), { once: true });
        a.addEventListener("pause", () => resolve(true), { once: true });   // stopped by a newer line: it was there
        a.addEventListener("canplay", () => { found.set(id, url); }, { once: true });
        now = a;
        a.play().catch(() => resolve(false));                    // autoplay blocked until the first click: skip
      };
      next();
    });
  }

  function stop() {
    chain++;
    if (now) { now.pause(); now = null; }
  }

  async function play(id) {
    await ready;
    if (muted()) return false;
    stop();
    return tryPlay(id, chain);
  }

  // One random line of a group that has a recording (tries others in the group if the first isn't recorded).
  async function say(name) {
    await ready;
    if (muted()) return false;
    stop();
    const my = chain;
    const ids = group(name).sort(() => Math.random() - 0.5);
    ids.sort((a, b) => found.has(b) - found.has(a));             // recorded ones we already know about first
    for (const id of ids) {
      if (my !== chain) return false;
      if (await tryPlay(id, my)) return true;
    }
    return false;
  }

  // Lines in order (the spoken how-to-play). onLine(text, id) runs as each starts, for captions; recorded or not,
  // every line's caption shows for a moment so the explainer can be read even with no recordings.
  async function queue(ids, onLine) {
    await ready;
    stop();
    const my = chain;
    for (const id of ids) {
      if (my !== chain) return;
      if (onLine) onLine(textOf(id), id);
      const played = !muted() && await tryPlay(id, my);
      if (!played && my === chain) await new Promise(r => setTimeout(r, 900 + textOf(id).length * 45));
    }
    if (my === chain && onLine) onLine("", null);
  }

  return { say, play, queue, stop, ready, text: textOf, group };
})();

// Host lines that react to the game: when the status plaque changes (shared/scene.js tells us), play one recorded
// line whose "on" pattern matches the new words. Silent for anything not recorded yet.
//
//   <script src="../../shared/hostlines.js?v=..."></script>      (before scene.js)
//
// Uses the same files as the Voice Booth (games.aceclan.lol/voicebooth, shared/voicelines.js):
//   voice/lines.json   [{ "id": "night-1", "text": "Night falls...", "context": "how to say it", "on": "^Night" }]
//                      "on" = a pattern matched against the big status words (#statusMain), case-insensitive.
//   voice/<id>.ogg     the recorded line (made by the Voice Booth). Missing = say nothing.
// The spoken "How to play" (voice/howto.json) belongs to the Voice Booth's own player, not this file.
// Follows the sound toggle (AceFX) and the booth's voice switch (localStorage "ace-voice" = "off").
window.AceHost = (() => {
  "use strict";
  const BASE = "voice/";
  let lines = null;
  const known = new Map();     // id -> Promise<boolean>: is voice/<id>.ogg there? (checked once per page)
  const recent = [];           // the last few ids played, so the same line doesn't repeat back to back
  let playing = null, lastAt = 0;

  const off = () => (window.AceFX && AceFX.muted) || (() => { try { return localStorage.getItem("ace-voice") === "off"; } catch { return false; } })();
  const load = () => lines || (lines = fetch(BASE + "lines.json", { cache: "no-cache" })
    .then(r => (r.ok ? r.json() : []), () => []).then(d => (Array.isArray(d) ? d : []).filter(l => l && l.id && l.on)));
  const has = id => {
    if (!known.has(id)) known.set(id, fetch(BASE + encodeURIComponent(id) + ".ogg", { method: "HEAD", cache: "no-cache" })
      .then(r => r.ok && !/text\/html/.test(r.headers.get("content-type") || ""), () => false));
    return known.get(id);
  };
  const test = (pattern, text) => { try { return new RegExp(pattern, "i").test(text); } catch { return false; } };

  // The status plaque changed: pick a matching recorded line (not one played just now) and play it.
  async function status(main) {
    if (off() || playing || Date.now() - lastAt < 3000) return;   // never talk over itself or chatter on fast turns
    const text = String(main || "");
    const match = (await load()).filter(l => test(l.on, text));
    const ready = [];
    for (const l of match) if (await has(l.id)) ready.push(l);
    if (!ready.length) return;
    const fresh = ready.filter(l => !recent.includes(l.id));
    const pool = fresh.length ? fresh : ready, pick = pool[Math.random() * pool.length | 0];
    const a = new Audio(BASE + encodeURIComponent(pick.id) + ".ogg");
    playing = a; lastAt = Date.now();
    recent.push(pick.id); if (recent.length > 4) recent.shift();
    const done = () => { if (playing === a) playing = null; };
    a.addEventListener("ended", done); a.addEventListener("error", done);
    a.play().catch(done);   // the browser wants a click first: just stay silent
  }
  function stop() { if (playing) { playing.pause(); playing = null; } }

  return { status, stop };
})();

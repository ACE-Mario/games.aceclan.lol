// Back of the Napkin: the host's voice.
//
// The words are in voice/lines.json: [{ id, text, context }]. Ids are "<key>_<n>" (welcome_1, welcome_2 ...), and
// a cue picks one line with that key at random, so recording more takes of a cue just means adding lines. Each line
// plays voice/<id>.ogg if that file exists; a line nobody has recorded yet is simply skipped (silent), so the game
// works the same with zero, some or all lines recorded.
//
//   NapkinHost.say("welcome")          one random line with key "welcome" (skipped if none are recorded)
//   NapkinHost.sequence("explain")     every "explain_N" line in order (the spoken how-to-play)
//   NapkinHost.stop()                  stop talking now
//
// Lines queue up instead of talking over each other. The game's sound toggle (AceFX) and the site-wide voice switch
// mute the host too. The Voice Booth (voicebooth/) finds voice/lines.json by itself, so lines are recorded there.
window.NapkinHost = (() => {
  "use strict";
  let lines = null;                 // from lines.json, or [] if it didn't load
  const missing = new Set();        // ids whose .ogg isn't there (asked once, then remembered)
  const queue = [];
  let playing = null;

  const ready = fetch("voice/lines.json", { cache: "no-cache" })
    .then(r => (r.ok ? r.json() : []))
    .catch(() => [])
    .then(list => { lines = Array.isArray(list) ? list : []; });

  // Quiet when game sounds are off (AceFX) or voices are switched off site-wide (shared/voicelines.js, "ace-voice").
  const voiceOff = () => { try { return localStorage.getItem("ace-voice") === "off"; } catch { return false; } };
  const muted = () => !!(window.AceFX && AceFX.muted) || voiceOff();
  const withKey = key => (lines || []).filter(l => l.id.replace(/_\d+$/, "") === key);

  function next() {
    if (playing || !queue.length) return;
    const id = queue.shift();
    if (missing.has(id) || muted()) { next(); return; }
    const a = new Audio(`voice/${id}.ogg`);
    playing = a;
    const done = () => { if (playing === a) { playing = null; next(); } };
    a.addEventListener("ended", done);
    a.addEventListener("error", () => { missing.add(id); done(); });    // not recorded yet: silent
    a.play().catch(done);                                                 // autoplay blocked: skip, don't jam the queue
  }

  // One line for a cue. opts.now: drop whatever is queued and say this next (for cues that are about "right now").
  async function say(key, opts = {}) {
    await ready;
    const pool = withKey(key).filter(l => !missing.has(l.id));
    if (!pool.length) return;
    if (opts.now) { queue.length = 0; }
    if (queue.length > 2) return;                // never fall far behind the game
    queue.push(pool[Math.floor(Math.random() * pool.length)].id);
    next();
  }

  // Every line of a key, in number order (the how-to-play explainer).
  async function sequence(key) {
    await ready;
    stop();
    withKey(key).sort((a, b) => +a.id.split("_").pop() - +b.id.split("_").pop()).forEach(l => queue.push(l.id));
    next();
  }

  function stop() {
    queue.length = 0;
    if (playing) { playing.pause(); playing = null; }
  }

  // The text of the how-to-play explainer, for the lobby (shown even when nothing is recorded).
  async function script(key) {
    await ready;
    return withKey(key).map(l => l.text);
  }

  return { say, sequence, stop, script, get talking() { return !!playing; } };
})();

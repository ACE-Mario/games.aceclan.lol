// Straight Face host voice: plays the person's own recorded host lines at the right moments.
//
// Files in this folder:
//   lines.json     every line the host can say: [{ id, text, context }]. Ids that share a start ("vote_1",
//                  "vote_2", ...) are versions of the same moment; one is picked at random each time.
//   record.html    the recorder page (Dub Off style): read each line, record it, download them all as a zip.
//   recorded.json  written by the recorder and unzipped here with the clips: { id: "file name" }.
//   <id>.ogg       the project's usual voice format (from the voice line recording booth). When there's no
//                  recorded.json the page checks once which <id>.ogg files exist. No clip for a line = silent.
//
// The page calls StraightVoice.say("vote") for a moment, or StraightVoice.sequence(["how_1", ... ]) for the
// explainer. Lines never pile up: a new moment cuts off the old one, except during the explainer.
window.StraightVoice = (() => {
  "use strict";
  const BASE = new URL(".", document.currentScript.src).href;      // this folder, wherever the page lives
  const KEY = "straightface-voice";                                // "off" when the player muted the host
  let clips = {};                                                  // id -> URL of a recorded clip
  let audio = null;                                                // what's playing now
  let queue = [];                                                  // ids still to play in a sequence
  let explaining = false;
  const ready = fetch(BASE + "recorded.json", { cache: "no-cache" })
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null)
    .then(map => {
      if (map) {                                                   // made by record.html: it lists every clip
        for (const [id, file] of Object.entries(map)) clips[id] = BASE + encodeURIComponent(file);
        return;
      }
      // No list: look for <id>.ogg next to lines.json (one quick HEAD request per line, once per page load).
      return fetch(BASE + "lines.json").then(r => r.json()).then(lines => Promise.all(lines.map(l =>
        fetch(BASE + l.id + ".ogg", { method: "HEAD" })
          .then(r => { if (r.ok) clips[l.id] = BASE + l.id + ".ogg"; })
          .catch(() => {}))));
    })
    .catch(() => {})                                               // no recordings yet: stay quiet
    .then(() => window.dispatchEvent(new Event("straightface-voice")));   // the page redraws to show the voice buttons

  const on = () => localStorage.getItem(KEY) !== "off";

  // All recorded versions of a moment: "vote" matches vote, vote_1, vote_2 ...
  function versions(moment) {
    return Object.keys(clips).filter(id => id === moment || (id.startsWith(moment + "_") && /^\d+$/.test(id.slice(moment.length + 1))));
  }

  function play(id) {
    stop(false);
    if (!clips[id]) return next();
    audio = new Audio(clips[id]);
    audio.addEventListener("ended", next);
    audio.addEventListener("error", next);                       // a missing or broken clip just skips on
    audio.play().catch(() => next());                            // browsers block sound until the first tap
  }

  function next() {
    if (queue.length) play(queue.shift());
    else { explaining = false; audio = null; }
  }

  function stop(all = true) {
    if (audio) { audio.pause(); audio.src = ""; audio = null; }
    if (all) { queue = []; explaining = false; }
  }

  return {
    ready,
    get on() { return on(); },
    get has() { return Object.keys(clips).length > 0; },          // any recordings at all? (hides the buttons if not)
    set(onOff) { localStorage.setItem(KEY, onOff ? "on" : "off"); if (!onOff) stop(); },

    // A moment in the game ("write", "reveal"...). Skipped while muted or while the explainer is playing.
    say(moment) {
      if (!on() || explaining) return;
      const ids = versions(moment);
      if (!ids.length) return;
      queue = [];
      play(ids[Math.floor(Math.random() * ids.length)]);
    },

    // Several lines one after another (the how-to-play explainer). Plays even if the host is muted: the
    // player asked for it by tapping the button.
    sequence(ids) {
      const have = ids.filter(id => clips[id]);
      if (!have.length) return false;
      stop();
      explaining = true;
      queue = have.slice(1);
      play(have[0]);
      return true;
    },
    stop,
    get explaining() { return explaining; },
  };
})();

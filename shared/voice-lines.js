// Recorded host lines for a game: plays the person's own voice clips at the right moments, and stays silent for
// any line that hasn't been recorded yet. Record them on games.aceclan.lol/booth/ (the Voice Booth).
//
//   <script src="../../shared/voice-lines.js?v=..."></script>      (after fx.js; scene.js feeds it the status)
//
// Files, in the game's own folder:
//   voice/lines.json   the script: [{ "id": "night-1", "text": "Night falls...", "context": "how to say it", "on": "^Night" }]
//                      "on" = a pattern matched against the big status words (room.js #statusMain, case-insensitive).
//                      When the status changes to something that matches, one of the matching recorded lines plays.
//                      "on": "howto" lines are the how-to-play explainer, played in order by the "How to play" button.
//   voice/index.json   (optional) { "night-1": "night-1.ogg", ... } written by tools/voice/import_lines.py.
//                      Without it each line is looked for as voice/<id>.ogg.
//
//   AceVoice.say("night-1")     play one line now (if it was recorded)
//   AceVoice.status(main, sub)  called by shared/scene.js when the status plaque changes
//   AceVoice.howto()            play the explainer (button made automatically once explainer clips exist)
window.AceVoice = (() => {
  "use strict";
  const BASE = "voice/";
  let lines = [], files = null, ready = null;
  const missing = new Set();          // ids we tried and found no clip for (no index.json case)
  const recent = [];                  // the last few ids played, so the same line doesn't repeat back to back
  let playing = null, lastAt = 0, queue = [];

  // Load the script and the list of recorded files once. Missing files just mean "no voice yet".
  function load() {
    if (ready) return ready;
    const get = f => fetch(BASE + f, { cache: "no-cache" }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    ready = Promise.all([get("lines.json"), get("index.json")]).then(([l, idx]) => {
      lines = Array.isArray(l) ? l : [];
      files = idx && typeof idx === "object" ? idx : null;
      if (lines.length) addHowtoButton();
    });
    return ready;
  }

  const muted = () => !!(window.AceFX && AceFX.muted);
  const fileFor = id => (files ? files[id] || "" : missing.has(id) ? "" : id + ".ogg");
  const hasClip = id => !!fileFor(id);

  // Play one clip. Resolves when it ends (or right away if there's nothing to play).
  function play(id) {
    return new Promise(done => {
      const f = fileFor(id);
      if (!f || muted()) return done(false);
      stop();
      const a = new Audio(BASE + f);
      a.volume = 0.95;
      playing = a;
      a.addEventListener("ended", () => { if (playing === a) playing = null; done(true); });
      a.addEventListener("error", () => { if (!files) missing.add(id); if (playing === a) playing = null; done(false); });
      a.play().catch(() => { if (playing === a) playing = null; done(false); });   // browser blocked sound before a click
      recent.push(id); if (recent.length > 4) recent.shift();
      lastAt = Date.now();
    });
  }
  function stop() { queue = []; if (playing) { playing.pause(); playing = null; } }

  function say(id) { return load().then(() => play(id)); }

  // The status plaque changed: pick a matching line (not one played just now) and play it.
  function status(main) {
    load().then(() => {
      if (playing || Date.now() - lastAt < 3000) return;   // never talk over itself or chatter on fast turns
      const text = String(main || "");
      const match = lines.filter(l => l.on && l.on !== "howto" && safeTest(l.on, text) && hasClip(l.id));
      if (!match.length) return;
      const fresh = match.filter(l => !recent.includes(l.id));
      const pick = (fresh.length ? fresh : match)[Math.random() * (fresh.length || match.length) | 0];
      play(pick.id);
    });
  }
  function safeTest(pattern, text) { try { return new RegExp(pattern, "i").test(text); } catch { return false; } }

  // The how-to-play explainer: every "howto" line in order. A second press stops it.
  function howto() {
    if (playing || queue.length) { stop(); paintBtn(false); return; }
    queue = lines.filter(l => l.on === "howto" && hasClip(l.id)).map(l => l.id);
    paintBtn(true);
    const next = () => { const id = queue.shift(); if (!id) { paintBtn(false); return; } play(id).then(ok => (ok || queue.length) && next()); };
    next();
  }

  // "How to play" button in the stage's top-right tools, only once at least one explainer clip really exists.
  let btn = null;
  function addHowtoButton() {
    const first = lines.find(l => l.on === "howto");
    if (!first || !hasClip(first.id)) return;
    const check = files ? Promise.resolve(true) : fetch(BASE + fileFor(first.id), { method: "HEAD" }).then(r => r.ok).catch(() => false);
    check.then(ok => {
      if (!ok) return;
      const place = () => {
        const tools = document.querySelector(".stage-tools");
        if (!tools) return setTimeout(place, 800);
        btn = document.createElement("button");
        btn.type = "button"; btn.className = "stage-btn ace-howto";
        btn.addEventListener("click", howto);
        paintBtn(false);
        tools.prepend(btn);
      };
      place();
    });
  }
  // Icon + words; phones show only the icon (scene.css), like the stage's sound button.
  function paintBtn(on) {
    if (!btn) return;
    const words = document.createElement("span");
    words.className = "ace-howto-label";
    words.textContent = on ? "Stop" : "How to play";
    btn.replaceChildren(on ? "■ " : "▶ ", words);
    btn.title = on ? "Stop the explainer" : "Hear how to play";
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }

  load();
  return { say, status, howto, stop, get lines() { return lines; } };
})();

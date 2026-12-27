/* ACE voice lines for the together games (Board, Bingo, Tabletop, the character sheet).

   The person records the lines themselves, Dub Off style. Each game folder has voice/lines.json:

       [{ "id": "how-1", "text": "What to say, word for word", "context": "When it plays, for the recorder" }, ...]

   and a recording for a line is voice/<id>.ogg next to it. A line with no recording yet is simply skipped,
   so the pages work the same (silently) before anything is recorded, and each line starts playing the day its
   .ogg is pushed. Nothing here needs the games server.

   A page turns it on with one call:

       TogetherVoice.setup({
         base: "./",                          // folder that holds voice/ (relative to the page)
         listen: "#hearSlot",                 // where the "Hear how it works" button goes (start screen)
         room: { on: "on-board", line: "welcome" },          // body class that means "you're in a room now"
         classes: { "is-dm": "dm-welcome" },  // first time a body class shows up, play that line once
         clicks: { '[data-tool="frame"]': "tool-frame" },    // first click on a thing, play that line once
       });

   The how-to-play explainer lives in voice/howto.json (ids "howto-1", "howto-2"..., the Voice Booth's format) and is
   played in order by the listen button.
   "Once" lines are remembered per browser (localStorage "ace-voice-heard"), so they only ever play the first
   time. Everything follows the site's sound switch (AceFx.muted): sound off means no voice at all. */
(function () {
  "use strict";

  // ---- Small helpers ----------------------------------------------------------------------------
  const HEARD_KEY = "ace-voice-heard";
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(HEARD_KEY) || "{}"); } catch (e) { return {}; } },
    add(key) {
      try { const h = store.get(); h[key] = 1; localStorage.setItem(HEARD_KEY, JSON.stringify(h)); } catch (e) { /* private mode: fine */ }
    },
  };
  // Silent when the site's sound switch is off, or when voice lines are switched off (shared/voicelines.js keeps
  // that choice in localStorage "ace-voice").
  const muted = () => {
    if (window.AceFx && window.AceFx.muted) return true;
    try { return localStorage.getItem("ace-voice") === "off"; } catch (e) { return false; }
  };

  let base = "./";            // set by setup()
  let game = location.pathname.replace(/\/[^/]*$/, "/");   // remembers "heard" lines per game folder
  let lines = [];             // the game's lines.json
  let howto = [];             // the game's howto.json (the spoken "How to play")
  let byId = new Map();
  let audio = null;           // the line playing now (only ever one)
  let queue = [];             // ids still to play in a "how it works" run
  let caption = null;         // the subtitle strip
  const exists = new Map();   // id -> Promise<boolean>: is there a recording?

  // ---- Is there a recording for this line? (asked once per line, quietly) -------------------------
  function hasFile(id) {
    if (!exists.has(id)) {
      exists.set(id, fetch(base + "voice/" + encodeURIComponent(id) + ".ogg", { method: "HEAD", cache: "no-cache" })
        .then(r => r.ok && !/text\/html/.test(r.headers.get("content-type") || ""))   // a 404 page is HTML
        .catch(() => false));
    }
    return exists.get(id);
  }

  // ---- Subtitles: the words of the line, shown only while it really plays ------------------------
  function showCaption(text) {
    if (!caption) {
      caption = document.createElement("div");
      caption.className = "ace-voice-cap";
      caption.setAttribute("role", "status");
      caption.innerHTML = '<span class="ace-voice-bars" aria-hidden="true"><i></i><i></i><i></i></span><p></p>' +
        '<button type="button" aria-label="Stop the voice">Stop</button>';
      caption.querySelector("button").addEventListener("click", stop);
      document.body.appendChild(caption);
    }
    caption.querySelector("p").textContent = text || "";
    requestAnimationFrame(() => caption.classList.add("on"));
  }
  function hideCaption() { if (caption) caption.classList.remove("on"); }

  // ---- Playing ------------------------------------------------------------------------------------
  /** Play one line if it has a recording. Resolves true when it played to the end, false when skipped. */
  function play(id) {
    return hasFile(id).then(ok => new Promise(done => {
      if (!ok || muted()) return done(false);
      if (audio) { audio.onended = audio.onerror = null; audio.pause(); }
      const a = audio = new Audio(base + "voice/" + encodeURIComponent(id) + ".ogg");
      const finish = played => {
        if (audio === a) { audio = null; hideCaption(); }
        syncButton();
        done(played);
      };
      a.onended = () => finish(true);
      a.onerror = () => finish(false);
      a.play().then(() => { showCaption((byId.get(id) || {}).text); syncButton(); })
        .catch(() => finish(false));                  // the browser wants a click first: skip quietly
    }));
  }

  /** Play a line only the first time this browser ever reaches it. Two tips that come at once take turns
      (they're chained) rather than cutting each other off. */
  let chain = Promise.resolve();
  function once(id) {
    const key = game + id;
    if (!byId.has(id) || store.get()[key]) return Promise.resolve(false);
    chain = chain.then(() => (store.get()[key] ? false : play(id).then(played => { if (played) store.add(key); return played; })));
    return chain;
  }

  /** Stop whatever is playing, and the rest of a "how it works" run. */
  function stop() {
    queue = [];
    if (audio) { audio.onended = audio.onerror = null; audio.pause(); audio = null; }
    hideCaption();
    syncButton();
  }

  /** The how-to-play explainer: every howto.json line in file order, one after another. */
  function playHow() {
    queue = howto.map(l => l.id);
    const next = () => {
      if (!queue.length) return syncButton();
      play(queue.shift()).then(next);
    };
    next();
  }

  // ---- The "Hear how it works" button on the start screen -----------------------------------------
  let button = null;
  function syncButton() {
    if (!button) return;
    const on = !!audio || queue.length > 0;
    button.classList.toggle("on", on);
    button.querySelector("span").textContent = on ? "Stop" : "Hear how it works";
    button.setAttribute("aria-pressed", String(on));
  }
  function addButton(slot) {
    const how = howto;
    if (!slot || !how.length) return;
    // Only show the button once at least one explainer line has been recorded.
    Promise.all(how.map(l => hasFile(l.id))).then(found => {
      if (!found.some(Boolean)) return;
      button = document.createElement("button");
      button.type = "button";
      button.className = "ace-voice-btn";
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/></svg><span></span>';
      button.addEventListener("click", () => (audio || queue.length ? stop() : playHow()));
      slot.appendChild(button);
      syncButton();
    });
  }

  // ---- Watching the page for the moments that have a line -----------------------------------------
  function watchClasses(map) {
    const seen = new Set();
    const check = () => {
      for (const [cls, id] of Object.entries(map)) {
        const has = document.body.classList.contains(cls);
        if (has && !seen.has(cls)) { seen.add(cls); setTimeout(() => once(id), 900); }   // after the room has drawn
        if (!has) seen.delete(cls);
      }
    };
    new MutationObserver(check).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    check();
  }
  function watchClicks(map) {
    document.addEventListener("click", e => {
      for (const [sel, id] of Object.entries(map)) if (e.target.closest && e.target.closest(sel)) once(id);
    }, true);
  }

  // ---- Styles (kept here so a page only needs the one script) ------------------------------------
  // Matte like the rest of the site: solid surfaces, a soft dark shadow, no glow.
  function addStyles() {
    if (document.getElementById("ace-voice-css")) return;
    const s = document.createElement("style");
    s.id = "ace-voice-css";
    s.textContent = `
.ace-voice-btn { display: inline-flex; align-items: center; gap: 8px; margin-top: 14px; padding: 9px 16px 9px 12px; border-radius: 999px;
  border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.04); color: inherit; cursor: pointer;
  font: 700 .82rem/1 var(--display, sans-serif); letter-spacing: 1.5px; text-transform: uppercase; transition: border-color .15s, background .15s; }
.ace-voice-btn:hover { border-color: rgba(255,255,255,.3); background: rgba(255,255,255,.07); }
.ace-voice-btn svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
.ace-voice-btn.on svg path { animation: ace-voice-eq .9s ease-in-out infinite alternate; transform-origin: center; }
.ace-voice-cap { position: fixed; z-index: 9999; left: 50%; bottom: max(96px, calc(env(safe-area-inset-bottom, 0px) + 96px));
  display: flex; align-items: center; gap: 12px; max-width: min(720px, calc(100vw - 24px)); padding: 10px 12px 10px 14px; border-radius: 14px;
  background: #15131a; color: #efe9dc; border: 1px solid rgba(255,255,255,.1); box-shadow: 0 16px 40px rgba(0,0,0,.5);
  opacity: 0; transform: translate(-50%, 12px); pointer-events: none; transition: opacity .25s, transform .25s; }
.ace-voice-cap.on { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
.ace-voice-cap p { margin: 0; font-size: .95rem; line-height: 1.4; }
.ace-voice-cap button { flex: none; border: 1px solid rgba(255,255,255,.14); background: none; color: inherit; border-radius: 999px;
  padding: 5px 10px; cursor: pointer; font: 700 .72rem/1 var(--display, sans-serif); letter-spacing: 1px; text-transform: uppercase; }
.ace-voice-bars { flex: none; display: inline-flex; gap: 3px; align-items: flex-end; height: 16px; }
.ace-voice-bars i { width: 3px; height: 100%; border-radius: 2px; background: currentColor; opacity: .7; animation: ace-voice-eq .8s ease-in-out infinite alternate; }
.ace-voice-bars i:nth-child(2) { animation-delay: -.3s; } .ace-voice-bars i:nth-child(3) { animation-delay: -.55s; }
@keyframes ace-voice-eq { from { transform: scaleY(.35); } to { transform: scaleY(1); } }
@media (prefers-reduced-motion: reduce) { .ace-voice-bars i, .ace-voice-btn.on svg path { animation: none; } }`;
    document.head.appendChild(s);
  }

  // ---- Turning it on --------------------------------------------------------------------------------
  function setup(opts) {
    opts = opts || {};
    base = opts.base || "./";
    if (opts.game) game = opts.game;
    const read = name => fetch(base + "voice/" + name + ".json", { cache: "no-cache" })
      .then(r => (r.ok ? r.json() : []))
      .catch(() => [])
      .then(list => (Array.isArray(list) ? list.filter(l => l && l.id) : []));
    const go = () => Promise.all([read("lines"), read("howto")])
      .then(([list, how]) => {
        lines = list;
        howto = how;
        byId = new Map(lines.concat(howto).map(l => [l.id, l]));
        if (!byId.size) return;
        addStyles();
        if (opts.listen) addButton(document.querySelector(opts.listen));
        const classes = Object.assign({}, opts.classes || {});
        if (opts.room) classes[opts.room.on] = opts.room.line;
        watchClasses(classes);
        if (opts.clicks) watchClicks(opts.clicks);
        // Leaving a room stops the voice so it doesn't talk over the start screen.
        if (opts.room) new MutationObserver(() => { if (!document.body.classList.contains(opts.room.on) && audio) stop(); })
          .observe(document.body, { attributes: true, attributeFilter: ["class"] });
      });
    if (document.body) go(); else document.addEventListener("DOMContentLoaded", go);
  }

  // Named TogetherVoice so it never clashes with shared/voicelines.js (window.AceVoice), which game pages use.
  window.TogetherVoice = { setup, play, once, stop, playHow, get lines() { return lines; } };
})();

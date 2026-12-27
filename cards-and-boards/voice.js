/* ==========================================================================================================
   AceTableVoice (Dec 27): recorded dealer / host lines for the card and board games.

   How it fits together
   - Each game folder has voice/lines.json: the script. A list of { id, group, text, context }.
       id      the recording's file name: voice/<id>.ogg. Never changes once recorded.
       group   what the game asks for ("place-bets"); a group can hold several takes so the dealer doesn't repeat
               the same words every round. A line with no group is its own group (its id).
       text    exactly what to say. context = a note for whoever records it (when it plays, how to say it).
   - The lines are recorded in the site's Voice Booth (games.aceclan.lol/voicebooth), which reads every
     voice/lines.json and saves each finished line as voice/<id>.ogg next to it.
   - The game calls AceTableVoice.say("place-bets"). If no take of that group has a file, NOTHING happens: no sound,
     no caption, no error. So the games work exactly as before until recordings land. Which takes exist is checked
     the first time a group is asked for (one small HEAD request per take, remembered for the page's life).
   - AceTableVoice.cue(key, token, group) is the one-liner the games use inside their redraw: it says `group` only
     when `token` changes for that `key` (redraws happen many times a second; a new phase/round happens once).
   - The spoken "How to play" of the room games is shared/voicelines.js's job (voice/howto.json, Listen button on the
     start screen), which is why this file has its own name: both can be on one page.

   Respects the site's Sound on/off button (localStorage "ace-sound") and the Voice on/off setting shared with
   shared/voicelines.js (localStorage "ace-voice"); a Voice button appears once a line has actually played. While a
   line plays, a caption with the words shows at the bottom of the screen (tablekit.css .tk-voice-cap).
   ========================================================================================================== */
(function () {
  "use strict";

  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode: just don't remember */ } },
  };

  let base = "voice/";          // folder with lines.json and the recordings, relative to the page
  let who = "Dealer";           // the name on the caption
  let lines = new Map();        // id -> line
  let groups = new Map();       // group -> [every id in that group, recorded or not]
  const found = new Map();      // id -> Promise<boolean>: is voice/<id>.ogg there?
  let ready = null;             // promise for loading
  const queue = [];             // lines waiting to play
  let playing = null;           // the Audio playing now
  let cap = null;               // caption element
  const lastTake = new Map();   // group -> id played last time (so takes rotate)
  const cues = new Map();       // cue key -> last token seen

  const soundOff = () => store.get("ace-sound") === "off";
  const voiceOff = () => store.get("ace-voice") === "off";
  const fileUrl = id => base + encodeURIComponent(id) + ".ogg";

  // Load the script. A missing script is fine: the game stays silent.
  function init(opts = {}) {
    base = opts.base || base;
    who = opts.who || who;
    ready = fetch(base + "lines.json", { cache: "no-cache" }).then(r => (r.ok ? r.json() : [])).catch(() => [])
      .then(list => {
        lines = new Map();
        groups = new Map();
        for (const l of Array.isArray(list) ? list : (list && list.lines) || []) {
          if (!l || !l.id) continue;
          lines.set(l.id, l);
          const g = l.group || l.id;
          if (!groups.has(g)) groups.set(g, []);
          groups.get(g).push(l.id);
        }
      });
    return ready;
  }

  // Is this line recorded? Asked once per id. GitHub Pages answers a missing file with its 404 page, so an HTML
  // answer counts as "not there" too.
  function has(id) {
    if (!found.has(id)) {
      found.set(id, fetch(fileUrl(id), { method: "HEAD", cache: "no-cache" })
        .then(r => r.ok && !/text\/html/.test(r.headers.get("content-type") || ""), () => false));
    }
    return found.get(id);
  }
  // The recorded takes of a group (or of one exact id), in script order.
  function recorded(name) {
    const ids = groups.get(name) || (lines.has(name) ? [name] : []);
    return Promise.all(ids.map(has)).then(ok => ids.filter((_, i) => ok[i]));
  }

  // Pick a take, never the same one twice in a row when there's a choice.
  function pick(name, ids) {
    if (!ids.length) return null;
    if (ids.length === 1) return ids[0];
    const last = lastTake.get(name);
    const choices = ids.filter(id => id !== last);
    const id = choices[Math.floor(Math.random() * choices.length)];
    lastTake.set(name, id);
    return id;
  }

  // Ask for a line. opts.now = cut off whatever is playing (e.g. "No more bets"); opts.keep = never dropped from the
  // queue (the rules). Ordinary lines are dropped if two are already waiting, so the dealer never lags behind play.
  function say(name, opts = {}) {
    if (!ready) return;
    ready.then(() => (soundOff() || voiceOff() ? [] : recorded(name))).then(ids => {
      const id = pick(name, ids);
      if (!id) return;
      if (opts.now) { queue.length = 0; stop(); }
      if (!opts.keep) { while (queue.filter(q => !q.keep).length >= 2) queue.splice(queue.findIndex(q => !q.keep), 1); }
      queue.push({ id, keep: !!opts.keep });
      if (!playing) next();
    });
  }

  // Say `group` once each time `token` changes for `key`. The first token seen for a key is only remembered, so
  // opening a page mid-round doesn't make the dealer blurt out the current phase.
  function cue(key, token, group, opts) {
    if (token == null) return;
    const had = cues.has(key), old = cues.get(key);
    cues.set(key, token);
    if (had && old !== token && group) say(group, opts);
  }

  function next() {
    const item = queue.shift();
    if (!item) { playing = null; showCap(null); return; }
    const a = new Audio(fileUrl(item.id));
    a.dataset.rules = item.rules || "";     // lets the rules button tell "rules playing" from a normal line
    playing = a;
    a.volume = 0.9;
    const done = () => { if (playing === a) next(); };
    a.addEventListener("ended", done);
    a.addEventListener("error", done);
    a.play().then(() => { showCap(lines.get(item.id)); addToggle(); }).catch(done);   // autoplay blocked before a click: skip quietly
  }

  function stop() {
    if (playing) { try { playing.pause(); } catch { /* already gone */ } }
    playing = null;
    showCap(null);
  }

  function showCap(line) {
    if (!cap) {
      cap = document.createElement("div");
      cap.className = "tk-voice-cap";
      cap.setAttribute("aria-live", "polite");
      document.body.appendChild(cap);
    }
    if (!line) { cap.classList.remove("on"); return; }
    cap.replaceChildren();
    const b = document.createElement("b");
    b.textContent = line.who || who;
    cap.append(b, document.createTextNode(line.text));
    cap.classList.add("on");
  }

  // Voice on/off button, next to the site's Sound button (or in the stage tools on full-screen pages).
  function addToggle() {
    if (document.querySelector(".voice-btn")) return;
    const host = document.querySelector(".stage-tools") || document.querySelector(".sitebar nav") || document.querySelector(".topbar nav");
    if (!host) { setTimeout(addToggle, 800); return; }
    const b = document.createElement("button");
    b.type = "button";
    b.className = "voice-btn sound-btn tb-btn";
    const paint = () => {
      b.textContent = voiceOff() ? "🎙 Voice off" : "🎙 Voice on";
      b.setAttribute("aria-pressed", String(!voiceOff()));
      b.title = voiceOff() ? `Turn the ${who.toLowerCase()}'s voice on` : `Turn the ${who.toLowerCase()}'s voice off`;
    };
    paint();
    b.addEventListener("click", () => { store.set("ace-voice", voiceOff() ? "on" : "off"); if (voiceOff()) { queue.length = 0; stop(); } paint(); });
    host.appendChild(b);
  }

  // "Hear how to play": a button that plays every recorded line of a rules group in script order. Used by the
  // casino, which has no shared start screen: rulesButton(spot, "rules-blackjack") for the table you're at. The
  // button only appears once the group's first line is recorded.
  function rulesButton(spot, group = "rules") {
    if (!spot || spot.querySelector(".tk-rules-btn")) return Promise.resolve(null);
    return (ready || Promise.resolve()).then(() => recorded(group)).then(ids => {
      if (!ids.length || spot.querySelector(".tk-rules-btn")) return null;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn ghost tk-rules-btn";
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg><span>Hear how to play</span>';
      b.addEventListener("click", () => {
        const wasPlaying = playing && playing.dataset && playing.dataset.rules === group;
        queue.length = 0; stop();
        if (wasPlaying || soundOff() || voiceOff()) return;          // a second click stops it
        ids.forEach(id => queue.push({ id, keep: true, rules: group }));
        next();
      });
      spot.appendChild(b);
      return b;
    });
  }

  window.AceTableVoice = { init, say, cue, stop, rulesButton };
})();

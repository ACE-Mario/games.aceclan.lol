// Blend In: the host's voice. Plays recorded lines from voice/<id>.ogg at moments in the game.
// voice/lines.json lists every line (id, text, when it plays); voice/README.md says how to record them.
// A line whose file isn't there yet is just skipped, so the game is fine with none, some or all recorded.
//
// The page calls BlendHost.update(s) on every server update. This file works out what just happened
// (a new round, the reveal, a catch...) and says one line for it, once.
window.BlendHost = (() => {
  "use strict";
  const DIR = "voice/";
  const KEY = "blendin-host";                 // localStorage: "off" = this phone keeps the host quiet
  const missing = new Set();                  // ids we already know have no recording (no repeat 404s)
  let on = read() !== "off";
  let current = null;                         // the <audio> playing now
  let queue = [];                             // ids still to play in a sequence (the how-to-play)
  let lastKey = null;                         // the moment we last spoke for, so each moment speaks once
  let state = null, stateAt = 0;              // the newest state + when it arrived (for the "hurry" lines)
  const said = new Set();                     // one-off lines already said this round ("hurry", "vote_hurry")
  const groups = {};                          // "caught" -> ["caught_1", "caught_2", ...] from lines.json

  function read() { try { return localStorage.getItem(KEY); } catch { return null; } }
  function write(v) { try { localStorage.setItem(KEY, v); } catch { /* private window */ } }

  // The list of lines, grouped by the part before the last "_" (caught_3 -> caught).
  fetch(DIR + "lines.json", { cache: "no-cache" }).then(r => r.json()).then(list => {
    for (const line of list) {
      const g = line.id.replace(/_\d+$/, "");
      (groups[g] = groups[g] || []).push(line.id);
    }
  }).catch(() => { /* no list: the host stays quiet */ });

  const quiet = () => !on || (window.AceFX && AceFX.muted);

  // Play one id. If it has no file, try the next one in `fallback` (other takes of the same line).
  function play(id, fallback = []) {
    if (quiet()) return;
    if (missing.has(id)) { if (fallback.length) play(fallback[0], fallback.slice(1)); else next(); return; }
    stop(false);
    const a = new Audio(DIR + id + ".ogg");
    current = a;
    a.addEventListener("error", () => {
      missing.add(id);
      if (current !== a) return;
      current = null;
      if (fallback.length) play(fallback[0], fallback.slice(1)); else next();
    });
    a.addEventListener("ended", () => { if (current === a) { current = null; next(); } });
    a.play().catch(() => { /* the browser wants a tap first; fine */ });
  }
  function next() { if (queue.length) { const id = queue.shift(); play(id); } }
  function stop(clearQueue = true) {
    if (clearQueue) queue = [];
    if (current) { current.pause(); current = null; }
  }

  // Say one random recorded take of a group ("caught" -> caught_1 ... caught_6).
  function say(group) {
    const ids = (groups[group] || []).slice().sort(() => Math.random() - 0.5);
    if (ids.length) { queue = []; play(ids[0], ids.slice(1)); }
  }

  // Every howto_* line, in order.
  function howTo() {
    const ids = (groups.howto || []).slice();
    stop();
    queue = ids.slice(1);
    if (ids.length) play(ids[0]);
  }

  // What the latest state means for the host. Each "moment" (round + phase) speaks once.
  function update(s) {
    state = s; stateAt = Date.now();
    if (!s.started) { lastKey = null; return; }
    const key = s.over ? "over" : `${s.round}:${s.phase}`;
    if (key === lastKey) return;
    const first = lastKey == null;               // just opened the page mid-game: don't talk over people
    lastKey = key;
    said.clear();
    if (first && !(s.round === 1 && s.phase === "answer")) return;
    const pub = s.pub || {}, me = s.me || {};
    if (s.over) {
      say(Array.isArray(s.winner) && s.winner.length > 1 ? "tie" : "winner");
    } else if (s.phase === "answer") {
      if (me.imposter === true) say("you_imposter_told");          // only on the told imposter's phone
      else if (s.round === 1) say(pub.mode === "told" ? "welcome_told" : "welcome");
      else if (s.round === pub.rounds) say("last_round");
      else if (pub.kind === "point") say("point_round");
      else if (me.imposter === false) say("you_crew_told");
      else say("round");
    } else if (s.phase === "vote") {
      // In the normal mode the imposter finds out now: their own phone tells them.
      if (me.question && pub.question && me.question !== pub.question) say("its_you");
      else say("answers_in");
    } else if (s.phase === "guess") {
      say("last_chance");                                          // a caught told imposter's one guess
    } else if (s.phase === "result" && pub.result) {
      const r = pub.result;
      const imps = r.imposters || [r.imposter];
      const caught = r.caught || [];
      if (!imps.length) say("twist_none");                         // twist: nobody was the imposter
      else if (imps.length > 1) say("twist_two");                  // twist: two imposters
      else if (!r.votes.length) say("no_votes");
      else if (pub.guess) say((r.stole || []).length ? "stole" : "guess_miss");   // after a last-chance guess
      else if (caught.length) say("caught");
      else {
        const top = Math.max(0, ...Object.values(r.tally));
        const leaders = Object.keys(r.tally).filter(k => r.tally[k] === top);
        say(leaders.length === 1 && +leaders[0] >= 0 && +leaders[0] !== imps[0] && Math.random() < 0.5 ? "framed" : "escaped");
      }
    }
  }

  // "Ten seconds left!": checked between updates, from the clock the server sent.
  setInterval(() => {
    const s = state;
    if (!s || !s.started || s.over || s.remaining == null || !s.everyone) return;
    const left = s.remaining - (Date.now() - stateAt) / 1000;
    const stillOut = (s.seats || []).length - (s.answered || []).length - (s.out || []).length;
    if (s.phase === "answer" && left <= 10 && left > 6 && stillOut > 0 && !said.has("hurry")) { said.add("hurry"); say("hurry"); }
    if (s.phase === "vote" && left <= 15 && left > 10 && stillOut > 0 && !said.has("vote_hurry")) { said.add("vote_hurry"); say("vote_hurry"); }
  }, 500);

  // The "Host voice" switch for this phone (in a room together, keep it on one phone only).
  function toggle(h) {
    return h("button", { type: "button", class: "btn bi-host" + (on ? " on" : ""), "aria-pressed": String(on),
      title: "The host's recorded voice on this device",
      onclick: e => { on = !on; write(on ? "on" : "off"); if (!on) stop(); e.currentTarget.classList.toggle("on", on);
        e.currentTarget.textContent = on ? "Host voice: on" : "Host voice: off"; } },
    on ? "Host voice: on" : "Host voice: off");
  }

  return { update, howTo, stop, toggle, say };
})();

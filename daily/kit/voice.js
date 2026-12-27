// The daily games' host: picks which recorded line to play at each moment (how to play, reactions).
//
// The recording and playing itself is the shared voice system: lines are recorded in the Voice Booth
// (games.aceclan.lol/voicebooth) and land as <game folder>/voice/<id>.ogg, and shared/voicelines.js (AceVoice)
// plays them, staying silent for any line that isn't recorded yet. This file only adds the daily games' habits:
//
//   AceHost.say("right")        // plays "right" if recorded, else a random recorded one of right-1, right-2, ...
//   AceHost.say("found-gold")   // (never the same take twice in a row)
//   AceHost.sequence("howto")   // howto-1, howto-2, ... one after another (the explainer)
//   AceHost.stop()              // e.g. before a game plays its own sound
//
// The script is each game's voice/lines.json ([{ id, text, context }]). Also, by itself:
//   - the welcome line the first time this browser opens the game, then a "welcome back" at most once a day;
//   - a "Hear how to play" button in the How to play card, once howto-1 is recorded;
//   - a Host on/off pill beside Stats / Past, once anything is recorded (same switch as AceVoice's).
// The host is quiet while the site's sound is off (AceFX) and never cuts into the explainer.
window.AceHost = (() => {
  "use strict";
  // Game id = the folder name (shared/paths.js knows where each one lives).
  const GAME = { acedle: "acedle", mini: "crossword", mappin: "mappin", squads: "squads", voices: "voices" };
  const kind = document.querySelector("main.acedle, main.mini, main.mappin, main.squads, main.voices")?.className.match(/\b(acedle|mini|mappin|squads|voices)\b/)?.[1];
  const game = kind && GAME[kind];
  const V = () => window.AceVoice;                    // shared/voicelines.js (absent = no voice at all)
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } },
  };
  const quiet = () => !V() || !V().enabled || (window.AceFX && window.AceFX.muted);
  const lastPick = {};
  let inSequence = false;

  // Every id in the script, then which of them are recorded (each checked once; AceVoice caches the answer).
  const recorded = (async () => {
    if (!game || !V()) return [];
    const ids = (await V().lines(game, "lines")).map(l => l.id);
    const ok = await Promise.all(ids.map(id => V().has(game, id)));
    return ids.filter((_, i) => ok[i]);
  })().catch(() => []);
  const takes = async name => (await recorded).filter(id => id === name || (id.startsWith(name + "-") && /^\d+$/.test(id.slice(name.length + 1))));

  // One line, picked at random from its recorded takes.
  async function say(name) {
    if (!game || quiet() || inSequence) return false;
    const all = await takes(name);
    if (!all.length) return false;
    const pool = all.length > 1 ? all.filter(id => id !== lastPick[name]) : all;
    const id = pool[Math.floor(Math.random() * pool.length)];
    lastPick[name] = id;
    V().play(game, id);
    return true;
  }

  // A run of numbered lines in order (howto-1, howto-2, ...).
  async function sequence(name, onEnd) {
    const ids = (await takes(name)).filter(id => id !== name).sort((a, b) => +a.split("-").pop() - +b.split("-").pop());
    if (!ids.length || quiet() || inSequence) { onEnd && onEnd(); return; }
    inSequence = true;
    await V().sequence(game, ids);
    inSequence = false;
    onEnd && onEnd();
  }
  function stop() { inSequence = false; V()?.stop(); }

  // Hello: the welcome the first time this browser opens the game, after that "welcome back" once a day.
  async function greet() {
    const first = `ace-host-${game}-welcomed`, back = `ace-host-${game}-back`, today = new Date().toDateString();
    if (!store.get(first)) { if (await say("welcome")) store.set(first, "1"); return; }
    if (store.get(back) === today) return;
    if (await say("back")) store.set(back, today);
  }

  // "Hear how to play" in the How to play card's title row (there even while the card is folded).
  async function howButton(details) {
    if (!details || !(await takes("howto")).length || details.querySelector(".dk-hear")) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dk-btn dk-hear";
    b.textContent = "▶ Hear how to play";
    b.addEventListener("click", e => {
      e.preventDefault();                              // a click inside <summary> would fold the card
      e.stopPropagation();
      if (inSequence) { stop(); b.textContent = "▶ Hear how to play"; return; }
      details.open = true;
      b.textContent = "■ Stop";
      sequence("howto", () => { b.textContent = "▶ Hear how to play"; });
    });
    details.querySelector("summary")?.append(b);
  }

  // The Host on/off pill beside Stats / Past (kit.js calls this when it draws those buttons).
  async function toggle(holder) {
    if (!holder || !(await recorded).length || holder.querySelector(".dk-voice")) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dk-btn dk-voice";
    const draw = () => {
      const on = V().enabled;
      b.innerHTML = `🎙️ <span>Host ${on ? "on" : "off"}</span>`;
      b.setAttribute("aria-pressed", String(on));
      b.title = on ? "Turn the host's voice off" : "Turn the host's voice on";
    };
    b.addEventListener("click", () => { V().setEnabled(!V().enabled); if (!V().enabled) stop(); draw(); });
    draw();
    holder.append(b);
  }

  if (game && V()) {
    howButton(document.querySelector("main details.how"));
    greet();
  }
  return { say, sequence, stop, toggle };
})();

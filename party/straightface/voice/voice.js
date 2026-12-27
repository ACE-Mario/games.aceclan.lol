// Straight Face host voice: plays the host lines at the right moments of the game.
//
// The lines are recorded in the one Voice Booth (games.aceclan.lol/voicebooth), which reads this folder:
//   lines.json   the host's lines: [{ id, text, context }]. Ids that share a start ("vote_1", "vote_2", ...) are
//                versions of one moment; one recorded version is picked at random each time.
//   howto.json   the spoken "How to play" (ids howto-1 ... howto-8). shared/room.js adds a Listen button to the
//                How to play box by itself once those are recorded, so this file doesn't touch them.
//   <id>.ogg     a finished line from the booth. No file = that line stays silent.
//
// Playing is done by the shared player (shared/voicelines.js, AceVoice), which this file loads on first use.
// The page calls StraightVoice.say("vote") for a moment. A new moment cuts off the old one.
window.StraightVoice = (() => {
  "use strict";
  const GAME = "straightface";
  const SRC = document.currentScript.src;
  let ids = [];                                          // every line id in lines.json
  let has = false;                                       // is at least one line recorded? (shows the on/off button)

  // Load the shared player, then the line list, then check once whether anything is recorded yet.
  const ready = new Promise(resolve => {
    if (window.AceVoice) return resolve(window.AceVoice);
    const s = document.createElement("script");
    s.src = new URL("../../../shared/voicelines.js?v=20261227a", SRC).href;
    s.onload = () => resolve(window.AceVoice || null);
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
  }).then(async V => {
    if (!V) return null;
    ids = (await V.lines(GAME, "lines")).map(l => l.id);
    // "vote_1" is the first version of a moment every game reaches, so it's a cheap "anything recorded?" test.
    has = (await Promise.all(["start_1", "vote_1", "write_1", "reveal_1"].map(id => V.has(GAME, id)))).some(Boolean);
    window.dispatchEvent(new Event("straightface-voice"));   // the page fills in its voice button
    return V;
  });

  // All versions of a moment: "vote" matches vote, vote_1, vote_2 ...
  const versions = moment => ids.filter(id => id === moment ||
    (id.startsWith(moment + "_") && /^\d+$/.test(id.slice(moment.length + 1))));

  return {
    get has() { return has; },
    get on() { return !window.AceVoice || window.AceVoice.enabled; },
    set(on) { ready.then(V => V && V.setEnabled(on)); },

    // Say one recorded version of a moment ("write", "reveal"...). Silent if none is recorded or the voice is off.
    say(moment) {
      ready.then(async V => {
        if (!V || !V.enabled) return;
        const recorded = [];
        for (const id of versions(moment)) if (await V.has(GAME, id)) recorded.push(id);
        if (recorded.length) V.play(GAME, recorded[Math.floor(Math.random() * recorded.length)]);
      });
    },
  };
})();

// Read the Room's host voice, on top of the site's shared voice player (shared/voicelines.js, AceVoice; room.js
// loads it). Lines are recorded in the Voice Booth (games.aceclan.lol/voicebooth), which saves voice/<id>.ogg next
// to the game. Anything not recorded yet stays silent, so the game works the same with no recordings at all.
//
// lines.json holds the lines the game says at its own moments. Ids are "<group>_<n>" ("intro_crowd_3"): the game
// asks for a group (RRVoice.say("intro_crowd")) and one RECORDED line of that group is picked at random.
// howto.json is the spoken How to play; room.js puts a Listen button for it in the How to play box by itself.
// The player's voice on/off switch is AceVoice's ("ace-voice"), shared by every game.
window.RRVoice = (() => {
  "use strict";
  const GAME = "readroom";
  const queue = [];                                // groups waiting to be said, so lines never talk over each other
  let busy = false;

  const V = () => window.AceVoice;                 // loaded by room.js shortly after the page starts

  // One recorded line of a group, picked at random (tries the group's lines in random order until one plays).
  async function sayGroup(g) {
    const v = V();
    if (!v || !v.enabled) return;
    const ids = (await v.lines(GAME)).map(l => l.id).filter(id => id.replace(/_\d+$/, "") === g);
    ids.sort(() => Math.random() - 0.5);
    for (const id of ids) {
      if (await v.has(GAME, id)) { await v.play(GAME, id, { interrupt: false }); return; }
    }
  }

  async function pump() {
    if (busy) return;
    busy = true;
    while (queue.length) await sayGroup(queue.shift());
    busy = false;
  }

  return {
    // Say a line from a group. after=false drops anything still waiting (the game has moved on);
    // after=true queues it behind what's waiting (e.g. "welcome", then the first round's intro).
    say(g, after = false) { if (!after) queue.length = 0; queue.push(g); pump(); },
    stop() { queue.length = 0; if (V()) V().stop(); },
  };
})();

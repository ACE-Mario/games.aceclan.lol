// ACE Kangaroo Court: the animated How to play. A short "recording" of a trial acted out in the real 3D courtroom,
// with camera cuts and slow zoom-ins, that plays along with the spoken How to play (voice/howto.json + howto-*.ogg).
//
// How it fits together:
//   demo.js   (this file) the player in the lobby: poster, chapter buttons, captions, the 2D pop-ups on top of the
//             picture (OBJECTION!, exhibit cards, the verdict...), and THE SCRIPT: one scene per spoken line.
//   demo3d.js the 3D stage (room + people + camera), loaded the first time the demo plays.
//
// Keeping in time with the voice: every scene belongs to one line id (howto-1, howto-2 ... howto-powers, howto-8). Its
// cues are at seconds into that line, measured from the recording (word timings from a forced alignment of the text
// against the .ogg). While a line plays, the scene's clock IS the <audio>'s currentTime (shared/voicelines.js fires
// "acevoice:line" with the element), scaled if a re-recording is longer or shorter. So pictures land on the words.
// The Listen button above the steps and the demo's own Play button both start the same reading (AceRoom.playHowto),
// so either one plays the demo. With voice lines off (or not recorded) the demo runs on its own clock with captions.
import { cardHtml, iconSvg } from "./cards.js?v=20261223a";
import { makeSounds } from "./sounds.js?v=20261223a";

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const GAME = "court";

// ---- The made-up case the demo acts out (no real people: it's just showing how the game goes) ----------------------------------
const CASE = { name: "Rex Ridley", charge: "stealing the town roundabout" };
const EX_A = { icon: "camera", title: "A blurry photo", note: "Something big and round, leaving town at night" };
const EX_B = { icon: "receipt", title: "A receipt for one wheelbarrow", note: "An extremely large wheelbarrow" };
const HAND = [EX_A, { icon: "footprints", title: "Muddy footprints", note: "Size 14. Going in circles." }, { icon: "map", title: "A map of the town", note: "One bit scribbled out" }, { icon: "phone", title: "A voicemail", note: "\"Don't ask about the roundabout\"" }];
const WRITTEN = { icon: "bird", title: "A very dizzy pigeon", note: "Saw everything. Still going round and round." };

// ---- The script ------------------------------------------------------------------------------------------------------------
// One scene per line. secs = that recording's length (cue times are in its seconds). chapter = the button label.
// subs = the captions, a phrase at a time, each from the second it's said (joined up they must match the line's text).
// setup(S, U) puts the scene's starting picture together (so any chapter can be jumped to). cues = [seconds, fn(S, U)].
// S = the 3D stage (demo3d.js), U = the 2D layer (pop-ups, captions) built below.
const WITNESS_PATH = [[-6.85, 0, -4.85], [-5.4, 0, -5.2], [-3.35, 0, -5.35]];    // bench -> witness stand, round the box
const DEF_CLOSE = { on: "def", d: 2.2, side: 0.7, up: 0.15, fov: 38 };          // the defence stands up for it, over the desk lamp
const benchShot = id => ({ on: id, d: 4.2, side: 0.5, up: 0.55, fov: 28 });       // a long lens over the row in front
const SCENES = [
  {
    id: "howto-1", chapter: "All rise", secs: 4.96,
    text: "All rise! Welcome to ACE Kangaroo Court.",
    subs: [[0, "All rise! Welcome to ACE Kangaroo Court."]],
    setup(S, U) {
      S.cut("doors", { push: 0.42, secs: 5 });
      U.banner("All rise", `The People vs ${CASE.name}`);
    },
    cues: [
      [0.2, S => {
        // the whole room gets to its feet, not quite together
        S.sfx("door");
        for (const o of S.people.values()) if (/^(jury|crowd|wit|press)/.test(o.id)) S.later(Math.random() * 0.6, () => S.stand(o.id));
      }],
      [2.1, (S, U) => {
        S.act("judge", "gavel", 1.1); S.sfx("gavel3");
        U.moment(`<small>ACE Clan presents</small><b>Kangaroo Court</b>`, "kc-title", 2.6);
      }],
    ],
  },
  {
    id: "howto-2", chapter: "Who's who", secs: 17.6,
    text: "Every case, the roles go round the table. There's a judge, the prosecution, who wants guilty, and the defence, who wants not guilty. Everyone else is a witness, with a secret agenda, or on the jury.",
    subs: [[0, "Every case, the roles go round the table."], [3.1, "There's a judge, the prosecution, who wants guilty,"], [7.0, "and the defence, who wants not guilty."], [10.8, "Everyone else is a witness, with a secret agenda, or on the jury."]],
    setup(S, U) {
      S.tags(true);
      S.cut("roles", { push: 0.15, secs: 3.4 });
      U.banner("Who's who", "Roles change every case");
      U.rota();
    },
    cues: [
      [3.3, (S, U) => { U.clear(); S.tags(false); S.cut({ on: "judge", d: 2.7, side: 0.35, up: 0.2, fov: 36 }, { push: 0.15, secs: 1.2 }); S.act("judge", "nod"); U.lower("Judge", "Runs the trial, rules on objections, decides", "judge"); }],
      [4.5, (S, U) => { S.stand("pros"); S.cut({ on: "pros", d: 2.2, side: -0.7, up: 0.15, fov: 38 }, { push: 0.18, secs: 2.6 }); S.act("pros", "nod"); S.face("pros", "smug", 3); U.lower("Prosecution", "Wants the accused found GUILTY", "prosecution"); }],
      [7.35, (S, U) => { S.stand("pros", false); S.stand("def"); S.cut(DEF_CLOSE, { push: 0.18, secs: 3 }); S.act("def", "shake"); U.lower("Defence", "Wants them found NOT GUILTY", "defence"); }],
      [9.3, S => { S.act("def", "shrug"); S.face("accused", "worried", 3); }],
      [10.9, (S, U) => { U.lower(); S.stand("def", false); S.cut("bench", { push: 0.1, secs: 1.6 }); }],
      [12.45, (S, U) => { S.cut(benchShot("wit1"), { push: 0.12, secs: 3 }); S.face("wit1", "smug", 4); U.lower("Witness", "Plays a character the case gives them", "witness"); }],
      [13.6, (S, U) => U.card(`<p class="kc-dw-k">Your witness card</p><h4>The lollipop lady</h4><p><b>You saw:</b> something big and round roll out of town</p><p class="kc-dw-secret"><b>Secret agenda:</b> you want them found guilty</p>`, "kc-dw-wit")],
      [15.6, (S, U) => {
        U.clear(); S.cut("jury", { push: 0.22, secs: 2 }); S.watch("judge");
        U.lower("Jury & gallery", "Everyone else. They vote.", "jury");
        for (let i = 0; i < 6; i++) S.later(i * 0.12, () => S.act("jury" + i, "nod"));
      }],
    ],
  },
  {
    id: "howto-3", chapter: "Openings", secs: 6.32,
    text: "First, the openings. Each lawyer gets the floor in turn. Talk it out on the call.",
    subs: [[0, "First, the openings."], [1.8, "Each lawyer gets the floor in turn."], [4.25, "Talk it out on the call."]],
    setup(S, U) {
      S.walk("pros", S.SPOTS.lectern, 2.3); S.watch("pros");
      S.cut("lecternWide", { push: 0.1, secs: 4 });
      U.banner("Opening statements", "Prosecution has the floor", 0.15);
    },
    cues: [
      [1.8, S => { S.cut("lectern", { push: 0.22, secs: 2 }); S.talk("pros", 0.9); }],
      [3.3, (S, U) => {
        S.talk("pros", 0); S.walk("pros"); S.walk("def", S.SPOTS.lectern, 2.8); S.watch("def");
        U.banner("Opening statements", "Defence has the floor", 0.1);
        S.cut("counsel", { push: 0.1, secs: 1 });
      }],
      [4.25, (S, U) => {
        S.cut("lectern", { push: 0.25, secs: 2.2 }); S.talk("def", 1);
        U.voice();
      }],
    ],
  },
  {
    id: "howto-4", chapter: "Evidence", secs: 16.56,
    text: "Then the evidence turns. Present a card from your hand as an exhibit, and argue for it. You can call a witness to the stand. And each lawyer has one blank card to write their own evidence.",
    subs: [[0, "Then the evidence turns."], [2.9, "Present a card from your hand as an exhibit, and argue for it."], [7.3, "You can call a witness to the stand."], [10.1, "And each lawyer has one blank card to write their own evidence."]],
    setup(S, U) {
      S.place("pros", S.SPOTS.lectern); S.watch("pros");
      S.cut("lecternWide", { push: 0.12, secs: 3 });
      U.banner("Evidence", "Prosecution · turn 1 of 2", 0.05);
    },
    cues: [
      [1.4, (S, U) => U.hand(HAND)],
      [3.4, (S, U) => U.pick(0)],
      [4.6, (S, U) => {
        U.clear(); S.act("pros", "slam"); S.sfx("card");
        U.moment(cardHtml(EX_A, { size: "lg", letter: "A", side: "prosecution" }), "kc-exhibit", 2.6);
        S.exhibitBoard(EX_A, "A");
        S.later(0.9, () => S.cut("board", { push: 0.12, secs: 2 }));
      }],
      [5.6, S => { S.cut("lectern", { push: 0.2, secs: 2 }); S.talk("pros", 1); }],
      [7.6, (S, U) => {
        S.talk("pros", 0.3);
        S.walk("wit1", S.SPOTS.witnessStand, 2.4, WITNESS_PATH); S.watch("wit1");
        S.cut("lecternWide", { push: 0.05, secs: 2 });
        U.lower("Witness called", "The lollipop lady takes the stand", "witness");
      }],
      [9.6, (S, U) => { S.cut({ on: "wit1", d: 2.4, side: 0.4, up: 0.25, fov: 38 }, { push: 0.2, secs: 2.5 }); S.talk("pros", 0); }],
      [10.1, S => { S.talk("wit1", 0.9); S.say("wit1", "It was ROUND. Very round."); }],
      [11.6, (S, U) => {
        U.lower(); S.talk("wit1", 0);
        S.stand("def"); S.cut(DEF_CLOSE, { push: 0.15, secs: 3 });
        U.write(WRITTEN, 2.2, 2.4);
      }],
    ],
  },
  {
    id: "howto-5", chapter: "Objection!", secs: 13.04,
    text: "While the other side's talking, you can shout Objection! Twice a case. The judge rules. Sustained strikes the exhibit. Overruled lets them carry on.",
    subs: [[0, "While the other side's talking, you can shout Objection!"], [4.85, "Twice a case."], [6.0, "The judge rules."], [7.5, "Sustained strikes the exhibit."], [10.2, "Overruled lets them carry on."]],
    setup(S, U) {
      S.place("def", S.SPOTS.lectern); S.watch("def"); S.talk("def", 1);
      S.exhibitBoard(EX_B, "B");
      S.cut("lectern", { push: 0.18, secs: 3 });
      U.banner("Evidence", "Defence · Exhibit B", 0.4);
    },
    cues: [
      [1.0, S => S.cut("board", { push: 0.1, secs: 2 })],
      [2.8, (S, U) => {
        S.talk("def", 0); S.stand("pros"); S.act("pros", "object", 2.2); S.sfx("objection");
        S.cut({ on: "pros", d: 2.3, side: -0.5, up: 0.2, fov: 36 }, { push: 0.22, secs: 2 }); S.punch(-8);
        U.moment(`<b>OBJECTION!</b><small>That's a receipt, not evidence!</small><em>Prosecution</em>`, "kc-objection", 2.2);
      }],
      [4.85, (S, U) => U.pips(2, 1)],
      [5.95, (S, U) => { S.stand("pros", false); S.cut("judge", { push: 0.22, secs: 1.6 }); S.act("judge", "think", 1.5); }],
      [7.5, (S, U) => {
        U.clear(); S.act("judge", "gavel"); S.sfx("gavel"); S.sfx("sustained");
        U.moment(`<b>SUSTAINED</b><small>Exhibit B is struck</small>`, "kc-ruling sustained", 1.6);
      }],
      [8.4, (S, U) => { S.exhibitBoard(EX_B, "B", true); S.sfx("stamp"); S.cut("board", { push: 0.14, secs: 1.8 }); }],
      [10.15, (S, U) => {
        S.exhibitBoard(EX_B, "B", false); S.act("judge", "gavel"); S.sfx("gavel"); S.sfx("overruled");
        U.moment(`<b>OVERRULED</b><small>Or: carry on, counsel</small>`, "kc-ruling overruled", 1.6);
        S.cut("judge", { push: 0.1, secs: 1 });
      }],
      [11.2, S => { S.cut("lectern", { push: 0.2, secs: 2 }); S.talk("def", 1); S.watch("def"); }],
    ],
  },
  {
    id: "howto-6", chapter: "Breaking news", secs: 5.76,
    text: "Halfway through, there's breaking news: a twist that everyone has to deal with.",
    subs: [[0, "Halfway through, there's breaking news:"], [2.8, "a twist that everyone has to deal with."]],
    setup(S, U) {
      S.exhibitBoard(EX_A, "A");
      S.cut("wide", { push: 0.1, secs: 2 });
      U.banner("Evidence", "Halfway through", 0.5);
    },
    cues: [
      [1.45, (S, U) => {
        S.sfx("stamp"); S.later(0.2, () => S.sfx("gasp")); S.act("judge", "gavel", 0.7);
        U.moment(`<p class="kc-bn-tag">Breaking news</p><b>The roundabout turns up in ${esc(CASE.name.split(" ")[0])}'s back garden</b><small>Neighbours say it "just rolled there".</small><em>Both lawyers get a fresh blank card to answer it</em>`, "kc-breaking", 4.1);
        S.cut({ on: "accused", d: 2.3, side: 0.5, up: 0.3, fov: 36 }, { push: 0.25, secs: 2.2 });
        S.face("accused", "worried", 5);
      }],
      [3.8, S => {
        S.cut("gallery", { push: 0.15, secs: 2 });
        for (const o of S.people.values()) if (/^(jury|crowd)/.test(o.id)) { S.face(o.id, "o", 3); if (Math.random() < 0.5) S.later(Math.random() * 0.5, () => S.act(o.id, "shrug")); }
      }],
    ],
  },
  {
    id: "howto-7", chapter: "Verdict", secs: 8.32,
    text: "After the closings, the jury votes, and the judge gives the verdict, picks a sentence, and names the Star of the trial.",
    subs: [[0, "After the closings, the jury votes,"], [2.5, "and the judge gives the verdict, picks a sentence,"], [5.4, "and names the Star of the trial."]],
    setup(S, U) {
      S.place("def", S.SPOTS.lectern); S.watch("def"); S.talk("def", 1);
      S.cut("lecternWide", { push: 0.15, secs: 1.4 });
      U.banner("Closing statements", "Defence", 0.3);
    },
    cues: [
      [1.4, (S, U) => {
        S.talk("def", 0); S.walk("def"); S.watch(null);
        U.banner("The jury is out", "Guilty or not guilty?");
        S.cut("jury", { push: 0.22, secs: 1.4 });
        ["guilty", "guilty", "not", "guilty", "guilty", "not"].forEach((v, i) => S.later(0.1 + i * 0.12, () => S.lean("jury" + i, v === "guilty" ? "guilty" : "not")));
        S.later(0.4, () => S.sign("jury1", "GUILTY!!", 2.6));
        U.tally(4, 2);
      }],
      [2.8, (S, U) => {
        U.clear(); S.cut("judgeLow", { push: 0.15, secs: 1.4 }); S.act("judge", "gavel", 1); S.sfx("gavel3"); S.sfx("guilty");
        U.moment(`<b class="kc-vv">GUILTY</b>`, "kc-verdict-m guilty", 1.6);
        S.later(0.6, () => { S.act("accused", "slump"); S.act("pros", "cheer"); S.act("def", "slump"); });
      }],
      [4.4, (S, U) => {
        S.cut({ on: "accused", d: 2.9, side: -0.6, up: 0.08, fov: 36 }, { push: 0.2, secs: 2 });
        U.moment(`<b class="kc-vv">GUILTY</b><p class="kc-vs"><small>The court sentences ${esc(CASE.name)} to</small>direct traffic by hand for a month</p>`, "kc-verdict-m guilty", 1.9);
      }],
      [6.1, (S, U) => {
        S.cut(benchShot("wit1"), { push: 0.15, secs: 2 }); S.act("wit1", "cheer");
        U.moment(`<b class="kc-vv">GUILTY</b><p class="kc-vs"><small>The court sentences ${esc(CASE.name)} to</small>direct traffic by hand for a month</p><p class="kc-vstar">${iconSvg("award", 16)} Star of the trial: <b>the lollipop lady</b></p>`, "kc-verdict-m guilty", 2.3);
      }],
    ],
  },
  {
    id: "howto-powers", chapter: "Powers", secs: 22.56,
    text: "Everyone has tricks. The judge can bonk, or call Order! to mute the room. The bailiff has a baton, cuffs and a wand that turns you into a joey. The journalist can stop the press with a front page. And everyone gets three paper balls to throw.",
    subs: [[0, "Everyone has tricks."], [1.7, "The judge can bonk, or call Order! to mute the room."], [7.45, "The bailiff has a baton, cuffs"], [9.95, "and a wand that turns you into a joey."], [14.6, "The journalist can stop the press with a front page."], [18.75, "And everyone gets three paper balls to throw."]],
    setup(S, U) {
      S.cut("wide", { push: 0.2, secs: 2 });
      U.banner("Courtroom powers", "Everyone has tricks");
    },
    cues: [
      [1.8, (S, U) => { S.cut(benchShot("jury2"), { push: 0.1, secs: 1.6 }); U.lower("Judge", "Bonk: tap for a little one, hold for a big one", "judge"); }],
      [2.5, S => S.bonk("jury2", true)],
      [3.6, (S, U) => {
        S.cut("judge", { push: 0.22, secs: 3 }); S.act("judge", "gavel", 1.2); S.sfx("gavel3");
        U.moment(`<b>ORDER!</b><small>Every mic but the judge's goes quiet</small>`, "kc-ruling overruled", 2.6);
        U.lower();
      }],
      [5.7, (S, U) => U.mics()],
      [7.5, (S, U) => { U.clear(); S.cut({ on: "bailiff", d: 3.0, side: 0.4, up: 0.15, fov: 40, lift: 0.25 }, { push: 0.15, secs: 1 }); /* the bailiff stands a step up */ U.lower("Bailiff", "Keeps order (5+ players)", "bailiff"); }],
      [8.35, S => { S.act("bailiff", "point", 0.9); S.cut({ on: "accused", d: 2.4, side: 0.5, up: 0.3, fov: 36 }, { push: 0.15, secs: 2 }); S.later(0.3, () => { S.stun("accused", 2.4); S.act("accused", "shake", 1); S.sfx("gavel"); }); }],
      [9.2, (S, U) => { S.cuffs("accused", true); S.sfx("click"); U.lower("Bailiff", "A baton that stuns, cuffs that keep hands on the desk", "bailiff"); }],
      [10.35, S => S.cut({ on: "crowd0", d: 2.2, side: 0.4, up: 0.2, fov: 38 }, { push: 0.12, secs: 3 })],
      [11.5, (S, U) => { S.poof("crowd0"); S.joey("crowd0", true); S.sfx("open"); U.lower("Bailiff", "And a wand that turns someone into a joey", "bailiff"); }],
      [14.7, (S, U) => { U.lower(); S.cut("press", { push: 0.12, secs: 1.4 }); S.act("press", "nod"); S.face("press", "grin", 2); }],
      [15.7, (S, U) => {
        S.sfx("drumroll");
        U.press(`<p class="kc-masthead">The ACE Gazette <small>Special edition</small></p><p class="kc-stop">STOP THE PRESS!</p><h2>Roundabout found in garden</h2>
          <div class="kc-panels">${[["house", "The garden"], ["footprints", "Tyre marks?"], ["eye", "Looking shifty"]].map(([i, c]) => `<figure><div class="kc-nopic">${iconSvg(i, 34)}</div><figcaption>${c}</figcaption></figure>`).join("")}</div>
          <p class="kc-byline">By the court reporter. Now Exhibit C.</p>`);
      }],
      [18.8, (S, U) => {
        U.press(null);
        S.cut("balls", { push: 0.12, secs: 3.6 });
        U.lower("Everyone", "3 paper balls a case. A hit stuns, and mutes for a moment", "jury");
        S.throwBall("crowd2", "pros", () => S.stun("pros", 1.6));
        S.later(0.6, () => S.throwBall("crowd3", "def", () => S.stun("def", 1.6)));
        S.later(1.3, () => S.throwBall("crowd1", "accused"));
        S.later(1.9, () => S.throwBall("jury5", "pros"));
      }],
    ],
  },
  {
    id: "howto-8", chapter: "Points", secs: 12.96,
    text: "Points go to the winning lawyer, good objections, witnesses whose secret side wins, and jurors who call it. Court is now in session!",
    subs: [[0, "Points go to the winning lawyer, good objections,"], [3.7, "witnesses whose secret side wins, and jurors who call it."], [10.3, "Court is now in session!"]],
    setup(S, U) {
      S.cut("wide", { push: 0.22, secs: 10 });
      U.banner("Points", "After every case");
      U.score();
    },
    cues: [
      [0.85, (S, U) => { U.point("The winning lawyer", 3); S.act("pros", "cheer"); }],
      [2.3, (S, U) => U.point("A sustained objection", 1)],
      [3.75, (S, U) => U.point("Witnesses whose secret side wins", 2)],
      [7.2, (S, U) => U.point("Jurors who call it", 1)],
      [8.9, (S, U) => U.point("", 0, "Also: +1 when the judge nods at a good point, +2 for the Star of the trial, +2 for a judge who agrees with the jury.")],
      [10.3, (S, U) => {
        U.clear();
        S.cut("judge", { glide: 0.9, push: 0.2, secs: 2.5 }); S.act("judge", "gavel", 1.1); S.sfx("gavel3");
        U.moment(`<b>Court is in session</b>`, "kc-title", 2.6);
      }],
    ],
  },
];

/** The demo player for the lobby. Returns { el, stop() }; court.js puts `el` above the How to play steps and keeps the
 *  same element across lobby redraws (so a playing demo isn't thrown away when someone joins). */
export function makeDemo() {
  const el = document.createElement("figure");
  el.className = "kc-demo";
  el.innerHTML = `<div class="kc-demo-screen">
      <canvas class="kc-demo-canvas" aria-hidden="true"></canvas>
      <div class="kc-demo-ui">
        <div class="kc-demo-banner" hidden><b></b><span></span><i><em></em></i></div>
        <div class="kc-demo-layer"></div>
        <div class="kc-demo-press" hidden><div class="kc-paper"></div></div>
        <div class="kc-moment"></div>
        <p class="kc-demo-cap" aria-live="polite"></p>
      </div>
      <button type="button" class="kc-demo-poster">
        <img src="hero.jpg?v=20261223" alt="" onerror="this.remove()">
        <span class="kc-demo-big">${playIcon(30)}</span>
        <span class="kc-demo-pt"><b>Watch how to play</b><small>A trial acted out, about two minutes, with sound</small></span>
      </button>
      <div class="kc-demo-end" hidden>
        <p class="kc-kicker">That's the game</p><h3>Court is in session</h3>
        <p>Take a seat in the panel, and the leader starts the first case.</p>
        <button type="button" class="btn sm" data-replay>${playIcon(14)} Watch again</button>
      </div>
      <div class="kc-demo-loading" hidden>Setting up the courtroom…</div>
    </div>
    <figcaption class="kc-demo-bar">
      <button type="button" class="kc-demo-pp" title="Play the demo">${playIcon(16)}</button>
      <ol class="kc-demo-ch">${SCENES.map((s, i) => `<li><button type="button" data-ch="${i}" title="${esc(s.chapter)}"><span>${esc(s.chapter)}</span><i><b></b></i></button></li>`).join("")}</ol>
    </figcaption>`;
  const q = s => el.querySelector(s);
  const canvas = q(".kc-demo-canvas"), poster = q(".kc-demo-poster"), endCard = q(".kc-demo-end"), loading = q(".kc-demo-loading");
  const ppBtn = q(".kc-demo-pp"), cap = q(".kc-demo-cap");
  const chBtns = [...el.querySelectorAll("[data-ch]")];

  // ---- The 2D layer over the picture ----------------------------------------------------------------------------------------
  const layer = q(".kc-demo-layer"), momentBox = q(".kc-moment"), bannerEl = q(".kc-demo-banner"), pressEl = q(".kc-demo-press");
  const timers = new Set();
  const after = (secs, fn) => { const t = setTimeout(() => { timers.delete(t); fn(); }, secs * 1000); timers.add(t); };
  const U = {
    /** The phase plaque at the top (like the game's): big word, small line, and a draining timer bar from `bar` full. */
    banner(main, sub = "", bar = null) {
      bannerEl.hidden = false;
      bannerEl.querySelector("b").textContent = main;
      bannerEl.querySelector("span").textContent = sub;
      const fill = bannerEl.querySelector("em");
      fill.style.transition = "none";
      fill.style.width = bar == null ? "0%" : (1 - bar) * 100 + "%";
      bannerEl.querySelector("i").hidden = bar == null;
      if (bar != null) requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.transition = "width 14s linear"; fill.style.width = "0%"; }));
    },
    /** A big moment in the middle (the game's own .kc-m styles): replaces the last one. */
    moment(html, cls, secs = 2.4) {
      for (const old of momentBox.querySelectorAll(".kc-m:not(.out)")) { old.classList.add("out"); after(0.6, () => old.remove()); }
      const m = document.createElement("div");
      m.className = "kc-m " + cls;
      m.innerHTML = html;
      momentBox.appendChild(m);
      requestAnimationFrame(() => m.classList.add("in"));
      after(secs, () => { m.classList.add("out"); after(0.6, () => m.remove()); });
    },
    /** Put something in the free layer (cards, lower thirds...). Each `slot` holds one thing at a time. */
    put(slot, html, cls = "") {
      let box = layer.querySelector(`[data-slot="${slot}"]`);
      if (box) { box.classList.add("out"); const b = box; after(0.35, () => b.remove()); }
      if (html == null) return null;
      box = document.createElement("div");
      box.dataset.slot = slot;
      box.className = "kc-dl " + cls;
      box.innerHTML = html;
      layer.appendChild(box);
      requestAnimationFrame(() => box.classList.add("in"));
      return box;
    },
    /** A TV-style name strap at the bottom left: who this is and what they're for. No arguments = take it away. */
    lower(title, text, role = "") {
      if (!title) return U.put("lower", null);
      U.put("lower", `<b>${esc(title)}</b><span>${esc(text)}</span>`, `kc-dl-lower r-${role}`);
    },
    /** A card in the top right corner (the witness card). */
    card(html, cls = "") { U.put("card", html, "kc-dl-card " + cls); },
    /** "Roles go round the table": five players, and the roles slide along one seat every beat. */
    rota() {
      const roles = [["Judge", "judge"], ["Prosecution", "prosecution"], ["Defence", "defence"], ["Witness", "witness"], ["Jury", "jury"]];
      const box = U.put("mid", `<p class="kc-dw-k">Case 1</p><ol class="kc-rota">${[1, 2, 3, 4, 5].map(n => `<li><i style="--pc:var(--pc${n})"></i><span>Player ${n}</span><b></b></li>`).join("")}</ol>`, "kc-dl-mid");
      let turn = 0;
      const paint = () => {
        if (!box.isConnected) return;
        box.querySelector(".kc-dw-k").textContent = "Case " + (turn + 1);
        box.querySelectorAll(".kc-rota li").forEach((li, i) => {
          const [name, cls] = roles[(i + roles.length - turn) % roles.length];
          const b = li.querySelector("b");
          b.textContent = name; b.className = "r-" + cls;
          b.classList.remove("tick"); void b.offsetWidth; b.classList.add("tick");
        });
      };
      paint();
      const step = () => { if (!box.isConnected || turn >= 3) return; turn++; paint(); after(0.85, step); };
      after(0.95, step);
    },
    /** The lawyer's hand of evidence cards along the bottom. */
    hand(cards) { U.put("hand", `<div class="kc-dhand">${cards.map(c => cardHtml(c, { size: "sm" })).join("")}</div>`, "kc-dl-hand"); },
    pick(i) { const c = layer.querySelectorAll(".kc-dhand .kc-card")[i]; if (c) c.classList.add("pick"); },
    /** A blank card being written on: the title, then the note, typed in over `dur` seconds after `delay`. */
    write(card, delay, dur) {
      const box = U.put("card", `<p class="kc-dw-k">Your blank card</p>${cardHtml({ ...card, title: "", note: "" }, { size: "md", custom: true })}`, "kc-dl-card kc-dl-write");
      const t = box.querySelector(".kc-card-title");
      const n = document.createElement("span");
      n.className = "kc-card-note";
      t.after(n);
      const pic = box.querySelector(".kc-card-pic");
      pic.style.opacity = "0";
      const full = card.title + "\n" + card.note;
      let k = 0;
      const typeOne = () => {
        if (!box.isConnected || k > full.length) return;
        const [a, b = ""] = full.slice(0, k).split("\n");
        t.textContent = a; n.textContent = b;
        if (k > card.title.length * 0.6) pic.style.opacity = "1";       // the little drawing goes on once the title's there
        k++;
        after(dur / full.length, typeOne);
      };
      after(delay, typeOne);
    },
    /** Objections left: two pips, one used up. */
    pips(total, left) {
      U.put("card", `<p class="kc-dw-k">Objections left</p><p class="kc-pips">${Array.from({ length: total }, (_, i) => `<i class="${i < left ? "" : "used"}"></i>`).join("")}</p><small>Two a case</small>`, "kc-dl-card kc-dl-small");
    },
    /** The court voice: who's talking. */
    voice() {
      U.put("card", `<p class="kc-dw-k">${iconSvg("mic", 14)} Court voice</p><p class="kc-dvoice"><i></i><i></i><i></i><i></i><i></i></p><small>Everyone in the room hears everyone</small>`, "kc-dl-card kc-dl-small");
    },
    /** Order!: every mic but the judge's crossed out. */
    mics() {
      U.put("card", `<p class="kc-dw-k">Mics</p><ul class="kc-dmics">${[["Judge", true], ["Prosecution"], ["Defence"], ["Witnesses"], ["Jury & gallery"]].map(([n, on]) => `<li class="${on ? "on" : ""}">${iconSvg(on ? "mic" : "mic", 14)}<span>${n}</span></li>`).join("")}</ul>`, "kc-dl-card kc-dl-small");
    },
    /** The jury's tally. */
    tally(g, n) {
      U.put("card", `<p class="kc-dw-k">The jury's lights</p><p class="kc-dtally"><span class="g"><b>${g}</b> guilty</span><span class="n"><b>${n}</b> not guilty</span></p><small>Then the judge decides</small>`, "kc-dl-card kc-dl-small");
    },
    /** The points table, filled in one row at a time. */
    score() { U.put("score", `<p class="kc-dw-k">Points</p><ul class="kc-dscore"></ul>`, "kc-dl-card kc-dl-score"); },
    point(what, n, foot = "") {
      const ul = layer.querySelector(".kc-dscore");
      if (!ul) return;
      const li = document.createElement("li");
      if (foot) { li.className = "foot"; li.textContent = foot; } else li.innerHTML = `<span>${esc(what)}</span><b>+${n}</b>`;
      ul.appendChild(li);
      requestAnimationFrame(() => li.classList.add("in"));
    },
    /** The journalist's front page, spinning in over everything. null = away. */
    press(html) {
      const paper = pressEl.querySelector(".kc-paper");
      if (!html) { pressEl.classList.add("out"); after(0.5, () => { pressEl.hidden = true; pressEl.classList.remove("in", "out"); }); return; }
      paper.innerHTML = html;
      pressEl.hidden = false; pressEl.classList.remove("out");
      requestAnimationFrame(() => requestAnimationFrame(() => pressEl.classList.add("in")));
    },
    /** Clear the free layer (not the plaque, the caption or the big moment). */
    clear() { for (const b of layer.querySelectorAll("[data-slot]")) { b.classList.add("out"); after(0.35, () => b.remove()); } },
    /** Everything off, at once (a jump to another chapter). */
    wipe() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      layer.innerHTML = ""; momentBox.innerHTML = "";
      pressEl.hidden = true; pressEl.classList.remove("in", "out");
      bannerEl.hidden = true;
    },
  };

  // ---- Playing -----------------------------------------------------------------------------------------------------------------
  // st.mode: "idle" (poster), "voice" (following the spoken lines), "silent" (own clock), "paused", "ended".
  const st = { mode: "idle", i: -1, audio: null, t0: 0, fired: 0, scale: 1, endTimer: 0 };
  let stage = null, stageLoad = null, lines = null;
  let raf = 0;

  /** Load the 3D half once (three.js + the room are big: only when someone wants the demo). */
  function loadStage() {
    if (!stageLoad) {
      loading.hidden = false;
      stageLoad = import("./demo3d.js?v=20261227demo2").then(m => {
        stage = m.makeStage(canvas);
        if (!stage) el.classList.add("kc-demo-nogl");
        return stage;
      }).catch(e => { console.error("Court demo:", e); el.classList.add("kc-demo-nogl"); return null; })
        .finally(() => { loading.hidden = true; });
    }
    return stageLoad;
  }
  /** The spoken lines (howto.json), for the captions and to know which scenes have a recording. */
  async function getLines() {
    if (!lines) lines = window.AceVoice ? await AceVoice.lines(GAME, "howto") : [];
    return lines;
  }
  const textOf = sc => ((lines || []).find(l => l.id === sc.id) || sc).text;
  const squash = t => String(t).toLowerCase().replace(/[^a-z]/g, "");
  /** The caption: the phrase being said at time t. If howto.json's text was changed and no longer matches the phrases,
   *  the whole line is shown instead (still right, just longer). */
  function paintCaption(t) {
    const sc = SCENES[st.i];
    if (!sc) return;
    const text = textOf(sc);
    if (!sc.subs || squash(sc.subs.map(x => x[1]).join(" ")) !== squash(text)) { if (cap.textContent !== text) cap.textContent = text; return; }
    let k = 0;
    while (k + 1 < sc.subs.length && sc.subs[k + 1][0] <= t) k++;
    if (k !== st.sub) { st.sub = k; cap.textContent = sc.subs[k][1]; }
  }

  /** Start scene i: wipe, set the starting picture, then cues fire as its clock passes them. */
  function enter(i, audio = null) {
    const sc = SCENES[i];
    clearTimeout(st.endTimer);
    st.i = i; st.audio = audio; st.fired = 0; st.t0 = performance.now(); st.scale = 1;
    U.wipe();
    poster.hidden = true; endCard.hidden = true;
    st.sub = -1;
    paintCaption(0);
    if (stage) {
      stage.reset();
      stage.caseBoard({ top: "THE PEOPLE vs", title: CASE.name, sub: "Charged with " + CASE.charge });
      stage.exhibitBoard(null);
      sc.setup(stage, U);
      stage.run(true);
    }
    paintChapters();
    if (!raf) raf = requestAnimationFrame(loop);
  }
  /** Seconds into the current scene (in the recording's own seconds, so the cue times line up). */
  function sceneTime() {
    const sc = SCENES[st.i];
    if (st.audio) {
      const d = st.audio.duration;
      st.scale = d && isFinite(d) ? d / sc.secs : 1;
      return st.audio.currentTime / st.scale;
    }
    return (performance.now() - st.t0) / 1000;
  }
  function loop() {
    raf = 0;
    if (st.mode !== "voice" && st.mode !== "silent") return;
    raf = requestAnimationFrame(loop);
    const sc = SCENES[st.i];
    if (!sc) return;
    const t = sceneTime();
    while (st.fired < sc.cues.length && sc.cues[st.fired][0] <= t) {
      const fn = sc.cues[st.fired++][1];
      if (stage) { try { fn(stage, U); } catch (e) { console.error("Court demo cue:", e); } }
    }
    paintCaption(t);
    const bar = chBtns[st.i] && chBtns[st.i].querySelector("b");
    if (bar) bar.style.width = Math.min(100, t / sc.secs * 100) + "%";
    // the silent version moves on by itself; the voiced one moves on when the next line starts
    if (st.mode === "silent" && t >= sc.secs + 0.3) {
      if (st.i + 1 < SCENES.length) enter(st.i + 1); else finish();
    }
  }
  function paintChapters() {
    chBtns.forEach((b, i) => {
      b.classList.toggle("on", i === st.i);
      b.classList.toggle("done", st.i >= 0 && i < st.i);
      if (i !== st.i) b.querySelector("b").style.width = i < st.i ? "100%" : "0%";
    });
    const playing = st.mode === "voice" || st.mode === "silent";
    ppBtn.innerHTML = playing ? pauseIcon(16) : playIcon(16);
    ppBtn.title = playing ? "Stop the demo" : "Play the demo";
    el.classList.toggle("playing", playing);
  }

  /** Play from chapter i: with the voice if that line is recorded and voice lines are on, else silently. */
  async function play(i = 0) {
    await loadStage();
    if (stage) stage.sound(makeSounds, 0.35).catch(() => {});
    const L = await getLines();
    const sc = SCENES[i];
    const idx = L.findIndex(l => l.id === sc.id);
    const voiced = idx >= 0 && window.AceVoice && AceVoice.enabled && (await AceVoice.has(GAME, sc.id));
    if (voiced && window.AceRoom && AceRoom.playHowto) {
      st.mode = "voice";
      enter(i);                        // the picture starts now; the clock takes over when the line's audio starts
      st.t0 = performance.now();
      AceRoom.playHowto(GAME, idx);
    } else {
      st.mode = "silent";
      enter(i);
    }
  }
  /** Stop where we are (the picture stays). */
  function pause() {
    const wasVoice = st.mode === "voice";
    st.mode = "paused";
    if (wasVoice && window.AceRoom && AceRoom.stopHowto) AceRoom.stopHowto();
    if (stage) stage.run(false);
    paintChapters();
  }
  function finish() {
    st.mode = "ended";
    U.wipe();
    cap.textContent = "";
    endCard.hidden = false;
    if (stage) stage.run(false);
    st.i = SCENES.length;
    paintChapters();
  }

  // The voice: a How to play line has started (from our Play button, a chapter button, or the Listen button above the
  // steps). Follow it: jump to its scene and use its <audio> as the clock.
  addEventListener("acevoice:line", async e => {
    const d = e.detail || {};
    if (d.game !== GAME || !el.isConnected) return;
    const i = SCENES.findIndex(s => s.id === d.id);
    if (i < 0) return;
    await loadStage();
    if (stage) stage.sound(makeSounds, 0.35).catch(() => {});
    await getLines();
    st.mode = "voice";
    if (st.i === i && !st.audio) { st.audio = d.audio; }      // our own Play already set the scene up: just take the clock
    else enter(i, d.audio);
    const a = d.audio;
    // stopped half way (Stop on the Listen button, or another line took over) vs finished
    a.addEventListener("pause", () => { if (!a.ended && st.audio === a && st.mode === "voice") pause(); });
    a.addEventListener("ended", () => {
      if (st.audio !== a) return;
      // the next line starts straight after; if none comes, that was the last one
      st.endTimer = setTimeout(() => { if (st.audio === a && st.mode === "voice") finish(); }, 1600);
    });
  });

  poster.addEventListener("click", () => play(0));
  q("[data-replay]").addEventListener("click", () => play(0));
  ppBtn.addEventListener("click", () => {
    if (st.mode === "voice" || st.mode === "silent") pause();
    else play(st.i >= 0 && st.i < SCENES.length ? st.i : 0);
  });
  chBtns.forEach((b, i) => b.addEventListener("click", () => play(i)));

  // a debug hook for the browser test (party/court/tools/demo_check.js): jump to a moment without waiting for it
  try {
    if (localStorage.getItem("ace-court-debug")) window.__courtDemo = { SCENES, U, st, get stage() { return stage; }, loadStage, enter, play, pause,
      /** Show scene i as it looks `t` seconds in: set it up, fire its cues up to t, and step the 3D that long. */
      async at(i, t) {
        await loadStage(); await getLines();
        st.mode = "paused"; enter(i);
        stage.run(false);
        const sc = SCENES[i];
        let now = 0;
        for (const [ct, fn] of sc.cues) {
          if (ct > t) break;
          while (now < ct) { stage.step(Math.min(0.05, ct - now)); now += Math.min(0.05, ct - now); }
          fn(stage, U);
        }
        while (now < t) { stage.step(Math.min(0.05, t - now)); now += Math.min(0.05, t - now); }
        paintCaption(t);
        stage.render();
      } };
  } catch { /* no storage */ }

  return {
    el,
    /** The game started: stop the demo (and its voice). */
    stop() { if (st.mode === "voice" || st.mode === "silent") pause(); },
  };
}

function playIcon(s) { return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>`; }
function pauseIcon(s) { return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>`; }

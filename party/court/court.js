// ACE Kangaroo Court room page: the start screen and lobby (how a trial works, who does what), the final scores, and
// mounting the 3D courtroom (game.js) while a session is on. Rules: server/games/court.py.
import { pictureOf } from "./sketch.js?v=20261223e";
import { makeDemo } from "./demo.js?v=20261227demo2";

const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let game = null, loading = null;
// The animated How to play (demo.js): made once and moved into each lobby redraw, so it keeps playing when people join.
let demo = null;

const ROLES = [
  ["judge", "Judge", "Runs the trial. Rules on objections, nods at good points (+1 to that lawyer), bonks anyone out of line (hold to charge a big one), calls Order! to mute every mic but theirs, then gives the verdict and the sentence."],
  ["prosecution", "Prosecution", "Wants the defendant found guilty. Can write their own defendant and charge, plays evidence cards, calls witnesses, objects."],
  ["defence", "Defence", "Wants the defendant found not guilty. Same tools, the other side."],
  ["witness", "Witnesses", "Get a card: who you are, what you saw, and a secret agenda. Called to the stand, you make it up."],
  ["bailiff", "Bailiff", "5+ players. Keeps order: a baton that stuns and mutes, cuffs that keep hands on the desk, and a wand that turns someone into a joey."],
  ["journalist", "Journalist", "6+ players. Once a case, prints a STOP THE PRESS! front page (a headline and three drawings) that fills every screen and becomes an exhibit."],
  ["jury", "Jury & gallery", "Anyone left over, and everyone watching. Light your desk guilty or not guilty, hold up signs you write or draw, gasp, laugh, clap or boo, then vote and pick who argued best before the judge decides."],
];

// One case in the court record at the end: the verdict, and (opened) the charge, the jury's vote, every exhibit and the
// ACE Gazette front pages that came out during the trial (and the breaking-news twist, if there was one), so the drawings don't vanish after their nine seconds.
function record(h) {
  const ex = h.exhibits || [], papers = h.papers || [], jury = h.jury || [];
  const more = ex.length || papers.length || h.charge;
  const sum = `<b>${esc(h.title)}</b><span class="${h.guilty ? "g" : "n"}">${h.guilty ? "Guilty" : "Not guilty"}</span>
    <small>Judge ${esc(h.judge)} · won by ${esc(h.winner)}${h.sentence ? ` · sentence: ${esc(h.sentence)}` : ""}${h.star ? ` · star: ${esc(h.star)}` : ""}${h.fav ? ` · jury's favourite: ${esc(h.fav)}` : ""}${h.crowd ? ` · crowd favourite: ${esc(h.crowd)}` : ""}</small>`;
  // the loudest part of the trial: whose statement or turn got the most gasps, laughs, claps and boos
  const L = h.loudest, PARTS = { opening: "opening statement", turn: "evidence turn", closing: "closing statement" };
  const loud = L ? `<p class="kc-hloud"><b>Loudest moment:</b> ${esc(L.who)}'s ${PARTS[L.part] || "turn"} (${["laugh", "clap", "gasp", "boo"].filter(k => (L.counts || {})[k]).map(k => `${L.counts[k]} ${k}${L.counts[k] > 1 ? "s" : ""}`).join(", ")})</p>` : "";
  if (!more) return `<li><div class="kc-hsum">${sum}</div></li>`;
  return `<li><details><summary class="kc-hsum">${sum}</summary><div class="kc-hmore">
    ${h.charge ? `<p><b>${esc(h.defendant)}</b>, charged with ${esc(h.charge)}.${jury.length === 2 && jury[0] + jury[1] ? ` The jury went ${jury[0]} guilty, ${jury[1]} not guilty.` : ""}</p>` : ""}
    ${loud}
    ${h.twist ? `<p class="kc-htwist"><b>Breaking news:</b> ${esc(h.twist.title)}. ${esc(h.twist.text)}</p>` : ""}
    ${ex.length ? `<ol class="kc-hex">${ex.map(x => `<li class="${x.struck ? "struck" : ""}"><b>${esc(x.letter)}</b> ${esc(x.title)}${x.struck ? " <small>(struck)</small>" : ""}</li>`).join("")}</ol>` : ""}
    ${papers.map(pr => `<div class="kc-minipaper"><p class="kc-masthead">The ACE Gazette</p><h4>${esc(pr.headline)}</h4>
      <div class="kc-panels">${(pr.panels || []).map((d, i) => `<figure>${d && d.length ? `<img alt="" loading="lazy" src="${pictureOf(d, 240)}">` : '<div class="kc-nopic"><small>No photo</small></div>'}<figcaption>${esc((pr.captions || [])[i] || "")}</figcaption></figure>`).join("")}</div>
      <p class="kc-byline">By ${esc(pr.by)}, court reporter</p></div>`).join("")}
  </div></details></li>`;
}

function lobby(s, api) {
  const el = $("lobbyArt");
  el.hidden = false;
  const over = s.over && s.started;
  const hist = s.history || [];
  const scores = over ? (s.seats || []).map((x, i) => [x.name, (s.scores || [])[i] || 0]).sort((a, b) => b[1] - a[1]) : [];
  el.innerHTML = `${over ? `<section class="kc-final">
      <p class="kc-kicker">Court is adjourned</p>
      <h2>${esc(s.result || "")}</h2>
      <ol class="kc-fscores">${scores.map(([n, p], i) => `<li class="${i === 0 ? "top" : ""}"><span>${esc(n)}</span><b>${p}</b></li>`).join("")}</ol>
      ${hist.length ? `<p class="kc-kicker">The court record</p><ul class="kc-hist">${hist.map(record).join("")}</ul>` : ""}
      <p class="muted">${s.isHost ? "Press Play again for another session." : "The leader can start another session."}</p>
    </section>` : ""}
    <header class="kc-hero">
      <img src="hero.jpg?v=20261223" alt="" class="kc-heroimg" onerror="this.remove()">
      <div class="kc-herotext">
        <p class="kc-kicker">ACE Clan presents · a courtroom party game for 3 to 10</p>
        <h2>Kangaroo Court</h2>
        <p>Ridiculous cases, absurd evidence, and one judge with a gavel and no patience. Argue it out, shout Objection!, and let the court decide.</p>
      </div>
    </header>
    <div class="kc-demo-slot"></div>
    <ol class="kc-how">
      <li><b>All rise.</b> A new case: a defendant, a charge and a few facts. Roles turn round the table each case.</li>
      <li><b>Openings.</b> Prosecution, then defence, tell the court what happened.</li>
      <li><b>Evidence.</b> Each turn a lawyer presents a card (or one they wrote) as Exhibit A, B, C… and argues for it. Call a witness to back it up.</li>
      <li><b>Objection!</b> The other lawyer can object (two each). Sustained strikes the exhibit and ends the turn.</li>
      <li><b>Breaking news!</b> Halfway through, a twist lands. Both lawyers get a blank card to answer it.</li>
      <li><b>Closings, then the verdict.</b> The jury votes and picks who argued best, the judge decides and picks a sentence.</li>
    </ol>
    <div class="kc-roles">${ROLES.map(([id, n, t]) => `<article class="r-${id}"><h3>${n}</h3><p>${t}</p></article>`).join("")}</div>
    <p class="kc-musts">Talk with your mic in the game's <b>court voice</b>: everyone in the courtroom hears everyone, gallery included, and the camera follows whoever is talking. Everyone gets 3 paper balls a case: a hit stuns someone and mutes their mic for a moment. Anyone not at the lectern can <b>gasp, laugh, clap or boo</b>. Stuck for words? A <b>Stuck?</b> card offers lines, questions for the witness and ways to sell your evidence. Bots fill empty seats; their lines pop up over them.</p>`;
  // The animated How to play, above the steps (the same element every time: see `demo` above)
  if (!demo) demo = makeDemo();
  el.querySelector(".kc-demo-slot").replaceWith(demo.el);
  // The spoken How to play (recorded in the Voice Booth): a Listen button above the steps once howto-1 exists.
  // Listen and the demo's Play both read the same lines, and the demo follows whichever started them.
  AceRoom.listen("court", el.querySelector(".kc-how"));
}

function render(s, api) {
  const inGame = s.started && !s.over && !!s.case;
  document.body.classList.toggle("kc-playing", inGame);
  if (inGame) {
    $("lobbyArt").hidden = true;
    if (demo) demo.stop();
    $("play").hidden = false;
    if (game) { game.update(s); return; }
    if (!loading) {
      $("play").innerHTML = `<div class="kc-loading"><b>Kangaroo Court</b><span>Setting up the courtroom…</span></div>`;
      loading = import("./game.js?v=20261229a").then(m => {
        game = m.mount({ root: $("play"), api });
        game.update(api.state || s);
      }).catch(e => {
        console.error(e);
        $("play").innerHTML = `<div class="kc-nogl"><h2>The courtroom couldn't load</h2><p>${esc(e.message || e)}</p><p>Reload the page to try again.</p></div>`;
      }).finally(() => { loading = null; });
    }
    return;
  }
  if (game) { game.unmount(); game = null; }
  $("play").hidden = true;
  api.status(s.over ? "Court adjourned" : "Lobby", s.over ? "Final scores" : "Take a seat", s.over ? "" : "go");
  lobby(s, api);
}

AceRoom.start({
  game: "court",
  title: "ACE Kangaroo Court",
  blurb: "A courtroom party game. Judge, prosecution, defence and witnesses argue ridiculous cases with absurd evidence cards, shout Objection!, and the judge hands down the verdict. In 3D.",
  players: "3 to 10 players (bots fill empty seats). Roles change every case.",
  options: [
    { key: "cases", label: "Length", choices: [["all", "One case each (everyone judges once)"], ["1", "1 case"], ["2", "2 cases"], ["3", "3 cases"]] },
    { key: "exchanges", label: "Evidence turns", choices: [["2", "2 evidence turns each"], ["3", "3 evidence turns each"], ["1", "1 evidence turn each"]] },
    { key: "pace", label: "Pace", choices: [["normal", "Normal pace"], ["quick", "Quick"], ["long", "Long (lots of talking)"]] },
    { key: "twists", label: "Twists", choices: [["on", "Breaking news: a twist halfway through each trial"], ["off", "No twists"]] },
    { key: "dock", label: "Defendant", choices: [["case", "Defendants from the case file"], ["player", "Put a player in the dock"]] },
  ],
  iWon: s => (s.winners || []).includes(s.mySeat),
  seatTag: (i, s) => {
    const r = (s.roles || [])[i];
    const pts = (s.scores || [])[i];
    return r ? `${r[0].toUpperCase() + r.slice(1)}${pts ? ` · ${pts}` : ""}` : "";
  },
  rules: `<ol>
    <li><b>Roles</b> turn round the table each case: a <b>judge</b>, the <b>prosecution</b> (wants guilty), the <b>defence</b> (wants not guilty). Everyone else is a <b>witness</b> with a card (who they are, what they saw, a secret agenda) or on the <b>jury</b>.</li>
    <li><b>Openings:</b> each lawyer has the floor in turn. Talk it out on the call.</li>
    <li><b>Evidence turns:</b> present one card from your hand as an exhibit and argue for it. You can call a witness to the stand. Each lawyer also has one blank card to write their own evidence.</li>
    <li><b>Objection!</b> While the other side has the floor you can object (2 per case). The judge rules: <b>sustained</b> strikes the exhibit and ends their turn (+1 and the objection back), <b>overruled</b> lets them carry on.</li>
    <li><b>Breaking news:</b> halfway through the evidence turns the court stops for a twist (a new fact everyone must deal with). Both lawyers get a fresh blank card to answer it. The leader can turn twists off in the room options.</li>
    <li><b>Put a player in the dock</b> (room option): the defendant takes the name of someone at the table, so the court tries one of your friends.</li>
    <li><b>Closings</b>, then the <b>jury</b> (witnesses, jurors and everyone watching) votes. The judge gives the verdict, picks a sentence and a Star of the trial.</li>
    <li><b>The crowd:</b> anyone not at the lectern can gasp, laugh, clap or boo (keys 6 to 9). The lawyer whose floor time gets the most laughs and claps (3 or more) is the <b>Crowd favourite</b>. When the jury goes out, jurors and the gallery also pick who argued best: the <b>jury's favourite</b>.</li>
    <li><b>Stuck?</b> Whoever has to talk (the lawyer on the floor, the witness on the stand, the judge) gets a small card of lines to try: openings and closings, ways to sell the card you just played, questions for the witness. <b>T</b> flicks to the next one; hide it with ×.</li>
    <li><b>Points:</b> winning lawyer 3, each judge's nod 1, sustained objection 1, a witness whose secret side wins 2, jurors who call it 1, Star of the trial 2, the judge 2 for agreeing with the jury, the jury's favourite 1, the Crowd favourite 1.</li>
    <li>Keys: <b>F</b> case file, <b>O</b> objection (lawyers) or Order! (judge), <b>B</b> gavel, <b>N</b> good point, <b>1</b>/<b>2</b> sustain/overrule, <b>C</b> free camera, <b>S</b> hold up a sign (jury and gallery), <b>P</b> paper ball, <b>K</b> bonk (judge), <b>1</b>/<b>2</b>/<b>3</b> baton/cuffs/wand (bailiff), <b>J</b> front page (journalist), <b>6</b>/<b>7</b>/<b>8</b>/<b>9</b> gasp/laugh/clap/boo, <b>T</b> another "Stuck?" line, <b>V</b> mute mic.</li>
  </ol>
  <p class="muted small">Cases and cards live in <code>party/court/cases.json</code>. Evidence pictures: <a href="https://lucide.dev" target="_blank" rel="noopener">Lucide</a> (ISC).</p>`,
  canSkip: true,
  render,
});

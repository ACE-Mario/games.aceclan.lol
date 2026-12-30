// ACE Senseless room page: start screen, lobby (pick who's blind, deaf and mute), the results screen, and
// mounting the machine rounds (machine/machine.js) while a shift is on. Rules are in server/games/senseless.py.
// (Dec 29: the old walk-around 3D escape, game.js + levels/, is no longer loaded; its server is senseless_works.py.)
// The interface pieces (role icons, guides, loading, results) are in ui/.
import { ROLES, roleBadge } from "./ui/icons.js?v=20261223m";
import { GUIDE, guideHtml, commsMap } from "./ui/guide.js?v=20261229m";
import { loadingHtml } from "./ui/screens.js?v=20261223m";
import { resultsHtml } from "./machine/machine.js?v=20261230b";
import "./ui/settings.js?v=20261223m";

const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ORDER = ["blind", "deaf", "mute"];
let game = null, loading = null, shownResults = "";

function lobby(s, api) {
  const el = $("lobbyArt");
  el.hidden = false;
  const seated = s.players.filter(p => p.role === "player");
  const pickOf = id => (s.picks || {})[id] || "any";
  const me = s.you;
  const sitting = !s.spectating && seated.some(p => p.id === me);
  const cards = ORDER.map(id => {
    const R = ROLES[id], G = GUIDE[id];
    const who = seated.filter(p => pickOf(p.id) === id);
    const mine = pickOf(me) === id;
    return `<article class="sl-rcard${mine ? " mine" : ""}${who.length ? " taken" : ""}" style="--rc:${R.color}">
      <div class="sl-rtop">${roleBadge(id, 64)}<div><h3>${R.name}</h3><p class="sl-rline">${esc(G.line)}</p></div></div>
      <ul class="sl-cando">${G.can.map(c => `<li class="can">${esc(c)}</li>`).join("")}<li class="cant">${esc(G.cant)}</li></ul>
      <button type="button" class="sl-howbtn" data-how="${id}">How the ${id} play →</button>
      <div class="sl-who">${who.length ? who.map(p => `<span>${esc(p.name)}${p.id === me ? " (you)" : ""}</span>`).join("") : "<em>Nobody yet</em>"}</div>
      ${sitting ? `<button type="button" class="btn ${mine ? "" : "primary"} sl-pick" data-role="${mine ? "any" : id}">${mine ? "Change my mind" : "I'll be " + R.name.toLowerCase()}</button>` : ""}
    </article>`;
  }).join("");
  const anyone = seated.filter(p => !ORDER.includes(pickOf(p.id)));
  const over = s.over && s.started;
  el.innerHTML = `${over ? `<div class="sl-resbox">${resultsHtml(s)}<p class="sl-res-again">${s.isHost ? "Pick roles again below, then Play again." : "The leader can start another run."}</p></div>` : ""}
    <header class="sl-lobby-head">
      <p class="sl-kicker">ACE Clan presents · co-op for three</p>
      <h2>The Kettle</h2>
      <p>The Quiet Works' boiler is about to blow and you three are on shift. One can't see, one can't hear, one can't speak. Short rounds, a ticking clock, a few mistakes allowed.</p>
    </header>
    <div class="sl-rcards">${cards}</div>
    <p class="sl-any">${anyone.length ? `Any role is fine for: ${anyone.map(p => esc(p.name)).join(", ")}. Free roles are handed out at random when the game starts.` : seated.length ? "Everyone has picked." : ""}</p>
    <div class="sl-lobby-foot">
      <div class="sl-lcomms"><h4>Who can reach whom</h4>${commsMap(ORDER.includes(pickOf(me)) ? pickOf(me) : null)}</div>
      <ul class="sl-musts">
        <li><b>Leave Discord voice</b> while you play. The game has its own voice that keeps the rules: the deaf hear nothing and the mute's mic never opens.</li>
        <li><b>Headphones</b> for the blind and the mute. Some modules only make sounds.</li>
        <li><b>Allow the microphone</b> when your browser asks (not the mute).</li>
        <li><b>No typing.</b> Talk, listen, look, sign and knock.</li>
        <li>Blow up? The same round starts again straight away with a new machine.</li>
      </ul>
    </div>`;
  el.querySelectorAll(".sl-pick").forEach(b => b.addEventListener("click", () => api.send("pick_role", { role: b.dataset.role })));
  el.querySelectorAll("[data-how]").forEach(b => b.addEventListener("click", () => howTo(b.dataset.how)));
  // when a run has just ended, bring the results into view once
  const key = over ? JSON.stringify([s.phase, (s.splits || []).length, s.result]) : "";
  if (key && key !== shownResults) { shownResults = key; el.querySelector(".sl-resbox")?.scrollIntoView({ block: "start" }); }
}

function howTo(role) {
  const box = document.createElement("div");
  box.className = "sl-howto";
  box.innerHTML = `<div class="sl-menu sl-m-how" role="dialog" aria-modal="true"><div class="sl-mbody">${guideHtml(role)}</div>
    <footer><span></span><button type="button" class="btn primary">Got it</button></footer></div>`;
  const close = () => { box.remove(); removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") close(); };
  box.addEventListener("click", e => { if (e.target === box || e.target.closest(".btn")) close(); });
  addEventListener("keydown", onKey);
  document.body.appendChild(box);
  box.querySelector(".btn").focus();
}

function render(s, api) {
  const inGame = s.started && !s.over && !!s.phase && s.phase !== "lobby";
  document.body.classList.toggle("sl-playing", inGame);
  if (inGame) {
    $("lobbyArt").hidden = true;
    $("play").hidden = false;
    if (game) { game.update(s); return; }
    if (!loading) {
      $("play").innerHTML = loadingHtml("The Kettle", "Firing up the machine");
      requestAnimationFrame(() => $("play").querySelector(".sl-loading")?.classList.add("show"));
      loading = import("./machine/machine.js?v=20261230b").then(m => {
        $("play").innerHTML = "";
        game = m.mount({ root: $("play"), api });
        game.update(api.state || s);
      }).catch(e => {
        console.error(e);
        $("play").innerHTML = `<div class="sl-nogl"><h2>The game couldn't load</h2><p>${esc(e.message || e)}</p><p>Reload the page to try again.</p></div>`;
      }).finally(() => { loading = null; });
    }
    return;
  }
  if (game) { game.unmount(); game = null; }
  $("play").hidden = true;
  api.status(s.over ? "Run over" : "Lobby", s.over ? "The leader can start again" : "Pick your roles", s.over ? "" : "go");
  lobby(s, api);
}

AceRoom.start({
  game: "senseless",
  title: "ACE Senseless",
  blurb: "Three players, one machine about to blow. One can't see, one can't hear, one can't talk. Short timed rounds: talk, sign and knock your way through the manual before the Kettle goes off.",
  players: "3 players (Practice works with 1 or 2). Each on their own computer, with headphones.",
  options: [
    { key: "mode", label: "Team", choices: [["team", "Full team: blind, deaf and mute"], ["practice", "Practice: 1 or 2 players, no senses taken"]] },
    { key: "length", label: "Shift", choices: [["5", "A shift of 5 rounds"], ["3", "A quick shift: 3 rounds"], ["8", "A long shift: 8 rounds"], ["endless", "Endless"]] },
    { key: "mistakes", label: "Mistakes", choices: [["3", "3 mistakes allowed a round"], ["5", "5 mistakes (relaxed)"], ["1", "1 mistake (hard)"]] },
    { key: "clock", label: "Clock", choices: [["normal", "Normal clock"], ["relaxed", "Relaxed clock"], ["tight", "Tight clock"]] },
  ],
  lobbyText: (s, text) => {
    const seated = s.players.filter(p => p.role === "player").length;
    if (s.options && s.options.mode === "team" && seated !== 3) return `ACE Senseless needs exactly 3 players with a seat (${seated} now). Or pick Practice.`;
    return text;
  },
  iWon: s => s.phase === "won",
  seatTag: (i, s) => {
    const x = s.seats[i];
    const r = x && (s.roleOf || {})[x.id];
    return r ? r[0].toUpperCase() + r.slice(1) : "";
  },
  rules: `<ol>
    <li>Three roles: <b>Blind</b> (the hands: the only one who can touch the machine, sees its shape but no colours), <b>Deaf</b> (the eyes: sees everything, hears nothing) and <b>Mute</b> (the manual: knows the rules, hears everything, can't talk or see the machine).</li>
    <li>The game enforces it: the server never sends the blind any colours, the deaf any sounds, or the mute the machine.</li>
    <li>Each round is a machine of a few modules: fuses, a pressure valve, a chime lock, a signal lamp, a rattle box. Defuse them all before the clock runs out.</li>
    <li>The deaf describe, the mute look it up and sign (to the deaf) or knock (to the blind), the blind do it.</li>
    <li>Too many mistakes or no time left: BOOM, and the same round starts again with a new machine. Each new round adds a module.</li>
    <li>From round 3 the power cuts out now and then; from round 4 steam drowns the machine's sounds.</li>
    <li>Click a teammate's name to nudge them.</li>
    <li>The leader can skip a round from Leader tools (Skip turn).</li>
  </ol>`,
  canSkip: true,
  render,
});
